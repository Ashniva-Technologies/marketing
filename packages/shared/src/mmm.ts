/**
 * Lightweight marketing mix model (MMM), in plain TypeScript: daily spend per channel (synced ad platforms plus
 * offline channels the team types in) against a daily outcome (leads or revenue).
 *
 *   outcome_t = base + trend + weekday + (yearly season, with a year of data) + Σ_c β_c · hill(adstock(spend_c)_t)
 *
 *  - adstock: geometric carry-over, a_t = x_t + θ · a_{t-1} (θ = how much of yesterday's effect is left today)
 *  - hill: diminishing returns, a^s / (a^s + K^s) (K = the level where a channel reaches half its maximum effect)
 *  - fit: ridge regression (a Gaussian prior on every coefficient, so a "Bayesian-lite" MAP fit) with channel
 *    effects kept at zero or above; θ, K and s per channel are picked from a small grid by coordinate descent
 *  - uncertainty: moving-block bootstrap of the residuals (7-day blocks), refitting the regression each time
 *
 * Everything here is pure (no database), seeded and deterministic, so tests can check that it recovers effects
 * planted in synthetic data. The results are a model estimate, not a measurement.
 */
import { z } from "zod";

export const MMM_OUTCOMES = ["leads", "revenue"] as const;
export type MmmOutcome = (typeof MMM_OUTCOMES)[number];

/** Minimum data before a model is fitted. */
export const MMM_MIN_DAYS = 90;
/** A channel needs spend on at least this many days… */
export const MMM_MIN_ACTIVE_DAYS = 14;
/** …and its daily spend must vary (coefficient of variation) at least this much, or its effect can't be told from the base. */
export const MMM_MIN_SPEND_CV = 0.15;
/** At most this many days are used (the most recent). */
export const MMM_MAX_DAYS = 730;
export const MMM_BOOTSTRAP = 200;

export const mmmSettingsSchema = z.object({
  outcome: z.enum(MMM_OUTCOMES).default("leads"),
  /** Days of history to use (90–730); the most recent days up to yesterday. */
  days: z.number().int().min(MMM_MIN_DAYS).max(MMM_MAX_DAYS).default(365),
});
export type MmmSettings = z.infer<typeof mmmSettingsSchema>;

export const mmmOfflineSpendSchema = z
  .object({
    channel: z.string().trim().min(1, "Name the channel, like TV or Print").max(40),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
    amount: z.number().positive("Enter the amount spent").max(1e12),
    note: z.string().trim().max(200).optional().nullable(),
  })
  .refine((v) => v.endDate >= v.startDate, { message: "The end date can't be before the start date", path: ["endDate"] })
  .refine((v) => Date.parse(`${v.endDate}T00:00:00Z`) - Date.parse(`${v.startDate}T00:00:00Z`) <= 366 * 86_400_000, { message: "One entry can cover at most a year", path: ["endDate"] });
export type MmmOfflineSpendInput = z.infer<typeof mmmOfflineSpendSchema>;

export const mmmAllocateSchema = z.object({
  /** Total daily budget to split across the channels (workspace currency). */
  dailyBudget: z.number().positive().max(1e10),
  bounds: z.array(z.object({ key: z.string().max(60), min: z.number().min(0), max: z.number().min(0) })).max(40).default([]),
});
export type MmmAllocateInput = z.infer<typeof mmmAllocateSchema>;

// ───────── Inputs and outputs ─────────

export interface MmmChannelInput {
  key: string;
  label: string;
  /** Typed in by the team (TV, print, hoardings…) rather than synced */
  offline: boolean;
  /** Daily spend, one value per day in `days` */
  spend: number[];
}

export interface MmmInput {
  /** Consecutive YYYY-MM-DD days, oldest first */
  days: string[];
  outcome: number[];
  channels: MmmChannelInput[];
}

export interface MmmTransform {
  decay: number;
  /** Half-saturation point, in adstocked daily spend */
  half: number;
  shape: number;
}

