/**
 * Shopify orders → LTV and true ROAS: signed webhooks (orders, refunds, privacy), attribution (ad tags, click ids,
 * discount codes, the same person on the tracked site), first orders, the report and cohorts, opt-in Purchase
 * conversions, and the sample store.
 */
import { createHmac } from "node:crypto";
import { ensureShopifyStore, resetConnectors, sha256, syncShopifyStore } from "@ashniva/core";
import { DEFAULT_CONVERSION_MAPPINGS } from "@ashniva/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createConnection, createOrg, createUser } from "../helpers/factories";

const SECRET = "shpss_integration_secret";
const SHOP = "festive.myshopify.com";

beforeAll(() => {
  process.env.SHOPIFY_CLIENT_ID = "shp-client";
  process.env.SHOPIFY_CLIENT_SECRET = SECRET;
  resetConnectors();
});
afterAll(() => {
  delete process.env.SHOPIFY_CLIENT_ID;
  delete process.env.SHOPIFY_CLIENT_SECRET;
  resetConnectors();
});
beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const DAY = 86_400_000;
const NOW = Date.now();
const iso = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();
const isoDay = (daysAgo: number) => iso(daysAgo).slice(0, 10);

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  await prisma.workspace.update({ where: { id: made.workspace.id }, data: { timezone: "UTC", currency: "INR" } });
  const meta = await createConnection(made.org.id, { platform: "META", workspaceId: made.workspace.id });
  const google = await createConnection(made.org.id, { platform: "GOOGLE", workspaceId: made.workspace.id });
  const shop = await createConnection(made.org.id, { platform: "SHOPIFY", mode: "LIVE", workspaceId: made.workspace.id });
  await prisma.adAccount.update({ where: { id: shop.adAccount.id }, data: { externalId: SHOP, meta: { shop: SHOP } } });
  const store = await ensureShopifyStore({ id: shop.adAccount.id, externalId: SHOP, meta: { shop: SHOP } });
  const campaign = async (adAccountId: string, platform: "META" | "GOOGLE", externalId: string, name: string, spend: number, daysAgo = 100) => {
    const c = await prisma.campaign.create({ data: { adAccountId, platform, externalId, name, status: "ACTIVE" } });
    if (spend) await prisma.metricDaily.create({ data: { date: new Date(`${isoDay(daysAgo)}T00:00:00Z`), level: "CAMPAIGN", entityId: c.id, adAccountId, campaignId: c.id, platform, spend } });
    return c;
  };
  const diwali = await campaign(meta.adAccount.id, "META", "120001", "Diwali Sale", 1000);
  const brand = await campaign(google.adAccount.id, "GOOGLE", "987", "Search Brand", 500);
  const base = `/api/workspaces/${made.workspace.id}`;
  return { owner, ...made, meta, google, shop, store, diwali, brand, base };
}

const sign = (raw: string, secret = SECRET) => createHmac("sha256", secret).update(raw).digest("base64");

async function webhook(topic: string, body: unknown, opts: { id?: string; secret?: string; shop?: string } = {}) {
  const raw = JSON.stringify(body);
  return (await anon())
    .post("/api/webhooks/shopify")
    .set("Content-Type", "application/json")
    .set("X-Shopify-Topic", topic)
    .set("X-Shopify-Shop-Domain", opts.shop ?? SHOP)
    .set("X-Shopify-Webhook-Id", opts.id ?? `wh-${Math.random()}`)
    .set("X-Shopify-Hmac-Sha256", sign(raw, opts.secret))
    .send(raw);
}

let orderNo = 1000;
const order = (over: Record<string, unknown> = {}) => {
  const id = ++orderNo;
  return {
    id,
    name: `#${id}`,
    email: "asha@example.com",
    customer: { id: 501 },
    created_at: iso(100),
    processed_at: iso(100),
    updated_at: iso(100),
    currency: "INR",
    total_price: "2000.00",
    financial_status: "paid",
    test: false,
    landing_site: "/?utm_source=facebook&utm_medium=paid_social&utm_campaign=diwali_sale&utm_id=120001",
    referring_site: null,
    discount_codes: [],
    refunds: [],
    ...over,
  };
};

