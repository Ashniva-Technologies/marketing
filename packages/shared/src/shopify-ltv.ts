/**
 * Shopify orders → LTV and true ROAS: which campaign an order is credited to, and the report math
 * (first-order ROAS against 30/90/180-day LTV ROAS, repeat purchase rate, cohorts). Pure functions, so the
 * worker, the API and tests share them.
 */
import { z } from "zod";
import type { Platform } from "./platforms";
import { channelOf } from "./site-analytics";
import { normalizeUtmValue } from "./utm";

export const LTV_WINDOWS = [30, 90, 180] as const;
export type LtvWindow = (typeof LTV_WINDOWS)[number];
/** Cohort table: months after the first order shown (0 = the first order's month). */
export const COHORT_MONTHS = 6;
export const COHORT_HISTORY_MONTHS = 12;

export type AttributedBy = "utm" | "click_id" | "discount_code" | "site_identity";
export const ATTRIBUTED_BY_LABELS: Record<AttributedBy | "none", string> = {
  utm: "Ad tags on the landing page",
  click_id: "Ad click id",
  discount_code: "Discount code",
  site_identity: "Same person on the tracked site",
  none: "Not tied to an ad",
};

/** utm_source values (lower case) and the ad platform they mean. */
const SOURCE_PLATFORMS: Record<string, Platform> = {
  facebook: "META", fb: "META", instagram: "META", ig: "META", meta: "META", messenger: "META", an: "META", audience_network: "META",
  google: "GOOGLE", adwords: "GOOGLE", googleads: "GOOGLE", google_ads: "GOOGLE", youtube: "GOOGLE", gads: "GOOGLE",
  bing: "MICROSOFT", microsoft: "MICROSOFT", msads: "MICROSOFT",
  linkedin: "LINKEDIN", tiktok: "TIKTOK", snapchat: "SNAPCHAT", snap: "SNAPCHAT", pinterest: "PINTEREST",
  twitter: "X", x: "X", reddit: "REDDIT", quora: "QUORA", amazon: "AMAZON", taboola: "TABOOLA", outbrain: "OUTBRAIN",
  criteo: "CRITEO", spotify: "SPOTIFY", apple: "APPLE", apple_search_ads: "APPLE", yahoo: "YAHOO",
};

/** Ad click id parameters and the platform that adds them. */
export const CLICK_ID_PLATFORMS: Record<string, Platform> = {
  gclid: "GOOGLE", fbclid: "META", msclkid: "MICROSOFT", ttclid: "TIKTOK", li_fat_id: "LINKEDIN", rdt_cid: "REDDIT",
  twclid: "X", epik: "PINTEREST", ScCid: "SNAPCHAT", qclid: "QUORA",
};

export const platformOfSource = (source: string | null | undefined): Platform | null =>
  source ? (SOURCE_PLATFORMS[source.trim().toLowerCase()] ?? null) : null;
export const platformOfClickId = (type: string | null | undefined): Platform | null => (type ? (CLICK_ID_PLATFORMS[type] ?? null) : null);

export interface CampaignRefLite {
  id: string;
  platform: Platform;
}

/** Workspace campaigns findable by the platform's campaign id or by name (as UTM tags write it). */
export class CampaignIndex {
  private byExternal = new Map<string, CampaignRefLite[]>();
  private byName = new Map<string, CampaignRefLite[]>();

  constructor(campaigns: { id: string; externalId: string; name: string; platform: Platform }[]) {
    for (const c of campaigns) {
      const ref = { id: c.id, platform: c.platform };
      push(this.byExternal, c.externalId, ref);
      push(this.byName, normalizeUtmValue(c.name), ref);
    }
  }

