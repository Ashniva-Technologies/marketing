/**
 * Media plan and pacing: a month's plan per platform / campaign with planned results, versions and
 * restore, workspace goals from the plan, pacing against synced spend and leads (full days only),
 * client approval (MEDIA_PLAN) and the portal card, the worker's daily pacing alerts, and permissions.
 */
import { checkMediaPlanPacing, getSyncQueue, randomToken } from "@ashniva/core";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPortalHost } from "../../apps/api/src/lib/portal-host";
import { app, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { PASSWORD, addMember, createConnection, createOrg, createUser, createWorkspace } from "../helpers/factories";

const HOST = "portal.plan-agency.test";
// 11:30 in India on 11 December 2026: pacing counts 1–10 December.
const NOW = new Date("2026-12-11T06:00:00Z");

beforeEach(async () => {
  await resetDb();
  forgetPortalHost();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await getSyncQueue().close();
});

async function campaign(orgId: string, adAccountId: string, platform: "META" | "GOOGLE", name: string, perDay: number, days = 10) {
  const c = await prisma.campaign.create({ data: { adAccountId, platform, externalId: `c-${randomToken(4)}`, name, status: "ACTIVE" } });
  for (let d = 1; d <= days; d++) {
    await prisma.metricDaily.create({ data: { date: new Date(`2026-12-${String(d).padStart(2, "0")}T00:00:00Z`), level: "CAMPAIGN", entityId: c.id, adAccountId, campaignId: c.id, platform, spend: perDay, conversionValue: perDay * 2 } });
  }
  // Today's half-synced spend never counts.
  await prisma.metricDaily.create({ data: { date: new Date("2026-12-11T00:00:00Z"), level: "CAMPAIGN", entityId: c.id, adAccountId, campaignId: c.id, platform, spend: 99_999 } });
  void orgId;
  return c;
}

async function setup() {
  const owner = await createUser({ name: "Olivia Owner" });
  const { org, workspace } = await createOrg(owner, { name: "Plan Agency" });
  const meta = await createConnection(org.id, { workspaceId: workspace.id });
  const google = await createConnection(org.id, { workspaceId: workspace.id, platform: "GOOGLE" });
  const c1 = await campaign(org.id, meta.adAccount.id, "META", "Meta leads", 1000);
  const c2 = await campaign(org.id, meta.adAccount.id, "META", "Meta retargeting", 200);
  const g1 = await campaign(org.id, google.adAccount.id, "GOOGLE", "Search", 300);
  for (let i = 0; i < 10; i++) await prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: `l-${i}`, fields: {}, createdTime: new Date(`2026-12-0${1 + (i % 9)}T08:00:00Z`), campaignId: c1.id } });
  await prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: "spam", fields: {}, createdTime: new Date("2026-12-05T08:00:00Z"), campaignId: c1.id, quality: "SPAM" } });
  await prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: "web", fields: {}, createdTime: new Date("2026-12-05T08:00:00Z") } });
  const api = await as(owner);
  const base = `/api/workspaces/${workspace.id}`;
  return { owner, org, workspace, c1, c2, g1, api, base };
}

const LINES = (c1: string) => [
  { id: "meta", platform: "META", label: "Meta – Leads", objective: "LEADS", campaignIds: [c1], budget: 31000, plannedLeads: 62 },
  { id: "google", platform: "GOOGLE", label: "Google – Search", objective: "LEADS", budget: 18600, plannedCpl: 600 },
];

