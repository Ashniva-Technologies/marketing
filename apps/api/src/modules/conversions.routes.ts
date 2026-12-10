/**
 * Conversions API: where lead stages are sent, what was sent, and retrying it.
 * Owners and admins set it up; anyone who manages leads can retry; everyone in the workspace can look.
 */
import {
  assertFeature,
  audit,
  backfillConversions,
  connectors,
  DATA_MANAGER_SCOPE_MISSING,
  encryptSecret,
  getConnectorAuth,
  hasDataManagerScope,
  mappingsOf,
  OFFLINE_EVENT_PREFIX,
  retryConversions,
  sendTestConversion,
  sweepConversions,
} from "@ashniva/core";
import { prisma, type ConversionDestination, type ConversionEvent, type Prisma } from "@ashniva/db";
import {
  conversionDestinationSchema,
  conversionEventsQuery,
  googleConversionSchema,
  type ConversionGoogleDTO,
  conversionToggleSchema,
  DEFAULT_CONVERSION_MAPPINGS,
  googleRequestCheck,
  planHasFeature,
  type ConversionDatasetDTO,
  type ConversionDestinationDTO,
  type ConversionEventDTO,
  type ConversionEventDetailDTO,
  type ConversionOverviewDTO,
  type ConversionStatsDTO,
  type PlanId,
} from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

/** Mounted under /api/workspaces/:workspaceId after loadWorkspace. */
export const conversionsRouter = Router({ mergeParams: true });

const DAY_MS = 86_400_000;

const toDestination = (d: ConversionDestination): ConversionDestinationDTO => ({
  id: d.id,
  platform: "META",
  connectionId: d.connectionId,
  datasetId: d.datasetId,
  datasetName: d.datasetName,
  hasOwnToken: Boolean(d.tokenEnc),
  testEventCode: d.testEventCode,
  mappings: mappingsOf(d),
  enabled: d.enabled,
  privacyAccepted: Boolean(d.privacyAckAt),
  pausedAt: d.pausedAt?.toISOString() ?? null,
  pauseReason: d.pauseReason,
  lastTestAt: d.lastTestAt?.toISOString() ?? null,
});

const findGoogle = (workspaceId: string) => prisma.conversionDestination.findUnique({ where: { workspaceId_platform: { workspaceId, platform: "GOOGLE" } } });

async function googleOf(workspaceId: string): Promise<ConversionGoogleDTO> {
  const [d, accounts, ws] = await Promise.all([
    findGoogle(workspaceId),
    prisma.adAccount.findMany({
      where: { workspaceId, platform: "GOOGLE" },
      select: { id: true, name: true, externalId: true, connectionId: true, connection: { select: { mode: true, scopes: true } } },
    }),
    prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { googleUploadApi: true } }),
  ]);
  const [customer, action] = d?.datasetId.split(":") ?? [];
  const picked = accounts.find((a) => a.externalId === customer && a.connectionId === d?.connectionId);
  return {
    adAccountId: picked?.id ?? null,
    conversionActionId: action ?? null,
    mappings: d ? mappingsOf(d) : DEFAULT_CONVERSION_MAPPINGS,
    enabled: d?.enabled ?? false,
    privacyAccepted: Boolean(d?.privacyAckAt),
    pausedAt: d?.pausedAt?.toISOString() ?? null,
    pauseReason: d?.pauseReason ?? null,
    api: ws.googleUploadApi,
    consentGranted: Boolean(d?.adConsentAt),
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, dataManagerReady: hasDataManagerScope(a.connection) })),
  };
}

const find = (workspaceId: string) => prisma.conversionDestination.findUnique({ where: { workspaceId_platform: { workspaceId, platform: "META" } } });

async function existing(workspaceId: string) {
  const d = await find(workspaceId);
  if (!d) throw notFound("Conversions setup");
  return d;
}

/** Meta logins that have an ad account in this workspace: the only ones it may send with. */
const workspaceConnections = (workspaceId: string) =>
  prisma.platformConnection.findMany({
    where: { platform: "META", adAccounts: { some: { workspaceId } } },
    orderBy: { createdAt: "asc" },
    include: { adAccounts: { where: { workspaceId } } },
  });

