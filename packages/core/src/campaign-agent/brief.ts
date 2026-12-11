/**
 * Reading a campaign brief: plain words in English, Hindi or Hinglish → AgentBrief. Rules catch what is easy to get
 * exactly right (money amounts, "is mahine", platforms, links); the model fills in the rest (product, offer, places,
 * audience). Dates are resolved in the workspace's time zone, money is in the workspace's currency.
 */
import {
  AGENT_DESTINATIONS,
  AGENT_GOALS,
  COUNTRIES,
  PLATFORMS,
  addDays,
  agentBriefSchema,
  type AgentBrief,
  type AgentGoal,
  type Platform,
} from "@ashniva/shared";
import { z } from "zod";
import { clip, meteredAiCall, type AiCaller, type AiJsonCall } from "../ai-metered";
import { normalizeUrl } from "./fill-from-spec";

export interface BriefContext {
  /** Today in the workspace's time zone (YYYY-MM-DD). */
  today: string;
  timezone: string;
  currency: string;
  /** What is already known (answers, earlier text); new text adds to it. */
  existing?: AgentBrief;
}

// ───────── Rules ─────────

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, janvari: 1, january_hi: 1, feb: 2, february: 2, farvari: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, mai: 5, jun: 6, june: 6, joon: 6,
  jul: 7, july: 7, julai: 7, aug: 8, august: 8, agast: 8, sep: 9, sept: 9, september: 9, sitambar: 9, oct: 10, october: 10, aktubar: 10, nov: 11, november: 11, navambar: 11,
  dec: 12, december: 12, disambar: 12,
};

const MULTIPLIERS: [RegExp, number][] = [
  [/^(crore|cr)$/i, 10_000_000],
  [/^(lakh|lakhs|lac|lacs|l)$/i, 100_000],
  [/^(k|hazaar|hazar|hajar|thousand|हज़ार|हजार)$/i, 1_000],
];

const DAILY_RE = /(per\s*day|\/\s*day|a\s*day|daily|every\s*day|roz(ana)?|rojana|har\s*din|din\s*ka|prati\s*din|प्रति\s*दिन|रोज़?)/i;