export interface MmmChannelResult {
  key: string;
  label: string;
  offline: boolean;
  spend: number;
  avgDailySpend: number;
  /** Outcome the model gives this channel over the window, with an 80% range */
  contribution: number;
  contributionLow: number;
  contributionHigh: number;
  /** Share of the whole outcome (0–1) */
  share: number;
  /** Outcome per 1 unit of spend (revenue: ROI as a multiple; leads: leads per unit), with range */
  roi: number | null;
  roiLow: number | null;
  roiHigh: number | null;
  /** Spend per outcome (cost per lead the model credits), with range */
  costPerResult: number | null;
  /** Extra outcome per extra unit of daily spend at today's level */
  marginalRoi: number | null;
  transform: MmmTransform;
  coefficient: number;
  /** Steady-state daily outcome at a daily spend level */
  curve: { spend: number; outcome: number }[];
}

export interface MmmExcludedChannel {
  key: string;
  label: string;
  spend: number;
  reason: string;
}

export interface MmmFit {
  r2: number;
  /** Mean absolute % error on days with an outcome */
  mape: number | null;
  /** The last 14 days predicted by a model fitted without them */
  holdoutMape: number | null;
  quality: "good" | "fair" | "poor";
  lambda: number;
}

export interface MmmModelResult {
  days: number;
  from: string;
  to: string;
  totalOutcome: number;
  baseContribution: number;
  baseShare: number;
  channels: MmmChannelResult[];
  excluded: MmmExcludedChannel[];
  fit: MmmFit;
  /** Actual vs fitted per day (weekly sums), for the chart */
  weekly: { week: string; actual: number; fitted: number; base: number }[];
  warnings: string[];
}

export type MmmDataCheck = { ok: true; channels: MmmChannelInput[]; excluded: MmmExcludedChannel[] } | { ok: false; reason: string; excluded: MmmExcludedChannel[] };

// ───────── Small math ─────────

const sum = (a: readonly number[]) => a.reduce((s, v) => s + v, 0);
const mean = (a: readonly number[]) => (a.length ? sum(a) / a.length : 0);
const sd = (a: readonly number[]) => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1));
};

/** Seeded PRNG (mulberry32): same seed, same numbers. */
export function mmmRandom(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Geometric adstock: today's effective spend is today's spend plus what is left of earlier days. */
export function adstock(x: readonly number[], decay: number): number[] {
  const out = new Array<number>(x.length);
  let carry = 0;
  for (let i = 0; i < x.length; i++) {
    carry = x[i]! + decay * carry;
    out[i] = carry;
  }
  return out;
}

/** Hill saturation, 0 → 1: a^s / (a^s + half^s). */
export function hill(a: number, half: number, shape: number): number {
  if (a <= 0 || half <= 0) return 0;
  const p = Math.pow(a / half, shape);
  return p / (1 + p);
}

/** Solves (A) x = b for a symmetric positive-definite A (Cholesky). Returns null when A isn't positive definite. */
export function solveSpd(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const L = A.map(() => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i]![j]!;
      for (let k = 0; k < j; k++) s -= L[i]![k]! * L[j]![k]!;
      if (i === j) {
        if (s <= 1e-12) return null;
        L[i]![i] = Math.sqrt(s);
      } else L[i]![j] = s / L[j]![j]!;
    }
  }
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let s = b[i]!;
    for (let k = 0; k < i; k++) s -= L[i]![k]! * y[k]!;
    y[i] = s / L[i]![i]!;
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i]!;
    for (let k = i + 1; k < n; k++) s -= L[k]![i]! * x[k]!;
    x[i] = s / L[i]![i]!;
  }
  return x;
}

/**
 * Ridge regression with an unpenalized intercept. Columns are standardized inside (so one λ fits all) and the
 * coefficients come back on the original scale. `nonNegative` columns are held at ≥ 0 by dropping any that come
 * out negative and refitting (an active-set loop). Constant columns get 0.
 */
