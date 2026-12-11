/**
 * Team workload across workspaces (mounted under /api/orgs/:orgId/workload after loadOrg).
 *
 * Anyone with `tasks:manage` sees open / overdue tasks per member and the clients each one works on
 * (only in workspaces they can open themselves). Hours logged against weekly capacity and their cost are
 * for owners and admins only (`client_billing:manage`); capacity is changed by `members:manage`.
 * Reassigning uses the task board's own PATCH /api/workspaces/:id/tasks/:taskId (checks, audit, notification).
 *
 *  GET /             the table and heatmap
 *  GET /tasks?userId= a member's open tasks (for reassigning; "unassigned" for tasks without anyone)
 *  PUT /capacity     { userId, weeklyHours }
 */
import { audit } from "@ashniva/core";
import { num, prisma } from "@ashniva/db";
import {
  DEFAULT_WEEKLY_CAPACITY,
  can,
  capacitySchema,
  hasAllWorkspaceAccess,
  loadLevel,
  mondayOf,
  workloadQuery,
  workloadRange,
  type Role,
  type WorkloadDTO,
  type WorkloadMemberDTO,
  type WorkloadTaskDTO,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { forbidden, notFound, parse } from "../lib/errors";
import { requireActivePlanForWrites, requirePermission } from "../middleware/auth";

export const workloadRouter = Router({ mergeParams: true });
workloadRouter.use(requirePermission("tasks:manage"), requireActivePlanForWrites);

const round1 = (v: number) => Math.round(v * 10) / 10;
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** Workspaces the viewer can open. */
async function visibleWorkspaces(req: Request) {
  const m = req.membership!;
  return prisma.workspace.findMany({
    where: { orgId: req.org!.id, archivedAt: null, ...(hasAllWorkspaceAccess(m.role) ? {} : { members: { some: { membershipId: m.id } } }) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

workloadRouter.get("/", async (req, res) => {
  const q = parse(workloadQuery, req.query);
  const orgId = req.org!.id;
  const role = req.membership!.role as Role;
  const canSeeHours = can(role, "client_billing:manage");
  const now = new Date();
  const today = dayOf(now);
  const week = mondayOf(q.week ?? today);
  const range = workloadRange(week, q.weeks);
  const weekEnd = new Date(`${mondayOf(today)}T00:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);

  const workspaces = await visibleWorkspaces(req);
  const wsIds = workspaces.map((w) => w.id);
  const allIds = hasAllWorkspaceAccess(role) ? null : new Set(wsIds);
  const totalWorkspaces = await prisma.workspace.count({ where: { orgId, archivedAt: null } });

  const [members, tasks, entries, agency] = await Promise.all([
    prisma.membership.findMany({
      where: { orgId, role: { not: "CLIENT" } },
      include: { user: { select: { id: true, name: true, email: true } }, workspaces: { select: { workspaceId: true } }, capacity: true },
    }),
    prisma.workTask.findMany({
      where: { workspaceId: { in: wsIds }, OR: [{ status: { not: "DONE" } }, { completedAt: { gte: new Date(`${range.from}T00:00:00Z`) } }] },
      select: { assigneeId: true, workspaceId: true, status: true, dueAt: true, completedAt: true },
      take: 20_000,
    }),
    canSeeHours
      ? prisma.timeEntry.findMany({
          where: { orgId, workspaceId: { in: wsIds }, date: { gte: new Date(`${range.from}T00:00:00Z`), lte: new Date(`${range.to}T00:00:00Z`) } },
          select: { userId: true, workspaceId: true, date: true, hours: true, hourlyCost: true },
        })
      : [],
    canSeeHours ? prisma.agencyBillingProfile.findUnique({ where: { orgId }, select: { currency: true } }) : null,
  ]);

  const weeks: string[] = [];
  for (let i = q.weeks - 1; i >= 0; i--) {
    const d = new Date(`${week}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7 * i);
    weeks.push(dayOf(d));
  }

  const rows: WorkloadMemberDTO[] = members.map((m) => {
    const uid = m.userId;
    const cells = new Map<string, { open: number; overdue: number; hours: number }>();
    const cell = (ws: string) => {
      let c = cells.get(ws);
      if (!c) cells.set(ws, (c = { open: 0, overdue: 0, hours: 0 }));
      return c;
    };
    let openTasks = 0;
    let overdueTasks = 0;
    let dueThisWeek = 0;
    let doneInRange = 0;
    for (const t of tasks) {
      if (t.assigneeId !== uid) continue;
      if (t.status === "DONE") {
        if (t.completedAt && dayOf(t.completedAt) <= range.to) doneInRange++;
        continue;
      }
      openTasks++;
      const c = cell(t.workspaceId);
      c.open++;
      if (t.dueAt && t.dueAt < now) {
        overdueTasks++;
        c.overdue++;
      } else if (t.dueAt && t.dueAt < weekEnd) dueThisWeek++;
    }
    let hours = 0;
    let cost = 0;
    const weekly = new Map(weeks.map((w) => [w, 0]));
    for (const e of entries) {
      if (e.userId !== uid) continue;
      const h = num(e.hours);
      hours += h;
      cost += h * num(e.hourlyCost);
      cell(e.workspaceId).hours += h;
      const wk = mondayOf(dayOf(e.date));
      if (weekly.has(wk)) weekly.set(wk, weekly.get(wk)! + h);
    }
    const weeklyCap = m.capacity ? num(m.capacity.weeklyHours) : DEFAULT_WEEKLY_CAPACITY;
    const capacity = weeklyCap * q.weeks;
    const utilizationPct = canSeeHours && capacity > 0 ? Math.round((hours / capacity) * 100) : null;
    const allAccess = hasAllWorkspaceAccess(m.role as Role);
    const assigned = allAccess ? totalWorkspaces : m.workspaces.length;
    const visibleCells = [...cells.entries()].filter(([ws]) => !allIds || allIds.has(ws));
    return {
      userId: uid,
      name: m.user.name,
      email: m.user.email,
      role: m.role as Role,
      openTasks,
      overdueTasks,
      dueThisWeek,
      doneInRange,
      clients: assigned,
      activeClients: visibleCells.filter(([, c]) => c.open > 0 || c.hours > 0).length,
      hours: canSeeHours ? round1(hours) : null,
      capacity: canSeeHours ? round1(capacity) : null,
      capacityIsDefault: !m.capacity,
      utilizationPct,
      cost: canSeeHours ? Math.round(cost * 100) / 100 : null,
      load: loadLevel(utilizationPct, openTasks, overdueTasks),
      cells: visibleCells.map(([workspaceId, c]) => ({ workspaceId, open: c.open, overdue: c.overdue, hours: canSeeHours ? round1(c.hours) : null })),
      weekly: canSeeHours ? weeks.map((w) => ({ week: w, hours: round1(weekly.get(w) ?? 0) })) : null,
    };
  });
  rows.sort((a, b) => (b.utilizationPct ?? -1) - (a.utilizationPct ?? -1) || b.openTasks - a.openTasks || a.name.localeCompare(b.name));

  const open = tasks.filter((t) => t.status !== "DONE");
  const body: WorkloadDTO = {
    range: { ...range, weeks: q.weeks, week },
    today,
    canSeeHours,
    canSeeCost: canSeeHours,
    canEditCapacity: can(role, "members:manage"),
    currency: agency?.currency ?? "INR",
    workspaces: workspaces.map((w) => ({ id: w.id, name: w.name, openTasks: open.filter((t) => t.workspaceId === w.id).length, unassigned: open.filter((t) => t.workspaceId === w.id && !t.assigneeId).length })),
    members: rows,
    totals: {
      openTasks: open.length,
      overdueTasks: open.filter((t) => t.dueAt && t.dueAt < now).length,
      unassigned: open.filter((t) => !t.assigneeId).length,
      hours: canSeeHours ? round1(rows.reduce((s, r) => s + (r.hours ?? 0), 0)) : null,
      capacity: canSeeHours ? round1(rows.reduce((s, r) => s + (r.capacity ?? 0), 0)) : null,
    },
  };
  res.json(body);
});

workloadRouter.get("/tasks", async (req, res) => {
  const q = parse(z.object({ userId: z.string().min(1).max(40) }), req.query);
  const workspaces = await visibleWorkspaces(req);
  const names = new Map(workspaces.map((w) => [w.id, w.name]));
  const now = new Date();
  const rows = await prisma.workTask.findMany({
    where: { workspaceId: { in: workspaces.map((w) => w.id) }, status: { not: "DONE" }, assigneeId: q.userId === "unassigned" ? null : q.userId },
    select: { id: true, workspaceId: true, title: true, status: true, priority: true, dueAt: true, assigneeId: true },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 300,
  });
  const body: WorkloadTaskDTO[] = rows.map((t) => ({
    id: t.id,
    workspaceId: t.workspaceId,
    workspace: names.get(t.workspaceId) ?? "",
    title: t.title,
    status: t.status,
    priority: t.priority,
    dueAt: t.dueAt?.toISOString() ?? null,
    overdue: Boolean(t.dueAt && t.dueAt < now),
    assigneeId: t.assigneeId,
  }));
  res.json(body);
});

workloadRouter.put("/capacity", async (req, res) => {
  if (!can(req.membership!.role as Role, "members:manage")) throw forbidden("Only owners and admins can change capacity.");
  const input = parse(capacitySchema, req.body);
  const orgId = req.org!.id;
  const member = await prisma.membership.findUnique({ where: { userId_orgId: { userId: input.userId, orgId } }, include: { user: { select: { name: true } }, capacity: true } });
  if (!member || member.role === "CLIENT") throw notFound("Member");
  const hours = Math.round(input.weeklyHours * 10) / 10;
  await prisma.memberCapacity.upsert({ where: { membershipId: member.id }, create: { membershipId: member.id, orgId, weeklyHours: hours, updatedById: req.userId }, update: { weeklyHours: hours, updatedById: req.userId } });
  await audit({ orgId, userId: req.userId, action: "capacity.updated", entityType: "member", entityId: member.userId, entityName: member.user.name, changes: { weeklyHours: { from: member.capacity ? num(member.capacity.weeklyHours) : null, to: hours } }, ip: req.ip });
  res.json({ userId: member.userId, weeklyHours: hours });
});
