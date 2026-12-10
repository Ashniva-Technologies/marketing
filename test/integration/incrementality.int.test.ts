/**
 * Incrementality: geo holdout tests (validation, switching the test regions off and back on through the
 * connectors or with manual steps, scheduling, and the difference-in-differences lift from leads by region)
 * and conversion lift studies (manual entry, CSV import, shown next to what was attributed).
 */
import { runDueGeoTests } from "@ashniva/core";
import { demoExclusions } from "@ashniva/connectors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  demoExclusions.clear();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const DAY = 86_400_000;
const isoDaysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  await prisma.workspace.update({ where: { id: made.workspace.id }, data: { timezone: "UTC", currency: "INR" } });
  const { connection, adAccount } = await createConnection(made.org.id, { platform: "META", workspaceId: made.workspace.id });
  const campaign = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c-geo", name: "Pune and Mumbai leads", status: "ACTIVE", dailyBudget: 2000 } });
  const base = `/api/workspaces/${made.workspace.id}`;
  let n = 0;
  /** `perDay` leads a day from `city`, for each day from `fromAgo` down to `toAgo` days ago. */
  const leads = async (city: string, perDay: number, fromAgo: number, toAgo: number, extra: Record<string, unknown> = {}) => {
    const data = [];
    for (let age = fromAgo; age >= toAgo; age--) {
      for (let i = 0; i < perDay; i++) data.push({ orgId: made.org.id, workspaceId: made.workspace.id, connectionId: connection.id, platform: "META" as const, externalId: `G${n++}`, fields: { city: [city] }, createdTime: new Date(`${isoDaysAgo(age)}T09:00:00Z`), ...extra });
    }
    await prisma.lead.createMany({ data });
  };
  return { owner, ...made, connection, adAccount, campaign, base, leads, api: await as(owner) };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const testBody = (s: Setup, over: Record<string, unknown> = {}) => ({
  name: "Pune holdout",
  regionLevel: "city",
  testRegions: ["Pune"],
  controlRegions: ["Bombay"],
  campaignIds: [s.campaign.id],
  startDate: isoDaysAgo(14),
  endDate: new Date(Date.now() + 6 * DAY).toISOString().slice(0, 10),
  preDays: 28,
  applyMode: "exclude",
  ...over,
});