describe("the plan", () => {
  it("saves versions, restores an older one and copies last month's", async () => {
    const s = await setup();
    const empty = await s.api.get(`${s.base}/media-plan`);
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({ month: "2026-12", plan: null, currency: "INR", portalReady: false });
    expect(empty.body.campaigns.map((c: { name: string }) => c.name).sort()).toEqual(["Meta leads", "Meta retargeting", "Search"]);

    const v1 = await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id), notes: "Diwali push" });
    expect(v1.status).toBe(200);
    expect(v1.body).toMatchObject({ version: 1, notes: "Diwali push", totals: { budget: 49600, plannedLeads: 93, plannedCpl: 533.33 } });
    // Cost per lead fills planned leads (18,600 ÷ 600 = 31).
    expect(v1.body.lines[1]).toMatchObject({ plannedLeads: 31, plannedCpl: 600 });

    const v2 = await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id).slice(0, 1), notes: null });
    expect(v2.body.version).toBe(2);
    const old = await s.api.get(`${s.base}/media-plan/2026-12/versions/1`);
    expect(old.body.lines).toHaveLength(2);
    const v3 = await s.api.post(`${s.base}/media-plan/2026-12/restore/1`);
    expect(v3.body).toMatchObject({ version: 3, notes: "Diwali push" });
    expect(v3.body.versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);
    expect(v3.body.lines).toHaveLength(2);

    const jan = await s.api.post(`${s.base}/media-plan/2027-01/copy-previous`);
    expect(jan.status).toBe(201);
    expect(jan.body).toMatchObject({ month: "2027-01", version: 1, totals: { budget: 49600 } });
    expect((await s.api.post(`${s.base}/media-plan/2027-01/copy-previous`)).status).toBe(409);
    expect((await s.api.get(`${s.base}/media-plan`).query({ month: "2027-01" })).body.months).toEqual(["2027-01", "2026-12"]);

    expect(await prisma.auditLog.count({ where: { entityType: "media_plan" } })).toBe(4);
    expect((await s.api.delete(`${s.base}/media-plan/2027-01`)).status).toBe(204);
  });

  it("checks lines: campaigns from this workspace only, valid flights and months", async () => {
    const s = await setup();
    const other = await createWorkspace(s.org.id);
    const { adAccount } = await createConnection(s.org.id, { workspaceId: other.id });
    const foreign = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "f1", name: "Foreign", status: "ACTIVE" } });
    expect((await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: [{ id: "x", platform: "META", label: "X", budget: 1, campaignIds: [foreign.id] }] })).status).toBe(400);
    expect((await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: [{ id: "x", platform: "META", label: "X", budget: 1, flightStart: "2026-12-20", flightEnd: "2026-12-01" }] })).status).toBe(422);
    expect((await s.api.put(`${s.base}/media-plan/2026-13`).send({ lines: [] })).status).toBe(400);
  });

  it("sets the month's workspace goals from the plan and says when they disagree", async () => {
    const s = await setup();
    await s.api.put(`${s.base}/goals`).send({ leads: 50, cpl: null, roas: 3, revenue: null, spend: 40000 });
    await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id) });
    const pacing = await s.api.get(`${s.base}/media-plan/2026-12/pacing`);
    expect(pacing.body.goalsMismatch).toEqual(["The monthly goals say spend ₹40,000; the plan's budget is ₹49,600.", "The monthly goals say 50 leads; the plan expects 93."]);
    expect((await s.api.post(`${s.base}/media-plan/2026-12/goals`)).status).toBe(200);
    const goals = await s.api.get(`${s.base}/goals`);
    expect(goals.body.goals).toEqual({ spend: 49600, leads: 93, cpl: 533.33, roas: 3, revenue: null });
    expect((await s.api.get(`${s.base}/media-plan/2026-12/pacing`)).body.goalsMismatch).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: "workspace.goals_updated" } })).toBe(2);
  });
});

describe("pacing", () => {
  it("compares full days of spend and leads with the plan, flags lines and projects the month", async () => {
    const s = await setup();
    await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id), alertThreshold: 15 });
    const res = await s.api.get(`${s.base}/media-plan/2026-12/pacing`);
    expect(res.status).toBe(200);
    const p = res.body;
    expect(p).toMatchObject({ month: "2026-12", asOf: "2026-12-10", daysInMonth: 31 });
    const [meta, google] = p.lines;
    // Meta: ₹10,000 of an expected ₹10,000 → on track; 10 leads where 20 were due → results behind.
    expect(meta).toMatchObject({ status: "on_track", pacePct: 100, actual: { spend: 10000, leads: 10, revenue: 20000 }, projectedSpend: 31000, leadsPacePct: 50, resultsBehind: true, cpl: 1000, roas: 2 });
    // Google gets the platform's campaigns no line picked: ₹3,000 of ₹6,000 → under, ₹742.86/day needed.
    expect(google).toMatchObject({ status: "under", pacePct: 50, actual: { spend: 3000 }, dailyNeeded: 742.86, campaignIds: [s.g1.id] });
    expect(p.total).toMatchObject({ budget: 49600, expectedSpend: 16000, actual: { spend: 13000 }, pacePct: 81.3, status: "under" });
    // The retargeting campaign (₹2,000) and the website lead aren't in any line.
    expect(p.unplanned).toEqual({ spend: 2000, leads: 1, revenue: 4000 });
  });

  it("alerts the team once a day after 9:00, and again only when the off-pace lines change or after 3 days", async () => {
    const s = await setup();
    await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id) });
    expect(await checkMediaPlanPacing(new Date("2026-12-11T02:00:00Z"))).toEqual({ checked: 0, alerted: 0 }); // 07:30 in India
    expect(await checkMediaPlanPacing(NOW)).toEqual({ checked: 1, alerted: 1 });
    const n = await prisma.notification.findFirstOrThrow({ where: { type: "spend.pacing" } });
    expect(n.title).toBe("Media plan off pace: Plan Agency");
    expect(n.body).toContain("Google – Search: under-pacing, 50% of the expected spend; leads at 0% of plan; ₹742.86/day needed to land on ₹18,600");
    expect(n.body).toContain("Meta – Leads: leads at 50% of plan");
    expect(n.link).toBe(`/w/${s.workspace.id}/media-plan`);
    expect(await checkMediaPlanPacing(NOW)).toEqual({ checked: 0, alerted: 0 });
    // No spend after the 10th: the same lines stay off pace, so no new alert the next day…
    await prisma.metricDaily.deleteMany({ where: { date: { gte: new Date("2026-12-11T00:00:00Z") } } });
    expect(await checkMediaPlanPacing(new Date("2026-12-12T06:00:00Z"))).toEqual({ checked: 1, alerted: 0 });
    // …but again after three days.
    expect(await checkMediaPlanPacing(new Date("2026-12-15T06:00:00Z"))).toEqual({ checked: 1, alerted: 1 });
    // Alerts off → no checks.
    await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id), alertsEnabled: false });
    expect(await checkMediaPlanPacing(new Date("2026-12-16T06:00:00Z"))).toEqual({ checked: 0, alerted: 0 });
  });
});

