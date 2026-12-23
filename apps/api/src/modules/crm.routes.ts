/**
 * Two-way CRM sync: connect HubSpot / Zoho CRM / Salesforce (OAuth) or LeadSquared (keys), map CRM stages to lead
 * statuses, sync now, the sync log, and the webhooks CRMs call when a record changes. The sync itself is in
 * @ashniva/core (crm-sync.ts).
 */
import { timingSafeEqual } from "node:crypto";
import {
  CRM_FEATURE,
  CrmError,
  assertNotLocked,
  audit,
  cancelCrmBackfill,
  crmConfigured,
  crmWebhookUrl,
  dayStartIn,
  decryptSecret,
  encryptSecret,
  ensureHubspotProperties,
  ensureZohoWatch,
  hubspotAuthorizeUrl,
  hubspotExchangeCode,
  isCrmError,
  leadSquaredVerify,
  listCrmStages,
  newWebhookKey,
  newWebhookSecret,
  publicBaseUrl,
  requestCrmPull,
  runCrmSync,
  salesforceAuthorizeUrl,
  salesforceExchangeCode,
  salesforcePkce,
  sha256,
  startCrmBackfill,
  startCrmImport,
  verifyHubspotSignature,
  withCrm,
  zohoAuthorizeUrl,
  zohoExchangeCode,
} from "@ashniva/core";
import { prisma, type CrmConnection } from "@ashniva/db";
import {
  CRM_INFO,
  CRM_PROVIDERS,
  can,
  crmBackfillSchema,
  crmImportSchema,
  crmSettingsSchema,
  leadSquaredConnectSchema,
  planHasFeature,
  suggestStageMap,
  type CrmConnectionDTO,
  type CrmOverviewDTO,
  type CrmProvider,
  type CrmStageMap,
  type CrmSyncLogDTO,
  type PlanId,
} from "@ashniva/shared";
import express, { Router } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config, oauthRedirectUri } from "../config";
import { badRequest, notFound, parse } from "../lib/errors";
import { logger } from "../lib/logger";
import { requireFeature, requirePermission } from "../middleware/auth";
import { authenticateRedirect } from "./integrations.routes";

const STATE_ISSUER = "ashniva-crm";
const redirectUri = (provider: CrmProvider) => oauthRedirectUri(`crm/${provider}`);
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const providerParam = z.enum(CRM_PROVIDERS.map((p) => p.toLowerCase()) as [string, ...string[]]).transform((p) => p.toUpperCase() as CrmProvider);

type WithCounts = CrmConnection & { _count?: { links: number }; writeBack?: { pending: number; failed: number; imported: number } };
const withCounts = { _count: { select: { links: true } } } as const;

/** Write-back waiting and given up, and leads brought in from the CRM, per connection. */
async function writeBackCounts(ids: string[]) {
  const [pending, failed, imported] = await Promise.all([
    prisma.crmLeadLink.groupBy({ by: ["connectionId"], where: { connectionId: { in: ids }, writeQueuedAt: { not: null } }, _count: { _all: true } }),
    prisma.crmLeadLink.groupBy({ by: ["connectionId"], where: { connectionId: { in: ids }, writeQueuedAt: null, writeError: { not: null } }, _count: { _all: true } }),
    prisma.crmLeadLink.groupBy({ by: ["connectionId"], where: { connectionId: { in: ids }, imported: true }, _count: { _all: true } }),
  ]);
  const of = (rows: { connectionId: string; _count: { _all: number } }[], id: string) => rows.find((p) => p.connectionId === id)?._count._all ?? 0;
  return (id: string) => ({ pending: of(pending, id), failed: of(failed, id), imported: of(imported, id) });
}
const dto = async (c: CrmConnection & { _count?: { links: number } }) => connectionDTO({ ...c, writeBack: (await writeBackCounts([c.id]))(c.id) });

