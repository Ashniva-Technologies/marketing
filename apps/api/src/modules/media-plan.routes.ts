/**
 * Media plan and pacing, per workspace and month (mounted under /api/workspaces/:workspaceId).
 * Reading needs `data:view`; changing it `campaigns:edit`; sending it to the client `approvals:send`.
 *
 *  GET    /media-plan?month=YYYY-MM              the plan (or null), its versions, campaigns to pick
 *  PUT    /media-plan/:month                     save (every save is a new version)
 *  GET    /media-plan/:month/pacing              plan vs actual, projections, flags
 *  GET    /media-plan/:month/versions/:version   an older version
 *  POST   /media-plan/:month/restore/:version    save an older version as the newest
 *  POST   /media-plan/:month/share               show or hide it on the client portal
 *  POST   /media-plan/:month/goals               set the month's workspace goals from the plan
 *  POST   /media-plan/:month/approval            send it to the client for approval (client approvals)
 *  DELETE /media-plan/:month
 */
import { audit, dayIn, emailClients, goalsFromPlan, mediaPlanPacing, monthOf, planLines } from "@ashniva/core";
import { prisma, type MediaPlan, type Prisma } from "@ashniva/db";
import {
  MEDIA_PLAN_VERSIONS_MAX,
  MONTH_RE,
  mediaPlanApprovalSchema,
  mediaPlanSaveSchema,
  normalizeLine,
  planTotals,
  type MediaPlanDTO,
  type MediaPlanLine,
  type MediaPlanResponse,
  type Platform,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { approvalDetail, buildSnapshot, portalReady } from "../lib/client-work";
import { badRequest, conflict, HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const mediaPlanRouter = Router({ mergeParams: true });

const json = (v: unknown) => v as Prisma.InputJsonValue;
const view = requirePermission("data:view");
const edit = requirePermission("campaigns:edit");

const monthParam = (req: Request) => {
  const m = req.params.month as string;
  if (!MONTH_RE.test(m)) throw badRequest("Use a month like 2026-12.");
  return m;
};

const audited = (req: Request, action: string, plan: { id: string; month: string }, changes?: Record<string, { from: unknown; to: unknown }>) =>
  audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action, entityType: "media_plan", entityId: plan.id, entityName: `Media plan ${plan.month}`, changes, ip: req.ip });

async function planDTO(plan: MediaPlan): Promise<MediaPlanDTO> {
  const [versions, approval] = await Promise.all([
    prisma.mediaPlanVersion.findMany({ where: { planId: plan.id }, orderBy: { version: "desc" }, take: MEDIA_PLAN_VERSIONS_MAX }),
    plan.approvalId ? prisma.clientApproval.findFirst({ where: { id: plan.approvalId, workspaceId: plan.workspaceId }, select: { id: true, status: true, version: true } }) : null,
  ]);
  const ids = [...new Set([plan.updatedById, ...versions.map((v) => v.createdById)].filter((x): x is string => !!x))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const name = new Map(users.map((u) => [u.id, u.name]));
  const lines = planLines(plan.lines);
  return {
    id: plan.id,
    month: plan.month,
    version: plan.version,
    lines,
    notes: plan.notes,
    totals: planTotals(lines),
    sharedAt: plan.sharedAt?.toISOString() ?? null,
    approval,
    alertsEnabled: plan.alertsEnabled,
    alertThreshold: plan.alertThreshold,
    updatedAt: plan.updatedAt.toISOString(),
    updatedBy: plan.updatedById ? (name.get(plan.updatedById) ?? null) : null,
    versions: versions.map((v) => {
      const l = planLines(v.lines);
      return { version: v.version, notes: v.notes, budget: planTotals(l).budget, lines: l.length, createdBy: v.createdById ? (name.get(v.createdById) ?? null) : null, createdAt: v.createdAt.toISOString() };
    }),
  };
}

async function findPlan(req: Request, month = monthParam(req)) {
  const plan = await prisma.mediaPlan.findUnique({ where: { workspaceId_month: { workspaceId: req.workspace!.id, month } } });
  if (!plan) throw notFound("Media plan");
  return plan;
}

/** Lines may only count campaigns of this workspace. */
async function checkCampaigns(workspaceId: string, lines: MediaPlanLine[]) {
  const ids = [...new Set(lines.flatMap((l) => l.campaignIds))];
  if (!ids.length) return;
  const found = await prisma.campaign.count({ where: { id: { in: ids }, adAccount: { workspaceId } } });
  if (found !== ids.length) throw badRequest("Pick campaigns from this workspace's ad accounts.");
}

mediaPlanRouter.get("/media-plan", view, async (req, res) => {
  const ws = req.workspace!;
  const q = parse(z.object({ month: z.string().regex(MONTH_RE).optional() }), req.query);
  const month = q.month ?? monthOf(dayIn(new Date(), ws.timezone));
  const [plan, months, campaigns, ready] = await Promise.all([
    prisma.mediaPlan.findUnique({ where: { workspaceId_month: { workspaceId: ws.id, month } } }),
    prisma.mediaPlan.findMany({ where: { workspaceId: ws.id }, select: { month: true }, orderBy: { month: "desc" }, take: 36 }),
    prisma.campaign.findMany({ where: { adAccount: { workspaceId: ws.id }, status: { not: "REMOVED" } }, select: { id: true, name: true, platform: true, status: true }, orderBy: [{ platform: "asc" }, { name: "asc" }], take: 1000 }),
    portalReady(ws.orgId, ws.id),
  ]);
  const body: MediaPlanResponse = {
    month,
    currency: ws.currency,
    plan: plan ? await planDTO(plan) : null,
    months: months.map((m) => m.month),
    campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, platform: c.platform as Platform, status: c.status })),
    portalReady: ready,
  };
  res.json(body);
});

