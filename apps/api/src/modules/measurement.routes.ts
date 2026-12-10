/**
 * Measurement: GA4 + Search Console import (read-only Google sign-in, property/site per workspace, sync, reports),
 * "Why did this change?" (root cause analysis + optional AI narrative) and the marketing mix model (runs, offline
 * channel spend, budget split). Workspace routes are mounted under /api/workspaces/:workspaceId after loadWorkspace;
 * the Google sign-in callback is mounted at /api/oauth/google-analytics.
 */
import {
  GoogleAnalyticsError,
  analyticsAccessToken,
  analyticsScopes,
  assertNotLocked,
  audit,
  decryptSecret,
  encryptSecret,
  exchangeGoogleAnalyticsCode,
  getAutomationQueue,
  getGa4Property,
  googleAnalyticsAuthorizeUrl,
  googleAnalyticsConfigured,
  googleAnalyticsUser,
  listGa4Properties,
  listGscSites,
  queueMmmRun,
  revokeGoogleAnalytics,
  rootCauseAnalysis,
  rootCauseNarrative,
  searchAnalyticsReport,
  toMmmRunDTO,
  toOfflineSpendDTO,
  toSearchLinkDTO,
} from "@ashniva/core";
import { prisma, type DataConnection } from "@ashniva/db";
import {
  allocateMmmBudget,
  can,
  mmmAllocateSchema,
  mmmOfflineSpendSchema,
  mmmSettingsSchema,
  rcaQuerySchema,
  searchAnalyticsLinkSchema,
  searchReportQuerySchema,
  type MmmOverviewDTO,
  type MmmResultDTO,
  type Role,
  type SearchAnalyticsConnectionDTO,
  type SearchAnalyticsSetupDTO,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config, oauthRedirectUri } from "../config";
import { badRequest, notFound, parse } from "../lib/errors";
import { logger } from "../lib/logger";
import { requirePermission } from "../middleware/auth";
import { authenticateRedirect } from "./integrations.routes";

const STATE_ISSUER = "ashniva-google-analytics";
const redirectUri = () => oauthRedirectUri("google-analytics");
const MAX_OFFLINE_ROWS = 500;

const connectionDTO = (c: DataConnection): SearchAnalyticsConnectionDTO => ({ id: c.id, email: c.externalUserName, status: c.status, lastError: c.lastError, scopes: analyticsScopes(c.scopes) });

/** Google's refusal in words for the person setting things up. */
function googleProblem(err: unknown) {
  if (err instanceof GoogleAnalyticsError) {
    if (err.kind === "PERMISSION") return badRequest(`This Google account doesn't have access. ${err.message}`);
    return badRequest(err.message);
  }
  return err;
}

export const measurementRouter = Router({ mergeParams: true });

// ───────── GA4 + Search Console: setup ─────────

measurementRouter.get("/search-analytics/setup", requirePermission("data:view"), async (req, res) => {
  const [connections, link] = await Promise.all([
    prisma.dataConnection.findMany({ where: { orgId: req.org!.id, kind: "GOOGLE_ANALYTICS", status: { not: "REVOKED" } }, orderBy: { createdAt: "asc" } }),
    prisma.searchAnalyticsLink.findUnique({ where: { workspaceId: req.workspace!.id } }),
  ]);
  const canEdit = can(req.membership!.role as Role, "integrations:manage");
  const body: SearchAnalyticsSetupDTO = { configured: googleAnalyticsConfigured(), connections: canEdit ? connections.map(connectionDTO) : [], link: link ? toSearchLinkDTO(link) : null, canEdit };
  res.json(body);
});

/** Starts the read-only Google sign-in (GA4 + Search Console). */
measurementRouter.post("/search-analytics/authorize", requirePermission("integrations:manage"), async (req, res) => {
  if (!googleAnalyticsConfigured()) throw badRequest("Google Analytics import isn't switched on yet. Ask your Ashniva administrator to add the Google OAuth keys.");
  const { connectionId } = parse(z.object({ connectionId: z.string().max(40).optional() }), req.body ?? {});
  const existing = connectionId ? await prisma.dataConnection.findFirst({ where: { id: connectionId, orgId: req.org!.id, kind: "GOOGLE_ANALYTICS" } }) : null;
  const state = jwt.sign({ orgId: req.org!.id, userId: req.userId, workspaceId: req.workspace!.id }, config().OAUTH_STATE_SECRET, { expiresIn: "15m", issuer: STATE_ISSUER });
  res.json({ url: googleAnalyticsAuthorizeUrl({ redirectUri: redirectUri(), state, loginHint: existing?.externalUserName ?? undefined }) });
});

