import { z } from "zod";
import type { MetricSet } from "./metrics";
import { PLATFORMS, type Platform } from "./platforms";
import { counterSpecs, evalRatio, isPlatKey, platItem, PLAT_PREFIX, type CounterKind } from "./platform-counters";

/**
 * Which metric cards the Overview shows for one platform (or for all of them), in the way each
 * platform's own column picker groups and names them ("Modify metrics" in Google Ads).
 *
 * Phase 0 only has what `metrics_daily` stores today (impressions, clicks, spend, conversions,
 * conversionValue, videoViews), so every catalog is built from those keys. A platform can rename a
 * metric and put it in its own group; the number behind it is the same stored counter or ratio.
 */

export type LayoutScope = "ALL" | Platform;

export const LAYOUT_SCOPES: readonly LayoutScope[] = ["ALL", ...PLATFORMS];

/** The metric keys a layout may hold. Every one is available on `MetricSet`. */
export const OVERVIEW_METRIC_KEYS = [
  "spend",
  "impressions",
  "clicks",
  "ctr",
  "cpc",
  "cpm",
  "conversions",
  "cpa",
  "conversionRate",
  "conversionValue",
  "roas",
  "videoViews",
  // Google Ads only, from the extra counters below.
  "interactions",
  "interactionRate",
  "allConversions",
  "phoneCalls",
  // Google Ads, asked of Google for the whole date range (cannot be added up from days).
  "searchImpressionShare",
  "contentImpressionShare",
  // Meta: stored per day.
  "linkClicks",
  "linkCtr",
  "linkCpc",
  "landingPageViews",
  "costPerLandingPageView",
  "purchases",
  "costPerPurchase",
  "leads",
  "costPerLead",
  "postEngagement",
  // Meta: reach is people, so it is asked of Meta for the whole date range.
  "reach",
  "frequency",
  "costPerReach",
] as const;
export type OverviewMetricKey = (typeof OVERVIEW_METRIC_KEYS)[number];

export const MAX_CARDS = 16;
export const MAX_GRAPH = 4;

export interface CatalogMetric {
  /** A fixed metric key, or `plat:<name>` for a counter only this platform reports. */
  key: string;
  /** The platform's own name for it. */
  label: string;
  /** One line shown in the picker and on the card's tooltip. */
  hint: string;
  /** Set when our number is worked out differently from the platform's own; shown in the picker. */
  note?: string;
}

export interface CatalogGroup {
  id: string;
  title: string;
  metrics: CatalogMetric[];
}

export interface PlatformCatalog {
  scope: LayoutScope;
  /** Name of the picker ("Modify metrics" in Google Ads, "Customize columns" in Meta). */
  pickerTitle: string;
  groups: CatalogGroup[];
  /** What a user who never customised sees. */
  defaults: OverviewMetricKey[];
  /** The platform's own recommended columns, shown first in the picker. */
  recommended: OverviewMetricKey[];
  /** Default metrics on the graph. */
  defaultGraph: OverviewMetricKey[];
}

