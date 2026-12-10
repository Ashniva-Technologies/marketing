/**
 * UTM link builder, short links and QR codes: the workspace's naming rules for campaign tags, platform templates
 * (Meta / Google / Microsoft dynamic values, Google ValueTrack tracking templates), the redirect safety rule, and
 * QR print sizes. Pure helpers, shared by the API and the web app.
 */
import { z } from "zod";
import { buildTaggedUrl, isDynamicValue, UTM_KEYS, UTM_PRESETS, type UtmKey, type UtmTags } from "./utm";

export const UTM_FIELDS = ["source", "medium", "campaign", "content", "term"] as const satisfies readonly (keyof UtmTags)[];
export type UtmField = (typeof UTM_FIELDS)[number];
export const UTM_SEPARATORS = ["_", "-", "."] as const;
export type UtmSeparator = (typeof UTM_SEPARATORS)[number];

/** utm_medium values that mark a visit as offline (QR codes on posters, flyers, hoardings) in site analytics. */
export const OFFLINE_MEDIUMS = ["qr", "offline", "print", "ooh", "poster", "flyer", "hoarding"] as const;
/** The medium short links of kind QR get unless the team set one. */
export const QR_DEFAULT_MEDIUM = "qr";

export interface UtmConvention {
  /** Allowed values per tag ([] or missing = anything goes) */
  allowedValues: Partial<Record<UtmField, string[]>>;
  lowercase: boolean;
  separator: UtmSeparator;
}

export const DEFAULT_UTM_CONVENTION: UtmConvention = { allowedValues: {}, lowercase: true, separator: "_" };

/** A value cleaned the workspace's way: lower case (if on), spaces and other separators turned into its separator. */
export function applyConvention(value: string, c: UtmConvention): string {
  const v = value.trim();
  if (!v || isDynamicValue(v)) return v;
  const sep = c.separator;
  let out = c.lowercase ? v.toLowerCase() : v;
  out = out
    .replace(/[\s_\-.]+/g, sep)
    .replace(/[^\p{L}\p{N}_\-.]/gu, "")
    .replace(new RegExp(`\\${sep}+`, "g"), sep)
    .replace(new RegExp(`^\\${sep}+|\\${sep}+$`, "g"), "");
  return out;
}

export interface UtmRuleIssue {
  field: UtmField;
  code: "not_allowed" | "uppercase" | "separator" | "required";
  message: string;
}

/** What breaks the naming rules. Platform placeholders ({{campaign.name}}, {campaignid}) are always fine. */
export function checkConvention(tags: UtmTags, c: UtmConvention): UtmRuleIssue[] {
  const issues: UtmRuleIssue[] = [];
  for (const f of ["source", "medium", "campaign"] as const) if (!(tags[f] ?? "").trim()) issues.push({ field: f, code: "required", message: `utm_${f} is required.` });
  for (const f of UTM_FIELDS) {
    const v = (tags[f] ?? "").trim();
    if (!v || isDynamicValue(v)) continue;
    const allowed = (c.allowedValues[f] ?? []).filter(Boolean);
    if (allowed.length && !allowed.includes(v)) issues.push({ field: f, code: "not_allowed", message: `"${v}" is not an allowed utm_${f}. Use one of: ${allowed.slice(0, 8).join(", ")}${allowed.length > 8 ? "…" : ""}.` });
    if (c.lowercase && v !== v.toLowerCase()) issues.push({ field: f, code: "uppercase", message: `utm_${f} must be lower case (${v.toLowerCase()}).` });
    const others = UTM_SEPARATORS.filter((s) => s !== c.separator);
    if (/\s/.test(v) || others.some((s) => v.includes(s))) issues.push({ field: f, code: "separator", message: `utm_${f} should separate words with "${c.separator}" (${applyConvention(v, c)}).` });
  }
  return issues;
}

export const utmConventionSchema = z.object({
  allowedValues: z.partialRecord(z.enum(UTM_FIELDS), z.array(z.string().trim().min(1).max(100)).max(100)).default({}),
  lowercase: z.boolean().default(true),
  separator: z.enum(UTM_SEPARATORS).default("_"),
});

// ───────── Templates ─────────

export interface UtmTemplate {
  id: string;
  name: string;
  /** A preset id from UTM_PRESETS, or "custom" */
  platform: string;
  tags: Required<UtmTags>;
}

export const utmTemplateSchema = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(60),
  platform: z.string().trim().min(1).max(30),
  tags: z.object({
    source: z.string().max(150).default(""),
    medium: z.string().max(150).default(""),
    campaign: z.string().max(150).default(""),
    content: z.string().max(150).default(""),
    term: z.string().max(150).default(""),
  }),
});

