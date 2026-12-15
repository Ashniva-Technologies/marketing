/**
 * The dashboard query engine against a real database: numbers match the existing report engine (including currency
 * conversion), days follow the workspace time zone, one workspace can never see another's data, and nothing a user
 * types reaches SQL.
 */
import { resetFxMemo, runReport, runStudioQuery, StudioError } from "@ashniva/core";
import type { Prisma } from "@ashniva/db";
import type { QuerySpec, StudioRequest } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../helpers/db";
import { createConnection, createOrg, createUser } from "../helpers/factories";

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const reset = () => prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.exchangeRate.deleteMany()]);
const RANGE = { from: "2026-10-19", to: "2026-10-25" };

async function seedRates() {
  const rows: Prisma.ExchangeRateCreateManyInput[] = [];
  for (const [date, inr] of [["2026-10-09", 100], ["2026-10-16", 100], ["2026-10-23", 80]] as const) {
    rows.push({ date: day(date), base: "EUR", quote: "USD", rate: 1 }, { date: day(date), base: "EUR", quote: "INR", rate: inr });
  }
  await prisma.exchangeRate.createMany({ data: rows });
}

async function seed() {
  const user = await createUser();
  const { org, workspace } = await createOrg(user);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { currency: "USD", timezone: "Asia/Kolkata" } });
  const { adAccount: inr } = await createConnection(org.id, { workspaceId: workspace.id, currency: "INR" });
  const { adAccount: usd } = await createConnection(org.id, { workspaceId: workspace.id, currency: "USD", platform: "GOOGLE" });
  const campaign = (a: typeof inr, name: string) => prisma.campaign.create({ data: { adAccountId: a.id, platform: a.platform, externalId: `ext-${name}`, name, status: "ACTIVE" } });
  const inrCampaign = await campaign(inr, "India launch");
  const usdCampaign = await campaign(usd, "US search");
  const metric = (c: { id: string; adAccountId: string; platform: typeof inr.platform }, date: string, spend: number, conversionValue = 0) =>
    prisma.metricDaily.create({ data: { date: day(date), level: "CAMPAIGN", entityId: c.id, campaignId: c.id, adAccountId: c.adAccountId, platform: c.platform, impressions: 1000, clicks: 10, spend, conversions: 1, conversionValue } });
  await metric(inrCampaign, "2026-10-20", 10_000, 20_000); // $100 at 1/100
  await metric(inrCampaign, "2026-10-24", 8_000); // $100 at 1/80
  await metric(usdCampaign, "2026-10-21", 500, 100);
  await metric(inrCampaign, "2026-10-13", 5_000); // previous period, $50
  return { user, org, workspace, inrCampaign, usdCampaign };
}

const lead = (workspace: { id: string; orgId: string }, over: Partial<Prisma.LeadUncheckedCreateInput> & { createdTime: Date }) =>
  prisma.lead.create({ data: { orgId: workspace.orgId, workspaceId: workspace.id, externalId: `l-${Math.random()}`, fields: {}, ...over } });

const q = (over: Partial<QuerySpec> = {}): QuerySpec => ({ source: "ads", dims: [], metrics: ["spend"], filters: [], compare: false, ...over });
const run = (workspaceId: string, query: QuerySpec, extra: Partial<StudioRequest> = {}) => runStudioQuery(workspaceId, { query, range: RANGE, ...extra }, { today: "2026-12-01" });