export function ridge(columns: number[][], y: number[], lambda: number, nonNegative: readonly boolean[] = []): { intercept: number; beta: number[]; fitted: number[] } {
  const n = y.length;
  const p = columns.length;
  const means = columns.map(mean);
  const sds = columns.map((c) => sd(c));
  const yMean = mean(y);
  const active = columns.map((_, j) => sds[j]! > 1e-9);
  let beta = new Array<number>(p).fill(0);
  for (let iter = 0; iter <= p; iter++) {
    const idx = active.flatMap((on, j) => (on ? [j] : []));
    const std = idx.map((j) => columns[j]!.map((v) => (v - means[j]!) / sds[j]!));
    const k = idx.length;
    const A = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    const b = new Array<number>(k).fill(0);
    for (let a = 0; a < k; a++) {
      const ca = std[a]!;
      let bt = 0;
      for (let t = 0; t < n; t++) bt += ca[t]! * (y[t]! - yMean);
      b[a] = bt;
      for (let c = a; c < k; c++) {
        const cc = std[c]!;
        let s = 0;
        for (let t = 0; t < n; t++) s += ca[t]! * cc[t]!;
        A[a]![c] = s;
        A[c]![a] = s;
      }
      A[a]![a] = A[a]![a]! + lambda;
    }
    const sol = k ? solveSpd(A, b) ?? new Array<number>(k).fill(0) : [];
    beta = new Array<number>(p).fill(0);
    idx.forEach((j, a) => (beta[j] = sol[a]! / sds[j]!));
    const negative = idx.filter((j) => nonNegative[j] && beta[j]! < 0);
    if (!negative.length) break;
    // Drop the most negative one and refit.
    const worst = negative.reduce((w, j) => (beta[j]! * sds[j]! < beta[w]! * sds[w]! ? j : w), negative[0]!);
    active[worst] = false;
  }
  const intercept = yMean - columns.reduce((s, c, j) => s + beta[j]! * means[j]!, 0);
  const fitted = y.map((_, t) => intercept + columns.reduce((s, c, j) => s + beta[j]! * c[t]!, 0));
  return { intercept, beta, fitted };
}

// ───────── Data checks ─────────

/** Which channels have enough spend variation to be modelled, and whether there's enough data at all. */
export function checkMmmData(input: MmmInput): MmmDataCheck {
  const excluded: MmmExcludedChannel[] = [];
  const keep: MmmChannelInput[] = [];
  for (const c of input.channels) {
    const spend = sum(c.spend);
    if (spend <= 0) continue;
    const activeDays = c.spend.filter((v) => v > 0).length;
    const cv = mean(c.spend) > 0 ? sd(c.spend) / mean(c.spend) : 0;
    if (activeDays < MMM_MIN_ACTIVE_DAYS) excluded.push({ key: c.key, label: c.label, spend, reason: `Spend on only ${activeDays} days (needs ${MMM_MIN_ACTIVE_DAYS}+)` });
    else if (cv < MMM_MIN_SPEND_CV) excluded.push({ key: c.key, label: c.label, spend, reason: "Spend barely changed from day to day, so its effect can't be told apart from the base" });
    else keep.push(c);
  }
  const n = input.days.length;
  if (n < MMM_MIN_DAYS) return { ok: false, reason: `The model needs at least ${MMM_MIN_DAYS} days of spend and results; there are ${n} so far.`, excluded };
  if (sum(input.outcome) <= 0) return { ok: false, reason: "There are no results (leads or revenue) in this period to explain.", excluded };
  const outcomeDays = input.outcome.filter((v) => v > 0).length;
  if (outcomeDays < MMM_MIN_DAYS / 3) return { ok: false, reason: `Results came in on only ${outcomeDays} days; the model needs results on at least ${Math.ceil(MMM_MIN_DAYS / 3)} days.`, excluded };
  if (!keep.length) return { ok: false, reason: "No channel's spend changed enough over time for the model to measure it. Spend that goes up and down (or pauses) is what lets a mix model see its effect.", excluded };
  return { ok: true, channels: keep, excluded };
}

// ───────── Fit ─────────

const DIGITAL_DECAYS = [0, 0.15, 0.3, 0.5];
const OFFLINE_DECAYS = [0.3, 0.5, 0.7, 0.85];
const HALF_MULTIPLES = [0.5, 1, 2, 4];
const SHAPES = [1, 2];

interface Design {
  controls: number[][];
  controlNames: string[];
}