async function stats(workspaceId: string, timezone: string): Promise<ConversionStatsDTO> {
  const rows = await prisma.conversionEvent.findMany({
    where: { workspaceId, createdAt: { gte: new Date(Date.now() - 14 * DAY_MS) } },
    select: { status: true, createdAt: true, matchKeys: true, durationMs: true },
  });
  const dayOf = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const week = rows.filter((r) => r.createdAt.getTime() >= Date.now() - 7 * DAY_MS);
  const count = (s: ConversionEvent["status"]) => week.filter((r) => r.status === s).length;
  const sent = week.filter((r) => r.status === "SENT");
  const share = (key: string) => (sent.length ? Math.round((sent.filter((r) => r.matchKeys.includes(key)).length / sent.length) * 100) : null);
  const times = sent.flatMap((r) => (r.durationMs == null ? [] : [r.durationMs])).sort((a, b) => a - b);

  const daily = Array.from({ length: 14 }, (_, i) => ({ date: dayOf.format(new Date(Date.now() - (13 - i) * DAY_MS)), sent: 0, failed: 0 }));
  const byDate = new Map(daily.map((d) => [d.date, d]));
  for (const r of rows) {
    const d = byDate.get(dayOf.format(r.createdAt));
    if (d && r.status === "SENT") d.sent++;
    if (d && r.status === "FAILED") d.failed++;
  }
  const last = await prisma.conversionEvent.findFirst({ where: { workspaceId, status: "SENT" }, orderBy: { sentAt: "desc" }, select: { sentAt: true } });
  return {
    sent: sent.length,
    failed: count("FAILED"),
    skipped: count("SKIPPED"),
    queued: count("QUEUED") + count("SENDING"),
    matchLeadId: share("lead_id"),
    matchEmail: share("email"),
    matchPhone: share("phone"),
    medianMs: times.length ? times[Math.floor(times.length / 2)]! : null,
    daily,
    lastSentAt: last?.sentAt?.toISOString() ?? null,
  };
}

conversionsRouter.get("/conversions", async (req, res) => {
  const workspaceId = req.workspace!.id;
  const [destination, connections, run, ws] = await Promise.all([
    find(workspaceId),
    workspaceConnections(workspaceId),
    prisma.syncRun.findFirst({
      where: { status: "SUCCESS", connection: { platform: "META", mode: "LIVE", adAccounts: { some: { workspaceId } } } },
      orderBy: { startedAt: "desc" },
      select: { stats: true },
    }),
    prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true, currency: true } }),
  ]);
  const body: ConversionOverviewDTO = {
    available: planHasFeature(req.org!.plan as PlanId, "conversions_api"),
    destination: destination ? toDestination(destination) : null,
    connections: connections.map((c) => ({ id: c.id, name: c.externalUserName ?? "Meta account", sample: c.mode === "DEMO", active: c.status === "ACTIVE" })),
    stats: await stats(workspaceId, ws.timezone),
    leadsError: (run?.stats as { leadsError?: string } | null)?.leadsError ?? null,
    currency: ws.currency,
    google: await googleOf(workspaceId),
  };
  res.json(body);
});

conversionsRouter.get("/conversions/datasets", requirePermission("integrations:manage"), async (req, res) => {
  const { connectionId } = parse(z.object({ connectionId: z.string().min(1).max(50) }), req.query);
  const connection = (await workspaceConnections(req.workspace!.id)).find((c) => c.id === connectionId);
  if (!connection) throw notFound("Meta account");
  const connector = connectors().get("META", connection.mode);
  const found = new Map<string, ConversionDatasetDTO>();
  try {
    const auth = await getConnectorAuth(connection);
    for (const account of connection.adAccounts) {
      const rows = await connector.listDatasets!(auth, { externalId: account.externalId, currency: account.currency });
      for (const r of rows) found.set(r.id, r);
    }
  } catch (err) {
    throw badRequest(`Couldn't read datasets from Meta: ${err instanceof Error ? err.message : "unknown error"}`);
  }
  res.json([...found.values()]);
});

conversionsRouter.put("/conversions/destination", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "conversions_api");
  const input = parse(conversionDestinationSchema, req.body);
  const workspaceId = req.workspace!.id;
  const before = await find(workspaceId);
  if (input.connectionId && !(await workspaceConnections(workspaceId)).some((c) => c.id === input.connectionId)) {
    throw badRequest("Pick a Meta account that has an ad account in this workspace.");
  }
  const keepsToken = input.accessToken === undefined ? Boolean(before?.tokenEnc) : Boolean(input.accessToken);
  if (!input.connectionId && !keepsToken) throw badRequest("Pick a Meta account, or paste the dataset's access token.");

  const data = {
    connectionId: input.connectionId,
    datasetId: input.datasetId,
    datasetName: input.datasetName ?? null,
    testEventCode: input.testEventCode || null,
    mappings: input.mappings as unknown as Prisma.InputJsonValue,
    privacyAckAt: input.privacyAccepted ? (before?.privacyAckAt ?? new Date()) : null,
    ...(input.accessToken === undefined ? {} : { tokenEnc: input.accessToken ? encryptSecret(input.accessToken) : null }),
    // Withdrawing the privacy confirmation stops sending.
    ...(input.privacyAccepted ? {} : { enabled: false }),
  };
  const saved = await prisma.conversionDestination.upsert({
    where: { workspaceId_platform: { workspaceId, platform: "META" } },
    create: { ...data, orgId: req.org!.id, workspaceId, platform: "META" },
    update: data,
  });
  await audit({
    orgId: req.org!.id,
    workspaceId,
    userId: req.userId,
    action: before ? "conversions.updated" : "conversions.created",
    entityType: "conversions",
    entityId: saved.id,
    entityName: saved.datasetName ?? saved.datasetId,
    ip: req.ip,
  });
  res.json(toDestination(saved));
});