describe("Shopify webhooks", () => {
  it("rejects a bad signature and applies a signed order once", async () => {
    const s = await setup();
    const o = order();
    expect((await webhook("orders/create", o, { secret: "wrong" })).status).toBe(401);
    expect(await prisma.shopifyOrder.count()).toBe(0);

    const first = await webhook("orders/create", o, { id: "wh-1" });
    expect(first.status).toBe(200);
    expect(first.body.outcome).toBe("applied");
    expect((await webhook("orders/create", o, { id: "wh-1" })).body.outcome).toBe("duplicate");

    const saved = await prisma.shopifyOrder.findFirstOrThrow({ where: { storeId: s.store.id } });
    expect(saved).toMatchObject({
      externalId: String(o.id),
      customerKey: "c:501",
      emailHash: sha256("asha@example.com"),
      platform: "META",
      campaignId: s.diwali.id,
      attributedBy: "utm",
      channel: "META",
      isFirstOrder: true,
      utmCampaign: "diwali_sale",
    });
    expect(Number(saved.totalPrice)).toBe(2000);
  });

  it("answers 200 for an unknown shop and ignores other topics", async () => {
    await setup();
    expect((await webhook("orders/create", order(), { shop: "other.myshopify.com" })).body.outcome).toBe("unknown_shop");
    expect((await webhook("products/update", { id: 1 })).body.outcome).toBe("ignored");
  });

  it("refunds reduce the order (once per refund) and a stale update never overwrites a newer one", async () => {
    const s = await setup();
    const o = order({ updated_at: iso(99) });
    await webhook("orders/create", o);
    const refund = { id: 77, order_id: o.id, created_at: iso(98), transactions: [{ kind: "refund", status: "success", amount: "500.00" }] };
    expect((await webhook("refunds/create", refund)).status).toBe(200);
    await webhook("refunds/create", refund, { id: "another-delivery-same-refund" });
    let saved = await prisma.shopifyOrder.findFirstOrThrow({ where: { storeId: s.store.id } });
    expect(Number(saved.refundedAmount)).toBe(500);

    // An older copy of the order arrives late: ignored.
    await webhook("orders/updated", { ...o, updated_at: iso(101), total_price: "1.00" });
    saved = await prisma.shopifyOrder.findFirstOrThrow({ where: { storeId: s.store.id } });
    expect(Number(saved.totalPrice)).toBe(2000);
  });

  it("an earlier order arriving later becomes the customer's first", async () => {
    const s = await setup();
    const later = order({ created_at: iso(50), processed_at: iso(50), updated_at: iso(50) });
    await webhook("orders/create", later);
    const earlier = order({ created_at: iso(80), processed_at: iso(80), updated_at: iso(80), landing_site: "/" });
    await webhook("orders/create", earlier);
    const rows = await prisma.shopifyOrder.findMany({ where: { storeId: s.store.id }, orderBy: { orderedAt: "asc" } });
    expect(rows.map((r) => [r.externalId, r.isFirstOrder])).toEqual([[String(earlier.id), true], [String(later.id), false]]);
    // Cancelled and test orders never count as first.
    await webhook("orders/updated", { ...earlier, updated_at: iso(1), cancelled_at: iso(1) });
    const after = await prisma.shopifyOrder.findMany({ where: { storeId: s.store.id }, orderBy: { orderedAt: "asc" } });
    expect(after.map((r) => r.isFirstOrder)).toEqual([false, true]);
  });

  it("customers/redact forgets the person; shop/redact removes the store's orders", async () => {
    const s = await setup();
    await webhook("orders/create", order());
    await webhook("customers/redact", { shop_domain: SHOP, customer: { id: 501, email: "asha@example.com" } });
    const o = await prisma.shopifyOrder.findFirstOrThrow({ where: { storeId: s.store.id } });
    expect(o.emailHash).toBeNull();
    expect(o.customerKey).toBeNull();
    await webhook("shop/redact", { shop_domain: SHOP });
    expect(await prisma.shopifyOrder.count()).toBe(0);
  });
});

