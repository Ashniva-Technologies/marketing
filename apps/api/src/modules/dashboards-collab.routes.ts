/**
 * Working on a dashboard together: who may open it, folders, comments and chart alerts. The guard at the top runs
 * before every /dashboards/:id route of the routers mounted after this one.
 */
import { askDashboard, audit, buildDashboardWithAi, EntitlementError, sharedRedis, studioAiBlocked } from "@ashniva/core";
import { prisma, type Dashboard } from "@ashniva/db";
import {
  can,
  dashboardAccessSchema,
  dashboardAiSchema,
  dashboardAskSchema,
  dashboardDocSchema,
  dashboardAlertSchema,
  dashboardCommentSchema,
  dashboardFolderSchema,
  planHasFeature,
  type DashboardAccessDTO,
  type DashboardAlertDTO,
  type DashboardCommentDTO,
  type PlanId,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, forbidden, HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { mayOpen } from "./dashboards-access";

export const dashboardCollabRouter: Router = Router({ mergeParams: true });

dashboardCollabRouter.use("/dashboards/:dashboardId", async (req, _res, next) => {
  const d = await prisma.dashboard.findFirst({ where: { id: String(req.params.dashboardId), workspaceId: req.workspace!.id }, select: { restrictedTo: true, createdById: true } });
  // Someone outside the list is told it isn't there, the same as for an id that doesn't exist.
  if (d && !mayOpen(req, d)) throw notFound("Dashboard");
  next();
});

/** The dashboard, for the people who work on it (never a client). */
async function member(req: Request): Promise<Dashboard> {
  if (!planHasFeature(req.org!.plan as PlanId, "dashboards")) throw new EntitlementError("FEATURE_LOCKED", "Dashboards are available on the Growth plan and above.");
  if (req.membership!.role === "CLIENT") throw forbidden();
  const d = await prisma.dashboard.findFirst({ where: { id: String(req.params.id), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!d) throw notFound("Dashboard");
  return d;
}

const note = (req: Request, d: Dashboard, action: string) => audit({ orgId: d.orgId, workspaceId: d.workspaceId, userId: req.userId, action, entityType: "dashboard", entityId: d.id, entityName: d.name, ip: req.ip });

dashboardCollabRouter.put("/dashboards/:id/folder", requirePermission("dashboards:edit"), async (req, res) => {
  const d = await member(req);
  const { folder } = parse(dashboardFolderSchema, req.body);
  await prisma.dashboard.update({ where: { id: d.id }, data: { folder: folder || null } });
  res.status(204).end();
});

// ───────── Who may open it ─────────

const people = (req: Request) =>
  prisma.membership.findMany({
    where: { orgId: req.workspace!.orgId, role: { not: "CLIENT" }, OR: [{ role: { in: ["OWNER", "ADMIN"] } }, { workspaces: { some: { workspaceId: req.workspace!.id } } }] },
    select: { userId: true, role: true, user: { select: { name: true, email: true } } },
  });

dashboardCollabRouter.get("/dashboards/:id/access", requirePermission("dashboards:share"), async (req, res) => {
  const d = await member(req);
  const dto: DashboardAccessDTO = {
    userIds: d.restrictedTo,
    members: (await people(req)).map((m) => ({ id: m.userId, name: m.user.name || m.user.email, role: m.role, always: m.role === "OWNER" || m.role === "ADMIN" || m.userId === d.createdById })),
  };
  res.json(dto);
});

dashboardCollabRouter.put("/dashboards/:id/access", requirePermission("dashboards:share"), async (req, res) => {
  const d = await member(req);
  const { userIds } = parse(dashboardAccessSchema, req.body);
  const known = new Set((await people(req)).map((m) => m.userId));
  if (userIds.some((id) => !known.has(id))) throw badRequest("Pick people who can open this workspace.");
  // Nobody can lock themselves out by leaving their own name off.
  const list = userIds.length ? [...new Set([...userIds, req.userId!])] : [];
  await prisma.dashboard.update({ where: { id: d.id }, data: { restrictedTo: list } });
  await note(req, d, "dashboard.access_changed");
  res.status(204).end();
});

// ───────── Comments ─────────

dashboardCollabRouter.get("/dashboards/:id/comments", requirePermission("data:view"), async (req, res) => {
  const d = await member(req);
  const rows = await prisma.dashboardComment.findMany({ where: { dashboardId: d.id }, orderBy: { createdAt: "asc" }, take: 500 });
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true } });
  const name = new Map(users.map((u) => [u.id, u.name]));
  const list: DashboardCommentDTO[] = rows.map((r) => ({ id: r.id, author: name.get(r.userId) || "Someone who left", mine: r.userId === req.userId, widgetId: r.widgetId, body: r.body, resolved: !!r.resolvedAt, createdAt: r.createdAt.toISOString() }));
  res.json({ comments: list });
});