beforeEach(async () => {
  await reset();
  resetFxMemo();
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("no network in tests"))));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ad performance", () => {
  it("adds up like the report engine, converting each account and day into the workspace currency", async () => {
    await seedRates();
    const s = await seed();
    const studio = await run(s.workspace.id, q({ metrics: ["spend", "impressions", "clicks", "conversions", "conversionValue", "ctr", "cpc", "cpa", "roas"] }));
    expect(studio.fx?.conversion).toBe("converted");
    const report = await prisma.report.create({
      data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "r", config: { metrics: ["spend", "ctr", "cpc", "cpa", "roas", "conversionValue"], dimension: "date", platforms: [], datePreset: "7d", compare: false, chartMetric: "spend" } },
    });
    const old = await runReport(report, { range: RANGE });
    const t = Object.fromEntries(studio.columns.map((c, i) => [c.key, studio.rows[0]![i]]));
    expect(t.spend).toBeCloseTo(700, 4);
    expect(t.spend).toBeCloseTo(old.totals.spend!, 4);
    expect(t.conversionValue).toBeCloseTo(old.totals.conversionValue!, 4);
    expect(t.cpc).toBeCloseTo(old.totals.cpc!, 6);
    expect(t.roas).toBeCloseTo(old.totals.roas!, 6);
    expect(t.cpa).toBeCloseTo(old.totals.cpa!, 6);
  });

  it("groups by campaign, by day and by week, and compares with the previous period", async () => {
    await seedRates();
    const s = await seed();
    const byCampaign = await run(s.workspace.id, q({ dims: [{ field: "campaign" }], compare: true }), { compareRange: { from: "2026-10-12", to: "2026-10-18" } });
    expect(byCampaign.rows.map((r) => [r[0], Math.round(r[1] as number)])).toEqual([["US search", 500], ["India launch", 200]]);
    expect(byCampaign.compare?.totals?.[0]).toBeCloseTo(50, 4);
    expect(byCampaign.totals?.[0]).toBeCloseTo(700, 4);

    const daily = await run(s.workspace.id, q({ dims: [{ field: "date" }] }));
    expect(daily.rows.map((r) => r[0])).toEqual(["2026-10-20", "2026-10-21", "2026-10-24"]);
    const weekly = await run(s.workspace.id, q({ dims: [{ field: "date", grain: "week" }] }));
    expect(weekly.rows).toHaveLength(1);
    expect(weekly.rows[0]![0]).toBe("2026-10-19"); // Monday
  });

  it("never mixes levels: an ad-level breakdown does not triple the spend", async () => {
    await seedRates();
    const s = await seed();
    const group = await prisma.adGroup.create({ data: { campaignId: s.usdCampaign.id, adAccountId: s.usdCampaign.adAccountId, externalId: "g1", name: "Group A", status: "ACTIVE" } as never });
    const ad = await prisma.ad.create({ data: { campaignId: s.usdCampaign.id, adGroupId: group.id, adAccountId: s.usdCampaign.adAccountId, externalId: "a1", name: "Ad One", status: "ACTIVE" } as never });
    await prisma.metricDaily.create({ data: { date: day("2026-10-21"), level: "AD", entityId: ad.id, campaignId: s.usdCampaign.id, adAccountId: s.usdCampaign.adAccountId, platform: "GOOGLE", spend: 300 } });
    await prisma.metricDaily.create({ data: { date: day("2026-10-21"), level: "AD_GROUP", entityId: group.id, campaignId: s.usdCampaign.id, adAccountId: s.usdCampaign.adAccountId, platform: "GOOGLE", spend: 300 } });
    const byAd = await run(s.workspace.id, q({ dims: [{ field: "ad" }] }));
    expect(byAd.rows).toEqual([["Ad One", 300]]);
    const byGroup = await run(s.workspace.id, q({ dims: [{ field: "adGroup" }] }));
    expect(byGroup.rows).toEqual([["Group A", 300]]);
    const total = await run(s.workspace.id, q());
    expect(total.rows[0]![0]).toBeCloseTo(700, 4); // campaign level only
  });

  it("a calculated field and a control filter work; a control the source lacks is reported as ignored", async () => {
    await seedRates();
    const s = await seed();
    const calcs = [{ id: "rev", name: "Value per click", source: "ads" as const, expr: "{conversionValue} / {clicks}", format: "number" as const }];
    const r = await runStudioQuery(s.workspace.id, { query: q({ metrics: ["calc:rev"] }), range: RANGE, controls: { platform: ["GOOGLE"], leadSource: ["x"] } }, { calcs, today: "2026-12-01" });
    expect(r.rows[0]![0]).toBeCloseTo(100 / 10, 4); // only the Google account: $100 value over 10 clicks
    expect(r.ignoredControls).toEqual(["leadSource"]);
    expect(r.columns[0]!.label).toBe("Value per click");
  });
});

describe("safety", () => {
  it("one workspace never sees another's numbers", async () => {
    await seedRates();
    const a = await seed();
    const other = await createUser();
    const { org, workspace } = await createOrg(other);
    const { adAccount } = await createConnection(org.id, { workspaceId: workspace.id, currency: "INR" });
    const c = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: adAccount.platform, externalId: "x", name: "Other client", status: "ACTIVE" } });
    await prisma.metricDaily.create({ data: { date: day("2026-10-20"), level: "CAMPAIGN", entityId: c.id, campaignId: c.id, adAccountId: adAccount.id, platform: adAccount.platform, spend: 99_999 } });
    const mine = await run(a.workspace.id, q({ dims: [{ field: "campaign" }] }));
    expect(JSON.stringify(mine.rows)).not.toContain("Other client");
    expect(mine.totals?.[0]).toBeCloseTo(700, 4);
    // Asking for the other client's campaign by name, as a filter, finds nothing here.
    const probe = await run(a.workspace.id, q({ filters: [{ field: "campaign", op: "in", values: ["Other client"] }] }));
    expect(probe.rows[0]![0]).toBe(0);
  });

  it("treats filter values as data: quotes, wildcards and SQL words match nothing and break nothing", async () => {
    await seedRates();
    const s = await seed();
    for (const v of ["'; DROP TABLE leads; --", "India' OR '1'='1", "%", "_ndia launch"]) {
      const r = await run(s.workspace.id, q({ filters: [{ field: "campaign", op: v.includes("%") || v.startsWith("_") ? "contains" : "eq", values: [v] }] }));
      expect(r.rows[0]![0], v).toBe(0);
    }
    expect(await prisma.organization.count()).toBeGreaterThan(0);
    const some = await run(s.workspace.id, q({ filters: [{ field: "campaign", op: "contains", values: ["india"] }] }));
    expect(some.rows[0]![0]).toBeCloseTo(200, 4);
  });

  it("refuses unknown fields, impossible combinations and over-wide ranges with a plain message", async () => {
    const s = await seed();
    await expect(run(s.workspace.id, q({ dims: [{ field: "nope" }] }))).rejects.toThrow(StudioError);
    await expect(run(s.workspace.id, q({ metrics: ["roas; select 1"] }))).rejects.toThrow(/isn't a measure/);
    await expect(run(s.workspace.id, q({ dims: [{ field: "campaign", grain: "week" }] }))).rejects.toThrow(/can't be grouped/);
    await expect(runStudioQuery(s.workspace.id, { query: q(), range: { from: "2020-01-01", to: "2026-10-25" } })).rejects.toMatchObject({ code: "too_wide" });
  });
});

