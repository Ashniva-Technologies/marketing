/**
 * Campaign tags (UTM) for ad links: build a clean tagged address, and check one that exists already.
 * Pure helpers, shared by the API (untagged-visit report) and the web app (tag builder).
 */
import { channelOf } from "./site-analytics";

export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
export type UtmKey = (typeof UTM_KEYS)[number];

export interface UtmTags {
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  term?: string;
}

const TAG_FIELDS: [keyof UtmTags, UtmKey][] = [
  ["source", "utm_source"],
  ["medium", "utm_medium"],
  ["campaign", "utm_campaign"],
  ["content", "utm_content"],
  ["term", "utm_term"],
];

/**
 * Placeholders the ad platform swaps for real values when it serves the ad:
 * {{ad.name}} (Meta), {{creative.name}} (Snapchat), {campaignid} (Google), {Campaign} (Microsoft), __CAMPAIGN_NAME__ (TikTok),
 * {{CAMPAIGN_NAME}} (LinkedIn), and [CAMPAIGN_ID]-style tags some other tools use.
 */
export const isDynamicValue = (v: string) => /\{\{[^{}]+\}\}|\{[^{}]+\}|__[A-Za-z0-9_]+__|\[[A-Za-z0-9_]+\]/.test(v);

/** Lowercase, spaces to underscores, and nothing but letters, digits, "_", "-" and ".". */
export function normalizeUtmValue(v: string): string {
  return v
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^\p{L}\p{N}_\-.]/gu, "")
    .replace(/_+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "");
}

export type UtmPlatform = "meta_facebook" | "meta_instagram" | "google" | "linkedin" | "tiktok" | "microsoft" | "snapchat";

export interface UtmPreset {
  id: UtmPlatform;
  label: string;
  tags: Required<UtmTags>;
  /** What to know before pasting the tagged address into the platform */
  note: string;
}

export const UTM_PRESETS: UtmPreset[] = [
  { id: "meta_facebook", label: "Meta - Facebook", tags: { source: "facebook", medium: "paid_social", campaign: "{{campaign.name}}", content: "{{ad.name}}", term: "" }, note: "Paste it in the ad's Website URL. Meta fills in the campaign and ad names itself." },
  { id: "meta_instagram", label: "Meta - Instagram", tags: { source: "instagram", medium: "paid_social", campaign: "{{campaign.name}}", content: "{{ad.name}}", term: "" }, note: "Use it on ads that run only on Instagram. Ads on both can use the Facebook one, or {{site_source_name}} as the source." },
  { id: "google", label: "Google Ads", tags: { source: "google", medium: "cpc", campaign: "{campaignid}", content: "{creative}", term: "{keyword}" }, note: "Put it in the Final URL suffix (account, campaign or ad level) without the page address, or in the tracking template. Google has no campaign-name placeholder, so the campaign ID is used." },
  { id: "linkedin", label: "LinkedIn", tags: { source: "linkedin", medium: "paid_social", campaign: "{{CAMPAIGN_NAME}}", content: "{{AD_NAME}}", term: "" }, note: "Add the tags as URL tracking parameters on the account or campaign (LinkedIn's dynamic placeholders work there, not in the ad's own address). LinkedIn fills in the campaign and ad names." },
  { id: "tiktok", label: "TikTok", tags: { source: "tiktok", medium: "paid_social", campaign: "__CAMPAIGN_NAME__", content: "__CID_NAME__", term: "" }, note: "Add it under the ad's URL parameters (or the website URL). TikTok replaces the double-underscore words with the campaign and creative names." },
  { id: "microsoft", label: "Microsoft Ads", tags: { source: "bing", medium: "cpc", campaign: "{Campaign}", content: "{AdId}", term: "{keyword}" }, note: "Put it in the Final URL suffix without the page address, or in the tracking template after {lpurl}." },
  { id: "snapchat", label: "Snapchat", tags: { source: "snapchat", medium: "paid_social", campaign: "{{campaign.name}}", content: "{{creative.name}}", term: "" }, note: "Paste it in the ad's website URL. Snapchat fills in the campaign and creative names (it has no ad-name placeholder)." },
];

export const presetOf = (id: string) => UTM_PRESETS.find((p) => p.id === id);

