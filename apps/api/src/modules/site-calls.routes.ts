/**
 * Call and WhatsApp tracking for a site.
 *  - Public: POST /api/collect/calls hands a visit its tracking number (the script swaps it onto the page).
 *  - Public: POST /api/inbound/calls/:token takes a call-tracking provider's call log (Exotel, Knowlarity, Twilio and
 *    similar JSON or form posts) and ties the call to the visit that was shown the number. GET with the call in the
 *    query string works too, since Exotel's Passthru applet sends its call details that way.
 *  - Workspace: manage the numbers and read the Calls & WhatsApp report.
 */
import { audit, CONVERSION_MAX_AGE_MS, markFirstContact, onLeadsArrived, queueLeadConversions, randomToken, sha256 } from "@ashniva/core";
import { prisma, Prisma, type SiteCallNumber, type SiteProperty } from "@ashniva/db";
import {
  CHANNEL_LABELS,
  SITE_CALL_NUMBERS_MAX,
  SITE_CALL_WINDOW_MS,
  channelOf,
  dateRangeQuery,
  phoneKey,
  siteCallNumberSchema,
  siteCallSettingsSchema,
  updateSiteCallNumberSchema,
  type Channel,
  type SiteCallNumberDTO,
  type SiteCallSettingsDTO,
  type SiteCallsReportDTO,
} from "@ashniva/shared";
import cors from "cors";
import express, { Router, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { badRequest, HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { originAllowed } from "./site-collect.routes";

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|monitor|curl|wget|python-requests|facebookexternalhit|preview/i;
const n = (v: unknown) => Number(v ?? 0);
const last10 = (v: string | null | undefined) => (v ? v.replace(/\D/g, "").slice(-10) : "");
const maskPhone = (v: string | null) => {
  const d = v ? v.replace(/\D/g, "") : "";
  return d.length >= 4 ? `••••${d.slice(-4)}` : null;
};

// ───────── Which number a visit sees ─────────

const low = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** A number's rules against what is known about the visit. -1 means it does not apply to this visit. */
export function numberScore(num: Pick<SiteCallNumber, "matchSource" | "matchCampaign">, v: { source: string; campaign: string; channel: Channel }): number {
  let score = 0;
  const src = low(num.matchSource);
  if (src) {
    if (src === v.source || src === v.channel || src === low(CHANNEL_LABELS[v.channel])) score++;
    else return -1;
  }
  const cmp = low(num.matchCampaign);
  if (cmp) {
    if (v.campaign.includes(cmp)) score++;
    else return -1;
  }
  return score;
}

const visitSchema = z.object({
  k: z.string().min(10).max(80),
  v: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/),
  s: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/),
  us: z.string().max(100).optional().nullable(),
  um: z.string().max(100).optional().nullable(),
  uc: z.string().max(150).optional().nullable(),
  ci: z.enum(["gclid", "fbclid", "msclkid", "ttclid", "li_fat_id"]).optional().nullable(),
  r: z.string().max(500).optional().nullable(),
});

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function assign(property: SiteProperty, visit: z.infer<typeof visitSchema>): Promise<SiteCallNumber | null> {
  const mine = await prisma.siteCallAssignment.findUnique({ where: { propertyId_sessionId: { propertyId: property.id, sessionId: visit.s } }, include: { number: true } });
  if (mine && !mine.number.archivedAt) return mine.number;
  const numbers = await prisma.siteCallNumber.findMany({ where: { propertyId: property.id, archivedAt: null }, orderBy: { createdAt: "asc" } });
  if (!numbers.length) return null;
  let host: string | null = null;
  try {
    host = visit.r ? new URL(visit.r).hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    host = null;
  }
  const own = property.domain.replace(/:\d+$/, "");
  if (host && (host === own || host.endsWith(`.${own}`))) host = null;
  const channel = channelOf({ utmMedium: visit.um, utmSource: visit.us, clickIdType: visit.ci, referrerHost: host });
  const facts = { source: low(visit.us) || low(host), campaign: low(visit.uc), channel };
  const scored = numbers.map((num) => ({ num, score: numberScore(num, facts) })).filter((x) => x.score >= 0);
  const best = Math.max(-1, ...scored.map((x) => x.score));
  const pool = scored.filter((x) => x.score === best).map((x) => x.num);
  if (!pool.length) return null;
  // The number shown least recently goes next, so concurrent visitors seldom share one.
  const recent = await prisma.siteCallAssignment.groupBy({ by: ["numberId"], where: { numberId: { in: pool.map((x) => x.id) } }, _max: { createdAt: true } });
  const at = new Map(recent.map((r) => [r.numberId, r._max.createdAt?.getTime() ?? 0]));
  const chosen = [...pool].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0))[0]!;
  try {
    await prisma.siteCallAssignment.create({ data: { propertyId: property.id, numberId: chosen.id, visitorId: visit.v, sessionId: visit.s } });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    const again = await prisma.siteCallAssignment.findUnique({ where: { propertyId_sessionId: { propertyId: property.id, sessionId: visit.s } }, include: { number: true } });
    if (again) return again.number;
  }
  if (Math.random() < 0.02) void prisma.siteCallAssignment.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 3 * 86_400_000) } } }).catch(() => undefined);
  return chosen;
}