/** Trend, weekday dummies (Monday = baseline) and, with a year of data, yearly Fourier terms. */
function controlsFor(days: readonly string[]): Design {
  const n = days.length;
  const controls: number[][] = [];
  const controlNames: string[] = [];
  controls.push(days.map((_, t) => (n > 1 ? t / (n - 1) : 0)));
  controlNames.push("trend");
  const dow = days.map((d) => new Date(`${d}T00:00:00Z`).getUTCDay());
  for (const wd of [0, 2, 3, 4, 5, 6]) {
    controls.push(dow.map((x) => (x === wd ? 1 : 0)));
    controlNames.push(`dow${wd}`);
  }
  if (n >= 365) {
    const doy = days.map((d) => (Date.parse(`${d}T00:00:00Z`) - Date.parse(`${d.slice(0, 4)}-01-01T00:00:00Z`)) / 86_400_000);
    for (const k of [1, 2]) {
      controls.push(doy.map((x) => Math.sin((2 * Math.PI * k * x) / 365.25)));
      controls.push(doy.map((x) => Math.cos((2 * Math.PI * k * x) / 365.25)));
      controlNames.push(`sin${k}`, `cos${k}`);
    }
  }
  return { controls, controlNames };
}

function mediaColumn(spend: readonly number[], t: MmmTransform) {
  return adstock(spend, t.decay).map((a) => hill(a, t.half, t.shape));
}

const sse = (y: readonly number[], f: readonly number[]) => y.reduce((s, v, i) => s + (v - f[i]!) ** 2, 0);

interface Fitted {
  transforms: MmmTransform[];
  intercept: number;
  controlBeta: number[];
  mediaBeta: number[];
  fitted: number[];
  media: number[][];
}

function fitWith(design: Design, spends: number[][], y: number[], transforms: MmmTransform[], lambda: number): Fitted {
  const media = spends.map((s, i) => mediaColumn(s, transforms[i]!));
  const cols = [...design.controls, ...media];
  const nonNeg = cols.map((_, j) => j >= design.controls.length);
  const r = ridge(cols, y, lambda, nonNeg);
  return {
    transforms,
    intercept: r.intercept,
    controlBeta: r.beta.slice(0, design.controls.length),
    mediaBeta: r.beta.slice(design.controls.length),
    fitted: r.fitted,
    media,
  };
}

/** Picks each channel's carry-over and saturation from the grid (coordinate descent, in-sample error). */
function searchTransforms(design: Design, channels: MmmChannelInput[], y: number[], lambda: number): MmmTransform[] {
  const spends = channels.map((c) => c.spend);
  const meanAdstock = (s: number[], decay: number) => {
    const a = adstock(s, decay).filter((v) => v > 0);
    return a.length ? mean(a) : 1;
  };
  const transforms: MmmTransform[] = channels.map((c) => {
    const decay = c.offline ? 0.5 : 0.15;
    return { decay, half: meanAdstock(c.spend, decay), shape: 1 };
  });
  let best = sse(y, fitWith(design, spends, y, transforms, lambda).fitted);
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    channels.forEach((c, i) => {
      for (const decay of c.offline ? OFFLINE_DECAYS : DIGITAL_DECAYS) {
        const base = meanAdstock(c.spend, decay);
        for (const m of HALF_MULTIPLES) {
          for (const shape of SHAPES) {
            const cand = transforms.slice();
            cand[i] = { decay, half: base * m, shape };
            const e = sse(y, fitWith(design, spends, y, cand, lambda).fitted);
            if (e < best - 1e-9) {
              best = e;
              transforms[i] = cand[i]!;
              improved = true;
            }
          }
        }
      }
    });
    if (!improved) break;
  }
  return transforms;
}

const LAMBDAS = [0.3, 1, 3, 10, 30];
const HOLDOUT = 14;

const mapeOf = (y: readonly number[], f: readonly number[]) => {
  const pairs = y.map((v, i) => [v, f[i]!] as const).filter(([v]) => v > 0);
  return pairs.length ? mean(pairs.map(([v, p]) => Math.abs(v - p) / v)) : null;
};

