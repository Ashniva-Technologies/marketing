/**
 * Shopify orders for LTV and true ROAS: the Admin GraphQL API for syncs (orders changed since a cursor, by
 * updated_at) and the REST-shaped webhook payloads (orders/create, orders/updated, refunds/create), both turned into
 * one ShopifyOrderData shape.
 *
 * Docs (API version 2026-10, the latest stable one, https://shopify.dev/docs/api/usage/versioning):
 *  - orders query: https://shopify.dev/docs/api/admin-graphql/2026-10/queries/orders
 *  - Order object: https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Order
 *    (landingPageUrl / referrerUrl are deprecated: the visit data comes from customerJourneySummary)
 *  - CustomerVisit: https://shopify.dev/docs/api/admin-graphql/2026-10/objects/CustomerVisit
 *  - webhookSubscriptionCreate: https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/webhookSubscriptionCreate
 *  - webhook HMAC: https://shopify.dev/docs/apps/build/webhooks/subscribe/https#step-2-validate-the-origin-of-your-webhook
 * Without the read_all_orders scope (granted by Shopify on request) only the last 60 days of orders can be read.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { ConnectorError } from "../errors";
import { codeFromStatus, requestJson } from "../http";

export const SHOPIFY_API_VERSION = "2026-10";
/** Topics registered on connect. GraphQL enum names; webhooks arrive with the REST topic in X-Shopify-Topic. */
export const SHOPIFY_ORDER_TOPICS = ["ORDERS_CREATE", "ORDERS_UPDATED", "REFUNDS_CREATE"] as const;

export interface ShopifyUtm {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  term: string | null;
  /** utm_id, which our UTM templates fill with the platform's campaign id */
  id: string | null;
}

export interface ShopifyRefundData {
  id: string;
  amount: number;
  createdAt: string;
}

export interface ShopifyOrderData {
  externalId: string;
  name: string | null;
  email: string | null;
  customerId: string | null;
  createdAt: string;
  processedAt: string | null;
  updatedAt: string;
  cancelledAt: string | null;
  test: boolean;
  currency: string;
  totalPrice: number;
  financialStatus: string | null;
  sourceName: string | null;
  discountCodes: string[];
  /** The landing page of the visit that ended in the order (full URL or a path with its query string) */
  landingUrl: string | null;
  referrerUrl: string | null;
  utm: ShopifyUtm;
  /** First-touch UTM when Shopify knows it (customerJourneySummary.firstVisit) */
  firstUtm: ShopifyUtm | null;
  refunds: ShopifyRefundData[];
}

type Row = Record<string, any>;

const CLICK_ID_PARAMS = ["gclid", "gbraid", "wbraid", "fbclid", "msclkid", "ttclid", "li_fat_id", "rdt_cid", "twclid", "epik", "ScCid", "qclid"] as const;

/** Reads a landing URL or path ("/products/x?utm_source=…") the way a browser would. */
export function landingParams(landing: string | null | undefined): URLSearchParams {
  if (!landing) return new URLSearchParams();
  try {
    return new URL(landing, "https://shop.invalid").searchParams;
  } catch {
    return new URLSearchParams();
  }
}

/** The first ad click id in a landing URL, as { type, id }. */
export function clickIdOf(landing: string | null | undefined): { type: string; id: string } | null {
  const params = landingParams(landing);
  for (const type of CLICK_ID_PARAMS) {
    const id = params.get(type);
    if (id) return { type: type === "gbraid" || type === "wbraid" ? "gclid" : type, id: id.slice(0, 500) };
  }
  return null;
}

const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 500) : null);

export function utmFromUrl(landing: string | null | undefined): ShopifyUtm {
  const p = landingParams(landing);
  return { source: clean(p.get("utm_source")), medium: clean(p.get("utm_medium")), campaign: clean(p.get("utm_campaign")), content: clean(p.get("utm_content")), term: clean(p.get("utm_term")), id: clean(p.get("utm_id")) };
}

const utmOfVisit = (visit: Row | null | undefined, landing: string | null): ShopifyUtm => {
  const fromUrl = utmFromUrl(landing);
  const u = visit?.utmParameters ?? {};
  return {
    source: clean(u.source) ?? fromUrl.source,
    medium: clean(u.medium) ?? fromUrl.medium,
    campaign: clean(u.campaign) ?? fromUrl.campaign,
    content: clean(u.content) ?? fromUrl.content,
    term: clean(u.term) ?? fromUrl.term,
    id: fromUrl.id,
  };
};

const money = (set: Row | null | undefined) => Number(set?.shopMoney?.amount ?? 0);

/** One order node of the GraphQL query below. */
export function shopifyOrderFromGraphql(n: Row): ShopifyOrderData {
  const last = n.customerJourneySummary?.lastVisit ?? null;
  const first = n.customerJourneySummary?.firstVisit ?? null;
  const landing = clean(last?.landingPage) ?? clean(first?.landingPage);
  return {
    externalId: String(n.legacyResourceId),
    name: n.name ?? null,
    email: clean(n.email),
    customerId: n.customer?.legacyResourceId != null ? String(n.customer.legacyResourceId) : null,
    createdAt: String(n.createdAt),
    processedAt: n.processedAt ?? null,
    updatedAt: String(n.updatedAt ?? n.createdAt),
    cancelledAt: n.cancelledAt ?? null,
    test: n.test === true,
    currency: String(n.currencyCode ?? n.totalPriceSet?.shopMoney?.currencyCode ?? "USD"),
    totalPrice: money(n.totalPriceSet),
    financialStatus: n.displayFinancialStatus ?? null,
    sourceName: n.sourceName ?? null,
    discountCodes: Array.isArray(n.discountCodes) ? n.discountCodes.map(String) : [],
    landingUrl: landing,
    referrerUrl: clean(last?.referrerUrl) ?? clean(first?.referrerUrl),
    utm: utmOfVisit(last ?? first, landing),
    firstUtm: first ? utmOfVisit(first, clean(first.landingPage)) : null,
    refunds: (n.refunds ?? []).map((r: Row) => ({ id: String(r.legacyResourceId ?? r.id), amount: money(r.totalRefundedSet), createdAt: String(r.createdAt) })),
  };
}

