/**
 * Data exports to Google Sheets and BigQuery: the separate Google export sign-in, where each workspace's
 * data goes, "Export now" and the run log. Owners and admins only; included with scheduled reports.
 */
import {
  EXPORT_FEATURE,
  ExportBusyError,
  GoogleExportError,
  assertNotLocked,
  audit,
  createSpreadsheet,
  decryptSecret,
  encryptSecret,
  ensureBqDataset,
  exchangeGoogleExportCode,
  exportAccessToken,
  getSpreadsheet,
  googleExportAuthorizeUrl,
  googleExportConfigured,
  googleExportUser,
  markManualRun,
  purposesOf,
  revokeGoogleExport,
  runDataExport,
} from "@ashniva/core";
import { prisma, type DataConnection, type DataExport, type DataExportRun } from "@ashniva/db";
import {
  EXPORT_DATASETS,
  EXPORT_DATASET_INFO,
  EXPORT_HOUR,
  EXPORT_KIND_PURPOSE,
  EXPORT_PURPOSES,
  can,
  createDataExportSchema,
  planHasFeature,
  spreadsheetIdFrom,
  updateDataExportSchema,
  type DataConnectionDTO,
  type DataExportDTO,
  type DataExportRunDTO,
  type DataExportsOverviewDTO,
  type ExportDataset,
  type PlanId,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config, oauthRedirectUri } from "../config";
import { badRequest, conflict, forbidden, notFound, parse } from "../lib/errors";
import { logger } from "../lib/logger";
import { requireFeature, requirePermission } from "../middleware/auth";
import { authenticateRedirect } from "./integrations.routes";

const STATE_ISSUER = "ashniva-google-export";
const redirectUri = () => oauthRedirectUri("google-export");
const iso = (d: Date | null) => (d ? d.toISOString() : null);

const connectionDTO = (c: DataConnection): DataConnectionDTO => ({
  id: c.id,
  email: c.externalUserName,
  status: c.status,
  purposes: purposesOf(c.scopes),
  lastError: c.lastError,
  createdAt: c.createdAt.toISOString(),
});

const runDTO = (r: DataExportRun): DataExportRunDTO => ({
  id: r.id,
  trigger: r.trigger,
  status: r.status,
  rowCounts: (r.rowCounts as DataExportRunDTO["rowCounts"]) ?? null,
  error: r.error,
  startedAt: r.startedAt.toISOString(),
  finishedAt: iso(r.finishedAt),
});

const exportDTO = (e: DataExport & { connection: DataConnection | null; runs: DataExportRun[] }): DataExportDTO => ({
  id: e.id,
  kind: e.kind,
  connectionId: e.connectionId,
  connectionEmail: e.connection?.externalUserName ?? null,
  spreadsheetId: e.spreadsheetId,
  spreadsheetName: e.spreadsheetName,
  spreadsheetUrl: e.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${e.spreadsheetId}/edit` : null,
  bqProjectId: e.bqProjectId,
  bqDataset: e.bqDataset,
  bqLocation: e.bqLocation,
  datasets: e.datasets.filter((d): d is ExportDataset => (EXPORT_DATASETS as readonly string[]).includes(d)),
  includeContacts: e.includeContacts,
  enabled: e.enabled,
  pausedAt: iso(e.pausedAt),
  pauseReason: e.pauseReason,
  lastRunAt: iso(e.lastRunAt),
  lastSuccessAt: iso(e.lastSuccessAt),
  lastRun: e.runs[0] ? runDTO(e.runs[0]) : null,
});

const withLastRun = { connection: true, runs: { orderBy: { startedAt: "desc" as const }, take: 1 } };

/** Google's refusal in words for the person setting up the export. */
function googleProblem(err: unknown, what: string) {
  if (err instanceof GoogleExportError) {
    if (err.kind === "NOT_FOUND") return badRequest(`${what} wasn't found, or this Google account can't open it.`);
    if (err.kind === "PERMISSION") return badRequest(`This Google account doesn't have access to ${what.toLowerCase()}. ${err.message}`);
    if (err.kind === "AUTH") return badRequest(err.message);
    return badRequest(err.message);
  }
  return err;
}

// ───────── Workspace routes ─────────

/** Mounted under /api/workspaces/:workspaceId after loadWorkspace. */
export const dataExportsRouter = Router({ mergeParams: true });
const guard = [requirePermission("integrations:manage"), requireFeature(EXPORT_FEATURE)];

const isOwner = (req: Request) => req.membership?.role === "OWNER";