/** Predicts held-out days from a fit on the earlier days (same transforms). */
function forecast(design: Design, spends: number[][], y: number[], transforms: MmmTransform[], lambda: number, holdout: number) {
  const n = y.length;
  const cut = n - holdout;
  const trainDesign: Design = { controls: design.controls.map((c) => c.slice(0, cut)), controlNames: design.controlNames };
  // Adstock runs over the full series so the held-out days keep their carry-over.
  const media = spends.map((s, i) => mediaColumn(s, transforms[i]!));
  const cols = [...trainDesign.controls, ...media.map((m) => m.slice(0, cut))];
  const r = ridge(cols, y.slice(0, cut), lambda, cols.map((_, j) => j >= design.controls.length));
  const all = [...design.controls, ...media];
  const pred = Array.from({ length: holdout }, (_, h) => r.intercept + all.reduce((s, c, j) => s + r.beta[j]! * c[cut + h]!, 0));
  return { actual: y.slice(cut), pred };
}

/** Steady-state daily outcome from a channel spending `x` a day (adstock settles at x / (1 − θ)). */
export function channelResponse(x: number, t: MmmTransform, beta: number): number {
  if (x <= 0) return 0;
  return beta * hill(x / (1 - t.decay), t.half, t.shape);
}

/** Fits the model. Call checkMmmData first; channels must be the ones it kept. */
export function fitMmm(input: MmmInput, opts: { seed?: number; bootstrap?: number; outcome?: MmmOutcome } = {}): MmmModelResult {
  const check = checkMmmData(input);
  if (!check.ok) throw new Error(check.reason);
  const channels = check.channels;
  const y = input.outcome;
  const n = y.length;
  const design = controlsFor(input.days);
  const spends = channels.map((c) => c.spend);
  const warnings: string[] = [];

  // Transforms with a light penalty, then λ by holdout error, then the final fit on every day.
  const transforms = searchTransforms(design, channels, y, 1);
  let lambda = 1;
  let bestHoldout = Infinity;
  for (const l of LAMBDAS) {
    const f = forecast(design, spends, y, transforms, l, HOLDOUT);
    const e = sse(f.actual, f.pred);
    if (e < bestHoldout) {
      bestHoldout = e;
      lambda = l;
    }
  }
  const fit = fitWith(design, spends, y, transforms, lambda);
  const holdout = forecast(design, spends, y, transforms, lambda, HOLDOUT);

  const yMean = mean(y);
  const ssTot = y.reduce((s, v) => s + (v - yMean) ** 2, 0);
  const r2 = ssTot > 0 ? Math.max(0, 1 - sse(y, fit.fitted) / ssTot) : 0;
  const mape = mapeOf(y, fit.fitted);
  const holdoutMape = mapeOf(holdout.actual, holdout.pred);
  const quality: MmmFit["quality"] = r2 >= 0.6 && (holdoutMape ?? 1) <= 0.3 ? "good" : r2 >= 0.3 && (holdoutMape ?? 1) <= 0.6 ? "fair" : "poor";
  if (quality === "poor") warnings.push("The model explains the daily results poorly, so treat these numbers as rough.");

  // Moving-block bootstrap of residuals for the ranges.
  const residuals = y.map((v, t) => v - fit.fitted[t]!);
  const rand = mmmRandom(opts.seed ?? 42);
  const B = opts.bootstrap ?? MMM_BOOTSTRAP;
  const block = 7;
  const draws: number[][] = channels.map(() => []);
  for (let b = 0; b < B; b++) {
    const res: number[] = [];
    while (res.length < n) {
      const start = Math.floor(rand() * Math.max(1, n - block));
      for (let k = 0; k < block && res.length < n; k++) res.push(residuals[start + k]!);
    }
    const yStar = fit.fitted.map((f, t) => f + res[t]!);
    const r = ridge([...design.controls, ...fit.media], yStar, lambda, [...design.controls.map(() => false), ...fit.media.map(() => true)]);
    channels.forEach((_, i) => draws[i]!.push(r.beta[design.controls.length + i]! * sum(fit.media[i]!)));
  }
  const q = (a: number[], p: number) => {
    const s = [...a].sort((x, z) => x - z);
    const pos = (s.length - 1) * p;
    const lo = Math.floor(pos);
    return s.length ? s[lo]! + (s[Math.min(lo + 1, s.length - 1)]! - s[lo]!) * (pos - lo) : 0;
  };

  const totalOutcome = sum(y);
  const results: MmmChannelResult[] = channels.map((c, i) => {
    const beta = fit.mediaBeta[i]!;
    const contribution = beta * sum(fit.media[i]!);
    const spend = sum(c.spend);
    const low = q(draws[i]!, 0.1);
    const high = q(draws[i]!, 0.9);
    const avg = spend / n;
    const t = transforms[i]!;
    const top = Math.max(avg * 2, ...c.spend) || 1;
    const curve = Array.from({ length: 21 }, (_, k) => {
      const x = (top * k) / 20;
      return { spend: round(x, 2), outcome: round(channelResponse(x, t, beta), 4) };
    });
    const step = Math.max(avg * 0.05, 1e-6);
    const marginal = avg > 0 ? (channelResponse(avg + step, t, beta) - channelResponse(avg, t, beta)) / step : null;
    return {
      key: c.key,
      label: c.label,
      offline: c.offline,
      spend: round(spend, 2),
      avgDailySpend: round(avg, 2),
      contribution: round(contribution, 2),
      contributionLow: round(Math.min(low, contribution), 2),
      contributionHigh: round(Math.max(high, contribution), 2),
      share: totalOutcome > 0 ? round(contribution / totalOutcome, 4) : 0,
      roi: spend > 0 ? round(contribution / spend, 6) : null,
      roiLow: spend > 0 ? round(Math.min(low, contribution) / spend, 6) : null,
      roiHigh: spend > 0 ? round(Math.max(high, contribution) / spend, 6) : null,
      costPerResult: contribution > 0 ? round(spend / contribution, 2) : null,
      marginalRoi: marginal == null ? null : round(marginal, 6),
      transform: { decay: t.decay, half: round(t.half, 4), shape: t.shape },
      coefficient: round(beta, 6),
      curve,
    };
  });
  const mediaTotal = sum(results.map((r) => r.contribution));
  const baseContribution = totalOutcome - mediaTotal;
  for (const r of results) if (r.contribution === 0) warnings.push(`${r.label}: the model found no measurable effect (its range starts at zero).`);

  const weekly: MmmModelResult["weekly"] = [];
  for (let s = 0; s < n; s += 7) {
    const e = Math.min(n, s + 7);
    const mediaPart = fit.media.reduce((acc, m, i) => acc + fit.mediaBeta[i]! * sum(m.slice(s, e)), 0);
    weekly.push({ week: input.days[s]!, actual: round(sum(y.slice(s, e)), 2), fitted: round(sum(fit.fitted.slice(s, e)), 2), base: round(sum(fit.fitted.slice(s, e)) - mediaPart, 2) });
  }

  return {
    days: n,
    from: input.days[0]!,
    to: input.days[n - 1]!,
    totalOutcome: round(totalOutcome, 2),
    baseContribution: round(baseContribution, 2),
    baseShare: totalOutcome > 0 ? round(baseContribution / totalOutcome, 4) : 0,
    channels: results,
    excluded: check.excluded,
    fit: { r2: round(r2, 4), mape: mape == null ? null : round(mape, 4), holdoutMape: holdoutMape == null ? null : round(holdoutMape, 4), quality, lambda },
    weekly,
    warnings,
  };
}

