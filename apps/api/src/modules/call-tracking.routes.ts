/**
 * Call tracking (Leads → Calls).
 *
 * Public, mounted at /api/inbound/telephony (each workspace has a secret address; only its hash is stored):
 *   POST|GET /:token/voice   Twilio's voice URL / Exotel's Connect applet (dynamic URL): logs the call and says where
 *                            to put it through (TwiML <Dial>, or Exotel's {"destination":{"numbers":[…]}}).
 *   POST|GET /:token         call events: Twilio status, <Dial action> and recording callbacks (X-Twilio-Signature
 *                            checked), Exotel StatusCallback / Passthru (source IP checked when listed, and every call
 *                            confirmed with Exotel's Call Details API, since Exotel doesn't sign webhooks).
 *
 * Inside a workspace:
 *   GET|PUT|DELETE /calls/provider, POST /calls/provider/webhook, PATCH /calls/settings
 *   GET|POST /calls/numbers, DELETE /calls/numbers/:numberId
 *   GET /calls (filters), GET /calls/by-campaign, GET /calls/:callId, GET /calls/:callId/recording (proxy), POST /calls/:callId/score
 */
import {
  aiAudioSupported,
  audit,
  checkTelephonyCreds,
  credsOf,
  encryptSecret,
  enqueueCallAi,
  exotelCallDetails,
  fetchRecording,
  fxContext,
  ipAllowed,
  isOrgLocked,
  randomToken,
  readExotelEvent,
  readTwilioEvent,
  recordCallEvent,
  sha256,
  twilioForwardTwiml,
  verifyTwilioSignature,
  type CallEvent,
} from "@ashniva/core";
import { num, prisma, Prisma, type Call, type CallProvider, type CallTrackingNumber } from "@ashniva/db";
import {
  CALL_TRACKING_NUMBERS_MAX,
  CRM_LEADS,
  PLATFORMS,
  SITE_CALL_NUMBERS_MAX,
  callListQuery,
  callNumberKey,
  callProviderConnectSchema,
  callSettingsSchema,
  callTrackingNumberSchema,
  can,
  maskCallNumber,
  parsePhone,
  type CallAiStatus,
  type CallCampaignReportDTO,
  type CallCampaignRow,
  type CallDTO,
  type CallListDTO,
  type CallOutcome,
  type CallProviderDTO,
  type CallSentiment,
  type CallStatus,
  type CallTrackingNumberDTO,
  type Platform,
  type Role,
} from "@ashniva/shared";
import express, { Router, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { Readable } from "node:stream";
import { z } from "zod";
import { config } from "../config";
import { badRequest, HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { workspaceAccounts } from "./analytics.service";
import { dayStart, nextDay } from "./leads.routes";

const TOKEN_PREFIX = "ct_live_";
const inboundBase = "/api/inbound/telephony";
const PAGE_SIZE = 50;

// ───────── Public webhooks ─────────

export const telephonyWebhookRouter = Router();
telephonyWebhookRouter.use(
  rateLimit({ windowMs: 60_000, limit: 1200, keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""), standardHeaders: "draft-8", legacyHeaders: false }),
  express.urlencoded({ extended: false, limit: "200kb" }),
);

async function providerByToken(req: Request) {
  const token = String(req.params.token ?? "");
  const p = token.startsWith(TOKEN_PREFIX)
    ? await prisma.callProvider.findUnique({ where: { webhookTokenHash: sha256(token) }, include: { workspace: { select: { archivedAt: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } } })
    : null;
  if (!p) throw new HttpError(404, "NOT_FOUND", "This call webhook address is wrong or was replaced.");
  return { token, provider: p };
}

/** The addresses Twilio may have signed: the public base the team pasted into Twilio, and the one this request arrived on. */
function signedUrls(req: Request) {
  const bases = [process.env.TELEPHONY_WEBHOOK_BASE, config().OAUTH_REDIRECT_BASE, config().WEB_URL, `${req.protocol}://${req.get("host")}`].filter((b): b is string => !!b).map((b) => b.replace(/\/+$/, ""));
  return [...new Set(bases.map((b) => `${b}${req.originalUrl}`))];
}

const paramsOf = (req: Request): Record<string, unknown> => (req.method === "GET" ? {} : ((req.body ?? {}) as Record<string, unknown>));
const bodyOf = (req: Request): Record<string, unknown> => (req.method === "GET" ? (req.query as Record<string, unknown>) : ((req.body ?? {}) as Record<string, unknown>));

/** Reads and authenticates one webhook. Throws 401/403 for one that isn't genuine. */
async function readEvent(req: Request, provider: CallProvider): Promise<{ event: CallEvent | null; verified: boolean }> {
  const creds = credsOf(provider);
  if (provider.provider === "twilio") {
    if (!verifyTwilioSignature(creds.secret, req.get("x-twilio-signature"), signedUrls(req), paramsOf(req))) {
      throw new HttpError(401, "UNAUTHORIZED", "The X-Twilio-Signature doesn't match this account's auth token.");
    }
    const body = bodyOf(req);
    if (String(body.AccountSid ?? "") && String(body.AccountSid) !== provider.accountSid) throw new HttpError(403, "FORBIDDEN", "This call belongs to another Twilio account.");
    return { event: readTwilioEvent(body), verified: true };
  }
  // Exotel does not sign webhooks: listed source IPs, then Exotel's own record of the call.
  if (!ipAllowed(req.ip, provider.allowedIps)) throw new HttpError(403, "FORBIDDEN", "Calls are only taken from the IP addresses listed in call tracking settings.");
  const hook = readExotelEvent(bodyOf(req));
  if (!hook) return { event: null, verified: false };
  const check = await exotelCallDetails(creds, hook.externalId);
  if (check.found === false) throw new HttpError(401, "UNAUTHORIZED", "Exotel has no call with this CallSid on the connected account.");
  if (check.found === null) {
    await prisma.callProvider.update({ where: { id: provider.id }, data: { lastError: check.error } });
    return { event: hook, verified: false };
  }
  const d = check.event;
  // Exotel's record wins; a webhook's own dial outcome (Passthru after Connect) is kept when the record has none.
  const dialFromHook = hook.statusFrom === "dial" && d.statusFrom !== "dial";
  return {
    event: {
      ...hook,
      from: d.from ?? hook.from,
      to: d.to ?? hook.to,
      exophone: d.exophone ?? hook.exophone,
      outbound: d.outbound,
      status: dialFromHook ? hook.status : (d.status ?? hook.status),
      statusFrom: dialFromHook ? "dial" : d.statusFrom,
      durationSec: dialFromHook ? hook.durationSec : (d.durationSec ?? hook.durationSec),
      startedAt: d.startedAt ?? hook.startedAt,
      recordingUrl: d.recordingUrl ?? hook.recordingUrl,
    },
    verified: true,
  };
}

const inactive = (p: Awaited<ReturnType<typeof providerByToken>>["provider"]) => !!p.workspace.archivedAt || isOrgLocked(p.workspace.org);

async function handleEvent(req: Request, res: Response) {
  const { provider } = await providerByToken(req);
  const { event, verified } = await readEvent(req, provider);
  if (inactive(provider)) return void res.status(200).json({ status: "ignored" });
  if (!event) throw badRequest("Send the call's CallSid.");
  const out = await recordCallEvent(provider, event, { verified });
  if (!out) return void res.status(200).json({ status: "ignored", reason: "outgoing call" });
  res.status(200).json({ status: "ok", callId: out.call.id, created: out.created });
}

telephonyWebhookRouter.post("/:token", handleEvent);
telephonyWebhookRouter.get("/:token", async (req, res) => {
  // Without a query string: a check that the address works.
  if (!Object.keys(req.query).length) {
    const { provider } = await providerByToken(req);
    return void res.json({ status: "ok", provider: provider.provider });
  }
  await handleEvent(req, res);
});

/** E.164 with "+", or null. */
function e164(v: string | null, timezone: string | null) {
  const p = parsePhone(v, timezone === "Asia/Kolkata" ? { country: "IN" } : null);
  return p?.digits ? `+${p.digits}` : v ? `+${v.replace(/\D/g, "")}` : null;
}

async function handleVoice(req: Request, res: Response) {
  const { token, provider } = await providerByToken(req);
  if (provider.provider === "exotel" && !ipAllowed(req.ip, provider.allowedIps)) throw new HttpError(403, "FORBIDDEN", "Calls are only taken from the IP addresses listed in call tracking settings.");
  const { event, verified } = provider.provider === "twilio" ? await readEvent(req, provider) : { event: readExotelEvent(bodyOf(req)), verified: false };
  const live = !inactive(provider);
  // Logged as ringing now; the outcome follows in the events webhook. A Connect request isn't confirmed with Exotel yet (the call is still on).
  if (live && event) await recordCallEvent(provider, { ...event, status: "ringing", statusFrom: "call" }, { verified }).catch((err) => console.error("[calls] voice event not stored", err));
  const ws = await prisma.workspace.findUnique({ where: { id: provider.workspaceId }, select: { timezone: true } });
  const forwardTo = live ? e164(provider.forwardTo, ws?.timezone ?? null) : null;
  if (provider.provider === "twilio") {
    const base = (process.env.TELEPHONY_WEBHOOK_BASE || config().OAUTH_REDIRECT_BASE || config().WEB_URL).replace(/\/+$/, "");
    return void res.type("text/xml").send(twilioForwardTwiml({ forwardTo, record: provider.recordCalls, actionUrl: `${base}${inboundBase}/${token}` }));
  }
  // Exotel's Connect applet (dynamic URL): JSON with the numbers to dial, in order.
  if (!forwardTo) return void res.status(404).json({ error: { code: "NO_FORWARD_NUMBER", message: "No forwarding number is set." } });
  res.json({ fetch_after_attempt: false, destination: { numbers: [forwardTo] } });
}
telephonyWebhookRouter.post("/:token/voice", handleVoice);
telephonyWebhookRouter.get("/:token/voice", handleVoice);

// ───────── Inside a workspace ─────────

export const callTrackingRouter = Router({ mergeParams: true });

const recordingLimiter = rateLimit({ windowMs: 60_000, limit: 120, keyGenerator: (req) => req.userId ?? ipKeyGenerator(req.ip ?? ""), standardHeaders: "draft-8", legacyHeaders: false });
const paths = (token: string) => ({ events: `${inboundBase}/${token}`, voice: `${inboundBase}/${token}/voice` });

function providerDTO(p: CallProvider | null, extra: { webhookPaths?: CallProviderDTO["webhookPaths"] } = {}): CallProviderDTO {
  return {
    connected: !!p,
    provider: (p?.provider as CallProviderDTO["provider"]) ?? null,
    accountSid: p?.accountSid ?? null,
    apiHost: p?.apiHost ?? null,
    forwardTo: p?.forwardTo ?? null,
    recordCalls: p?.recordCalls ?? true,
    aiEnabled: p?.aiEnabled ?? false,
    qualifyLeads: p?.qualifyLeads ?? true,
    missedCallAlert: p?.missedCallAlert ?? true,
    allowedIps: p?.allowedIps ?? null,
    lastWebhookAt: p?.lastWebhookAt?.toISOString() ?? null,
    lastError: p?.lastError ?? null,
    aiAudioSupported: aiAudioSupported(),
    ...extra,
  };
}

const providerOf = (req: Request) => prisma.callProvider.findUnique({ where: { workspaceId: req.workspace!.id } });
const auditCall = (req: Request, action: string, entityId: string, entityName: string, changes?: Record<string, { from: unknown; to: unknown }>) =>
  audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action, entityType: "call_tracking", entityId, entityName, changes, ip: req.ip });