async function ownConnection(req: Request, id: string) {
  const conn = await prisma.dataConnection.findFirst({ where: { id, orgId: req.org!.id, kind: "GOOGLE_ANALYTICS", status: { not: "REVOKED" } } });
  if (!conn) throw notFound("Google sign-in");
  return conn;
}

/** The GA4 properties and Search Console sites this sign-in can read. */
measurementRouter.get("/search-analytics/options", requirePermission("integrations:manage"), async (req, res) => {
  const { connectionId } = parse(z.object({ connectionId: z.string().min(1).max(40) }), req.query);
  const conn = await ownConnection(req, connectionId);
  const scopes = analyticsScopes(conn.scopes);
  try {
    const token = await analyticsAccessToken(conn);
    const [properties, sites] = await Promise.all([scopes.analytics ? listGa4Properties(token) : [], scopes.searchConsole ? listGscSites(token) : []]);
    res.json({ properties, sites, scopes });
  } catch (err) {
    throw googleProblem(err);
  }
});

/** Picks the GA4 property and Search Console site for this workspace. A different choice clears that source's imported rows. */
measurementRouter.put("/search-analytics/link", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(searchAnalyticsLinkSchema, req.body ?? {});
  const ws = req.workspace!;
  if (!input.connectionId) throw badRequest("Sign in with Google first.");
  const conn = await ownConnection(req, input.connectionId);
  let currency: string | null = null;
  let propertyName = input.ga4PropertyName ?? null;
  try {
    const token = await analyticsAccessToken(conn);
    if (input.ga4Property) {
      const all = await listGa4Properties(token);
      if (!all.some((p) => p.property === input.ga4Property)) throw badRequest("This Google account can't read that GA4 property.");
      const p = await getGa4Property(token, input.ga4Property);
      currency = p.currencyCode;
      propertyName = p.name;
    }
    if (input.gscSiteUrl) {
      const sites = await listGscSites(token);
      if (!sites.some((s) => s.siteUrl === input.gscSiteUrl)) throw badRequest("This Google account can't read that Search Console site.");
    }
  } catch (err) {
    throw googleProblem(err);
  }
  const prev = await prisma.searchAnalyticsLink.findUnique({ where: { workspaceId: ws.id } });
  const ga4Changed = (prev?.ga4Property ?? null) !== (input.ga4Property ?? null);
  const gscChanged = (prev?.gscSiteUrl ?? null) !== (input.gscSiteUrl ?? null);
  const data = {
    connectionId: conn.id,
    ga4Property: input.ga4Property ?? null,
    ga4PropertyName: input.ga4Property ? propertyName : null,
    ga4Currency: input.ga4Property ? (currency ?? prev?.ga4Currency ?? null) : null,
    gscSiteUrl: input.gscSiteUrl ?? null,
    ...(input.brandTerms ? { brandTerms: input.brandTerms.map((t) => t.toLowerCase()) } : {}),
    ...(ga4Changed ? { ga4OldestDay: null } : {}),
    ...(gscChanged ? { gscOldestDay: null } : {}),
    syncStatus: "idle",
    lastError: null,
    nextSyncAt: null,
    lastSyncedAt: null,
  };
  await prisma.$transaction([
    ...(ga4Changed ? [prisma.ga4Daily.deleteMany({ where: { workspaceId: ws.id } })] : []),
    ...(gscChanged ? [prisma.gscDaily.deleteMany({ where: { workspaceId: ws.id } })] : []),
  ]);
  const link = await prisma.searchAnalyticsLink.upsert({ where: { workspaceId: ws.id }, create: { orgId: req.org!.id, workspaceId: ws.id, ...data }, update: data });
  await audit({
    orgId: req.org!.id,
    workspaceId: ws.id,
    userId: req.userId,
    action: "search_analytics.linked",
    entityType: "search_analytics",
    entityId: link.id,
    entityName: [link.ga4PropertyName, link.gscSiteUrl].filter(Boolean).join(" · ") || "Google Analytics",
    changes: { ga4Property: { from: prev?.ga4Property ?? null, to: link.ga4Property }, gscSiteUrl: { from: prev?.gscSiteUrl ?? null, to: link.gscSiteUrl } },
    ip: req.ip,
  });
  await queueSearchSync(ws.id);
  res.json(toSearchLinkDTO(link));
});

