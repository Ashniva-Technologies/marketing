/** Website analytics: what visitors do on a client's site, before and after they become a lead. */
import { z } from "zod";

/** Where the tracking script is loaded from and where it sends events. Both live under the app's own /api. */
export const SITE_SCRIPT_PATH = "/api/a.js";
export const SITE_COLLECT_PATH = "/api/collect";
export const SITE_PROPERTIES_MAX = 10;
export const SITE_GOALS_MAX = 20;
export const SITE_FUNNEL_STEPS_MAX = 8;

export const CHANNELS = ["paid", "organic", "social", "email", "referral", "direct", "offline"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABELS: Record<Channel, string> = {
  paid: "Paid ads",
  organic: "Organic search",
  social: "Social",
  email: "Email",
  referral: "Other websites",
  direct: "Direct",
  offline: "Offline (QR codes, print)",
};

const SEARCH_HOSTS = /(^|\.)(google|bing|yahoo|duckduckgo|baidu|yandex|ecosia|brave)\./i;
const SOCIAL_HOSTS = /(^|\.)(facebook|instagram|linkedin|twitter|x|t|pinterest|reddit|youtube|snapchat|whatsapp|tiktok|threads)\.(com|co|me|net)$|^(l|lm|m)\.facebook\.com$|^lnkd\.in$|^t\.co$/i;

/** Which marketing channel a visit belongs to, from the campaign tags and where it came from. */
export function channelOf(i: { utmMedium?: string | null; utmSource?: string | null; clickIdType?: string | null; referrerHost?: string | null }): Channel {
  const medium = (i.utmMedium ?? "").toLowerCase();
  const source = (i.utmSource ?? "").toLowerCase();
  // QR codes on posters, flyers and hoardings (short links of kind QR tag their visits utm_medium=qr).
  if (!i.clickIdType && /^(qr|offline|print|ooh|poster|flyer|hoarding)$/.test(medium)) return "offline";
  if (i.clickIdType || /^(cpc|ppc|paid|paidsearch|paid_social|paidsocial|display|cpm|cpv|retargeting|ads?)$/.test(medium)) return "paid";
  if (medium === "email" || medium === "e-mail" || source === "email" || source === "newsletter") return "email";
  if (/^(social|social-network|social_media|sm)$/.test(medium)) return "social";
  if (medium === "organic") return "organic";
  const host = (i.referrerHost ?? "").toLowerCase();
  if (host) {
    if (SEARCH_HOSTS.test(host)) return "organic";
    if (SOCIAL_HOSTS.test(host)) return "social";
    return "referral";
  }
  return i.utmSource ? "referral" : "direct";
}

/** The same address typed two ways must hash alike. */
export const normalizeEmail = (v: string) => v.trim().toLowerCase();
/** Last 10 digits, so +91 98765 43210 and 098765-43210 match. Null when there are too few digits to be a number. */
export function phoneKey(v: string): string | null {
  const digits = v.replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-10) : null;
}

export const siteDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, ""))
  .refine((v) => /^([a-z0-9-]+\.)+[a-z]{2,}$|^localhost(:\d+)?$/.test(v), "Enter the site's address, like example.com");

export const createSitePropertySchema = z.object({
  name: z.string().trim().min(2, "Give it a name, e.g. the client's website.").max(60, "Keep the name under 60 characters."),
  domain: siteDomainSchema,
});

export const siteGoalSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1, "Name the goal.").max(60),
  /** "page": a visit to a path that starts with `match`. "event": an event with exactly this name. */
  type: z.enum(["page", "event"]),
  match: z.string().trim().min(1, "Say which page or event counts.").max(200),
});
export type SiteGoal = z.infer<typeof siteGoalSchema>;

export const updateSitePropertySchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  replayEnabled: z.boolean().optional(),
  replaySamplePct: z.number().int().min(1).max(100).optional(),
  autoPause: z.boolean().optional(),
  weeklyEmailTo: z.array(z.string().trim().toLowerCase().email().max(160)).max(5).optional(),
  goals: z.array(siteGoalSchema).max(SITE_GOALS_MAX).optional(),
});