/** The preset to suggest for an ad on a given platform (the Platform enum value). */
export function presetForPlatform(platform: string): UtmPreset | undefined {
  const map: Record<string, UtmPlatform> = { META: "meta_facebook", GOOGLE: "google", LINKEDIN: "linkedin", TIKTOK: "tiktok", MICROSOFT: "microsoft", SNAPCHAT: "snapchat" };
  const id = map[platform.toUpperCase()];
  return id ? presetOf(id) : undefined;
}

/** Accepts "acme.com/page" as well as a full address. Null when it is not a web address. */
function withProtocol(input: string): string | null {
  const s = input.trim();
  if (!s || /\s/.test(s)) return null;
  const full = /^https?:\/\//i.test(s) ? s : /^[a-z][a-z0-9+.-]*:/i.test(s) ? "" : `https://${s}`;
  if (!full) return null;
  try {
    const u = new URL(full);
    return u.hostname.includes(".") || u.hostname === "localhost" ? full : null;
  } catch {
    return null;
  }
}

function splitUrl(full: string) {
  const hashAt = full.indexOf("#");
  const hash = hashAt >= 0 ? full.slice(hashAt) : "";
  const rest = hashAt >= 0 ? full.slice(0, hashAt) : full;
  const q = rest.indexOf("?");
  const head = q >= 0 ? rest.slice(0, q) : rest;
  const parts = (q >= 0 ? rest.slice(q + 1) : "").split("&").filter(Boolean);
  return { head, parts, hash };
}

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
};
const keyOf = (part: string) => safeDecode(part.split("=")[0] ?? "");

/**
 * The address with its campaign tags set. Other query parameters stay as they are; any existing utm_* tag is replaced, not repeated.
 * Values are cleaned up (lowercase, underscores for spaces), but platform placeholders such as {{ad.name}} are left exactly as written.
 * Empty values are left out. Null when the address is not a web address.
 */
export function buildTaggedUrl(base: string, tags: UtmTags): string | null {
  const full = withProtocol(base);
  if (!full) return null;
  const { head, parts, hash } = splitUrl(full);
  const kept = parts.filter((p) => !(UTM_KEYS as readonly string[]).includes(keyOf(p).toLowerCase()));
  for (const [field, key] of TAG_FIELDS) {
    const raw = (tags[field] ?? "").trim();
    if (!raw) continue;
    const value = isDynamicValue(raw) ? raw.replace(/\s+/g, "_") : encodeURIComponent(normalizeUtmValue(raw));
    if (value) kept.push(`${key}=${value}`);
  }
  return `${head}${kept.length ? `?${kept.join("&")}` : ""}${hash}`;
}

export type UtmIssueCode =
  | "invalid_url"
  | "missing_source"
  | "missing_medium"
  | "missing_campaign"
  | "uppercase"
  | "spaces"
  | "duplicate"
  | "medium_conflict"
  | "medium_ambiguous"
  | "medium_not_paid"
  | "source_alias";

export interface UtmIssue {
  code: UtmIssueCode;
  /** An error breaks attribution; a warning splits or mislabels it */
  severity: "error" | "warn";
  param?: UtmKey;
  message: string;
}

const SOCIAL_SOURCES = /^(facebook|instagram|meta|fb|ig|linkedin|tiktok|snapchat|twitter|x|pinterest|reddit)$/;
const SEARCH_SOURCES = /^(google|bing|microsoft|yahoo|duckduckgo)$/;
const ALIASES: Record<string, string> = { fb: "facebook", ig: "instagram", insta: "instagram", adwords: "google", googleads: "google", google_ads: "google", "google-ads": "google", li: "linkedin", tt: "tiktok", snap: "snapchat" };

