/**
 * GA4 + Google Search Console import: settings, the paid / organic channel split, branded queries and the DTOs.
 *
 * APIs (read-only):
 *  - GA4 Data API runReport: https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport
 *  - GA4 Admin API accountSummaries.list: https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/accountSummaries/list
 *  - Search Console searchAnalytics.query: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
 *  - Search Console sites.list: https://developers.google.com/webmaster-tools/v1/sites/list
 */
import { z } from "zod";

/** Days the first GA4 import reaches back (GA4 keeps more, but tokens are limited: 200,000 per property per day). */
export const GA4_BACKFILL_DAYS = 400;
/** Search Console keeps about 16 months of performance data. */
export const GSC_BACKFILL_DAYS = 486;
/** Each daily sync re-reads this many recent days (GA4 settles in ~2 days; Search Console data arrives 2–3 days late). */
export const GA4_REFRESH_DAYS = 4;
export const GSC_REFRESH_DAYS = 5;
/** Search Console returns at most 25,000 rows per request and exposes at most 50,000 per day per search type. */
export const GSC_PAGE_ROWS = 25_000;
export const GSC_DAILY_ROW_CAP = 50_000;
/** Query and page rows kept per day (the rest still count in the site total). */
export const GSC_ROWS_PER_DAY_DEFAULT = 5_000;
/** GA4 rows per request page (the API caps a response at 250,000). */
export const GA4_PAGE_ROWS = 100_000;

export const searchAnalyticsLinkSchema = z.object({
  connectionId: z.string().min(1).max(40).nullable().optional(),
  ga4Property: z
    .string()
    .regex(/^properties\/\d+$/, "Pick a GA4 property")
    .nullable()
    .optional(),
  ga4PropertyName: z.string().max(200).nullable().optional(),
  gscSiteUrl: z.string().max(300).nullable().optional(),
  brandTerms: z.array(z.string().trim().min(2).max(60)).max(30).optional(),
});
export type SearchAnalyticsLinkInput = z.infer<typeof searchAnalyticsLinkSchema>;

export const searchReportQuerySchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine((v) => v.from <= v.to, { message: "The start date must be before the end date", path: ["from"] });

// ───────── Channels ─────────

export type TrafficClass = "paid" | "organic" | "other";

/** GA4's default channel groups as paid, organic (search, social, video, shopping) or other (direct, referral, email…). */
export function classifyChannelGroup(group: string): TrafficClass {
  const g = group.toLowerCase();
  if (g.startsWith("paid") || g === "display" || g === "cross-network" || g === "audio" || g === "affiliates") return "paid";
  if (g.startsWith("organic")) return "organic";
  return "other";
}

/** Lowercase, single spaces, no surrounding punctuation: how queries are matched. */
export const normalizeQuery = (q: string) => q.toLowerCase().replace(/[“”"'`]/g, "").replace(/\s+/g, " ").trim();

/** A query is branded when it contains any brand term (as written, or with the spaces taken out: "my brand" ~ "mybrand"). */
export function isBrandedQuery(query: string, terms: readonly string[]): boolean {
  const q = normalizeQuery(query);
  const squashed = q.replace(/\s/g, "");
  return terms.some((t) => {
    const term = normalizeQuery(t);
    return term.length > 0 && (q.includes(term) || squashed.includes(term.replace(/\s/g, "")));
  });
}

/** Brand terms from free text (comma or new line separated), cleaned and de-duplicated. */
export function parseBrandTerms(text: string): string[] {
  return [...new Set(text.split(/[,\n]/).map(normalizeQuery).filter((t) => t.length >= 2))].slice(0, 30);
}

/** GA4 dates come as YYYYMMDD. */
export const ga4Date = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d);

// ───────── DTOs ─────────

export interface Ga4PropertyOption {
  property: string;
  name: string;
  account: string;
}

export interface GscSiteOption {
  siteUrl: string;
  permissionLevel: string;
}

export interface SearchAnalyticsConnectionDTO {
  id: string;
  email: string | null;
  status: string;
  lastError: string | null;
  scopes: { analytics: boolean; searchConsole: boolean };
}

export interface SearchAnalyticsLinkDTO {
  connectionId: string | null;
  ga4Property: string | null;
  ga4PropertyName: string | null;
  ga4Currency: string | null;
  gscSiteUrl: string | null;
  brandTerms: string[];
  syncStatus: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  ga4OldestDay: string | null;
  gscOldestDay: string | null;
  nextSyncAt: string | null;
}

export interface SearchAnalyticsSetupDTO {
  configured: boolean;
  connections: SearchAnalyticsConnectionDTO[];
  link: SearchAnalyticsLinkDTO | null;
  canEdit: boolean;
}

export interface SearchQueryRow {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  branded: boolean;
}

export interface SearchPageRow {
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface OverlapRow {
  query: string;
  organicClicks: number;
  organicImpressions: number;
  position: number;
  paidSessions: number;
  paidKeyEvents: number;
  /** Where the paid query was seen: GA4 (Google Ads query) or the Ashniva tracker (utm_term on paid visits) */
  paidSource: "ga4" | "tracker" | "both";
  branded: boolean;
  /** A plain hint: ranking top 3 on a branded term while also paying for it is the classic place to test cutting ads */
  hint: string | null;
}

export interface ChannelSplitRow {
  key: TrafficClass;
  label: string;
  sessions: number;
  engagedSessions: number;
  keyEvents: number;
  revenue: number;
  share: number;
}

export interface TrackerComparisonDTO {
  siteId: string | null;
  siteName: string | null;
  days: { date: string; ga4: number; tracker: number }[];
  ga4Sessions: number;
  trackerSessions: number;
  /** tracker ÷ GA4 − 1 */
  differencePct: number | null;
  note: string;
}

export interface SearchAnalyticsReportDTO {
  range: { from: string; to: string };
  currency: string;
  hasGa4: boolean;
  hasGsc: boolean;
  overview: {
    split: ChannelSplitRow[];
    daily: { date: string; paid: number; organic: number; other: number }[];
    totals: { sessions: number; users: number; engagedSessions: number; keyEvents: number; revenue: number; engagementRate: number | null };
    channels: { channelGroup: string; class: TrafficClass; sessions: number; keyEvents: number; revenue: number }[];
    campaigns: { campaign: string; source: string; medium: string; sessions: number; keyEvents: number; revenue: number }[];
    landingPages: { page: string; sessions: number; engagedSessions: number; keyEvents: number; revenue: number }[];
  } | null;
  search: {
    totals: { clicks: number; impressions: number; ctr: number | null; position: number | null };
    daily: { date: string; clicks: number; impressions: number }[];
    topQueries: SearchQueryRow[];
    topPages: SearchPageRow[];
    branded: { clicks: number; impressions: number; share: number | null; queries: number };
    nonBranded: { clicks: number; impressions: number; queries: number };
    /** Clicks Search Console counts for the site but leaves out of the per-query rows (anonymized queries) */
    hiddenClicks: number;
    brandTermsSet: boolean;
  } | null;
  overlap: OverlapRow[];
  tracker: TrackerComparisonDTO | null;
  /** The newest day with data in each source */
  freshness: { ga4: string | null; gsc: string | null };
}
