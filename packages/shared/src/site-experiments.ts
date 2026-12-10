/**
 * A/B tests on a tracked website, and the per-ad filters on the click heatmap.
 * The statistics here are pure functions so the API, the web app and the tests agree.
 */
import { z } from "zod";
import type { Channel, SiteHeatmapDTO } from "./site-analytics";

// ───────── A/B tests ─────────

export const EXPERIMENT_STATUSES = ["draft", "running", "paused", "stopped"] as const;
export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];
export const EXPERIMENT_VARIANT_KEYS = ["a", "b", "c", "d"] as const;
export type ExperimentVariantKey = (typeof EXPERIMENT_VARIANT_KEYS)[number];
export const EXPERIMENTS_PER_SITE_MAX = 20;
/** Built-in goals any site has; a site's own goals are named `goal:<id>`. */
export const EXPERIMENT_EVENT_GOALS = ["form_submit", "call_click", "whatsapp_click"] as const;
export const EXPERIMENT_EVENT_GOAL_LABELS: Record<(typeof EXPERIMENT_EVENT_GOALS)[number], string> = {
  form_submit: "Form sent",
  call_click: "Call button tap",
  whatsapp_click: "WhatsApp tap",
};
/** What the script adds to events: `<experimentId>:<variant>`, up to five, comma separated. */
export const EXPERIMENT_TAG = /^[a-z0-9]{8,40}:[a-d](,[a-z0-9]{8,40}:[a-d]){0,4}$/;
/** Visitors each variant needs before the verdict says anything. */
export const EXPERIMENT_MIN_VISITORS = 100;
/** Probability of being best at which a variant is called the winner. */
export const EXPERIMENT_WIN_PROBABILITY = 0.95;

/** Only text and attributes change; no HTML or script is ever written into the page. */
export const experimentChangeSchema = z
  .object({
    selector: z
      .string()
      .trim()
      .min(1, "Say which element, as a CSS selector.")
      .max(200, "Keep the selector under 200 characters.")
      .refine((v) => !/[<>{}]/.test(v), "That does not look like a CSS selector."),
    /** text: replace the element's text. hide: hide it. href: point a link somewhere else. */
    kind: z.enum(["text", "hide", "href"]),
    value: z.string().max(500, "Keep it under 500 characters.").optional().default(""),
  })
  .refine((c) => c.kind !== "text" || c.value.trim().length > 0, { message: "Write the new text.", path: ["value"] })
  .refine((c) => c.kind !== "href" || /^(https?:\/\/[^\s]+|\/(?!\/)[^\s]*)$/i.test(c.value.trim()), { message: "Use a web address (https://…) or a path that starts with /.", path: ["value"] });
export type ExperimentChange = z.infer<typeof experimentChangeSchema>;

export const experimentVariantSchema = z
  .object({
    name: z.string().trim().min(1, "Name the variant.").max(40),
    /** Share of visitors, in percent */
    weight: z.number().int().min(0).max(100),
    /** Split URL test: send this variant's visitors to another page on the same site */
    redirect: z.string().trim().max(500).optional().nullable().transform((v) => v || null),
    changes: z.array(experimentChangeSchema).max(10, "At most 10 changes per variant.").optional().default([]),
  })
  .refine((v) => !(v.redirect && v.changes.length), { message: "A variant either sends visitors to another page or changes this one, not both." });
export type ExperimentVariantInput = z.infer<typeof experimentVariantSchema>;