/** What is wrong with the campaign tags of an ad address. An empty list means the address is tagged properly. */
export function checkUtm(url: string): UtmIssue[] {
  const full = withProtocol(url);
  if (!full) return [{ code: "invalid_url", severity: "error", message: "This is not a web address." }];
  const { parts } = splitUrl(full);
  const found = new Map<UtmKey, string[]>();
  const raws = new Map<UtmKey, string[]>();
  const casedKeys: string[] = [];
  for (const p of parts) {
    const k = keyOf(p);
    const lower = k.toLowerCase() as UtmKey;
    if (!(UTM_KEYS as readonly string[]).includes(lower)) continue;
    if (k !== lower) casedKeys.push(k);
    const eq = p.indexOf("=");
    found.set(lower, [...(found.get(lower) ?? []), eq >= 0 ? safeDecode(p.slice(eq + 1)) : ""]);
    raws.set(lower, [...(raws.get(lower) ?? []), eq >= 0 ? p.slice(eq + 1) : ""]);
  }
  const issues: UtmIssue[] = [];
  const value = (k: UtmKey) => (found.get(k)?.[0] ?? "").trim();
  for (const [k, code, what] of [["utm_source", "missing_source", "source (where the ad runs, e.g. facebook)"], ["utm_medium", "missing_medium", "medium (the kind of traffic, e.g. cpc)"], ["utm_campaign", "missing_campaign", "campaign name"]] as const) {
    if (!value(k)) issues.push({ code, severity: "error", param: k, message: `No ${what}. Visits from this ad cannot be tied to a campaign.` });
  }
  for (const [k, vs] of found) if (vs.length > 1) issues.push({ code: "duplicate", severity: "warn", param: k, message: `${k} appears ${vs.length} times. Only one is kept, so the report may read the wrong one.` });
  if (casedKeys.length) issues.push({ code: "uppercase", severity: "warn", message: `The tag name ${casedKeys[0]} should be lowercase (${casedKeys[0]!.toLowerCase()}).` });
  for (const k of UTM_KEYS) {
    const v = value(k);
    if (!v || isDynamicValue(v)) continue;
    if (/\s/.test(v) || /%20|\+/.test(raws.get(k)?.[0] ?? "")) {
      issues.push({ code: "spaces", severity: "warn", param: k, message: `${k} has spaces. Use underscores, like ${normalizeUtmValue(v) || "spring_sale"}.` });
    }
    if (v !== v.toLowerCase()) issues.push({ code: "uppercase", severity: "warn", param: k, message: `${k}=${v} has capital letters. "Spring" and "spring" show up as two different rows. Use ${normalizeUtmValue(v)}.` });
  }
  const source = value("utm_source").toLowerCase();
  const medium = value("utm_medium").toLowerCase();
  if (source && ALIASES[source]) issues.push({ code: "source_alias", severity: "warn", param: "utm_source", message: `"${value("utm_source")}" and "${ALIASES[source]}" are counted as different sources. Use ${ALIASES[source]}.` });
  if (medium && !isDynamicValue(medium)) {
    if (medium === "paid") issues.push({ code: "medium_ambiguous", severity: "warn", param: "utm_medium", message: `Medium "paid" is vague and clashes with "cpc" elsewhere. Use cpc for search ads and paid_social for social ads.` });
    else if ((medium === "cpc" || medium === "ppc") && SOCIAL_SOURCES.test(source)) issues.push({ code: "medium_conflict", severity: "warn", param: "utm_medium", message: `${value("utm_source")} ads are usually tagged paid_social, not ${medium}. Mixed naming splits one channel into two rows.` });
    else if ((medium === "paid_social" || medium === "paid") && SEARCH_SOURCES.test(source)) issues.push({ code: "medium_conflict", severity: "warn", param: "utm_medium", message: `${value("utm_source")} search ads are usually tagged cpc, not ${medium}.` });
    else if (channelOf({ utmMedium: medium, utmSource: source }) !== "paid") issues.push({ code: "medium_not_paid", severity: "warn", param: "utm_medium", message: `Medium "${value("utm_medium")}" is not read as paid, so these visits will not count as ad traffic. Use cpc or paid_social.` });
  }
  return issues;
}

export interface SiteUntaggedDTO {
  /** Visits that look like they came from an ad: a click id (gclid, fbclid, ...) or an ad network as the referrer */
  paidVisits: number;
  untaggedVisits: number;
  /** 0-1 */
  untaggedShare: number;
  pages: { path: string; /** gclid, fbclid, msclkid, ttclid, li_fat_id, or "referrer" when only the referring ad site shows it */ clickIdType: string; visits: number; /** share of all paid visits, 0-1 */ share: number }[];
  /** Naming that splits one source or medium in two */
  inconsistent: { source: string; spellings: string[]; mediums: string[]; visits: number }[];
  /** Live ads on this site, with what is wrong with their address */
  ads: { adId: string; adName: string; /** The campaign's own name (from the campaign record) */ campaignName: string; /** The ad group / ad set the ad sits in */ adGroupName: string; platform: string; finalUrl: string; path: string; issues: UtmIssue[]; suggestedUrl: string | null }[];
  adsChecked: number;
}
