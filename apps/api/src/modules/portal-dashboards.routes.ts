/**
 * Client portal: the dashboards the agency chose to show (published and marked "visible in portal").
 * Mounted under /api/portal/w/:workspaceId after the portal's sign-in and workspace checks. Clients see the published
 * range and cannot change filters or ask their own questions.
 */
import { dashboardRange, queryWidgets, renderDashboardPdf, runWidget, studioToCsv, StudioError } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { BRAND, dashboardDocSchema, planHasFeature, widgetDataQuery, type DashboardDoc, type PlanId } from "@ashniva/shared";
import { Router, type Request } from "express";
import { HttpError, notFound, parse } from "../lib/errors";

export const portalDashboardsRouter = Router({ mergeParams: true });

async function load(req: Request) {
  const d = await prisma.dashboard.findFirst({ where: { id: String(req.params.id), workspaceId: req.workspace!.id, archivedAt: null, portalVisible: true, publishedVersion: { not: null } } });
  if (!d) throw notFound("Dashboard");
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: d.orgId } });
  if (!planHasFeature(org.plan as PlanId, "dashboards")) throw notFound("Dashboard");
  const v = await prisma.dashboardVersion.findUnique({ where: { dashboardId_version: { dashboardId: d.id, version: d.publishedVersion! } } });
  if (!v) throw notFound("Dashboard");
  return { d, org, doc: dashboardDocSchema.parse(v.doc) as DashboardDoc };
}

portalDashboardsRouter.get("/dashboards", async (req, res) => {
  const list = await prisma.dashboard.findMany({
    where: { workspaceId: req.workspace!.id, archivedAt: null, portalVisible: true, publishedVersion: { not: null } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, description: true, updatedAt: true },
  });
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: req.workspace!.orgId }, select: { plan: true } });
  res.json(planHasFeature(org.plan as PlanId, "dashboards") ? list.map((d) => ({ ...d, updatedAt: d.updatedAt.toISOString() })) : []);
});

portalDashboardsRouter.get("/dashboards/:id", async (req, res) => {
  const { d, doc } = await load(req);
  res.json({ id: d.id, name: d.name, description: d.description, doc, range: dashboardRange(doc, req.workspace!.timezone), currency: req.workspace!.currency, workspaceName: req.workspace!.name });
});

portalDashboardsRouter.get("/dashboards/:id/widgets/:widgetId/data", async (req, res) => {
  const { doc } = await load(req);
  const q = parse(widgetDataQuery, req.query);
  const widget = queryWidgets(doc).find((w) => w.id === req.params.widgetId);
  if (!widget) throw notFound("Widget");
  try {
    res.json(await runWidget(req.workspace!, doc, widget, { page: q.page }));
  } catch (e) {
    if (e instanceof StudioError) throw new HttpError(400, "STUDIO_ERROR", e.message);
    throw e;
  }
});

portalDashboardsRouter.get("/dashboards/:id/widgets/:widgetId/csv", async (req, res) => {
  const { doc } = await load(req);
  const widget = queryWidgets(doc).find((w) => w.id === req.params.widgetId);
  if (!widget) throw notFound("Widget");
  const result = await runWidget(req.workspace!, doc, widget);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${(widget.title || "widget").replace(/[^\w.-]+/g, "_")}.csv"`);
  res.send(studioToCsv(result));
});

portalDashboardsRouter.get("/dashboards/:id/pdf", async (req, res) => {
  const { d, org, doc } = await load(req);
  const range = dashboardRange(doc, req.workspace!.timezone);
  const results = new Map<string, Awaited<ReturnType<typeof runWidget>> | null>();
  await Promise.all(queryWidgets(doc).map(async (w) => void results.set(w.id, await runWidget(req.workspace!, doc, w).catch(() => null))));
  const white = planHasFeature(org.plan as PlanId, "white_label");
  const branding = white
    ? { name: org.brandName || org.name || BRAND.name, color: org.brandColor || "#3b5bdb", logoUrl: org.brandLogoUrl, footer: org.reportFooter }
    : { name: org.name || BRAND.name, color: "#3b5bdb", logoUrl: null, footer: null };
  const pdf = await renderDashboardPdf({ name: d.name, workspaceName: req.workspace!.name, range, branding, doc, results });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${d.name.replace(/[^\w.-]+/g, "_")}.pdf"`);
  res.send(pdf);
});