export const utmSettingsSchema = z.object({
  convention: utmConventionSchema.optional(),
  templates: z.array(utmTemplateSchema).max(50).optional(),
  /** Extra hosts short links may redirect to (e.g. a partner's booking site) */
  allowedDomains: z.array(z.string().trim().toLowerCase().max(253)).max(50).optional(),
});
export type UtmSettingsInput = z.infer<typeof utmSettingsSchema>;

/** Built-in templates: one per platform preset, with its dynamic values. */
export const BUILTIN_UTM_TEMPLATES: UtmTemplate[] = UTM_PRESETS.map((p) => ({ id: `builtin:${p.id}`, name: p.label, platform: p.id, tags: p.tags }));

/**
 * Google Ads tracking template with ValueTrack parameters: "{lpurl}?utm_source=google&…". Google swaps {lpurl} for
 * the ad's final URL and the {…} values when the ad is clicked. Static values are cleaned the workspace's way.
 */
export function googleTrackingTemplate(tags: UtmTags, c: UtmConvention = DEFAULT_UTM_CONVENTION): string {
  return `{lpurl}?${finalUrlSuffix(tags, c)}`;
}

/** The same tags as a Final URL suffix (no address, no "?"): Google and Microsoft append it to every final URL. */
export function finalUrlSuffix(tags: UtmTags, c: UtmConvention = DEFAULT_UTM_CONVENTION): string {
  const parts: string[] = [];
  for (const f of UTM_FIELDS) {
    const raw = (tags[f] ?? "").trim();
    if (!raw) continue;
    parts.push(`utm_${f}=${isDynamicValue(raw) ? raw.replace(/\s+/g, "_") : encodeURIComponent(applyConvention(raw, c))}`);
  }
  return parts.join("&");
}

/** The tagged address with the workspace's cleaning applied (buildTaggedUrl lower-cases with "_"; this keeps the chosen separator). */
export function buildConventionUrl(base: string, tags: UtmTags, c: UtmConvention = DEFAULT_UTM_CONVENTION): string | null {
  const cleaned: UtmTags = {};
  for (const f of UTM_FIELDS) {
    const v = (tags[f] ?? "").trim();
    if (v) cleaned[f] = isDynamicValue(v) ? v : applyConvention(v, c);
  }
  const url = buildTaggedUrl(base, {});
  if (!url) return null;
  // buildTaggedUrl would re-normalise to "_" and lower case; append the cleaned values ourselves instead.
  const hashAt = url.indexOf("#");
  const head = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const extra = UTM_FIELDS.flatMap((f) => (cleaned[f] ? [`utm_${f}=${isDynamicValue(cleaned[f]!) ? cleaned[f]!.replace(/\s+/g, "_") : encodeURIComponent(cleaned[f]!)}`] : []));
  if (!extra.length) return url;
  return `${head}${head.includes("?") ? "&" : "?"}${extra.join("&")}${hash}`;
}

/** The utm_* tags of an address (first of each), decoded. */
export function readUtm(url: string): UtmTags {
  const out: UtmTags = {};
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    for (const k of UTM_KEYS) {
      const v = u.searchParams.get(k);
      if (v) out[k.slice(4) as keyof UtmTags] = v;
    }
  } catch {
    // not an address
  }
  return out;
}

// ───────── Redirect safety ─────────

/** A host from a domain list entry ("https://www.acme.com/x" → "acme.com"). Null when it isn't one. */
export function hostOfDomain(input: string): string | null {
  const s = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "").replace(/^www\./, "");
  return /^([a-z0-9-]+\.)+[a-z]{2,}$|^localhost$/.test(s) ? s : null;
}

/**
 * Whether a short link may send visitors to `url`: http(s) only, no user name or password in it, and the host is
 * one of `allowedHosts` or a subdomain of one. Anything else is refused, so a short link can never be an open redirect.
 */
export function isAllowedRedirect(url: string, allowedHosts: Iterable<string>): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (!host) return false;
  for (const raw of allowedHosts) {
    const h = hostOfDomain(raw);
    if (h && (host === h || host.endsWith(`.${h}`))) return true;
  }
  return false;
}

// ───────── Short links and QR codes ─────────

export const SHORT_CODE_RE = /^[A-Za-z0-9_-]{3,40}$/;
export const SHORT_LINK_PATH = "/l/";

export const QR_ERROR_LEVELS = ["L", "M", "Q", "H"] as const;
export type QrErrorLevel = (typeof QR_ERROR_LEVELS)[number];

export interface QrOptions {
  errorCorrection: QrErrorLevel;
  /** Dark and light colours, #rrggbb */
  dark: string;
  light: string;
  /** Show the uploaded logo in the middle (forces error correction H) */
  logo: boolean;
}