const anyOrigin = cors({ origin: "*", methods: ["GET", "POST", "OPTIONS"], maxAge: 86_400 });
const publicLimiter = rateLimit({
  windowMs: 60_000,
  limit: 600,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests." } },
});

async function numberFor(req: Request, res: Response) {
  const parsed = visitSchema.safeParse(typeof req.body === "string" ? safeJson(req.body) : req.body);
  if (!parsed.success) return void res.status(400).json({ error: { code: "BAD_REQUEST", message: "That request could not be read." } });
  const property = await prisma.siteProperty.findUnique({ where: { publicKey: parsed.data.k } });
  const none = () => void res.set("Cache-Control", "no-store").json({});
  if (!property || property.archivedAt || !property.callMainNumber || !originAllowed(req.get("origin"), property.domain, property.linkedDomains) || BOT.test(req.get("user-agent") ?? "")) return none();
  const num = await assign(property, parsed.data);
  if (!num) return none();
  res.set("Cache-Control", "no-store").json({ main: property.callMainNumber, sel: property.callSelector ?? "", num: num.number });
}

/** The page script's request for its tracking number. Mounted before the app-wide CORS rule, since any website may call it. */
export function mountSiteCalls(app: express.Express) {
  app.post("/api/collect/calls", anyOrigin, publicLimiter, express.text({ type: "*/*", limit: "8kb" }), (req, res, next) => {
    numberFor(req, res).catch(next);
  });
}

// ───────── The call log from a provider ─────────

const plain = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
const ALIASES = {
  id: ["callsid", "callid", "sid", "uuid", "callreference", "uniqueid", "recordid", "externalid", "id"],
  from: ["from", "fromnumber", "caller", "callernumber", "callerid", "callfrom", "customernumber", "customerno", "customerphone", "cli", "ani", "calleridnumber", "callerphone"],
  to: ["to", "tonumber", "called", "callednumber", "callto", "dialednumber", "destinationnumber", "knowlaritynumber", "dispnumber", "virtualnumber", "trackingnumber", "didnumber", "dnis", "exophone", "calledno", "did", "destination"],
  // Seconds first: Twilio also sends Duration, which is in minutes (rounded up), so plain "duration" comes last.
  duration: ["callduration", "dialcallduration", "conversationduration", "talktime", "billsec", "billableseconds", "durationseconds", "duration"],
  // The dialled leg's outcome (Twilio <Dial>, Exotel Connect) says more than the parent call's status.
  status: ["dialcallstatus", "callstatus", "status", "businesscalltype", "disposition", "callresult", "callstate"],
  answered: ["answered", "isanswered", "connected"],
  direction: ["direction", "calldirection", "calltype"],
  time: ["starttime", "startstamp", "callstart", "calltime", "startedat", "timestamp", "time", "createdat", "datetime", "calldate", "date"],
} as const;

function flatten(body: unknown, into = new Map<string, unknown>(), depth = 0) {
  if (!body || typeof body !== "object" || Array.isArray(body) || depth > 2) return into;
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, into, depth + 1);
    else if (!into.has(plain(k)) && v !== null && v !== undefined && v !== "") into.set(plain(k), v);
  }
  return into;
}

/** "2026-12-09 10:30:00" or "2026-12-09T10:30:00": a wall-clock time with no zone. */
const NAIVE_TIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(:\d{2}(\.\d+)?)?)$/;

/**
 * Exotel and Knowlarity are Indian providers and send wall-clock times in IST (e.g. Exotel's StartTime
 * "2026-12-09 10:30:00"), so those are read at +05:30 whatever the server's own timezone is.
 */
const IST_PROVIDER_KEYS = ["callfrom", "callto", "dialwhomnumber", "currenttime", "knowlaritynumber", "dispnumber", "businesscalltype"];

