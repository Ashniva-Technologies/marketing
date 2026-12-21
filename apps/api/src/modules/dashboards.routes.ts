/**
 * Dashboards (Studio): list, create, edit the draft, publish, versions, and the data each widget shows.
 * Mounted under /api/workspaces/:workspaceId after loadWorkspace.
 *
 * Viewers read published dashboards only, and widget data is fetched with GET (a saved query the server looks up), so
 * a locked organization can still look at its dashboards and a viewer never sends a query of their own.
 */
import { assertFeature, audit, deliverDashboard, EntitlementError, esc, sendMail, hashPassword, nextDashboardRun, randomToken, runStudioQuery, StudioError, todayIn } from "@ashniva/core";
import { prisma, Prisma, type Dashboard } from "@ashniva/db";
import {
  ARCHIVE_KEEP_DAYS,
  can,
  DASHBOARDS_PER_WORKSPACE,
  type ArchivedDashboardDTO,
  STUDIO_LIMITS,
  STUDIO_SOURCES,
  STUDIO_SOURCE_KEYS,
  createDashboardSchema,
  createShareSchema,
  reportToDashboardDoc,
  dashboardScheduleSchema,
  type DashboardScheduleDTO,
  updateShareSchema,
  type DashboardShareDTO,
  dashboardDocSchema,
  duplicateSchema,
  hasAllWorkspaceAccess,
  parseControls,
  parsePath,
  drillQuery,
  parseDashboardDoc,
  patchDashboardSchema,
  planHasFeature,
  reportConfigSchema,
  previewSchema,
  previousPeriod,
  previousYear,
  publishSchema,
  QUERY_WIDGETS,
  resolveReportPreset,
  saveDraftSchema,
  widgetDataQuery,
  type DashboardDTO,
  type DashboardDoc,
  type DashboardSummaryDTO,
  type DashboardVersionDTO,
  type PlanId,
  type StudioCatalogDTO,
  type StudioRequest,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { badRequest, conflict, forbidden, HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { mayOpen } from "./dashboards-access";

export const dashboardsRouter = Router({ mergeParams: true });

const VERSIONS_KEPT = 50;

/** Reading and writing both need the plan feature; only writing also needs the org not to be locked (middleware). */
function requirePlan(req: Request) {
  if (!planHasFeature(req.org!.plan as PlanId, "dashboards")) throw new EntitlementError("FEATURE_LOCKED", "Dashboards are available on the Growth plan and above.");
}

const isClient = (req: Request) => req.membership!.role === "CLIENT";
const canEdit = (req: Request) => !isClient(req) && ["OWNER", "ADMIN", "MANAGER", "ANALYST"].includes(req.membership!.role);

async function find(req: Request, id: string): Promise<Dashboard> {
  const d = await prisma.dashboard.findFirst({ where: { id, workspaceId: req.workspace!.id, archivedAt: null } });
  if (!d) throw notFound("Dashboard");
  // A client only ever sees what the agency published to the portal.
  if (isClient(req) && (d.publishedVersion == null || !d.portalVisible)) throw notFound("Dashboard");
  return d;
}

async function names(ids: (string | null)[]) {
  const list = ids.filter((x): x is string => !!x);
  const users = list.length ? await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }) : [];
  return new Map(users.map((u) => [u.id, u.name]));
}

const summary = (d: Dashboard, who: Map<string, string | null>): DashboardSummaryDTO => ({
  id: d.id,
  name: d.name,
  description: d.description,
  publishedVersion: d.publishedVersion,
  hasUnpublishedChanges: d.publishedVersion == null || d.publishedRevision !== d.draftRevision,
  portalVisible: d.portalVisible,
  updatedAt: d.updatedAt.toISOString(),
  updatedByName: d.updatedById ? (who.get(d.updatedById) ?? null) : null,
  folder: d.folder,
  restricted: d.restrictedTo.length > 0,
});

const blankDoc = () => dashboardDocSchema.parse({ pages: [{ id: "overview", title: "Overview", widgets: [] }] });

