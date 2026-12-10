/**
 * Creative analytics: one fixed, versioned taxonomy that AI (or a person) uses to tag every ad creative and
 * every competitor ad, plus the DTOs for "what works" and competitor tracking.
 *
 * Bump CREATIVE_TAXONOMY_VERSION whenever a dimension or value changes meaning: AI tags of an older version
 * are re-tagged by the worker; a person's own edits are kept (values the new version no longer has are dropped
 * when they are read).
 */
import { z } from "zod";
import type { Platform } from "./platforms";

export const CREATIVE_TAXONOMY_VERSION = 1;

export interface TagValue {
  value: string;
  label: string;
  /** One line for the AI and the edit form */
  hint?: string;
}

export interface TagDimension {
  key: CreativeTagDimension;
  label: string;
  /** Several values at once (colors); everything else takes exactly one value */
  multi: boolean;
  /** Needs the picture: unknown when only text was seen (competitor ads) */
  visual: boolean;
  values: readonly TagValue[];
}

export const CREATIVE_TAG_DIMENSIONS = ["hook", "offer", "format", "people", "product", "colors", "textAmount", "cta", "language", "tone", "production"] as const;
export type CreativeTagDimension = (typeof CREATIVE_TAG_DIMENSIONS)[number];

const UNKNOWN: TagValue = { value: "unknown", label: "Can't tell", hint: "Not visible or not enough to judge" };

