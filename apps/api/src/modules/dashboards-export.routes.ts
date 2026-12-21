/**
 * Exports of a saved dashboard's widgets for signed-in members: a widget as CSV, the whole dashboard as PDF.
 * Mounted under /api/workspaces/:workspaceId after loadWorkspace. Same visibility rules as the widget data route:
 * a client only reaches published, portal-visible dashboards, and sees them as published (no range or filters of their own).
 */
import { dashboardBranding, dashboardRange, EntitlementError, queryWidgets, renderDashboardPdf, runWidget, studioToCsv, StudioError } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { can, dashboardDocSchema, parseControls, planHasFeature, widgetDataQuery, type PlanId } from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const dashboardsExportRouter = Router({ mergeParams: true });

/** The copy of the dashboard this member may export, and whether they see it as a client does. */
async function exportable(req: Request) {
  if (!planHasFeature(req.org!.plan as PlanId, "dashboards")) throw new EntitlementError("FEATURE_LOCKED", "Dashboards are available on the Growth plan and above.");
  const q = parse(widgetDataQuery, req.query);
  const role = req.membership!.role;
  const client = role === "CLIENT";
  const d = await prisma.dashboard.findFirst({ where: { id: String(req.params.id), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!d || (client && (d.publishedVersion == null || !d.portalVisible))) throw notFound("Dashboard");
  const draft = q.v === "draft" && can(role, "dashboards:edit");
  if (!draft && d.publishedVersion == null) throw notFound("Dashboard");
  const raw = draft ? d.draft : (await prisma.dashboardVersion.findUnique({ where: { dashboardId_version: { dashboardId: d.id, version: d.publishedVersion! } } }))?.doc;
  const parsed = dashboardDocSchema.safeParse(raw);
  if (!raw || !parsed.success) throw notFound("Dashboard");
  const view = client ? {} : { from: q.from, to: q.to, controls: parseControls(q.c) };
  return { d, doc: parsed.data, view };
}

dashboardsExportRouter.get("/dashboards/:id/widgets/:widgetId/csv", requirePermission("data:view"), async (req, res) => {
  const { doc, view } = await exportable(req);
  const widget = queryWidgets(doc).find((w) => w.id === req.params.widgetId);
  if (!widget) throw notFound("Widget");
  try {
    const result = await runWidget(req.workspace!, doc, widget, view);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${(widget.title || "widget").replace(/[^\w.-]+/g, "_")}.csv"`);
    res.send(studioToCsv(result));
  } catch (e) {
    if (e instanceof StudioError) throw badRequest(e.message);
    throw e;
  }
});

dashboardsExportRouter.get("/dashboards/:id/pdf", requirePermission("data:view"), async (req, res) => {
  const { d, doc, view } = await exportable(req);
  const results = new Map<string, Awaited<ReturnType<typeof runWidget>> | null>();
  await Promise.all(queryWidgets(doc).map(async (w) => void results.set(w.id, await runWidget(req.workspace!, doc, w, view).catch(() => null))));
  const pdf = await renderDashboardPdf({ name: d.name, workspaceName: req.workspace!.name, range: dashboardRange(doc, req.workspace!.timezone, view), branding: dashboardBranding(req.org!), doc, results });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${d.name.replace(/[^\w.-]+/g, "_")}.pdf"`);
  res.send(pdf);
});