function round(v: number, d: number) {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

// ───────── Budget allocation ─────────

export interface MmmAllocation {
  dailyBudget: number;
  channels: { key: string; label: string; current: number; suggested: number; min: number; max: number; currentOutcome: number; suggestedOutcome: number }[];
  currentOutcome: number;
  suggestedOutcome: number;
  /** % more outcome per day the suggestion expects (model estimate) */
  liftPct: number | null;
}

/**
 * Splits a daily budget across the modelled channels so each extra rupee goes where the response curves say it
 * adds the most (greedy in 400 steps), inside each channel's min and max. Defaults: 50%–150% of today's level.
 */
export function allocateMmmBudget(model: Pick<MmmModelResult, "channels">, input: MmmAllocateInput): MmmAllocation {
  const chans = model.channels;
  if (!chans.length) throw new Error("The model has no channels to split a budget across.");
  const bound = new Map(input.bounds.map((b) => [b.key, b]));
  const rows = chans.map((c) => {
    const b = bound.get(c.key);
    const min = b ? b.min : round(c.avgDailySpend * 0.5, 2);
    const max = b ? Math.max(b.min, b.max) : round(c.avgDailySpend * 1.5, 2);
    return { c, min, max, x: min };
  });
  const minTotal = sum(rows.map((r) => r.min));
  const maxTotal = sum(rows.map((r) => r.max));
  if (input.dailyBudget < minTotal - 1e-6) throw new Error(`The minimums add up to ${round(minTotal, 2)} a day, more than the budget.`);
  if (input.dailyBudget > maxTotal + 1e-6) throw new Error(`The maximums add up to ${round(maxTotal, 2)} a day, less than the budget. Raise a maximum or lower the budget.`);
  const resp = (r: (typeof rows)[number], x: number) => channelResponse(x, r.c.transform, r.c.coefficient);
  let left = input.dailyBudget - minTotal;
  const step = Math.max(input.dailyBudget / 400, 1e-6);
  while (left > 1e-9) {
    const amt = Math.min(step, left);
    let best: (typeof rows)[number] | null = null;
    let bestGain = -Infinity;
    for (const r of rows) {
      const room = Math.min(amt, r.max - r.x);
      if (room <= 1e-12) continue;
      // Look one step and a few steps ahead, so an S-shaped curve that starts slowly still gets a chance.
      const gain = Math.max(resp(r, r.x + room) - resp(r, r.x), (resp(r, Math.min(r.max, r.x + room * 8)) - resp(r, r.x)) / 8);
      if (gain > bestGain) {
        bestGain = gain;
        best = r;
      }
    }
    if (!best) break;
    const room = Math.min(amt, best.max - best.x);
    best.x += room;
    left -= room;
  }
  const channels = rows.map((r) => ({
    key: r.c.key,
    label: r.c.label,
    current: r.c.avgDailySpend,
    suggested: round(r.x, 2),
    min: r.min,
    max: r.max,
    currentOutcome: round(resp(r, r.c.avgDailySpend), 4),
    suggestedOutcome: round(resp(r, r.x), 4),
  }));
  const currentOutcome = sum(channels.map((c) => c.currentOutcome));
  const suggestedOutcome = sum(channels.map((c) => c.suggestedOutcome));
  return {
    dailyBudget: input.dailyBudget,
    channels,
    currentOutcome: round(currentOutcome, 4),
    suggestedOutcome: round(suggestedOutcome, 4),
    liftPct: currentOutcome > 0 ? round(((suggestedOutcome - currentOutcome) / currentOutcome) * 100, 1) : null,
  };
}

// ───────── DTOs ─────────

export interface MmmComparisonRow {
  key: string;
  label: string;
  /** MMM share of results credited to this channel */
  mmmShare: number;
  /** Share of leads the platform/tracking attributed to this channel (last touch), if known */
  attributedShare: number | null;
  /** Incrementality (D9): lift % from geo tests or lift studies for this platform, if any */
  liftPct: number | null;
  liftSource: string | null;
}

export interface MmmResultDTO {
  model: MmmModelResult;
  outcome: MmmOutcome;
  currency: string;
  comparison: MmmComparisonRow[];
  /** Offline channels included, for the record */
  offlineChannels: string[];
}

export interface MmmRunDTO {
  id: string;
  status: "queued" | "running" | "done" | "insufficient" | "failed";
  outcome: MmmOutcome;
  settings: MmmSettings;
  error: string | null;
  result: MmmResultDTO | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface MmmOfflineSpendDTO {
  id: string;
  channel: string;
  startDate: string;
  endDate: string;
  amount: number;
  note: string | null;
  createdAt: string;
}

export interface MmmOverviewDTO {
  currency: string;
  latest: MmmRunDTO | null;
  /** The newest finished run, when the latest is still queued or failed */
  lastDone: MmmRunDTO | null;
  offline: MmmOfflineSpendDTO[];
  canEdit: boolean;
}