export const siteFunnelSchema = z.object({
  steps: z.array(z.object({ label: z.string().trim().min(1).max(60), type: z.enum(["page", "event"]), match: z.string().trim().min(1).max(200) })).min(2, "A funnel needs at least two steps.").max(SITE_FUNNEL_STEPS_MAX),
});

export interface SitePropertyDTO {
  id: string;
  name: string;
  domain: string;
  publicKey: string;
  goals: SiteGoal[];
  replayEnabled: boolean;
  replaySamplePct: number;
  autoPause: boolean;
  weeklyEmailTo: string[];
  createdAt: string;
  lastEventAt: string | null;
}

export interface SiteOverviewDTO {
  range: { from: string; to: string };
  kpis: { visitors: number; sessions: number; pageviews: number; bounceRate: number; avgSessionSec: number; goalConversions: number };
  series: { date: string; visitors: number; pageviews: number }[];
  pages: { path: string; views: number; visitors: number; avgEngagedSec: number | null; avgScrollPct: number | null }[];
  channels: { channel: Channel; sessions: number; visitors: number }[];
  campaigns: { source: string; medium: string; campaign: string; sessions: number; visitors: number }[];
  devices: { device: string; sessions: number }[];
  goals: { id: string; name: string; conversions: number; rate: number }[];
}

export interface SiteRealtimeDTO {
  activeVisitors: number;
  pages: { path: string; visitors: number }[];
  recent: { at: string; type: string; name: string | null; path: string | null; visitor: string; channel: Channel | null }[];
}

export interface SiteFunnelDTO {
  steps: { label: string; sessions: number; ofFirstPct: number; dropoffPct: number }[];
}

export interface SiteJourneyEventDTO {
  at: string;
  type: "pageview" | "event" | "leave";
  name: string | null;
  path: string | null;
  title: string | null;
  channel: Channel | null;
  source: string | null;
  campaign: string | null;
  engagedSec: number | null;
  scrollPct: number | null;
  sessionId: string;
}

export interface SiteJourneyDTO {
  found: boolean;
  visitors: number;
  sessions: number;
  firstSeen: string | null;
  firstChannel: Channel | null;
  firstCampaign: string | null;
  events: SiteJourneyEventDTO[];
  /** How interested the lead looked on the website; null when no visits were matched. */
  intent: SiteIntent | null;
  /** Visits of this lead that were recorded, newest first */
  recordings: { propertyId: string; sessionId: string; startedAt: string; durationSec: number }[];
}

/** Phase 2: where people click and where the experience goes wrong. */
export const SITE_DEVICES = ["all", "desktop", "mobile", "tablet"] as const;

export interface SiteHeatmapDTO {
  path: string;
  /** Pages with the most activity, for the picker */
  paths: { path: string; views: number; clicks: number }[];
  views: number;
  totalClicks: number;
  /** Clicks gathered into cells: x is percent of page width, y is pixels from the top */
  cells: { x: number; y: number; n: number }[];
  maxY: number;
  elements: { selector: string; text: string | null; clicks: number; rage: number; dead: number }[];
  /** Share of visits that scrolled at least this far, in percent */
  scroll: { p25: number; p50: number; p75: number; p100: number; leaves: number };
}

export type VitalRating = "good" | "improve" | "poor" | "none";
export const VITAL_LIMITS = {
  lcp: { good: 2500, poor: 4000, unit: "ms", label: "Loading (LCP)" },
  inp: { good: 200, poor: 500, unit: "ms", label: "Responsiveness (INP)" },
  cls: { good: 0.1, poor: 0.25, unit: "", label: "Layout shift (CLS)" },
  fcp: { good: 1800, poor: 3000, unit: "ms", label: "First paint (FCP)" },
  ttfb: { good: 800, poor: 1800, unit: "ms", label: "Server reply (TTFB)" },
} as const;
export type VitalKey = keyof typeof VITAL_LIMITS;