  /** A campaign whose id or name is `key`, on `platform` when that is known. Null when none or ambiguous. */
  find(key: string | null | undefined, platform?: Platform | null): CampaignRefLite | null {
    if (!key) return null;
    const pick = (list: CampaignRefLite[] | undefined) => {
      const pool = (list ?? []).filter((c) => !platform || c.platform === platform);
      return pool.length === 1 ? pool[0]! : null;
    };
    return pick(this.byExternal.get(key.trim())) ?? pick(this.byName.get(normalizeUtmValue(key)));
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export interface OrderSignals {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  /** utm_id (our UTM templates can carry the platform's campaign id there) */
  utmId?: string | null;
  clickIdType: string | null;
  clickId: string | null;
  discountCodes: string[];
  referrerUrl: string | null;
}

export interface Attribution {
  platform: Platform | null;
  campaignId: string | null;
  attributedBy: AttributedBy | null;
  /** The platform id when credited to an ad platform, otherwise organic / social / email / referral / direct */
  channel: string;
}

export interface AttributionContext {
  campaigns: CampaignIndex;
  /** Campaign a click id was seen with on the tracked site (its landing page's tags), if any */
  campaignOfClick?: CampaignRefLite | null;
  /** Discount code (upper case) → our campaign id */
  discountCampaigns: Record<string, string>;
  campaignById: Map<string, CampaignRefLite>;
  /** The paid visit the same person (by email hash) made on the tracked site before ordering, already resolved */
  identityTouch?: { platform: Platform | null; campaignId: string | null } | null;
}

const hostOf = (url: string | null) => {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

/**
 * Credits an order, strongest evidence first:
 *  1. Ad tags on the landing page that name one of the workspace's campaigns (utm_id, then utm_campaign).
 *  2. An ad click id (gclid, fbclid…): the platform, and the campaign when the tracked site saw that click's tags.
 *  3. A discount code the team linked to a campaign.
 *  4. The same person (email hash) arriving on the tracked site from an ad before ordering.
 *  5. Paid ad tags without a known campaign: the platform only.
 * Anything else is organic, social, email, referral or direct, from the tags and the referrer.
 */
export function attributeOrder(o: OrderSignals, ctx: AttributionContext): Attribution {
  const clickPlatform = platformOfClickId(o.clickIdType);
  const channel = channelOf({ utmMedium: o.utmMedium, utmSource: o.utmSource, clickIdType: o.clickIdType, referrerHost: hostOf(o.referrerUrl) });
  const sourcePlatform = platformOfSource(o.utmSource);
  const tagPlatform = clickPlatform ?? (channel === "paid" ? sourcePlatform : null);

  const byTags = ctx.campaigns.find(o.utmId, tagPlatform) ?? ctx.campaigns.find(o.utmCampaign, tagPlatform ?? sourcePlatform);
  if (byTags && (o.utmId || o.utmCampaign)) return { platform: byTags.platform, campaignId: byTags.id, attributedBy: "utm", channel: byTags.platform };

  if (clickPlatform) {
    const c = ctx.campaignOfClick && ctx.campaignOfClick.platform === clickPlatform ? ctx.campaignOfClick : null;
    return { platform: clickPlatform, campaignId: c?.id ?? null, attributedBy: "click_id", channel: clickPlatform };
  }

  for (const code of o.discountCodes) {
    const id = ctx.discountCampaigns[code.trim().toUpperCase()];
    const c = id ? ctx.campaignById.get(id) : null;
    if (c) return { platform: c.platform, campaignId: c.id, attributedBy: "discount_code", channel: c.platform };
  }

  if (ctx.identityTouch?.platform) {
    return { platform: ctx.identityTouch.platform, campaignId: ctx.identityTouch.campaignId, attributedBy: "site_identity", channel: ctx.identityTouch.platform };
  }

  if (tagPlatform) return { platform: tagPlatform, campaignId: null, attributedBy: "utm", channel: tagPlatform };
  return { platform: null, campaignId: null, attributedBy: null, channel };
}

// ───────── Report math ─────────

export interface LtvOrder {
  customerKey: string;
  orderedAt: Date;
  /** Order total minus refunds, in the report currency */
  net: number;
  /** Refunded amount, in the report currency */
  refunded: number;
  isFirst: boolean;
  campaignId: string | null;
  platform: Platform | null;
  channel: string;
}

export interface LtvSpend {
  campaignId: string;
  platform: Platform;
  spend: number;
}

export interface LtvRow {
  key: string;
  campaignId: string | null;
  name: string;
  platform: Platform | null;
  channel: string;
  spend: number;
  newCustomers: number;
  firstOrderRevenue: number;
  /** Net revenue of these customers within 30 / 90 / 180 days of their first order (first order included) */
  ltv30: number;
  ltv90: number;
  ltv180: number;
  firstOrderRoas: number | null;
  roas30: number | null;
  roas90: number | null;
  roas180: number | null;
  /** Spend per new customer */
  cac: number | null;
  /** Share (0-1) of these customers who ordered again within 180 days */
  repeatRate: number | null;
  refunded: number;
  /** Share (0-1) of customers whose 30 / 90 / 180-day window has fully passed: below 1 the LTV is still growing */
  matured30: number;
  matured90: number;
  matured180: number;
}

export interface LtvCohortRow {
  /** First-order month, YYYY-MM */
  month: string;
  channel: string;
  customers: number;
  /** Cumulative net revenue per customer at the end of month 0, 1, … COHORT_MONTHS-1 (null for months not reached yet) */
  revenuePerCustomer: (number | null)[];
  /** Share (0-1) of the cohort with a second order so far */
  repeatRate: number;
}

export interface ShopifyStoreDTO {
  id: string;
  adAccountId: string;
  name: string;
  shopDomain: string;
  currency: string;
  mode: "LIVE" | "DEMO";
  ordersSynced: number;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  webhooksAt: string | null;
  webhookError: string | null;
  sendPurchases: boolean;
  discountCampaigns: Record<string, string>;
  /** False when the store was connected before orders were read: it must reconnect */
  hasOrderAccess: boolean;
}

export interface LtvReportDTO {
  from: string;
  to: string;
  currency: string;
  /** Whether amounts in other currencies were converted (see FxInfo) */
  fxConversion: "none" | "converted" | "unavailable";
  stores: ShopifyStoreDTO[];
  orders: number;
  totals: LtvRow;
  byCampaign: LtvRow[];
  byPlatform: LtvRow[];
  byChannel: LtvRow[];
  attribution: Record<AttributedBy | "none", number>;
  cohorts: LtvCohortRow[];
}

const DAY = 86_400_000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) / 100 : null);

interface Acc {
  key: string;
  campaignId: string | null;
  name: string;
  platform: Platform | null;
  channel: string;
  spend: number;
  customers: Set<string>;
  repeaters: Set<string>;
  first: number;
  ltv: Record<LtvWindow, number>;
  matured: Record<LtvWindow, number>;
  refunded: number;
}

const blank = (key: string, name: string, campaignId: string | null, platform: Platform | null, channel: string): Acc => ({
  key, campaignId, name, platform, channel, spend: 0, customers: new Set(), repeaters: new Set(), first: 0, ltv: { 30: 0, 90: 0, 180: 0 }, matured: { 30: 0, 90: 0, 180: 0 }, refunded: 0,
});

function finish(a: Acc): LtvRow {
  const n = a.customers.size;
  return {
    key: a.key,
    campaignId: a.campaignId,
    name: a.name,
    platform: a.platform,
    channel: a.channel,
    spend: r2(a.spend),
    newCustomers: n,
    firstOrderRevenue: r2(a.first),
    ltv30: r2(a.ltv[30]),
    ltv90: r2(a.ltv[90]),
    ltv180: r2(a.ltv[180]),
    firstOrderRoas: ratio(a.first, a.spend),
    roas30: ratio(a.ltv[30], a.spend),
    roas90: ratio(a.ltv[90], a.spend),
    roas180: ratio(a.ltv[180], a.spend),
    cac: n > 0 && a.spend > 0 ? r2(a.spend / n) : null,
    repeatRate: n > 0 ? Math.round((a.repeaters.size / n) * 1000) / 1000 : null,
    refunded: r2(a.refunded),
    matured30: n > 0 ? Math.round((a.matured[30] / n) * 1000) / 1000 : 0,
    matured90: n > 0 ? Math.round((a.matured[90] / n) * 1000) / 1000 : 0,
    matured180: n > 0 ? Math.round((a.matured[180] / n) * 1000) / 1000 : 0,
  };
}

/**
 * Customers acquired in the range (first order between from and to, inclusive, in UTC days) credited to the
 * campaign / platform / channel of their first order, and everything they bought within each window after it.
 * `orders` must hold every order of those customers up to 180 days after their first one.
 */
export function computeLtv(input: {
  orders: LtvOrder[];
  spend: LtvSpend[];
  campaignNames: Map<string, string>;
  platformName: (p: Platform) => string;
  from: string;
  to: string;
  now: Date;
}): { totals: LtvRow; byCampaign: LtvRow[]; byPlatform: LtvRow[]; byChannel: LtvRow[] } {
  const start = Date.parse(`${input.from}T00:00:00Z`);
  const end = Date.parse(`${input.to}T00:00:00Z`) + DAY;
  const byCustomer = new Map<string, LtvOrder[]>();
  for (const o of input.orders) push(byCustomer, o.customerKey, o);

  const campaigns = new Map<string, Acc>();
  const platforms = new Map<string, Acc>();
  const channels = new Map<string, Acc>();
  const total = blank("all", "All new customers", null, null, "all");

  const campaignAcc = (id: string, platform: Platform) => {
    let a = campaigns.get(id);
    if (!a) campaigns.set(id, (a = blank(`c:${id}`, input.campaignNames.get(id) ?? "Campaign", id, platform, platform)));
    return a;
  };
  const platformAcc = (p: Platform) => {
    let a = platforms.get(p);
    if (!a) platforms.set(p, (a = blank(`p:${p}`, input.platformName(p), null, p, p)));
    return a;
  };
  const channelAcc = (ch: string, platform: Platform | null) => {
    let a = channels.get(ch);
    if (!a) channels.set(ch, (a = blank(`ch:${ch}`, platform ? input.platformName(platform) : ch.charAt(0).toUpperCase() + ch.slice(1), null, platform, ch)));
    return a;
  };

  for (const s of input.spend) {
    campaignAcc(s.campaignId, s.platform).spend += s.spend;
    platformAcc(s.platform).spend += s.spend;
    channelAcc(s.platform, s.platform).spend += s.spend;
    total.spend += s.spend;
  }

  for (const [customer, list] of byCustomer) {
    list.sort((a, b) => a.orderedAt.getTime() - b.orderedAt.getTime());
    const first = list.find((o) => o.isFirst) ?? null;
    if (!first) continue;
    const t0 = first.orderedAt.getTime();
    if (t0 < start || t0 >= end) continue;
    const targets = [total, channelAcc(first.channel, first.platform)];
    if (first.platform) targets.push(platformAcc(first.platform));
    if (first.campaignId && first.platform) targets.push(campaignAcc(first.campaignId, first.platform));
    const age = input.now.getTime() - t0;
    const repeat = list.some((o) => o !== first && o.orderedAt.getTime() > t0 && o.orderedAt.getTime() - t0 <= 180 * DAY);
    for (const a of targets) {
      a.customers.add(customer);
      if (repeat) a.repeaters.add(customer);
      a.first += first.net;
      for (const w of LTV_WINDOWS) {
        if (age >= w * DAY) a.matured[w]++;
        for (const o of list) {
          const dt = o.orderedAt.getTime() - t0;
          if (dt >= 0 && dt <= w * DAY) a.ltv[w] += o.net;
        }
      }
      for (const o of list) if (o.orderedAt.getTime() - t0 <= 180 * DAY && o.orderedAt.getTime() >= t0) a.refunded += o.refunded;
    }
  }

  const rows = (m: Map<string, Acc>) =>
    [...m.values()].map(finish).filter((r) => r.spend > 0 || r.newCustomers > 0).sort((a, b) => b.spend - a.spend || b.newCustomers - a.newCustomers || a.name.localeCompare(b.name));
  return { totals: finish(total), byCampaign: rows(campaigns), byPlatform: rows(platforms), byChannel: rows(channels) };
}

const monthOf = (d: Date) => d.toISOString().slice(0, 7);
const monthsBetween = (a: Date, b: Date) => (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());

/** Cohorts by first-order month and acquisition channel: revenue per customer as the months go by, and repeat rate. */
export function computeCohorts(orders: LtvOrder[], now: Date): LtvCohortRow[] {
  const byCustomer = new Map<string, LtvOrder[]>();
  for (const o of orders) push(byCustomer, o.customerKey, o);
  const cohorts = new Map<string, { month: string; channel: string; first: Date; customers: number; repeaters: number; revenue: number[] }>();
  for (const list of byCustomer.values()) {
    list.sort((a, b) => a.orderedAt.getTime() - b.orderedAt.getTime());
    const first = list.find((o) => o.isFirst);
    if (!first) continue;
    const key = `${monthOf(first.orderedAt)}|${first.channel}`;
    let c = cohorts.get(key);
    if (!c) cohorts.set(key, (c = { month: monthOf(first.orderedAt), channel: first.channel, first: first.orderedAt, customers: 0, repeaters: 0, revenue: Array(COHORT_MONTHS).fill(0) }));
    c.customers++;
    if (list.some((o) => o !== first && o.orderedAt >= first.orderedAt)) c.repeaters++;
    for (const o of list) {
      const m = monthsBetween(first.orderedAt, o.orderedAt);
      if (m < 0 || m >= COHORT_MONTHS) continue;
      for (let k = m; k < COHORT_MONTHS; k++) c.revenue[k]! += o.net;
    }
  }
  return [...cohorts.values()]
    .map((c) => {
      const cohortStart = new Date(`${c.month}-01T00:00:00Z`);
      const reached = monthsBetween(cohortStart, now);
      return {
        month: c.month,
        channel: c.channel,
        customers: c.customers,
        revenuePerCustomer: c.revenue.map((v, k) => (k <= reached ? r2(v / c.customers) : null)),
        repeatRate: Math.round((c.repeaters / c.customers) * 1000) / 1000,
      };
    })
    .sort((a, b) => b.month.localeCompare(a.month) || b.customers - a.customers);
}

// ───────── Settings ─────────

export const shopifyStoreSettingsSchema = z.object({
  sendPurchases: z.boolean().optional(),
  /** Discount code → campaign id; codes are matched case-insensitively */
  discountCampaigns: z
    .record(z.string().trim().min(1).max(64), z.string().min(1).max(64))
    .refine((v) => Object.keys(v).length <= 200, { message: "Link at most 200 discount codes." })
    .optional(),
});
export type ShopifyStoreSettingsInput = z.infer<typeof shopifyStoreSettingsSchema>;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const ltvReportQuery = z
  .object({ from: isoDay, to: isoDay })
  .refine((v) => v.from <= v.to && (Date.parse(v.to) - Date.parse(v.from)) / DAY <= 366, { message: "Choose a date range of up to 366 days.", path: ["from"] });