/** Brand terms for the branded / non-branded split (anyone who edits campaigns). */
measurementRouter.put("/search-analytics/brand-terms", requirePermission("campaigns:edit"), async (req, res) => {
  const { brandTerms } = parse(z.object({ brandTerms: z.array(z.string().trim().min(2).max(60)).max(30) }), req.body ?? {});
  const terms = [...new Set(brandTerms.map((t) => t.toLowerCase()))];
  const link = await prisma.searchAnalyticsLink.upsert({ where: { workspaceId: req.workspace!.id }, create: { orgId: req.org!.id, workspaceId: req.workspace!.id, brandTerms: terms }, update: { brandTerms: terms } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "search_analytics.brand_terms_updated", entityType: "search_analytics", entityId: link.id, entityName: "Brand terms", changes: { brandTerms: { from: null, to: terms } }, ip: req.ip });
  res.json(toSearchLinkDTO(link));
});

async function queueSearchSync(workspaceId: string) {
  await getAutomationQueue()
    .add("search-analytics-sync", { workspaceId }, { jobId: `search-sync-${workspaceId}-${Math.floor(Date.now() / 60_000)}`, attempts: 1, removeOnComplete: true, removeOnFail: 50 })
    .catch((err: unknown) => logger.warn({ err }, "Couldn't queue the GA4 / Search Console sync; the worker tick will run it"));
}

measurementRouter.post("/search-analytics/sync", requirePermission("integrations:manage"), async (req, res) => {
  const link = await prisma.searchAnalyticsLink.findUnique({ where: { workspaceId: req.workspace!.id } });
  if (!link || (!link.ga4Property && !link.gscSiteUrl)) throw badRequest("Pick a GA4 property or a Search Console site first.");
  if (link.syncStatus === "running") throw badRequest("A sync is already running.");
  if (link.nextSyncAt && link.nextSyncAt > new Date()) throw badRequest("Google asked us to slow down. The import continues automatically shortly.");
  const updated = await prisma.searchAnalyticsLink.update({ where: { id: link.id }, data: { lastSyncedAt: null, syncStatus: "idle" } });
  await queueSearchSync(link.workspaceId);
  res.status(202).json(toSearchLinkDTO(updated));
});

/** Stops importing for this workspace and removes the imported rows. */
measurementRouter.delete("/search-analytics/link", requirePermission("integrations:manage"), async (req, res) => {
  const ws = req.workspace!;
  const link = await prisma.searchAnalyticsLink.findUnique({ where: { workspaceId: ws.id } });
  if (!link) throw notFound("GA4 / Search Console link");
  await prisma.$transaction([prisma.ga4Daily.deleteMany({ where: { workspaceId: ws.id } }), prisma.gscDaily.deleteMany({ where: { workspaceId: ws.id } }), prisma.searchAnalyticsLink.delete({ where: { id: link.id } })]);
  await audit({ orgId: req.org!.id, workspaceId: ws.id, userId: req.userId, action: "search_analytics.unlinked", entityType: "search_analytics", entityId: link.id, entityName: [link.ga4PropertyName, link.gscSiteUrl].filter(Boolean).join(" · ") || "Google Analytics", ip: req.ip });
  res.status(204).end();
});

/** Signs out of a GA4 / Search Console login (every workspace using it stops syncing). */
measurementRouter.delete("/search-analytics/connections/:connectionId", requirePermission("integrations:manage"), async (req, res) => {
  const conn = await ownConnection(req, String(req.params.connectionId));
  await prisma.dataConnection.delete({ where: { id: conn.id } });
  // Revoking ends every grant of the OAuth client for that account; with the shared Google Ads client it would end
  // the Ads login too, so the token is revoked only when this import has its own client.
  if (process.env.GOOGLE_ANALYTICS_CLIENT_ID && conn.refreshTokenEnc) {
    await revokeGoogleAnalytics(decryptSecret(conn.refreshTokenEnc)).catch((err) => logger.warn({ err }, "Couldn't revoke the Google Analytics sign-in"));
  }
  await audit({ orgId: req.org!.id, userId: req.userId, action: "data_connection.removed", entityType: "data_connection", entityId: conn.id, entityName: conn.externalUserName ?? "Google Analytics" });
  res.status(204).end();
});