/** Money in the text: "₹50,000", "50k", "1.5 lakh", "Rs 2000 per day", "50 hazaar". */
export function parseBudget(text: string): AgentBrief["budget"] | undefined {
  const re = /(₹|rs\.?|inr|\$|usd|aed|eur|€|£)?\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(crore|cr|lakhs?|lacs?|l|k|hazaar|hazar|hajar|thousand|हज़ार|हजार)?(?![\w-])/gi;
  let best: { amount: number; score: number; index: number; end: number } | null = null;
  for (const m of text.matchAll(re)) {
    const [, symbol, digits, unit] = m;
    let amount = Number(digits!.replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const mult = unit ? MULTIPLIERS.find(([r]) => r.test(unit))?.[1] : undefined;
    if (unit && /^l$/i.test(unit) && !symbol) continue; // "5 L" alone is too ambiguous
    if (mult) amount *= mult;
    const near = text.slice(Math.max(0, m.index! - 25), m.index! + m[0].length + 25).toLowerCase();
    let score = 0;
    if (symbol) score += 3;
    if (mult) score += 2;
    if (/budget|kharch|kharcha|spend|kharchna|lagana|lagane/.test(near)) score += 2;
    if (amount >= 100) score += 1;
    // Ages, days and dates are not money.
    const tail = text.slice(m.index! + m[0].length, m.index! + m[0].length + 12).toLowerCase();
    if (/^\s*(saal|years?|yrs|age|umar|din|days?|tarikh)\b/.test(tail) && !DAILY_RE.test(tail)) score -= 4;
    if (/^\s*[-–to]+\s*\d/.test(text.slice(m.index! + m[0].length))) score -= 1;
    if (score < 2) continue;
    if (!best || score > best.score) best = { amount, score, index: m.index!, end: m.index! + m[0].length };
  }
  if (!best) return undefined;
  const after = text.slice(best.end, best.end + 30);
  const around = text.slice(Math.max(0, best.index - 20), best.end + 30);
  const period = DAILY_RE.test(after) || DAILY_RE.test(around) ? "DAILY" : "TOTAL";
  return { amount: Math.round(best.amount * 100) / 100, period };
}

const PLATFORM_WORDS: [RegExp, Platform][] = [
  [/\b(meta|facebook|fb|instagram|insta|ig|whatsapp\s*ads?)\b|फेसबुक|इंस्टा/i, "META"],
  [/\b(google|youtube|yt|search\s*ads?|adwords)\b|गूगल|यूट्यूब/i, "GOOGLE"],
  [/\blinked\s*in\b/i, "LINKEDIN"],
  [/\btik\s*tok\b/i, "TIKTOK"],
  [/\bsnap(chat)?\b/i, "SNAPCHAT"],
  [/\bpinterest\b/i, "PINTEREST"],
  [/\b(microsoft|bing)\b/i, "MICROSOFT"],
  [/\b(twitter|x\.com)\b/i, "X"],
  [/\breddit\b/i, "REDDIT"],
  [/\bquora\b/i, "QUORA"],
  [/\bnaukri\b/i, "NAUKRI"],
  [/\bswiggy\b/i, "SWIGGY"],
  [/\bzepto\b/i, "ZEPTO"],
  [/\bamazon\s*ads?\b/i, "AMAZON"],
  [/\bspotify\b/i, "SPOTIFY"],
];

export function parsePlatforms(text: string): Platform[] | undefined {
  const out = PLATFORM_WORDS.filter(([re]) => re.test(text)).map(([, p]) => p);
  // "WhatsApp par leads" is a destination, not the platform list; only count it when Meta is named as well.
  return out.length ? [...new Set(out)] : undefined;
}

const GOAL_WORDS: [RegExp, AgentGoal][] = [
  [/\b(app\s*install|installs?|downloads?|app\s*download)\b/i, "APP_INSTALLS"],
  [/\b(store\s*visits?|footfall|walk-?ins?|dukaan\s*par|showroom\s*visits?)\b/i, "STORE_VISITS"],
  [/\b(leads?|enquir(y|ies)|inquir(y|ies)|sign-?ups?|registrations?|bookings?|appointments?|calls?|admissions?)\b|लीड/i, "LEADS"],
  [/\b(sales?|sell|bikri|orders?|purchases?|becho|bechna|revenue)\b|बिक्री/i, "SALES"],
  [/\b(traffic|visitors?|website\s*visits?|clicks?)\b/i, "TRAFFIC"],
  [/\b(awareness|brand|reach|pehchaan|logon\s*tak|views?)\b/i, "AWARENESS"],
];

export const parseGoal = (text: string): AgentGoal | undefined => GOAL_WORDS.find(([re]) => re.test(text))?.[1];

export function parseDestination(text: string): AgentBrief["destination"] | undefined {
  if (/\b(lead\s*form|instant\s*form|form\s*(se|bhar|fill)|form)\b|फॉर्म/i.test(text)) return "LEAD_FORM";
  if (/\bwhats\s*app\b|व्हाट्सएप/i.test(text)) return "WHATSAPP";
  if (/\b(call|calls|phone\s*call|phone\s*par|fon)\b|कॉल/i.test(text) && !/\bcall\s*to\s*action\b/i.test(text)) return "CALL";
  if (/\b(website|landing\s*page|site|web\s*page)\b|वेबसाइट/i.test(text) || parseUrl(text)) return "WEBSITE";
  return undefined;
}

export function parseUrl(text: string): string | undefined {
  const m = text.match(/\bhttps?:\/\/[^\s,]+|\bwww\.[^\s,]+|\b[a-z0-9-]+\.(?:com|in|co\.in|org|net|io|shop|store|co)(?:\/[^\s,]*)?\b/i);
  return m ? (normalizeUrl(m[0]) ?? undefined) : undefined;
}

export function parsePhone(text: string): string | undefined {
  const m = text.match(/(\+?\d[\d\s-]{8,14}\d)/);
  if (!m) return undefined;
  const digits = m[1]!.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 13 ? m[1]!.replace(/\s+/g, " ").trim() : undefined;
}

export function parseAge(text: string): { ageMin: number; ageMax: number } | undefined {
  const m = text.match(/(\d{2})\s*(?:-|–|to|se)\s*(\d{2})\s*\+?\s*(saal|sal|years?|yrs|y\/o|ke\s*log|age|umar|वर्ष|साल)?/i);
  if (!m) return undefined;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const ageWords = Boolean(m[3]) || /\b(age|umar|aged|umr)\b|उम्र/i.test(text);
  if (!ageWords || a < 13 || b > 65 || a >= b) return undefined;
  return { ageMin: a, ageMax: b };
}

export function parseGender(text: string): AgentBrief["gender"] | undefined {
  if (/\b(women|woman|female|ladies|girls|mahila|mahilaon|auraton|aurat)\b|महिला/i.test(text)) return /\b(men|male|gents|purush|mard)\b/i.test(text) ? "ALL" : "FEMALE";
  if (/\b(men|male|gents|boys|purush|mard|aadmi)\b|पुरुष/i.test(text)) return "MALE";
  return undefined;
}

const endOfMonth = (day: string) => {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
};
const firstOfNextMonth = (day: string) => addDays(endOfMonth(day), 1);
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0

function explicitDate(dayNum: number, month: number, today: string): string | null {
  const [y] = today.split("-").map(Number) as [number];
  if (dayNum < 1 || dayNum > 31 || month < 1 || month > 12) return null;
  const mk = (yy: number) => `${yy}-${String(month).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
  let d = mk(y);
  if (Number.isNaN(Date.parse(`${d}T00:00:00Z`)) || new Date(`${d}T00:00:00Z`).getUTCDate() !== dayNum) return null;
  // A date already past this year means next year ("5 jan" said in December).
  if (d < addDays(today, -1)) d = mk(y + 1);
  return d;
}

/** "is mahine", "next week", "kal se", "15 din", "1 nov se 15 nov", ISO dates → start/end in the workspace's calendar. */
export function parseDates(text: string, today: string): { startDate?: string; endDate?: string } {
  const t = text.toLowerCase();
  const iso = [...t.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)].map((m) => m[1]!);
  if (iso.length >= 2) return { startDate: iso[0], endDate: iso[1] };
  const monthNames = Object.keys(MONTHS).join("|");
  const named = [...t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(${monthNames})\\b`, "g"))]
    .map((m) => explicitDate(Number(m[1]), MONTHS[m[2]!]!, today))
    .filter((d): d is string => Boolean(d));
  if (named.length >= 2) return { startDate: named[0]! < today ? today : named[0], endDate: named[1] };
  if (named.length === 1 || iso.length === 1) {
    const d = named[0] ?? iso[0]!;
    // "15 nov tak" / "till 15 nov" is an end date; "15 nov se" a start.
    if (/\b(tak|till|until|by|upto|up\s*to)\b/.test(t)) return { startDate: today, endDate: d };
    if (/\b(se|from|starting)\b/.test(t)) return { startDate: d };
    return { endDate: d, startDate: today };
  }
  let start: string | undefined;
  if (/\b(kal\s*se|tomorrow|kal)\b/.test(t)) start = addDays(today, 1);
  else if (/\b(aaj\s*se|today|abhi\s*se|right\s*away|turant)\b/.test(t)) start = today;
  if (/\b(is|iss|this)\s*(mahine|month)\b|इस\s*महीने/.test(t)) return { startDate: start ?? today, endDate: endOfMonth(today) };
  if (/\b(agle|next)\s*(mahine|month)\b|अगले\s*महीने/.test(t)) {
    const s = firstOfNextMonth(today);
    return { startDate: s, endDate: endOfMonth(s) };
  }
  if (/\b(is|iss|this)\s*(hafte|week)\b/.test(t)) return { startDate: start ?? today, endDate: addDays(today, 6 - weekday(today)) };
  if (/\b(agle|next)\s*(hafte|week)\b/.test(t)) {
    const s = addDays(today, 7 - weekday(today));
    return { startDate: s, endDate: addDays(s, 6) };
  }
  const n = t.match(/\b(\d{1,3})\s*(din|days?|दिन)\b/);
  if (n) {
    const s = start ?? today;
    const days = Math.min(365, Math.max(1, Number(n[1])));
    return { startDate: s, endDate: addDays(s, days - 1) };
  }
  const weeks = t.match(/\b(\d{1,2})\s*(hafte|weeks?)\b/);
  if (weeks) {
    const s = start ?? today;
    return { startDate: s, endDate: addDays(s, Number(weeks[1]) * 7 - 1) };
  }
  return start ? { startDate: start } : {};
}

