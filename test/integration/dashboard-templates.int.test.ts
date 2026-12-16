/** Agency templates: saved per organization, usable from any of its workspaces, never visible to another organization. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});
afterEach(() => vi.restoreAllMocks());

const doc = {
  schemaVersion: 1,
  pages: [{ id: "overview", title: "Overview", hidePdf: true, widgets: [{ id: "w1", type: "scorecard", title: "Leads", layout: { x: 0, y: 0, w: 3, h: 3 }, query: { source: "leads", dims: [], metrics: ["leads"], filters: [], compare: false }, display: {} }] }],
};

async function setup(plan: "GROWTH" | "STARTER" = "GROWTH") {
  const owner = await createUser();
  const made = await createOrg(owner, { plan });
  const base = `/api/workspaces/${made.workspace.id}`;
  return { owner, ...made, base, api: await as(owner) };
}

describe("agency templates", () => {
  it("saves, lists, opens and deletes a template (the page flag survives)", async () => {
    const s = await setup();
    const made = await s.api.post(`${s.base}/dashboard-templates`).send({ name: "Monthly", description: "Our usual", doc });
    expect(made.status).toBe(201);
    const list = (await s.api.get(`${s.base}/dashboard-templates`)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Monthly", description: "Our usual" });
    expect(list[0].doc).toBeUndefined();
    const one = (await s.api.get(`${s.base}/dashboard-templates/${made.body.id}`)).body;
    expect(one.doc.pages[0].hidePdf).toBe(true);
    expect((await s.api.delete(`${s.base}/dashboard-templates/${made.body.id}`)).status).toBe(204);
    expect((await s.api.get(`${s.base}/dashboard-templates`)).body).toEqual([]);
  });

  it("refuses a broken document and more than 20 templates", async () => {
    const s = await setup();
    expect((await s.api.post(`${s.base}/dashboard-templates`).send({ name: "Bad", doc: { pages: [] } })).status).toBe(400);
    await prisma.dashboardTemplate.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ orgId: s.org.id, name: `T${i}`, doc })) });
    const over = await s.api.post(`${s.base}/dashboard-templates`).send({ name: "One too many", doc });
    expect(over.status).toBe(402);
  });

  it("is private to the organization and to people who can edit dashboards", async () => {
    const a = await setup();
    const b = await setup();
    const t = (await a.api.post(`${a.base}/dashboard-templates`).send({ name: "Mine", doc })).body;
    expect((await b.api.get(`${b.base}/dashboard-templates`)).body).toEqual([]);
    expect((await b.api.get(`${b.base}/dashboard-templates/${t.id}`)).status).toBe(404);
    expect((await b.api.delete(`${b.base}/dashboard-templates/${t.id}`)).status).toBe(404);
    expect(await prisma.dashboardTemplate.count({ where: { orgId: a.org.id } })).toBe(1);

    const client = await createUser();
    await addMember(a.org.id, client, "CLIENT", [a.workspace.id]);
    expect((await (await as(client)).get(`${a.base}/dashboard-templates`)).status).toBe(403);
  });

  it("needs the dashboards plan feature", async () => {
    const s = await setup("STARTER");
    expect((await s.api.post(`${s.base}/dashboard-templates`).send({ name: "x", doc })).status).toBe(402);
    expect((await s.api.get(`${s.base}/dashboard-templates`)).status).toBe(402);
  });
});

describe("schedule send history", () => {
  it("lists the last attempts for editors only", async () => {
    const s = await setup();
    const d = await prisma.dashboard.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "D", draft: doc } });
    for (let i = 0; i < 12; i++) await prisma.dashboardRun.create({ data: { dashboardId: d.id, status: i === 0 ? "FAILED" : "SUCCESS", trigger: "schedule", recipients: ["a@example.com"], error: i === 0 ? "SMTP down" : null, createdAt: new Date(Date.now() - i * 60_000) } });
    const runs = (await s.api.get(`${s.base}/dashboards/${d.id}/schedule/runs`)).body;
    expect(runs).toHaveLength(10);
    expect(runs[0]).toMatchObject({ status: "FAILED", error: "SMTP down", trigger: "schedule" });
    const other = await setup();
    expect((await other.api.get(`${other.base}/dashboards/${d.id}/schedule/runs`)).status).toBe(404);
    const client = await createUser();
    await addMember(s.org.id, client, "CLIENT", [s.workspace.id]);
    expect((await (await as(client)).get(`${s.base}/dashboards/${d.id}/schedule/runs`)).status).toBe(403);
  });
});