dashboardCollabRouter.post("/dashboards/:id/comments", requirePermission("data:view"), async (req, res) => {
  const d = await member(req);
  const body = parse(dashboardCommentSchema, req.body);
  const c = await prisma.dashboardComment.create({ data: { dashboardId: d.id, userId: req.userId!, ...body } });
  res.status(201).json({ id: c.id });
});

async function comment(req: Request) {
  const d = await member(req);
  const c = await prisma.dashboardComment.findFirst({ where: { id: String(req.params.commentId), dashboardId: d.id } });
  if (!c) throw notFound("Comment");
  return c;
}

dashboardCollabRouter.post("/dashboards/:id/comments/:commentId/resolve", requirePermission("data:view"), async (req, res) => {
  const c = await comment(req);
  await prisma.dashboardComment.update({ where: { id: c.id }, data: { resolvedAt: c.resolvedAt ? null : new Date() } });
  res.status(204).end();
});

dashboardCollabRouter.delete("/dashboards/:id/comments/:commentId", requirePermission("data:view"), async (req, res) => {
  const c = await comment(req);
  if (c.userId !== req.userId && !can(req.membership!.role, "dashboards:share")) throw forbidden();
  await prisma.dashboardComment.delete({ where: { id: c.id } });
  res.status(204).end();
});

// ───────── Alerts (each person's own) ─────────

dashboardCollabRouter.get("/dashboards/:id/alerts", requirePermission("data:view"), async (req, res) => {
  const d = await member(req);
  const rows = await prisma.dashboardAlert.findMany({ where: { dashboardId: d.id, createdById: req.userId! }, orderBy: { createdAt: "asc" } });
  const alerts: DashboardAlertDTO[] = rows.map((a) => ({ id: a.id, widgetId: a.widgetId, metric: a.metric, direction: a.direction as "above" | "below", threshold: a.threshold, triggered: a.triggered, lastValue: a.lastValue }));
  res.json({ alerts });
});

dashboardCollabRouter.post("/dashboards/:id/alerts", requirePermission("data:view"), async (req, res) => {
  const d = await member(req);
  const body = parse(dashboardAlertSchema, req.body);
  if ((await prisma.dashboardAlert.count({ where: { dashboardId: d.id, createdById: req.userId! } })) >= 20) throw badRequest("At most 20 alerts per dashboard.");
  const a = await prisma.dashboardAlert.create({ data: { dashboardId: d.id, createdById: req.userId!, ...body } });
  res.status(201).json({ id: a.id });
});

dashboardCollabRouter.delete("/dashboards/:id/alerts/:alertId", requirePermission("data:view"), async (req, res) => {
  const d = await member(req);
  const { count } = await prisma.dashboardAlert.deleteMany({ where: { id: String(req.params.alertId), dashboardId: d.id, createdById: req.userId! } });
  if (!count) throw notFound("Alert");
  res.status(204).end();
});

// ───────── Editing together ─────────

const HERE_MS = 15_000;

/** The editor checks in every few seconds: who else is here, and has the draft moved on. */
dashboardCollabRouter.post("/dashboards/:id/presence", requirePermission("dashboards:edit"), async (req, res) => {
  const d = await member(req);
  const key = `dash-live:${d.id}`;
  const redis = sharedRedis();
  const now = Date.now();
  await redis.multi().hset(key, req.userId!, String(now)).expire(key, 60).exec();
  const seen = await redis.hgetall(key);
  const others = Object.entries(seen).filter(([id, at]) => id !== req.userId && now - Number(at) < HERE_MS).map(([id]) => id);
  const users = others.length ? await prisma.user.findMany({ where: { id: { in: others } }, select: { name: true, email: true } }) : [];
  res.json({ revision: d.draftRevision, others: users.map((u) => u.name || u.email) });
});

// ───────── AI ─────────

async function aiCaller(req: Request) {
  if (!planHasFeature(req.org!.plan as PlanId, "dashboards")) throw new EntitlementError("FEATURE_LOCKED", "Dashboards are available on the Growth plan and above.");
  if (req.membership!.role === "CLIENT") throw forbidden();
  const blocked = await studioAiBlocked(req.org!.id);
  if (blocked) throw new HttpError(402, "AI_UNAVAILABLE", blocked);
  return { orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId };
}

/** A draft from a description. Nothing is saved: the page makes the dashboard from it. */
dashboardCollabRouter.post("/dashboards-ai", requirePermission("dashboards:edit"), async (req, res) => {
  const caller = await aiCaller(req);
  const { request } = parse(dashboardAiSchema, req.body);
  const made = await buildDashboardWithAi(caller, request);
  if (!made) throw new HttpError(422, "AI_NO_CHARTS", "Couldn't make charts from that. Say which numbers you want to see, e.g. spend and leads by platform.");
  res.json(made);
});

dashboardCollabRouter.post("/dashboards/:id/ask", requirePermission("data:view"), async (req, res) => {
  const d = await member(req);
  const caller = await aiCaller(req);
  const { question } = parse(dashboardAskSchema, req.body);
  const doc = dashboardDocSchema.parse(d.draft);
  res.json({ answer: await askDashboard(caller, req.workspace!, d.name, doc, question) });
});