measurementRouter.get("/search-analytics/report", requirePermission("data:view"), async (req, res) => {
  const range = parse(searchReportQuerySchema, req.query);
  res.json(await searchAnalyticsReport(req.workspace!.id, range));
});

// ───────── Why did this change? ─────────

measurementRouter.get("/root-cause", requirePermission("data:view"), async (req, res) => {
  const q = parse(rcaQuerySchema, req.query);
  res.json(await rootCauseAnalysis(req.workspace!.id, q));
});

/** The analysis plus a short narrative (AI when available and grounded in the numbers, else the template). */
measurementRouter.post("/root-cause/narrative", requirePermission("data:view"), async (req, res) => {
  const q = parse(rcaQuerySchema, req.body ?? {});
  const analysis = await rootCauseAnalysis(req.workspace!.id, q);
  const narrative = await rootCauseNarrative(analysis, { orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId });
  res.json({ analysis, narrative });
});

// ───────── Marketing mix model ─────────

async function mmmOverview(req: Request): Promise<MmmOverviewDTO> {
  const ws = req.workspace!;
  const [latest, lastDone, offline] = await Promise.all([
    prisma.mmmRun.findFirst({ where: { workspaceId: ws.id }, orderBy: { createdAt: "desc" } }),
    prisma.mmmRun.findFirst({ where: { workspaceId: ws.id, status: "done" }, orderBy: { createdAt: "desc" } }),
    prisma.mmmOfflineSpend.findMany({ where: { workspaceId: ws.id }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }], take: MAX_OFFLINE_ROWS }),
  ]);
  return {
    currency: ws.currency,
    latest: latest ? toMmmRunDTO(latest) : null,
    lastDone: lastDone && lastDone.id !== latest?.id ? toMmmRunDTO(lastDone) : null,
    offline: offline.map(toOfflineSpendDTO),
    canEdit: can(req.membership!.role as Role, "campaigns:edit"),
  };
}

measurementRouter.get("/mmm", requirePermission("data:view"), async (req, res) => {
  res.json(await mmmOverview(req));
});

measurementRouter.post("/mmm/run", requirePermission("campaigns:edit"), async (req, res) => {
  const settings = parse(mmmSettingsSchema, req.body ?? {});
  const run = await queueMmmRun({ id: req.workspace!.id, orgId: req.org!.id }, settings, req.userId ?? null);
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "mmm.run_requested", entityType: "mmm_run", entityId: run.id, entityName: `Marketing mix model (${settings.outcome}, ${settings.days} days)`, ip: req.ip });
  res.status(202).json(toMmmRunDTO(run));
});

/** A budget split from the latest finished model (computed now, from its cached response curves). */
measurementRouter.post("/mmm/allocate", requirePermission("data:view"), async (req, res) => {
  const input = parse(mmmAllocateSchema, req.body ?? {});
  const run = await prisma.mmmRun.findFirst({ where: { workspaceId: req.workspace!.id, status: "done" }, orderBy: { createdAt: "desc" } });
  const result = run?.result as MmmResultDTO | null;
  if (!result?.model) throw badRequest("Run the model first.");
  try {
    res.json(allocateMmmBudget(result.model, input));
  } catch (err) {
    throw badRequest(err instanceof Error ? err.message : "Couldn't split the budget.");
  }
});

measurementRouter.post("/mmm/offline-spend", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(mmmOfflineSpendSchema, req.body ?? {});
  const ws = req.workspace!;
  if ((await prisma.mmmOfflineSpend.count({ where: { workspaceId: ws.id } })) >= MAX_OFFLINE_ROWS) throw badRequest(`A workspace can keep at most ${MAX_OFFLINE_ROWS} offline spend entries.`);
  const row = await prisma.mmmOfflineSpend.create({
    data: { orgId: req.org!.id, workspaceId: ws.id, channel: input.channel, startDate: new Date(`${input.startDate}T00:00:00Z`), endDate: new Date(`${input.endDate}T00:00:00Z`), amount: input.amount, note: input.note ?? null, createdById: req.userId },
  });
  await audit({ orgId: req.org!.id, workspaceId: ws.id, userId: req.userId, action: "mmm.offline_spend_added", entityType: "mmm_offline_spend", entityId: row.id, entityName: `${row.channel} ${input.startDate}–${input.endDate}`, changes: { amount: { from: null, to: input.amount } }, ip: req.ip });
  res.status(201).json(toOfflineSpendDTO(row));
});