/** Meaning of each metric on any platform; platforms only rename it. */
const BASE: Record<OverviewMetricKey, { label: string; hint: string }> = {
  spend: { label: "Spend", hint: "Total amount spent." },
  impressions: { label: "Impressions", hint: "Number of times your ads were shown." },
  clicks: { label: "Clicks", hint: "Clicks on your ads." },
  ctr: { label: "CTR", hint: "Click-through rate: clicks divided by impressions." },
  cpc: { label: "CPC", hint: "Average cost per click: spend divided by clicks." },
  cpm: { label: "CPM", hint: "Cost per 1,000 impressions." },
  conversions: { label: "Conversions", hint: "Conversions reported by the platform's own tracking." },
  cpa: { label: "Cost / conv.", hint: "Average cost per conversion: spend divided by conversions." },
  conversionRate: { label: "Conv. rate", hint: "Conversions divided by clicks." },
  conversionValue: { label: "Conv. value", hint: "Value of the conversions, as the platform tracks it." },
  roas: { label: "ROAS", hint: "Return on ad spend: conversion value divided by spend." },
  videoViews: { label: "Video views", hint: "Video views as the platform counts them." },
  interactions: { label: "Interactions", hint: "Clicks plus other ad interactions, such as video views and calls." },
  interactionRate: { label: "Interaction rate", hint: "Interactions divided by impressions." },
  allConversions: { label: "All conv.", hint: "Every conversion action, including the ones not counted in Conversions." },
  phoneCalls: { label: "Phone calls", hint: "Calls from call assets and call-only ads." },
  linkClicks: { label: "Link clicks", hint: "Clicks on links in the ad that lead to a destination." },
  linkCtr: { label: "CTR (link click-through rate)", hint: "Link clicks divided by impressions." },
  linkCpc: { label: "CPC (cost per link click)", hint: "Amount spent divided by link clicks." },
  landingPageViews: { label: "Landing page views", hint: "People who clicked a link and then fully loaded the landing page." },
  costPerLandingPageView: { label: "Cost per landing page view", hint: "Amount spent divided by landing page views." },
  purchases: { label: "Purchases", hint: "Purchases Meta attributes to the ads." },
  costPerPurchase: { label: "Cost per purchase", hint: "Amount spent divided by purchases." },
  leads: { label: "Leads", hint: "Leads Meta attributes to the ads." },
  costPerLead: { label: "Cost per lead", hint: "Amount spent divided by leads." },
  postEngagement: { label: "Post engagement", hint: "All actions people take on the ad: reactions, comments, shares, clicks." },
  reach: { label: "Reach", hint: "People who saw the ads at least once. Meta estimates it for the date range, so it can't be added up from days." },
  frequency: { label: "Frequency", hint: "Average number of times each person saw the ads: impressions divided by reach." },
  costPerReach: { label: "Cost per 1,000 accounts reached", hint: "Amount spent divided by reach, per 1,000 people." },
  searchImpressionShare: { label: "Search impr. share", hint: "Impressions on the Search Network divided by the impressions you were eligible for." },
  contentImpressionShare: { label: "Impression share", hint: "Impressions on the Display Network divided by the impressions you were eligible for." },
};

/** Numbers Google only gives for a whole date range. They have no daily line and are fetched when the page opens. */
export const LIVE_METRIC_KEYS = ["searchImpressionShare", "contentImpressionShare", "reach", "frequency", "costPerReach"] as const;
export const isLiveMetric = (k: string): k is (typeof LIVE_METRIC_KEYS)[number] => (LIVE_METRIC_KEYS as readonly string[]).includes(k);

/**
 * Per named conversion action or per category (Google Ads): `conv:action:123`, `convValue:category:PURCHASE`.
 * The names come from the account, so these keys are not in the fixed list.
 */
const DYNAMIC_KEY = /^(conv|convValue):(action|category):[A-Za-z0-9_-]{1,64}$/;
export const isDynamicKey = (k: string) => DYNAMIC_KEY.test(k);
export const dynamicKey = (kind: "conv" | "convValue", by: "action" | "category", id: string) => `${kind}:${by}:${id}`;
export function parseDynamicKey(k: string): { kind: "conv" | "convValue"; by: "action" | "category"; id: string } | null {
  if (!DYNAMIC_KEY.test(k)) return null;
  const [kind, by, id] = k.split(":") as ["conv" | "convValue", "action" | "category", string];
  return { kind, by, id };
}

/** Google's category names as its own panel words them. Anything not listed is shown in plain words. */
export const CONVERSION_CATEGORY_LABELS: Record<string, string> = {
  PURCHASE: "Purchases/Sales",
  SIGNUP: "Sign-ups",
  PAGE_VIEW: "Views of a key page",
  PHONE_CALL_LEAD: "Phone call leads",
  CONTACT: "Contacts",
  SUBMIT_LEAD_FORM: "Submit lead forms",
  DOWNLOAD: "Downloads",
  QUALIFIED_LEAD: "Leads",
  CONVERTED_LEAD: "Leads",
  IMPORTED_LEAD: "Leads",
  LEAD: "Leads",
  ADD_TO_CART: "Add to cart",
  BEGIN_CHECKOUT: "Begin checkout",
  BOOK_APPOINTMENT: "Book appointment",
  GET_DIRECTIONS: "Get directions",
  MESSAGE_LEAD: "Message leads",
  REQUEST_QUOTE: "Request quote",
  STORE_VISIT: "Store visits",
  STORE_SALE: "Store sales",
  SUBSCRIBE_PAID: "Paid subscriptions",
  OUTBOUND_CLICK: "Outbound clicks",
  ENGAGEMENT: "Engagement",
  DEFAULT: "Other",
  UNKNOWN: "Other",
  UNSPECIFIED: "Other",
};
export const conversionCategoryLabel = (c: string) => CONVERSION_CATEGORY_LABELS[c] ?? c.toLowerCase().replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase());

