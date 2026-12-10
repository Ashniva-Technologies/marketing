import { describe, expect, it } from "vitest";
import { confidenceOf, estimate, liftOf, metricOf, probGreater, quantile, rng, verdictOf, type AdPoint } from "./creative-stats";

const ad = (spend: number, impressions: number, clicks: number, conversions = 0, value = 0, extra: Partial<AdPoint> = {}): AdPoint => ({
  spend,
  impressions,
  clicks,
  conversions,
  conversionValue: value,
  videoViews: 0,
  hookEligible: false,
  ...extra,
});

describe("metrics over a group of ads", () => {
  it("weights CTR by spend, pools CPA and ROAS", () => {
    const g = [ad(100, 1000, 10, 2, 300), ad(300, 1000, 40, 4, 600)];
    // (100·1% + 300·4%) / 400 = 3.25%
    expect(metricOf(g, "ctr")).toBeCloseTo(0.0325, 6);
    expect(metricOf(g, "cpa")).toBeCloseTo(400 / 6, 6);
    expect(metricOf(g, "roas")).toBeCloseTo(900 / 400, 6);
    expect(metricOf(g, "hookRate")).toBeNull();
    expect(metricOf([ad(100, 1000, 10)], "cpa")).toBeNull();
  });

  it("hook rate counts only eligible (Meta video) ads", () => {
    const g = [ad(100, 1000, 10, 0, 0, { videoViews: 300, hookEligible: true }), ad(100, 5000, 10, 0, 0, { videoViews: 4000 })];
    expect(metricOf(g, "hookRate")).toBeCloseTo(0.3, 6);
  });
});

describe("bootstrap estimates", () => {
  const strong = Array.from({ length: 8 }, (_, i) => ad(1000 + i * 50, 20_000, 600 + i * 10, 18 + ((i * 7) % 9), 0));
  const weak = Array.from({ length: 10 }, (_, i) => ad(1000 + i * 40, 20_000, 200 + i * 5, 5 + (i % 3), 0));

  it("is deterministic for the same seed", () => {
    expect(estimate(strong, weak, "ctr", "s")).toEqual(estimate(strong, weak, "ctr", "s"));
  });

  it("is sure a clearly better group is better, on CTR and CPA (lower CPA = better)", () => {
    const ctr = estimate(strong, weak, "ctr", "s");
    expect(ctr.probBetter).toBeGreaterThan(0.99);
    expect(ctr.low!).toBeLessThanOrEqual(ctr.value!);
    expect(ctr.high!).toBeGreaterThanOrEqual(ctr.value!);
    expect(ctr.lift!).toBeGreaterThan(1);
    const cpa = estimate(strong, weak, "cpa", "s");
    expect(cpa.probBetter).toBeGreaterThan(0.99);
    expect(cpa.low!).toBeLessThan(cpa.high!);
    expect(cpa.lift!).toBeGreaterThan(0);
    expect(estimate(weak, strong, "cpa", "s").probBetter).toBeLessThan(0.01);
  });

  it("isn't sure when two groups look alike", () => {
    const a = Array.from({ length: 6 }, (_, i) => ad(1000, 10_000, 200 + ((i * 37) % 40), 5));
    const b = Array.from({ length: 6 }, (_, i) => ad(1000, 10_000, 205 + ((i * 53) % 40), 5));
    const e = estimate(a, b, "ctr", "x");
    expect(e.probBetter!).toBeGreaterThan(0.1);
    expect(e.probBetter!).toBeLessThan(0.9);
    expect(confidenceOf(e.probBetter, true)).not.toBe("high");
  });

  it("returns no interval for an empty group", () => {
    expect(estimate([], weak, "roas", "s")).toMatchObject({ value: null, low: null, high: null, probBetter: null });
  });
});

describe("verdicts", () => {
  it("maps probability and data sufficiency to confidence and verdict", () => {
    expect(confidenceOf(0.97, true)).toBe("high");
    expect(confidenceOf(0.03, true)).toBe("high");
    expect(confidenceOf(0.85, true)).toBe("medium");
    expect(confidenceOf(0.6, true)).toBe("low");
    expect(confidenceOf(0.99, false)).toBe("not_enough_data");
    expect(verdictOf(0.97, "high")).toBe("better");
    expect(verdictOf(0.1, "medium")).toBe("worse");
    expect(verdictOf(0.6, "low")).toBe("same");
    expect(verdictOf(0.99, "not_enough_data")).toBeNull();
  });

  it("lift is positive when better, for lower-is-better metrics too", () => {
    expect(liftOf(80, 100, "cpa")).toBeCloseTo(0.2);
    expect(liftOf(0.02, 0.01, "ctr")).toBeCloseTo(1);
    expect(liftOf(1, 0, "roas")).toBeNull();
  });

  it("helpers: quantile, pairing, seeded generator", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(probGreater([2, 2, 1], [1, 2, 2])).toBeCloseTo(0.5);
    const a = rng(7);
    const b = rng(7);
    expect([a(), a()]).toEqual([b(), b()]);
  });
});