function parseDoc(value: unknown): DashboardDoc {
  const r = parseDashboardDoc(value);
  if (!r.success) throw badRequest(r.error.issues[0] ? `${r.error.issues[0].path.join(" › ") || "Dashboard"}: ${r.error.issues[0].message}` : "That dashboard isn't valid.");
  return r.data;
}

async function publishedDoc(d: Dashboard): Promise<DashboardDoc> {
  const v = await prisma.dashboardVersion.findUnique({ where: { dashboardId_version: { dashboardId: d.id, version: d.publishedVersion! } } });
  if (!v) throw notFound("Dashboard");
  return parseDoc(v.doc);
}

// ───────── Catalog ─────────

dashboardsRouter.get("/studio/catalog", requirePermission("data:view"), async (req, res) => {
  requirePlan(req);
  const [hasGa4, hasGsc, hasShop, hasImports, hasAds, hasSite] = await Promise.all([
    prisma.ga4Daily.findFirst({ where: { workspaceId: req.workspace!.id }, select: { id: true } }).then(Boolean),
    prisma.gscDaily.findFirst({ where: { workspaceId: req.workspace!.id }, select: { id: true } }).then(Boolean),
    prisma.shopifyStore.count({ where: { adAccount: { workspaceId: req.workspace!.id } } }).then((n) => n > 0),
    prisma.studioDataset.count({ where: { workspaceId: req.workspace!.id } }).then((n) => n > 0),
    prisma.adAccount.count({ where: { workspaceId: req.workspace!.id } }).then((n) => n > 0),
    prisma.siteProperty.count({ where: { workspaceId: req.workspace!.id } }).then((n) => n > 0),
  ]);
  const plan = req.org!.plan as PlanId;
  const dto: StudioCatalogDTO = {
    sources: STUDIO_SOURCE_KEYS.map((k) => {
      const missing = k === "ads" && !hasAds ? "Connect an ad account to use this." : k === "website" && !hasSite ? "Add your site's tracking code to use this."
        : k === "analytics" && !hasGa4 ? "Connect Google Analytics under Integrations to use this."
        : k === "search" && !hasGsc ? "Connect Search Console under Integrations to use this."
        : k === "shopify" && !hasShop ? "Connect a Shopify store to use this."
        : k === "imports" && !hasImports ? "Upload a CSV or add a Google Sheet on the Dashboards page to use this." : null;
      return { ...STUDIO_SOURCES[k], available: !missing, reason: missing };
    }),
    limits: { pages: STUDIO_LIMITS.pages, widgetsPerPage: STUDIO_LIMITS.widgetsPerPage, maxRangeDays: STUDIO_LIMITS.maxRangeDays, dashboards: DASHBOARDS_PER_WORKSPACE[plan] },
  };
  res.json(dto);
});

/** The values a field takes, for the filter pickers: the last year, biggest first. */
dashboardsRouter.get("/studio/values/:source/:dim", requirePermission("data:view"), async (req, res) => {
  requirePlan(req);
  // Clients see their dashboard as published; they don't browse the workspace's campaign names.
  if (isClient(req)) throw forbidden();
  const source = z.enum(STUDIO_SOURCE_KEYS).safeParse(req.params.source);
  const meta = source.success ? STUDIO_SOURCES[source.data] : null;
  const dim = meta?.dims[String(req.params.dim)];
  if (!source.success || !meta || !dim || dim.type === "date") throw notFound("Field");
  if (dim.type === "enum" && dim.values) return void res.json({ values: dim.values });
  const q = typeof req.query.q === "string" ? req.query.q.slice(0, 80) : "";
  const today = todayIn(req.workspace!.timezone);
  const result = await run(req.workspace!.id, {
    query: { source: source.data, dims: [{ field: String(req.params.dim) }], metrics: [Object.keys(meta.measures)[0]!], filters: q ? [{ field: String(req.params.dim), op: "contains", values: [q] }] : [], limit: 50, compare: false },
    range: { from: resolveReportPreset("90d", today).from, to: today },
  });
  res.json({ values: result.rows.map((r) => String(r[0])) });
});