describe("geo holdout tests", () => {
  it("validates regions, dates and campaigns", async () => {
    const s = await setup();
    expect((await s.api.post(`${s.base}/geo-tests`).send(testBody(s, { controlRegions: ["pune"] }))).status).toBe(422);
    expect((await s.api.post(`${s.base}/geo-tests`).send(testBody(s, { endDate: isoDaysAgo(12) }))).status).toBe(422);
    expect((await s.api.post(`${s.base}/geo-tests`).send(testBody(s, { campaignIds: [] }))).status).toBe(400);
    const other = await setup();
    expect((await s.api.post(`${s.base}/geo-tests`).send(testBody(s, { campaignIds: [other.campaign.id] }))).status).toBe(400);
    const ok = await s.api.post(`${s.base}/geo-tests`).send(testBody(s));
    expect(ok.status).toBe(201);
    // Region names are normalized ("Bombay" → "Mumbai").
    expect(ok.body).toMatchObject({ status: "DRAFT", testRegions: ["Pune"], controlRegions: ["Mumbai"], metric: "leads", applyMode: "exclude" });

    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const a = await as(analyst);
    expect((await a.get(`${s.base}/geo-tests/${ok.body.id}`)).status).toBe(200);
    expect((await a.post(`${s.base}/geo-tests/${ok.body.id}/start`)).status).toBe(403);
  });

  it("switches the test regions off, measures the lift, and switches them back on", async () => {
    const s = await setup();
    // Before (28 days): Pune 5 a day, Mumbai 10 a day. During (14 days, ads off in Pune): Pune 3, Mumbai still 10.
    await s.leads("Pune", 5, 42, 15);
    await s.leads("Mumbai", 10, 42, 15);
    await s.leads("Pune", 3, 14, 1);
    await s.leads("Bombay", 10, 14, 1);
    await s.leads("Nowhere", 1, 3, 1, { fields: {} });

    const created = (await s.api.post(`${s.base}/geo-tests`).send(testBody(s))).body;
    const started = await s.api.post(`${s.base}/geo-tests/${created.id}/start`);
    expect(started.status).toBe(200);
    expect(started.body.status).toBe("RUNNING");
    expect(started.body.actions).toEqual([expect.objectContaining({ campaignId: s.campaign.id, kind: "excluded", ok: true, restored: false })]);
    // The sample connector got the exclusion.
    expect(demoExclusions.get("c-geo")).toEqual(["Pune"]);
    expect(await prisma.auditLog.count({ where: { action: { in: ["geo_test.started", "campaign.locations_excluded"] } } })).toBe(2);

    const live = await s.api.get(`${s.base}/geo-tests/${created.id}`);
    const r = live.body.result;
    expect(r.ready).toBe(true);
    expect(r.totals).toEqual({ testPre: 140, controlPre: 280, testDuring: 42, controlDuring: 140 });
    // Test index 3/5 = 0.6, control index 1 → lift = 1/0.6 − 1 ≈ 66.7%; the ads would have added 28 leads in Pune.
    expect(r.lift).toBeCloseTo(2 / 3, 3);
    expect(r.incremental).toBeCloseTo(28, 1);
    expect(r.low).toBeLessThanOrEqual(r.lift);
    expect(r.high).toBeGreaterThanOrEqual(r.lift);
    expect(r.verdict).toMatch(/^Ads brought about 67% extra leads \(range \d+–\d+%\)\.$/);
    expect(r.unknownRegion).toBe(3);
    expect(r.days.filter((d: { period: string }) => d.period === "during")).toHaveLength(14);

    expect((await s.api.delete(`${s.base}/geo-tests/${created.id}`)).status).toBe(400);
    const ended = await s.api.post(`${s.base}/geo-tests/${created.id}/end`).send({ reason: "completed" });
    expect(ended.status).toBe(200);
    expect(ended.body.status).toBe("COMPLETED");
    expect(ended.body.actions[0].restored).toBe(true);
    expect(demoExclusions.has("c-geo")).toBe(false);
    expect(ended.body.result.lift).toBeCloseTo(2 / 3, 3);
    expect(await prisma.auditLog.count({ where: { action: { in: ["geo_test.completed", "campaign.locations_restored"] } } })).toBe(2);
    expect((await s.api.post(`${s.base}/geo-tests/${created.id}/end`).send({})).status).toBe(400);
  });

  it("pauses campaigns that serve only the test regions, and resumes them", async () => {
    const s = await setup();
    const created = (await s.api.post(`${s.base}/geo-tests`).send(testBody(s, { applyMode: "pause" }))).body;
    await s.api.post(`${s.base}/geo-tests/${created.id}/start`);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: s.campaign.id } })).status).toBe("PAUSED");
    const paused = await prisma.auditLog.findFirstOrThrow({ where: { action: "campaign.paused" } });
    expect(paused.changes).toMatchObject({ via: { to: "Geo test: Pune holdout" } });
    const ended = await s.api.post(`${s.base}/geo-tests/${created.id}/end`).send({ reason: "cancelled" });
    expect(ended.body.status).toBe("CANCELLED");
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: s.campaign.id } })).status).toBe("ACTIVE");
  });

  it("gives exact manual steps, and says what data is missing", async () => {
    const s = await setup();
    const created = (await s.api.post(`${s.base}/geo-tests`).send(testBody(s, { applyMode: "manual", regionLevel: "state", testRegions: ["MH"], controlRegions: ["KA"] }))).body;
    const started = await s.api.post(`${s.base}/geo-tests/${created.id}/start`);
    expect(started.body.actions[0]).toMatchObject({ kind: "manual", ok: true });
    expect(started.body.actions[0].steps.join(" ")).toMatch(/Ads Manager.*"Pune and Mumbai leads".*Exclude.*Maharashtra/);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: s.campaign.id } })).status).toBe("ACTIVE");
    const live = await s.api.get(`${s.base}/geo-tests/${created.id}`);
    expect(live.body.result).toMatchObject({ ready: false, lift: null });
    expect(live.body.result.message).toMatch(/Too few leads before the test/);
  });

  it("waits for a future start and is started and ended by the worker", async () => {
    const s = await setup();
    const start = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10);
    const created = (await s.api.post(`${s.base}/geo-tests`).send(testBody(s, { startDate: start, endDate: end, applyMode: "pause" }))).body;
    const scheduled = await s.api.post(`${s.base}/geo-tests/${created.id}/start`);
    expect(scheduled.body.status).toBe("SCHEDULED");
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: s.campaign.id } })).status).toBe("ACTIVE");

    expect(await runDueGeoTests(new Date(Date.parse(`${start}T08:00:00Z`)))).toEqual({ started: 1, ended: 0 });
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: s.campaign.id } })).status).toBe("PAUSED");
    expect(await runDueGeoTests(new Date(Date.parse(`${end}T08:00:00Z`) + DAY))).toEqual({ started: 0, ended: 1 });
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: s.campaign.id } })).status).toBe("ACTIVE");
    expect((await prisma.geoTest.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("COMPLETED");
  });

  it("lists the regions leads came from", async () => {
    const s = await setup();
    await s.leads("Bangalore", 2, 3, 1);
    await s.leads("Pune", 1, 3, 1);
    const res = await s.api.get(`${s.base}/incrementality/regions?level=state`);
    expect(res.body).toEqual({ level: "state", regions: [{ name: "Karnataka", leads: 6 }, { name: "Maharashtra", leads: 3 }], unknown: 0 });
  });
});