export const DEFAULT_QR_OPTIONS: QrOptions = { errorCorrection: "M", dark: "#000000", light: "#ffffff", logo: false };

/** Print sizes: the printed width of the QR code, rendered at 300 dpi. Scanning distance is about 10× the width. */
export const QR_PRINT_SIZES = [
  { id: "sticker", label: "Sticker / visiting card (2.5 cm)", cm: 2.5 },
  { id: "flyer", label: "Flyer / menu (4 cm)", cm: 4 },
  { id: "poster", label: "A3 poster (10 cm)", cm: 10 },
  { id: "standee", label: "Standee (20 cm)", cm: 20 },
  { id: "hoarding", label: "Hoarding (60 cm, PNG at 150 dpi)", cm: 60 },
] as const;
export type QrPrintSize = (typeof QR_PRINT_SIZES)[number]["id"];

/** Pixels for a print size: 300 dpi, except very large prints at 150 dpi (still far sharper than a hoarding needs). */
export function qrPixels(size: QrPrintSize): number {
  const s = QR_PRINT_SIZES.find((x) => x.id === size) ?? QR_PRINT_SIZES[1];
  const dpi = s.cm > 30 ? 150 : 300;
  return Math.round((s.cm / 2.54) * dpi);
}

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #000000.");

export const qrOptionsSchema = z.object({
  errorCorrection: z.enum(QR_ERROR_LEVELS).default("M"),
  dark: hexColor.default("#000000"),
  light: hexColor.default("#ffffff"),
  logo: z.boolean().default(false),
});

const utmTagsSchema = z.object({
  source: z.string().trim().max(150).optional(),
  medium: z.string().trim().max(150).optional(),
  campaign: z.string().trim().max(150).optional(),
  content: z.string().trim().max(150).optional(),
  term: z.string().trim().max(150).optional(),
});

export const shortLinkCreateSchema = z.object({
  name: z.string().trim().min(1, "Name it.").max(100),
  destination: z.string().trim().min(1, "Enter the page address.").max(2000),
  utm: utmTagsSchema.default({}),
  kind: z.enum(["LINK", "QR"]).default("LINK"),
  /** Optional custom code (letters, digits, - and _) */
  code: z.string().trim().regex(SHORT_CODE_RE, "Use 3-40 letters, digits, - or _.").optional(),
  /** A verified portal domain of the agency; empty = the app's own domain */
  domain: z.string().trim().toLowerCase().max(253).nullable().optional(),
  location: z.string().trim().max(100).nullable().optional(),
  qrOptions: qrOptionsSchema.optional(),
});
export type ShortLinkCreateInput = z.infer<typeof shortLinkCreateSchema>;

export const shortLinkUpdateSchema = shortLinkCreateSchema.omit({ code: true, kind: true }).partial().extend({ archived: z.boolean().optional() });
export type ShortLinkUpdateInput = z.infer<typeof shortLinkUpdateSchema>;

/** Bulk CSV columns (header row): name, destination, source, medium, campaign, content, term, kind, location, code */
export const SHORT_LINK_CSV_COLUMNS = ["name", "destination", "source", "medium", "campaign", "content", "term", "kind", "location", "code"] as const;
export const SHORT_LINK_BULK_MAX = 500;

export interface ShortLinkDTO {
  id: string;
  code: string;
  kind: "LINK" | "QR";
  name: string;
  destination: string;
  utm: UtmTags;
  targetUrl: string;
  /** The short address people use */
  shortUrl: string;
  domain: string | null;
  location: string | null;
  qrOptions: QrOptions | null;
  hasLogo: boolean;
  clicks: number;
  lastClickAt: string | null;
  archived: boolean;
  createdAt: string;
  /** Naming-rule problems with its tags */
  issues: UtmRuleIssue[];
}

export interface ShortLinkStatsDTO {
  link: ShortLinkDTO;
  days: { date: string; clicks: number }[];
}

export interface UtmSettingsDTO {
  convention: UtmConvention;
  templates: UtmTemplate[];
  builtinTemplates: UtmTemplate[];
  allowedDomains: string[];
  /** Hosts links may go to without being listed: tracked sites and verified landing domains */
  autoDomains: string[];
  /** Verified portal domains short links can use */
  shortDomains: string[];
  /** The app's own short-link origin */
  appOrigin: string;
}

export interface UtmAuditRowDTO {
  adId: string;
  adName: string;
  campaignName: string;
  platform: string;
  finalUrl: string | null;
  problems: string[];
}

export interface UtmAuditDTO {
  adsChecked: number;
  rows: UtmAuditRowDTO[];
}

export interface ShortLinkBulkResultDTO {
  created: number;
  errors: { row: number; message: string }[];
}

export type { UtmKey };