export const CREATIVE_TAXONOMY: readonly TagDimension[] = [
  {
    key: "hook",
    label: "Hook",
    multi: false,
    visual: false,
    values: [
      { value: "question", label: "Question", hint: "Opens with a question to the viewer" },
      { value: "bold_claim", label: "Bold claim", hint: "A strong promise or result up front" },
      { value: "problem", label: "Problem / pain", hint: "Names a problem the viewer has" },
      { value: "offer_first", label: "Offer first", hint: "Leads with the price, discount or deal" },
      { value: "social_proof", label: "Social proof", hint: "Reviews, ratings, customer counts, press" },
      { value: "demo", label: "Product demo", hint: "Shows the product in use" },
      { value: "testimonial", label: "Testimonial", hint: "A customer speaking about the product" },
      { value: "curiosity", label: "Curiosity", hint: "Teases something the viewer wants to find out" },
      { value: "news", label: "New / launch", hint: "Announces something new" },
      { value: "none", label: "No clear hook" },
    ],
  },
  {
    key: "offer",
    label: "Offer",
    multi: false,
    visual: false,
    values: [
      { value: "discount", label: "Discount", hint: "Percent or amount off, sale price" },
      { value: "free", label: "Free item / free trial", hint: "Something given for free (not shipping)" },
      { value: "emi", label: "EMI / pay later", hint: "No-cost EMI, instalments, buy now pay later" },
      { value: "bogo", label: "Buy one get one", hint: "BOGO, combo, buy X get Y" },
      { value: "free_shipping", label: "Free delivery" },
      { value: "cashback", label: "Cashback / coupon", hint: "Cashback, coupon or promo code" },
      { value: "limited_time", label: "Limited time", hint: "Deadline or stock-limited without a price cut" },
      { value: "lead_magnet", label: "Free guide / consultation", hint: "Free quote, demo, consultation, e-book" },
      { value: "none", label: "No offer" },
    ],
  },
  {
    key: "format",
    label: "Format",
    multi: false,
    visual: true,
    values: [
      { value: "image", label: "Single image" },
      { value: "video", label: "Video" },
      { value: "carousel", label: "Carousel" },
      { value: "text_only", label: "Text only", hint: "Search ads and other ads without a picture" },
      UNKNOWN,
    ],
  },
  {
    key: "people",
    label: "People",
    multi: false,
    visual: true,
    values: [
      { value: "face", label: "Face visible", hint: "At least one person's face is clearly visible" },
      { value: "person_no_face", label: "Person, no face", hint: "Hands, body, back of a person" },
      { value: "group", label: "Group of people", hint: "Three or more people" },
      { value: "none", label: "No people" },
      UNKNOWN,
    ],
  },
  {
    key: "product",
    label: "Product shown",
    multi: false,
    visual: true,
    values: [
      { value: "yes", label: "Product shown" },
      { value: "no", label: "No product" },
      UNKNOWN,
    ],
  },
  {
    key: "colors",
    label: "Dominant colors",
    multi: true,
    visual: true,
    values: [
      { value: "red", label: "Red" },
      { value: "orange", label: "Orange" },
      { value: "yellow", label: "Yellow" },
      { value: "green", label: "Green" },
      { value: "blue", label: "Blue" },
      { value: "purple", label: "Purple" },
      { value: "pink", label: "Pink" },
      { value: "brown", label: "Brown / beige" },
      { value: "black", label: "Black" },
      { value: "white", label: "White" },
      { value: "grey", label: "Grey" },
      { value: "gold", label: "Gold / metallic" },
    ],
  },
  {
    key: "textAmount",
    label: "Text on image",
    multi: false,
    visual: true,
    values: [
      { value: "none", label: "No text", hint: "Nothing written on the picture" },
      { value: "low", label: "A few words", hint: "Up to about 5 words" },
      { value: "medium", label: "One line or two", hint: "About 6-20 words" },
      { value: "high", label: "Text-heavy", hint: "More than about 20 words, or text fills the picture" },
      UNKNOWN,
    ],
  },
  {
    key: "cta",
    label: "Call to action",
    multi: false,
    visual: false,
    values: [
      { value: "shop_now", label: "Shop / buy now" },
      { value: "learn_more", label: "Learn more" },
      { value: "sign_up", label: "Sign up / register" },
      { value: "book_now", label: "Book now", hint: "Book, reserve, schedule a visit" },
      { value: "call_now", label: "Call now" },
      { value: "whatsapp", label: "Message on WhatsApp", hint: "WhatsApp, Messenger, send message" },
      { value: "get_offer", label: "Get offer / quote" },
      { value: "download", label: "Download / install" },
      { value: "apply_now", label: "Apply now" },
      { value: "none", label: "No call to action" },
    ],
  },
  {
    key: "language",
    label: "Language",
    multi: false,
    visual: false,
    values: [
      { value: "english", label: "English" },
      { value: "hindi", label: "Hindi (Devanagari)" },
      { value: "hinglish", label: "Hinglish", hint: "Hindi in Roman script mixed with English" },
      { value: "regional", label: "Other Indian language", hint: "Tamil, Telugu, Marathi, Bengali, Gujarati…" },
      { value: "other", label: "Other language" },
    ],
  },
  {
    key: "tone",
    label: "Emotion / tone",
    multi: false,
    visual: false,
    values: [
      { value: "urgent", label: "Urgent", hint: "Hurry, last chance, ends tonight" },
      { value: "aspirational", label: "Aspirational", hint: "Lifestyle, status, the better you" },
      { value: "friendly", label: "Friendly / casual" },
      { value: "emotional", label: "Emotional", hint: "Family, festivals, nostalgia, care" },
      { value: "informative", label: "Informative", hint: "Facts, features, how it works" },
      { value: "humorous", label: "Humorous" },
      { value: "premium", label: "Premium / luxury" },
      { value: "reassuring", label: "Reassuring / trust", hint: "Safety, guarantees, certifications" },
    ],
  },
  {
    key: "production",
    label: "Production style",
    multi: false,
    visual: true,
    values: [
      { value: "ugc", label: "UGC / phone-shot", hint: "Looks filmed by a customer or creator on a phone" },
      { value: "studio", label: "Studio / professional", hint: "Professional photo or video shoot" },
      { value: "graphic", label: "Graphic / designed", hint: "Illustration, template, mostly design and text" },
      { value: "stock", label: "Stock imagery" },
      UNKNOWN,
    ],
  },
];