conversionsRouter.put("/conversions/google", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "conversions_api");
  const input = parse(googleConversionSchema, req.body);
  const workspaceId = req.workspace!.id;
  const account = await prisma.adAccount.findFirst({ where: { id: input.adAccountId, workspaceId, platform: "GOOGLE" }, include: { connection: { select: { mode: true, scopes: true } } } });
  if (!account) throw badRequest("Pick a Google Ads account in this workspace.");
  if (input.enabled && !input.privacyAccepted) throw badRequest("Confirm that your privacy policy covers sharing lead data first.");
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { googleUploadApi: true } });
  const api = input.api ?? ws.googleUploadApi;
  // Every send would fail the same way until the Google sign-in allows the Data Manager API.
  if (input.enabled && api === "DATA_MANAGER" && !hasDataManagerScope(account.connection)) throw badRequest(DATA_MANAGER_SCOPE_MISSING);
  const login = (account.meta as { loginCustomerId?: string } | null)?.loginCustomerId;
  const before = await findGoogle(workspaceId);
  const data = {
    connectionId: account.connectionId,
    datasetId: [account.externalId, input.conversionActionId, ...(login ? [login] : [])].join(":"),
    datasetName: account.name,
    mappings: input.mappings as unknown as Prisma.InputJsonValue,
    privacyAckAt: input.privacyAccepted ? (before?.privacyAckAt ?? new Date()) : null,
    // Left out keeps what was confirmed before; consent is never assumed.
    adConsentAt: input.consentGranted === undefined ? (before?.adConsentAt ?? null) : input.consentGranted ? (before?.adConsentAt ?? new Date()) : null,
    enabled: input.enabled && input.privacyAccepted,
    ...(input.enabled ? { pausedAt: null, pauseReason: null, failuresInRow: 0 } : {}),
  };
  const saved = await prisma.conversionDestination.upsert({
    where: { workspaceId_platform: { workspaceId, platform: "GOOGLE" } },
    create: { ...data, orgId: req.org!.id, workspaceId, platform: "GOOGLE" },
    update: data,
  });
  await audit({ orgId: req.org!.id, workspaceId, userId: req.userId, action: before ? "conversions.updated" : "conversions.created", entityType: "conversions", entityId: saved.id, entityName: `Google: ${account.name}`, ip: req.ip });
  if (api !== ws.googleUploadApi) {
    // Workspace-wide: Customer Match lists follow the same choice.
    await prisma.workspace.update({ where: { id: workspaceId }, data: { googleUploadApi: api } });
    await audit({ orgId: req.org!.id, workspaceId, userId: req.userId, action: "conversions.google_api_changed", entityType: "conversions", entityId: saved.id, entityName: api === "DATA_MANAGER" ? "Google: Data Manager API" : "Google: legacy Google Ads API", ip: req.ip });
  }
  res.json(await googleOf(workspaceId));
});

conversionsRouter.post("/conversions/test", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "conversions_api");
  const d = await existing(req.workspace!.id);
  res.json(await sendTestConversion(d.id));
});

/** Turns sending on or off. Turning on also resumes a paused destination. */
conversionsRouter.post("/conversions/toggle", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(conversionToggleSchema, req.body);
  const d = await existing(req.workspace!.id);
  if (input.enabled) {
    assertFeature(req.org!, "conversions_api");
    if (!d.privacyAckAt) throw badRequest("Confirm that your privacy policy covers sharing lead data first.");
    if (!d.tokenEnc && !d.connectionId) throw badRequest("Reconnect the Meta account, or paste the dataset's access token.");
  }
  const saved = await prisma.conversionDestination.update({
    where: { id: d.id },
    data: { enabled: input.enabled, pausedAt: null, pauseReason: null, failuresInRow: 0 },
  });
  await audit({
    orgId: req.org!.id,
    workspaceId: req.workspace!.id,
    userId: req.userId,
    action: input.enabled ? "conversions.enabled" : "conversions.disabled",
    entityType: "conversions",
    entityId: d.id,
    entityName: d.datasetName ?? d.datasetId,
    ip: req.ip,
  });
  let queued = 0;
  if (input.enabled) {
    if (d.pausedAt) await sweepConversions({ destinationId: d.id, olderThanMs: 0 });
    if (input.backfill) queued = await backfillConversions(req.workspace!.id);
  }
  res.json({ destination: toDestination(saved), queued });
});