describe("attribution", () => {
  it("credits click ids via the tracked site, discount codes, and the same person's ad visit", async () => {
    const s = await setup();
    const prop = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Shop", domain: "shop.example", publicKey: `pk_${Date.now()}` } });
    // The Google click landed on the site with the brand campaign's tags.
    await prisma.siteEvent.create({ data: { propertyId: prop.id, visitorId: "v1", sessionId: "s1", type: "pageview", clickIdType: "gclid", clickId: "G-CLICK", utmCampaign: "987", channel: "paid", createdAt: new Date(NOW - 101 * DAY) } });
    const byClick = order({ landing_site: "/?gclid=G-CLICK", customer: { id: 601 }, email: "c1@example.com" });
    await webhook("orders/create", byClick);

    // A discount code linked to the Diwali campaign.
    const client = await as(s.owner);
    expect((await client.patch(`${s.base}/shopify/stores/${s.store.id}`).send({ discountCampaigns: { festive15: s.diwali.id } })).status).toBe(200);
    expect((await client.patch(`${s.base}/shopify/stores/${s.store.id}`).send({ discountCampaigns: { X: "not-a-campaign" } })).status).toBe(400);
    const byCode = order({ landing_site: "/", customer: { id: 602 }, email: "c2@example.com", discount_codes: [{ code: "FESTIVE15" }] });
    await webhook("orders/create", byCode);

    // The buyer typed their email on the site after arriving from the brand campaign.
    await prisma.siteIdentity.create({ data: { propertyId: prop.id, visitorId: "v9", emailHash: sha256("c3@example.com") } });
    await prisma.siteEvent.create({ data: { propertyId: prop.id, visitorId: "v9", sessionId: "s9", type: "pageview", utmSource: "google", utmMedium: "cpc", utmCampaign: "Search Brand", channel: "paid", createdAt: new Date(NOW - 102 * DAY) } });
    const byIdentity = order({ landing_site: "/", customer: { id: 603 }, email: "C3@Example.com" });
    await webhook("orders/create", byIdentity);

    const organic = order({ landing_site: "/", referring_site: "https://www.google.com/", customer: { id: 604 }, email: "c4@example.com" });
    await webhook("orders/create", organic);

    const rows = Object.fromEntries((await prisma.shopifyOrder.findMany()).map((r) => [r.externalId, r]));
    expect(rows[String(byClick.id)]).toMatchObject({ platform: "GOOGLE", campaignId: s.brand.id, attributedBy: "click_id", clickIdType: "gclid", clickId: "G-CLICK" });
    expect(rows[String(byCode.id)]).toMatchObject({ platform: "META", campaignId: s.diwali.id, attributedBy: "discount_code" });
    expect(rows[String(byIdentity.id)]).toMatchObject({ platform: "GOOGLE", campaignId: s.brand.id, attributedBy: "site_identity" });
    expect(rows[String(organic.id)]).toMatchObject({ platform: null, campaignId: null, attributedBy: null, channel: "organic" });
  });
});

describe("LTV report", () => {
  it("compares first-order ROAS with 30/90/180-day LTV ROAS, nets refunds, and builds cohorts", async () => {
    const s = await setup();
    // Customer A (Diwali): 2000 first, 1000 at +20 days, 3000 at +60 days (500 refunded).
    await webhook("orders/create", order({ customer: { id: 1 }, email: "a@example.com" }));
    await webhook("orders/create", order({ customer: { id: 1 }, email: "a@example.com", created_at: iso(80), processed_at: iso(80), updated_at: iso(80), total_price: "1000.00", landing_site: "/" }));
    const third = order({ customer: { id: 1 }, email: "a@example.com", created_at: iso(40), processed_at: iso(40), updated_at: iso(40), total_price: "3000.00", landing_site: "/" });
    await webhook("orders/create", third);
    await webhook("refunds/create", { id: 1, order_id: third.id, transactions: [{ kind: "refund", status: "success", amount: "500.00" }] });
    // Customer B (Diwali): one order of 1000.
    await webhook("orders/create", order({ customer: { id: 2 }, email: "b@example.com", total_price: "1000.00" }));
    // Customer C (Google brand by utm_campaign id): 500.
    await webhook("orders/create", order({ customer: { id: 3 }, email: "c@example.com", total_price: "500.00", landing_site: "/?utm_source=google&utm_medium=cpc&utm_campaign=987" }));
    // A test order is ignored everywhere.
    await webhook("orders/create", order({ customer: { id: 4 }, email: "t@example.com", test: true, total_price: "99999.00" }));

    const res = await (await as(s.owner)).get(`${s.base}/shopify/ltv`).query({ from: isoDay(110), to: isoDay(90) });
    expect(res.status).toBe(200);
    const body = res.body;
    expect(body.currency).toBe("INR");
    expect(body.stores).toHaveLength(1);
    const diwali = body.byCampaign.find((r: { campaignId: string }) => r.campaignId === s.diwali.id);
    expect(diwali).toMatchObject({ spend: 1000, newCustomers: 2, firstOrderRevenue: 3000, ltv30: 4000, ltv90: 6500, ltv180: 6500, firstOrderRoas: 3, roas30: 4, roas90: 6.5, cac: 500, repeatRate: 0.5, refunded: 500, matured30: 1, matured90: 1 });
    expect(diwali.matured180).toBe(0);
    const brand = body.byCampaign.find((r: { campaignId: string }) => r.campaignId === s.brand.id);
    expect(brand).toMatchObject({ spend: 500, newCustomers: 1, firstOrderRoas: 1, roas180: 1 });
    expect(body.byPlatform.map((r: { platform: string }) => r.platform).sort()).toEqual(["GOOGLE", "META"]);
    expect(body.totals).toMatchObject({ newCustomers: 3, spend: 1500, firstOrderRevenue: 3500 });
    expect(body.attribution).toMatchObject({ utm: 3 });
    // Cohorts: first-order month × channel.
    const metaCohort = body.cohorts.find((c: { channel: string }) => c.channel === "META");
    expect(metaCohort).toMatchObject({ customers: 2, repeatRate: 0.5 });
    expect(metaCohort.revenuePerCustomer[0]).toBeGreaterThan(0);

    expect((await (await as(s.owner)).get(`${s.base}/shopify/ltv`).query({ from: "2026-01-02", to: "2026-01-01" })).status).toBe(422);
  });

  it("is limited to members of the workspace", async () => {
    const s = await setup();
    const stranger = await createUser();
    await createOrg(stranger);
    expect((await (await as(stranger)).get(`${s.base}/shopify/ltv`).query({ from: isoDay(10), to: isoDay(0) })).status).toBe(404);
  });
});