dataExportsRouter.get("/exports", ...guard, async (req, res) => {
  const [connections, exports] = await Promise.all([
    prisma.dataConnection.findMany({ where: { orgId: req.org!.id, kind: "GOOGLE_EXPORT", status: { not: "REVOKED" } }, orderBy: { createdAt: "asc" } }),
    prisma.dataExport.findMany({ where: { workspaceId: req.workspace!.id }, include: withLastRun, orderBy: { createdAt: "asc" } }),
  ]);
  const body: DataExportsOverviewDTO = {
    configured: googleExportConfigured(),
    connections: connections.map(connectionDTO),
    exports: exports.map(exportDTO),
    timezone: req.workspace!.timezone,
    hour: EXPORT_HOUR,
  };
  res.json(body);
});

/** Starts the Google export sign-in for the purposes asked for (Sheets, BigQuery or both). */
dataExportsRouter.post("/exports/google/authorize", ...guard, async (req, res) => {
  if (!googleExportConfigured()) throw badRequest("Google exports aren't switched on yet. Ask your Ashniva administrator.");
  const { purposes, connectionId } = parse(z.object({ purposes: z.array(z.enum(EXPORT_PURPOSES)).min(1), connectionId: z.string().optional() }), req.body);
  // Adding a purpose to an existing sign-in asks again for everything it already had, so one token covers both.
  const existing = connectionId ? await prisma.dataConnection.findFirst({ where: { id: connectionId, orgId: req.org!.id } }) : null;
  const all = [...new Set([...purposes, ...(existing ? purposesOf(existing.scopes) : [])])];
  const state = jwt.sign({ orgId: req.org!.id, userId: req.userId, workspaceId: req.workspace!.id, purposes: all }, config().OAUTH_STATE_SECRET, { expiresIn: "15m", issuer: STATE_ISSUER });
  res.json({ url: googleExportAuthorizeUrl({ redirectUri: redirectUri(), state, purposes: all, loginHint: existing?.externalUserName ?? undefined }) });
});

/** Signs out of a Google export login. Exports that used it stop until another sign-in is picked. */
dataExportsRouter.delete("/exports/connections/:connectionId", ...guard, async (req, res) => {
  const conn = await prisma.dataConnection.findFirst({ where: { id: String(req.params.connectionId), orgId: req.org!.id } });
  if (!conn) throw notFound("Google sign-in");
  await prisma.dataConnection.delete({ where: { id: conn.id } });
  // Revoking ends every grant of this OAuth client for the account. With the Google Ads client shared, that
  // would also end the Ads login, so the token is only revoked when exports have their own client.
  if (process.env.GOOGLE_EXPORT_CLIENT_ID && conn.refreshTokenEnc) {
    await revokeGoogleExport(decryptSecret(conn.refreshTokenEnc)).catch((err) => logger.warn({ err }, "Couldn't revoke the Google export sign-in"));
  }
  await audit({ orgId: req.org!.id, userId: req.userId, action: "data_connection.removed", entityType: "data_connection", entityId: conn.id, entityName: conn.externalUserName ?? "Google" });
  res.status(204).end();
});