export function vitalRating(key: VitalKey, value: number | null): VitalRating {
  if (value == null) return "none";
  const l = VITAL_LIMITS[key];
  return value <= l.good ? "good" : value <= l.poor ? "improve" : "poor";
}

export interface SiteExperienceDTO {
  sessions: number;
  frustratedSessions: number;
  rage: { path: string; selector: string | null; count: number; sessions: number }[];
  dead: { path: string; selector: string | null; count: number; sessions: number }[];
  errors: { message: string; file: string; count: number; sessions: number; lastAt: string; path: string | null }[];
  vitals: { path: string; samples: number; lcp: number | null; inp: number | null; cls: number | null; fcp: number | null; ttfb: number | null }[];
  vitalsOverall: { samples: number; lcp: number | null; inp: number | null; cls: number | null; fcp: number | null; ttfb: number | null };
}

/** Phase 3: forms and recordings. */
export const SITE_REPLAY_RETENTION_DAYS = 30;
export const SITE_EVENT_RETENTION_DAYS = 400;

export interface SiteFormsDTO {
  forms: { path: string; form: string; starts: number; submits: number; abandons: number; completionRate: number }[];
  selected: {
    path: string;
    form: string;
    fields: { field: string; sessions: number; avgSec: number; avgFixes: number; blankRate: number; errorRate: number; leftHere: number; leftHereRate: number }[];
  } | null;
}

export interface SiteReplayListItemDTO {
  sessionId: string;
  startedAt: string;
  durationSec: number;
  pages: number;
  firstPath: string | null;
  device: string | null;
  channel: Channel | null;
  campaign: string | null;
  frustrated: boolean;
  converted: boolean;
}

export interface SiteReplayDTO {
  sessionId: string;
  /** rrweb events, in order */
  events: unknown[];
}

/** Phase 4: which ads brought the leads, who comes back, what to fix next. */
export interface SiteAttributionDTO {
  rows: { label: string; channel: Channel | null; visits: number; firstTouchLeads: number; lastTouchLeads: number; qualified: number; won: number; leadRate: number }[];
  totals: { leads: number; matched: number; unmatched: number; visits: number };
}

export interface SiteCohortsDTO {
  weeks: number;
  cohorts: { week: string; size: number; returned: number[] }[];
}

export interface SiteInsightDTO {
  level: "high" | "medium" | "info";
  title: string;
  detail: string;
  tab: "forms" | "experience" | "heatmap" | "overview" | "replay";
}

/** How serious a visitor looks, from what they did on the website. A guide for who to call first, not a promise. */
export interface SiteIntent {
  score: number;
  level: "hot" | "warm" | "cold";
  reasons: string[];
}

const BUYING_PATH = /(pric|plan|cost|fee|book|demo|quote|contact|enquir|inquir|checkout|cart|apply|admission|enrol)/i;

export function scoreIntent(events: Pick<SiteJourneyEventDTO, "type" | "path" | "engagedSec" | "scrollPct" | "sessionId">[]): SiteIntent {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, why: string) => {
    score += points;
    reasons.push(why);
  };
  const sessions = new Set(events.map((e) => e.sessionId)).size;
  if (sessions >= 4) add(25, `Came back ${sessions} times`);
  else if (sessions >= 2) add(15, `Visited ${sessions} times`);
  const views = events.filter((e) => e.type === "pageview");
  const pages = new Set(views.map((e) => e.path));
  if (pages.size >= 4) add(10, `Looked at ${pages.size} pages`);
  const buying = [...pages].filter((p) => p && BUYING_PATH.test(p));
  if (buying.length) add(20, `Viewed ${buying.slice(0, 2).join(" and ")}`);
  const seconds = events.reduce((sum, e) => sum + (e.type === "leave" ? (e.engagedSec ?? 0) : 0), 0);
  if (seconds >= 300) add(25, `Spent ${Math.round(seconds / 60)} minutes on the site`);
  else if (seconds >= 120) add(15, `Spent ${Math.round(seconds / 60)} minutes on the site`);
  if (events.some((e) => e.type === "leave" && (e.scrollPct ?? 0) >= 75)) add(10, "Read a page to the bottom");
  score = Math.min(100, score);
  return { score, level: score >= 60 ? "hot" : score >= 30 ? "warm" : "cold", reasons };
}

