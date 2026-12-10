/**
 * Multi-touch attribution: every visit (touch) a person made before becoming a lead, and how much
 * of that lead each touch gets under different models. Also the cross-domain linker check and the
 * "linked domains" setting, so one visitor can be followed across a site's own domains.
 */
import { z } from "zod";
import { CHANNEL_LABELS, siteDomainSchema, type Channel } from "./site-analytics";

export const ATTRIBUTION_MODELS = ["first", "last", "linear", "time_decay", "position", "last_non_direct"] as const;
export type AttributionModel = (typeof ATTRIBUTION_MODELS)[number];

/** A name and one plain sentence for each model, shown next to the model picker. */
export const ATTRIBUTION_MODEL_INFO: Record<AttributionModel, { label: string; explain: string }> = {
  first: { label: "First touch", explain: "All the credit goes to whatever first brought the person to the site." },
  last: { label: "Last touch", explain: "All the credit goes to the visit just before they became a lead." },
  linear: { label: "Linear", explain: "Every visit before the lead gets an equal share." },
  time_decay: { label: "Time decay", explain: "Recent visits get more credit; a visit a week older counts half as much." },
  position: { label: "Position based", explain: "40% to the first visit, 40% to the last, and the other 20% shared by the visits in between." },
  last_non_direct: { label: "Last non-direct", explain: "All the credit goes to the last visit that came from an ad, search, social, email or another site, skipping people who typed the address." },
};

export const TIME_DECAY_HALF_LIFE_MS = 7 * 86_400_000;

/**
 * The share of one lead each touch earns, in touch order (oldest first). The shares add up to 1,
 * or the list is empty when there are no touches. `at` is in ms; `direct` marks a visit with no source.
 */
export function touchCredits(touches: readonly { at: number; direct: boolean }[], model: AttributionModel, convertedAt: number): number[] {
  const n = touches.length;
  if (!n) return [];
  const out = touches.map(() => 0);
  switch (model) {
    case "first":
      out[0] = 1;
      return out;
    case "last":
      out[n - 1] = 1;
      return out;
    case "linear":
      return out.map(() => 1 / n);
    case "time_decay": {
      const w = touches.map((t) => 2 ** (-Math.max(0, convertedAt - t.at) / TIME_DECAY_HALF_LIFE_MS));
      const sum = w.reduce((a, b) => a + b, 0);
      return w.map((x) => x / sum);
    }
    case "position": {
      if (n === 1) return [1];
      if (n === 2) return [0.5, 0.5];
      const middle = 0.2 / (n - 2);
      return out.map((_, i) => (i === 0 || i === n - 1 ? 0.4 : middle));
    }
    case "last_non_direct": {
      let i = n - 1;
      while (i > 0 && touches[i]!.direct) i--;
      // When every visit was direct, the last one keeps the credit.
      out[touches[i]!.direct ? n - 1 : i] = 1;
      return out;
    }
  }
}

const PAID_BY_CLICK: Record<string, string> = { gclid: "Google ads", fbclid: "Meta ads", msclkid: "Microsoft ads", ttclid: "TikTok ads", li_fat_id: "LinkedIn ads" };
const NAMED: Record<string, string> = {
  google: "Google",
  bing: "Bing",
  yahoo: "Yahoo",
  duckduckgo: "DuckDuckGo",
  facebook: "Facebook",
  fb: "Facebook",
  instagram: "Instagram",
  ig: "Instagram",
  linkedin: "LinkedIn",
  lnkd: "LinkedIn",
  twitter: "X",
  x: "X",
  t: "X",
  youtube: "YouTube",
  whatsapp: "WhatsApp",
  tiktok: "TikTok",
  pinterest: "Pinterest",
  reddit: "Reddit",
  meta: "Meta",
};

/** "l.instagram.com" → "Instagram", "news.example.co.uk" → "example.co.uk", "google" → "Google". */
function sourceName(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/^www\./, "");
  if (!s) return "";
  const parts = s.split(".");
  if (NAMED[s]) return NAMED[s]!;
  // The brand is the label before the suffix: google.com, google.co.in, l.instagram.com.
  const tld = parts.length > 2 && parts[parts.length - 2]!.length <= 3 && !NAMED[parts[parts.length - 2]!] ? 3 : 2;
  const brand = parts.length >= tld ? parts[parts.length - tld]! : parts[0]!;
  if (NAMED[brand]) return NAMED[brand]!;
  if (parts.length > 1) return parts.length > 2 && parts[parts.length - 2]!.length <= 3 ? parts.slice(-3).join(".") : parts.slice(-2).join(".");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A short name for where one visit came from, e.g. "Google ads", "Instagram", "Google search", "Direct". */