function parseTime(v: unknown, naiveOffset: string | null): Date {
  const now = new Date();
  let t: number | null = null;
  if (typeof v === "number" || (typeof v === "string" && /^\d{9,13}(\.\d+)?$/.test(v.trim()))) {
    const x = Number(v);
    t = x < 1e11 ? x * 1000 : x;
  } else if (typeof v === "string") {
    const naive = naiveOffset ? NAIVE_TIME.exec(v.trim()) : null;
    const x = Date.parse(naive ? `${naive[1]}T${naive[2]}${naiveOffset}` : v.trim());
    if (!Number.isNaN(x)) t = x;
  }
  // A provider's clock running ahead, or no usable time, means "just now".
  return t === null || t > now.getTime() + 300_000 ? now : new Date(t);
}

export interface ReadCall {
  externalId: string | null;
  from: string | null;
  to: string | null;
  durationSec: number;
  answered: boolean;
  outbound: boolean;
  calledAt: Date;
}

/** Exotel Passthru CallType values: only "completed" means someone talked. */
const EXOTEL_CALL_TYPES = /^(call-attempt|completed|client-hangup|incomplete|voicemail)$/;

/** Reads one call out of whatever field names the provider uses. */
export function readCall(body: unknown): ReadCall {
  const map = flatten(body);
  const take = (name: keyof typeof ALIASES) => {
    for (const a of ALIASES[name]) if (map.has(a)) return map.get(a);
    return undefined;
  };
  const str = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) || null : null);
  const durRaw = take("duration");
  const durationSec = Math.max(0, Math.min(86_400, Math.round(Number(durRaw) || 0)));
  // Exotel's Passthru sends the outcome as CallType (its CallStatus is the live state); elsewhere CallType is the direction.
  const exotelType = low(str(map.get("calltype"), 40));
  const dialled = low(str(map.get("dialcallstatus"), 40));
  const status = dialled || (EXOTEL_CALL_TYPES.test(exotelType) ? exotelType : "") || low(str(take("status"), 40));
  const flag = take("answered");
  const yes = /(complete|answer|connect|success|bridge|in-?progress)/.test(status);
  const no = /(no-?answer|unanswer|miss|busy|fail|cancel|not|incomplete|call-attempt|client-hangup|voicemail|abandon|reject)/.test(status);
  let answered: boolean;
  if (typeof flag === "boolean") answered = flag;
  else if (typeof flag === "string" && /^(true|false|yes|no|1|0)$/i.test(flag.trim())) answered = /^(true|yes|1)$/i.test(flag.trim());
  else if (yes || no) answered = yes && !no;
  // A status we don't know (e.g. Knowlarity's "Phone"): a call with talk time was answered.
  else answered = durationSec > 0;
  const direction = low(str(take("direction"), 30));
  return {
    externalId: str(take("id"), 80),
    from: str(take("from"), 40),
    to: str(take("to"), 40),
    durationSec,
    answered,
    outbound: /^(out|outbound|outgoing|click-?to-?call)/.test(direction),
    calledAt: parseTime(take("time"), IST_PROVIDER_KEYS.some((k) => map.has(k)) ? "+05:30" : null),
  };
}

const inboundLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests." } },
});

export const callLogRouter = Router();
callLogRouter.use(inboundLimiter, express.urlencoded({ extended: false, limit: "100kb" }));

const tokenOf = (req: Request) => String(req.params.token ?? "").trim();
async function propertyByToken(token: string) {
  const property = token.startsWith("cw_live_") ? await prisma.siteProperty.findUnique({ where: { callTokenHash: sha256(token) }, include: { workspace: true } }) : null;
  if (!property || property.archivedAt || property.workspace.archivedAt) throw new HttpError(401, "UNAUTHORIZED", "This call webhook address is wrong or has been replaced.");
  return property;
}

// Without a query string: lets a provider (or a person) check that the address works without logging a call.
// With one: a call log sent as GET, like Exotel's Passthru applet (answered 200, which its flow reads as success).
callLogRouter.get("/:token", async (req, res) => {
  const p = await propertyByToken(tokenOf(req));
  if (!Object.keys(req.query).length) return void res.json({ status: "ok", site: p.name });
  await logCall(p, req.query, res, 200);
});

callLogRouter.post("/:token", async (req, res) => {
  const property = await propertyByToken(tokenOf(req));
  const body: unknown = req.body;
  if (!body || typeof body !== "object" || !Object.keys(body).length) throw badRequest("Send the call as a JSON or form body.");
  await logCall(property, body, res, 201);
});

