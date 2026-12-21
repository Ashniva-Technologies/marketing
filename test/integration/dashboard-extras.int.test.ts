/**
 * The second round of dashboard features: every source answers, drill-down and controls, blending, uploaded data,
 * PDF and archive, per-person access, comments, alerts and the AI draft.
 */
import { checkDashboardAlerts, readPostgres, runStudioQuery, setStudioAi, type AiJsonCall } from "@ashniva/core";
import { STUDIO_SOURCES, STUDIO_SOURCE_KEYS } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});
afterEach(() => setStudioAi(null));

const q = (source: string, over: object = {}) => ({ source, dims: [], metrics: ["leads"], filters: [], compare: false, ...over });
const doc = {
  schemaVersion: 1,
  controls: { date: { preset: "30d", compare: "previous_period" }, items: [{ id: "c1", kind: "input", label: "Search", source: "leads", field: "campaign" }] },
  params: [{ key: "goal", label: "Goal", value: 10, viewers: true }],
  calcs: [{ id: "gap", name: "Gap", source: "leads", expr: "if({leads} > 0, {p_goal} - {leads}, 0)", format: "number" }],
  pages: [
    {
      id: "p",
      title: "Overview",
      widgets: [
        { id: "w1", type: "scorecard", layout: { x: 0, y: 0, w: 3, h: 3 }, query: q("leads"), display: {} },
        { id: "w2", type: "bar", layout: { x: 3, y: 0, w: 9, h: 6 }, query: q("leads", { dims: [{ field: "campaign" }], metrics: ["leads", "calc:gap"] }), options: { drill: ["status"] }, display: {} },
      ],
    },
  ],
};
const range = { from: new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) };
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner, { plan: "AGENCY" });
  const base = `/api/workspaces/${made.workspace.id}`;
  const api = await as(owner);
  const { id } = (await api.post(`${base}/dashboards`).send({ name: "Extras" })).body as { id: string };
  const saved = await api.put(`${base}/dashboards/${id}/draft`).send({ doc, revision: 1 });
  expect(saved.body.error).toBeUndefined();
  for (const [i, campaign] of ["Diwali sale", "Diwali sale", "Brand"].entries()) {
    await prisma.lead.create({ data: { orgId: made.org.id, workspaceId: made.workspace.id, externalId: `l${i}`, fields: {}, campaignName: campaign, createdTime: new Date() } });
  }
  return { owner, ...made, base, api, id };
}

describe("sources", () => {
  it("answer for every field and every number, with no SQL errors", async () => {
    const s = await setup();
    for (const key of STUDIO_SOURCE_KEYS) {
      const meta = STUDIO_SOURCES[key];
      const metrics = Object.keys(meta.measures);
      for (const dim of Object.keys(meta.dims)) {
        const r = await runStudioQuery(s.workspace.id, { query: { source: key, dims: [{ field: dim }], metrics: metrics.slice(0, 12), filters: [], compare: false }, range }, { refresh: true });
        expect(r.columns.length, `${key}.${dim}`).toBe(1 + Math.min(12, metrics.length));
      }
    }
  });

  it("joins a second source on shared fields without counting twice", async () => {
    const s = await setup();
    const r = await runStudioQuery(s.workspace.id, { query: { source: "leads", dims: [{ field: "campaign" }], metrics: ["leads"], filters: [], compare: false, blend: { source: "calls", metrics: ["calls"] } }, range }, { refresh: true });
    expect(r.columns.map((c) => c.key)).toEqual(["campaign", "leads", "calls.calls"]);
    expect(r.rows.find((x) => x[0] === "Diwali sale")).toEqual(["Diwali sale", 2, null]);
  });
});

