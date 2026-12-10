/**
 * Looker Studio datasets on the Developer API: read-only, key-scoped, cursor-paged campaign_daily, leads
 * (no contact details unless asked), site_daily and lead_roi.
 */
import { sha256 } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const day = (d: string) => new Date(`${d}T00:00:00Z`);

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  await prisma.workspace.update({ where: { id: made.workspace.id }, data: { timezone: "UTC", currency: "INR" } });
  const secret = `ak_live_${"l".repeat(40)}${Math.random().toString(36).slice(2, 8)}`;
  await prisma.apiKey.create({ data: { orgId: made.org.id, name: "Looker", prefix: secret.slice(0, 12), keyHash: sha256(secret) } });
  const http = await anon();
  const get = (path: string, query: Record<string, string | number> = {}) => http.get(`/api/v1/workspaces/${made.workspace.id}/looker/${path}`).query(query).set("Authorization", `Bearer ${secret}`);
  const { connection, adAccount } = await createConnection(made.org.id, { platform: "META", workspaceId: made.workspace.id });
  const campaign = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c-1", name: "Diwali Sale", status: "ACTIVE" } });
  for (const [d, spend] of [["2026-10-01", 100], ["2026-10-02", 200], ["2026-10-03", 300]] as const) {
    await prisma.metricDaily.create({ data: { date: day(d), level: "CAMPAIGN", entityId: campaign.id, adAccountId: adAccount.id, campaignId: campaign.id, platform: "META", spend, impressions: 1000, clicks: 10, conversions: 2, conversionValue: 500 } });
  }
  const lead = (data: Record<string, unknown>) =>
    prisma.lead.create({ data: { orgId: made.org.id, workspaceId: made.workspace.id, connectionId: connection.id, platform: "META", externalId: `l-${Math.random()}`, fields: {}, campaignId: campaign.id, campaignName: "Diwali Sale", ...data } as never });
  return { owner, ...made, secret, get, campaign, adAccount, lead };
}

describe("Looker Studio datasets", () => {
  it("campaign_daily pages through rows with a cursor", async () => {
    const s = await setup();
    const p1 = await s.get("campaign_daily", { from: "2026-10-01", to: "2026-10-03", page_size: 2 });
    expect(p1.status).toBe(200);
    expect(p1.body.data).toHaveLength(2);
    expect(p1.body.data[0]).toMatchObject({ date: "2026-10-01", platform: "META", campaign_id: s.campaign.id, campaign_name: "Diwali Sale", campaign_external_id: "c-1", spend: 100, impressions: 1000, clicks: 10, conversions: 2, conversion_value: 500, currency: "INR" });
    expect(p1.body.next_cursor).toBeTruthy();
    const p2 = await s.get("campaign_daily", { from: "2026-10-01", to: "2026-10-03", page_size: 2, cursor: p1.body.next_cursor });
    expect(p2.body.data.map((r: { date: string }) => r.date)).toEqual(["2026-10-03"]);
    expect(p2.body.next_cursor).toBeNull();
  });

  it("leads leave out contact details unless include_pii=true", async () => {
    const s = await setup();
    await s.lead({ name: "Riya", email: "riya@example.com", phone: "+919876543210", createdTime: new Date("2026-10-02T10:00:00Z"), status: "WON", value: 5000 });
    const plain = await s.get("leads", { from: "2026-10-01", to: "2026-10-03" });
    expect(plain.status).toBe(200);
    expect(plain.body.data[0]).toMatchObject({ date: "2026-10-02", platform: "META", campaign_name: "Diwali Sale", status: "WON", value: 5000 });
    expect(plain.body.data[0]).not.toHaveProperty("email");
    expect(JSON.stringify(plain.body)).not.toContain("riya");
    const pii = await s.get("leads", { from: "2026-10-01", to: "2026-10-03", include_pii: "true" });
    expect(pii.body.data[0]).toMatchObject({ name: "Riya", email: "riya@example.com", phone: "+919876543210" });
  });

  it("site_daily counts page views, sessions and visitors per day and tags", async () => {
    const s = await setup();
    const prop = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Site", domain: "shop.example", publicKey: `pk_${Date.now()}` } });
    const ev = (visitorId: string, sessionId: string, type: string, at: string) =>
      prisma.siteEvent.create({ data: { propertyId: prop.id, visitorId, sessionId, type, channel: "paid", utmSource: "facebook", utmMedium: "paid_social", utmCampaign: "diwali", createdAt: new Date(at) } });
    await ev("v1", "s1", "pageview", "2026-10-01T10:00:00Z");
    await ev("v1", "s1", "pageview", "2026-10-01T10:01:00Z");
    await ev("v1", "s1", "event", "2026-10-01T10:02:00Z");
    await ev("v2", "s2", "pageview", "2026-10-01T11:00:00Z");
    await ev("v2", "s3", "pageview", "2026-10-02T11:00:00Z");
    const res = await s.get("site_daily", { from: "2026-10-01", to: "2026-10-02" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { date: "2026-10-01", site_id: prop.id, site_name: "Site", site_domain: "shop.example", channel: "paid", utm_source: "facebook", utm_medium: "paid_social", utm_campaign: "diwali", pageviews: 3, events: 1, sessions: 2, visitors: 2 },
      { date: "2026-10-02", site_id: prop.id, site_name: "Site", site_domain: "shop.example", channel: "paid", utm_source: "facebook", utm_medium: "paid_social", utm_campaign: "diwali", pageviews: 1, events: 0, sessions: 1, visitors: 1 },
    ]);
  });

  it("lead_roi gives spend, leads, won and revenue per campaign", async () => {
    const s = await setup();
    await s.lead({ createdTime: new Date("2026-10-01T10:00:00Z"), status: "WON", value: 1200 });
    await s.lead({ createdTime: new Date("2026-10-01T11:00:00Z"), status: "QUALIFIED" });
    await s.lead({ createdTime: new Date("2026-10-01T12:00:00Z"), status: "NEW", quality: "SPAM" });
    const res = await s.get("lead_roi", { from: "2026-10-01", to: "2026-10-03" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ campaign_id: s.campaign.id, campaign_name: "Diwali Sale", platform: "META", spend: 600, leads: 2, qualified: 2, won: 1, revenue: 1200, cost_per_lead: 300, cost_per_won: 600, roas: 2, currency: "INR" }),
    ]);
  });

  it("is key-scoped, validated and read-only", async () => {
    const s = await setup();
    const other = await setup();
    const res = await (await anon()).get(`/api/v1/workspaces/${s.workspace.id}/looker/campaign_daily`).query({ from: "2026-10-01", to: "2026-10-02" }).set("Authorization", `Bearer ${other.secret}`);
    expect(res.status).toBe(404);
    expect((await (await anon()).get(`/api/v1/workspaces/${s.workspace.id}/looker/leads`).query({ from: "2026-10-01", to: "2026-10-02" })).status).toBe(401);
    expect((await s.get("leads", { from: "2026-10-05", to: "2026-10-01" })).status).toBe(422);
    expect((await s.get("leads", { from: "2026-10-01", to: "2026-10-02", page_size: 99999 })).status).toBe(422);
    expect((await (await anon()).post(`/api/v1/workspaces/${s.workspace.id}/looker/leads`).set("Authorization", `Bearer ${s.secret}`)).status).toBe(404);
  });
});