function connectionDTO(c: WithCounts): CrmConnectionDTO {
  return {
    id: c.id,
    provider: c.provider,
    accountName: c.externalAccountName,
    status: c.status,
    pushEnabled: c.pushEnabled,
    pullEnabled: c.pullEnabled,
    writeBackEnabled: c.writeBackEnabled,
    importEnabled: c.importEnabled,
    importSince: (c.importSince ?? c.pushSince).toISOString(),
    importedLeads: c.writeBack?.imported ?? 0,
    stageMap: (c.stageMap ?? {}) as CrmStageMap,
    valueField: c.valueField,
    webhook: CRM_INFO[c.provider].webhooks === "none" ? null : { url: crmWebhookUrl(c), secretSet: Boolean(c.webhookSecretEnc), expiresAt: iso(c.webhookExpiresAt) },
    lastPulledAt: iso(c.lastPulledAt),
    lastPushedAt: iso(c.lastPushedAt),
    lastError: c.lastError,
    pausedAt: iso(c.pausedAt),
    pauseReason: c.pauseReason,
    linkedLeads: c._count?.links ?? 0,
    writeBack: { pending: c.writeBack?.pending ?? 0, failed: c.writeBack?.failed ?? 0 },
    backfill:
      c.backfillStatus && c.backfillFrom && c.backfillTo
        ? {
            status: c.backfillStatus as "RUNNING" | "DONE" | "CANCELLED",
            from: c.backfillFrom.toISOString(),
            to: c.backfillTo.toISOString(),
            total: c.backfillTotal,
            done: c.backfillDone,
            startedAt: iso(c.backfillStartedAt),
            finishedAt: iso(c.backfillFinishedAt),
          }
        : null,
    createdAt: c.createdAt.toISOString(),
  };
}

/** The CRM's own words for a failure, for the person connecting it. */
function crmProblem(err: unknown) {
  if (isCrmError(err)) return badRequest(err.message);
  return err;
}

interface Connected {
  accessToken?: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
  apiBase?: string | null;
  authBase?: string | null;
  credentials?: { accessKey: string; secretKey: string };
  accountId: string;
  accountName: string;
}

/**
 * Saves a new or renewed connection. A different CRM account in the same workspace starts over (links and cursor
 * cleared). Stage suggestions, HubSpot properties and Zoho notifications are set up on a best-effort basis.
 */