async function logCall(property: Awaited<ReturnType<typeof propertyByToken>>, body: unknown, res: Response, loggedStatus: 200 | 201) {
  const call = readCall(body);
  if (call.outbound) return void res.status(200).json({ status: "ignored", reason: "outgoing call" });
  if (!call.to) throw badRequest("Send the number that was called, as to, called or the like.");

  const fromKey = call.from ? phoneKey(call.from) : null;
  const toKey = last10(call.to);
  const numbers = await prisma.siteCallNumber.findMany({ where: { propertyId: property.id } });
  const dialled = toKey.length >= 7 ? numbers.find((x) => last10(x.number) === toKey) : undefined;
  const externalId = call.externalId ?? `auto:${sha256(`${fromKey ?? ""}|${toKey}|${call.calledAt.toISOString().slice(0, 19)}`).slice(0, 24)}`;

  let row;
  try {
    row = await prisma.siteCall.create({
      data: { propertyId: property.id, externalId, calledAt: call.calledAt, fromMasked: maskPhone(call.from), toNumber: call.to, durationSec: call.durationSec, answered: call.answered },
    });
  } catch (err) {
    // The provider sent the same call again: it is stored once.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return void res.status(200).json({ status: "duplicate" });
    throw err;
  }

  // The visit that was shown this number most recently before the call.
  const seen = dialled
    ? await prisma.siteCallAssignment.findFirst({
        where: { propertyId: property.id, numberId: dialled.id, createdAt: { gte: new Date(call.calledAt.getTime() - SITE_CALL_WINDOW_MS), lte: new Date(call.calledAt.getTime() + 300_000) } },
        orderBy: { createdAt: "desc" },
      })
    : null;
  const landing = seen
    ? await prisma.siteEvent.findFirst({ where: { propertyId: property.id, sessionId: seen.sessionId, type: "pageview" }, orderBy: { createdAt: "asc" }, select: { utmCampaign: true } })
    : null;

  let leadId: string | null = null;
  let newLead = false;
  if (fromKey && call.from) {
    const near = await prisma.lead.findMany({ where: { workspaceId: property.workspaceId, phone: { contains: fromKey.slice(-4) } }, select: { id: true, phone: true }, take: 100 });
    leadId = near.find((l) => l.phone && phoneKey(l.phone) === fromKey)?.id ?? null;
    if (!leadId) {
      const lead = await prisma.lead.create({
        data: {
          orgId: property.orgId,
          workspaceId: property.workspaceId,
          externalId: `call:${property.id}:${externalId}`,
          source: "Phone call",
          formName: "Phone call",
          campaignName: landing?.utmCampaign ?? null,
          phone: call.from.slice(0, 40),
          fields: { "Number called": [call.to], "Call answered": [call.answered ? "yes" : "no"], "Call length (seconds)": [String(call.durationSec)] },
          createdTime: call.calledAt,
        },
      });
      leadId = lead.id;
      newLead = true;
    }
  }
  if (seen) {
    if (fromKey) {
      const phoneHash = sha256(fromKey);
      const have = await prisma.siteIdentity.findFirst({ where: { propertyId: property.id, visitorId: seen.visitorId, phoneHash }, select: { id: true } });
      if (!have) await prisma.siteIdentity.create({ data: { propertyId: property.id, visitorId: seen.visitorId, phoneHash } });
    }
    await prisma.siteEvent.create({
      data: { propertyId: property.id, createdAt: call.calledAt, visitorId: seen.visitorId, sessionId: seen.sessionId, type: "event", name: "call", props: { answered: call.answered, sec: call.durationSec } },
    });
  }
  await prisma.siteCall.update({ where: { id: row.id }, data: { visitorId: seen?.visitorId ?? null, sessionId: seen?.sessionId ?? null, leadId } });
  // After the visit's identity is saved: that phone hash is how the lead finds the visit's ad click (fbclid or gclid).
  // Speed to lead: a new caller is checked, routed and timed; an answered call from a known lead is a first contact.
  if (newLead && leadId) await onLeadsArrived([leadId]);
  else if (leadId && call.answered) await markFirstContact(leadId, "call", call.calledAt).catch((err) => console.error("[leads] first contact not saved", leadId, err));
  if (newLead && leadId && Date.now() - call.calledAt.getTime() < CONVERSION_MAX_AGE_MS) {
    await queueLeadConversions([leadId], call.calledAt).catch((err) => console.error("[conversions] call lead not queued", leadId, err));
  }
  res.status(loggedStatus).json({ status: "logged", matched: !!seen, leadId });
}