export const tagDimension = (key: string) => CREATIVE_TAXONOMY.find((d) => d.key === key);
export const tagValueLabel = (dim: string, value: string) => tagDimension(dim)?.values.find((v) => v.value === value)?.label ?? value;

/** Tags of one creative: every dimension → its value(s). Single-value dimensions hold one element. */
export type CreativeTags = Partial<Record<CreativeTagDimension, string[]>>;

/**
 * Keeps only dimensions and values the current taxonomy knows; single-value dimensions keep their first valid
 * value, colors at most 3. Never throws: older versions and bad AI output come out clean.
 */
export function normalizeTags(raw: unknown): CreativeTags {
  const out: CreativeTags = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const dim of CREATIVE_TAXONOMY) {
    const v = (raw as Record<string, unknown>)[dim.key];
    const list = (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((x): x is string => typeof x === "string");
    const allowed = new Set(dim.values.map((x) => x.value));
    const valid = [...new Set(list.map((x) => x.trim().toLowerCase()).filter((x) => allowed.has(x)))];
    if (!valid.length) continue;
    out[dim.key] = dim.multi ? valid.slice(0, 3) : valid.slice(0, 1);
  }
  return out;
}

/** "offer:discount" style keys, one per tag the creative has ("unknown" is left out: it says nothing about the ad). */
export function tagKeys(tags: CreativeTags): string[] {
  const out: string[] = [];
  for (const dim of CREATIVE_TAG_DIMENSIONS) for (const v of tags[dim] ?? []) if (v !== "unknown") out.push(`${dim}:${v}`);
  return out;
}

// ───────── API input ─────────

const tagListSchema = z.array(z.string().max(40)).max(12);
export const creativeTagsEditSchema = z.object({
  tags: z.partialRecord(z.enum(CREATIVE_TAG_DIMENSIONS), tagListSchema),
});
export type CreativeTagsEditInput = z.infer<typeof creativeTagsEditSchema>;

export const creativeTagRunSchema = z.object({
  /** Re-tag ads already tagged by AI too (a person's edits are always kept) */
  retag: z.boolean().default(false),
});

export const CREATIVE_METRICS = ["cpa", "ctr", "roas", "hookRate"] as const;
export type CreativeMetric = (typeof CREATIVE_METRICS)[number];

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const creativeInsightsQuerySchema = z.object({
  from: isoDay.optional(),
  to: isoDay.optional(),
  /** Tag groups with less spend (workspace currency) don't get a verdict */
  minSpend: z.coerce.number().min(0).max(1e10).optional(),
  platform: z.string().max(30).optional(),
});
export type CreativeInsightsQuery = z.infer<typeof creativeInsightsQuerySchema>;

export const creativeCompareQuerySchema = creativeInsightsQuerySchema.extend({
  a: z.string().regex(/^[a-zA-Z]+:[a-z_]+$/, "Use dimension:value"),
  b: z.string().regex(/^[a-zA-Z]+:[a-z_]+$/, "Use dimension:value").optional(),
});

// ───────── DTOs ─────────

export type TaggingStatus = "PENDING" | "DONE" | "FAILED" | "SKIPPED";
export type TaggingSource = "AI" | "CACHE" | "MANUAL";

/** A posterior / bootstrap interval with how sure we are this group beats the rest of the workspace. */
export interface MetricEstimate {
  value: number | null;
  low: number | null;
  high: number | null;
  /** P(this group is better than the rest): lower is better for CPA, higher for CTR, ROAS and hook rate */
  probBetter: number | null;
  /** Relative difference against the rest, signed so that positive is better (0.2 = 20% better) */
  lift: number | null;
}

export type Confidence = "high" | "medium" | "low" | "not_enough_data";