callTrackingRouter.get("/calls/provider", requirePermission("data:view"), async (req, res) => {
  res.json(providerDTO(await providerOf(req)));
});

/** Connects (or replaces the credentials of) the workspace's provider. The webhook address is kept unless the provider changes. */
callTrackingRouter.put("/calls/provider", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(callProviderConnectSchema, req.body);
  const apiHost = input.provider === "exotel" ? input.apiHost : null;
  const apiKey = input.provider === "exotel" ? input.apiKey : null;
  const check = await checkTelephonyCreds({ provider: input.provider, accountSid: input.accountSid, apiKey, secret: input.secret, apiHost });
  if (!check.ok) throw badRequest(check.message);
  const prev = await providerOf(req);
  const newToken = !prev || prev.provider !== input.provider ? `${TOKEN_PREFIX}${randomToken(24)}` : null;
  const data = { provider: input.provider, accountSid: input.accountSid, apiKey, apiHost, secretEnc: encryptSecret(input.secret), lastError: null, ...(newToken ? { webhookTokenHash: sha256(newToken) } : {}) };
  const row = prev
    ? await prisma.callProvider.update({ where: { id: prev.id }, data })
    : await prisma.callProvider.create({ data: { ...data, webhookTokenHash: sha256(newToken!), orgId: req.org!.id, workspaceId: req.workspace!.id, createdById: req.userId ?? null } });
  await auditCall(req, prev ? "calls.provider_updated" : "calls.provider_connected", row.id, input.provider === "twilio" ? "Twilio" : "Exotel");
  res.status(prev ? 200 : 201).json(providerDTO(row, newToken ? { webhookPaths: paths(newToken) } : {}));
});

