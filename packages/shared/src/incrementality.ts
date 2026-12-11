/**
 * Incrementality: did the ads bring leads that would not have come anyway?
 *
 *  - Geo holdout: ads are switched off in some regions (the test regions) for a while and keep running in
 *    others (the control regions). Leads per day in both, before and during, give a difference-in-differences
 *    estimate of what the ads add, with a bootstrap range.
 *  - Conversion lift studies run by the platform (Meta), entered by hand or from a CSV, shown next to what
 *    the platforms and Lead ROI attributed.
 *
 * Pure functions, no I/O.
 */
import { z } from "zod";
import { PLATFORMS } from "./platforms";
import { seededRandom } from "./data-driven-attribution";
import { daysBetween } from "./dates";

export const REGION_LEVELS = ["country", "state", "city"] as const;
export type RegionLevel = (typeof REGION_LEVELS)[number];
export const LIFT_METRICS = ["leads", "qualified", "won", "wonValue"] as const;
export type LiftMetric = (typeof LIFT_METRICS)[number];
export const LIFT_METRIC_LABELS: Record<LiftMetric, { label: string; word: string }> = {
  leads: { label: "All leads", word: "leads" },
  qualified: { label: "Qualified leads", word: "qualified leads" },
  won: { label: "Won leads (sales)", word: "sales" },
  wonValue: { label: "Won value", word: "sales value" },
};

/** Fewest leads (of the measured kind) the test and control regions each need before the test, and days of data. */
export const GEO_MIN_PRE_RESULTS = 10;
export const GEO_MIN_DAYS = 7;
export const BOOTSTRAP_SAMPLES = 2000;

// ───────── Regions ─────────

export const INDIA_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand",
  "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan",
  "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
] as const;

const STATE_ALIASES: Record<string, string> = {
  ap: "Andhra Pradesh", ar: "Arunachal Pradesh", as: "Assam", br: "Bihar", cg: "Chhattisgarh", ct: "Chhattisgarh", ga: "Goa", gj: "Gujarat",
  hr: "Haryana", hp: "Himachal Pradesh", jh: "Jharkhand", ka: "Karnataka", kl: "Kerala", mp: "Madhya Pradesh", mh: "Maharashtra", mn: "Manipur",
  ml: "Meghalaya", mz: "Mizoram", nl: "Nagaland", od: "Odisha", or: "Odisha", orissa: "Odisha", pb: "Punjab", rj: "Rajasthan", sk: "Sikkim",
  tn: "Tamil Nadu", ts: "Telangana", tg: "Telangana", tr: "Tripura", up: "Uttar Pradesh", uk: "Uttarakhand", ut: "Uttarakhand", uttaranchal: "Uttarakhand",
  wb: "West Bengal", dl: "Delhi", "new delhi": "Delhi", "nct of delhi": "Delhi", "delhi ncr": "Delhi", jk: "Jammu and Kashmir", "j&k": "Jammu and Kashmir",
  py: "Puducherry", pondicherry: "Puducherry", ch: "Chandigarh", la: "Ladakh",
};

