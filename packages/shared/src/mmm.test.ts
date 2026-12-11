import { describe, expect, it } from "vitest";
import { adstock, allocateMmmBudget, channelResponse, checkMmmData, fitMmm, hill, mmmRandom, ridge, type MmmInput } from "./mmm";

const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);

/**
 * Synthetic workspace with a known truth: base 20 leads/day, weekend dip, two channels with planted adstock and
 * Hill curves. Spend switches on and off in flights so the model can see each channel's effect.
 */
function synthetic(n = 240, noise = 1, seed = 7): { input: MmmInput; truth: { meta: number; google: number; base: number } } {
  const rand = mmmRandom(seed);
  const days = Array.from({ length: n }, (_, i) => day(i));
  const meta = days.map((_, i) => (Math.floor(i / 10) % 3 === 0 ? 0 : 1000 + 800 * rand()));
  const google = days.map((_, i) => (Math.floor(i / 14) % 2 === 0 ? 400 + 400 * rand() : 50 * rand()));
  const metaA = adstock(meta, 0.3);
  const googleA = adstock(google, 0);
  const metaEffect = metaA.map((a) => 30 * hill(a, 1400, 1));
  const googleEffect = googleA.map((a) => 15 * hill(a, 400, 1));
  const base = days.map((d) => {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    return 20 - (dow === 0 || dow === 6 ? 4 : 0);
  });
  const outcome = days.map((_, i) => Math.max(0, base[i]! + metaEffect[i]! + googleEffect[i]! + (rand() - 0.5) * 2 * noise));
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  return {
    input: {
      days,
      outcome,
      channels: [
        { key: "META", label: "Meta Ads", offline: false, spend: meta },
        { key: "GOOGLE", label: "Google Ads", offline: false, spend: google },
      ],
    },
    truth: { meta: sum(metaEffect), google: sum(googleEffect), base: sum(base) },
  };
}

describe("mmm transforms", () => {
  it("adstock carries over a share of yesterday", () => {
    expect(adstock([10, 0, 0], 0.5)).toEqual([10, 5, 2.5]);
    expect(adstock([1, 1], 0)).toEqual([1, 1]);
  });
  it("hill is half at the half-saturation point and flattens", () => {
    expect(hill(100, 100, 1)).toBeCloseTo(0.5);
    expect(hill(0, 100, 2)).toBe(0);
    expect(hill(1e9, 100, 1)).toBeCloseTo(1, 5);
  });
  it("steady-state response uses x / (1 - decay)", () => {
    expect(channelResponse(50, { decay: 0.5, half: 100, shape: 1 }, 10)).toBeCloseTo(5);
  });
});

describe("ridge", () => {
  it("recovers a plain linear relation with a tiny penalty", () => {
    const x = Array.from({ length: 50 }, (_, i) => i);
    const y = x.map((v) => 3 + 2 * v);
    const r = ridge([x], y, 1e-6);
    expect(r.intercept).toBeCloseTo(3, 3);
    expect(r.beta[0]).toBeCloseTo(2, 3);
  });
  it("holds non-negative columns at zero or above", () => {
    const x = Array.from({ length: 40 }, (_, i) => i % 7);
    const y = x.map((v) => 10 - v);
    const r = ridge([x], y, 0.1, [true]);
    expect(r.beta[0]).toBe(0);
  });
});

describe("checkMmmData", () => {
  it("asks for 90+ days", () => {
    const { input } = synthetic(60);
    const c = checkMmmData(input);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.reason).toMatch(/at least 90 days/);
  });
  it("leaves out channels whose spend never varies", () => {
    const { input } = synthetic(120);
    input.channels.push({ key: "TV", label: "TV", offline: true, spend: input.days.map(() => 500) });
    const c = checkMmmData(input);
    expect(c.ok).toBe(true);
    expect(c.excluded.map((e) => e.key)).toEqual(["TV"]);
  });
  it("needs results", () => {
    const { input } = synthetic(120);
    input.outcome = input.outcome.map(() => 0);
    expect(checkMmmData(input).ok).toBe(false);
  });
});

describe("fitMmm on synthetic data with a known truth", () => {
  const { input, truth } = synthetic();
  const model = fitMmm(input, { bootstrap: 60 });

  it("fits well", () => {
    expect(model.fit.r2).toBeGreaterThan(0.8);
    expect(model.fit.quality).toBe("good");
  });

  it("recovers each channel's contribution within 25%", () => {
    const meta = model.channels.find((c) => c.key === "META")!;
    const google = model.channels.find((c) => c.key === "GOOGLE")!;
    expect(Math.abs(meta.contribution - truth.meta) / truth.meta).toBeLessThan(0.25);
    expect(Math.abs(google.contribution - truth.google) / truth.google).toBeLessThan(0.25);
    expect(meta.contribution).toBeGreaterThan(google.contribution);
  });

  it("gives ranges around the estimate and base + channels add up to the total", () => {
    for (const c of model.channels) {
      expect(c.contributionLow).toBeLessThanOrEqual(c.contribution);
      expect(c.contributionHigh).toBeGreaterThanOrEqual(c.contribution);
      expect(c.costPerResult).toBeGreaterThan(0);
      expect(c.curve).toHaveLength(21);
      expect(c.curve[20]!.outcome).toBeGreaterThan(c.curve[10]!.outcome);
    }
    const parts = model.baseContribution + model.channels.reduce((s, c) => s + c.contribution, 0);
    expect(parts).toBeCloseTo(model.totalOutcome, 0);
  });

  it("is deterministic", () => {
    const again = fitMmm(input, { bootstrap: 60 });
    expect(again.channels.map((c) => c.contributionLow)).toEqual(model.channels.map((c) => c.contributionLow));
  });

  it("allocates a budget inside the bounds and never predicts less than today's split", () => {
    const total = model.channels.reduce((s, c) => s + c.avgDailySpend, 0);
    const a = allocateMmmBudget(model, { dailyBudget: total, bounds: [] });
    expect(a.channels.reduce((s, c) => s + c.suggested, 0)).toBeCloseTo(total, 0);
    for (const c of a.channels) {
      expect(c.suggested).toBeGreaterThanOrEqual(c.min - 1e-6);
      expect(c.suggested).toBeLessThanOrEqual(c.max + 1e-6);
    }
    expect(a.suggestedOutcome).toBeGreaterThanOrEqual(a.currentOutcome - 1e-6);
  });

  it("refuses budgets outside the min/max totals", () => {
    expect(() => allocateMmmBudget(model, { dailyBudget: 1, bounds: model.channels.map((c) => ({ key: c.key, min: 100, max: 200 })) })).toThrow(/minimums/);
    expect(() => allocateMmmBudget(model, { dailyBudget: 1e6, bounds: model.channels.map((c) => ({ key: c.key, min: 0, max: 200 })) })).toThrow(/maximums/);
  });
});

describe("fitMmm with a channel that does nothing", () => {
  it("credits a useless channel with (almost) nothing", () => {
    const { input, truth } = synthetic(200, 1, 11);
    const rand = mmmRandom(3);
    input.channels.push({ key: "TV", label: "TV", offline: true, spend: input.days.map((_, i) => (Math.floor(i / 21) % 2 ? 2000 * rand() : 0)) });
    const model = fitMmm(input, { bootstrap: 40 });
    const tv = model.channels.find((c) => c.key === "TV")!;
    expect(tv.contribution).toBeLessThan(0.15 * (truth.meta + truth.google));
  });
});