/** A new webhook address (the old one stops working). Shown once. */
callTrackingRouter.post("/calls/provider/webhook", requirePermission("integrations:manage"), async (req, res) => {
  const prev = await providerOf(req);
  if (!prev) throw notFound("Call tracking provider");
  const token = `${TOKEN_PREFIX}${randomToken(24)}`;
  const row = await prisma.callProvider.update({ where: { id: prev.id }, data: { webhookTokenHash: sha256(token) } });
  await auditCall(req, "calls.webhook_replaced", row.id, row.provider);
  res.status(201).json(providerDTO(row, { webhookPaths: paths(token) }));
});

callTrackingRouter.delete("/calls/provider", requirePermission("integrations:manage"), async (req, res) => {
  const prev = await providerOf(req);
  if (!prev) throw notFound("Call tracking provider");
  await prisma.callProvider.delete({ where: { id: prev.id } });
  await auditCall(req, "calls.provider_disconnected", prev.id, prev.provider);
  res.status(204).end();
});

callTrackingRouter.patch("/calls/settings", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(callSettingsSchema, req.body);
  const prev = await providerOf(req);
  if (!prev) throw badRequest("Connect Exotel or Twilio first.");
  if (input.aiEnabled && !aiAudioSupported()) throw badRequest("The platform's AI provider can't transcribe calls. Gemini or OpenAI can; ask the platform administrator.");
  if (input.allowedIps && prev.provider !== "exotel") throw badRequest("Source IPs apply to Exotel only. Twilio's webhooks are signed.");
  const data = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  const row = await prisma.callProvider.update({ where: { id: prev.id }, data });
  const changes = Object.fromEntries(Object.keys(data).filter((k) => prev[k as keyof CallProvider] !== row[k as keyof CallProvider]).map((k) => [k, { from: prev[k as keyof CallProvider], to: row[k as keyof CallProvider] }]));
  if (Object.keys(changes).length) await auditCall(req, "calls.settings_changed", row.id, row.provider, changes);
  res.json(providerDTO(row));
});