measurementRouter.delete("/mmm/offline-spend/:id", requirePermission("campaigns:edit"), async (req, res) => {
  const row = await prisma.mmmOfflineSpend.findFirst({ where: { id: String(req.params.id), workspaceId: req.workspace!.id } });
  if (!row) throw notFound("Offline spend entry");
  await prisma.mmmOfflineSpend.delete({ where: { id: row.id } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "mmm.offline_spend_removed", entityType: "mmm_offline_spend", entityId: row.id, entityName: row.channel, ip: req.ip });
  res.status(204).end();
});

// ───────── Google sign-in callback ─────────

const stateSchema = z.object({ orgId: z.string(), userId: z.string(), workspaceId: z.string() });

/** Mounted at /api/oauth/google-analytics (before the ad-platform callback). */
export const googleAnalyticsCallbackRouter = Router();

googleAnalyticsCallbackRouter.get("/callback", async (req, res) => {
  const web = config().WEB_URL;
  const userId = await authenticateRedirect(req, res);
  if (!userId) return res.redirect(`${web}/login?error=session`);
  let state: z.infer<typeof stateSchema>;
  try {
    state = stateSchema.parse(jwt.verify(String(req.query.state ?? ""), config().OAUTH_STATE_SECRET, { issuer: STATE_ISSUER }));
  } catch {
    return res.redirect(`${web}/app?${new URLSearchParams({ ga_error: "The Google sign-in request expired. Please try again." })}`);
  }
  const back = (params: Record<string, string>) => res.redirect(`${web}/w/${state.workspaceId}/reports/search?${new URLSearchParams(params)}`);
  if (state.userId !== userId) return back({ ga_error: "This sign-in doesn't match your session. Please try again." });
  if (req.query.error) return back({ ga_error: req.query.error === "access_denied" ? "You cancelled the Google sign-in." : "Google didn't grant access." });
  const code = String(req.query.code ?? "");
  if (!code) return back({ ga_error: "Google didn't send a sign-in code. Please try again." });

  // Re-check at completion: the role or plan may have changed during the sign-in.
  const membership = await prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId: state.orgId } }, include: { org: true } });
  if (!membership || !can(membership.role as Role, "integrations:manage")) return back({ ga_error: "You no longer have permission to connect Google Analytics." });
  try {
    assertNotLocked(membership.org);
  } catch {
    return back({ ga_error: "Your plan is inactive. Update billing to connect Google Analytics." });
  }

  try {
    const tokens = await exchangeGoogleAnalyticsCode(code, redirectUri());
    const user = await googleAnalyticsUser(tokens.accessToken);
    const data = {
      externalUserName: user.email,
      accessTokenEnc: encryptSecret(tokens.accessToken),
      tokenExpiresAt: tokens.expiresAt,
      scopes: tokens.scopes,
      status: "ACTIVE" as const,
      lastError: null,
      ...(tokens.refreshToken ? { refreshTokenEnc: encryptSecret(tokens.refreshToken) } : {}),
    };
    const conn = await prisma.dataConnection.upsert({
      where: { orgId_kind_externalUserId: { orgId: state.orgId, kind: "GOOGLE_ANALYTICS", externalUserId: user.id } },
      create: { ...data, orgId: state.orgId, kind: "GOOGLE_ANALYTICS", externalUserId: user.id, createdById: userId },
      update: data,
    });
    await audit({ orgId: state.orgId, workspaceId: state.workspaceId, userId, action: "data_connection.connected", entityType: "data_connection", entityId: conn.id, entityName: `${user.email ?? "Google"} (Analytics + Search Console)` });
    const granted = analyticsScopes(tokens.scopes);
    if (!granted.analytics && !granted.searchConsole) return back({ ga_error: "Google didn't grant Analytics or Search Console access. Sign in again and tick both boxes." });
    if (!granted.analytics || !granted.searchConsole) return back({ ga_connected: user.email ?? "Google", ga_warning: `Only ${granted.analytics ? "Google Analytics" : "Search Console"} access was granted. Sign in again to allow both.`, connection: conn.id });
    return back({ ga_connected: user.email ?? "Google", connection: conn.id });
  } catch (err) {
    logger.error({ err }, "Google Analytics sign-in failed");
    return back({ ga_error: err instanceof GoogleAnalyticsError ? err.message.slice(0, 200) : "Couldn't finish the Google sign-in. Please try again." });
  }
});