describe("Purchase conversions (opt-in)", () => {
  it("queues a Purchase with value once, skips a pixel twin, and restates Google on refund", async () => {
    const s = await setup();
    const metaDest = await prisma.conversionDestination.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "META", connectionId: s.meta.connection.id, datasetId: "123", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAckAt: new Date() } });
    const googleDest = await prisma.conversionDestination.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "GOOGLE", connectionId: s.google.connection.id, datasetId: "customers/1/conversionActions/2", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAckAt: new Date() } });

    // Off by default: nothing is sent.
    await webhook("orders/create", order({ created_at: iso(2), processed_at: iso(2), updated_at: iso(2) }));
    expect(await prisma.conversionEvent.count()).toBe(0);

    expect((await (await as(s.owner)).patch(`${s.base}/shopify/stores/${s.store.id}`).send({ sendPurchases: true })).status).toBe(200);
    const o = order({ customer: { id: 900 }, email: "buyer@example.com", created_at: iso(1), processed_at: iso(1), updated_at: iso(1), total_price: "1500.00", landing_site: "/?gclid=GCL-1&utm_source=google&utm_campaign=987" });
    // The pixel already sent this order's Purchase to Meta under the order id.
    await prisma.conversionEvent.create({ data: { destinationId: metaDest.id, workspaceId: s.workspace.id, stage: "WON", eventId: String(o.id), eventName: "Purchase", eventTime: new Date(), status: "SENT", matchKeys: [] } });
    await webhook("orders/create", o);
    await webhook("orders/updated", { ...o, updated_at: iso(0.5) });

    const events = await prisma.conversionEvent.findMany({ where: { eventId: String(o.id) } });
    expect(events).toHaveLength(2);
    const google = events.find((e) => e.destinationId === googleDest.id)!;
    expect(google).toMatchObject({ eventName: "Purchase", matchKeys: ["gclid"] });
    expect(google.payload).toMatchObject({ gclid: "GCL-1", custom_data: { value: 1500, currency: "INR" } });

    await webhook("refunds/create", { id: 5, order_id: o.id, transactions: [{ kind: "refund", status: "success", amount: "1500.00" }] });
    const restated = await prisma.conversionEvent.findFirstOrThrow({ where: { eventId: `${o.id}-r1` } });
    expect(restated.payload).toMatchObject({ adjust_order_id: String(o.id), custom_data: { value: 0 } });
  });
});

describe("sample store", () => {
  it("adds a sample store whose generated orders feed the report, and syncs incrementally", async () => {
    const s = await setup();
    const client = await as(s.owner);
    const res = await client.post(`${s.base}/shopify/sample-store`);
    expect(res.status).toBe(201);
    expect(res.body.created).toBeGreaterThan(500);
    const stores = (await client.get(`${s.base}/shopify/stores`)).body.data;
    const sample = stores.find((x: { mode: string }) => x.mode === "DEMO");
    expect(sample).toMatchObject({ shopDomain: "ashniva-retail.myshopify.com", hasOrderAccess: true });
    expect(await prisma.shopifyOrder.count({ where: { storeId: sample.id, campaignId: s.diwali.id } })).toBeGreaterThan(50);

    // A second sync finds nothing new.
    const again = await syncShopifyStore(sample.adAccountId);
    expect(again.created).toBe(0);

    const report = (await client.get(`${s.base}/shopify/ltv`).query({ from: isoDay(200), to: isoDay(0) })).body;
    expect(report.totals.newCustomers).toBeGreaterThan(500);
    expect(report.totals.ltv180).toBeGreaterThanOrEqual(report.totals.firstOrderRevenue);
    expect(report.cohorts.length).toBeGreaterThan(5);
  });
});