// ───────── Tracking numbers ─────────

async function numberDTOs(workspaceId: string, rows: CallTrackingNumber[]): Promise<CallTrackingNumberDTO[]> {
  const campaignIds = rows.flatMap((r) => (r.campaignId ? [r.campaignId] : []));
  const propertyIds = rows.flatMap((r) => (r.propertyId ? [r.propertyId] : []));
  const [campaigns, sites, counts] = await Promise.all([
    campaignIds.length ? prisma.campaign.findMany({ where: { id: { in: campaignIds } }, select: { id: true, name: true } }) : [],
    propertyIds.length ? prisma.siteProperty.findMany({ where: { id: { in: propertyIds } }, select: { id: true, name: true } }) : [],
    prisma.call.groupBy({ by: ["trackingNumberId"], where: { workspaceId, startedAt: { gte: new Date(Date.now() - 30 * 86_400_000) }, trackingNumberId: { in: rows.map((r) => r.id) } }, _count: { _all: true } }),
  ]);
  const cName = new Map(campaigns.map((c) => [c.id, c.name]));
  const sName = new Map(sites.map((s) => [s.id, s.name]));
  const n = new Map(counts.map((c) => [c.trackingNumberId, c._count._all]));
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    label: r.label,
    kind: r.kind as CallTrackingNumberDTO["kind"],
    platform: r.platform as Platform | null,
    campaignId: r.campaignId,
    campaignName: r.campaignId ? (cName.get(r.campaignId) ?? null) : null,
    utmSource: r.utmSource,
    utmCampaign: r.utmCampaign,
    propertyId: r.propertyId,
    propertyName: r.propertyId ? (sName.get(r.propertyId) ?? null) : null,
    calls30d: n.get(r.id) ?? 0,
    createdAt: r.createdAt.toISOString(),
  }));
}