async function run(workspaceId: string, request: StudioRequest, opts: { params?: DashboardDoc["params"]; calcs?: DashboardDoc["calcs"]; groupings?: DashboardDoc["groupings"]; refresh?: boolean } = {}) {
  try {
    return await runStudioQuery(workspaceId, request, opts);
  } catch (err) {
    if (err instanceof StudioError) {
      if (err.code === "timeout") throw new HttpError(504, "STUDIO_TIMEOUT", err.message);
      if (err.code === "busy") throw new HttpError(429, "STUDIO_BUSY", err.message);
      throw new HttpError(422, err.code === "too_wide" ? "RANGE_TOO_WIDE" : "BAD_QUERY", err.message);
    }
    throw err;
  }
}

// ───────── List, create, read ─────────

dashboardsRouter.get("/dashboards", requirePermission("data:view"), async (req, res) => {
  requirePlan(req);
  const all = await prisma.dashboard.findMany({
    where: { workspaceId: req.workspace!.id, archivedAt: null, ...(isClient(req) ? { publishedVersion: { not: null }, portalVisible: true } : {}) },
    orderBy: { updatedAt: "desc" },
  });
  const rows = all.filter((d) => mayOpen(req, d));
  const who = await names(rows.map((r) => r.updatedById));
  res.json(rows.map((d) => summary(d, who)));
});

dashboardsRouter.post("/dashboards", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const input = parse(createDashboardSchema, req.body);
  const limit = DASHBOARDS_PER_WORKSPACE[req.org!.plan as PlanId];
  if ((await prisma.dashboard.count({ where: { workspaceId: req.workspace!.id, archivedAt: null } })) >= limit) {
    throw new EntitlementError("PLAN_LIMIT", `This workspace can have ${limit} dashboards on your plan. Archive one or upgrade.`);
  }
  const d = await prisma.dashboard.create({
    data: { orgId: req.org!.id, workspaceId: req.workspace!.id, name: input.name, description: input.description ?? null, draft: blankDoc() as unknown as Prisma.InputJsonValue, templateKey: input.templateKey ?? null, createdById: req.userId, updatedById: req.userId },
  });
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.created", entityType: "dashboard", entityId: d.id, entityName: d.name, ip: req.ip });
  res.status(201).json(summary(d, await names([req.userId ?? null])));
});

/** A copy of a saved report as a dashboard. The report, its schedule and its share links are left exactly as they were. */
dashboardsRouter.post("/dashboards/from-report", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const { reportId } = parse(z.object({ reportId: z.string().min(1).max(40) }), req.body);
  const report = await prisma.report.findFirst({ where: { id: reportId, workspaceId: req.workspace!.id } });
  if (!report) throw notFound("Report");
  const limit = DASHBOARDS_PER_WORKSPACE[req.org!.plan as PlanId];
  if ((await prisma.dashboard.count({ where: { workspaceId: req.workspace!.id, archivedAt: null } })) >= limit) {
    throw new EntitlementError("PLAN_LIMIT", `This workspace can have ${limit} dashboards on your plan. Archive one or upgrade.`);
  }
  const config = reportConfigSchema.safeParse(report.config);
  if (!config.success) throw badRequest("This report's settings can't be converted.");
  let n = 0;
  const doc = reportToDashboardDoc(config.data, () => `w${Date.now().toString(36)}${(n++).toString(36)}${randomToken(3)}`);
  const d = await prisma.dashboard.create({
    data: { orgId: req.org!.id, workspaceId: req.workspace!.id, name: report.name.slice(0, 80), description: report.description?.slice(0, 300) ?? null, draft: doc as unknown as Prisma.InputJsonValue, templateKey: "from_report", createdById: req.userId, updatedById: req.userId },
  });
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.created", entityType: "dashboard", entityId: d.id, entityName: d.name, ip: req.ip });
  res.status(201).json(summary(d, await names([req.userId ?? null])));
});

dashboardsRouter.get("/dashboards/:id", requirePermission("data:view"), async (req, res) => {
  requirePlan(req);
  const d = await find(req, String(req.params.id));
  const wantDraft = canEdit(req) && req.query.v !== "published";
  if (!wantDraft && d.publishedVersion == null) throw notFound("Dashboard");
  const doc = wantDraft ? parseDoc(d.draft) : await publishedDoc(d);
  const dto: DashboardDTO = { ...summary(d, await names([d.updatedById])), doc, revision: d.draftRevision, viewing: wantDraft ? "draft" : "published", canEdit: canEdit(req) };
  res.json(dto);
});