dataExportsRouter.post("/exports", ...guard, async (req, res) => {
  assertNotLocked(req.org!);
  const input = parse(createDataExportSchema, req.body);
  const workspace = req.workspace!;
  if (input.includeContacts && !isOwner(req)) throw forbidden("Only an owner can export lead names, emails and phone numbers.");
  if (await prisma.dataExport.findUnique({ where: { workspaceId_kind: { workspaceId: workspace.id, kind: input.kind } } })) {
    throw conflict(`This workspace already exports to ${input.kind === "BIGQUERY" ? "BigQuery" : "Google Sheets"}. Change or remove that one.`);
  }
  const conn = await prisma.dataConnection.findFirst({ where: { id: input.connectionId, orgId: req.org!.id, status: { not: "REVOKED" } } });
  if (!conn) throw notFound("Google sign-in");
  if (!purposesOf(conn.scopes).includes(EXPORT_KIND_PURPOSE[input.kind])) {
    throw badRequest(`This Google sign-in doesn't allow ${input.kind === "BIGQUERY" ? "BigQuery" : "Google Sheets"} access. Sign in again and allow it.`);
  }
  let token: string;
  try {
    token = await exportAccessToken(conn);
  } catch (err) {
    throw googleProblem(err, "The Google sign-in");
  }
  const datasets = [...new Set(input.datasets)];
  const base = { orgId: req.org!.id, workspaceId: workspace.id, kind: input.kind, connectionId: conn.id, datasets, includeContacts: input.includeContacts ?? false, createdById: req.userId };

  let created: DataExport;
  if (input.kind === "GOOGLE_SHEETS") {
    let sheet: { id: string; title: string };
    if (input.spreadsheet) {
      const id = spreadsheetIdFrom(input.spreadsheet);
      if (!id) throw badRequest("Paste the spreadsheet's link (docs.google.com/spreadsheets/d/…) or its id.");
      try {
        sheet = { id, title: (await getSpreadsheet(token, id)).title };
      } catch (err) {
        throw googleProblem(err, "The spreadsheet");
      }
    } else {
      try {
        sheet = await createSpreadsheet(token, `${workspace.name} · Ashniva export`, datasets.map((d) => EXPORT_DATASET_INFO[d].label));
      } catch (err) {
        throw googleProblem(err, "Google Sheets");
      }
    }
    created = await prisma.dataExport.create({ data: { ...base, spreadsheetId: sheet.id, spreadsheetName: sheet.title } });
  } else {
    let location: string | null;
    try {
      location = await ensureBqDataset(token, { projectId: input.projectId, datasetId: input.dataset, location: input.location });
    } catch (err) {
      throw googleProblem(err, `The project ${input.projectId}`);
    }
    created = await prisma.dataExport.create({ data: { ...base, bqProjectId: input.projectId, bqDataset: input.dataset, bqLocation: location ?? input.location ?? null } });
  }
  await audit({
    orgId: req.org!.id,
    workspaceId: workspace.id,
    userId: req.userId,
    action: "data_export.created",
    entityType: "data_export",
    entityId: created.id,
    entityName: input.kind === "BIGQUERY" ? `BigQuery ${created.bqProjectId}.${created.bqDataset}` : `Google Sheet ${created.spreadsheetName}`,
    changes: { includeContacts: { from: null, to: created.includeContacts } },
  });
  const full = await prisma.dataExport.findUniqueOrThrow({ where: { id: created.id }, include: withLastRun });
  res.status(201).json(exportDTO(full));
});

async function findExport(req: Request) {
  const exp = await prisma.dataExport.findFirst({ where: { id: String(req.params.exportId), workspaceId: req.workspace!.id } });
  if (!exp) throw notFound("Export");
  return exp;
}

dataExportsRouter.patch("/exports/:exportId", ...guard, async (req, res) => {
  const exp = await findExport(req);
  const input = parse(updateDataExportSchema, req.body);
  if (input.includeContacts === true && !exp.includeContacts && !isOwner(req)) throw forbidden("Only an owner can export lead names, emails and phone numbers.");
  if (input.connectionId) {
    const conn = await prisma.dataConnection.findFirst({ where: { id: input.connectionId, orgId: req.org!.id, status: { not: "REVOKED" } } });
    if (!conn) throw notFound("Google sign-in");
    if (!purposesOf(conn.scopes).includes(EXPORT_KIND_PURPOSE[exp.kind])) throw badRequest("This Google sign-in doesn't allow this kind of export. Sign in again and allow it.");
  }
  const updated = await prisma.dataExport.update({
    where: { id: exp.id },
    data: {
      ...(input.datasets ? { datasets: [...new Set(input.datasets)] } : {}),
      ...(input.includeContacts !== undefined ? { includeContacts: input.includeContacts } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.connectionId ? { connectionId: input.connectionId } : {}),
      ...(input.resume || input.connectionId ? { pausedAt: null, pauseReason: null, failuresInRow: 0 } : {}),
    },
    include: withLastRun,
  });
  if (input.includeContacts !== undefined && input.includeContacts !== exp.includeContacts) {
    await audit({
      orgId: req.org!.id,
      workspaceId: exp.workspaceId,
      userId: req.userId,
      action: "data_export.contacts_changed",
      entityType: "data_export",
      entityId: exp.id,
      entityName: exp.kind,
      changes: { includeContacts: { from: exp.includeContacts, to: input.includeContacts } },
    });
  }
  res.json(exportDTO(updated));
});

dataExportsRouter.delete("/exports/:exportId", ...guard, async (req, res) => {
  const exp = await findExport(req);
  await prisma.dataExport.delete({ where: { id: exp.id } });
  await audit({ orgId: req.org!.id, workspaceId: exp.workspaceId, userId: req.userId, action: "data_export.removed", entityType: "data_export", entityId: exp.id, entityName: exp.kind });
  res.status(204).end();
});