export interface TagStatsDTO {
  key: string;
  dimension: CreativeTagDimension;
  value: string;
  label: string;
  ads: number;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  /** Spend-weighted CTR across the group's ads */
  ctr: MetricEstimate;
  cpa: MetricEstimate;
  roas: MetricEstimate;
  /** Meta only: 3-second video plays / impressions, over video ads */
  hookRate: MetricEstimate;
  /** Share of the workspace's tagged spend */
  spendShare: number;
  enoughData: boolean;
  confidence: Confidence;
  /** Which metric the verdict uses (cpa when conversions exist, else ctr) */
  verdictMetric: CreativeMetric;
  verdict: "better" | "worse" | "same" | null;
}

export interface CreativeInsightDTO {
  key: string;
  kind: "winner" | "loser";
  metric: CreativeMetric;
  /** e.g. "Ads with a discount offer: 38% lower cost per result than your other ads (96% sure)." */
  text: string;
  liftPct: number;
  probBetter: number;
  confidence: Confidence;
}

export interface CreativeInsightsDTO {
  from: string;
  to: string;
  currency: string;
  taxonomyVersion: number;
  minSpend: number;
  /** Ads with spend in the range, and how many of them carry tags */
  adsWithSpend: number;
  adsTagged: number;
  taggedSpend: number;
  totalSpend: number;
  /** Ads waiting for (or failing) AI tags */
  pending: number;
  failed: number;
  /** Whether new ads are tagged by the worker automatically */
  autoTag: boolean;
  /** Totals of all tagged ads, the baseline every group is compared against */
  overall: { ctr: number | null; cpa: number | null; roas: number | null; hookRate: number | null; conversions: number };
  dimensions: { key: CreativeTagDimension; label: string; tags: TagStatsDTO[] }[];
  insights: CreativeInsightDTO[];
  fxNote: string | null;
  /** AI can't run right now (no key, plan, tokens): shown next to "Tag ads" */
  aiBlocked: string | null;
  holdRateNote: string;
}

export interface CreativeCompareDTO {
  metric: CreativeMetric;
  a: TagStatsDTO;
  /** The other value, or "all other tagged ads" when b is not given */
  b: TagStatsDTO;
  /** P(a better than b) on `metric` */
  probABetter: number | null;
  text: string;
}

export interface TaggedAdDTO {
  adId: string;
  adName: string;
  campaignId: string;
  campaignName: string;
  platform: Platform;
  thumbnailUrl: string | null;
  headline: string | null;
  status: TaggingStatus | "UNTAGGED";
  source: TaggingSource | null;
  tags: CreativeTags;
  taxonomyVersion: number | null;
  outdated: boolean;
  error: string | null;
  taggedAt: string | null;
  spend: number;
}

export interface CreativeTagRunDTO {
  queued: number;
  alreadyTagged: number;
  autoTag: boolean;
}

// ───────── Competitors (Meta Ad Library) ─────────

/**
 * EU member states. The Ad Library API returns commercial ads only when they reached the EU; elsewhere it only
 * returns ads about social issues, elections or politics (developers.facebook.com/docs/graph-api/reference/ads_archive).
 */
export const EU_COUNTRIES = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"] as const;
export const isEuCountry = (c: string) => (EU_COUNTRIES as readonly string[]).includes(c.toUpperCase());

export const COMPETITOR_MAX = 25;
export const COMPETITOR_PAGE_IDS_MAX = 10;

const countrySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, "Use 2-letter country codes like IN, DE or FR");

export const competitorInputSchema = z.object({
  name: z.string().trim().min(1, "Enter the competitor's name").max(120),
  website: z.string().trim().max(300).nullish(),
  /** Facebook Page IDs (numbers) or page URLs with an id in them */
  pageIds: z.array(z.string().trim().max(200)).max(COMPETITOR_PAGE_IDS_MAX).default([]),
  /** Keywords for the Ad Library search when no Page ID is known (defaults to the name) */
  searchTerms: z.string().trim().max(100).nullish(),
  countries: z.array(countrySchema).min(1, "Pick at least one country").max(10),
  active: z.boolean().default(true),
});
export type CompetitorInput = z.infer<typeof competitorInputSchema>;
export const competitorPatchSchema = competitorInputSchema.partial();

