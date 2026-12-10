import { describe, expect, it } from "vitest";
import {
  capLabels,
  creditByWeights,
  dataDrivenGuard,
  markovAttribution,
  mergePaths,
  seededRandom,
  shapleyAttribution,
  type AttributionPath,
} from "./data-driven-attribution";

const p = (steps: string[], conversions: number, nulls = 0): AttributionPath => ({ steps, conversions, nulls });
const byLabel = (ws: { label: string; share: number; credit: number }[]) => Object.fromEntries(ws.map((w) => [w.label, w]));

describe("mergePaths", () => {
  it("folds repeats in a row, merges equal paths and drops empty ones", () => {
    expect(mergePaths([p(["A", "A", "B"], 1), p(["A", "B"], 2, 3), p([], 4), p(["C"], 0, 0)])).toEqual([{ steps: ["A", "B"], conversions: 3, nulls: 3 }]);
  });
});

describe("Markov removal effect", () => {
  // The textbook example: C1 > C2 > C3 converts, C1 does not, C2 > C3 does not.
  // P(lead) = 2/3·1/2·1·1/2 + 1/3·1·1/2 = 1/3.
  // Without C1: 1/3·1·1/2 = 1/6 → removal effect 0.5. Without C2 or C3 nothing converts → 1 each.
  // Shares 0.5/2.5, 1/2.5, 1/2.5 = 0.2, 0.4, 0.4.
  const paths = [p(["C1", "C2", "C3"], 1), p(["C1"], 0, 1), p(["C2", "C3"], 0, 1)];

  it("matches the hand-worked removal effects", () => {
    const r = markovAttribution(paths);
    expect(r.conversionRate).toBeCloseTo(1 / 3, 10);
    expect(r.removalEffects.C1).toBeCloseTo(0.5, 10);
    expect(r.removalEffects.C2).toBeCloseTo(1, 10);
    expect(r.removalEffects.C3).toBeCloseTo(1, 10);
    const w = byLabel(r.weights);
    expect(w.C1!.share).toBeCloseTo(0.2, 10);
    expect(w.C2!.share).toBeCloseTo(0.4, 10);
    expect(w.C3!.credit).toBeCloseTo(0.4, 10);
    expect(r.totalConversions).toBe(1);
  });

  it("uses non-converting paths: credit follows the leads lost, and B's rate is pooled", () => {
    // A → lead ×5; B → lead ×5 but 45 more people came through B without becoming a lead.
    // P(lead) = 5/55 + 50/55·5/50 = 10/55. Without A: 5/55 → RE 0.5. Without B: 5/55 → RE 0.5.
    const equal = byLabel(markovAttribution([p(["A"], 5), p(["B"], 5, 45)]).weights);
    expect(equal.A!.share).toBeCloseTo(0.5, 10);
    // A > B converts ×4; B alone: 4 leads and 36 without. B → lead = 8/44 for everyone who reaches B.
    // P = 4/44·8/44 + 40/44·8/44 = 8/44. Without A: 40/44·8/44 → RE = 4/44 = 1/11. Without B: 0 → RE 1.
    // Shares (1/11)/(12/11) = 1/12 and 11/12.
    const r = byLabel(markovAttribution([p(["A", "B"], 4), p(["B"], 4, 36)]).weights);
    expect(r.A!.share).toBeCloseTo(1 / 12, 10);
    expect(r.B!.share).toBeCloseTo(11 / 12, 10);
    expect(r.A!.credit + r.B!.credit).toBeCloseTo(8, 10);
  });

  it("handles loops back to an earlier channel", () => {
    const r = markovAttribution([p(["A", "B", "A"], 2), p(["B"], 0, 2)]);
    expect(r.weights.reduce((s, w) => s + w.share, 0)).toBeCloseTo(1, 10);
    expect(byLabel(r.weights).A!.share).toBeGreaterThan(0);
  });

  it("gives nothing when nothing converted", () => {
    const r = markovAttribution([p(["A"], 0, 3), p(["B"], 0, 1)]);
    expect(r.conversionRate).toBe(0);
    for (const w of r.weights) expect(w.share).toBe(0);
  });
});

