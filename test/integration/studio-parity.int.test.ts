/**
 * Dashboard numbers must agree with the screens and exports they replace: the report engine (in a non-INR workspace with
 * mixed-currency accounts), the Leads inbox, the Lead ROI export and the site export. Seeds are clean (no spam, partial
 * or archived data) because those few definitions differ on purpose.
 */
import { buildExportRows, resetFxMemo, runReport, runStudioQuery } from "@ashniva/core";
import type { Prisma } from "@ashniva/db";
import type { QuerySpec } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma } from "../helpers/db";
import { createConnection, createOrg, createUser } from "../helpers/factories";

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const RANGE = { from: "2026-10-19", to: "2026-10-25" };
const reset = () => prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.exchangeRate.deleteMany()]);
const q = (over: Partial<QuerySpec> = {}): QuerySpec => ({ source: "ads", dims: [], metrics: ["spend"], filters: [], compare: false, ...over });
const run = (workspaceId: string, query: QuerySpec) => runStudioQuery(workspaceId, { query, range: RANGE }, { today: "2026-12-01" });
const sum = (rows: Record<string, unknown>[], k: string) => rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);

async function seed(currency: string, timezone = "Asia/Kolkata") {
  const rows: Prisma.ExchangeRateCreateManyInput[] = [];
  for (const d of ["2026-10-09", "2026-10-16", "2026-10-23"]) {
    rows.push({ date: day(d), base: "EUR", quote: "USD", rate: 1.1 }, { date: day(d), base: "EUR", quote: "INR", rate: d === "2026-10-23" ? 90 : 100 }, { date: day(d), base: "EUR", quote: "EUR", rate: 1 });
  }
  await prisma.exchangeRate.createMany({ data: rows });
  const user = await createUser();
  const { org, workspace } = await createOrg(user);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { currency, timezone } });
  const { adAccount: inr } = await createConnection(org.id, { workspaceId: workspace.id, currency: "INR" });
  const { adAccount: usd } = await createConnection(org.id, { workspaceId: workspace.id, currency: "USD", platform: "GOOGLE" });
  const camp = (a: typeof inr, name: string) => prisma.campaign.create({ data: { adAccountId: a.id, platform: a.platform, externalId: `e-${name}`, name, status: "ACTIVE" } });
  const c1 = await camp(inr, "India");
  const c2 = await camp(usd, "US");
  const metric = (c: typeof c1, date: string, spend: number, conversionValue: number) =>
    prisma.metricDaily.create({ data: { date: day(date), level: "CAMPAIGN", entityId: c.id, campaignId: c.id, adAccountId: c.adAccountId, platform: c.platform, impressions: 1000, clicks: 25, spend, conversionValue, conversions: 2 } });
  await metric(c1, "2026-10-20", 12_345, 30_000);
  await metric(c1, "2026-10-24", 9_000, 0);
  await metric(c2, "2026-10-21", 321.5, 800);
  await metric(c2, "2026-10-25", 77.25, 10);
  return { user, org, workspace, c1, c2 };
}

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

describe("parity with the report engine", () => {
  it.each(["EUR", "USD", "INR"])("ads totals match runReport in a %s workspace with INR and USD accounts", async (currency) => {
    const s = await seed(currency);
    const studio = await run(s.workspace.id, q({ metrics: ["spend", "conversionValue", "roas", "cpc", "ctr"] }));
    const report = await prisma.report.create({
      data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "r", config: { metrics: ["spend", "conversionValue", "roas", "cpc", "ctr"], dimension: "date", platforms: [], datePreset: "7d" } as never },
    });
    const old = await runReport(report, { range: RANGE });
    const t = Object.fromEntries(studio.columns.map((c, i) => [c.key, studio.rows[0]![i]]));
    for (const k of ["spend", "conversionValue", "roas", "cpc", "ctr"] as const) expect(Math.abs((t[k] as number) - old.totals[k]!)).toBeLessThanOrEqual(0.0051); // the report rounds to cents
    expect(studio.fx?.currency ?? currency).toBe(currency);
  });
});