const goalSchema = z.string().regex(/^(form_submit|call_click|whatsapp_click|goal:[A-Za-z0-9_-]{1,40})$/, "Pick a goal.");
const pathSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(/^\/[^\s?#]*$/, "Use the page's path, like /pricing.");

const variantsSchema = z
  .array(experimentVariantSchema)
  .min(2, "A test needs the original and at least one variant.")
  .max(4, "At most four variants, the original included.")
  .refine((vs) => vs.reduce((a, v) => a + v.weight, 0) === 100, "The traffic split must add up to 100%.")
  .refine((vs) => !vs[0]?.redirect && !vs[0]?.changes.length, "The first variant is the original page: leave it unchanged.")
  .refine((vs) => vs.slice(1).every((v) => v.redirect || v.changes.length), "Each variant needs a change or a page to send visitors to.");

export const createExperimentSchema = z.object({
  name: z.string().trim().min(2, "Name the test.").max(80),
  path: pathSchema,
  goal: goalSchema,
  variants: variantsSchema,
});
export type CreateExperimentInput = z.infer<typeof createExperimentSchema>;
export const updateExperimentSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  path: pathSchema.optional(),
  goal: goalSchema.optional(),
  variants: variantsSchema.optional(),
});
export const experimentWinnerSchema = z.object({ key: z.enum(EXPERIMENT_VARIANT_KEYS) });

export interface ExperimentVariantDTO extends ExperimentVariantInput {
  key: ExperimentVariantKey;
}

export interface ExperimentResultRow {
  key: ExperimentVariantKey;
  name: string;
  visitors: number;
  conversions: number;
  /** conversions / visitors */
  rate: number;
  /** Relative change in conversion rate against the original; null for the original or when it has none */
  uplift: number | null;
  /** Chance this variant has the highest true conversion rate, 0–1 */
  probBest: number;
}

export interface ExperimentVerdict {
  level: "wait" | "leaning" | "winner";
  text: string;
  bestKey: ExperimentVariantKey | null;
}

export interface SiteExperimentDTO {
  id: string;
  name: string;
  path: string;
  goal: string;
  goalLabel: string;
  status: ExperimentStatus;
  variants: ExperimentVariantDTO[];
  winnerKey: ExperimentVariantKey | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  results: ExperimentResultRow[];
  verdict: ExperimentVerdict;
}

/** What the script receives: running tests only, in a compact shape. */
export interface TrackerExperiment {
  id: string;
  p: string;
  /**
   * Other addresses of the same page, as "<host><path>" (e.g. "offers.brand.com/diwali", "offers.brand.com/"):
   * a landing page under test is also served on the workspace's verified custom domains.
   */
  a?: string[];
  /** r: where the variant sends visitors; ra: the same page's address on a custom domain (used when opened at one of `a`) */
  v: { k: ExperimentVariantKey; w: number; r?: string; ra?: string; c?: { s: string; k: ExperimentChange["kind"]; v: string }[] }[];
}

// ───────── Statistics ─────────