/** Big Indian cities and their states, so a lead form that asks only for the city still lands in a state. */
const CITY_STATE: Record<string, string> = {
  Mumbai: "Maharashtra", Pune: "Maharashtra", Nagpur: "Maharashtra", Nashik: "Maharashtra", Thane: "Maharashtra", Aurangabad: "Maharashtra", "Navi Mumbai": "Maharashtra",
  Delhi: "Delhi", Noida: "Uttar Pradesh", Ghaziabad: "Uttar Pradesh", Lucknow: "Uttar Pradesh", Kanpur: "Uttar Pradesh", Agra: "Uttar Pradesh", Varanasi: "Uttar Pradesh", Prayagraj: "Uttar Pradesh",
  Gurugram: "Haryana", Faridabad: "Haryana", Bengaluru: "Karnataka", Mysuru: "Karnataka", Mangaluru: "Karnataka", Hubballi: "Karnataka",
  Hyderabad: "Telangana", Warangal: "Telangana", Chennai: "Tamil Nadu", Coimbatore: "Tamil Nadu", Madurai: "Tamil Nadu", Tiruchirappalli: "Tamil Nadu",
  Kolkata: "West Bengal", Howrah: "West Bengal", Siliguri: "West Bengal", Ahmedabad: "Gujarat", Surat: "Gujarat", Vadodara: "Gujarat", Rajkot: "Gujarat", Gandhinagar: "Gujarat",
  Jaipur: "Rajasthan", Jodhpur: "Rajasthan", Udaipur: "Rajasthan", Kota: "Rajasthan", Indore: "Madhya Pradesh", Bhopal: "Madhya Pradesh", Gwalior: "Madhya Pradesh", Jabalpur: "Madhya Pradesh",
  Patna: "Bihar", Ranchi: "Jharkhand", Jamshedpur: "Jharkhand", Bhubaneswar: "Odisha", Cuttack: "Odisha", Raipur: "Chhattisgarh", Guwahati: "Assam",
  Chandigarh: "Chandigarh", Ludhiana: "Punjab", Amritsar: "Punjab", Jalandhar: "Punjab", Dehradun: "Uttarakhand", Shimla: "Himachal Pradesh",
  Kochi: "Kerala", Thiruvananthapuram: "Kerala", Kozhikode: "Kerala", Visakhapatnam: "Andhra Pradesh", Vijayawada: "Andhra Pradesh", Panaji: "Goa", Srinagar: "Jammu and Kashmir", Jammu: "Jammu and Kashmir",
};
const CITY_ALIASES: Record<string, string> = {
  bangalore: "Bengaluru", bengaluru: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", ncr: "Delhi", "delhi ncr": "Delhi", gurgaon: "Gurugram", calcutta: "Kolkata",
  madras: "Chennai", poona: "Pune", mysore: "Mysuru", mangalore: "Mangaluru", vizag: "Visakhapatnam", trivandrum: "Thiruvananthapuram", cochin: "Kochi", ernakulam: "Kochi",
  calicut: "Kozhikode", baroda: "Vadodara", allahabad: "Prayagraj", benares: "Varanasi", banaras: "Varanasi", hubli: "Hubballi", trichy: "Tiruchirappalli", panjim: "Panaji",
  "greater noida": "Noida",
};
const COUNTRIES: Record<string, string> = {
  in: "India", ind: "India", india: "India", bharat: "India", us: "United States", usa: "United States", "united states": "United States", "united states of america": "United States",
  uk: "United Kingdom", gb: "United Kingdom", "united kingdom": "United Kingdom", "great britain": "United Kingdom", england: "United Kingdom", ae: "United Arab Emirates", uae: "United Arab Emirates",
  "united arab emirates": "United Arab Emirates", ca: "Canada", canada: "Canada", au: "Australia", australia: "Australia", sg: "Singapore", singapore: "Singapore",
  sa: "Saudi Arabia", "saudi arabia": "Saudi Arabia", qa: "Qatar", qatar: "Qatar", om: "Oman", oman: "Oman", kw: "Kuwait", kuwait: "Kuwait", bh: "Bahrain", bahrain: "Bahrain",
  np: "Nepal", nepal: "Nepal", bd: "Bangladesh", bangladesh: "Bangladesh", lk: "Sri Lanka", "sri lanka": "Sri Lanka", de: "Germany", germany: "Germany", fr: "France", france: "France",
  nz: "New Zealand", "new zealand": "New Zealand", my: "Malaysia", malaysia: "Malaysia", za: "South Africa", "south africa": "South Africa", nl: "Netherlands", netherlands: "Netherlands",
  ie: "Ireland", ireland: "Ireland", it: "Italy", italy: "Italy", es: "Spain", spain: "Spain", jp: "Japan", japan: "Japan", id: "Indonesia", indonesia: "Indonesia",
  ph: "Philippines", philippines: "Philippines", th: "Thailand", thailand: "Thailand", ke: "Kenya", kenya: "Kenya", ng: "Nigeria", nigeria: "Nigeria",
};
/** Two-letter codes the platforms take, for the manual instructions. */
export const COUNTRY_CODES: Record<string, string> = Object.fromEntries(Object.entries(COUNTRIES).filter(([k]) => k.length === 2).map(([k, v]) => [v, k.toUpperCase()]));
const PHONE_COUNTRY: [string, string][] = [["+971", "United Arab Emirates"], ["+966", "Saudi Arabia"], ["+974", "Qatar"], ["+968", "Oman"], ["+965", "Kuwait"], ["+973", "Bahrain"], ["+977", "Nepal"], ["+880", "Bangladesh"], ["+94", "Sri Lanka"], ["+91", "India"], ["+65", "Singapore"], ["+61", "Australia"], ["+44", "United Kingdom"], ["+1", "United States"]];