describe("viewing", () => {
  it("drills down, searches, and applies the viewer's parameter", async () => {
    const s = await setup();
    const url = `${s.base}/dashboards/${s.id}/widgets/w2/data?v=draft&from=${range.from}&to=${range.to}`;
    const top = await s.api.get(url);
    expect(top.body.error).toBeUndefined();
    expect(top.body.rows.find((r: unknown[]) => r[0] === "Diwali sale")).toEqual(["Diwali sale", 2, 8]);
    const found = await s.api.get(`${url}&c=${b64({ "~campaign": ["bran"], "=goal": ["5"] })}`);
    expect(found.body.rows).toEqual([["Brand", 1, 4]]);
    const down = await s.api.get(`${url}&d=${b64(["Diwali sale"])}`);
    expect(down.body.columns[0].key).toBe("status");
    expect(down.body.rows).toEqual([["NEW", 2, 8]]);
  });

  it("downloads a PDF, and a link holder can't filter by a field the dashboard doesn't offer", async () => {
    const s = await setup();
    expect((await s.api.post(`${s.base}/dashboards/${s.id}/publish`).send({})).status).toBeLessThan(300);
    const pdf = await s.api.get(`${s.base}/dashboards/${s.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");

    const { token } = (await s.api.post(`${s.base}/dashboards/${s.id}/shares`).send({ kind: "link", allowFilters: true })).body;
    const a = await anon();
    const hidden = await a.get(`/api/public/dashboards/${token}/widgets/w1/data?c=${b64({ status: ["WON"] })}`);
    expect(hidden.body.rows[0][0]).toBe(3);
  });
});

describe("uploaded data", () => {
  it("reads a CSV into the Uploaded data source, and only takes Google Sheet links", async () => {
    const s = await setup();
    const today = range.to;
    const made = await s.api.post(`${s.base}/studio/datasets`).send({ name: "Store visits", csv: `Date,City,Visits,Sales\n${today},Jaipur,10,"1,200"\n${today},Delhi,5,300\n${today},Pune,1,1\n${today},Agra,1,1\n${today},Kota,1,1\nnot a date,X,1,1` });
    expect(made.body.error).toBeUndefined();
    expect(made.body).toMatchObject({ rowCount: 5, skipped: 1 });
    const r = await runStudioQuery(s.workspace.id, { query: { source: "imports", dims: [{ field: "category" }], metrics: ["value1", "value2"], filters: [], compare: false }, range });
    expect(r.rows).toEqual(expect.arrayContaining([["Jaipur", 10, 1200], ["Delhi", 5, 300]]));
    const bad = await s.api.post(`${s.base}/studio/datasets`).send({ name: "Other", sheetUrl: "http://169.254.169.254/latest" });
    expect(bad.status).toBe(400);
  });
});

describe("archive", () => {
  it("can be restored, with its links left closed", async () => {
    const s = await setup();
    await s.api.post(`${s.base}/dashboards/${s.id}/publish`).send({});
    const { token } = (await s.api.post(`${s.base}/dashboards/${s.id}/shares`).send({ kind: "link" })).body;
    expect((await s.api.delete(`${s.base}/dashboards/${s.id}`)).status).toBeLessThan(300);
    expect((await s.api.get(`${s.base}/dashboards-archived`)).body).toHaveLength(1);
    expect((await s.api.post(`${s.base}/dashboards/${s.id}/unarchive`)).status).toBeLessThan(300);
    expect((await s.api.get(`${s.base}/dashboards`)).body).toHaveLength(1);
    expect((await (await anon()).get(`/api/public/dashboards/${token}`)).status).toBe(404);
  });
});

describe("working together", () => {
  it("limits a dashboard to chosen people on every route", async () => {
    const s = await setup();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const other = await as(analyst);
    expect((await other.get(`${s.base}/dashboards/${s.id}`)).status).toBe(200);
    expect((await s.api.put(`${s.base}/dashboards/${s.id}/access`).send({ userIds: [s.owner.id] })).status).toBe(204);
    expect((await other.get(`${s.base}/dashboards`)).body).toEqual([]);
    for (const path of ["", "/versions", "/comments", "/pdf", "/widgets/w1/data"]) {
      expect((await other.get(`${s.base}/dashboards/${s.id}${path}`)).status, path).toBe(404);
    }
    expect((await s.api.put(`${s.base}/dashboards/${s.id}/access`).send({ userIds: [analyst.id] })).status).toBe(204);
    expect((await other.get(`${s.base}/dashboards/${s.id}`)).status).toBe(200);
  });

  it("keeps comments and tells the owner of an alert once", async () => {
    const s = await setup();
    await s.api.post(`${s.base}/dashboards/${s.id}/publish`).send({});
    expect((await s.api.post(`${s.base}/dashboards/${s.id}/comments`).send({ body: "Why the jump?", widgetId: "w1" })).status).toBe(201);
    expect((await s.api.get(`${s.base}/dashboards/${s.id}/comments`)).body.comments[0]).toMatchObject({ body: "Why the jump?", mine: true });

    expect((await s.api.post(`${s.base}/dashboards/${s.id}/alerts`).send({ widgetId: "w1", metric: "leads", direction: "above", threshold: 2 })).status).toBe(201);
    expect((await s.api.get(`${s.base}/dashboards/${s.id}/alerts`)).body.alerts).toHaveLength(1);
    const sent = await checkDashboardAlerts();
    expect(await prisma.dashboardAlert.findFirst()).toMatchObject({ lastValue: 3, triggered: true });
    expect(sent).toBe(1);
    expect(await checkDashboardAlerts(new Date(Date.now() + 2 * 3_600_000))).toBe(0);
    expect(await prisma.notification.count({ where: { type: "dashboard.alert" } })).toBe(1);
  });

  it("drafts a dashboard from the model's proposal and drops what isn't real", async () => {
    const s = await setup();
    await prisma.organization.update({ where: { id: s.org.id }, data: { aiTokenBalance: 1_000_000 } });
    setStudioAi((async () => ({
      data: { name: "Leads view", widgets: [{ type: "scorecard", title: "Leads", source: "leads", metrics: ["leads"] }, { type: "bar", title: "Bad", source: "leads", groupBy: "password", metrics: ["leads"] }] },
      model: "test",
      inputTokens: 1,
      outputTokens: 1,
    })) as unknown as AiJsonCall);
    const r = await s.api.post(`${s.base}/dashboards-ai`).send({ request: "show me leads" });
    expect(r.status).toBe(200);
    expect(r.body.doc.pages[0].widgets).toHaveLength(1);
  });
});

describe("invite by email", () => {
  it("opens a link only for an invited address holding the emailed code, once", async () => {
    const s = await setup();
    await s.api.post(`${s.base}/dashboards/${s.id}/publish`).send({});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const mail = () => info.mock.calls.map((c) => c.join(" ")).join("\n");
    const share = (await s.api.post(`${s.base}/dashboards/${s.id}/shares`).send({ kind: "link", emails: ["Riya@Client.test"] })).body;
    expect(share.emails).toEqual(["riya@client.test"]);
    expect(mail()).toContain(`/d/${share.token}`);
    const url = `/api/public/dashboards/${share.token}`;
    const a = await anon();
    expect((await a.get(url)).body).toMatchObject({ requiresEmail: true });
    expect((await a.get(`${url}/widgets/w1/data`)).status).toBe(401);

    info.mockClear();
    expect((await a.post(`${url}/code`).send({ email: "stranger@x.test" })).status).toBe(202);
    expect(mail()).not.toContain("stranger@x.test");
    expect((await a.post(`${url}/code`).send({ email: "riya@client.test" })).status).toBe(202);
    const code = /(\d{6}) is your code/.exec(mail())![1]!;
    const wrong = code === "000000" ? "111111" : "000000";
    expect((await a.post(`${url}/unlock`).send({ email: "riya@client.test", code: wrong })).status).toBe(401);
    expect((await a.post(`${url}/unlock`).send({ email: "stranger@x.test", code })).status).toBe(401);
    const ok = await a.post(`${url}/unlock`).send({ email: "riya@client.test", code });
    expect(ok.status).toBe(200);
    expect((await a.get(`${url}/widgets/w1/data`).set("x-share-pass", ok.body.pass)).status).toBe(200);
    expect((await a.post(`${url}/unlock`).send({ email: "riya@client.test", code })).status).toBe(401);
    info.mockRestore();
  });
});

describe("editing together, formulas and connections", () => {
  it("tells an editor who else is here and when the draft moves on", async () => {
    const s = await setup();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const other = await as(analyst);
    expect((await s.api.post(`${s.base}/dashboards/${s.id}/presence`)).body).toEqual({ revision: 2, others: [] });
    const seen = await other.post(`${s.base}/dashboards/${s.id}/presence`);
    expect(seen.body.others).toHaveLength(1);
  });

  it("groups by a text or date formula", async () => {
    const s = await setup();
    const groupings = [
      { id: "g1", name: "Label", source: "leads" as const, field: "campaign", formula: 'concat(upper(left({campaign}, 3)), "-", year({date}))', rules: [], otherLabel: "Other" },
    ];
    const r = await runStudioQuery(s.workspace.id, { query: { source: "leads", dims: [{ field: "grp:g1" }], metrics: ["leads"], filters: [], compare: false }, range }, { groupings, refresh: true });
    const year = range.to.slice(0, 4);
    expect(r.rows).toEqual(expect.arrayContaining([[`DIW-${year}`, 2], [`BRA-${year}`, 1]]));
  });

  it("reads PostgreSQL read-only, one statement at a time, and keeps managers out of connections", async () => {
    const s = await setup();
    const db = process.env.DATABASE_URL!.split("?")[0]! + "?sslmode=disable";
    const table = await readPostgres(db, "SELECT 'Jaipur' AS city, date '2026-10-01' AS day, 5 AS n", { allowPrivate: true });
    expect(table).toEqual({ header: ["city", "day", "n"], rows: [["Jaipur", "2026-10-01", "5"]] });
    await expect(readPostgres(db, 'DELETE FROM leads RETURNING id', { allowPrivate: true })).rejects.toThrow(/PostgreSQL/);
    await expect(readPostgres(db, 'SELECT 1) q; COMMIT; DELETE FROM leads; SELECT (1', { allowPrivate: true })).rejects.toThrow(/PostgreSQL/);
    expect(await prisma.lead.count()).toBe(3);

    const connect = { type: "postgres", url: "postgres://u:p@127.0.0.1:5432/x", query: "select 1" };
    const refused = await s.api.post(`${s.base}/studio/datasets`).send({ name: "Shop", connect });
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toMatch(/private/);
    const manager = await createUser();
    await addMember(s.org.id, manager, "MANAGER", [s.workspace.id]);
    expect((await (await as(manager)).post(`${s.base}/studio/datasets`).send({ name: "Shop", connect })).status).toBe(403);
  });
});