export function touchSourceLabel(t: { channel: Channel | null; source?: string | null; referrerHost?: string | null; clickIdType?: string | null }): string {
  const name = sourceName(t.source || t.referrerHost || "");
  switch (t.channel) {
    case "paid":
      if (t.clickIdType && PAID_BY_CLICK[t.clickIdType]) return PAID_BY_CLICK[t.clickIdType]!;
      return name ? `${name} ads` : CHANNEL_LABELS.paid;
    case "organic":
      return name ? `${name} search` : CHANNEL_LABELS.organic;
    case "social":
      return name || CHANNEL_LABELS.social;
    case "email":
      return "Email";
    case "referral":
      return name || CHANNEL_LABELS.referral;
    case "direct":
    case null:
      return "Direct";
  }
}

/** A path of touch labels with repeats in a row folded together, and at most `max` steps (the middle is cut). */
export function touchPath(labels: readonly string[], max = 6): string[] {
  const out: string[] = [];
  for (const l of labels) if (out[out.length - 1] !== l) out.push(l);
  if (out.length <= max) return out;
  return [...out.slice(0, max - 2), "…", out[out.length - 1]!];
}

export interface SiteMultiTouchDTO {
  model: AttributionModel;
  by: "campaign" | "channel";
  currency: string;
  /** Credit is fractional under most models, so these are decimals. */
  rows: { label: string; channel: Channel | null; touches: number; leads: number; qualified: number; won: number; wonValue: number }[];
  /** The most common touch sequences before a lead. */
  paths: { steps: string[]; leads: number; avgDaysToLead: number; avgTouches: number }[];
  totals: { leads: number; matched: number; avgTouches: number; avgDaysToLead: number; wonValue: number };
}

export interface SiteTouchDTO {
  at: string;
  sessionId: string;
  label: string;
  channel: Channel | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  clickIdType: string | null;
  /** Days between this visit and the lead */
  daysBeforeLead: number;
  credit: Record<AttributionModel, number>;
}

export interface SiteLeadTouchesDTO {
  found: boolean;
  leadAt: string;
  touches: SiteTouchDTO[];
  path: string[];
}

export const multiTouchQuery = z.object({
  model: z.enum(ATTRIBUTION_MODELS).default("linear"),
  by: z.enum(["campaign", "channel"]).default("campaign"),
});

// ───────── Cross-domain tracking ─────────

export const SITE_LINKED_DOMAINS_MAX = 10;
/** Name of the address parameter that carries a visitor across linked domains. */
export const SITE_LINKER_PARAM = "_ash";
/** How long a decorated link stays good: two minutes. */
export const SITE_LINKER_TTL_MS = 120_000;

export const siteLinkedDomainsSchema = z.object({
  domains: z
    .array(siteDomainSchema.refine((v) => !v.startsWith("localhost"), "Enter a real website address, like book.example.com"))
    .max(SITE_LINKED_DOMAINS_MAX, `Link at most ${SITE_LINKED_DOMAINS_MAX} domains.`),
});

/**
 * The check value on a linker, the same math as the tracking script's (FNV-1a over the site key and
 * "visitor.session.time", base 36). Not a secret: it stops mangled or hand-edited links from being taken up.
 */
export function linkerSignature(siteKey: string, body: string): string {
  const str = `${siteKey}|${body}`;
  let h = 0x811c9dc5 | 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) | 0;
  }
  return (h >>> 0).toString(36);
}

/** Reads "_ash=<visitor>.<session>.<ms>.<sig>": the ids when the value is well formed, signed, and under two minutes old. */
export function readLinker(siteKey: string, raw: string, now = Date.now()): { visitorId: string; sessionId: string } | null {
  const m = /^([A-Za-z0-9_-]{8,40})\.([A-Za-z0-9_-]{8,40})\.(\d{10,14})\.([a-z0-9]{1,8})$/.exec(raw);
  if (!m) return null;
  const ts = Number(m[3]);
  if (now - ts > SITE_LINKER_TTL_MS || ts - now > 10_000) return null;
  if (linkerSignature(siteKey, `${m[1]}.${m[2]}.${m[3]}`) !== m[4]) return null;
  return { visitorId: m[1]!, sessionId: m[2]! };
}

/** True when `host` is one of `domains` or a subdomain of one (www. ignored). */
export function hostInDomains(host: string, domains: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/^www\./, "").replace(/:\d+$/, "");
  return domains.some((d) => {
    const bare = d.toLowerCase().replace(/:\d+$/, "");
    return h === bare || h.endsWith(`.${bare}`);
  });
}