/** The conversion actions and categories one account holds, for the picker. */
export interface OverviewCatalogExtras {
  actions: { id: string; name: string; category: string }[];
  /** Categories with at least one action. */
  categories: { category: string; label: string; actions: number }[];
}

/** Metrics that exist only on some platforms. A catalog lists them only where the connector fills them. */
const EXTRA_ONLY: OverviewMetricKey[] = ["interactions", "interactionRate", "allConversions", "phoneCalls", "searchImpressionShare", "contentImpressionShare", "linkClicks", "linkCtr", "linkCpc", "landingPageViews", "costPerLandingPageView", "purchases", "costPerPurchase", "leads", "costPerLead", "postEngagement", "reach", "frequency", "costPerReach"];
export const EXTRA_COUNTERS = ["interactions", "allConversions", "phoneCalls", "linkClicks", "landingPageViews", "purchases", "leads", "postEngagement"] as const;

/** The additive counters some connectors store beyond the common ones, for one day or a whole range. */
export interface ExtraTotals {
  interactions: number | null;
  allConversions: number | null;
  phoneCalls: number | null;
  /** Meta's own counters; null until a day is synced with them. */
  linkClicks?: number | null;
  landingPageViews?: number | null;
  purchases?: number | null;
  leads?: number | null;
  postEngagement?: number | null;
  /** Meta rows that have the counters: their impressions, and their spend against all Meta spend, so cost per X ignores days without them. */
  metaImpCovered?: number;
  metaSpendCovered?: number;
  metaSpendAll?: number;
  /** Impressions and conversions on only the days that have interactions, so rates ignore days synced before we stored them. */
  impCovered: number;
  convCovered: number;
  /** Counters of platforms that keep them in `extra` (LinkedIn, Microsoft, Snapchat, Pinterest), summed over days that have them. */
  counters?: Record<string, number>;
  /** Totals of those same days, so ratios ignore days synced before the counters. Spend is raw (account currency) against all spend. */
  cov?: { imp: number; clicks: number; conv: number; videoViews: number; spendCov: number; spendAll: number };
  /** Per action / category conversions asked for (`conv:action:123`), for one day or the range. */
  dyn?: Record<string, number>;
  /** Whole-range numbers (impression share); only on the range totals. */
  live?: Record<string, number | null>;
}

export type OverviewValues = MetricSet & Record<string, number | null>;

function addPlatformCounters(out: OverviewValues, set: MetricSet, ex: ExtraTotals | null | undefined, scope: LayoutScope) {
  const spec = scope === "ALL" ? null : counterSpecs(scope);
  if (!spec) return;
  const share = ex?.cov?.spendAll ? ex.cov.spendCov / ex.cov.spendAll : 0;
  const synced = !!ex?.counters && !!ex.cov && ex.cov.imp + ex.cov.clicks > 0;
  const side = (name: string): number | null => {
    if (!synced || !ex) return null;
    if (name === "spend") return set.spend * share;
    if (name === "impressions") return ex.cov!.imp;
    if (name === "clicks") return ex.cov!.clicks;
    if (name === "conversions") return ex.cov!.conv;
    if (name === "videoViews") return ex.cov!.videoViews;
    return ex.counters![name] ?? 0;
  };
  for (const c of spec.counters) out[`${PLAT_PREFIX}${c.name}`] = side(c.name);
  for (const r of spec.ratios) out[`${PLAT_PREFIX}${r.name}`] = evalRatio(r, side);
}

const ratioOf = (n: number, d: number) => (d > 0 ? n / d : null);

