/**
 * Profit margin, the "what to do today" list, and cost per qualified lead, through the real API.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, resetDb } from "../../helpers/db";
import { createConnection, seedTeam, signedIn, type Team } from "./_support";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

let t: Team;
beforeAll(async () => {
  await resetDb();
  t = await seedTeam();
}, 180_000);

const ws = () => `/api/workspaces/${t.workspace.id}`;
const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

describe("profit margin", () => {
  it("starts empty, is saved by someone who manages the workspace, and can be cleared", async () => {
    const owner = await signedIn(t.owner);
    expect((await owner.get(`${ws()}/profit-settings`)).body).toEqual({ marginPct: null });
    expect((await owner.put(`${ws()}/profit-settings`).send({ marginPct: 40 })).body).toEqual({ marginPct: 40 });
    expect((await owner.get(`${ws()}/profit-settings`)).body).toEqual({ marginPct: 40 });
    expect((await owner.put(`${ws()}/profit-settings`).send({ marginPct: null })).body).toEqual({ marginPct: null });
  });

  it("refuses a margin outside 1 to 100, and people who can't manage the workspace", async () => {
    const owner = await signedIn(t.owner);
    expect((await owner.put(`${ws()}/profit-settings`).send({ marginPct: 0 })).status).toBe(422);
    expect((await owner.put(`${ws()}/profit-settings`).send({ marginPct: 150 })).status).toBe(422);
    const analyst = await signedIn(t.users.ANALYST);
    expect((await analyst.get(`${ws()}/profit-settings`)).status).toBe(200);
    expect((await analyst.put(`${ws()}/profit-settings`).send({ marginPct: 30 })).status).toBe(403);
  });
});

describe("what to do today", () => {
  it("names a campaign that spent for days with no conversion, and one losing money against the margin", async () => {
    const { adAccount } = await createConnection(t.org.id, { workspaceId: t.workspace.id });
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    const mk = async (name: string, rows: { ago: number; spend: number; conversions: number; value: number }[]) => {
      const c = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: `td-${name}`, name, status: "ACTIVE" } });
      for (const r of rows) {
        await prisma.metricDaily.create({ data: { date: new Date(`${day(r.ago)}T00:00:00Z`), level: "CAMPAIGN", entityId: c.id, adAccountId: adAccount.id, campaignId: c.id, platform: "META", spend: r.spend, conversions: r.conversions, conversionValue: r.value, impressions: 1000, clicks: 40 } });
      }
      return c;
    };
    // Converted last week, then three dry days with spend.
    const stuck = await mk("Stuck", [{ ago: 6, spend: 800, conversions: 4, value: 4000 }, { ago: 2, spend: 700, conversions: 0, value: 0 }, { ago: 1, spend: 700, conversions: 0, value: 0 }, { ago: 0, spend: 700, conversions: 0, value: 0 }]);
    // Steady 2× ROAS: fine at 1×, below break-even once a 40% margin (2.5×) is set.
    const thin = await mk("Thin", [{ ago: 5, spend: 3000, conversions: 6, value: 6000 }, { ago: 3, spend: 3000, conversions: 6, value: 6000 }, { ago: 2, spend: 100, conversions: 1, value: 200 }]);

    const owner = await signedIn(t.owner);
    const before = (await owner.get(`${ws()}/today`)).body;
    expect(before.running).toBeGreaterThanOrEqual(2);
    expect(before.items.map((i: { id: string }) => i.id)).toContain(`no_conversions:${stuck.id}`);
    expect(before.items.map((i: { id: string }) => i.id)).not.toContain(`losing_money:${thin.id}`);

    await owner.put(`${ws()}/profit-settings`).send({ marginPct: 40 });
    const after = (await owner.get(`${ws()}/today`)).body;
    const loser = after.items.find((i: { id: string }) => i.id === `losing_money:${thin.id}`);
    expect(loser).toMatchObject({ kind: "losing_money", canPause: true, campaignId: thin.id });
    expect(loser.detail).toContain("40% margin");

    // The one-click pause is the ordinary campaign status route; the campaign then leaves the list.
    expect((await owner.patch(`${ws()}/campaigns/${stuck.id}/status`).send({ status: "PAUSED" })).status).toBe(200);
    const paused = (await owner.get(`${ws()}/today`)).body;
    expect(paused.items.map((i: { id: string }) => i.id)).not.toContain(`no_conversions:${stuck.id}`);
  });
});

describe("cost per qualified lead", () => {
  it("shares the ad's spend across its leads and divides it by the ones marked Qualified or Won", async () => {
    const { connection, adAccount } = await createConnection(t.org.id, { workspaceId: t.workspace.id });
    const campaign = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "lq-c", name: "Lead gen", status: "ACTIVE" } });
    const group = await prisma.adGroup.create({ data: { adAccountId: adAccount.id, campaignId: campaign.id, externalId: "lq-g", name: "Set", status: "ACTIVE" } });
    const ad = await prisma.ad.create({ data: { adAccountId: adAccount.id, campaignId: campaign.id, adGroupId: group.id, externalId: "lq-a", name: "Ad", status: "ACTIVE" } });
    const today = todayIst();
    await prisma.metricDaily.create({ data: { date: new Date(`${today}T00:00:00Z`), level: "AD", entityId: ad.id, adAccountId: adAccount.id, campaignId: campaign.id, platform: "META", spend: 1000, impressions: 1000, clicks: 50 } });
    const statuses = ["QUALIFIED", "WON", "NEW", "LOST"] as const;
    for (const [i, status] of statuses.entries()) {
      await prisma.lead.create({
        data: { orgId: t.org.id, workspaceId: t.workspace.id, connectionId: connection.id, platform: "META", externalId: `lq-${i}`, campaignId: campaign.id, campaignName: campaign.name, adId: ad.id, fields: {}, createdTime: new Date(), status },
      });
    }

    const owner = await signedIn(t.owner);
    const body = (await owner.get(`${ws()}/leads?from=${today}&to=${today}&platform=META`)).body;
    expect(body.summary).toMatchObject({ qualified: 2 });
    expect(body.summary.costPerQualified).toBeCloseTo(500, 5); // ₹1,000 across 4 leads, 2 of them worth following up
    expect(body.byCampaign.find((c: { name: string }) => c.name === "Lead gen")).toMatchObject({ count: 4, qualified: 2 });
    expect(body.byCampaign.find((c: { name: string }) => c.name === "Lead gen").costPerQualified).toBeCloseTo(500, 5);
  });
});