callTrackingRouter.get("/calls/numbers", requirePermission("data:view"), async (req, res) => {
  const rows = await prisma.callTrackingNumber.findMany({ where: { workspaceId: req.workspace!.id, archivedAt: null }, orderBy: { createdAt: "asc" } });
  res.json(await numberDTOs(req.workspace!.id, rows));
});

callTrackingRouter.post("/calls/numbers", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(callTrackingNumberSchema, req.body);
  const workspaceId = req.workspace!.id;
  const numberKey = callNumberKey(input.number)!;
  const active = await prisma.callTrackingNumber.findMany({ where: { workspaceId, archivedAt: null }, select: { numberKey: true } });
  if (active.length >= CALL_TRACKING_NUMBERS_MAX) throw badRequest(`A workspace can have ${CALL_TRACKING_NUMBERS_MAX} tracking numbers.`);
  if (active.some((a) => a.numberKey === numberKey)) throw badRequest("That number is already a tracking number.");
  const provider = await providerOf(req);
  if (provider?.forwardTo && callNumberKey(provider.forwardTo) === numberKey) throw badRequest("That is the forwarding number. A tracking number must be a different (virtual) number.");
  if (input.campaignId && !(await prisma.campaign.findFirst({ where: { id: input.campaignId, adAccount: { workspaceId } }, select: { id: true } }))) throw badRequest("That campaign isn't in this workspace.");

  const isPool = input.kind === "pool";
  const row = await prisma.$transaction(async (tx) => {
    let siteNumberId: string | null = null;
    let propertyId: string | null = null;
    if (isPool) {
      const site = await tx.siteProperty.findFirst({ where: { id: input.propertyId!, workspaceId, archivedAt: null } });
      if (!site) throw badRequest("Pick a website from this workspace.");
      const siteNumbers = await tx.siteCallNumber.findMany({ where: { propertyId: site.id, archivedAt: null }, select: { number: true } });
      if (siteNumbers.length >= SITE_CALL_NUMBERS_MAX) throw badRequest(`A website can show ${SITE_CALL_NUMBERS_MAX} tracking numbers.`);
      if (siteNumbers.some((s) => callNumberKey(s.number) === numberKey)) throw badRequest("That number is already on the website's list (Site analytics → Calls). Remove it there first.");
      // The site's number list is what the page script swaps in: the pool number joins it, with the same source rules.
      const sn = await tx.siteCallNumber.create({ data: { propertyId: site.id, number: input.number, label: input.label, matchSource: input.utmSource, matchCampaign: input.utmCampaign } });
      siteNumberId = sn.id;
      propertyId = site.id;
    }
    return tx.callTrackingNumber.create({
      data: {
        workspaceId,
        number: input.number,
        numberKey,
        label: input.label,
        kind: input.kind,
        platform: isPool ? null : input.platform,
        campaignId: isPool ? null : input.campaignId,
        utmSource: input.utmSource,
        utmCampaign: input.utmCampaign,
        propertyId,
        siteNumberId,
      },
    });
  });
  await auditCall(req, "calls.number_added", row.id, row.label ?? maskCallNumber(row.number) ?? row.number);
  res.status(201).json((await numberDTOs(workspaceId, [row]))[0]);
});