/**
 * The common metrics plus a platform's extra ones. Google divides conversions by interactions
 * (not clicks), so for Google its own rate replaces ours.
 */
export function withExtras(set: MetricSet, ex: ExtraTotals | null | undefined, scope: LayoutScope): OverviewValues {
  const interactions = ex?.interactions ?? null;
  const out: OverviewValues = {
    ...set,
    interactions,
    interactionRate: interactions != null && ex ? ratioOf(interactions, ex.impCovered) : null,
    allConversions: ex?.allConversions ?? null,
    phoneCalls: ex?.phoneCalls ?? null,
  };
  if (scope === "GOOGLE" && interactions != null && ex) out.conversionRate = ratioOf(ex.convCovered, interactions);
  for (const [k, v] of Object.entries(ex?.dyn ?? {})) out[k] = v;
  // Meta: counters per day, ratios against the days that have them. Costs use the spend of those days in the workspace currency.
  const lc = ex?.linkClicks ?? null;
  const share = ex?.metaSpendAll ? (ex.metaSpendCovered ?? 0) / ex.metaSpendAll : 0;
  const coveredSpend = set.spend * share;
  out.linkClicks = lc;
  out.linkCtr = lc != null && ex ? ratioOf(lc, ex.metaImpCovered ?? 0) : null;
  out.linkCpc = lc != null ? ratioOf(coveredSpend, lc) : null;
  out.landingPageViews = ex?.landingPageViews ?? null;
  out.costPerLandingPageView = ex?.landingPageViews != null ? ratioOf(coveredSpend, ex.landingPageViews) : null;
  out.purchases = ex?.purchases ?? null;
  out.costPerPurchase = ex?.purchases != null ? ratioOf(coveredSpend, ex.purchases) : null;
  out.leads = ex?.leads ?? null;
  out.costPerLead = ex?.leads != null ? ratioOf(coveredSpend, ex.leads) : null;
  out.postEngagement = ex?.postEngagement ?? null;
  addPlatformCounters(out, set, ex, scope);
  for (const k of LIVE_METRIC_KEYS) out[k] = ex?.live?.[k] ?? null;
  // Reach is for the range; frequency and its cost follow from it and the range's impressions and spend.
  const reach = ex?.live?.reach ?? null;
  out.frequency = reach ? ratioOf(set.impressions, reach) : null;
  out.costPerReach = reach ? (set.spend / reach) * 1000 : null;
  return out;
}

type Names = Partial<Record<OverviewMetricKey, string | { label: string; hint?: string; note?: string }>>;

interface PlatformSpec {
  pickerTitle: string;
  names: Names;
  recommended: OverviewMetricKey[];
  /** Group titles; platforms group the same stored metrics in their own words. */
  groups?: { id: string; title: string; keys: OverviewMetricKey[] }[];
  hasVideo?: boolean;
}

const STANDARD_GROUPS: { id: string; title: string; keys: OverviewMetricKey[] }[] = [
  { id: "performance", title: "Performance", keys: ["clicks", "impressions", "ctr", "cpc", "cpm", "spend"] },
  { id: "conversions", title: "Conversions", keys: ["conversions", "cpa", "conversionRate"] },
  { id: "value", title: "Conversion value", keys: ["conversionValue", "roas"] },
];

const DEFAULT_CARDS: OverviewMetricKey[] = ["spend", "conversionValue", "roas", "conversions", "cpa", "ctr", "cpc", "impressions"];
const DEFAULT_GRAPH: OverviewMetricKey[] = ["spend", "conversionValue"];