const clean = (s: string) => s.trim().toLowerCase().replace(/[._]/g, " ").replace(/\s+/g, " ");
const title = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()).replace(/\bAnd\b/g, "and");

/** A region name as typed (any case, short codes, old names) → the name tests and leads are matched on. */
export function normalizeRegion(level: RegionLevel, raw: string | null | undefined): string | null {
  if (!raw) return null;
  const c = clean(raw);
  if (!c) return null;
  if (level === "country") return COUNTRIES[c] ?? title(raw);
  if (level === "state") {
    if (STATE_ALIASES[c]) return STATE_ALIASES[c]!;
    const hit = INDIA_STATES.find((s) => s.toLowerCase() === c);
    return hit ?? title(raw);
  }
  if (CITY_ALIASES[c]) return CITY_ALIASES[c]!;
  const city = Object.keys(CITY_STATE).find((k) => k.toLowerCase() === c);
  return city ?? title(raw);
}

/** The Indian state of a known city, or null. */
export const stateOfCity = (city: string) => CITY_STATE[normalizeRegion("city", city) ?? ""] ?? null;

const firstValue = (v: unknown): string | null => {
  if (Array.isArray(v)) return firstValue(v[0]);
  return typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null;
};
const fieldMatching = (fields: Record<string, unknown>, re: RegExp) => {
  for (const [k, v] of Object.entries(fields)) if (re.test(k.toLowerCase())) {
    const s = firstValue(v);
    if (s) return s;
  }
  return null;
};

/**
 * Where a lead is from, at one level, from its form answers (city, state, country fields in any common
 * spelling) and phone code. A city also gives its state, and an Indian state or city gives the country.
 */
export function regionOfLead(level: RegionLevel, fields: unknown, phone?: string | null): string | null {
  const f = fields && typeof fields === "object" && !Array.isArray(fields) ? (fields as Record<string, unknown>) : {};
  const city = normalizeRegion("city", fieldMatching(f, /(^|_|\s)(city|town)($|_|\s)/) ?? fieldMatching(f, /city/));
  const state = normalizeRegion("state", fieldMatching(f, /(^|_|\s)(state|province|region)($|_|\s)/));
  const country = normalizeRegion("country", fieldMatching(f, /country/));
  if (level === "city") return city;
  if (level === "state") return state ?? (city ? stateOfCity(city) : null);
  if (country) return country;
  if ((state && (INDIA_STATES as readonly string[]).includes(state)) || (city && CITY_STATE[city])) return "India";
  const p = (phone ?? "").replace(/[^\d+]/g, "");
  if (p.startsWith("+")) for (const [code, name] of PHONE_COUNTRY) if (p.startsWith(code)) return name;
  return null;
}

// ───────── Geo holdout test setup ─────────