const LANGUAGE_WORDS: [RegExp, string][] = [
  [/\bhindi\b|हिंदी/i, "Hindi"],
  [/\benglish\b/i, "English"],
  [/\bmarathi\b/i, "Marathi"],
  [/\btamil\b/i, "Tamil"],
  [/\btelugu\b/i, "Telugu"],
  [/\bgujarati\b/i, "Gujarati"],
  [/\bbengali|bangla\b/i, "Bengali"],
  [/\bkannada\b/i, "Kannada"],
  [/\bmalayalam\b/i, "Malayalam"],
  [/\bpunjabi\b/i, "Punjabi"],
];

/** Languages the ads should be written in, when the brief says so ("Hindi mein ads"). */
export function parseLanguages(text: string): string[] | undefined {
  if (!/\b(ads?|copy|language|bhasha|mein\s*likh|me\s*likh)\b/i.test(text)) return undefined;
  const out = LANGUAGE_WORDS.filter(([re]) => re.test(text)).map(([, l]) => l);
  return out.length ? out : undefined;
}

/** Whether the person wrote in Hindi (Devanagari), Hinglish (Roman Hindi) or English — Ashniva answers in the same. */
export function detectLanguage(text: string): "hi" | "hinglish" | "en" {
  if (/[ऀ-ॿ]/.test(text)) return "hi";
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const hinglish = new Set(["hai", "hain", "chahiye", "mein", "me", "aur", "ke", "ka", "ki", "ko", "se", "par", "pe", "karna", "karo", "kar", "wale", "wala", "liye", "kitna", "mahine", "hafte", "din", "log", "logon", "bhi", "nahi", "abhi", "tak", "chalao", "chalana", "banao", "dena", "do", "hum", "humein", "hamara", "mera", "meri", "apna"]);
  const hits = words.filter((w) => hinglish.has(w)).length;
  return hits >= 2 || (words.length > 0 && hits / words.length > 0.12) ? "hinglish" : "en";
}