describe("parity with the Lead ROI export", () => {
  it("spend, leads, won and revenue agree with the export, per campaign", async () => {
    const s = await seed("EUR");
    const mk = (over: Partial<Prisma.LeadUncheckedCreateInput> & { createdTime: Date }) =>
      prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `l-${Math.random()}`, fields: {}, ...over } });
    await mk({ createdTime: new Date("2026-10-20T06:00:00Z"), status: "WON", value: 5000, campaignId: s.c1.id, platform: "META" });
    await mk({ createdTime: new Date("2026-10-20T19:00:00Z"), status: "QUALIFIED", campaignId: s.c1.id, platform: "META" });
    await mk({ createdTime: new Date("2026-10-22T06:00:00Z"), status: "NEW", campaignId: s.c2.id, platform: "GOOGLE" });
    await mk({ createdTime: new Date("2026-10-23T06:00:00Z"), status: "WON", value: 40, campaignId: s.c2.id, platform: "GOOGLE" });
    const exp = (await buildExportRows("lead_roi", { workspaceId: s.workspace.id, timezone: "Asia/Kolkata", currency: "EUR", from: RANGE.from, to: RANGE.to, includeContacts: false })) as Record<string, unknown>[];
    const studio = await run(s.workspace.id, q({ source: "lead_roi", dims: [{ field: "campaign" }], metrics: ["spend", "leads", "won", "revenue"] }));
    const byName = Object.fromEntries(studio.rows.map((r) => [r[0], r.slice(1) as number[]]));
    for (const name of ["India", "US"]) {
      const rows = exp.filter((r) => r.campaign_name === name);
      const [spend, leads, won, revenue] = byName[name]!;
      expect(spend).toBeCloseTo(sum(rows, "spend"), 4);
      expect(leads).toBe(sum(rows, "leads"));
      expect(won).toBe(sum(rows, "won"));
      expect(revenue).toBeCloseTo(sum(rows, "revenue"), 4);
    }
  });
});

describe("parity with the Leads inbox", () => {
  it("lead count and won count equal the inbox summary for the same range", async () => {
    const s = await seed("USD");
    const mk = (over: Partial<Prisma.LeadUncheckedCreateInput> & { createdTime: Date }) =>
      prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `l-${Math.random()}`, fields: {}, ...over } });
    await mk({ createdTime: new Date("2026-10-19T20:00:00Z"), status: "NEW" }); // 01:30 on the 20th in Kolkata: in range
    await mk({ createdTime: new Date("2026-10-18T20:00:00Z"), status: "NEW" }); // 01:30 on the 19th: in range
    await mk({ createdTime: new Date("2026-10-18T10:00:00Z"), status: "NEW" }); // the 18th: out
    await mk({ createdTime: new Date("2026-10-21T10:00:00Z"), status: "WON", value: 10 });
    await mk({ createdTime: new Date("2026-10-25T20:00:00Z"), status: "WON", value: 10 }); // 01:30 on the 26th: out
    const studio = await run(s.workspace.id, q({ source: "leads", metrics: ["leads", "won"] }));
    const res = await (await as(s.user)).get(`/api/workspaces/${s.workspace.id}/leads?from=${RANGE.from}&to=${RANGE.to}`);
    expect(res.status).toBe(200);
    expect(studio.rows[0]).toEqual([res.body.summary.total, res.body.byStatus.find((x: { status: string }) => x.status === "WON").count]);
    expect(res.body.summary.total).toBe(3);
  });
});

describe("parity with the site export", () => {
  it("sessions, page views, form leads and call taps agree with site_daily", async () => {
    const s = await seed("USD", "UTC");
    const prop = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Main", domain: "example.com", publicKey: "pk_parity" } });
    const ev = (over: Partial<Prisma.SiteEventUncheckedCreateInput>) => prisma.siteEvent.create({ data: { propertyId: prop.id, visitorId: "v1", sessionId: "s1", type: "pageview", path: "/", createdAt: new Date("2026-10-20T08:00:00Z"), ...over } });
    await ev({});
    await ev({ createdAt: new Date("2026-10-20T08:05:00Z"), path: "/a" });
    await ev({ type: "event", name: "form_submit", createdAt: new Date("2026-10-20T08:06:00Z") });
    await ev({ visitorId: "v2", sessionId: "s2", channel: "paid", utmCampaign: "x", createdAt: new Date("2026-10-22T10:00:00Z") });
    await ev({ visitorId: "v2", sessionId: "s2", type: "event", name: "call_click", createdAt: new Date("2026-10-22T10:01:00Z"), channel: "paid" });
    await ev({ visitorId: "v3", sessionId: "s3", createdAt: new Date("2026-10-24T10:00:00Z") });
    const exp = (await buildExportRows("site_daily", { workspaceId: s.workspace.id, timezone: "UTC", currency: "USD", from: RANGE.from, to: RANGE.to, includeContacts: false })) as Record<string, unknown>[];
    const studio = await run(s.workspace.id, q({ source: "website", metrics: ["sessions", "pageviews", "formSubmits", "callTaps"] }));
    expect(studio.rows[0]).toEqual([sum(exp, "sessions"), sum(exp, "pageviews"), sum(exp, "leads"), sum(exp, "calls")]);
    expect(studio.rows[0]).toEqual([3, 4, 1, 1]);
  });
});
