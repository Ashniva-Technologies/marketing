/** Send history of a dashboard's email schedule (last 10 attempts). Mounted under /api/workspaces/:workspaceId. */
import { EntitlementError } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { planHasFeature, type DashboardRunDTO, type PlanId } from "@ashniva/shared";
import { Router } from "express";
import { notFound } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const dashboardsHistoryRouter = Router({ mergeParams: true });

dashboardsHistoryRouter.get("/dashboards/:id/schedule/runs", requirePermission("dashboards:edit"), async (req, res) => {
  if (!planHasFeature(req.org!.plan as PlanId, "dashboards")) throw new EntitlementError("FEATURE_LOCKED", "Dashboards are available on the Growth plan and above.");
  const d = await prisma.dashboard.findFirst({ where: { id: String(req.params.id), workspaceId: req.workspace!.id, archivedAt: null }, select: { id: true } });
  if (!d) throw notFound("Dashboard");
  const runs = await prisma.dashboardRun.findMany({ where: { dashboardId: d.id }, orderBy: { createdAt: "desc" }, take: 10 });
  res.json(runs.map((r): DashboardRunDTO => ({ id: r.id, status: r.status as DashboardRunDTO["status"], trigger: r.trigger as DashboardRunDTO["trigger"], recipients: r.recipients, error: r.error, createdAt: r.createdAt.toISOString() })));
});
