/**
 * Sample Shopify orders for LTV and true ROAS, so a sample store shows first-order vs repeat revenue locally.
 * Deterministic: the same campaigns and day give the same orders. Customers arrive through the workspace's
 * campaigns (with the UTM tags our templates write) or organically, some come back for more, a few orders are
 * refunded. Nothing here talks to Shopify.
 */
import type { Platform } from "@ashniva/shared";
import type { ShopifyOrderData, ShopifyUtm } from "../shopify/orders";
import { between, pick, rand } from "./random";

export interface DemoOrderCampaign {
  externalId: string;
  name: string;
  platform: Platform;
}

const SOURCES: Partial<Record<Platform, { source: string; medium: string; click?: string }>> = {
  META: { source: "facebook", medium: "paid_social", click: "fbclid" },
  GOOGLE: { source: "google", medium: "cpc", click: "gclid" },
  MICROSOFT: { source: "bing", medium: "cpc", click: "msclkid" },
  LINKEDIN: { source: "linkedin", medium: "paid_social" },
  SNAPCHAT: { source: "snapchat", medium: "paid_social" },
  PINTEREST: { source: "pinterest", medium: "paid_social" },
  REDDIT: { source: "reddit", medium: "paid_social", click: "rdt_cid" },
  X: { source: "twitter", medium: "paid_social" },
};

const ORGANIC: { utm: Partial<ShopifyUtm>; referrer: string | null }[] = [
  { utm: {}, referrer: "https://www.google.com/" },
  { utm: {}, referrer: null },
  { utm: { source: "newsletter", medium: "email", campaign: "weekly_edit" }, referrer: null },
  { utm: {}, referrer: "https://www.instagram.com/" },
];

export const DEMO_SHOP_DAYS = 210;
const emptyUtm = (): ShopifyUtm => ({ source: null, medium: null, campaign: null, content: null, term: null, id: null });

/** Orders placed in the last DEMO_SHOP_DAYS days up to `now`, oldest first. */
export function generateDemoShopifyOrders(seed: string, campaigns: DemoOrderCampaign[], currency: string, now = new Date()): ShopifyOrderData[] {
  const paid = campaigns.filter((c) => SOURCES[c.platform]);
  const orders: ShopifyOrderData[] = [];
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let n = 1000;
  for (let d = DEMO_SHOP_DAYS; d >= 0; d--) {
    const dayStart = today - d * 86_400_000;
    const newCustomers = Math.round(between(`${seed}|day|${d}`, 4, 11));
    for (let i = 0; i < newCustomers; i++) {
      const key = `${seed}|${d}|${i}`;
      const customerId = `demo-${d}-${i}`;
      const viaAd = paid.length > 0 && rand(`${key}|ad`) < 0.68;
      const c = viaAd ? pick(`${key}|campaign`, paid) : null;
      const src = c ? SOURCES[c.platform]! : null;
      const organic = c ? null : pick(`${key}|organic`, ORGANIC);
      const utm: ShopifyUtm = c
        ? { ...emptyUtm(), source: src!.source, medium: src!.medium, campaign: c.name.toLowerCase().replace(/\s+/g, "_"), id: c.externalId }
        : { ...emptyUtm(), ...organic!.utm };
      const click = src?.click && rand(`${key}|click`) < 0.7 ? `${src.click}=demo${Math.floor(rand(`${key}|cid`) * 1e9)}` : null;
      const params = new URLSearchParams();
      if (utm.source) params.set("utm_source", utm.source);
      if (utm.medium) params.set("utm_medium", utm.medium);
      if (utm.campaign) params.set("utm_campaign", utm.campaign);
      if (utm.id) params.set("utm_id", utm.id);
      const landing = `https://ashniva-retail.myshopify.com/collections/festive${params.size || click ? `?${[params.toString(), click].filter(Boolean).join("&")}` : ""}`;
      // Ad customers bought a little more often again in this sample; email customers the most.
      const repeatChance = utm.medium === "email" ? 0.5 : c?.platform === "GOOGLE" ? 0.42 : c ? 0.33 : 0.28;
      const visits = [0];
      let gap = 0;
      for (let k = 1; k < 5 && rand(`${key}|repeat|${k}`) < repeatChance * (k === 1 ? 1 : 0.7); k++) {
        gap += Math.round(between(`${key}|gap|${k}`, 12, 75));
        visits.push(gap);
      }
      for (const [k, after] of visits.entries()) {
        const at = dayStart + after * 86_400_000 + Math.floor(rand(`${key}|t|${k}`) * 86_000_000);
        if (at > now.getTime()) break;
        const total = Math.round(between(`${key}|aov|${k}`, 700, 3200));
        const refunded = rand(`${key}|refund|${k}`) < 0.05;
        const discount = c && k === 0 && rand(`${key}|code`) < 0.15 ? ["FESTIVE15"] : [];
        const iso = new Date(at).toISOString();
        orders.push({
          externalId: String(++n),
          name: `#${n}`,
          email: null,
          customerId,
          createdAt: iso,
          processedAt: iso,
          updatedAt: iso,
          cancelledAt: null,
          test: false,
          currency,
          totalPrice: total,
          financialStatus: refunded ? "REFUNDED" : "PAID",
          sourceName: "web",
          discountCodes: discount,
          landingUrl: k === 0 ? landing : "https://ashniva-retail.myshopify.com/",
          referrerUrl: k === 0 ? (organic?.referrer ?? null) : null,
          utm: k === 0 ? utm : emptyUtm(),
          firstUtm: null,
          refunds: refunded ? [{ id: `r${n}`, amount: total, createdAt: new Date(at + 3 * 86_400_000).toISOString() }] : [],
        });
      }
    }
  }
  return orders.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