/** Pulls a numeric Page ID out of "123456789", "https://facebook.com/profile.php?id=123…" or ".../ads/library/?view_all_page_id=123". */
export function parsePageId(input: string): string | null {
  const s = input.trim();
  if (/^\d{5,20}$/.test(s)) return s;
  const m = s.match(/(?:[?&](?:id|view_all_page_id)=|facebook\.com\/(?:pages\/[^/]+\/)?)(\d{5,20})(?:\b|$)/);
  return m?.[1] ?? null;
}

/**
 * The public Ad Library search page (facebook.com/ads/library) for a competitor in one country. Used for every
 * country the API can't serve commercial ads for; we link, never scrape.
 */
export function adLibrarySearchUrl(opts: { country: string; pageId?: string | null; query?: string | null; activeOnly?: boolean }) {
  const p = new URLSearchParams({ active_status: opts.activeOnly === false ? "all" : "active", ad_type: "all", country: opts.country.toUpperCase(), media_type: "all" });
  if (opts.pageId) {
    p.set("search_type", "page");
    p.set("view_all_page_id", opts.pageId);
  } else {
    p.set("search_type", "keyword_unordered");
    p.set("q", (opts.query ?? "").slice(0, 100));
  }
  return `https://www.facebook.com/ads/library/?${p.toString()}`;
}

/** The public page of one ad in the Ad Library (the API's ad_snapshot_url carries an access token, so it is never stored or shown). */
export const adLibraryAdUrl = (libraryId: string) => `https://www.facebook.com/ads/library/?id=${encodeURIComponent(libraryId)}`;

export type CompetitorCoverage = "api" | "link_only";

export interface CompetitorCountryDTO {
  country: string;
  /** api: EU country, ads come in through the Ad Library API; link_only: open the public Ad Library */
  coverage: CompetitorCoverage;
  libraryUrl: string;
}

export interface CompetitorDTO {
  id: string;
  name: string;
  website: string | null;
  pageIds: string[];
  searchTerms: string | null;
  countries: CompetitorCountryDTO[];
  source: "ONBOARDING" | "MANUAL";
  active: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  ads: number;
  activeAds: number;
  newAds: number;
  createdAt: string;
}

export interface CompetitorAdDTO {
  id: string;
  competitorId: string;
  competitorName: string;
  libraryId: string;
  pageName: string | null;
  bodies: string[];
  titles: string[];
  descriptions: string[];
  captions: string[];
  languages: string[];
  platforms: string[];
  libraryUrl: string;
  startedAt: string | null;
  stoppedAt: string | null;
  active: boolean;
  countries: string[];
  euReach: number | null;
  firstSeenAt: string;
  isNew: boolean;
  tags: CreativeTags;
  tagStatus: TaggingStatus | "UNTAGGED";
}

export interface CompetitorSetupDTO {
  /** A Meta login in this workspace whose token is used for the Ad Library API */
  metaConnected: boolean;
  /** That login is the sample (DEMO) one: sample ads, nothing leaves the server */
  sample: boolean;
  /** The last API answer said the token can't use the Ad Library API (identity not confirmed, app without access) */
  accessProblem: string | null;
  steps: string[];
  docsUrl: string;
}

export interface CompetitorsDTO {
  competitors: CompetitorDTO[];
  setup: CompetitorSetupDTO;
  /** Names from the client onboarding form (J1) not tracked yet */
  onboardingSuggestions: { name: string; website: string | null }[];
  /** Tag counts across competitors' ads (text-only tags) */
  tagSummary: { key: string; label: string; ads: number }[];
}

export interface CompetitorRefreshDTO {
  checked: number;
  found: number;
  newAds: number;
  errors: string[];
}