async function toEvents(rows: ConversionEvent[]): Promise<ConversionEventDTO[]> {
  const leads = await prisma.lead.findMany({
    where: { id: { in: rows.flatMap((r) => (r.leadId ? [r.leadId] : [])) } },
    select: { id: true, name: true, email: true, phone: true, campaignName: true, workspaceId: true },
  });
  const byId = new Map(leads.map((l) => [l.id, l]));
  return rows.map((r) => {
    // A lead that has since moved to another workspace is no longer shown here.
    const found = r.leadId ? byId.get(r.leadId) : undefined;
    const lead = found?.workspaceId === r.workspaceId ? found : undefined;
    const website = !r.leadId && !!r.propertyId;
    // Offline sales import: the event id is "offline:<order number>".
    const offline = r.eventId.startsWith(OFFLINE_EVENT_PREFIX);
    const check = googleRequestCheck(r.googleRequestState);
    return {
      id: r.id,
      source: offline ? "offline" : website ? "website" : "lead",
      leadId: lead?.id ?? null,
      leadName: offline && !lead ? `Store sale ${r.eventId.slice(OFFLINE_EVENT_PREFIX.length)}` : website ? "Website visitor" : lead ? lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || "Unnamed lead" : "Removed lead",
      campaignName: lead?.campaignName ?? null,
      stage: r.stage,
      eventName: r.eventName,
      // On its way counts as queued until the platform answers.
      status: r.status === "SENDING" ? "QUEUED" : r.status,
      error: r.error,
      attempts: r.attempts,
      durationMs: r.durationMs,
      simulated: r.simulated,
      predicted: r.predicted,
      createdAt: r.createdAt.toISOString(),
      sentAt: r.sentAt?.toISOString() ?? null,
      // Only while the row still holds that outcome: a rejected event put back in the queue waits for a new answer.
      googleCheck: (check === "REJECTED" ? r.status === "FAILED" : r.status === "SENT") ? check : null,
    };
  });
}

conversionsRouter.get("/conversions/events", async (req, res) => {
  const q = parse(conversionEventsQuery, req.query);
  const workspaceId = req.workspace!.id;
  const matching = q.search
    ? await prisma.lead.findMany({
        where: { workspaceId, OR: ["name", "email", "phone", "campaignName"].map((k) => ({ [k]: { contains: q.search, mode: "insensitive" as const } })) },
        select: { id: true },
        take: 500,
      })
    : null;
  const rows = await prisma.conversionEvent.findMany({
    where: { workspaceId, ...(q.status ? { status: q.status === "QUEUED" ? { in: ["QUEUED" as const, "SENDING" as const] } : q.status } : {}), ...(matching ? { leadId: { in: matching.map((l) => l.id) } } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: q.limit,
  });
  res.json(await toEvents(rows));
});

conversionsRouter.get("/conversions/events/:eventRowId", async (req, res) => {
  const row = await prisma.conversionEvent.findFirst({ where: { id: String(req.params.eventRowId), workspaceId: req.workspace!.id } });
  if (!row) throw notFound("Event");
  const [event] = await toEvents([row]);
  const body: ConversionEventDetailDTO = { ...event!, eventId: row.eventId, matchKeys: row.matchKeys, payload: row.payload, response: row.response };
  res.json(body);
});

conversionsRouter.post("/conversions/events/:eventRowId/retry", requirePermission("leads:manage"), async (req, res) => {
  assertFeature(req.org!, "conversions_api");
  const queued = await retryConversions(req.workspace!.id, [String(req.params.eventRowId)]);
  if (!queued) throw badRequest("This event can't be sent again. It may be older than 7 days, already sent, or sending is off.");
  res.json({ queued });
});

conversionsRouter.post("/conversions/retry-failed", requirePermission("leads:manage"), async (req, res) => {
  assertFeature(req.org!, "conversions_api");
  res.json({ queued: await retryConversions(req.workspace!.id) });
});
