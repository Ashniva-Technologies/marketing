/** Each person's own metric cards on the Overview, per platform. */
import { beforeEach, describe, expect, it } from "vitest";
import { as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}/overview/layout`;
  return { owner, made, base, api: await as(owner) };
}

describe("overview layout", () => {
  it("starts on the default set, then keeps what the user saves for that platform only", async () => {
    const { api, base } = await setup();
    const d = await api.get(`${base}?scope=GOOGLE`);
    expect(d.status).toBe(200);
    expect(d.body.custom).toBe(false);
    expect(d.body.cards).toContain("spend");

    const put = await api.put(`${base}?scope=GOOGLE`).send({ cards: ["clicks", "impressions", "cpc", "spend"], graph: ["clicks"] });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ scope: "GOOGLE", cards: ["clicks", "impressions", "cpc", "spend"], graph: ["clicks"], custom: true });

    expect((await api.get(`${base}?scope=GOOGLE`)).body.cards).toEqual(["clicks", "impressions", "cpc", "spend"]);
    // Meta and the all-platforms page are untouched.
    expect((await api.get(`${base}?scope=META`)).body.custom).toBe(false);
    expect((await api.get(base)).body.custom).toBe(false);
  });

  it("drops repeats and refuses an empty set or an unknown platform", async () => {
    const { api, base } = await setup();
    const r = await api.put(`${base}?scope=META`).send({ cards: ["spend", "spend", "ctr"], graph: [] });
    expect(r.body.cards).toEqual(["spend", "ctr"]);
    expect((await api.put(`${base}?scope=META`).send({ cards: [], graph: [] })).status).toBe(400);
    expect((await api.put(`${base}?scope=META`).send({ cards: ["bogus"], graph: [] })).status).toBe(422);
    expect((await api.get(`${base}?scope=NOPE`)).status).toBe(422);
  });

  it("goes back to the default on reset, and is private to each person", async () => {
    const { api, base, made } = await setup();
    await api.put(`${base}?scope=GOOGLE`).send({ cards: ["spend"], graph: ["spend"] });
    const teammate = await createUser();
    await addMember(made.org.id, teammate, "ANALYST", [made.workspace.id]);
    const other = await as(teammate);
    expect((await other.get(`${base}?scope=GOOGLE`)).body.custom).toBe(false);

    const reset = await api.delete(`${base}?scope=GOOGLE`);
    expect(reset.body.custom).toBe(false);
    expect((await api.get(`${base}?scope=GOOGLE`)).body.custom).toBe(false);
  });
});

describe("overview Google counters", () => {
  it("sums interactions, all conversions and calls, and ignores days synced before they were stored", async () => {
    const { api, made, base } = await setup();
    const { createConnection } = await import("../helpers/factories");
    const { prisma } = await import("../helpers/db");
    const { adAccount: acct } = await createConnection(made.org.id, { platform: "GOOGLE", workspaceId: made.workspace.id });
    const campaign = await prisma.campaign.create({ data: { adAccountId: acct.id, platform: "GOOGLE", externalId: "c1", name: "Search", status: "ACTIVE" } });
    const row = (date: string, extra: { interactions?: number; allConversions?: number; phoneCalls?: number }) =>
      prisma.metricDaily.create({
        data: { date: new Date(`${date}T00:00:00Z`), level: "CAMPAIGN", entityId: campaign.id, campaignId: campaign.id, adAccountId: acct.id, platform: "GOOGLE", impressions: 1000, clicks: 100, spend: 50, conversions: 10, ...extra },
      });
    await row("2026-10-20", { interactions: 120, allConversions: 14, phoneCalls: 2 });
    await row("2026-10-21", { interactions: 80, allConversions: 6, phoneCalls: 1 });
    await row("2026-10-19", {}); // synced before the counters existed
    const ov = `/api/workspaces/${made.workspace.id}/overview?from=2026-10-19&to=2026-10-21&platform=GOOGLE&compare=previous`;
    const r = await api.get(ov);
    expect(r.status).toBe(200);
    expect(r.body.extras.totals).toMatchObject({ interactions: 200, allConversions: 20, phoneCalls: 3, impCovered: 2000, convCovered: 20 });
    expect(r.body.timeseries.find((p: { date: string }) => p.date === "2026-10-19").extra.interactions).toBeNull();
    // Without a Google account in the filter there is nothing extra to send.
    const meta = await api.get(`/api/workspaces/${made.workspace.id}/overview?from=2026-10-19&to=2026-10-21&platform=META&compare=previous`);
    expect(meta.body.extras).toBeNull();
    void base;

    // Per conversion action and category, asked for by key; and the picker's list.
    const day = (d: string) => new Date(`${d}T00:00:00Z`);
    await prisma.conversionActionDaily.createMany({
      data: [
        { adAccountId: acct.id, date: day("2026-10-20"), actionId: "555", actionName: "Phone Call Click", category: "PHONE_CALL_LEAD", conversions: 4, conversionValue: 40 },
        { adAccountId: acct.id, date: day("2026-10-21"), actionId: "555", actionName: "Phone Call Click", category: "PHONE_CALL_LEAD", conversions: 2, conversionValue: 20 },
        { adAccountId: acct.id, date: day("2026-10-21"), actionId: "777", actionName: "Form", category: "SUBMIT_LEAD_FORM", conversions: 5, conversionValue: 0 },
      ],
    });
    const dyn = await api.get(`${ov}&cards=conv:action:555,convValue:category:PHONE_CALL_LEAD,conv:category:SUBMIT_LEAD_FORM`);
    expect(dyn.body.extras.totals.dyn).toEqual({ "conv:action:555": 6, "convValue:category:PHONE_CALL_LEAD": 60, "conv:category:SUBMIT_LEAD_FORM": 5 });
    expect(dyn.body.timeseries.find((p: { date: string }) => p.date === "2026-10-21").extra.dyn["conv:action:555"]).toBe(2);
    const cat = await api.get(`/api/workspaces/${made.workspace.id}/overview/catalog?scope=GOOGLE`);
    expect(cat.body.actions.map((a: { id: string }) => a.id).sort()).toEqual(["555", "777"]);
    expect(cat.body.categories.map((c: { label: string }) => c.label)).toEqual(["Phone call leads", "Submit lead forms"]);
    // Saved cards may hold these keys on Google only.
    expect((await api.put(`${base}?scope=GOOGLE`).send({ cards: ["conv:action:555"], graph: [] })).body.cards).toEqual(["conv:action:555"]);
    expect((await api.put(`${base}?scope=META`).send({ cards: ["spend", "conv:action:555"], graph: [] })).body.cards).toEqual(["spend"]);
    expect((await api.get(`/api/workspaces/${made.workspace.id}/overview/catalog?scope=META`)).body).toEqual({ actions: [], categories: [] });
  });
});

describe("overview Meta counters", () => {
  it("sums link clicks, purchases and leads, and takes cost shares only from days that have them", async () => {
    const { api, made } = await setup();
    const { createConnection } = await import("../helpers/factories");
    const { prisma } = await import("../helpers/db");
    const { adAccount: acct } = await createConnection(made.org.id, { platform: "META", workspaceId: made.workspace.id });
    const campaign = await prisma.campaign.create({ data: { adAccountId: acct.id, platform: "META", externalId: "m1", name: "Reach", status: "ACTIVE" } });
    const row = (date: string, extra: object) =>
      prisma.metricDaily.create({
        data: { date: new Date(`${date}T00:00:00Z`), level: "CAMPAIGN", entityId: campaign.id, campaignId: campaign.id, adAccountId: acct.id, platform: "META", impressions: 1000, clicks: 100, spend: 50, ...extra },
      });
    await row("2026-10-19", {}); // before the counters existed
    await row("2026-10-20", { linkClicks: 40, landingPageViews: 30, purchases: 3, leads: 1, postEngagement: 200 });
    await row("2026-10-21", { linkClicks: 60, landingPageViews: 50, purchases: 2, leads: 4, postEngagement: 100 });
    const r = await api.get(`/api/workspaces/${made.workspace.id}/overview?from=2026-10-19&to=2026-10-21&platform=META&compare=previous`);
    expect(r.status).toBe(200);
    expect(r.body.extras.totals).toMatchObject({ linkClicks: 100, landingPageViews: 80, purchases: 5, leads: 5, postEngagement: 300, metaImpCovered: 2000, metaSpendCovered: 100, metaSpendAll: 150 });
    expect(r.body.timeseries.find((p: { date: string }) => p.date === "2026-10-19").extra.linkClicks).toBeNull();
  });
});

describe("overview counters in extra", () => {
  it("sums a platform's counters by name, with the days that have them for ratios", async () => {
    const { api, made } = await setup();
    const { createConnection } = await import("../helpers/factories");
    const { prisma } = await import("../helpers/db");
    const { adAccount: acct } = await createConnection(made.org.id, { platform: "LINKEDIN", workspaceId: made.workspace.id });
    const campaign = await prisma.campaign.create({ data: { adAccountId: acct.id, platform: "LINKEDIN", externalId: "l1", name: "Leads", status: "ACTIVE" } });
    const row = (date: string, extra: object | null) =>
      prisma.metricDaily.create({
        data: { date: new Date(`${date}T00:00:00Z`), level: "CAMPAIGN", entityId: campaign.id, campaignId: campaign.id, adAccountId: acct.id, platform: "LINKEDIN", impressions: 1000, clicks: 50, spend: 100, ...(extra ? { extra: extra as never } : {}) },
      });
    await row("2026-10-19", null);
    await row("2026-10-20", { leads: 4, engagements: 60 });
    await row("2026-10-21", { leads: 6, engagements: 40 });
    const r = await api.get(`/api/workspaces/${made.workspace.id}/overview?from=2026-10-19&to=2026-10-21&platform=LINKEDIN&compare=previous`);
    expect(r.status).toBe(200);
    expect(r.body.extras.totals.counters).toEqual({ leads: 10, engagements: 100 });
    expect(r.body.extras.totals.cov).toMatchObject({ imp: 2000, clicks: 100, spendCov: 200, spendAll: 300 });
    expect(r.body.timeseries.find((p: { date: string }) => p.date === "2026-10-20").extra.counters).toEqual({ leads: 4, engagements: 60 });
  });
});