/** Archived, not erased: a call to it soon after is still credited. A pool number also leaves the website's list. */
callTrackingRouter.delete("/calls/numbers/:numberId", requirePermission("integrations:manage"), async (req, res) => {
  const row = await prisma.callTrackingNumber.findFirst({ where: { id: String(req.params.numberId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!row) throw notFound("Tracking number");
  const at = new Date();
  await prisma.$transaction([
    prisma.callTrackingNumber.update({ where: { id: row.id }, data: { archivedAt: at } }),
    ...(row.siteNumberId ? [prisma.siteCallNumber.updateMany({ where: { id: row.siteNumberId, archivedAt: null }, data: { archivedAt: at } })] : []),
  ]);
  await auditCall(req, "calls.number_removed", row.id, row.label ?? maskCallNumber(row.number) ?? row.number);
  res.status(204).end();
});

// ───────── Calls ─────────

const mayManage = (req: Request) => can(req.membership!.role as Role, "leads:manage");

async function callDTOs(req: Request, rows: Call[]): Promise<CallDTO[]> {
  const full = mayManage(req);
  const leadIds = rows.flatMap((r) => (r.leadId ? [r.leadId] : []));
  const numberIds = rows.flatMap((r) => (r.trackingNumberId ? [r.trackingNumberId] : []));
  const [leads, numbers] = await Promise.all([
    leadIds.length ? prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, name: true } }) : [],
    numberIds.length ? prisma.callTrackingNumber.findMany({ where: { id: { in: numberIds } }, select: { id: true, label: true, number: true } }) : [],
  ]);
  const leadName = new Map(leads.map((l) => [l.id, l.name]));
  const numberLabel = new Map(numbers.map((x) => [x.id, x.label ?? x.number]));
  return rows.map((c) => ({
    id: c.id,
    startedAt: c.startedAt.toISOString(),
    from: full ? c.fromNumber : maskCallNumber(c.fromNumber),
    to: c.toNumber,
    status: c.status as CallStatus,
    answered: c.answered,
    durationSec: c.durationSec,
    hasRecording: !!c.recordingUrl,
    verified: c.verified,
    numberLabel: c.trackingNumberId ? (numberLabel.get(c.trackingNumberId) ?? null) : null,
    leadId: c.leadId,
    leadName: c.leadId ? (leadName.get(c.leadId) ?? null) : null,
    newLead: c.newLead,
    platform: c.platform as Platform | null,
    campaignId: c.campaignId,
    campaignName: c.campaignName,
    sourceLabel: c.sourceLabel,
    clickIdType: c.clickIdType,
    aiStatus: c.aiStatus as CallAiStatus,
    aiError: c.aiError,
    intent: c.intent,
    qualified: c.qualified,
    summary: c.summary,
    sentiment: c.sentiment as CallSentiment | null,
    outcome: c.outcome as CallOutcome | null,
    nextStep: c.nextStep,
    transcript: full ? c.transcript : null,
  }));
}