const SPECS: Partial<Record<Platform, PlatformSpec>> = {
  GOOGLE: {
    pickerTitle: "Modify metrics",
    recommended: ["clicks", "impressions", "cpc", "spend"],
    names: {
      spend: { label: "Cost", hint: "The total amount you were charged for clicks or impressions." },
      cpc: { label: "Avg. CPC", hint: "Average cost per click." },
      cpa: { label: "Cost / conv.", hint: "Cost divided by conversions." },
      conversionRate: { label: "Conv. rate", hint: "Conversions divided by interactions." },
      interactions: { label: "Interactions", hint: "The main action people take on your ad: clicks for text and shopping ads, views for video ads." },
      interactionRate: { label: "Interaction rate", hint: "How often people interact with your ad after it is shown: interactions divided by impressions." },
      allConversions: { label: "All conv.", hint: "Conversions from all actions, including the ones not counted in Conversions." },
      phoneCalls: { label: "Phone calls", hint: "Calls from call assets and call-only ads." },
      conversionValue: { label: "Conv. value", hint: "The total value of your conversions." },
      roas: { label: "Conv. value / cost", hint: "Conversion value divided by cost." },
      videoViews: { label: "Video views", hint: "Views of your video ads." },
    },
    groups: [
      { id: "performance", title: "Performance", keys: ["clicks", "impressions", "ctr", "cpc", "spend", "interactions", "interactionRate", "cpm"] },
      { id: "conversions", title: "Conversions", keys: ["conversions", "cpa", "conversionRate", "allConversions"] },
      { id: "value", title: "Conversion value", keys: ["conversionValue", "roas"] },
      { id: "competitive", title: "Competitive Metrics", keys: ["searchImpressionShare", "contentImpressionShare"] },
      { id: "calls", title: "Call details", keys: ["phoneCalls"] },
    ],
    hasVideo: true,
  },
  META: {
    pickerTitle: "Customize columns",
    recommended: ["spend", "impressions", "clicks", "cpc", "ctr", "cpm"],
    names: {
      spend: { label: "Amount spent", hint: "The estimated total amount of money you've spent." },
      clicks: { label: "Clicks (all)", hint: "The number of clicks on your ads." },
      ctr: { label: "CTR (all)", hint: "Clicks (all) divided by impressions." },
      cpc: { label: "CPC (all)", hint: "Amount spent divided by clicks (all)." },
      cpm: { label: "CPM", hint: "Cost per 1,000 impressions." },
      conversions: { label: "Conversions", hint: "Purchases and leads Meta reports.", note: "Meta's Results depends on each ad set's goal; this adds purchases and leads." },
      cpa: { label: "Cost per conversion", hint: "Amount spent divided by conversions." },
      conversionValue: { label: "Conversion value", hint: "Value of the purchases Meta reports." },
      roas: { label: "ROAS", hint: "Conversion value divided by amount spent." },
      videoViews: { label: "Video plays", hint: "Video plays." },
    },
    groups: [
      { id: "performance", title: "Performance", keys: ["spend", "impressions", "reach", "frequency", "cpm", "costPerReach"] },
      { id: "clicks", title: "Clicks", keys: ["clicks", "ctr", "cpc", "linkClicks", "linkCtr", "linkCpc", "landingPageViews", "costPerLandingPageView"] },
      { id: "engagement", title: "Engagement", keys: ["postEngagement"] },
      { id: "conversions", title: "Conversions", keys: ["conversions", "cpa", "conversionRate", "purchases", "costPerPurchase", "leads", "costPerLead", "conversionValue", "roas"] },
    ],
    hasVideo: true,
  },
  LINKEDIN: { pickerTitle: "Edit columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc"], names: { conversionValue: "Conversion value", conversions: "Conversions" }, hasVideo: true },
  MICROSOFT: { pickerTitle: "Columns", recommended: ["clicks", "impressions", "ctr", "cpc", "spend"], names: { spend: "Spend", cpc: "Avg. CPC", cpa: "Cost / conv.", conversionValue: "Revenue", roas: "Return on ad spend" }, hasVideo: true },
  TIKTOK: { pickerTitle: "Customize columns", recommended: ["spend", "cpc", "cpm", "impressions", "clicks", "ctr"], names: { spend: "Cost", cpc: "CPC (destination)", clicks: "Clicks (destination)", ctr: "CTR (destination)", conversions: "Conversions", cpa: "Cost per conversion", conversionRate: "Conversion rate (CVR)", videoViews: "Video views" }, hasVideo: true },
  SNAPCHAT: { pickerTitle: "Customize columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc"], names: { clicks: "Swipe ups", ctr: "Swipe-up rate", cpc: "eCPSU", conversionValue: "Purchases value", roas: "ROAS", videoViews: "Video views" }, hasVideo: true },
  PINTEREST: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc", "cpm"], names: { clicks: "Pin clicks", ctr: "Pin click rate", cpc: "CPC", cpm: "eCPM", videoViews: "Video 3-sec views" }, hasVideo: true },
  AMAZON: { pickerTitle: "Columns", recommended: ["spend", "clicks", "impressions", "conversions", "conversionValue", "roas"], names: { spend: "Spend", conversions: "Orders", conversionValue: "Sales", cpa: "Cost per order", conversionRate: "Order rate", roas: "ROAS" } },
  X: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc"], names: { spend: "Spend", clicks: "Link clicks", cpc: "Cost per link click", ctr: "Link click rate", videoViews: "Video views" }, hasVideo: true },
  APPLE: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc", "conversions"], names: { clicks: "Taps", ctr: "TTR", cpc: "Avg CPT", cpm: "Avg CPM", conversions: "Installs", cpa: "CPA", conversionRate: "Conversion rate" } },
  SPOTIFY: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc"], names: {} },
  CRITEO: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc", "conversions"], names: { impressions: "Displays", spend: "Cost", conversions: "Sales", conversionValue: "Revenue", cpa: "CPO", roas: "ROAS" } },
  TABOOLA: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc", "cpm"], names: { spend: "Spent", cpc: "CPC", conversions: "Conversions", cpa: "CPA" } },
  OUTBRAIN: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc"], names: { spend: "Spend", cpc: "CPC", conversions: "Conversions", cpa: "CPA" } },
  TRADEDESK: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpm"], names: { spend: "Advertiser cost", cpm: "aCPM" }, hasVideo: true },
  YAHOO: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc", "cpm"], names: {}, hasVideo: true },
  REDDIT: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc"], names: {}, hasVideo: true },
  QUORA: { pickerTitle: "Columns", recommended: ["spend", "impressions", "clicks", "ctr", "cpc"], names: {} },
};

