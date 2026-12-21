/**
 * Dashboards API: who may build, publish and see what; drafts versus published copies; conflicting saves; widget data
 * from a saved query; clients only seeing what is shared to the portal; plan limits; a locked organization still reading.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser, createWorkspace, type OrgOptions } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});
afterEach(() => vi.restoreAllMocks());

async function setup(org: OrgOptions = {}) {
  const owner = await createUser();
  const made = await createOrg(owner, org);
  const base = `/api/workspaces/${made.workspace.id}`;
  return { owner, ...made, base };
}

const widget = (over: object = {}) => ({
  id: "w1",
  type: "scorecard",
  title: "Leads",
  layout: { x: 0, y: 0, w: 3, h: 3 },
  query: { source: "leads", dims: [], metrics: ["leads"], filters: [], compare: false },
  display: {},
  ...over,
});
const docWith = (...widgets: object[]) => ({ schemaVersion: 1, pages: [{ id: "overview", title: "Overview", widgets }] });

async function create(s: Awaited<ReturnType<typeof setup>>, name = "Client review") {
  const res = await (await as(s.owner)).post(`${s.base}/dashboards`).send({ name });
  expect(res.status).toBe(201);
  return res.body as { id: string };
}

const member = async (s: Awaited<ReturnType<typeof setup>>, role: "ADMIN" | "MANAGER" | "ANALYST" | "CLIENT") => {
  const u = await createUser();
  await addMember(s.org.id, u, role, [s.workspace.id]);
  return u;
};

describe("building and publishing", () => {
  it("creates a blank draft, saves it, and only publishing shows it to viewers", async () => {
    const s = await setup();
    const { id } = await create(s);
    const api = await as(s.owner);

    const draft = (await api.get(`${s.base}/dashboards/${id}`)).body;
    expect(draft).toMatchObject({ viewing: "draft", revision: 1, publishedVersion: null, hasUnpublishedChanges: true, canEdit: true });
    expect(draft.doc.pages[0].widgets).toEqual([]);

    const saved = await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: docWith(widget()), revision: 1 });
    expect(saved.status).toBe(200);
    expect(saved.body.revision).toBe(2);

    // A manager can't see the draft's widgets as a published dashboard yet.
    const manager = await member(s, "MANAGER");
    const asManager = await as(manager);
    expect((await asManager.get(`${s.base}/dashboards/${id}?v=published`)).status).toBe(404);

    const pub = await api.post(`${s.base}/dashboards/${id}/publish`).send({ note: "First cut" });
    expect(pub.body).toMatchObject({ publishedVersion: 1, hasUnpublishedChanges: false });
    const seen = await asManager.get(`${s.base}/dashboards/${id}?v=published`);
    expect(seen.body.doc.pages[0].widgets).toHaveLength(1);
    expect(seen.body.viewing).toBe("published");

    // Editing again leaves the published copy alone and shows "unpublished changes".
    await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: docWith(widget(), widget({ id: "w2", title: "More" })), revision: 2 });
    expect((await api.get(`${s.base}/dashboards`)).body[0]).toMatchObject({ publishedVersion: 1, hasUnpublishedChanges: true });
    expect((await asManager.get(`${s.base}/dashboards/${id}?v=published`)).body.doc.pages[0].widgets).toHaveLength(1);

    // History and restore.
    await api.post(`${s.base}/dashboards/${id}/publish`).send({});
    expect((await api.get(`${s.base}/dashboards/${id}/versions`)).body.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    const restored = await api.post(`${s.base}/dashboards/${id}/versions/1/restore`);
    expect(restored.status).toBe(200);
    expect((await api.get(`${s.base}/dashboards/${id}`)).body.doc.pages[0].widgets).toHaveLength(1);
  });

  it("refuses a stale save with 409 and an invalid dashboard with a message", async () => {
    const s = await setup();
    const { id } = await create(s);
    const api = await as(s.owner);
    await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: docWith(widget()), revision: 1 });
    const stale = await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: docWith(), revision: 1 });
    expect(stale.status).toBe(409);
    const bad = await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: docWith(widget({ query: { source: "leads", dims: [{ field: "nope" }], metrics: ["leads"], filters: [], compare: false } })), revision: 2 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/isn't a field/);
    const wide = await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: docWith(widget({ layout: { x: 10, y: 0, w: 5, h: 2 } })), revision: 2 });
    expect(wide.status).toBe(400);
  });
});

describe("who can do what", () => {
  it("analysts build but can't share to the portal; managers can; clients never edit", async () => {
    const s = await setup();
    const analyst = await member(s, "ANALYST");
    const manager = await member(s, "MANAGER");
    const client = await member(s, "CLIENT");
    const { id } = await create(s);

    expect((await (await as(analyst)).post(`${s.base}/dashboards`).send({ name: "Mine" })).status).toBe(201);
    expect((await (await as(analyst)).patch(`${s.base}/dashboards/${id}`).send({ portalVisible: true })).status).toBe(403);
    expect((await (await as(manager)).patch(`${s.base}/dashboards/${id}`).send({ portalVisible: true })).status).toBe(200);

    const c = await as(client);
    expect((await c.post(`${s.base}/dashboards`).send({ name: "x" })).status).toBe(403);
    expect((await c.put(`${s.base}/dashboards/${id}/draft`).send({ doc: docWith(), revision: 1 })).status).toBe(403);
    // Visible to the portal only once published.
    expect((await c.get(`${s.base}/dashboards`)).body).toEqual([]);
    await (await as(s.owner)).post(`${s.base}/dashboards/${id}/publish`).send({});
    const list = (await c.get(`${s.base}/dashboards`)).body;
    expect(list.map((d: { id: string }) => d.id)).toEqual([id]);
    const one = await c.get(`${s.base}/dashboards/${id}`);
    expect(one.body).toMatchObject({ viewing: "published", canEdit: false });
    expect((await c.get(`${s.base}/dashboards/${id}?v=draft`)).body.viewing).toBe("published");
    // A dashboard not shared to the portal stays hidden from clients even when published.
    const hidden = await create(s, "Internal");
    await (await as(s.owner)).post(`${s.base}/dashboards/${hidden.id}/publish`).send({});
    expect((await c.get(`${s.base}/dashboards/${hidden.id}`)).status).toBe(404);
  });

  it("a member of another workspace or organization can't open it", async () => {
    const s = await setup();
    const { id } = await create(s);
    const outsider = await createUser();
    const other = await createOrg(outsider);
    expect((await (await as(outsider)).get(`${s.base}/dashboards/${id}`)).status).toBe(404);
    expect((await (await as(outsider)).get(`/api/workspaces/${other.workspace.id}/dashboards/${id}`)).status).toBe(404);
    // Same org, different workspace: the dashboard belongs to its own workspace only.
    const second = await createWorkspace(s.org.id);
    expect((await (await as(s.owner)).get(`/api/workspaces/${second.id}/dashboards/${id}`)).status).toBe(404);
  });
});

describe("plans and limits", () => {
  it("Starter sees the upgrade message; Growth is held to 10 dashboards per workspace", async () => {
    const starter = await setup({ plan: "STARTER" });
    const res = await (await as(starter.owner)).post(`${starter.base}/dashboards`).send({ name: "x" });
    expect(res.status).toBe(402);
    expect((await (await as(starter.owner)).get(`${starter.base}/dashboards`)).status).toBe(402);

    const growth = await setup({ plan: "GROWTH" });
    const api = await as(growth.owner);
    for (let i = 0; i < 10; i++) expect((await api.post(`${growth.base}/dashboards`).send({ name: `D${i}` })).status).toBe(201);
    const over = await api.post(`${growth.base}/dashboards`).send({ name: "one too many" });
    expect(over.status).toBe(402);
    expect(over.body.error.message).toMatch(/10 dashboards/);
  });

  it("a locked organization can still read dashboards but not change them", async () => {
    const s = await setup();
    const { id } = await create(s);
    const api = await as(s.owner);
    await api.post(`${s.base}/dashboards/${id}/publish`).send({});
    await prisma.organization.update({ where: { id: s.org.id }, data: { subscriptionStatus: "EXPIRED" } });
    expect((await api.get(`${s.base}/dashboards/${id}`)).status).toBe(200);
    expect((await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: docWith(), revision: 1 })).status).toBe(402);
  });
});

describe("widget data", () => {
  it("runs the saved query for the range asked, applies controls, and refuses unknown widgets", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const { id } = await create(s);
    await api.put(`${s.base}/dashboards/${id}/draft`).send({
      doc: docWith(widget(), widget({ id: "w2", type: "table", display: { pageSize: 25 }, query: { source: "leads", dims: [{ field: "platform" }], metrics: ["leads"], filters: [], compare: true } }), widget({ id: "t", type: "text", display: { markdown: "hi" } })),
      revision: 1,
    });
    await api.post(`${s.base}/dashboards/${id}/publish`).send({});
    for (const [i, platform] of [null, null, "META"].entries()) {
      await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `l${i}`, fields: {}, platform: platform as never, createdTime: new Date("2026-10-10T08:00:00Z") } });
    }
    const url = (wid: string, qs = "") => `${s.base}/dashboards/${id}/widgets/${wid}/data?from=2026-10-01&to=2026-10-31${qs}`;
    expect((await api.get(url("w1"))).body.rows).toEqual([[3]]);

    const table = (await api.get(url("w2"))).body;
    expect(Object.fromEntries(table.rows)).toEqual({ CRM: 2, META: 1 });
    expect(table.page).toMatchObject({ offset: 0, total: 2 });
    expect(table.compareRange).not.toBeNull();

    const controls = Buffer.from(JSON.stringify({ platform: ["META"], site: ["x"] })).toString("base64url");
    const filtered = (await api.get(url("w1", `&c=${controls}`))).body;
    expect(filtered.rows).toEqual([[1]]);
    expect(filtered.ignoredControls).toEqual(["site"]);

    expect((await api.get(url("t"))).status).toBe(404); // text widgets have no data
    expect((await api.get(url("nope"))).status).toBe(404);
    expect((await api.get(`${s.base}/dashboards/${id}/widgets/w1/data?from=2020-01-01&to=2026-10-31`)).status).toBe(422);
  });

  it("previews an unsaved query for editors only", async () => {
    const s = await setup();
    const analyst = await member(s, "ANALYST");
    const client = await member(s, "CLIENT");
    const body = { query: { source: "leads", dims: [], metrics: ["leads"], filters: [], compare: false }, from: "2026-10-01", to: "2026-10-31" };
    expect((await (await as(analyst)).post(`${s.base}/dashboards/preview`).send(body)).status).toBe(200);
    expect((await (await as(client)).post(`${s.base}/dashboards/preview`).send(body)).status).toBe(403);
  });
});

describe("copies and the catalog", () => {
  it("duplicates into another workspace of the same organization, and not into someone else's", async () => {
    const s = await setup();
    const { id } = await create(s);
    const api = await as(s.owner);
    const second = await createWorkspace(s.org.id);
    const copy = await api.post(`${s.base}/dashboards/${id}/duplicate`).send({ targetWorkspaceId: second.id });
    expect(copy.status).toBe(201);
    expect(copy.body.workspaceId).toBe(second.id);
    expect((await api.get(`/api/workspaces/${second.id}/dashboards`)).body[0].name).toBe("Client review (copy)");
    const outsider = await createOrg(await createUser());
    expect((await api.post(`${s.base}/dashboards/${id}/duplicate`).send({ targetWorkspaceId: outsider.workspace.id })).status).toBe(404);
  });

  it("lists the sources, marking ads unavailable until an ad account is connected", async () => {
    const s = await setup();
    const cat = (await (await as(s.owner)).get(`${s.base}/studio/catalog`)).body;
    const by = Object.fromEntries(cat.sources.map((x: { key: string; available: boolean }) => [x.key, x.available]));
    expect(by).toEqual({ ads: false, leads: true, lead_roi: true, website: false, calls: true, offline_sales: true, analytics: false, search: false, shopify: false, imports: false });
    expect(cat.limits.dashboards).toBe(50);
  });
});

describe("groupings, calculated fields and pickers", () => {
  it("saves a dashboard with a grouping and a calculated field, and refuses a broken one", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const { id } = await create(s);
    const w = widget({ id: "g1", type: "table", display: { pageSize: 25 }, query: { source: "ads", dims: [{ field: "grp:kind" }], metrics: ["calc:vpc"], filters: [], compare: false } });
    const doc = {
      ...docWith(w),
      calcs: [{ id: "vpc", name: "Value per click", source: "ads", expr: "{conversionValue} / {clicks}", format: "money" }],
      groupings: [{ id: "kind", name: "Type", source: "ads", field: "campaign", otherLabel: "Other", rules: [{ label: "Brand", match: "contains", values: ["brand"] }] }],
    };
    expect((await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc, revision: 1 })).status).toBe(200);
    // A grouping can't use a date field, and a widget can't use another source's grouping.
    const dateGroup = { ...doc, groupings: [{ ...doc.groupings[0], field: "date" }] };
    expect((await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: dateGroup, revision: 2 })).status).toBe(400);
    const wrongSource = { ...doc, groupings: [{ ...doc.groupings[0], source: "leads", field: "campaign" }] };
    const r = await api.put(`${s.base}/dashboards/${id}/draft`).send({ doc: wrongSource, revision: 2 });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/isn't a field/);
  });

  it("lets team members, not clients, search the values of a field", async () => {
    const s = await setup();
    const analyst = await member(s, "ANALYST");
    const client = await member(s, "CLIENT");
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "l1", fields: {}, campaignName: "Diwali Sale", createdTime: new Date() } });
    const url = `${s.base}/studio/values/leads/campaign?q=diw`;
    expect((await (await as(analyst)).get(url)).body.values).toEqual(["Diwali Sale"]);
    expect((await (await as(client)).get(url)).status).toBe(403);
  });
});