async function saveConnection(input: { orgId: string; workspaceId: string; userId: string; provider: CrmProvider } & Connected) {
  const existing = await prisma.crmConnection.findUnique({ where: { workspaceId_provider: { workspaceId: input.workspaceId, provider: input.provider } } });
  const sameAccount = existing?.externalAccountId === input.accountId;
  const data = {
    externalAccountId: input.accountId,
    externalAccountName: input.accountName,
    accessTokenEnc: input.accessToken ? encryptSecret(input.accessToken) : null,
    refreshTokenEnc: input.refreshToken ? encryptSecret(input.refreshToken) : sameAccount ? existing?.refreshTokenEnc ?? null : null,
    tokenExpiresAt: input.expiresAt ?? null,
    credentialsEnc: input.credentials ? encryptSecret(JSON.stringify(input.credentials)) : null,
    apiBase: input.apiBase ?? null,
    authBase: input.authBase ?? null,
    status: "ACTIVE" as const,
    pausedAt: null,
    pauseReason: null,
    failuresInRow: 0,
    lastError: null,
  };
  let conn: CrmConnection;
  if (existing && sameAccount) {
    conn = await prisma.crmConnection.update({ where: { id: existing.id }, data });
  } else {
    if (existing) await prisma.crmConnection.delete({ where: { id: existing.id } });
    conn = await prisma.crmConnection.create({
      data: {
        ...data,
        orgId: input.orgId,
        workspaceId: input.workspaceId,
        provider: input.provider,
        createdById: input.userId,
        webhookKey: newWebhookKey(),
        webhookSecretEnc: CRM_INFO[input.provider].webhooks === "none" ? null : encryptSecret(newWebhookSecret()),
        valueField: CRM_INFO[input.provider].defaultValueField,
      },
    });
  }
  const notes: string[] = [];
  try {
    if (input.provider === "HUBSPOT") await withCrm(conn, (ctx) => ensureHubspotProperties(ctx));
  } catch (err) {
    notes.push(`Couldn't add the Ashniva fields to HubSpot contacts (${err instanceof Error ? err.message : String(err)}); leads still sync without them.`);
  }
  try {
    const stages = await listCrmStages(conn);
    const map = suggestStageMap(stages, (conn.stageMap ?? {}) as CrmStageMap, { fine: await usesStatusModel(conn.workspaceId) });
    conn = await prisma.crmConnection.update({ where: { id: conn.id }, data: { stageMap: map } });
  } catch (err) {
    notes.push(`Couldn't read the CRM's stages yet: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (input.provider === "ZOHO") {
    await ensureZohoWatch(conn).catch((err) => notes.push(`Zoho notifications are off (changes still arrive every 15 minutes): ${err instanceof Error ? err.message : String(err)}`));
  }
  if (notes.length) conn = await prisma.crmConnection.update({ where: { id: conn.id }, data: { lastError: notes.join(" ").slice(0, 500) } });
  await audit({ orgId: input.orgId, workspaceId: input.workspaceId, userId: input.userId, action: "crm.connected", entityType: "crm_connection", entityId: conn.id, entityName: `${CRM_INFO[input.provider].name}: ${input.accountName}` });
  return conn;
}

// ───────── Workspace routes ─────────

/** Mounted under /api/workspaces/:workspaceId after loadWorkspace. */
export const crmRouter = Router({ mergeParams: true });
const guard = [requirePermission("integrations:manage"), requireFeature(CRM_FEATURE)];

const findConn = async (workspaceId: string, id: string) => {
  const c = await prisma.crmConnection.findFirst({ where: { id, workspaceId } });
  if (!c) throw notFound("CRM connection");
  return c;
};

crmRouter.get("/crm", ...guard, async (req, res) => {
  const connections = await prisma.crmConnection.findMany({ where: { workspaceId: req.workspace!.id }, include: withCounts, orderBy: { createdAt: "asc" } });
  const counts = await writeBackCounts(connections.map((c) => c.id));
  const body: CrmOverviewDTO = { configured: crmConfigured(), connections: connections.map((c) => connectionDTO({ ...c, writeBack: counts(c.id) })) };
  res.json(body);
});

/** Starts the OAuth sign-in of HubSpot, Zoho CRM or Salesforce. */
crmRouter.post("/crm/:provider/authorize", ...guard, async (req, res) => {
  assertNotLocked(req.org!);
  const provider = parse(providerParam, req.params.provider);
  if (CRM_INFO[provider].connect !== "oauth") throw badRequest(`${CRM_INFO[provider].name} connects with keys, not a sign-in.`);
  if (!crmConfigured()[provider]) throw badRequest(`${CRM_INFO[provider].name} isn't switched on for this server yet. Ask your Ashniva administrator.`);
  const pkce = provider === "SALESFORCE" ? salesforcePkce() : null;
  const state = jwt.sign(
    { orgId: req.org!.id, userId: req.userId, workspaceId: req.workspace!.id, provider, ...(pkce ? { v: encryptSecret(pkce.verifier) } : {}) },
    config().OAUTH_STATE_SECRET,
    { expiresIn: "15m", issuer: STATE_ISSUER },
  );
  const uri = redirectUri(provider);
  const url = provider === "HUBSPOT" ? hubspotAuthorizeUrl(uri, state) : provider === "ZOHO" ? zohoAuthorizeUrl(uri, state) : salesforceAuthorizeUrl(uri, state, pkce!.challenge);
  res.json({ url });
});

/** LeadSquared: access key + secret key + region. The keys are checked before they are saved. */
crmRouter.post("/crm/leadsquared", ...guard, async (req, res) => {
  assertNotLocked(req.org!);
  const input = parse(leadSquaredConnectSchema, req.body);
  try {
    await leadSquaredVerify({ accessToken: "", apiBase: input.host, keys: { accessKey: input.accessKey, secretKey: input.secretKey }, valueField: null });
  } catch (err) {
    if (err instanceof CrmError && (err.kind === "AUTH" || err.kind === "INVALID" || err.kind === "PERMISSION")) throw badRequest("LeadSquared didn't accept these keys for that region. Check both keys and the region in Settings → API and Webhooks.");
    throw crmProblem(err);
  }
  const conn = await saveConnection({
    orgId: req.org!.id,
    workspaceId: req.workspace!.id,
    userId: req.userId!,
    provider: "LEADSQUARED",
    credentials: { accessKey: input.accessKey, secretKey: input.secretKey },
    apiBase: input.host,
    accountId: `${input.host}:${sha256(input.accessKey).slice(0, 16)}`,
    accountName: `LeadSquared (${input.host.replace(".leadsquared.com", "")})`,
  });
  // The webhook header value is shown once, here.
  res.status(201).json({ connection: connectionDTO(conn), webhookSecret: conn.webhookSecretEnc ? decryptSecret(conn.webhookSecretEnc) : null });
});

const usesStatusModel = async (workspaceId: string) => (await prisma.leadSettings.findUnique({ where: { workspaceId }, select: { statusModel: true } }))?.statusModel === "SALES_OPS";

/** The CRM's stages, for the mapping screen. */
crmRouter.get("/crm/:id/stages", ...guard, async (req, res) => {
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  try {
    const options = await listCrmStages(conn);
    res.json({ options, suggested: suggestStageMap(options, {}, { fine: await usesStatusModel(conn.workspaceId) }) });
  } catch (err) {
    throw crmProblem(err);
  }
});

crmRouter.patch("/crm/:id", ...guard, async (req, res) => {
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  const input = parse(crmSettingsSchema, req.body);
  const updated = await prisma.crmConnection.update({
    where: { id: conn.id },
    data: {
      ...(input.pushEnabled !== undefined ? { pushEnabled: input.pushEnabled } : {}),
      ...(input.pullEnabled !== undefined ? { pullEnabled: input.pullEnabled } : {}),
      ...(input.writeBackEnabled !== undefined ? { writeBackEnabled: input.writeBackEnabled } : {}),
      ...(input.importEnabled !== undefined ? { importEnabled: input.importEnabled } : {}),
      ...(input.stageMap !== undefined ? { stageMap: input.stageMap } : {}),
      ...(input.valueField !== undefined ? { valueField: input.valueField || null } : {}),
    },
    include: withCounts,
  });
  // Turned off: what was waiting to be written back is dropped (turning it on again writes only later changes).
  if (input.writeBackEnabled === false && conn.writeBackEnabled) await prisma.crmLeadLink.updateMany({ where: { connectionId: conn.id, writeQueuedAt: { not: null } }, data: { writeQueuedAt: null, writePending: [] } });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ["pushEnabled", "pullEnabled", "writeBackEnabled", "importEnabled", "valueField", "stageMap"] as const) {
    if (input[k] !== undefined && JSON.stringify(conn[k]) !== JSON.stringify(updated[k])) changes[k] = { from: conn[k], to: updated[k] };
  }
  if (Object.keys(changes).length) await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "crm.settings_changed", entityType: "crm_connection", entityId: conn.id, entityName: CRM_INFO[conn.provider].name, changes, ip: req.ip });
  res.json(await dto(updated));
});

