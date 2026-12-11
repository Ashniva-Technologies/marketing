/**
 * The statistics behind "what works" in creative analytics. Ads, not impressions, are the unit: one viral ad
 * shouldn't make its tag look like a rule. Every metric is estimated with a seeded bootstrap over the group's
 * ads (resample ads with replacement, recompute the spend-weighted metric) for a 90% interval, and compared
 * with the rest of the workspace's tagged ads draw against draw for P(better).
 *
 * Deterministic (fixed seed), so the same data always gives the same verdict.
 */
import type { Confidence, CreativeMetric, MetricEstimate } from "@ashniva/shared";

export interface AdPoint {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  /** Meta 3-second video plays; counted only when hookEligible */
  videoViews: number;
  /** A Meta video ad: its videoViews are 3-second plays, so hook rate applies */
  hookEligible: boolean;
}

export const BOOTSTRAP_DRAWS = 400;
/** Ads a tag needs before it gets a verdict, whatever the spend */
export const MIN_ADS_FOR_VERDICT = 3;

/** Small fast PRNG (mulberry32): same seed, same sequence. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable seed from a string (FNV-1a). */
export function seedOf(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The metric over a set of ads; null when it can't be computed (no spend, no conversions for CPA, …). */
export function metricOf(points: readonly AdPoint[], metric: CreativeMetric): number | null {
  let spend = 0;
  let weighted = 0;
  let conv = 0;
  let value = 0;
  let views = 0;
  let viewImpr = 0;
  for (const p of points) {
    spend += p.spend;
    if (p.impressions > 0) weighted += p.spend * (p.clicks / p.impressions);
    conv += p.conversions;
    value += p.conversionValue;
    if (p.hookEligible) {
      views += p.videoViews;
      viewImpr += p.impressions;
    }
  }
  switch (metric) {
    case "ctr":
      return spend > 0 ? weighted / spend : null;
    case "cpa":
      return conv > 0 ? spend / conv : null;
    case "roas":
      return spend > 0 ? value / spend : null;
    case "hookRate":
      return viewImpr > 0 ? views / viewImpr : null;
  }
}

export const lowerIsBetter = (m: CreativeMetric) => m === "cpa";

/**
 * Bootstrap draws of a metric. For CPA the draw is conversions per unit of spend (so a resample with no
 * conversions is a valid "infinitely expensive" draw rather than a missing one); callers invert it.
 */
function draws(points: readonly AdPoint[], metric: CreativeMetric, next: () => number, n = BOOTSTRAP_DRAWS): number[] {
  const relevant = metric === "hookRate" ? points.filter((p) => p.hookEligible) : points;
  if (!relevant.length) return [];
  const out: number[] = [];
  const sample: AdPoint[] = new Array(relevant.length);
  for (let d = 0; d < n; d++) {
    for (let i = 0; i < relevant.length; i++) sample[i] = relevant[Math.floor(next() * relevant.length)]!;
    if (metric === "cpa") {
      let spend = 0;
      let conv = 0;
      for (const p of sample) {
        spend += p.spend;
        conv += p.conversions;
      }
      if (spend > 0) out.push(conv / spend);
    } else {
      const v = metricOf(sample, metric);
      if (v != null) out.push(v);
    }
  }
  return out;
}

export function quantile(sorted: readonly number[], q: number) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** P(a draw from `a` beats a draw from `b`), pairing draws in order (both are independent resamples); ties count half. */
export function probGreater(a: readonly number[], b: readonly number[]) {
  const n = Math.min(a.length, b.length);
  if (!n) return null;
  let wins = 0;
  for (let i = 0; i < n; i++) wins += a[i]! > b[i]! ? 1 : a[i] === b[i] ? 0.5 : 0;
  return wins / n;
}

/**
 * The group's metric with a 90% bootstrap interval and P(better than `rest`). For CPA the interval and
 * probability come from conversions per spend (higher rate = lower CPA).
 */
export function estimate(group: readonly AdPoint[], rest: readonly AdPoint[], metric: CreativeMetric, seed: string): MetricEstimate {
  const value = metricOf(group, metric);
  const next = rng(seedOf(`${seed}|${metric}`));
  const g = draws(group, metric, next);
  const r = draws(rest, metric, next);
  const lift = liftOf(value, metricOf(rest, metric), metric);
  if (!g.length) return { value, low: null, high: null, probBetter: null, lift };
  const sorted = [...g].sort((x, y) => x - y);
  let low = quantile(sorted, 0.05);
  let high = quantile(sorted, 0.95);
  if (metric === "cpa") {
    // Rate interval → CPA interval (bounds swap; a zero rate is an unbounded CPA).
    const lo = high != null && high > 0 ? 1 / high : null;
    const hi = low != null && low > 0 ? 1 / low : null;
    low = lo;
    high = hi;
  }
  // For CPA a higher conversion rate is the better side, so "greater" is right for every metric here.
  const probBetter = r.length ? probGreater(g, r) : null;
  return { value, low, high, probBetter, lift };
}

export function confidenceOf(probBetter: number | null, enoughData: boolean): Confidence {
  if (!enoughData || probBetter == null) return "not_enough_data";
  const sure = Math.max(probBetter, 1 - probBetter);
  return sure >= 0.95 ? "high" : sure >= 0.8 ? "medium" : "low";
}

export function verdictOf(probBetter: number | null, confidence: Confidence): "better" | "worse" | "same" | null {
  if (confidence === "not_enough_data" || probBetter == null) return null;
  if (confidence === "low") return "same";
  return probBetter >= 0.5 ? "better" : "worse";
}

/** Relative difference of the group against the rest, in the "good" direction (positive = better). */
export function liftOf(group: number | null, rest: number | null, metric: CreativeMetric) {
  if (group == null || rest == null || rest === 0) return null;
  const diff = (group - rest) / Math.abs(rest);
  return lowerIsBetter(metric) ? -diff : diff;
}
