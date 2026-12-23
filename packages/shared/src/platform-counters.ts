import type { Platform } from "./platforms";

/**
 * Counters a platform reports beyond the common ones. They are stored per day in `metrics_daily.extra`
 * (a JSON map name → number), so a new one needs no migration, and the Overview shows them under the
 * names the platform's own column picker uses. Only additive counts go here: ratios are worked out from sums.
 */

export type CounterKind = "count" | "money" | "percent";

export interface CounterSpec {
  /** Key in `extra` and the part after `plat:` in a card key. */
  name: string;
  label: string;
  hint: string;
  group: string;
}

/** A ratio of two sums. `a` / `b` × `scale`; each side is a counter name or one of the common totals. */
export interface RatioSpec {
  name: string;
  label: string;
  hint: string;
  group: string;
  kind: CounterKind;
  a: string;
  b: string;
  scale?: number;
}

export interface PlatformCounterSpec {
  counters: CounterSpec[];
  ratios: RatioSpec[];
}

export const COMMON_BASES = ["impressions", "clicks", "spend", "conversions", "conversionValue", "videoViews"] as const;

export const PLATFORM_COUNTERS: Partial<Record<Platform, PlatformCounterSpec>> = {
  LINKEDIN: {
    counters: [
      { name: "leads", label: "Leads", hint: "Leads from LinkedIn Lead Gen Forms.", group: "Lead generation" },
      { name: "leadFormOpens", label: "Lead form opens", hint: "Times a Lead Gen Form was opened.", group: "Lead generation" },
      { name: "engagements", label: "Total engagements", hint: "Clicks, reactions, comments, shares and follows on the ad.", group: "Engagement" },
      { name: "videoCompletions", label: "Video completions", hint: "Videos watched to the end.", group: "Video" },
    ],
    ratios: [
      { name: "costPerLead", label: "Cost per lead", hint: "Amount spent divided by leads.", group: "Lead generation", kind: "money", a: "spend", b: "leads" },
      { name: "leadFormCompletionRate", label: "Lead form completion rate", hint: "Leads divided by lead form opens.", group: "Lead generation", kind: "percent", a: "leads", b: "leadFormOpens" },
      { name: "engagementRate", label: "Engagement rate", hint: "Total engagements divided by impressions.", group: "Engagement", kind: "percent", a: "engagements", b: "impressions" },
      { name: "costPerEngagement", label: "Cost per engagement", hint: "Amount spent divided by total engagements.", group: "Engagement", kind: "money", a: "spend", b: "engagements" },
      { name: "videoCompletionRate", label: "Video completion rate", hint: "Video completions divided by video views.", group: "Video", kind: "percent", a: "videoCompletions", b: "videoViews" },
    ],
  },
  MICROSOFT: {
    counters: [
      { name: "allConversions", label: "All conv.", hint: "Conversions from every goal, including ones not counted in Conversions.", group: "Conversions" },
      { name: "viewThroughConversions", label: "View-through conversions", hint: "Conversions by people who saw but did not click an ad.", group: "Conversions" },
      { name: "allRevenue", label: "All revenue", hint: "Revenue from all conversions.", group: "Conversion value" },
    ],
    ratios: [
      { name: "costPerAllConversion", label: "Cost per all conv.", hint: "Amount spent divided by all conversions.", group: "Conversions", kind: "money", a: "spend", b: "allConversions" },
      { name: "allReturnOnAdSpend", label: "All return on ad spend", hint: "All revenue divided by amount spent.", group: "Conversion value", kind: "count", a: "allRevenue", b: "spend" },
    ],
  },
  SNAPCHAT: {
    counters: [
      { name: "videoQ1", label: "Video views at 25%", hint: "Videos watched to 25%.", group: "Video" },
      { name: "videoQ2", label: "Video views at 50%", hint: "Videos watched to 50%.", group: "Video" },
      { name: "videoQ3", label: "Video views at 75%", hint: "Videos watched to 75%.", group: "Video" },
      { name: "videoCompletions", label: "Video views at 100%", hint: "Videos watched to the end.", group: "Video" },
      { name: "shares", label: "Shares", hint: "Times the ad was shared.", group: "Engagement" },
      { name: "saves", label: "Saves", hint: "Times the ad was saved.", group: "Engagement" },
    ],
    ratios: [{ name: "videoCompletionRate", label: "Video completion rate", hint: "Video views at 100% divided by video views.", group: "Video", kind: "percent", a: "videoCompletions", b: "videoViews" }],
  },
  APPLE: {
    counters: [
      { name: "tapInstalls", label: "Tap installs", hint: "Installs by people who tapped the ad.", group: "Installs" },
      { name: "viewInstalls", label: "View installs", hint: "Installs by people who saw the ad but did not tap it.", group: "Installs" },
      { name: "newDownloads", label: "New downloads", hint: "First-time downloads of your app.", group: "Installs" },
      { name: "redownloads", label: "Redownloads", hint: "People who had the app before and downloaded it again.", group: "Installs" },
    ],
    ratios: [
      { name: "costPerNewDownload", label: "Cost per new download", hint: "Amount spent divided by new downloads.", group: "Installs", kind: "money", a: "spend", b: "newDownloads" },
      { name: "installRate", label: "Conversion rate (installs per tap)", hint: "Tap installs divided by taps.", group: "Installs", kind: "percent", a: "tapInstalls", b: "clicks" },
    ],
  },
  X: {
    counters: [
      { name: "engagements", label: "Engagements", hint: "All the ways people interact with the post: likes, reposts, replies, clicks, follows.", group: "Engagement" },
      { name: "likes", label: "Likes", hint: "Likes on the promoted post.", group: "Engagement" },
      { name: "reposts", label: "Reposts", hint: "Reposts of the promoted post.", group: "Engagement" },
      { name: "replies", label: "Replies", hint: "Replies to the promoted post.", group: "Engagement" },
      { name: "linkClicks", label: "Link clicks", hint: "Clicks on the link in the post.", group: "Performance" },
    ],
    ratios: [
      { name: "engagementRate", label: "Engagement rate", hint: "Engagements divided by impressions.", group: "Engagement", kind: "percent", a: "engagements", b: "impressions" },
      { name: "costPerEngagement", label: "Cost per engagement", hint: "Amount spent divided by engagements.", group: "Engagement", kind: "money", a: "spend", b: "engagements" },
      { name: "costPerLinkClick", label: "Cost per link click", hint: "Amount spent divided by link clicks.", group: "Performance", kind: "money", a: "spend", b: "linkClicks" },
    ],
  },
  TABOOLA: {
    counters: [{ name: "visibleImpressions", label: "Visible impressions", hint: "Ads that were actually in view. Taboola's own screens call this Impressions.", group: "Performance" }],
    ratios: [
      { name: "visibleCtr", label: "Visible CTR", hint: "Clicks divided by visible impressions.", group: "Performance", kind: "percent", a: "clicks", b: "visibleImpressions" },
      { name: "visibleCpm", label: "Visible CPM", hint: "Amount spent per 1,000 visible impressions.", group: "Performance", kind: "money", a: "spend", b: "visibleImpressions", scale: 1000 },
    ],
  },
  OUTBRAIN: {
    counters: [{ name: "totalConversions", label: "Total conversions", hint: "Click-through and view-through conversions, as Outbrain's own screens total them.", group: "Conversions" }],
    ratios: [
      { name: "costPerTotalConversion", label: "Cost per total conversion", hint: "Amount spent divided by total conversions.", group: "Conversions", kind: "money", a: "spend", b: "totalConversions" },
      { name: "totalConversionRate", label: "Total conversion rate", hint: "Total conversions divided by clicks.", group: "Conversions", kind: "percent", a: "totalConversions", b: "clicks" },
    ],
  },
  PINTEREST: {
    counters: [
      { name: "outboundClicks", label: "Outbound clicks", hint: "Clicks that take people to your website.", group: "Performance" },
      { name: "engagements", label: "Total engagements", hint: "All actions people take on the Pin: saves, clicks, closeups.", group: "Engagement" },
      { name: "videoCompletions", label: "Video views at 100%", hint: "Videos watched to the end.", group: "Video" },
    ],
    ratios: [
      { name: "outboundCtr", label: "Outbound click-through rate", hint: "Outbound clicks divided by impressions.", group: "Performance", kind: "percent", a: "outboundClicks", b: "impressions" },
      { name: "costPerOutboundClick", label: "Cost per outbound click", hint: "Amount spent divided by outbound clicks.", group: "Performance", kind: "money", a: "spend", b: "outboundClicks" },
      { name: "engagementRate", label: "Engagement rate", hint: "Total engagements divided by impressions.", group: "Engagement", kind: "percent", a: "engagements", b: "impressions" },
      { name: "costPerEngagement", label: "Cost per engagement", hint: "Amount spent divided by total engagements.", group: "Engagement", kind: "money", a: "spend", b: "engagements" },
    ],
  },
};
export const PLAT_PREFIX = "plat:";
export const isPlatKey = (k: string) => k.startsWith(PLAT_PREFIX) && /^plat:[A-Za-z0-9]{1,40}$/.test(k);

export function counterSpecs(platform: string): PlatformCounterSpec | null {
  return PLATFORM_COUNTERS[platform as Platform] ?? null;
}

/** Looks up a `plat:` key on one platform: a counter or a ratio. */
export function platItem(platform: string, key: string): { kind: CounterKind; spec: CounterSpec | RatioSpec; ratio: boolean } | null {
  const spec = counterSpecs(platform);
  if (!spec || !isPlatKey(key)) return null;
  const name = key.slice(PLAT_PREFIX.length);
  const c = spec.counters.find((x) => x.name === name);
  if (c) return { kind: "count", spec: c, ratio: false };
  const r = spec.ratios.find((x) => x.name === name);
  return r ? { kind: r.kind, spec: r, ratio: true } : null;
}

/** Totals a ratio can read: the common sums (covered days only) plus the counters. */
export function evalRatio(r: RatioSpec, side: (name: string) => number | null): number | null {
  const a = side(r.a);
  const b = side(r.b);
  if (a == null || b == null || b <= 0) return null;
  return (a / b) * (r.scale ?? 1);
}