// ───────── Edit ─────────

/** Autosave. A save that carries an old revision is refused, so two tabs can't overwrite each other without knowing. */
dashboardsRouter.put("/dashboards/:id/draft", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const { doc, revision } = parse(saveDraftSchema, req.body);
  const valid = parseDoc(doc);
  const d = await find(req, String(req.params.id));
  const r = await prisma.dashboard.updateMany({
    where: { id: d.id, draftRevision: revision },
    data: { draft: valid as unknown as Prisma.InputJsonValue, draftRevision: revision + 1, updatedById: req.userId },
  });
  if (r.count === 0) throw conflict("This dashboard was changed somewhere else. Reload to see the latest, or keep yours.");
  res.json({ revision: revision + 1, savedAt: new Date().toISOString() });
});

dashboardsRouter.patch("/dashboards/:id", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const input = parse(patchDashboardSchema, req.body);
  const d = await find(req, String(req.params.id));
  if (input.portalVisible !== undefined && !can(req.membership!.role, "dashboards:share")) throw forbidden();
  const updated = await prisma.dashboard.update({
    where: { id: d.id },
    data: { ...(input.name ? { name: input.name } : {}), ...(input.description !== undefined ? { description: input.description } : {}), ...(input.portalVisible !== undefined ? { portalVisible: input.portalVisible } : {}), updatedById: req.userId },
  });
  res.json(summary(updated, await names([req.userId ?? null])));
});

dashboardsRouter.delete("/dashboards/:id", requirePermission("dashboards:edit"), async (req, res) => {
  const d = await find(req, String(req.params.id));
  // Links and the email schedule end here, so restoring can't quietly reopen outside access.
  await prisma.$transaction([
    prisma.dashboard.update({ where: { id: d.id }, data: { archivedAt: new Date(), updatedById: req.userId } }),
    prisma.dashboardShare.updateMany({ where: { dashboardId: d.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.dashboardSchedule.deleteMany({ where: { dashboardId: d.id } }),
  ]);
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.archived", entityType: "dashboard", entityId: d.id, entityName: d.name, ip: req.ip });
  res.status(204).end();
});

// ───────── Archive ─────────

dashboardsRouter.get("/dashboards-archived", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const rows = await prisma.dashboard.findMany({ where: { workspaceId: req.workspace!.id, archivedAt: { not: null } }, orderBy: { archivedAt: "desc" } });
  res.json(rows.filter((d) => mayOpen(req, d)).map((d): ArchivedDashboardDTO => ({ id: d.id, name: d.name, archivedAt: d.archivedAt!.toISOString(), deletesAt: new Date(d.archivedAt!.getTime() + ARCHIVE_KEEP_DAYS * 86_400_000).toISOString() })));
});

dashboardsRouter.post("/dashboards/:id/unarchive", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const d = await prisma.dashboard.findFirst({ where: { id: String(req.params.id), workspaceId: req.workspace!.id, archivedAt: { not: null } } });
  if (!d) throw notFound("Dashboard");
  const limit = DASHBOARDS_PER_WORKSPACE[req.org!.plan as PlanId];
  if ((await prisma.dashboard.count({ where: { workspaceId: d.workspaceId, archivedAt: null } })) >= limit) throw new EntitlementError("PLAN_LIMIT", `This workspace can have ${limit} dashboards on your plan. Archive one first.`);
  // It comes back off the client portal: whoever restores it decides again whether clients see it.
  const restored = await prisma.dashboard.update({ where: { id: d.id }, data: { archivedAt: null, portalVisible: false, updatedById: req.userId } });
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.unarchived", entityType: "dashboard", entityId: d.id, entityName: d.name, ip: req.ip });
  res.json(summary(restored, await names([req.userId ?? null])));
});

// ───────── Publish and versions ─────────

dashboardsRouter.post("/dashboards/:id/publish", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const { note } = parse(publishSchema, req.body ?? {});
  const d = await find(req, String(req.params.id));
  const doc = parseDoc(d.draft);
  const version = (d.publishedVersion ?? 0) + 1;
  const [updated] = await prisma.$transaction([
    prisma.dashboard.update({ where: { id: d.id }, data: { publishedVersion: version, publishedRevision: d.draftRevision, updatedById: req.userId } }),
    prisma.dashboardVersion.create({ data: { dashboardId: d.id, version, doc: doc as unknown as Prisma.InputJsonValue, note: note ?? null, publishedById: req.userId } }),
  ]);
  const old = await prisma.dashboardVersion.findMany({ where: { dashboardId: d.id }, orderBy: { version: "desc" }, skip: VERSIONS_KEPT, select: { id: true } });
  if (old.length) await prisma.dashboardVersion.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.published", entityType: "dashboard", entityId: d.id, entityName: d.name, changes: { version: { from: d.publishedVersion, to: version } }, ip: req.ip });
  res.json(summary(updated, await names([req.userId ?? null])));
});