callTrackingRouter.get("/calls", requirePermission("data:view"), async (req, res) => {
  const q = parse(callListQuery, req.query);
  if (!q.leadId && (q.from > q.to || Date.parse(q.to) - Date.parse(q.from) > 366 * 86_400_000)) throw badRequest("Pick a range of at most a year.");
  const workspaceId = req.workspace!.id;
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const digits = q.search?.replace(/\D/g, "") ?? "";
  const where: Prisma.CallWhereInput = {
    workspaceId,
    // A lead's own calls are listed whatever the date range.
    ...(q.leadId ? { leadId: q.leadId } : { startedAt: { gte: dayStart(q.from, ws.timezone), lt: dayStart(nextDay(q.to), ws.timezone) } }),
    ...(q.status ? { status: q.status } : {}),
    ...(q.qualified === "yes" ? { qualified: true } : q.qualified === "no" ? { qualified: false } : q.qualified === "unscored" ? { qualified: null } : {}),
    ...(q.outcome ? { outcome: q.outcome } : {}),
    ...(q.campaignId ? { campaignId: q.campaignId === "none" ? null : q.campaignId } : {}),
    ...(q.numberId ? { trackingNumberId: q.numberId } : {}),
    ...(digits.length >= 3 && mayManage(req) ? { fromNumber: { contains: digits.slice(-10) } } : {}),
  };
  const [rows, total, groups, avg] = await Promise.all([
    prisma.call.findMany({ where, orderBy: { startedAt: "desc" }, skip: (q.page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.call.count({ where }),
    prisma.call.groupBy({ by: ["status", "qualified"], where, _count: { _all: true } }),
    prisma.call.aggregate({ where: { ...where, answered: true }, _avg: { durationSec: true } }),
  ]);
  const sum = (f: (g: (typeof groups)[number]) => boolean) => groups.filter(f).reduce((s, g) => s + g._count._all, 0);
  const body: CallListDTO = {
    calls: await callDTOs(req, rows),
    total,
    page: q.page,
    pageSize: PAGE_SIZE,
    totals: {
      calls: sum(() => true),
      answered: sum((g) => g.status === "answered"),
      missed: sum((g) => g.status === "missed" || g.status === "busy"),
      qualified: sum((g) => g.qualified === true),
      avgDurationSec: Math.round(avg._avg.durationSec ?? 0),
    },
    timezone: ws.timezone,
  };
  res.json(body);
});

/** Calls, answered and qualified per campaign, against that campaign's spend: cost per qualified call. */
callTrackingRouter.get("/calls/by-campaign", requirePermission("data:view"), async (req, res) => {
  const q = parse(z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), platform: z.enum([...PLATFORMS, CRM_LEADS]).optional() }), req.query);
  if (q.from > q.to || Date.parse(q.to) - Date.parse(q.from) > 366 * 86_400_000) throw badRequest("Pick a range of at most a year.");
  const workspaceId = req.workspace!.id;
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true, currency: true } });
  const groups = await prisma.call.groupBy({
    by: ["campaignId", "campaignName", "platform", "status", "qualified"],
    where: { workspaceId, startedAt: { gte: dayStart(q.from, ws.timezone), lt: dayStart(nextDay(q.to), ws.timezone) }, ...(q.platform ? { platform: q.platform === CRM_LEADS ? null : q.platform } : {}) },
    _count: { _all: true },
  });
  const rows = new Map<string, CallCampaignRow>();
  for (const g of groups) {
    const key = g.campaignId ?? `name:${g.campaignName ?? ""}`;
    const r = rows.get(key) ?? { campaignId: g.campaignId, name: g.campaignName ?? "No campaign", platform: g.platform as Platform | null, spend: 0, calls: 0, answered: 0, qualified: 0, costPerQualifiedCall: null };
    r.calls += g._count._all;
    if (g.status === "answered") r.answered += g._count._all;
    if (g.qualified) r.qualified += g._count._all;
    rows.set(key, r);
  }
  const ids = [...rows.values()].flatMap((r) => (r.campaignId ? [r.campaignId] : []));
  if (ids.length) {
    const accounts = await workspaceAccounts(workspaceId);
    const fx = await fxContext(ws.currency, accounts, { from: q.from, to: q.to });
    const metrics = await prisma.metricDaily.findMany({
      where: { level: "CAMPAIGN", entityId: { in: ids }, adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) } },
      select: { entityId: true, adAccountId: true, date: true, spend: true },
    });
    for (const m of metrics) {
      const r = rows.get(m.entityId);
      if (r) r.spend += num(m.spend) * fx.accountFactor(m.adAccountId, m.date);
    }
  }
  const cents = (n: number) => Math.round(n * 100) / 100;
  const list = [...rows.values()].map((r) => ({ ...r, spend: cents(r.spend), costPerQualifiedCall: r.spend > 0 && r.qualified > 0 ? cents(r.spend / r.qualified) : null }));
  list.sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
  const t = list.reduce((s, r) => ({ ...s, spend: s.spend + r.spend, calls: s.calls + r.calls, answered: s.answered + r.answered, qualified: s.qualified + r.qualified }), {
    campaignId: null,
    name: "All calls",
    platform: null,
    spend: 0,
    calls: 0,
    answered: 0,
    qualified: 0,
    costPerQualifiedCall: null,
  } as CallCampaignRow);
  const body: CallCampaignReportDTO = { currency: ws.currency, rows: list, totals: { ...t, spend: cents(t.spend), costPerQualifiedCall: t.spend > 0 && t.qualified > 0 ? cents(t.spend / t.qualified) : null } };
  res.json(body);
});