/** Amount of a REST refund: its successful refund transactions. */
export function refundAmountFromWebhook(refund: Row): number {
  const tx: Row[] = Array.isArray(refund.transactions) ? refund.transactions : [];
  const paid = tx.filter((t) => (t.kind ?? "refund") === "refund" && (t.status ?? "success") === "success");
  if (paid.length) return paid.reduce((s, t) => s + Number(t.amount ?? 0), 0);
  // Refunds without transactions (store credit, or older payloads): the refunded line items.
  const lines: Row[] = Array.isArray(refund.refund_line_items) ? refund.refund_line_items : [];
  return lines.reduce((s, l) => s + Number(l.subtotal ?? 0) + Number(l.total_tax ?? 0), 0);
}

/** An orders/create or orders/updated webhook body (REST Order resource). */
export function shopifyOrderFromWebhook(o: Row): ShopifyOrderData {
  const landing = clean(o.landing_site);
  return {
    externalId: String(o.id),
    name: o.name ?? null,
    email: clean(o.email) ?? clean(o.contact_email) ?? clean(o.customer?.email),
    customerId: o.customer?.id != null ? String(o.customer.id) : null,
    createdAt: String(o.created_at),
    processedAt: o.processed_at ?? null,
    updatedAt: String(o.updated_at ?? o.created_at),
    cancelledAt: o.cancelled_at ?? null,
    test: o.test === true,
    currency: String(o.currency ?? "USD"),
    totalPrice: Number(o.total_price ?? 0),
    financialStatus: o.financial_status ? String(o.financial_status).toUpperCase() : null,
    sourceName: o.source_name ?? null,
    discountCodes: Array.isArray(o.discount_codes) ? o.discount_codes.map((d: Row) => String(d.code ?? "")).filter(Boolean) : [],
    landingUrl: landing,
    referrerUrl: clean(o.referring_site),
    utm: utmFromUrl(landing),
    firstUtm: null,
    refunds: (Array.isArray(o.refunds) ? o.refunds : []).map((r: Row) => ({ id: String(r.id), amount: refundAmountFromWebhook(r), createdAt: String(r.created_at ?? o.updated_at) })),
  };
}

/**
 * Checks X-Shopify-Hmac-Sha256: base64 HMAC-SHA256 of the raw request body, keyed with the app's client secret.
 * Compared in constant time on the decoded bytes.
 */
export function verifyShopifyWebhook(rawBody: Buffer | string, hmacHeader: string | null | undefined, secret: string): boolean {
  if (!hmacHeader || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  let given: Buffer;
  try {
    given = Buffer.from(hmacHeader, "base64");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const ORDER_FIELDS = `
  legacyResourceId name email createdAt processedAt updatedAt cancelledAt test currencyCode
  displayFinancialStatus sourceName discountCodes
  totalPriceSet { shopMoney { amount currencyCode } }
  customer { legacyResourceId }
  customerJourneySummary {
    firstVisit { landingPage referrerUrl source utmParameters { source medium campaign content term } }
    lastVisit { landingPage referrerUrl source utmParameters { source medium campaign content term } }
  }
  refunds(first: 10) { legacyResourceId createdAt totalRefundedSet { shopMoney { amount } } }`;

export const ORDERS_QUERY = `query AshnivaOrders($first: Int!, $after: String, $query: String) {
  orders(first: $first, after: $after, query: $query, sortKey: UPDATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { ${ORDER_FIELDS} }
  }
}`;

export const WEBHOOKS_QUERY = `query AshnivaWebhooks { webhookSubscriptions(first: 100) { nodes { id topic uri } } }`;

export const WEBHOOK_CREATE = `mutation AshnivaWebhook($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
    webhookSubscription { id topic uri }
    userErrors { field message }
  }
}`;

/** One Admin GraphQL call. GraphQL reports errors (throttling too) in a 200 reply's `errors`. */
export async function shopifyGraphql<T>(shop: string, token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await requestJson<{ data?: T; errors?: { message?: string; extensions?: { code?: string } }[] }>(
    `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    { method: "POST", headers: { "X-Shopify-Access-Token": token }, body: { query, variables } },
    (status, body) => {
      const b = body as { errors?: unknown } | null;
      const msg = typeof b?.errors === "string" ? b.errors : `Shopify API error (${status})`;
      return new ConnectorError(codeFromStatus(status), msg, body);
    },
  );
  if (res.errors?.length) {
    const first = res.errors[0]!;
    const code = first.extensions?.code;
    if (code === "THROTTLED") throw new ConnectorError("RATE_LIMITED", "Shopify is throttling requests; the sync will try again.", res.errors);
    if (code === "ACCESS_DENIED") throw new ConnectorError("PERMISSION_DENIED", "The store did not grant access to orders. Reconnect Shopify and approve reading orders and customers.", res.errors);
    throw new ConnectorError("PLATFORM_ERROR", first.message ?? "Shopify GraphQL error", res.errors);
  }
  if (!res.data) throw new ConnectorError("PLATFORM_ERROR", "Shopify returned no data.");
  return res.data;
}