export const GEO_APPLY_MODES = ["exclude", "pause", "manual"] as const;
export type GeoApplyMode = (typeof GEO_APPLY_MODES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31");

export const geoTestSchema = z
  .object({
    name: z.string().trim().min(2, "Name the test").max(120),
    regionLevel: z.enum(REGION_LEVELS),
    /** Ads are switched off here during the test. */
    testRegions: z.array(z.string().trim().min(1)).min(1, "Pick at least one test region").max(50),
    /** Ads keep running here. */
    controlRegions: z.array(z.string().trim().min(1)).min(1, "Pick at least one control region").max(50),
    campaignIds: z.array(z.string()).max(100).default([]),
    metric: z.enum(LIFT_METRICS).default("leads"),
    startDate: isoDate,
    endDate: isoDate,
    /** Days just before the start the regions are compared on. */
    preDays: z.number().int().min(GEO_MIN_DAYS).max(120).default(28),
    /**
     * exclude: the app removes the test regions from the campaigns' targeting where the platform's API allows it (steps shown otherwise);
     * pause: the campaigns serve only the test regions, so the app pauses them for the test; manual: you do it, following the steps shown.
     */
    applyMode: z.enum(GEO_APPLY_MODES).default("exclude"),
  })
  .refine((t) => t.startDate <= t.endDate && daysBetween(t.startDate, t.endDate) >= GEO_MIN_DAYS && daysBetween(t.startDate, t.endDate) <= 90, {
    path: ["endDate"],
    message: `Run the test for ${GEO_MIN_DAYS} to 90 days`,
  })
  .transform((t) => ({
    ...t,
    testRegions: [...new Set(t.testRegions.map((r) => normalizeRegion(t.regionLevel, r)!))],
    controlRegions: [...new Set(t.controlRegions.map((r) => normalizeRegion(t.regionLevel, r)!))],
  }))
  .refine((t) => !t.testRegions.some((r) => t.controlRegions.includes(r)), { path: ["controlRegions"], message: "A region can't be in both groups" });
export type GeoTestInput = z.infer<typeof geoTestSchema>;

// ───────── Difference in differences ─────────

export interface GeoSeries {
  /** Per day, same days for test and control. */
  testPre: readonly number[];
  controlPre: readonly number[];
  testDuring: readonly number[];
  controlDuring: readonly number[];
}

const total = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Lift of the ads, from a holdout where ads were off in the test regions.
 * Each group's level during the test is indexed to its own level before (during ÷ before, per day).
 * The control's index says what the test regions would have done with ads on; the gap between the two
 * indexes is the difference in differences. lift = control index ÷ test index − 1 (ads' extra on top of
 * no ads), and `incremental` the results the ads would have added in the test regions over the test.
 * Null when a group had nothing before the test or nothing at all during it.
 */
export function geoLift(s: GeoSeries): { lift: number; incremental: number; testIndex: number; controlIndex: number; did: number } | null {
  const tp = total(s.testPre) / Math.max(1, s.testPre.length);
  const cp = total(s.controlPre) / Math.max(1, s.controlPre.length);
  const td = total(s.testDuring) / Math.max(1, s.testDuring.length);
  const cd = total(s.controlDuring) / Math.max(1, s.controlDuring.length);
  if (tp <= 0 || cp <= 0 || td <= 0) return null;
  const testIndex = td / tp;
  const controlIndex = cd / cp;
  const lift = controlIndex / testIndex - 1;
  return { lift, incremental: total(s.testDuring) * lift, testIndex, controlIndex, did: controlIndex - testIndex };
}

/** Value at quantile q (0–1) of a sorted list, linear between points. */
export function quantile(sorted: readonly number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/**
 * 95% range for the lift by resampling days with replacement (before-days and during-days separately,
 * test and control of the same day kept together, so shared ups and downs stay shared).
 */
export function bootstrapLift(s: GeoSeries, opts: { samples?: number; seed?: number; level?: number } = {}): { low: number; high: number; samples: number } | null {
  const n = opts.samples ?? BOOTSTRAP_SAMPLES;
  const rnd = seededRandom(opts.seed ?? 20261230);
  const pick = (len: number) => Array.from({ length: len }, () => Math.floor(rnd() * len));
  const lifts: number[] = [];
  for (let i = 0; i < n; i++) {
    const pre = pick(s.testPre.length);
    const dur = pick(s.testDuring.length);
    const r = geoLift({
      testPre: pre.map((j) => s.testPre[j]!),
      controlPre: pre.map((j) => s.controlPre[j]!),
      testDuring: dur.map((j) => s.testDuring[j]!),
      controlDuring: dur.map((j) => s.controlDuring[j]!),
    });
    if (r) lifts.push(r.lift);
  }
  if (lifts.length < n / 2) return null;
  lifts.sort((a, b) => a - b);
  const alpha = (1 - (opts.level ?? 0.95)) / 2;
  return { low: quantile(lifts, alpha), high: quantile(lifts, 1 - alpha), samples: lifts.length };
}

/** "21%" from 0.21, whole percent. */
export const pctText = (v: number) => `${Math.round(v * 100)}%`;

/** One plain sentence for a lift and its range. */
export function liftVerdict(word: string, lift: number, low: number | null, high: number | null): string {
  const range = low != null && high != null ? ` (range ${Math.round(low * 100)}–${Math.round(high * 100)}%)` : "";
  if (low != null && high != null && low <= 0 && high >= 0) {
    return `No clear effect yet: the ads may have added about ${pctText(lift)} ${word}, but the range (${Math.round(low * 100)}–${Math.round(high * 100)}%) includes zero. Run longer or use bigger regions.`;
  }
  if (lift < 0) return `The regions without ads did better than expected: about ${pctText(-lift)} more ${word} without ads${range}. Check the regions are comparable.`;
  return `Ads brought about ${pctText(lift)} extra ${word}${range}.`;
}

/** What is still missing before a geo test can be read, or null. */
export function geoGuard(s: GeoSeries, word: string): string | null {
  if (s.testPre.length < GEO_MIN_DAYS) return `Needs at least ${GEO_MIN_DAYS} days before the test to compare against.`;
  if (total(s.testPre) < GEO_MIN_PRE_RESULTS || total(s.controlPre) < GEO_MIN_PRE_RESULTS) {
    return `Too few ${word} before the test to compare (test regions ${Math.round(total(s.testPre))}, control ${Math.round(total(s.controlPre))}; each needs at least ${GEO_MIN_PRE_RESULTS}). Use bigger regions or a longer comparison period.`;
  }
  if (!s.testDuring.length) return "The test hasn't started yet.";
  if (s.testDuring.length < 3) return "The test is only a few days old; give it at least 3 days before reading it.";
  if (total(s.testDuring) <= 0) return `No ${word} at all in the test regions during the test yet, so the lift can't be measured.`;
  return null;
}

// ───────── Manual steps ─────────

/** Exact steps for switching off the test regions by hand, per platform. */
export function manualHoldoutSteps(platform: string, campaignName: string, regions: readonly string[], level: RegionLevel, from: string, to: string): string[] {
  const list = regions.join(", ");
  const kind = level === "country" ? "countries" : level === "state" ? "states/regions" : "cities";
  const codes = level === "country" ? ` (codes: ${regions.map((r) => COUNTRY_CODES[r] ?? r).join(", ")})` : "";
  if (platform === "META") {
    return [
      `Open Meta Ads Manager → Campaigns → "${campaignName}" → each ad set → Audience → Locations.`,
      `Under Locations choose "Exclude" and add these ${kind}: ${list}${codes}.`,
      `Publish. Leave it like this from ${from} to ${to}, then remove the exclusions.`,
    ];
  }
  if (platform === "GOOGLE") {
    return [
      `Open Google Ads → Campaigns → "${campaignName}" → Settings → Locations.`,
      `Choose "Enter another location", search each of these ${kind} and pick "Exclude": ${list}${codes}.`,
      `Save. Leave it like this from ${from} to ${to}, then remove the exclusions.`,
    ];
  }
  return [
    `Open the ad platform → campaign "${campaignName}" → its location or geo targeting.`,
    `Exclude these ${kind}: ${list}${codes}. If the platform can't exclude places, pause the campaign if it serves only these ${kind}.`,
    `Keep it like this from ${from} to ${to}, then undo it.`,
  ];
}

// ───────── Conversion lift studies (Meta) ─────────

export const liftStudySchema = z
  .object({
    name: z.string().trim().min(2, "Name the study").max(160),
    platform: z.enum(PLATFORMS).default("META"),
    studyId: z.string().trim().max(80).nullable().default(null),
    startDate: isoDate,
    endDate: isoDate,
    /** Free text, e.g. the campaigns the study covered. */
    campaigns: z.string().trim().max(500).nullable().default(null),
    /** Conversions in the group that saw ads and in the holdout, and each group's size (people reached / in the group). */
    testConversions: z.number().min(0).nullable().default(null),
    controlConversions: z.number().min(0).nullable().default(null),
    testSize: z.number().positive().nullable().default(null),
    controlSize: z.number().positive().nullable().default(null),
    /** As the platform reported them, when entered directly. Percent values: 38 = 38%. */
    incrementalConversions: z.number().nullable().default(null),
    liftPct: z.number().min(-100).max(10_000).nullable().default(null),
    lowPct: z.number().min(-100).max(10_000).nullable().default(null),
    highPct: z.number().min(-100).max(10_000).nullable().default(null),
    /** The platform's confidence that the ads caused a lift, in percent. */
    confidencePct: z.number().min(0).max(100).nullable().default(null),
    /** Conversions the platform itself attributed to the same campaigns in the same dates, when known. */
    attributedConversions: z.number().min(0).nullable().default(null),
    spend: z.number().min(0).nullable().default(null),
  })
  .refine((s) => s.startDate <= s.endDate, { path: ["endDate"], message: "The end comes before the start" })
  .refine((s) => s.liftPct != null || s.incrementalConversions != null || (s.testConversions != null && s.controlConversions != null), {
    path: ["liftPct"],
    message: "Enter the lift %, the extra conversions, or both groups' conversions",
  });
export type LiftStudyInput = z.infer<typeof liftStudySchema>;

/**
 * A lift study's result from the two groups: the holdout's conversions scaled to the test group's size are
 * what would have happened without ads. Range from the rate ratio of two Poisson counts:
 * log(ratio) ± 1.96·√(1/test + 1/control).
 */
export function liftFromGroups(testConv: number, controlConv: number, testSize: number | null, controlSize: number | null) {
  const scale = testSize && controlSize ? testSize / controlSize : 1;
  const baseline = controlConv * scale;
  if (baseline <= 0 || testConv <= 0) return null;
  const ratio = testConv / baseline;
  const se = Math.sqrt(1 / testConv + 1 / controlConv);
  return { lift: ratio - 1, incremental: testConv - baseline, low: Math.exp(Math.log(ratio) - 1.96 * se) - 1, high: Math.exp(Math.log(ratio) + 1.96 * se) - 1 };
}

/** The lift numbers of a study, whatever was entered: groups first, then the platform's own figures. */
export function studyResult(s: Pick<LiftStudyInput, "testConversions" | "controlConversions" | "testSize" | "controlSize" | "incrementalConversions" | "liftPct" | "lowPct" | "highPct">) {
  const fromGroups = s.testConversions != null && s.controlConversions != null ? liftFromGroups(s.testConversions, s.controlConversions, s.testSize, s.controlSize) : null;
  const lift = s.liftPct != null ? s.liftPct / 100 : (fromGroups?.lift ?? null);
  let incremental = s.incrementalConversions ?? fromGroups?.incremental ?? null;
  if (incremental == null && lift != null && s.testConversions != null && lift > -1) incremental = s.testConversions - s.testConversions / (1 + lift);
  const low = s.lowPct != null ? s.lowPct / 100 : (fromGroups?.low ?? null);
  const high = s.highPct != null ? s.highPct / 100 : (fromGroups?.high ?? null);
  return { lift, incremental, low, high };
}

/** Splits one CSV line, with quotes. */
function csvCells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const HEADERS: [keyof LiftStudyInput, RegExp][] = [
  ["studyId", /^(study id|test id|id)$/],
  ["name", /(study name|test name|^name$|^study$)/],
  ["startDate", /^(start|from|begin|reporting start|date start)/],
  ["endDate", /^(end|to$|finish|stop|reporting end|date end)/],
  ["campaigns", /campaign/],
  ["incrementalConversions", /(incremental|extra) (conversions|results|purchases|leads)/],
  ["liftPct", /^(conversion )?lift( %| percent| \(%\))?$/],
  ["lowPct", /(lower|^low)/],
  ["highPct", /(upper|^high)/],
  ["confidencePct", /(confidence|probability)/],
  ["testConversions", /test.*(conversions|results)|(conversions|results).*test/],
  ["controlConversions", /(control|holdout).*(conversions|results)|(conversions|results).*(control|holdout)/],
  ["testSize", /test.*(reach|size|people|users)|(reach|size).*test/],
  ["controlSize", /(control|holdout).*(reach|size|people|users)|(reach|size).*(control|holdout)/],
  ["attributedConversions", /attributed/],
  ["spend", /(spend|amount spent|cost)/],
];

const asNumber = (v: string) => {
  const n = Number(v.replace(/[%,₹$\s]/g, ""));
  return v.trim() && Number.isFinite(n) ? n : null;
};
const asDate = (v: string) => {
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  const d = Date.parse(t);
  return Number.isFinite(d) ? new Date(d).toISOString().slice(0, 10) : t;
};

/**
 * Reads lift studies from a CSV (comma, semicolon or tab separated, first row the headers). Column names
 * are matched loosely ("Conversion lift %", "Lower bound", "Test group conversions", "Holdout reach"…).
 * Returns the rows that parse and a message for each that doesn't.
 */
export function parseLiftCsv(text: string): { rows: LiftStudyInput[]; errors: string[] } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { rows: [], errors: ["The file needs a header row and at least one study."] };
  const head = lines[0]!;
  const sep = head.includes("\t") ? "\t" : head.split(";").length > head.split(",").length ? ";" : ",";
  const headers = csvCells(head, sep).map((h) => h.toLowerCase().replace(/[_]/g, " ").replace(/\s+/g, " "));
  const used = new Set<number>();
  const col = new Map<keyof LiftStudyInput, number>();
  for (const [key, re] of HEADERS) {
    const i = headers.findIndex((h, j) => !used.has(j) && re.test(h));
    if (i >= 0) {
      col.set(key, i);
      used.add(i);
    }
  }
  const rows: LiftStudyInput[] = [];
  const errors: string[] = [];
  lines.slice(1).forEach((line, n) => {
    const cells = csvCells(line, sep);
    const get = (k: keyof LiftStudyInput) => (col.has(k) ? (cells[col.get(k)!] ?? "") : "");
    const numeric = ["incrementalConversions", "liftPct", "lowPct", "highPct", "confidencePct", "testConversions", "controlConversions", "testSize", "controlSize", "attributedConversions", "spend"] as const;
    const raw: Record<string, unknown> = {
      name: get("name") || `Lift study ${n + 1}`,
      studyId: get("studyId") || null,
      startDate: asDate(get("startDate")),
      endDate: asDate(get("endDate")),
      campaigns: get("campaigns") || null,
    };
    for (const k of numeric) raw[k] = asNumber(get(k));
    const parsed = liftStudySchema.safeParse(raw);
    if (parsed.success) rows.push(parsed.data);
    else errors.push(`Row ${n + 2}: ${parsed.error.issues[0]?.message ?? "couldn't read it"}`);
  });
  return { rows, errors };
}

// ───────── DTOs ─────────

/** SCHEDULED: started before its first day; the regions are switched off when that day comes. */
export type GeoTestStatus = "DRAFT" | "SCHEDULED" | "RUNNING" | "COMPLETED" | "CANCELLED";

export interface GeoTestActionDTO {
  campaignId: string;
  campaignName: string;
  platform: string;
  /** paused: the app paused it; excluded: the app excluded the regions; manual: steps to follow. */
  kind: "paused" | "excluded" | "manual";
  ok: boolean;
  error: string | null;
  steps: string[];
  restored: boolean;
  /**
   * Server only (never sent to the app): what the connector needs to undo the exclusion exactly, e.g. each
   * Meta ad set's original targeting or the Google criteria the app added.
   */
  restore?: Record<string, unknown> | null;
}

export interface GeoTestResultDTO {
  ready: boolean;
  message: string | null;
  metric: LiftMetric;
  days: { date: string; period: "pre" | "during"; test: number; control: number }[];
  totals: { testPre: number; controlPre: number; testDuring: number; controlDuring: number };
  lift: number | null;
  low: number | null;
  high: number | null;
  incremental: number | null;
  testIndex: number | null;
  controlIndex: number | null;
  verdict: string | null;
  /** Leads that had no region on them and could not be counted. */
  unknownRegion: number;
}

export interface GeoTestDTO {
  id: string;
  name: string;
  status: GeoTestStatus;
  regionLevel: RegionLevel;
  testRegions: string[];
  controlRegions: string[];
  campaignIds: string[];
  metric: LiftMetric;
  startDate: string;
  endDate: string;
  preDays: number;
  applyMode: GeoApplyMode;
  actions: GeoTestActionDTO[];
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  result: GeoTestResultDTO | null;
}

export interface LiftStudyDTO extends LiftStudyInput {
  id: string;
  source: "manual" | "csv";
  createdAt: string;
  result: { lift: number | null; incremental: number | null; low: number | null; high: number | null; verdict: string | null };
  /** Leads Lead ROI saw from the same platform in the same dates, to set next to the study. */
  attributedLeads: number;
  /** Conversions the platform reported for its campaigns in those dates (synced metrics). */
  platformConversions: number;
  /** incremental ÷ what the platform attributed: 0.6 = 6 in 10 attributed conversions were truly extra. */
  incrementalShare: number | null;
}

/** The regions leads came from, to pick from. */
export interface RegionOptionsDTO {
  level: RegionLevel;
  regions: { name: string; leads: number }[];
  unknown: number;
}