/** Everything the rules can read from one piece of text. */
export function briefFromRules(text: string, ctx: Pick<BriefContext, "today">): AgentBrief {
  const out: AgentBrief = {};
  const budget = parseBudget(text);
  if (budget) out.budget = budget;
  const platforms = parsePlatforms(text);
  if (platforms) out.platforms = platforms;
  const goal = parseGoal(text);
  if (goal) out.goal = goal;
  const destination = parseDestination(text);
  if (destination) out.destination = destination;
  const url = parseUrl(text);
  if (url) out.websiteUrl = url;
  if (destination === "CALL") {
    const phone = parsePhone(text);
    if (phone) out.phone = phone;
  }
  const age = parseAge(text);
  if (age) Object.assign(out, age);
  const gender = parseGender(text);
  if (gender) out.gender = gender;
  const languages = parseLanguages(text);
  if (languages) out.languages = languages;
  Object.assign(out, parseDates(text, ctx.today));
  return out;
}

// ───────── Merge and clean ─────────

/** Drops anything that doesn't pass the brief schema, field by field, so one bad value never loses the rest. */
export function cleanBrief(raw: Record<string, unknown>): AgentBrief {
  const out: Record<string, unknown> = {};
  const shape = agentBriefSchema.shape;
  for (const [key, value] of Object.entries(raw)) {
    if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) continue;
    const field = shape[key as keyof typeof shape];
    if (!field) continue;
    const r = field.safeParse(value);
    if (r.success && r.data !== undefined) out[key] = r.data;
  }
  const brief = out as AgentBrief;
  if (brief.ageMin != null && brief.ageMax != null && brief.ageMin > brief.ageMax) [brief.ageMin, brief.ageMax] = [brief.ageMax, brief.ageMin];
  if (brief.startDate && brief.endDate && brief.endDate < brief.startDate) delete brief.endDate;
  if (brief.locations) {
    const seen = new Set<string>();
    brief.locations = brief.locations.filter((l) => {
      const k = l.name.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  return brief;
}

/** Later knowledge wins; lists from the new text replace the old ones only when the new text names some. */
export function mergeBriefs(...parts: (AgentBrief | undefined)[]): AgentBrief {
  const out: AgentBrief = {};
  for (const p of parts) {
    if (!p) continue;
    for (const [k, v] of Object.entries(p)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return cleanBrief(out as Record<string, unknown>);
}

// ───────── AI ─────────

const nul = <T extends z.ZodType>(t: T) => t.nullable();

export const briefAiSchema = z.object({
  title: z.string().describe("A short title for this campaign, 3-6 words, in the brief's language"),
  reply: z.string().describe("One or two friendly sentences confirming what you understood, in the same language and script the person used (Hinglish = Roman Hindi)"),
  goal: nul(z.enum(AGENT_GOALS)).describe("LEADS for enquiries/forms/calls, SALES for online orders, TRAFFIC for website visits, AWARENESS for reach, APP_INSTALLS, STORE_VISITS"),
  product: nul(z.string()).describe("What is being advertised, in a few words"),
  offer: nul(z.string()).describe("The offer or key message, if any"),
  platforms: nul(z.array(z.enum(PLATFORMS))).describe("Ad platforms named in the brief; null if none were named"),
  locations: nul(z.array(z.object({ name: z.string().describe("City, state or country name in English"), countryCode: nul(z.string()).describe("ISO 3166-1 alpha-2, e.g. IN") }))).describe("Places to target; null if none were named"),
  budgetAmount: nul(z.number()).describe("The budget amount as a plain number in the workspace currency (50k = 50000, 1 lakh = 100000)"),
  budgetPeriod: nul(z.enum(["DAILY", "TOTAL"])).describe("DAILY when per day, otherwise TOTAL"),
  startDate: nul(z.string()).describe("YYYY-MM-DD, resolved against today's date given in the prompt"),
  endDate: nul(z.string()).describe("YYYY-MM-DD, resolved against today's date given in the prompt"),
  ageMin: nul(z.number().int()),
  ageMax: nul(z.number().int()),
  gender: nul(z.enum(["ALL", "MALE", "FEMALE"])),
  interests: nul(z.array(z.string())).describe("Interests of the audience, in English, if described"),
  languages: nul(z.array(z.string())).describe("Languages the ads should be written in, if the brief asks for any (English names)"),
  destination: nul(z.enum(AGENT_DESTINATIONS)).describe("LEAD_FORM when people fill a form on the platform, WEBSITE for a website/landing page, WHATSAPP, CALL"),
  websiteUrl: nul(z.string()).describe("Website or landing page link if given"),
  phone: nul(z.string()).describe("Phone number for calls, if given"),
  tone: nul(z.string()).describe("Tone for the ads, if the brief asks for one"),
  notes: nul(z.string()).describe("Anything else important for the ads (constraints, audience notes)"),
});
export type BriefAi = z.infer<typeof briefAiSchema>;

const BRIEF_SYSTEM =
  "You are Ashniva, a friendly performance-marketing assistant for Indian businesses. Read an advertiser's brief (English, Hindi in Devanagari or Hinglish in Roman script) and extract it into the JSON fields. Only fill what the brief actually says or clearly implies; use null for anything not stated. Never invent budgets, dates, links or phone numbers. Resolve relative dates (\"is mahine\" = this month, \"agle hafte\" = next week, \"kal se\" = from tomorrow) against the date given. Amounts: 50k = 50000, 1.5 lakh = 150000, 2 crore = 20000000. Place names in English (e.g. \"Dilli\" = Delhi).";

export function briefFromAi(a: BriefAi, ctx: Pick<BriefContext, "currency">): AgentBrief {
  const loc = a.locations?.map((l) => ({ name: l.name, ...(l.countryCode && /^[A-Za-z]{2}$/.test(l.countryCode) ? { countryCode: l.countryCode.toUpperCase() } : {}) }));
  return cleanBrief({
    goal: a.goal,
    product: a.product ? clip(a.product, 300) : null,
    offer: a.offer ? clip(a.offer, 300) : null,
    platforms: a.platforms,
    locations: loc,
    budget: a.budgetAmount && a.budgetAmount > 0 ? { amount: a.budgetAmount, period: a.budgetPeriod ?? "TOTAL" } : null,
    currency: ctx.currency,
    startDate: a.startDate,
    endDate: a.endDate,
    ageMin: a.ageMin,
    ageMax: a.ageMax,
    gender: a.gender,
    interests: a.interests?.map((i) => clip(i, 80)).slice(0, 20),
    languages: a.languages?.map((i) => clip(i, 40)).slice(0, 5),
    destination: a.destination,
    websiteUrl: a.websiteUrl ? normalizeUrl(a.websiteUrl) : null,
    phone: a.phone,
    tone: a.tone ? clip(a.tone, 80) : null,
    notes: a.notes ? clip(a.notes, 500) : null,
  });
}

/** Known country names → codes, for places the model left without one. */
export function countryOfPlace(name: string): string | undefined {
  const n = name.trim().toLowerCase();
  return COUNTRIES.find((c) => c.name.toLowerCase() === n || c.code.toLowerCase() === n)?.code;
}

export interface ParsedBrief {
  brief: AgentBrief;
  title: string;
  reply: string;
  tokens: number;
}

/**
 * One brief (or a follow-up message) → AgentBrief. The model reads it (metered as agent.brief); the rules then
 * override the things they read exactly (amounts, links, relative dates). The result is merged onto `ctx.existing`.
 */
export async function parseBrief(caller: AiCaller, ai: AiJsonCall | null, text: string, ctx: BriefContext): Promise<ParsedBrief> {
  const prompt = [
    `Today is ${ctx.today} (time zone ${ctx.timezone}). Workspace currency: ${ctx.currency}.`,
    ctx.existing && Object.keys(ctx.existing).length ? `Already known about this campaign (keep unless the new text changes it): ${JSON.stringify(ctx.existing)}` : null,
    `Brief:\n"""${clip(text, 2000)}"""`,
  ]
    .filter(Boolean)
    .join("\n");
  const r = await meteredAiCall(caller, "agent.brief", ai, { schema: briefAiSchema, system: BRIEF_SYSTEM, prompt, maxTokens: 1500 });
  const parsed = briefAiSchema.safeParse(r.data);
  const fromAi = parsed.success ? briefFromAi(parsed.data, ctx) : {};
  const fromRules = briefFromRules(text, ctx);
  // Rules know money, links, dates and named platforms exactly; the model knows the rest.
  const exact: AgentBrief = {};
  for (const k of ["budget", "websiteUrl", "startDate", "endDate", "platforms", "phone", "ageMin", "ageMax"] as const) {
    if (fromRules[k] !== undefined) (exact as Record<string, unknown>)[k] = fromRules[k];
  }
  const brief = mergeBriefs(ctx.existing, fromRules, fromAi, exact, { currency: ctx.currency });
  if (brief.locations) brief.locations = brief.locations.map((l) => (l.countryCode ? l : { ...l, ...(countryOfPlace(l.name) ? { countryCode: countryOfPlace(l.name) } : {}) }));
  const title = parsed.success && parsed.data.title.trim() ? clip(parsed.data.title, 80) : clip(text, 60);
  const reply = parsed.success ? clip(parsed.data.reply, 400) : "";
  return { brief, title, reply, tokens: r.inputTokens + r.outputTokens };
}