dashboardsRouter.get("/dashboards/:id/versions", requirePermission("dashboards:edit"), async (req, res) => {
  const d = await find(req, String(req.params.id));
  const rows = await prisma.dashboardVersion.findMany({ where: { dashboardId: d.id }, orderBy: { version: "desc" }, select: { version: true, note: true, createdAt: true, publishedById: true } });
  const who = await names(rows.map((r) => r.publishedById));
  res.json(rows.map((r): DashboardVersionDTO => ({ version: r.version, note: r.note, createdAt: r.createdAt.toISOString(), publishedByName: r.publishedById ? (who.get(r.publishedById) ?? null) : null })));
});

/** Puts an older version back as the draft (it is published again only when someone publishes). */
dashboardsRouter.post("/dashboards/:id/versions/:version/restore", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const d = await find(req, String(req.params.id));
  const v = await prisma.dashboardVersion.findUnique({ where: { dashboardId_version: { dashboardId: d.id, version: Number(req.params.version) || 0 } } });
  if (!v) throw notFound("Version");
  const updated = await prisma.dashboard.update({ where: { id: d.id }, data: { draft: v.doc as Prisma.InputJsonValue, draftRevision: d.draftRevision + 1, updatedById: req.userId } });
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.version_restored", entityType: "dashboard", entityId: d.id, entityName: d.name, changes: { version: { from: null, to: v.version } }, ip: req.ip });
  res.json({ revision: updated.draftRevision });
});

/** A copy of the draft, in this workspace or another one of the same organization the member can open. */
dashboardsRouter.post("/dashboards/:id/duplicate", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const input = parse(duplicateSchema, req.body ?? {});
  const d = await find(req, String(req.params.id));
  let workspaceId = d.workspaceId;
  if (input.targetWorkspaceId && input.targetWorkspaceId !== d.workspaceId) {
    const target = await prisma.workspace.findFirst({ where: { id: input.targetWorkspaceId, orgId: d.orgId, archivedAt: null } });
    if (!target) throw notFound("Workspace");
    const allowed = hasAllWorkspaceAccess(req.membership!.role) || (await prisma.membershipWorkspace.count({ where: { membershipId: req.membership!.id, workspaceId: target.id } })) > 0;
    if (!allowed) throw notFound("Workspace");
    workspaceId = target.id;
  }
  const limit = DASHBOARDS_PER_WORKSPACE[req.org!.plan as PlanId];
  if ((await prisma.dashboard.count({ where: { workspaceId, archivedAt: null } })) >= limit) throw new EntitlementError("PLAN_LIMIT", `That workspace already has ${limit} dashboards, the most your plan allows.`);
  const copy = await prisma.dashboard.create({
    data: { orgId: d.orgId, workspaceId, name: input.name ?? `${d.name} (copy)`, description: d.description, draft: d.draft as Prisma.InputJsonValue, templateKey: d.templateKey, restrictedTo: workspaceId === d.workspaceId ? d.restrictedTo : [], createdById: req.userId, updatedById: req.userId },
  });
  await audit({ orgId: d.orgId, workspaceId, userId: req.userId, action: workspaceId === d.workspaceId ? "dashboard.duplicated" : "dashboard.copied_to_workspace", entityType: "dashboard", entityId: copy.id, entityName: copy.name, ip: req.ip });
  res.status(201).json({ ...summary(copy, await names([req.userId ?? null])), workspaceId });
});

