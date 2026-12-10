/**
 * Team workload: open and overdue tasks per member across workspaces, hours from the time log against
 * editable weekly capacity (owners and admins only, with cost), clients per member, the heatmap cells,
 * a member's open tasks for reassigning (through the task board's own update), and permissions.
 */
import { getSyncQueue } from "@ashniva/core";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser, createWorkspace } from "../helpers/factories";

// Thursday 10 December 2026; the week starts on Monday the 7th.
const NOW = new Date("2026-12-10T06:00:00Z");

beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  await getSyncQueue().close();
});

async function setup() {
  const owner = await createUser({ name: "Olivia Owner" });
  const { org, workspace: a } = await createOrg(owner, { name: "Acme" });
  const b = await createWorkspace(org.id, { name: "Bright" });
  const manager = await createUser({ name: "Manny Manager" });
  await addMember(org.id, manager, "MANAGER", [a.id]);
  const analyst = await createUser({ name: "Ana Analyst" });
  await addMember(org.id, analyst, "ANALYST", [a.id, b.id]);
  const client = await createUser({ name: "Cara Client" });
  await addMember(org.id, client, "CLIENT", [a.id]);
  const task = (workspaceId: string, assigneeId: string | null, extra: Record<string, unknown> = {}) =>
    prisma.workTask.create({ data: { orgId: org.id, workspaceId, title: `Task ${Math.random().toString(36).slice(2, 6)}`, assigneeId, ...extra } });
  await task(a.id, manager.id, { dueAt: new Date("2026-12-08T10:00:00Z") }); // overdue
  await task(a.id, manager.id, { dueAt: new Date("2026-12-12T10:00:00Z") }); // due this week
  await task(a.id, manager.id, { status: "DONE", completedAt: new Date("2026-12-09T10:00:00Z") });
  await task(b.id, analyst.id);
  await task(b.id, analyst.id, { status: "IN_PROGRESS" });
  await task(b.id, null);
  const entry = (workspaceId: string, user: { id: string; name: string }, date: string, hours: number, cost: number) =>
    prisma.timeEntry.create({ data: { orgId: org.id, workspaceId, userId: user.id, userName: user.name, date: new Date(`${date}T00:00:00Z`), hours, hourlyCost: cost } });
  await entry(a.id, manager, "2026-12-07", 8, 500);
  await entry(a.id, manager, "2026-12-08", 30, 500);
  await entry(b.id, analyst, "2026-12-09", 10, 400);
  await entry(b.id, analyst, "2026-11-30", 20, 400); // the week before
  return { owner, manager, analyst, client, org, a, b, base: `/api/orgs/${org.id}/workload` };
}

const member = (body: { members: { name: string }[] }, name: string) => body.members.find((m) => m.name === name) as Record<string, unknown> & { cells: { workspaceId: string; open: number; overdue: number; hours: number | null }[] };

describe("workload", () => {
  it("shows owners tasks, hours against capacity, cost and the heatmap cells for everyone but clients", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const res = await api.get(s.base);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ range: { from: "2026-12-07", to: "2026-12-13", weeks: 1, week: "2026-12-07" }, canSeeHours: true, canEditCapacity: true });
    expect(res.body.members.map((m: { name: string }) => m.name).sort()).toEqual(["Ana Analyst", "Manny Manager", "Olivia Owner"]);
    const manny = member(res.body, "Manny Manager");
    expect(manny).toMatchObject({ openTasks: 2, overdueTasks: 1, dueThisWeek: 1, doneInRange: 1, clients: 1, activeClients: 1, hours: 38, capacity: 40, capacityIsDefault: true, utilizationPct: 95, cost: 19000, load: "busy" });
    expect(manny.cells).toEqual([{ workspaceId: s.a.id, open: 2, overdue: 1, hours: 38 }]);
    expect(member(res.body, "Olivia Owner")).toMatchObject({ clients: 2, openTasks: 0, hours: 0, load: "idle" });
    expect(res.body.totals).toEqual({ openTasks: 5, overdueTasks: 1, unassigned: 1, hours: 48, capacity: 120 });
    expect(res.body.workspaces.find((w: { id: string }) => w.id === s.b.id)).toMatchObject({ openTasks: 3, unassigned: 1 });

    const four = await api.get(s.base).query({ weeks: 4 });
    expect(member(four.body, "Ana Analyst")).toMatchObject({ hours: 30, capacity: 160, utilizationPct: 19 });
    expect((member(four.body, "Ana Analyst").weekly as { week: string; hours: number }[]).map((w) => w.hours)).toEqual([0, 0, 20, 10]);
  });

  it("lets owners and admins set weekly capacity (audit-logged)", async () => {
    const s = await setup();
    const api = await as(s.owner);
    expect((await api.put(`${s.base}/capacity`).send({ userId: s.manager.id, weeklyHours: 30 })).status).toBe(200);
    const res = await api.get(s.base);
    expect(member(res.body, "Manny Manager")).toMatchObject({ capacity: 30, capacityIsDefault: false, utilizationPct: 127, load: "over" });
    expect(await prisma.auditLog.findFirst({ where: { action: "capacity.updated", entityId: s.manager.id } })).toMatchObject({ changes: { weeklyHours: { from: null, to: 30 } } });
    expect((await api.put(`${s.base}/capacity`).send({ userId: s.client.id, weeklyHours: 10 })).status).toBe(404);
    expect((await api.put(`${s.base}/capacity`).send({ userId: s.manager.id, weeklyHours: 100 })).status).toBe(422);
    expect((await (await as(s.manager)).put(`${s.base}/capacity`).send({ userId: s.manager.id, weeklyHours: 10 })).status).toBe(403);
  });

  it("shows managers tasks in their own workspaces only, without hours or cost", async () => {
    const s = await setup();
    const res = await (await as(s.manager)).get(s.base);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ canSeeHours: false, canSeeCost: false, canEditCapacity: false, totals: { openTasks: 2, hours: null } });
    expect(res.body.workspaces.map((w: { name: string }) => w.name)).toEqual(["Acme"]);
    expect(member(res.body, "Ana Analyst")).toMatchObject({ openTasks: 0, hours: null, cost: null, utilizationPct: null, weekly: null, cells: [] });
    expect(member(res.body, "Manny Manager")).toMatchObject({ openTasks: 2, hours: null, load: "light" });
    expect((await (await as(s.client)).get(s.base)).status).toBe(403);
  });

  it("lists a member's open tasks and reassigns them through the task board", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const tasks = await api.get(`${s.base}/tasks`).query({ userId: s.manager.id });
    expect(tasks.body).toHaveLength(2);
    expect(tasks.body[0]).toMatchObject({ workspace: "Acme", overdue: true, assigneeId: s.manager.id });
    expect((await api.get(`${s.base}/tasks`).query({ userId: "unassigned" })).body).toHaveLength(1);
    // The analyst can open Acme too, so the overdue task moves to them.
    const moved = await api.patch(`/api/workspaces/${s.a.id}/tasks/${tasks.body[0].id}`).send({ assigneeId: s.analyst.id });
    expect(moved.status).toBe(200);
    const after = await api.get(s.base);
    expect(member(after.body, "Manny Manager")).toMatchObject({ openTasks: 1, overdueTasks: 0 });
    expect(member(after.body, "Ana Analyst")).toMatchObject({ openTasks: 3, overdueTasks: 1 });
    expect(await prisma.auditLog.count({ where: { action: "task.updated" } })).toBe(1);
  });
});