mediaPlanRouter.get("/media-plan/:month/pacing", view, async (req, res) => {
  const plan = await findPlan(req);
  res.json(await mediaPlanPacing({ ...req.workspace!, orgId: req.org!.id }, plan));
});

mediaPlanRouter.put("/media-plan/:month", edit, async (req, res) => {
  const month = monthParam(req);
  const input = parse(mediaPlanSaveSchema, req.body);
  const ws = req.workspace!;
  const lines = input.lines.map(normalizeLine);
  await checkCampaigns(ws.id, lines);
  const existing = await prisma.mediaPlan.findUnique({ where: { workspaceId_month: { workspaceId: ws.id, month } } });
  const version = (existing?.version ?? 0) + 1;
  const data = { lines: json(lines), notes: input.notes || null, alertsEnabled: input.alertsEnabled, alertThreshold: input.alertThreshold, updatedById: req.userId ?? null };
  const plan = await prisma.$transaction(async (tx) => {
    const p = existing
      ? await tx.mediaPlan.update({ where: { id: existing.id }, data: { ...data, version, alertedKeys: [], alertedAt: null } })
      : await tx.mediaPlan.create({ data: { ...data, orgId: ws.orgId, workspaceId: ws.id, month, version } });
    await tx.mediaPlanVersion.create({ data: { planId: p.id, version, lines: json(lines), notes: input.notes || null, createdById: req.userId ?? null } });
    await tx.mediaPlanVersion.deleteMany({ where: { planId: p.id, version: { lte: version - MEDIA_PLAN_VERSIONS_MAX } } });
    return p;
  });
  const before = existing ? planTotals(planLines(existing.lines)) : null;
  const after = planTotals(lines);
  await audited(req, existing ? "media_plan.updated" : "media_plan.created", plan, {
    version: { from: existing?.version ?? null, to: version },
    budget: { from: before?.budget ?? null, to: after.budget },
    lines: { from: existing ? planLines(existing.lines).length : null, to: lines.length },
  });
  if (input.syncGoals && lines.length) {
    const goals = await goalsFromPlan(ws, month, lines, req.userId ?? null);
    await audit({ orgId: ws.orgId, workspaceId: ws.id, userId: req.userId, action: "workspace.goals_updated", entityType: "workspace", entityId: ws.id, entityName: ws.name, changes: { goals: { from: null, to: goals }, month: { from: null, to: month }, source: { from: null, to: "media plan" } }, ip: req.ip });
  }
  res.json(await planDTO(plan));
});

mediaPlanRouter.get("/media-plan/:month/versions/:version", view, async (req, res) => {
  const plan = await findPlan(req);
  const v = await prisma.mediaPlanVersion.findUnique({ where: { planId_version: { planId: plan.id, version: Number(req.params.version) || 0 } } });
  if (!v) throw notFound("Version");
  res.json({ version: v.version, lines: planLines(v.lines), notes: v.notes, createdAt: v.createdAt.toISOString() });
});

mediaPlanRouter.post("/media-plan/:month/restore/:version", edit, async (req, res) => {
  const plan = await findPlan(req);
  const v = await prisma.mediaPlanVersion.findUnique({ where: { planId_version: { planId: plan.id, version: Number(req.params.version) || 0 } } });
  if (!v) throw notFound("Version");
  const version = plan.version + 1;
  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.mediaPlan.update({ where: { id: plan.id }, data: { lines: json(v.lines), notes: v.notes, version, updatedById: req.userId ?? null, alertedKeys: [], alertedAt: null } });
    await tx.mediaPlanVersion.create({ data: { planId: plan.id, version, lines: json(v.lines), notes: v.notes, createdById: req.userId ?? null } });
    return p;
  });
  await audited(req, "media_plan.restored", plan, { version: { from: plan.version, to: version }, restoredFrom: { from: null, to: v.version } });
  res.json(await planDTO(updated));
});