// ───────── Widget data ─────────

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

/** Data for one widget of a saved dashboard: the server looks the query up, the viewer only chooses range and controls. */
dashboardsRouter.get("/dashboards/:id/widgets/:widgetId/data", requirePermission("data:view"), async (req, res) => {
  requirePlan(req);
  const q = parse(widgetDataQuery, req.query);
  const d = await find(req, String(req.params.id));
  const draft = q.v === "draft" && canEdit(req);
  if (!draft && d.publishedVersion == null) throw notFound("Dashboard");
  const doc = draft ? parseDoc(d.draft) : await publishedDoc(d);
  const widget = doc.pages.flatMap((p) => p.widgets).find((w) => w.id === req.params.widgetId);
  if (!widget || !("query" in widget) || !widget.query || !QUERY_WIDGETS.includes(widget.type)) throw notFound("Widget");

  const today = todayIn(req.workspace!.timezone);
  const range = q.from && q.to && isoDay.test(q.from) && isoDay.test(q.to) && q.from <= q.to ? { from: q.from, to: q.to } : resolveReportPreset(doc.controls.date.preset, today);
  const mode = doc.controls.date.compare;
  const compareRange = widget.query.compare && mode ? (mode === "previous_year" ? previousYear(range.from, range.to) : previousPeriod(range.from, range.to)) : null;
  const ignored = new Set(widget.ignoreControls ?? []);
  const controls = Object.fromEntries(Object.entries(parseControls(q.c)).filter(([k]) => !ignored.has(k)));
  const paged = widget.type === "table" ? widget.display.pageSize : undefined;

  const result = await run(
    req.workspace!.id,
    { query: drillQuery(widget.query, widget.options?.drill, parsePath(q.d)), range, compareRange, controls, ...(paged ? { pageSize: paged, offset: q.page * paged } : {}) },
    { calcs: doc.calcs, groupings: doc.groupings, params: doc.params, refresh: q.refresh === "1" && canEdit(req) },
  );
  res.json(result);
});

/** An unsaved widget's query, for the editor's live preview. */
dashboardsRouter.post("/dashboards/preview", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const b = parse(previewSchema, req.body);
  const range = { from: b.from, to: b.to };
  const compareRange = b.query.compare && b.compare ? (b.compare === "previous_year" ? previousYear(range.from, range.to) : previousPeriod(range.from, range.to)) : null;
  res.json(await run(req.workspace!.id, { query: b.query, range, compareRange, controls: b.controls }, { calcs: b.calcs, groupings: b.groupings, params: b.params, refresh: b.refresh }));
});

// ───────── Sharing ─────────

const shareDto = (s: { id: string; kind: string; token: string; passwordHash: string | null; expiresAt: Date | null; revokedAt: Date | null; rangePolicy: string; maxLookbackDays: number; allowFilters: boolean; embedOrigins: string[]; emails: string[]; viewCount: number; lastViewedAt: Date | null; createdAt: Date }): DashboardShareDTO => ({
  id: s.id,
  kind: s.kind as "link" | "embed",
  token: s.token,
  hasPassword: Boolean(s.passwordHash),
  expiresAt: s.expiresAt?.toISOString() ?? null,
  revokedAt: s.revokedAt?.toISOString() ?? null,
  rangePolicy: s.rangePolicy as "fixed" | "within",
  maxLookbackDays: s.maxLookbackDays,
  allowFilters: s.allowFilters,
  embedOrigins: s.embedOrigins,
  emails: s.emails,
  viewCount: s.viewCount,
  lastViewedAt: s.lastViewedAt?.toISOString() ?? null,
  createdAt: s.createdAt.toISOString(),
});