// ───────── Settings and report, inside a workspace ─────────

export const siteCallsRouter = Router({ mergeParams: true });

async function propertyOf(req: Request) {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw notFound("Site");
  return p;
}

const numberDTO = (x: SiteCallNumber, shown7d: number): SiteCallNumberDTO => ({
  id: x.id,
  number: x.number,
  label: x.label,
  matchSource: x.matchSource,
  matchCampaign: x.matchCampaign,
  createdAt: x.createdAt.toISOString(),
  shown7d,
});

async function settingsOf(p: SiteProperty): Promise<SiteCallSettingsDTO> {
  const numbers = await prisma.siteCallNumber.findMany({ where: { propertyId: p.id, archivedAt: null }, orderBy: { createdAt: "asc" } });
  const shown = await prisma.siteCallAssignment.groupBy({ by: ["numberId"], where: { propertyId: p.id, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }, _count: true });
  const by = new Map(shown.map((s) => [s.numberId, s._count]));
  return { mainNumber: p.callMainNumber, selector: p.callSelector, webhookReady: !!p.callTokenHash, numbers: numbers.map((x) => numberDTO(x, by.get(x.id) ?? 0)) };
}

const base = "/site/properties/:propertyId/calls";

siteCallsRouter.get(`${base}/settings`, requirePermission("data:view"), async (req, res) => {
  res.json(await settingsOf(await propertyOf(req)));
});

siteCallsRouter.patch(`${base}/settings`, requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(siteCallSettingsSchema, req.body);
  const p = await propertyOf(req);
  const updated = await prisma.siteProperty.update({ where: { id: p.id }, data: { callMainNumber: input.mainNumber, callSelector: input.selector } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.call_settings", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.json(await settingsOf(updated));
});

siteCallsRouter.post(`${base}/numbers`, requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(siteCallNumberSchema, req.body);
  const p = await propertyOf(req);
  const active = await prisma.siteCallNumber.findMany({ where: { propertyId: p.id, archivedAt: null }, select: { number: true } });
  if (active.length >= SITE_CALL_NUMBERS_MAX) throw badRequest(`A site can have ${SITE_CALL_NUMBERS_MAX} tracking numbers.`);
  if (active.some((x) => last10(x.number) === last10(input.number))) throw badRequest("That number is already in the list.");
  if (p.callMainNumber && last10(p.callMainNumber) === last10(input.number)) throw badRequest("That is the site's main number. Tracking numbers must be different.");
  const row = await prisma.siteCallNumber.create({ data: { propertyId: p.id, ...input } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.call_number_added", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(201).json(numberDTO(row, 0));
});

siteCallsRouter.patch(`${base}/numbers/:numberId`, requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(updateSiteCallNumberSchema, req.body);
  const p = await propertyOf(req);
  const found = await prisma.siteCallNumber.findFirst({ where: { id: String(req.params.numberId), propertyId: p.id, archivedAt: null } });
  if (!found) throw notFound("Number");
  const row = await prisma.siteCallNumber.update({ where: { id: found.id }, data: input });
  res.json(numberDTO(row, 0));
});

/** Archived, not erased: a call to it a minute from now can still be traced to its visit. */
siteCallsRouter.delete(`${base}/numbers/:numberId`, requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  const { count } = await prisma.siteCallNumber.updateMany({ where: { id: String(req.params.numberId), propertyId: p.id, archivedAt: null }, data: { archivedAt: new Date() } });
  if (!count) throw notFound("Number");
  res.status(204).end();
});