// ───────── Client approval and portal ─────────

async function on(host: string, cookie?: string) {
  const server = await app();
  const wrap = (method: "get" | "post") => (url: string) => {
    const r = request(server)[method](url).set("X-Forwarded-Host", host);
    return cookie ? r.set("Cookie", cookie) : r;
  };
  return { get: wrap("get"), post: wrap("post") };
}

describe("client sharing", () => {
  it("sends the plan for approval in the portal and shows it on the portal once shared", async () => {
    const s = await setup();
    await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id) });
    const blocked = await s.api.post(`${s.base}/media-plan/2026-12/approval`).send({});
    expect(blocked.status).toBe(409);
    expect(blocked.body.error?.code ?? blocked.body.code).toBe("PORTAL_REQUIRED");

    await prisma.clientPortal.create({ data: { orgId: s.org.id, enabled: true, appName: "Plan Portal" } });
    await prisma.portalWorkspace.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, enabled: true, widgets: ["spend"] } });
    await prisma.portalDomain.create({ data: { orgId: s.org.id, hostname: HOST, verificationToken: randomToken(12), verifiedAt: new Date() } });
    const client = await createUser({ name: "Cara Client" });
    await addMember(s.org.id, client, "CLIENT", [s.workspace.id]);

    const sent = await s.api.post(`${s.base}/media-plan/2026-12/approval`).send({ note: "Please approve December" });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ kind: "MEDIA_PLAN", title: "Media plan for December 2026", status: "PENDING" });
    const snap = sent.body.versions[0].snapshot.mediaPlan;
    expect(snap).toMatchObject({ month: "2026-12", version: 1, totals: { budget: 49600, plannedLeads: 93 } });
    expect(snap.lines[1]).toMatchObject({ label: "Google – Search", objective: "Leads", budget: 18600, plannedLeads: 31, flight: "2026-12-01 to 2026-12-31" });
    expect((await s.api.post(`${s.base}/media-plan/2026-12/approval`).send({})).status).toBe(409);

    // A changed plan goes to the client as a new version, with what changed.
    await s.api.put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id).map((l) => (l.id === "google" ? { ...l, budget: 20000 } : l)) });
    const v2 = await s.api.post(`${s.base}/approvals/${sent.body.id}/versions`).send({ note: "More for Google" });
    expect(v2.status).toBe(201);
    expect(v2.body.versions.find((v: { version: number }) => v.version === 2).changes).toContainEqual({ field: "Media plan › Google – Search › budget", from: "18600", to: "20000" });

    const login = await (await on(HOST)).post("/api/portal/auth/login").send({ email: client.email, password: PASSWORD });
    expect(login.status).toBe(204);
    const cookie = ((login.headers["set-cookie"] as unknown as string[]) ?? []).map((c) => c.split(";")[0]).join("; ");
    const portal = await on(HOST, cookie);
    const decided = await portal.post(`/api/portal/w/${s.workspace.id}/approvals/${sent.body.id}/decision`).send({ decision: "APPROVED", version: 2 });
    expect(decided.status).toBe(200);
    expect((await s.api.get(`${s.base}/media-plan`)).body.plan.approval).toMatchObject({ status: "APPROVED", version: 2 });

    expect((await portal.get(`/api/portal/w/${s.workspace.id}/media-plan`)).body).toEqual({ plan: null });
    await s.api.post(`${s.base}/media-plan/2026-12/share`).send({ shared: true });
    const card = await portal.get(`/api/portal/w/${s.workspace.id}/media-plan`);
    expect(card.status).toBe(200);
    expect(card.body.plan).toMatchObject({ month: "2026-12", asOf: "2026-12-10", totals: { budget: 51000, spent: 13000 } });
    expect(card.body.plan.lines[0]).toMatchObject({ label: "Meta – Leads", spent: 10000, pacePct: 100, status: "on_track" });
    expect(JSON.stringify(card.body)).not.toContain(s.c1.id);
    expect(await prisma.auditLog.count({ where: { action: "media_plan.shared" } })).toBe(1);
  });
});

describe("permissions", () => {
  it("analysts read, managers and up change it", async () => {
    const s = await setup();
    const analyst = await createUser({ name: "Ana" });
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const a = await as(analyst);
    expect((await a.get(`${s.base}/media-plan`)).status).toBe(200);
    expect((await a.put(`${s.base}/media-plan/2026-12`).send({ lines: [] })).status).toBe(403);
    const manager = await createUser({ name: "Manny" });
    await addMember(s.org.id, manager, "MANAGER", [s.workspace.id]);
    expect((await (await as(manager)).put(`${s.base}/media-plan/2026-12`).send({ lines: LINES(s.c1.id) })).status).toBe(200);
    expect((await a.get(`${s.base}/media-plan/2026-12/pacing`)).status).toBe(200);
  });
});