/** Each invited person gets the link; opening it still asks for a code sent to that address. */
async function sendShareInvites(share: { emails: string[]; token: string }, dashboardName: string, workspaceName: string) {
  const url = `${process.env.WEB_URL || "http://localhost:3100"}/d/${share.token}`;
  await Promise.all(
    share.emails.map((to) =>
      sendMail({ to: [to], subject: `${dashboardName} has been shared with you`, heading: esc(dashboardName), body: `A dashboard from <strong>${esc(workspaceName)}</strong> has been shared with ${esc(to)}. Open it and ask for your sign-in code.`, cta: { label: "Open dashboard", url } }).catch((err) => console.error("[dashboard-invite] email failed", err)),
    ),
  );
}

/** Embeds (and their custom origins) are an Agency feature, like white labelling. */
function requireEmbed(req: Request) {
  if (!planHasFeature(req.org!.plan as PlanId, "white_label")) throw new EntitlementError("FEATURE_LOCKED", "Embedding dashboards is available on the Agency plan.");
}

dashboardsRouter.get("/dashboards/:id/shares", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const d = await find(req, String(req.params.id));
  const list = await prisma.dashboardShare.findMany({ where: { dashboardId: d.id, revokedAt: null }, orderBy: { createdAt: "desc" } });
  res.json(list.map(shareDto));
});

dashboardsRouter.post("/dashboards/:id/shares", requirePermission("dashboards:share"), async (req, res) => {
  requirePlan(req);
  const b = parse(createShareSchema, req.body);
  if (b.kind === "embed") requireEmbed(req);
  const d = await find(req, String(req.params.id));
  if (d.publishedVersion == null) throw badRequest("Publish the dashboard before sharing it.");
  if (b.expiresAt && new Date(b.expiresAt) <= new Date()) throw badRequest("The expiry date must be in the future.");
  if (b.kind === "link" && b.embedOrigins.length) throw badRequest("Only embeds have allowed sites.");
  if (b.kind === "embed" && b.emails.length) throw badRequest("Invite by email works with links, not embeds.");
  const share = await prisma.dashboardShare.create({
    data: {
      dashboardId: d.id,
      kind: b.kind,
      emails: [...new Set(b.emails)],
      token: randomToken(24),
      passwordHash: b.password ? await hashPassword(b.password) : null,
      expiresAt: b.expiresAt ? new Date(b.expiresAt) : null,
      rangePolicy: b.rangePolicy,
      maxLookbackDays: b.maxLookbackDays,
      allowFilters: b.allowFilters,
      embedOrigins: b.embedOrigins,
      createdById: req.userId,
    },
  });
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.shared", entityType: "dashboard", entityId: d.id, entityName: d.name });
  if (share.emails.length) await sendShareInvites(share, d.name, req.workspace!.name);
  res.status(201).json(shareDto(share));
});

dashboardsRouter.patch("/dashboards/:id/shares/:shareId", requirePermission("dashboards:share"), async (req, res) => {
  requirePlan(req);
  const b = parse(updateShareSchema, req.body);
  const d = await find(req, String(req.params.id));
  const cur = await prisma.dashboardShare.findFirst({ where: { id: String(req.params.shareId), dashboardId: d.id, revokedAt: null } });
  if (!cur) throw notFound("Link");
  if (b.expiresAt && new Date(b.expiresAt) <= new Date()) throw badRequest("The expiry date must be in the future.");
  if (cur.kind === "link" && b.embedOrigins?.length) throw badRequest("Only embeds have allowed sites.");
  const updated = await prisma.dashboardShare.update({
    where: { id: cur.id },
    data: {
      ...(b.password !== undefined ? { passwordHash: b.password ? await hashPassword(b.password) : null } : {}),
      ...(b.expiresAt !== undefined ? { expiresAt: b.expiresAt ? new Date(b.expiresAt) : null } : {}),
      ...(b.rangePolicy ? { rangePolicy: b.rangePolicy } : {}),
      ...(b.maxLookbackDays ? { maxLookbackDays: b.maxLookbackDays } : {}),
      ...(b.allowFilters !== undefined ? { allowFilters: b.allowFilters } : {}),
      ...(b.embedOrigins ? { embedOrigins: b.embedOrigins } : {}),
    },
  });
  res.json(shareDto(updated));
});