describe("conversion lift studies", () => {
  it("are entered by hand and shown next to what was attributed", async () => {
    const s = await setup();
    await s.leads("Pune", 2, 20, 11);
    await prisma.metricDaily.create({ data: { date: new Date(`${isoDaysAgo(15)}T00:00:00Z`), level: "CAMPAIGN", entityId: s.campaign.id, adAccountId: s.adAccount.id, campaignId: s.campaign.id, platform: "META", spend: 5000, conversions: 50 } });
    const body = { name: "Diwali lift", startDate: isoDaysAgo(20), endDate: isoDaysAgo(11), testConversions: 1200, controlConversions: 1000, testSize: 50000, controlSize: 50000 };
    expect((await s.api.post(`${s.base}/lift-studies`).send({ name: "Empty", startDate: isoDaysAgo(20), endDate: isoDaysAgo(11) })).status).toBe(422);
    const res = await s.api.post(`${s.base}/lift-studies`).send(body);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ platform: "META", source: "manual", attributedLeads: 20, platformConversions: 50 });
    expect(res.body.result.lift).toBeCloseTo(0.2, 6);
    expect(res.body.result.incremental).toBeCloseTo(200, 6);
    expect(res.body.result.verdict).toMatch(/^The study says ads brought about 20% extra conversions \(range 10–31%\)/);
    // 200 truly extra against 50 the platform claimed.
    expect(res.body.incrementalShare).toBe(4);

    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).post(`${s.base}/lift-studies`).send(body)).status).toBe(403);
    expect((await s.api.delete(`${s.base}/lift-studies/${res.body.id}`)).status).toBe(204);
    expect(await prisma.auditLog.count({ where: { action: { in: ["lift_study.created", "lift_study.deleted"] } } })).toBe(2);
  });

  it("are imported from a CSV, skipping rows that don't read", async () => {
    const s = await setup();
    const csv = [
      "Study name,Reporting starts,Reporting ends,Conversion lift %,Lower bound,Upper bound,Confidence,Incremental conversions,Attributed conversions",
      `Wave 1,${isoDaysAgo(40)},${isoDaysAgo(20)},38%,21%,55%,97%,380,1000`,
      "Broken,,,,,,,,",
    ].join("\n");
    const res = await s.api.post(`${s.base}/lift-studies/import`).send({ csv });
    expect(res.status).toBe(201);
    expect(res.body.imported).toBe(1);
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.studies[0]).toMatchObject({ name: "Wave 1", source: "csv", liftPct: 38, incrementalShare: 0.38 });
    expect(res.body.studies[0].result.verdict).toMatch(/38% extra conversions \(range 21–55%\)/);
    expect((await s.api.get(`${s.base}/lift-studies`)).body).toHaveLength(1);
    expect((await s.api.post(`${s.base}/lift-studies/import`).send({ csv: "nothing here" })).status).toBe(400);
  });
});

describe("geo holdout exclusions: exact restore and fallbacks", () => {
  it("stores what the connector hands back and restores exactly that at the end (never shown to the app)", async () => {
    const s = await setup();
    // The advertiser already excluded Goa before the test.
    demoExclusions.set("c-geo", ["Goa"]);
    const created = (await s.api.post(`${s.base}/geo-tests`).send(testBody(s))).body;
    const started = await s.api.post(`${s.base}/geo-tests/${created.id}/start`);
    expect(started.body.actions[0]).toMatchObject({ kind: "excluded", ok: true });
    expect(started.body.actions[0]).not.toHaveProperty("restore");
    expect(demoExclusions.get("c-geo")).toEqual(["Goa", "Pune"]);
    const stored = await prisma.geoTest.findUniqueOrThrow({ where: { id: created.id } });
    expect((stored.actions as { restore: unknown }[])[0]!.restore).toEqual({ kind: "demo", before: ["Goa"] });

    const ended = await s.api.post(`${s.base}/geo-tests/${created.id}/end`).send({ reason: "cancelled" });
    expect(ended.body.actions[0]).toMatchObject({ restored: true, error: null });
    expect(demoExclusions.get("c-geo")).toEqual(["Goa"]);
  });

  it("falls back to manual steps with the platform's exact reason when the campaign type can't exclude places", async () => {
    const s = await setup();
    const { ConnectorError, DemoConnector } = await import("@ashniva/connectors");
    vi.spyOn(DemoConnector.prototype, "setCampaignLocationExclusions").mockRejectedValue(
      new ConnectorError("UNSUPPORTED", "This is an Advantage+ shopping campaign: Meta only accepts the countries or regions to target on its ad sets, not places to exclude."),
    );
    const created = (await s.api.post(`${s.base}/geo-tests`).send(testBody(s))).body;
    const started = await s.api.post(`${s.base}/geo-tests/${created.id}/start`);
    expect(started.body.actions[0]).toMatchObject({ kind: "manual", ok: false });
    expect(started.body.actions[0].error).toBe("This is an Advantage+ shopping campaign: Meta only accepts the countries or regions to target on its ad sets, not places to exclude. Follow these steps instead.");
    expect(started.body.actions[0].steps.join(" ")).toMatch(/Exclude/);
    // Nothing to undo at the end.
    const ended = await s.api.post(`${s.base}/geo-tests/${created.id}/end`).send({ reason: "cancelled" });
    expect(ended.body.actions[0]).toMatchObject({ kind: "manual", restored: false });
  });
});