/** Read-only links for clients. */
export const createSiteShareSchema = z.object({
  name: z.string().trim().max(60).optional(),
  allowLeadFeedback: z.boolean().optional(),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});
export interface SiteShareDTO {
  id: string;
  token: string;
  name: string | null;
  createdAt: string;
  expiresAt: string | null;
  lastViewedAt: string | null;
  allowLeadFeedback: boolean;
}
export interface SiteShareInfoDTO {
  name: string;
  domain: string;
  workspaceName: string;
  branding: { name: string; color: string; logoUrl: string | null };
  reports: string[];
  allowLeadFeedback: boolean;
}

/** What visits that hit a problem cost in ad money. An estimate, from the visits that came from ads. */
export interface SiteLeakDTO {
  currency: string;
  /** Spend, in the period, of campaigns whose ads land on this site */
  spend: number;
  paidVisits: number;
  costPerVisit: number;
  problems: { key: "frustrated" | "abandoned" | "slow"; label: string; visits: number; money: number }[];
  affectedVisits: number;
  wastedMoney: number;
  /** Leads those visits would probably have brought at the rate of the visits without a problem */
  estLeadsLost: number;
}

/** What a client sees of a lead on a share link: enough to judge it, not enough to contact the person. */
export interface SiteSharedLeadDTO {
  id: string;
  createdAt: string;
  who: string;
  contact: string;
  source: string;
  campaign: string | null;
  rating: "good" | "bad" | null;
  /** The team has already decided (Won or Lost), so the client's mark will not change the status */
  locked: boolean;
  comment: string | null;
}
export const siteLeadFeedbackSchema = z.object({
  rating: z.enum(["good", "bad"]).nullable().optional(),
  comment: z.string().trim().max(500).nullable().optional(),
});

/** "Rahul Sharma" becomes "R••••• S•••••", so a client can tell leads apart without the name leaking. */
export function maskName(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.length ? parts.map((x) => `${x[0]!.toUpperCase()}•••••`).join(" ") : "Unnamed lead";
}
/** The last two digits of a phone, or the first letter and domain of an email. */
export function maskContact(email: string | null | undefined, phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length >= 4) return `•••••• ${digits.slice(-2)}`;
  const m = (email ?? "").trim().match(/^(.)[^@]*@(.+)$/);
  return m ? `${m[1]}•••@${m[2]}` : "—";
}

const STOP = new Set("the a an and or of to for in on at with your you our is are be by from this that it as get all new best free more".split(" "));
const words = (t: string | null | undefined) => new Set((t ?? "").toLowerCase().normalize("NFKD").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)));

/** How much of what an ad promises shows up in the page's text (or just its title), 0-100. Null when either side has no words to compare. */
export function adPageMatch(adText: string, pageText: string): { score: number; missing: string[] } | null {
  const ad = words(adText);
  const page = words(pageText);
  if (!ad.size || !page.size) return null;
  const missing = [...ad].filter((w) => !page.has(w));
  return { score: Math.round(((ad.size - missing.length) / ad.size) * 100), missing: missing.slice(0, 6) };
}

export interface SiteMismatchDTO {
  rows: {
    adId: string;
    adName: string;
    campaignName: string;
    headline: string | null;
    path: string;
    pageTitle: string | null;
    /** What the match was made against: the page's real text, or only its title when the page couldn't be read. */
    source?: "page" | "title";
    /** 0-100, or null when the page title was never seen */
    score: number | null;
    missing: string[];
    paidVisits: number;
    bouncePct: number | null;
    verdict: "mismatch" | "weak" | "ok" | "unknown";
  }[];
}