/** Makes a new webhook address (replacing any earlier one). Only its hash is kept, so it is shown once. */
siteCallsRouter.post(`${base}/webhook`, requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  const token = `cw_live_${randomToken(24)}`;
  await prisma.siteProperty.update({ where: { id: p.id }, data: { callTokenHash: sha256(token) } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.call_webhook_created", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(201).json({ token, path: `/api/inbound/calls/${token}` });
});

siteCallsRouter.get(`${base}/report`, requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const q = parse(dateRangeQuery, req.query);
  if (Date.parse(q.to) - Date.parse(q.from) > 366 * 86_400_000) throw badRequest("Pick a range of at most a year.");
  const tz = req.workspace!.timezone || "UTC";
  const local = Prisma.sql`(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})`;
  const w = Prisma.sql`"propertyId" = ${p.id}
    AND "createdAt" >= (${q.from}::date - 1) AND "createdAt" < (${q.to}::date + 2)
    AND ${local}::date >= ${q.from}::date AND ${local}::date <= ${q.to}::date`;

  const [clicks, pages, calls, recent] = await Promise.all([
    prisma.$queryRaw<{ sessionId: string; name: string; c: bigint }[]>`
      SELECT "sessionId", name, count(*) AS c FROM site_events WHERE ${w} AND type = 'event' AND name IN ('call_click', 'whatsapp_click') GROUP BY 1, 2 LIMIT 20000`,
    prisma.$queryRaw<{ path: string; calls: bigint; wa: bigint }[]>`
      SELECT path, count(*) FILTER (WHERE name = 'call_click') AS calls, count(*) FILTER (WHERE name = 'whatsapp_click') AS wa
      FROM site_events WHERE ${w} AND type = 'event' AND name IN ('call_click', 'whatsapp_click') AND path IS NOT NULL GROUP BY path ORDER BY count(*) DESC LIMIT 15`,
    prisma.$queryRaw<{ sessionId: string | null; answered: boolean; c: bigint }[]>`SELECT "sessionId", answered, count(*) AS c FROM site_calls WHERE ${w} GROUP BY 1, 2 LIMIT 20000`,
    prisma.siteCall.findMany({ where: { propertyId: p.id, calledAt: { gte: new Date(`${q.from}T00:00:00Z`), lt: new Date(Date.parse(`${q.to}T00:00:00Z`) + 2 * 86_400_000) } }, orderBy: { calledAt: "desc" }, take: 10 }),
  ]);

  const ids = [...new Set([...clicks.map((c) => c.sessionId), ...calls.flatMap((c) => (c.sessionId ? [c.sessionId] : [])), ...recent.flatMap((c) => (c.sessionId ? [c.sessionId] : []))])].slice(0, 5000);
  const views = ids.length
    ? await prisma.siteEvent.findMany({
        where: { propertyId: p.id, sessionId: { in: ids }, type: "pageview", channel: { not: null } },
        orderBy: { createdAt: "asc" },
        distinct: ["sessionId"],
        select: { sessionId: true, channel: true, utmCampaign: true },
      })
    : [];
  const how = new Map(views.map((v) => [v.sessionId, v]));
  const labelOf = (sessionId: string | null) => {
    const v = sessionId ? how.get(sessionId) : undefined;
    return { label: v?.utmCampaign || (v?.channel ? CHANNEL_LABELS[v.channel as Channel] : null) || "Unknown source", channel: (v?.channel as Channel | undefined) ?? null };
  };

  const rows = new Map<string, SiteCallsReportDTO["rows"][number]>();
  const row = (sessionId: string | null) => {
    const { label, channel } = labelOf(sessionId);
    if (!rows.has(label)) rows.set(label, { label, channel, callClicks: 0, whatsappClicks: 0, calls: 0, answered: 0 });
    return rows.get(label)!;
  };
  for (const c of clicks) row(c.sessionId)[c.name === "call_click" ? "callClicks" : "whatsappClicks"] += n(c.c);
  for (const c of calls) {
    const r = row(c.sessionId);
    r.calls += n(c.c);
    if (c.answered) r.answered += n(c.c);
  }
  const sum = (f: (c: (typeof calls)[number]) => boolean) => calls.filter(f).reduce((s, c) => s + n(c.c), 0);
  const dto: SiteCallsReportDTO = {
    totals: {
      callClicks: clicks.filter((c) => c.name === "call_click").reduce((s, c) => s + n(c.c), 0),
      whatsappClicks: clicks.filter((c) => c.name === "whatsapp_click").reduce((s, c) => s + n(c.c), 0),
      calls: sum(() => true),
      answered: sum((c) => c.answered),
      unmatched: sum((c) => !c.sessionId),
    },
    rows: [...rows.values()].sort((a, b) => b.callClicks + b.whatsappClicks + b.calls - (a.callClicks + a.whatsappClicks + a.calls)).slice(0, 20),
    pages: pages.map((x) => ({ path: x.path, callClicks: n(x.calls), whatsappClicks: n(x.wa) })),
    recent: recent.map((c) => ({ at: c.calledAt.toISOString(), from: c.fromMasked, to: c.toNumber, answered: c.answered, durationSec: c.durationSec, label: c.sessionId ? labelOf(c.sessionId).label : null, leadId: c.leadId })),
  };
  res.json(dto);
});