/** Small seeded generator (mulberry32), so results are stable between page loads. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand: () => number) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** Gamma(shape, 1) by Marsaglia and Tsang; shape is at least 1 here (a uniform prior). */
function gamma(shape: number, rand: () => number): number {
  if (shape < 1) return gamma(shape + 1, rand) * Math.pow(rand() || Number.MIN_VALUE, 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal(rand);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rand();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/**
 * Probability that each arm has the highest true conversion rate, with a Beta(1, 1) prior on each
 * (Beta-Binomial model), estimated by Monte Carlo. Sums to 1. Arms with no visitors share evenly.
 */
export function probabilityToBeBest(arms: { visitors: number; conversions: number }[], draws = 20_000, seed = 20261219): number[] {
  if (arms.length === 0) return [];
  if (arms.length === 1) return [1];
  const rand = rng(seed);
  const wins = arms.map(() => 0);
  const params = arms.map((a) => {
    const n = Math.max(0, Math.floor(a.visitors));
    const c = Math.min(n, Math.max(0, Math.floor(a.conversions)));
    return [1 + c, 1 + n - c] as const;
  });
  for (let i = 0; i < draws; i++) {
    let best = -1;
    let at = 0;
    for (let j = 0; j < params.length; j++) {
      const [al, be] = params[j]!;
      const x = gamma(al, rand);
      const y = gamma(be, rand);
      const s = x / (x + y);
      if (s > best) {
        best = s;
        at = j;
      }
    }
    wins[at]!++;
  }
  return wins.map((w) => w / draws);
}

/** Rate, uplift against the first arm (the original) and probability to be best, per arm. */
export function experimentResults<K extends string>(arms: { key: K; name: string; visitors: number; conversions: number }[]) {
  const probs = probabilityToBeBest(arms);
  const control = arms[0];
  const controlRate = control && control.visitors ? control.conversions / control.visitors : 0;
  return arms.map((a, i) => {
    const rate = a.visitors ? a.conversions / a.visitors : 0;
    return { key: a.key, name: a.name, visitors: a.visitors, conversions: a.conversions, rate, uplift: i === 0 || !controlRate ? null : rate / controlRate - 1, probBest: probs[i] ?? 0 };
  });
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** One plain sentence on what the numbers mean. */
export function experimentVerdict<K extends string>(rows: { key: K; name: string; visitors: number; conversions: number; probBest: number }[], minVisitors = EXPERIMENT_MIN_VISITORS): { level: ExperimentVerdict["level"]; text: string; bestKey: K | null } {
  if (rows.length < 2) return { level: "wait", text: "Add a variant to compare.", bestKey: null };
  const fewest = Math.min(...rows.map((r) => r.visitors));
  const conversions = rows.reduce((a, r) => a + r.conversions, 0);
  if (fewest < minVisitors || conversions < 5) {
    const more = Math.max(0, minVisitors - fewest);
    return { level: "wait", text: more > 0 ? `Not enough visitors yet — about ${more} more per variant before the numbers mean much.` : "Not enough conversions yet — keep it running.", bestKey: null };
  }
  const best = rows.reduce((a, r) => (r.probBest > a.probBest ? r : a), rows[0]!);
  const isControl = best === rows[0];
  const who = isControl ? `The original (${best.name})` : best.name;
  if (best.probBest >= EXPERIMENT_WIN_PROBABILITY) {
    return { level: "winner", text: isControl ? `${who} is ${pct(best.probBest)} likely the best — the changes are not helping.` : `${who} is ${pct(best.probBest)} likely better — you can pick it as the winner.`, bestKey: best.key };
  }
  if (best.probBest >= 0.7) return { level: "leaning", text: `${who} is ${pct(best.probBest)} likely ${isControl ? "the best" : "better"} — keep running until ${pct(EXPERIMENT_WIN_PROBABILITY)}.`, bestKey: best.key };
  return { level: "leaning", text: `No clear difference yet (best is ${who} at ${pct(best.probBest)}) — keep running.`, bestKey: null };
}

// ───────── Per-ad heatmap ─────────

export const HEATMAP_CLICK_ID_TYPES = ["gclid", "fbclid", "msclkid", "ttclid", "li_fat_id"] as const;

/** Narrow the heatmap to visits from one campaign, ad (utm_content), click id type or channel. */
export const heatmapAdFilterSchema = z.object({
  campaign: z.string().trim().max(150).optional().transform((v) => v || undefined),
  ad: z.string().trim().max(150).optional().transform((v) => v || undefined),
  /** A click id type (gclid, fbclid…) or a channel (paid, organic…) */
  source: z.string().trim().max(20).optional().transform((v) => v || undefined),
});
export type HeatmapAdFilter = { campaign?: string; ad?: string; source?: string };

export interface SiteHeatmapSourcesDTO {
  /** Campaigns and ads whose visits reached the page, most visits first */
  ads: { campaign: string | null; ad: string | null; sessions: number }[];
  clickIds: { type: string; sessions: number }[];
  channels: { channel: Channel; sessions: number }[];
}
export type SiteHeatmapWithSourcesDTO = SiteHeatmapDTO & { sources?: SiteHeatmapSourcesDTO; filter?: HeatmapAdFilter };