/** Push new leads and pull changes now. */
crmRouter.post("/crm/:id/sync", ...guard, async (req, res) => {
  assertNotLocked(req.org!);
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  if (conn.pausedAt) throw badRequest("Sync is paused. Resume it first.");
  if (conn.status !== "ACTIVE") throw badRequest(`Reconnect ${CRM_INFO[conn.provider].name} first.`);
  const result = await runCrmSync(conn.id, { forcePull: true });
  if (result.busy) throw badRequest("A sync is running right now. Try again in a minute.");
  res.json(result);
});

/** "Send existing leads": leads that arrived in the chosen days (workspace time zone), sent in batches by the worker. */
crmRouter.post("/crm/:id/backfill", ...guard, async (req, res) => {
  assertNotLocked(req.org!);
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  const input = parse(crmBackfillSchema, req.body);
  if (conn.status !== "ACTIVE") throw badRequest(`Reconnect ${CRM_INFO[conn.provider].name} first.`);
  if (conn.backfillStatus === "RUNNING") throw badRequest("Existing leads are already being sent. Stop that first to pick other days.");
  const tz = req.workspace!.timezone;
  const from = dayStartIn(input.from, tz);
  const next = new Date(Date.parse(`${input.to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const to = dayStartIn(next, tz);
  const total = await startCrmBackfill(conn, { from, to: new Date(Math.min(to.getTime(), Date.now())) });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "crm.backfill_started", entityType: "crm_connection", entityId: conn.id, entityName: CRM_INFO[conn.provider].name, changes: { range: { from: null, to: `${input.from} – ${input.to}` }, leads: { from: null, to: total } }, ip: req.ip });
  const updated = await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id }, include: withCounts });
  res.status(202).json(await dto(updated));
});

crmRouter.delete("/crm/:id/backfill", ...guard, async (req, res) => {
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  if (await cancelCrmBackfill(conn)) {
    await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "crm.backfill_cancelled", entityType: "crm_connection", entityId: conn.id, entityName: CRM_INFO[conn.provider].name, ip: req.ip });
  }
  const updated = await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id }, include: withCounts });
  res.json(await dto(updated));
});

/** "Bring in existing CRM leads": lead records created in the CRM in the last N days come in as leads (the next pulls). */
crmRouter.post("/crm/:id/import", ...guard, async (req, res) => {
  assertNotLocked(req.org!);
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  const input = parse(crmImportSchema, req.body);
  const name = CRM_INFO[conn.provider].name;
  if (conn.status !== "ACTIVE") throw badRequest(`Reconnect ${name} first.`);
  if (conn.pausedAt) throw badRequest("Sync is paused. Resume it first.");
  if (!conn.pullEnabled) throw badRequest(`Turn on "Bring back stages" first: new ${name} leads come in with it.`);
  await startCrmImport(conn.id, input.days);
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "crm.import_started", entityType: "crm_connection", entityId: conn.id, entityName: name, changes: { days: { from: null, to: input.days } }, ip: req.ip });
  const updated = await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id }, include: withCounts });
  res.status(202).json(await dto(updated));
});

crmRouter.post("/crm/:id/resume", ...guard, async (req, res) => {
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  if (conn.status === "EXPIRED") throw badRequest(`Access to ${CRM_INFO[conn.provider].name} expired. Reconnect it.`);
  const updated = await prisma.crmConnection.update({ where: { id: conn.id }, data: { pausedAt: null, pauseReason: null, failuresInRow: 0 }, include: withCounts });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "crm.resumed", entityType: "crm_connection", entityId: conn.id, entityName: CRM_INFO[conn.provider].name, ip: req.ip });
  res.json(await dto(updated));
});

/** LeadSquared: a new webhook header value (shown once). The old one stops working. */
crmRouter.post("/crm/:id/webhook-secret", ...guard, async (req, res) => {
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  if (CRM_INFO[conn.provider].webhooks !== "manual") throw badRequest(`${CRM_INFO[conn.provider].name} sets up its own notifications.`);
  const secret = newWebhookSecret();
  await prisma.crmConnection.update({ where: { id: conn.id }, data: { webhookSecretEnc: encryptSecret(secret) } });
  res.json({ webhookSecret: secret, url: crmWebhookUrl(conn) });
});

crmRouter.get("/crm/:id/logs", ...guard, async (req, res) => {
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  const rows = await prisma.crmSyncLog.findMany({ where: { connectionId: conn.id }, orderBy: { createdAt: "desc" }, take: 100 });
  res.json(rows.map((r): CrmSyncLogDTO => ({ id: r.id, createdAt: r.createdAt.toISOString(), direction: r.direction, outcome: r.outcome, leadId: r.leadId, externalId: r.externalId, message: r.message })));
});

/** Disconnects. Leads stay as they are; what was pushed stays in the CRM. */
crmRouter.delete("/crm/:id", ...guard, async (req, res) => {
  const conn = await findConn(req.workspace!.id, String(req.params.id));
  await prisma.crmConnection.delete({ where: { id: conn.id } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "crm.disconnected", entityType: "crm_connection", entityId: conn.id, entityName: `${CRM_INFO[conn.provider].name}: ${conn.externalAccountName ?? ""}`, ip: req.ip });
  res.status(204).end();
});

// ───────── OAuth callback ─────────

const stateSchema = z.object({ orgId: z.string(), userId: z.string(), workspaceId: z.string(), provider: z.enum(CRM_PROVIDERS), v: z.string().optional() });

/** Mounted at /api/oauth/crm (before the ad platforms' /api/oauth/:platform/callback). */
export const crmCallbackRouter = Router();

crmCallbackRouter.get("/:provider/callback", async (req, res) => {
  const web = config().WEB_URL;
  const userId = await authenticateRedirect(req, res);
  if (!userId) return res.redirect(`${web}/login?error=session`);
  let state: z.infer<typeof stateSchema>;
  try {
    state = stateSchema.parse(jwt.verify(String(req.query.state ?? ""), config().OAUTH_STATE_SECRET, { issuer: STATE_ISSUER }));
  } catch {
    return res.redirect(`${web}/app?${new URLSearchParams({ crm_error: "The CRM sign-in request expired. Please try again." })}`);
  }
  const back = (params: Record<string, string>) => res.redirect(`${web}/w/${state.workspaceId}/integrations?${new URLSearchParams(params)}`);
  const name = CRM_INFO[state.provider].name;
  if (state.userId !== userId || String(req.params.provider).toUpperCase() !== state.provider) return back({ crm_error: "This sign-in doesn't match your session. Please try again." });
  if (req.query.error) return back({ crm_error: req.query.error === "access_denied" ? `You cancelled the ${name} sign-in.` : `${name} didn't grant access.` });
  const code = String(req.query.code ?? "");
  if (!code) return back({ crm_error: `${name} didn't send a sign-in code. Please try again.` });

  // Re-checked at completion: the role or plan may have changed during the sign-in.
  const membership = await prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId: state.orgId } }, include: { org: true } });
  if (!membership || !can(membership.role, "integrations:manage")) return back({ crm_error: "You no longer have permission to connect a CRM." });
  try {
    assertNotLocked(membership.org);
  } catch {
    return back({ crm_error: "Your plan is inactive. Update billing to connect a CRM." });
  }
  if (!planHasFeature(membership.org.plan as PlanId, CRM_FEATURE)) return back({ crm_error: "CRM sync isn't included in your plan." });
  const workspace = await prisma.workspace.findFirst({ where: { id: state.workspaceId, orgId: state.orgId }, select: { id: true } });
  if (!workspace) return back({ crm_error: "That workspace no longer exists." });

  try {
    const uri = redirectUri(state.provider);
    const connected =
      state.provider === "HUBSPOT"
        ? await hubspotExchangeCode(code, uri)
        : state.provider === "ZOHO"
          ? await zohoExchangeCode(code, uri, String(req.query["accounts-server"] ?? "https://accounts.zoho.com"))
          : await salesforceExchangeCode(code, uri, state.v ? decryptSecret(state.v) : "");
    await saveConnection({ orgId: state.orgId, workspaceId: state.workspaceId, userId, provider: state.provider, ...connected });
    return back({ crm_connected: name });
  } catch (err) {
    logger.error({ err }, "CRM sign-in failed");
    return back({ crm_error: isCrmError(err) ? err.message.slice(0, 200) : `Couldn't finish the ${name} sign-in. Please try again.` });
  }
});