describe("leads and lead ROI", () => {
  it("buckets leads by the workspace's local day and counts the funnel stages", async () => {
    const s = await seed();
    const ws = { id: s.workspace.id, orgId: s.org.id };
    // 19:00 UTC on the 20th is 00:30 on the 21st in Kolkata.
    await lead(ws, { createdTime: new Date("2026-10-20T19:00:00Z"), status: "WON", value: 5000, platform: null });
    await lead(ws, { createdTime: new Date("2026-10-20T08:00:00Z"), status: "QUALIFIED", platform: "META", campaignName: "Diwali" });
    await lead(ws, { createdTime: new Date("2026-10-22T08:00:00Z"), status: "CONTACTED", firstContactedAt: new Date("2026-10-22T08:30:00Z") });
    await lead(ws, { createdTime: new Date("2026-10-22T08:00:00Z"), status: "NEW" });
    await lead(ws, { createdTime: new Date("2026-10-22T09:00:00Z"), status: "NEW", quality: "SPAM" });
    await lead(ws, { createdTime: new Date("2026-10-22T09:00:00Z"), status: "NEW", isPartial: true });
    await lead(ws, { createdTime: new Date("2026-10-26T08:00:00Z"), status: "NEW" }); // outside the range

    const byDay = await run(s.workspace.id, q({ source: "leads", dims: [{ field: "date" }], metrics: ["leads"] }));
    expect(byDay.rows).toEqual([["2026-10-20", 1], ["2026-10-21", 1], ["2026-10-22", 2]]);

    const funnel = await run(s.workspace.id, q({ source: "leads", metrics: ["leads", "contacted", "qualified", "won", "winRate", "medianMinutesToContact", "wonValue"] }));
    expect(funnel.rows[0]).toEqual([4, 3, 2, 1, 0.25, 30, 5000]);

    const byPlatform = await run(s.workspace.id, q({ source: "leads", dims: [{ field: "platform" }], metrics: ["leads"] }));
    expect(Object.fromEntries(byPlatform.rows.map((r) => [r[0], r[1]]))).toEqual({ CRM: 3, META: 1 });
  });

  it("joins spend and leads per day and campaign, with true ROAS and cost per won", async () => {
    await seedRates();
    const s = await seed();
    const ws = { id: s.workspace.id, orgId: s.org.id };
    await lead(ws, { createdTime: new Date("2026-10-20T06:00:00Z"), status: "WON", value: 400, campaignId: s.usdCampaign.id, platform: "GOOGLE" });
    await lead(ws, { createdTime: new Date("2026-10-21T06:00:00Z"), status: "NEW", campaignId: s.usdCampaign.id, platform: "GOOGLE" });
    await lead(ws, { createdTime: new Date("2026-10-21T06:00:00Z"), status: "NEW", campaignName: "Walk-ins" }); // a lead with no campaign record
    const r = await run(s.workspace.id, q({ source: "lead_roi", dims: [{ field: "campaign" }], metrics: ["spend", "leads", "won", "revenue", "cpl", "costPerWon", "trueRoas"] }));
    const byName = Object.fromEntries(r.rows.map((row) => [row[0], row.slice(1)]));
    expect(byName["US search"]).toEqual([500, 2, 1, 400, 250, 500, 0.8]);
    expect(byName["Walk-ins"]).toEqual([0, 1, 0, 0, 0, null, null]);
    expect((byName["India launch"]![0] as number)).toBeCloseTo(200, 4);
    expect(r.totals?.[0]).toBeCloseTo(700, 4);
  });
});