mediaPlanRouter.post("/media-plan/:month/share", edit, async (req, res) => {
  const { shared } = parse(z.object({ shared: z.boolean() }), req.body);
  const plan = await findPlan(req);
  const updated = await prisma.mediaPlan.update({ where: { id: plan.id }, data: { sharedAt: shared ? (plan.sharedAt ?? new Date()) : null } });
  if (Boolean(plan.sharedAt) !== shared) await audited(req, shared ? "media_plan.shared" : "media_plan.unshared", plan, { sharedWithClient: { from: Boolean(plan.sharedAt), to: shared } });
  res.json(await planDTO(updated));
});

mediaPlanRouter.post("/media-plan/:month/goals", edit, async (req, res) => {
  const plan = await findPlan(req);
  const lines = planLines(plan.lines);
  if (!lines.length) throw badRequest("Add at least one line first.");
  const ws = req.workspace!;
  const goals = await goalsFromPlan(ws, plan.month, lines, req.userId ?? null);
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId: req.userId, action: "workspace.goals_updated", entityType: "workspace", entityId: ws.id, entityName: ws.name, changes: { goals: { from: null, to: goals }, month: { from: null, to: plan.month }, source: { from: null, to: "media plan" } }, ip: req.ip });
  res.json({ goals });
});

mediaPlanRouter.post("/media-plan/:month/approval", requirePermission("approvals:send"), async (req, res) => {
  const input = parse(mediaPlanApprovalSchema, req.body ?? {});
  const plan = await findPlan(req);
  const ws = req.workspace!;
  if (!(await portalReady(ws.orgId, ws.id))) {
    throw new HttpError(409, "PORTAL_REQUIRED", "Clients approve in the client portal. Turn it on and add this workspace first (Settings → Client portal).");
  }
  if (plan.approvalId) {
    const open = await prisma.clientApproval.findFirst({ where: { id: plan.approvalId, status: { in: ["PENDING", "CHANGES_REQUESTED"] } } });
    if (open) throw conflict("This plan is already with the client. Send a new version of that approval from Client approvals instead.");
  }
  const { snapshot, hash } = await buildSnapshot(ws, "MEDIA_PLAN", { mediaPlanId: plan.id }, input.note ?? null);
  const monthLabel = new Date(`${plan.month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const title = input.title || `Media plan for ${monthLabel}`;
  const approval = await prisma.clientApproval.create({
    data: {
      orgId: ws.orgId,
      workspaceId: ws.id,
      kind: "MEDIA_PLAN",
      title,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      sentById: req.userId,
      versions: { create: { version: 1, snapshot: json(snapshot), contentHash: hash, note: input.note || null, createdById: req.userId } },
    },
  });
  await prisma.mediaPlan.update({ where: { id: plan.id }, data: { approvalId: approval.id } });
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId: req.userId, action: "approval.sent", entityType: "client_approval", entityId: approval.id, entityName: title, changes: { kind: { from: null, to: "MEDIA_PLAN" }, version: { from: null, to: 1 } }, ip: req.ip });
  await emailClients({
    orgId: ws.orgId,
    workspaceId: ws.id,
    subject: `Approval needed: ${title}`,
    body: `Your agency sent “${title}” for your approval.${input.note ? `\n\n“${input.note}”` : ""}`,
    path: `/approvals/${approval.id}`,
    ctaLabel: "Review and approve",
  });
  res.status(201).json(await approvalDetail(approval.id, ws.id, req.userId));
});

mediaPlanRouter.delete("/media-plan/:month", edit, async (req, res) => {
  const plan = await findPlan(req);
  await prisma.mediaPlan.delete({ where: { id: plan.id } });
  await audited(req, "media_plan.deleted", plan, { budget: { from: planTotals(planLines(plan.lines)).budget, to: null } });
  res.status(204).end();
});

/** Copies last month's plan as a starting point (budgets and planned results; flight dates dropped). */
mediaPlanRouter.post("/media-plan/:month/copy-previous", edit, async (req, res) => {
  const month = monthParam(req);
  const ws = req.workspace!;
  if (await prisma.mediaPlan.findUnique({ where: { workspaceId_month: { workspaceId: ws.id, month } } })) throw conflict("This month already has a plan.");
  const prev = await prisma.mediaPlan.findFirst({ where: { workspaceId: ws.id, month: { lt: month } }, orderBy: { month: "desc" } });
  if (!prev) throw notFound("Earlier plan");
  const lines = planLines(prev.lines).map((l) => ({ ...l, flightStart: null, flightEnd: null }));
  const plan = await prisma.$transaction(async (tx) => {
    const p = await tx.mediaPlan.create({ data: { orgId: ws.orgId, workspaceId: ws.id, month, version: 1, lines: json(lines), notes: prev.notes, alertsEnabled: prev.alertsEnabled, alertThreshold: prev.alertThreshold, updatedById: req.userId ?? null } });
    await tx.mediaPlanVersion.create({ data: { planId: p.id, version: 1, lines: json(lines), notes: prev.notes, createdById: req.userId ?? null } });
    return p;
  });
  await audited(req, "media_plan.created", plan, { copiedFrom: { from: null, to: prev.month }, budget: { from: null, to: planTotals(lines).budget } });
  res.status(201).json(await planDTO(plan));
});