// ───────── Webhooks ─────────

const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Mounted at /api/inbound/crm before the JSON parser: HubSpot signs the raw body. */
export const crmWebhookRouter = Router();
crmWebhookRouter.use(express.raw({ type: () => true, limit: "512kb" }));

const rawOf = (req: express.Request) => (Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "");
const jsonOf = (raw: string): unknown => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

/** HubSpot app webhooks (one address for every portal): v3 signature with the app's client secret. */
crmWebhookRouter.post("/hubspot", async (req, res) => {
  const raw = rawOf(req);
  const ok = verifyHubspotSignature({
    method: req.method,
    uri: `${publicBaseUrl()}${req.originalUrl}`,
    rawBody: raw,
    timestamp: req.get("X-HubSpot-Request-Timestamp"),
    signature: req.get("X-HubSpot-Signature-v3"),
  });
  if (!ok) return void res.status(401).json({ error: "Invalid signature" });
  const events = jsonOf(raw);
  const portals = [...new Set((Array.isArray(events) ? events : []).map((e: { portalId?: unknown }) => String(e?.portalId ?? "")).filter(Boolean))];
  const conns = portals.length ? await prisma.crmConnection.findMany({ where: { provider: "HUBSPOT", externalAccountId: { in: portals }, status: "ACTIVE", pausedAt: null }, select: { id: true } }) : [];
  for (const c of conns) {
    await prisma.crmSyncLog.create({ data: { connectionId: c.id, direction: "webhook", outcome: "RECEIVED", message: `${Array.isArray(events) ? events.length : 0} change(s)` } });
    await requestCrmPull(c.id);
  }
  res.status(200).json({ ok: true });
});