function describe(key: OverviewMetricKey, names: Names): CatalogMetric {
  const base = BASE[key];
  const n = names[key];
  if (!n) return { key, ...base };
  if (typeof n === "string") return { key, label: n, hint: base.hint };
  return { key, label: n.label, hint: n.hint ?? base.hint, ...(n.note ? { note: n.note } : {}) };
}

function build(scope: LayoutScope): PlatformCatalog {
  const spec = scope === "ALL" ? undefined : SPECS[scope];
  const names = spec?.names ?? {};
  const groups = (spec?.groups ?? STANDARD_GROUPS).map((g) => ({ id: g.id, title: g.title, keys: [...g.keys] }));
  if (spec?.hasVideo || scope === "ALL") groups.push({ id: "video", title: "Video", keys: ["videoViews"] });
  const own = scope === "ALL" ? null : counterSpecs(scope);
  const nameOf = new Map<string, { label: string; hint: string }>();
  if (own) {
    for (const item of [...own.counters, ...own.ratios]) {
      const key = `${PLAT_PREFIX}${item.name}`;
      nameOf.set(key, { label: item.label, hint: item.hint });
      const title = item.group;
      const existing = groups.find((g) => g.title === title);
      if (existing) existing.keys.push(key as OverviewMetricKey);
      else groups.push({ id: title.toLowerCase().replace(/\W+/g, "-"), title, keys: [key as OverviewMetricKey] });
    }
  }
  const have = new Set(groups.flatMap((g) => g.keys));
  // A spec's own grouping might skip a metric; it still has to be reachable.
  const missing = OVERVIEW_METRIC_KEYS.filter((k) => !have.has(k) && !EXTRA_ONLY.includes(k) && (k !== "videoViews" || spec?.hasVideo || scope === "ALL"));
  if (missing.length) groups.push({ id: "more", title: "More", keys: missing });
  return {
    scope,
    pickerTitle: spec?.pickerTitle ?? "Modify metrics",
    groups: groups.map((g) => ({ id: g.id, title: g.title, metrics: g.keys.map((k) => (nameOf.has(k) ? { key: k, ...nameOf.get(k)! } : describe(k, names))) })),
    defaults: [...DEFAULT_CARDS],
    recommended: spec?.recommended ?? ["spend", "impressions", "clicks", "ctr", "cpc"],
    defaultGraph: [...DEFAULT_GRAPH],
  };
}