/** Turning a link off keeps its row (and view count) but the token stops working at once. */
dashboardsRouter.delete("/dashboards/:id/shares/:shareId", requirePermission("dashboards:share"), async (req, res) => {
  requirePlan(req);
  const d = await find(req, String(req.params.id));
  const cur = await prisma.dashboardShare.findFirst({ where: { id: String(req.params.shareId), dashboardId: d.id, revokedAt: null } });
  if (!cur) throw notFound("Link");
  await prisma.dashboardShare.update({ where: { id: cur.id }, data: { revokedAt: new Date() } });
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.unshared", entityType: "dashboard", entityId: d.id, entityName: d.name });
  res.status(204).end();
});

// ───────── Email schedule ─────────

const scheduleDto = (s: { datePreset: string | null; attachCsv: boolean; slack: boolean; frequency: string; hour: number; dayOfWeek: number; dayOfMonth: number; recipients: string[]; nextRunAt: Date; lastRunAt: Date | null; lastStatus: string | null; lastError: string | null }): DashboardScheduleDTO => ({
  frequency: s.frequency as DashboardScheduleDTO["frequency"],
  hour: s.hour,
  dayOfWeek: s.dayOfWeek,
  dayOfMonth: s.dayOfMonth,
  recipients: s.recipients,
  datePreset: s.datePreset as DashboardScheduleDTO["datePreset"],
  attachCsv: s.attachCsv,
  slack: s.slack,
  nextRunAt: s.nextRunAt.toISOString(),
  lastRunAt: s.lastRunAt?.toISOString() ?? null,
  lastStatus: s.lastStatus as DashboardScheduleDTO["lastStatus"],
  lastError: s.lastError,
});

dashboardsRouter.get("/dashboards/:id/schedule", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const d = await find(req, String(req.params.id));
  const s = await prisma.dashboardSchedule.findUnique({ where: { dashboardId: d.id } });
  res.json(s ? scheduleDto(s) : null);
});

dashboardsRouter.put("/dashboards/:id/schedule", requirePermission("dashboards:share"), async (req, res) => {
  requirePlan(req);
  assertFeature(req.org!, "scheduled_reports");
  const b = parse(dashboardScheduleSchema, req.body);
  const d = await find(req, String(req.params.id));
  if (d.publishedVersion == null) throw badRequest("Publish the dashboard before scheduling it.");
  const next = nextDashboardRun(b, req.workspace!.timezone);
  const data = { ...b, recipients: [...new Set(b.recipients.map((r) => r.toLowerCase()))], nextRunAt: next };
  const s = await prisma.dashboardSchedule.upsert({ where: { dashboardId: d.id }, create: { ...data, dashboardId: d.id, createdById: req.userId }, update: data });
  await audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action: "dashboard.scheduled", entityType: "dashboard", entityId: d.id, entityName: d.name });
  res.json(scheduleDto(s));
});

dashboardsRouter.delete("/dashboards/:id/schedule", requirePermission("dashboards:share"), async (req, res) => {
  requirePlan(req);
  const d = await find(req, String(req.params.id));
  await prisma.dashboardSchedule.deleteMany({ where: { dashboardId: d.id } });
  res.status(204).end();
});

/** Sends the email now, without moving the schedule's next time, so the owner can see what recipients get. */
dashboardsRouter.post("/dashboards/:id/schedule/send-now", requirePermission("dashboards:share"), async (req, res) => {
  requirePlan(req);
  assertFeature(req.org!, "scheduled_reports");
  const d = await find(req, String(req.params.id));
  const s = await prisma.dashboardSchedule.findUnique({ where: { dashboardId: d.id } });
  if (!s) throw notFound("Schedule");
  const before = s.nextRunAt;
  try {
    const status = await deliverDashboard(s.id, "manual");
    if (status === "SKIPPED") throw badRequest("Nothing was sent: the dashboard isn't published or every recipient turned off report emails.");
  } finally {
    await prisma.dashboardSchedule.update({ where: { id: s.id }, data: { nextRunAt: before } });
  }
  res.json(scheduleDto(await prisma.dashboardSchedule.findUniqueOrThrow({ where: { id: s.id } })));
});