/** Export now: runs right away and answers with the run (data already written at Google keeps its place). */
dataExportsRouter.post("/exports/:exportId/run", ...guard, async (req, res) => {
  assertNotLocked(req.org!);
  const exp = await findExport(req);
  let run: DataExportRun;
  try {
    run = await runDataExport(exp.id, "manual");
  } catch (err) {
    if (err instanceof ExportBusyError) throw conflict(err.message);
    throw err;
  }
  if (run.status === "SUCCESS") await markManualRun(exp.id, req.workspace!.timezone);
  res.json(runDTO(run));
});

dataExportsRouter.get("/exports/:exportId/runs", ...guard, async (req, res) => {
  const exp = await findExport(req);
  const runs = await prisma.dataExportRun.findMany({ where: { exportId: exp.id }, orderBy: { startedAt: "desc" }, take: 30 });
  res.json(runs.map(runDTO));
});

// ───────── OAuth callback ─────────

const stateSchema = z.object({ orgId: z.string(), userId: z.string(), workspaceId: z.string(), purposes: z.array(z.enum(EXPORT_PURPOSES)).min(1) });

/** Mounted at /api/oauth/google-export (before the ad-platform callback). */
export const googleExportCallbackRouter = Router();

googleExportCallbackRouter.get("/callback", async (req, res) => {
  const web = config().WEB_URL;
  const userId = await authenticateRedirect(req, res);
  if (!userId) return res.redirect(`${web}/login?error=session`);
  let state: z.infer<typeof stateSchema>;
  try {
    state = stateSchema.parse(jwt.verify(String(req.query.state ?? ""), config().OAUTH_STATE_SECRET, { issuer: STATE_ISSUER }));
  } catch {
    return res.redirect(`${web}/app?${new URLSearchParams({ export_error: "The Google sign-in request expired. Please try again." })}`);
  }
  const back = (params: Record<string, string>) => res.redirect(`${web}/w/${state.workspaceId}/integrations?${new URLSearchParams(params)}`);

  if (state.userId !== userId) return back({ export_error: "This sign-in doesn't match your session. Please try again." });
  if (req.query.error) return back({ export_error: req.query.error === "access_denied" ? "You cancelled the Google sign-in." : "Google didn't grant access." });
  const code = String(req.query.code ?? "");
  if (!code) return back({ export_error: "Google didn't send a sign-in code. Please try again." });

  // Re-check at completion: the role or plan may have changed during the sign-in.
  const membership = await prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId: state.orgId } }, include: { org: true } });
  if (!membership || !can(membership.role, "integrations:manage")) return back({ export_error: "You no longer have permission to set up exports." });
  try {
    assertNotLocked(membership.org);
  } catch {
    return back({ export_error: "Your plan is inactive. Update billing to set up exports." });
  }
  if (!planHasFeature(membership.org.plan as PlanId, EXPORT_FEATURE)) return back({ export_error: "Exports aren't included in your plan." });

  try {
    const tokens = await exchangeGoogleExportCode(code, redirectUri());
    const user = await googleExportUser(tokens.accessToken);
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
      where: { orgId_kind_externalUserId: { orgId: state.orgId, kind: "GOOGLE_EXPORT", externalUserId: user.id } },
      create: { ...data, orgId: state.orgId, kind: "GOOGLE_EXPORT", externalUserId: user.id, createdById: userId },
      update: data,
    });
    // A fresh sign-in brings paused exports that used it back.
    await prisma.dataExport.updateMany({ where: { connectionId: conn.id, pausedAt: { not: null } }, data: { pausedAt: null, pauseReason: null, failuresInRow: 0 } });
    await audit({ orgId: state.orgId, userId, action: "data_connection.connected", entityType: "data_connection", entityId: conn.id, entityName: user.email ?? "Google" });
    const granted = purposesOf(tokens.scopes);
    const missing = state.purposes.filter((p) => !granted.includes(p));
    if (missing.length) {
      return back({ export_error: `Google didn't grant ${missing.map((p) => (p === "BIGQUERY" ? "BigQuery" : "Google Sheets")).join(" and ")} access. Sign in again and tick every box.` });
    }
    return back({ export_connected: user.email ?? "Google" });
  } catch (err) {
    logger.error({ err }, "Google export sign-in failed");
    return back({ export_error: err instanceof GoogleExportError ? err.message.slice(0, 200) : "Couldn't finish the Google sign-in. Please try again." });
  }
});