const CACHE = new Map<LayoutScope, PlatformCatalog>();

/** The catalog of one platform, or of "ALL" for the page without a platform filter. */
export function platformCatalog(scope: LayoutScope): PlatformCatalog {
  let c = CACHE.get(scope);
  if (!c) {
    c = build(scope);
    CACHE.set(scope, c);
  }
  return c;
}

/** Which entry of METRIC_FORMATS formats a card: per-action conversions like `conversions`, their value like `conversionValue`. */
export function metricFormatKey(key: string, scope: LayoutScope = "ALL"): string {
  const kind = metricKind(scope, key);
  if (kind) return kind === "money" ? "cpc" : kind === "percent" ? "ctr" : "impressions";
  const d = parseDynamicKey(key);
  return d ? (d.kind === "conv" ? "conversions" : "conversionValue") : key;
}

/** Name of any card: the platform's own for fixed metrics, the action or category name for per-action ones. */
export function cardLabel(scope: LayoutScope, key: string, extras?: OverviewCatalogExtras | null): string {
  const d = parseDynamicKey(key);
  if (!d) return metricInfo(scope, key).label;
  const name = d.by === "action" ? (extras?.actions.find((a) => a.id === d.id)?.name ?? `Action ${d.id}`) : conversionCategoryLabel(d.id);
  return d.kind === "conv" ? name : `${name} (value)`;
}

/** Count, money or percent: what axis and format a card belongs to. */
export function metricKind(scope: LayoutScope, key: string): CounterKind | "ratio" | null {
  const item = scope === "ALL" ? null : platItem(scope, key);
  return item ? item.kind : null;
}

/** Whether a card has a daily line to draw. Whole-range numbers (impression share) don't. */
export const hasDailyLine = (key: string) => !isLiveMetric(key);

/** The platform's own name and hint for one metric. */
export function metricInfo(scope: LayoutScope, key: string): CatalogMetric {
  for (const g of platformCatalog(scope).groups) {
    const m = g.metrics.find((x) => x.key === key);
    if (m) return m;
  }
  return { key, ...(BASE[key as OverviewMetricKey] ?? { label: key, hint: "" }) };
}

export function catalogKeys(scope: LayoutScope): string[] {
  return platformCatalog(scope).groups.flatMap((g) => g.metrics.map((m) => m.key));
}

export interface OverviewLayout {
  scope: LayoutScope;
  /** Fixed metric keys and, on Google, per-action / per-category keys. */
  cards: string[];
  graph: string[];
  /** False when this is the default, nothing saved. */
  custom: boolean;
}

const cardKey = z.string().refine((k) => (OVERVIEW_METRIC_KEYS as readonly string[]).includes(k) || isDynamicKey(k) || isPlatKey(k), "Unknown metric");
export const overviewLayoutSchema = z.object({
  cards: z.array(cardKey).max(MAX_CARDS),
  graph: z.array(cardKey).max(MAX_GRAPH),
});
export type OverviewLayoutInput = z.infer<typeof overviewLayoutSchema>;

/** Drops repeats and metrics the platform doesn't offer; keeps the user's order. */
export function cleanLayout(scope: LayoutScope, input: { cards: readonly string[]; graph: readonly string[] }): { cards: string[]; graph: string[] } {
  const allowed = new Set<string>(catalogKeys(scope));
  const ok = (k: string) => allowed.has(k) || (scope === "GOOGLE" && isDynamicKey(k));
  const pick = (list: readonly string[], max: number) => [...new Set(list)].filter(ok).slice(0, max);
  return { cards: pick(input.cards, MAX_CARDS), graph: pick(input.graph, MAX_GRAPH) };
}

export function defaultLayout(scope: LayoutScope): OverviewLayout {
  const c = platformCatalog(scope);
  const ok = new Set(catalogKeys(scope));
  return { scope, cards: c.defaults.filter((k) => ok.has(k)), graph: c.defaultGraph.filter((k) => ok.has(k)), custom: false };
}

export const isLayoutScope = (v: string): v is LayoutScope => (LAYOUT_SCOPES as readonly string[]).includes(v);