describe("Shapley values", () => {
  // A only: 10 people, 2 leads (rate 0.2). B only: 10 people, 1 lead (0.1). A and B: 10 people, 6 leads (0.6).
  // v(∅) = 0, v({A}) = 10·0.2 + 10·0 + 10·0.2 = 4, v({B}) = 0 + 10·0.1 + 10·0.1 = 2, v({A,B}) = 9.
  // φ_A = ½·(4 − 0) + ½·(9 − 2) = 5.5; φ_B = ½·(2 − 0) + ½·(9 − 4) = 3.5. Adds up to the 9 leads.
  const paths = [p(["A"], 2, 8), p(["B"], 1, 9), p(["A", "B"], 6, 4)];

  it("matches the hand-worked values exactly", () => {
    const r = shapleyAttribution(paths);
    expect(r.method).toBe("exact");
    expect(r.raw.A).toBeCloseTo(5.5, 10);
    expect(r.raw.B).toBeCloseTo(3.5, 10);
    const w = byLabel(r.weights);
    expect(w.A!.credit).toBeCloseTo(5.5, 10);
    expect(w.B!.share).toBeCloseTo(3.5 / 9, 10);
  });

  it("treats the order of a path as irrelevant", () => {
    const r = shapleyAttribution([p(["A"], 2, 8), p(["B"], 1, 9), p(["B", "A"], 6, 4)]);
    expect(r.raw.A).toBeCloseTo(5.5, 10);
  });

  it("gives a channel that only appears with others an equal split when it is symmetric", () => {
    const r = shapleyAttribution([p(["A", "B"], 3, 1)]);
    expect(r.raw.A).toBeCloseTo(1.5, 10);
    expect(r.raw.B).toBeCloseTo(1.5, 10);
  });

  it("sets a value that lowers the rate to zero and keeps the total", () => {
    // B alone converts 0 of 10, A alone 5 of 10, A+B 1 of 10 (B hurts): raw φ_B < 0.
    const r = shapleyAttribution([p(["A"], 5, 5), p(["B"], 0, 10), p(["A", "B"], 1, 9)]);
    expect(r.raw.B!).toBeLessThan(0);
    const w = byLabel(r.weights);
    expect(w.B!.share).toBe(0);
    expect(w.A!.credit).toBeCloseTo(6, 10);
  });

  it("estimates from random orders beyond the exact limit, close to the exact answer", () => {
    const labels = "ABCDEFGHIJKL".split("");
    const rnd = seededRandom(7);
    const many: AttributionPath[] = [];
    for (let i = 0; i < 80; i++) {
      const steps = labels.filter(() => rnd() < 0.3);
      if (!steps.length) steps.push(labels[i % labels.length]!);
      many.push(p(steps, Math.floor(rnd() * 4), Math.floor(rnd() * 6)));
    }
    const exact = shapleyAttribution(many, { exactMax: 12 });
    const sampled = shapleyAttribution(many, { samples: 3000, seed: 1 });
    expect(exact.method).toBe("exact");
    expect(sampled.method).toBe("sampled");
    const e = byLabel(exact.weights);
    for (const w of sampled.weights) expect(Math.abs(w.share - e[w.label]!.share)).toBeLessThan(0.02);
    // Same data and seed → same answer.
    expect(shapleyAttribution(many, { samples: 200, seed: 3 }).weights).toEqual(shapleyAttribution(many, { samples: 200, seed: 3 }).weights);
  });
});

describe("minimum data and per-lead credit", () => {
  it("asks for more leads, and for more than one channel", () => {
    expect(dataDrivenGuard([p(["A"], 5), p(["B"], 4)])).toMatch(/at least 20 leads.*9 so far/);
    expect(dataDrivenGuard([p(["A"], 25, 100)])).toMatch(/same channel/);
    expect(dataDrivenGuard([p(["A"], 15), p(["A", "B"], 5, 3)])).toBeNull();
  });

  it("splits one lead by the learned weights, evenly within a label", () => {
    const w = new Map([["A", 0.6], ["B", 0.2], ["C", 0.2]]);
    const c = creditByWeights(["A", "B", "A"], w);
    expect(c[0]).toBeCloseTo(0.375);
    expect(c[1]).toBeCloseTo(0.25);
    expect(c[2]).toBeCloseTo(0.375);
    expect(creditByWeights(["X", "Y"], w)).toEqual([0.5, 0.5]);
    expect(creditByWeights([], w)).toEqual([]);
  });

  it("folds rare labels into Other", () => {
    const capped = capLabels([p(["A", "B"], 5), p(["C"], 1), p(["D"], 1, 3)], 3);
    expect(new Set(capped.flatMap((x) => x.steps))).toEqual(new Set(["A", "B", "Other"]));
  });
});
