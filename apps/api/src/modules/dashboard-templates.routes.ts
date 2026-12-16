/**
 * Agency templates: dashboard layouts an organization saves once and starts new dashboards from in any workspace.
 * Mounted under /api/workspaces/:workspaceId, but they belong to the organization, not the workspace.
 */
import { audit, EntitlementError } from "@ashniva/core";
import { prisma, Prisma } from "@ashniva/db";
import { createTemplateSchema, dashboardDocSchema, DASHBOARD_TEMPLATES_PER_ORG, planHasFeature, type DashboardTemplateDTO, type PlanId } from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const dashboardTemplatesRouter = Router({ mergeParams: true });

function requirePlan(req: Request) {
  if (!planHasFeature(req.org!.plan as PlanId, "dashboards")) throw new EntitlementError("FEATURE_LOCKED", "Dashboards are available on the Growth plan and above.");
}

const dto = (t: { id: string; name: string; description: string | null; createdAt: Date }): DashboardTemplateDTO => ({ id: t.id, name: t.name, description: t.description, createdAt: t.createdAt.toISOString() });

dashboardTemplatesRouter.get("/dashboard-templates", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const list = await prisma.dashboardTemplate.findMany({ where: { orgId: req.org!.id }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, description: true, createdAt: true } });
  res.json(list.map(dto));
});

dashboardTemplatesRouter.get("/dashboard-templates/:id", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const t = await prisma.dashboardTemplate.findFirst({ where: { id: String(req.params.id), orgId: req.org!.id } });
  if (!t) throw notFound("Template");
  const doc = dashboardDocSchema.safeParse(t.doc);
  if (!doc.success) throw badRequest("This template can't be opened any more.");
  res.json({ ...dto(t), doc: doc.data } satisfies DashboardTemplateDTO);
});

dashboardTemplatesRouter.post("/dashboard-templates", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const b = parse(createTemplateSchema, req.body);
  const parsed = dashboardDocSchema.safeParse(b.doc);
  if (!parsed.success) throw badRequest(parsed.error.issues[0] ? `${parsed.error.issues[0].path.join(" › ") || "Dashboard"}: ${parsed.error.issues[0].message}` : "That dashboard isn't valid.");
  if ((await prisma.dashboardTemplate.count({ where: { orgId: req.org!.id } })) >= DASHBOARD_TEMPLATES_PER_ORG) {
    throw new EntitlementError("PLAN_LIMIT", `You can keep ${DASHBOARD_TEMPLATES_PER_ORG} templates. Delete one first.`);
  }
  const t = await prisma.dashboardTemplate.create({
    data: { orgId: req.org!.id, name: b.name, description: b.description, doc: parsed.data as unknown as Prisma.InputJsonValue, createdById: req.userId },
  });
  await audit({ orgId: t.orgId, workspaceId: req.workspace!.id, userId: req.userId, action: "dashboard.template_saved", entityType: "dashboard_template", entityId: t.id, entityName: t.name });
  res.status(201).json(dto(t));
});

dashboardTemplatesRouter.delete("/dashboard-templates/:id", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const t = await prisma.dashboardTemplate.findFirst({ where: { id: String(req.params.id), orgId: req.org!.id } });
  if (!t) throw notFound("Template");
  await prisma.dashboardTemplate.delete({ where: { id: t.id } });
  res.status(204).end();
});
