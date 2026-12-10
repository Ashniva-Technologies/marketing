import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ShopifyConnector } from "../../src/shopify";
import { clickIdOf, refundAmountFromWebhook, shopifyOrderFromGraphql, shopifyOrderFromWebhook, utmFromUrl, verifyShopifyWebhook } from "../../src/shopify/orders";
import { generateDemoShopifyOrders } from "../../src/demo/shopify-orders";
import { hits, http, HttpResponse, server, useMswServer } from "../msw/server";
import { auth } from "../msw/fixtures";
import { SHOP, SHOPIFY_SECRET, shopAdmin } from "../msw/handlers/shopify";

useMswServer();

const shopify = () => new ShopifyConnector({ clientId: "shp-client", clientSecret: SHOPIFY_SECRET });
const packed = auth(`${SHOP} shpat_abc`);
const GRAPHQL = `${shopAdmin()}/graphql.json`;

const node = (over: Record<string, unknown> = {}) => ({
  legacyResourceId: "5001",
  name: "#1001",
  email: "Asha@Example.com",
  createdAt: "2026-10-01T10:00:00Z",
  processedAt: "2026-10-01T10:00:05Z",
  updatedAt: "2026-10-02T09:00:00Z",
  cancelledAt: null,
  test: false,
  currencyCode: "INR",
  displayFinancialStatus: "PARTIALLY_REFUNDED",
  sourceName: "web",
  discountCodes: ["FESTIVE15"],
  totalPriceSet: { shopMoney: { amount: "2499.00", currencyCode: "INR" } },
  customer: { legacyResourceId: "77" },
  customerJourneySummary: {
    firstVisit: { landingPage: "https://shop.example/?utm_source=google&utm_campaign=brand", referrerUrl: "https://www.google.com/", source: "google", utmParameters: { source: "google", medium: "cpc", campaign: "brand" } },
    lastVisit: { landingPage: "https://shop.example/p/1?fbclid=IwAR123&utm_id=120001", referrerUrl: null, source: "facebook", utmParameters: { source: "facebook", medium: "paid_social", campaign: "diwali_sale", content: null, term: null } },
  },
  refunds: [{ legacyResourceId: "900", createdAt: "2026-10-02T09:00:00Z", totalRefundedSet: { shopMoney: { amount: "499.00" } } }],
  ...over,
});

describe("Shopify order mapping", () => {
  it("reads a GraphQL order with the last visit's tags, the first visit kept apart, and refunds", () => {
    const o = shopifyOrderFromGraphql(node());
    expect(o).toMatchObject({
      externalId: "5001",
      email: "Asha@Example.com",
      customerId: "77",
      currency: "INR",
      totalPrice: 2499,
      financialStatus: "PARTIALLY_REFUNDED",
      discountCodes: ["FESTIVE15"],
      landingUrl: "https://shop.example/p/1?fbclid=IwAR123&utm_id=120001",
      utm: { source: "facebook", medium: "paid_social", campaign: "diwali_sale", id: "120001" },
      firstUtm: { source: "google", campaign: "brand" },
      refunds: [{ id: "900", amount: 499, createdAt: "2026-10-02T09:00:00Z" }],
    });
  });

  it("reads a REST webhook order and sums successful refund transactions", () => {
    const o = shopifyOrderFromWebhook({
      id: 5002,
      name: "#1002",
      email: "b@example.com",
      customer: { id: 78 },
      created_at: "2026-10-03T10:00:00+05:30",
      updated_at: "2026-10-03T11:00:00+05:30",
      currency: "INR",
      total_price: "1200.00",
      financial_status: "paid",
      landing_site: "/?utm_source=reddit&utm_medium=paid_social&utm_campaign=launch&rdt_cid=abc",
      referring_site: "https://www.reddit.com/",
      discount_codes: [{ code: "LAUNCH10" }],
      refunds: [{ id: 1, created_at: "2026-10-04", transactions: [{ kind: "refund", status: "success", amount: "200.00" }, { kind: "refund", status: "failure", amount: "999" }] }],
    });
    expect(o).toMatchObject({ externalId: "5002", customerId: "78", totalPrice: 1200, financialStatus: "PAID", discountCodes: ["LAUNCH10"], utm: { source: "reddit", campaign: "launch" } });
    expect(o.refunds).toEqual([{ id: "1", amount: 200, createdAt: "2026-10-04" }]);
    expect(clickIdOf(o.landingUrl)).toEqual({ type: "rdt_cid", id: "abc" });
  });

  it("falls back to refunded line items when a refund has no transactions", () => {
    expect(refundAmountFromWebhook({ refund_line_items: [{ subtotal: "100.00", total_tax: "18.00" }] })).toBe(118);
  });

  it("finds click ids (gbraid/wbraid count as Google clicks) and UTM tags in relative and absolute URLs", () => {
    expect(clickIdOf("https://s.example/?gbraid=xyz")).toEqual({ type: "gclid", id: "xyz" });
    expect(clickIdOf("/?msclkid=m1")).toEqual({ type: "msclkid", id: "m1" });
    expect(clickIdOf(null)).toBeNull();
    expect(utmFromUrl("/?utm_source=Bing&utm_campaign=Search%20Brand")).toMatchObject({ source: "Bing", campaign: "Search Brand" });
  });
});