/** Zoho CRM notifications: the token we set when turning them on must come back, with the channel id. */
crmWebhookRouter.post("/zoho/:key", async (req, res) => {
  const conn = await prisma.crmConnection.findUnique({ where: { webhookKey: String(req.params.key) } });
  const body = jsonOf(rawOf(req)) as { token?: string; channel_id?: string | number; module?: string; ids?: unknown[] } | null;
  if (!conn || conn.provider !== "ZOHO" || !conn.webhookSecretEnc || !body?.token || !sameSecret(String(body.token), decryptSecret(conn.webhookSecretEnc)) || (conn.webhookChannelId && String(body.channel_id) !== conn.webhookChannelId)) {
    return void res.status(401).json({ error: "Unknown notification" });
  }
  if (conn.status === "ACTIVE" && !conn.pausedAt) {
    await prisma.crmSyncLog.create({ data: { connectionId: conn.id, direction: "webhook", outcome: "RECEIVED", message: `${body.module ?? "Record"}: ${Array.isArray(body.ids) ? body.ids.length : 0} change(s)` } });
    await requestCrmPull(conn.id);
  }
  res.status(200).json({ ok: true });
});

/** LeadSquared webhooks carry no signature; the secret goes in the custom header X-Ashniva-Token set up in LeadSquared. */
crmWebhookRouter.post("/leadsquared/:key", async (req, res) => {
  const conn = await prisma.crmConnection.findUnique({ where: { webhookKey: String(req.params.key) } });
  const token = req.get("X-Ashniva-Token") ?? "";
  if (!conn || conn.provider !== "LEADSQUARED" || !conn.webhookSecretEnc || !token || !sameSecret(token, decryptSecret(conn.webhookSecretEnc))) {
    return void res.status(401).json({ error: "Unknown webhook" });
  }
  if (conn.status === "ACTIVE" && !conn.pausedAt) {
    await prisma.crmSyncLog.create({ data: { connectionId: conn.id, direction: "webhook", outcome: "RECEIVED", message: String(req.query.eventType ?? "Lead change").slice(0, 100) } });
    await requestCrmPull(conn.id);
  }
  res.status(200).json({ ok: true });
});