async function callOf(req: Request) {
  const c = await prisma.call.findFirst({ where: { id: String(req.params.callId), workspaceId: req.workspace!.id } });
  if (!c) throw notFound("Call");
  return c;
}

callTrackingRouter.get("/calls/:callId", requirePermission("data:view"), async (req, res) => {
  res.json((await callDTOs(req, [await callOf(req)]))[0]);
});

/** The recording, fetched from the provider with the workspace's credentials on each play (never stored, never exposed). */
callTrackingRouter.get("/calls/:callId/recording", requirePermission("leads:manage"), recordingLimiter, async (req, res) => {
  const call = await callOf(req);
  if (!call.recordingUrl) throw notFound("Recording");
  const provider = await providerOf(req);
  if (!provider || provider.provider !== call.provider) throw badRequest("Connect the call's provider again to play its recording.");
  let upstream: globalThis.Response;
  try {
    upstream = await fetchRecording(credsOf(provider), call.recordingUrl, req.get("range"));
  } catch {
    throw new HttpError(502, "RECORDING_UNAVAILABLE", "The provider's recording could not be fetched.");
  }
  if (upstream.status === 404) throw notFound("Recording");
  if (!upstream.ok || !upstream.body) throw new HttpError(502, "RECORDING_UNAVAILABLE", `The provider answered ${upstream.status} for the recording.`);
  const type = upstream.headers.get("content-type") ?? "audio/mpeg";
  res.status(upstream.status === 206 ? 206 : 200);
  res.set({ "Content-Type": type.startsWith("audio/") ? type : "audio/mpeg", "Cache-Control": "private, no-store", "Accept-Ranges": "bytes", "Content-Disposition": "inline" });
  for (const h of ["content-length", "content-range"]) {
    const v = upstream.headers.get(h);
    if (v) res.set(h, v);
  }
  await auditCall(req, "calls.recording_played", call.id, maskCallNumber(call.fromNumber) ?? "Call").catch(() => undefined);
  Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream).pipe(res);
});

/** Transcribe and score (again) now. */
callTrackingRouter.post("/calls/:callId/score", requirePermission("leads:manage"), async (req, res) => {
  const call = await callOf(req);
  const provider = await providerOf(req);
  if (!provider?.aiEnabled) throw badRequest("Turn on AI call scoring in call tracking setup first.");
  if (!call.recordingUrl) throw badRequest("This call has no recording to score.");
  const row = await prisma.call.update({ where: { id: call.id }, data: { aiStatus: "queued", aiAttempts: 0, aiError: null } });
  await enqueueCallAi(call.id, Date.now()).catch((err) => console.error("[calls] AI job not queued (the sweep retries)", call.id, err));
  res.status(202).json((await callDTOs(req, [row]))[0]);
});
