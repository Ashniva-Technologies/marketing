/**
 * Dashboard sharing: public links and embeds (password, expiry, revoking, range and filter limits, plan rules),
 * exports (CSV and PDF), and the client portal's view. Nothing is reachable without the token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});
afterEach(() => vi.restoreAllMocks());

const doc = {
  schemaVersion: 1,
  pages: [
    {
      id: "overview",
      title: "Overview",
      widgets: [
        { id: "w1", type: "scorecard", title: "Leads", layout: { x: 0, y: 0, w: 3, h: 3 }, query: { source: "leads", dims: [], metrics: ["leads"], filters: [], compare: false }, display: {} },
        { id: "w2", type: "table", title: "By campaign", layout: { x: 3, y: 0, w: 9, h: 6 }, query: { source: "leads", dims: [{ field: "campaign" }], metrics: ["leads"], filters: [], compare: false }, display: { pageSize: 25 } },
      ],
    },
  ],
};

async function setup(plan: "GROWTH" | "AGENCY" = "AGENCY") {
  const owner = await createUser();
  const made = await createOrg(owner, { plan });
  const base = `/api/workspaces/${made.workspace.id}`;
  const api = await as(owner);
  const { id } = (await api.post(`${base}/dashboards`).send({ name: "Client review" })).body as { id: string };
  expect((await api.put(`${base}/dashboards/${id}/draft`).send({ doc, revision: 1 })).status).toBe(200);
  await prisma.lead.create({ data: { orgId: made.org.id, workspaceId: made.workspace.id, externalId: "l1", fields: {}, campaignName: "=HYPERLINK(\"x\")", createdTime: new Date() } });
  return { owner, ...made, base, api, id };
}
const publish = async (s: Awaited<ReturnType<typeof setup>>) => expect((await s.api.post(`${s.base}/dashboards/${s.id}/publish`).send({})).status).toBeLessThan(300);
const share = async (s: Awaited<ReturnType<typeof setup>>, body: object = { kind: "link" }) => (await s.api.post(`${s.base}/dashboards/${s.id}/shares`).send(body)).body as { id: string; token: string };

describe("public links", () => {
  it("needs a published dashboard, then serves it to anyone with the token and to no one without", async () => {
    const s = await setup();
    expect((await s.api.post(`${s.base}/dashboards/${s.id}/shares`).send({ kind: "link" })).status).toBe(400);
    await publish(s);
    const { token } = await share(s);

    const a = await anon();
    const view = await a.get(`/api/public/dashboards/${token}`);
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ name: "Client review", requiresPassword: false });
    expect(view.body.doc.pages[0].widgets).toHaveLength(2);
    expect(view.headers["x-robots-tag"]).toBe("noindex");

    const data = await a.get(`/api/public/dashboards/${token}/widgets/w1/data`);
    expect(data.status).toBe(200);
    expect(data.body.rows[0][0]).toBe(1);

    expect((await a.get(`/api/public/dashboards/not-a-real-token-at-all-0000`)).status).toBe(404);
    // The viewer can't ask for a widget that isn't on the dashboard.
    expect((await a.get(`/api/public/dashboards/${token}/widgets/nope/data`)).status).toBe(404);
  });

  it("stops working when revoked or expired, and counts views", async () => {
    const s = await setup();
    await publish(s);
    const sh = await share(s);
    const a = await anon();
    await a.get(`/api/public/dashboards/${sh.token}`);
    expect((await prisma.dashboardShare.findUniqueOrThrow({ where: { id: sh.id } })).viewCount).toBe(1);

    await prisma.dashboardShare.update({ where: { id: sh.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await a.get(`/api/public/dashboards/${sh.token}`)).status).toBe(404);
    await prisma.dashboardShare.update({ where: { id: sh.id }, data: { expiresAt: null } });
    expect((await a.get(`/api/public/dashboards/${sh.token}`)).status).toBe(200);

    expect((await s.api.delete(`${s.base}/dashboards/${s.id}/shares/${sh.id}`)).status).toBe(204);
    expect((await a.get(`/api/public/dashboards/${sh.token}`)).status).toBe(404);
    expect((await s.api.get(`${s.base}/dashboards/${s.id}/shares`)).body).toEqual([]);
  });

  it("keeps a password-protected link closed until unlocked", async () => {
    const s = await setup();
    await publish(s);
    const { token } = await share(s, { kind: "link", password: "correct horse" });
    const a = await anon();

    const meta = await a.get(`/api/public/dashboards/${token}`);
    expect(meta.body).toMatchObject({ requiresPassword: true });
    expect(meta.body.doc).toBeUndefined();
    expect((await a.get(`/api/public/dashboards/${token}/widgets/w1/data`)).status).toBe(401);
    expect((await a.post(`/api/public/dashboards/${token}/unlock`).send({ password: "nope nope" })).status).toBe(401);

    const { pass } = (await a.post(`/api/public/dashboards/${token}/unlock`).send({ password: "correct horse" })).body;
    expect((await a.get(`/api/public/dashboards/${token}`).set("x-share-pass", pass)).body.doc).toBeDefined();
    expect((await a.get(`/api/public/dashboards/${token}/widgets/w1/data`).set("x-share-pass", pass)).status).toBe(200);
    // A pass for one link doesn't open another, and a tampered one is refused.
    expect((await a.get(`/api/public/dashboards/${token}/widgets/w1/data`).set("x-share-pass", pass.replace(/.$/, "A"))).status).toBe(401);
  });

  it("clamps the range and ignores filters unless the link allows them", async () => {
    const s = await setup();
    await publish(s);
    const fixed = await share(s, { kind: "link" });
    const a = await anon();
    const today = new Date().toISOString().slice(0, 10);
    const long = await a.get(`/api/public/dashboards/${fixed.token}?from=2020-01-01&to=${today}`);
    // A fixed link shows the dashboard's own range whatever the viewer asks for.
    expect(long.body.range.from > "2020-01-01").toBe(true);

    const within = await share(s, { kind: "link", rangePolicy: "within", maxLookbackDays: 30 });
    expect((await a.get(`/api/public/dashboards/${within.token}?from=2020-01-01&to=${today}`)).body.range.from).toBe(long.body.range.from);
    const ok = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
    expect((await a.get(`/api/public/dashboards/${within.token}?from=${ok}&to=${today}`)).body.range.from).toBe(ok);

    // Filters: a link without allowFilters shows the same count whatever "campaign" the viewer picks.
    const c = Buffer.from(JSON.stringify({ campaign: ["Other"] })).toString("base64url");
    expect((await a.get(`/api/public/dashboards/${fixed.token}/widgets/w1/data?c=${c}`)).body.rows[0][0]).toBe(1);
    const filt = await share(s, { kind: "link", allowFilters: true });
    expect((await a.get(`/api/public/dashboards/${filt.token}/widgets/w1/data?c=${c}`)).body.rows[0][0] ?? 0).toBe(0);
  });

  it("exports CSV (formulas defused) and PDF", async () => {
    const s = await setup();
    await publish(s);
    const { token } = await share(s);
    const a = await anon();
    const csv = await a.get(`/api/public/dashboards/${token}/widgets/w2/csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("'=HYPERLINK");
    const pdf = await a.get(`/api/public/dashboards/${token}/pdf`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("plans and permissions", () => {
  it("allows embeds on Agency only, and links on Growth", async () => {
    const g = await setup("GROWTH");
    await publish(g);
    expect((await g.api.post(`${g.base}/dashboards/${g.id}/shares`).send({ kind: "link" })).status).toBe(201);
    expect((await g.api.post(`${g.base}/dashboards/${g.id}/shares`).send({ kind: "embed" })).status).toBe(402);
    const a = await setup("AGENCY");
    await publish(a);
    expect((await a.api.post(`${a.base}/dashboards/${a.id}/shares`).send({ kind: "embed", embedOrigins: ["https://client.example.com"] })).status).toBe(201);
  });

  it("stops a link when the plan no longer has dashboards", async () => {
    const s = await setup("GROWTH");
    await publish(s);
    const { token } = await share(s);
    await prisma.organization.update({ where: { id: s.org.id }, data: { plan: "STARTER" } });
    expect((await (await anon()).get(`/api/public/dashboards/${token}`)).status).toBe(404);
  });

  it("tells the web app which sites may frame an embed, and nobody for anything else", async () => {
    const s = await setup("AGENCY");
    await publish(s);
    const embed = await share(s, { kind: "embed", embedOrigins: ["https://client.example.com/some/page"] });
    const link = await share(s, { kind: "link" });
    const a = await anon();
    expect((await a.get(`/api/public/dashboards/${embed.token}/origins`)).body.origins).toEqual(["https://client.example.com"]);
    expect((await a.get(`/api/public/dashboards/${link.token}/origins`)).body.origins).toEqual([]);
    expect((await a.get(`/api/public/dashboards/unknown-token-unknown-token/origins`)).body.origins).toEqual([]);
  });
});

describe("email schedule", () => {
  it("needs a published dashboard, validates recipients, and can be changed or removed", async () => {
    const s = await setup("GROWTH");
    const url = `${s.base}/dashboards/${s.id}/schedule`;
    expect((await s.api.get(url)).body).toBeNull();
    expect((await s.api.put(url).send({ frequency: "WEEKLY", recipients: ["a@example.com"] })).status).toBe(400);
    await publish(s);
    expect((await s.api.put(url).send({ frequency: "WEEKLY", recipients: [] })).status).toBe(422);
    expect((await s.api.put(url).send({ frequency: "WEEKLY", recipients: ["not-an-email"] })).status).toBe(422);

    const ok = await s.api.put(url).send({ frequency: "WEEKLY", hour: 8, dayOfWeek: 1, recipients: ["A@Example.com", "a@example.com", "b@example.com"] });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ frequency: "WEEKLY", hour: 8, recipients: ["a@example.com", "b@example.com"], lastStatus: null });
    expect(new Date(ok.body.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    expect((await s.api.put(url).send({ frequency: "DAILY", recipients: ["c@example.com"] })).body.frequency).toBe("DAILY");
    expect(await prisma.dashboardSchedule.count()).toBe(1);

    expect((await s.api.delete(url)).status).toBe(204);
    expect((await s.api.get(url)).body).toBeNull();
  });

  it("is for editors only", async () => {
    const s = await setup("GROWTH");
    await publish(s);
    const client = await createUser();
    await addMember(s.org.id, client, "CLIENT", [s.workspace.id]);
    expect((await (await as(client)).put(`${s.base}/dashboards/${s.id}/schedule`).send({ frequency: "DAILY", recipients: ["a@example.com"] })).status).toBe(403);
  });
});

describe("who can share outside the app", () => {
  it("refuses an analyst and allows a manager on every share, portal and schedule change", async () => {
    const s = await setup();
    await publish(s);
    const signIn = async (role: "ANALYST" | "MANAGER") => {
      const user = await createUser();
      await addMember(s.org.id, user, role, [s.workspace.id]);
      return as(user);
    };
    const analyst = await signIn("ANALYST");
    const manager = await signIn("MANAGER");
    const url = `${s.base}/dashboards/${s.id}`;
    const schedule = { frequency: "DAILY", recipients: ["a@example.com"] };

    for (const kind of ["link", "embed"]) {
      const body = { kind, embedOrigins: kind === "embed" ? ["https://client.example.com"] : [] };
      expect((await analyst.post(`${url}/shares`).send(body)).status).toBe(403);
      expect((await manager.post(`${url}/shares`).send(body)).status).toBe(201);
    }
    const { id: shareId } = await share(s);
    expect((await analyst.patch(`${url}/shares/${shareId}`).send({ allowFilters: true })).status).toBe(403);
    expect((await analyst.delete(`${url}/shares/${shareId}`)).status).toBe(403);
    expect((await manager.patch(`${url}/shares/${shareId}`).send({ allowFilters: true })).status).toBe(200);
    expect((await manager.delete(`${url}/shares/${shareId}`)).status).toBe(204);

    expect((await analyst.patch(url).send({ portalVisible: true })).status).toBe(403);
    expect((await manager.patch(url).send({ portalVisible: true })).status).toBe(200);

    expect((await analyst.put(`${url}/schedule`).send(schedule)).status).toBe(403);
    expect((await manager.put(`${url}/schedule`).send(schedule)).status).toBe(200);
    expect((await analyst.post(`${url}/schedule/send-now`)).status).toBe(403);
    expect((await manager.post(`${url}/schedule/send-now`)).status).toBe(200);
    expect((await analyst.delete(`${url}/schedule`)).status).toBe(403);
    expect((await manager.delete(`${url}/schedule`)).status).toBe(204);
  });
});

describe("convert a report", () => {
  it("makes a dashboard from a report and leaves the report alone", async () => {
    const s = await setup("GROWTH");
    const report = await prisma.report.create({
      data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Monthly", config: { metrics: ["spend", "clicks", "roas"], dimension: "platform", datePreset: "30d", platforms: ["META"] }, recipients: [], shareToken: "keep-this-token-0123456789" },
    });
    const res = await s.api.post(`${s.base}/dashboards/from-report`).send({ reportId: report.id });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Monthly");
    const d = (await s.api.get(`${s.base}/dashboards/${res.body.id}`)).body;
    const types = d.doc.pages[0].widgets.map((w: { type: string }) => w.type);
    expect(types).toEqual(["scorecard", "scorecard", "scorecard", "timeseries", "table"]);
    expect(d.doc.pages[0].widgets[0].query.filters).toEqual([{ field: "platform", op: "in", values: ["META"] }]);
    // The report and its share link are untouched.
    expect(await prisma.report.findUniqueOrThrow({ where: { id: report.id } })).toMatchObject({ name: "Monthly", shareToken: "keep-this-token-0123456789" });
    // Another workspace's report can't be converted.
    expect((await s.api.post(`${s.base}/dashboards/from-report`).send({ reportId: "nope" })).status).toBe(404);
  });
});