describe("Shopify webhook HMAC", () => {
  const body = JSON.stringify({ id: 1, total_price: "10.00" });
  const sign = (b: string, secret = SHOPIFY_SECRET) => createHmac("sha256", secret).update(b).digest("base64");

  it("accepts the base64 HMAC of the raw body", () => {
    expect(verifyShopifyWebhook(Buffer.from(body), sign(body), SHOPIFY_SECRET)).toBe(true);
  });

  it("rejects a changed body, another secret, a missing header or no secret", () => {
    expect(verifyShopifyWebhook(body.replace("10.00", "1.00"), sign(body), SHOPIFY_SECRET)).toBe(false);
    expect(verifyShopifyWebhook(body, sign(body, "other"), SHOPIFY_SECRET)).toBe(false);
    expect(verifyShopifyWebhook(body, undefined, SHOPIFY_SECRET)).toBe(false);
    expect(verifyShopifyWebhook(body, sign(body), "")).toBe(false);
    expect(verifyShopifyWebhook(body, "not-base64!!", SHOPIFY_SECRET)).toBe(false);
  });
});

describe("Shopify orders sync (Admin GraphQL)", () => {
  it("asks for orders updated since the cursor, sorted by update time, and returns the next page cursor", async () => {
    server.use(http.post(GRAPHQL, () => HttpResponse.json({ data: { orders: { pageInfo: { hasNextPage: true, endCursor: "cur2" }, nodes: [node()] } } })));
    const res = await shopify().fetchOrders(packed, { updatedSince: new Date("2026-10-01T00:00:00Z"), after: "cur1" });
    expect(res.cursor).toBe("cur2");
    expect(res.orders[0]!.externalId).toBe("5001");
    const [h] = await hits({ method: "POST", path: "/graphql.json" });
    expect(h!.url.pathname).toBe("/admin/api/2026-10/graphql.json");
    expect(h!.headers.get("x-shopify-access-token")).toBe("shpat_abc");
    expect(h!.json.query).toContain("sortKey: UPDATED_AT");
    expect(h!.json.variables).toEqual({ first: 50, after: "cur1", query: "updated_at:>='2026-10-01T00:00:00.000Z'" });
  });

  it("maps throttling and missing order access", async () => {
    server.use(http.post(GRAPHQL, () => HttpResponse.json({ errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] })));
    await expect(shopify().fetchOrders(packed, { updatedSince: null })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    server.use(http.post(GRAPHQL, () => HttpResponse.json({ errors: [{ message: "Access denied", extensions: { code: "ACCESS_DENIED" } }] })));
    await expect(shopify().fetchOrders(packed, { updatedSince: null })).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
  });

  it("registers only the order webhooks not already pointing at our address", async () => {
    const uri = "https://app.ashniva.test/api/webhooks/shopify";
    server.use(
      http.post(GRAPHQL, async ({ request }) => {
        const body = (await request.json()) as { query: string; variables: { topic?: string } };
        if (body.query.includes("AshnivaWebhooks")) return HttpResponse.json({ data: { webhookSubscriptions: { nodes: [{ id: "w1", topic: "ORDERS_CREATE", uri }, { id: "w2", topic: "ORDERS_UPDATED", uri: "https://old.example/hook" }] } } });
        return HttpResponse.json({ data: { webhookSubscriptionCreate: { webhookSubscription: { id: "new", topic: body.variables.topic, uri }, userErrors: [] } } });
      }),
    );
    expect(await shopify().ensureOrderWebhooks(packed, uri)).toEqual({ created: ["ORDERS_UPDATED", "REFUNDS_CREATE"] });
    const creates = (await hits({ method: "POST" })).filter((h) => h.json.query.includes("webhookSubscriptionCreate"));
    expect(creates.map((h) => h.json.variables)).toEqual([
      { topic: "ORDERS_UPDATED", webhookSubscription: { uri } },
      { topic: "REFUNDS_CREATE", webhookSubscription: { uri } },
    ]);
  });

  it("reports Shopify's reason when a webhook is refused (e.g. not HTTPS)", async () => {
    server.use(
      http.post(GRAPHQL, async ({ request }) => {
        const body = (await request.json()) as { query: string };
        if (body.query.includes("AshnivaWebhooks")) return HttpResponse.json({ data: { webhookSubscriptions: { nodes: [] } } });
        return HttpResponse.json({ data: { webhookSubscriptionCreate: { webhookSubscription: null, userErrors: [{ field: ["callbackUrl"], message: "Address protocol http:// is not supported" }] } } });
      }),
    );
    await expect(shopify().ensureOrderWebhooks(packed, "http://localhost/x")).rejects.toMatchObject({ code: "INVALID_REQUEST", message: expect.stringContaining("not supported") });
  });
});

describe("Sample Shopify orders", () => {
  const campaigns = [
    { externalId: "120001", name: "Diwali Sale", platform: "META" as const },
    { externalId: "987", name: "Search Brand", platform: "GOOGLE" as const },
  ];
  const now = new Date("2026-12-01T12:00:00Z");

  it("are deterministic, never in the future, and tag ad customers with our UTM template", () => {
    const a = generateDemoShopifyOrders("shop", campaigns, "INR", now);
    expect(generateDemoShopifyOrders("shop", campaigns, "INR", now)).toEqual(a);
    expect(a.length).toBeGreaterThan(500);
    expect(a.every((o) => Date.parse(o.createdAt) <= now.getTime())).toBe(true);
    const tagged = a.filter((o) => o.utm.id);
    expect(tagged.length).toBeGreaterThan(100);
    expect(new Set(tagged.map((o) => o.utm.id))).toEqual(new Set(["120001", "987"]));
    // Repeat customers and refunds exist.
    const perCustomer = new Map<string, number>();
    for (const o of a) perCustomer.set(o.customerId!, (perCustomer.get(o.customerId!) ?? 0) + 1);
    expect([...perCustomer.values()].some((n) => n > 1)).toBe(true);
    expect(a.some((o) => o.refunds.length > 0)).toBe(true);
  });

  it("without campaigns every order is organic", () => {
    expect(generateDemoShopifyOrders("shop", [], "INR", now).every((o) => !o.utm.id)).toBe(true);
  });
});
