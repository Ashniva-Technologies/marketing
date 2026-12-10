import { describe, expect, it } from "vitest";
import { createExperimentSchema, experimentChangeSchema, experimentResults, experimentVerdict, EXPERIMENT_TAG, probabilityToBeBest } from "./site-experiments";

describe("probabilityToBeBest", () => {
  it("sums to one and is even when nothing is known", () => {
    const p = probabilityToBeBest([{ visitors: 0, conversions: 0 }, { visitors: 0, conversions: 0 }]);
    expect(p[0]! + p[1]!).toBeCloseTo(1, 10);
    expect(p[0]).toBeGreaterThan(0.47);
    expect(p[0]).toBeLessThan(0.53);
  });

  it("matches the exact answer for two arms", () => {
    // P(B > A) for Beta(1+c, 1+n-c) posteriors, by numeric integration.
    const exact = (a: [number, number], b: [number, number]) => {
      const lbeta = (x: number, y: number) => lgamma(x) + lgamma(y) - lgamma(x + y);
      const [a1, b1] = [1 + a[1], 1 + a[0] - a[1]];
      const [a2, b2] = [1 + b[1], 1 + b[0] - b[1]];
      let total = 0;
      for (let i = 0; i < a2; i++) total += Math.exp(lbeta(a1 + i, b1 + b2) - Math.log(b2 + i) - lbeta(1 + i, b2) - lbeta(a1, b1));
      return total;
    };
    const p = probabilityToBeBest([{ visitors: 1000, conversions: 100 }, { visitors: 1000, conversions: 125 }], 40_000);
    expect(p[1]).toBeCloseTo(exact([1000, 100], [1000, 125]), 1);
    expect(p[1]).toBeGreaterThan(0.9);
  });

  it("is stable for the same input and handles four arms", () => {
    const arms = [{ visitors: 500, conversions: 50 }, { visitors: 500, conversions: 52 }, { visitors: 500, conversions: 80 }, { visitors: 500, conversions: 40 }];
    const a = probabilityToBeBest(arms);
    expect(probabilityToBeBest(arms)).toEqual(a);
    expect(a.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 10);
    expect(a[2]).toBeGreaterThan(0.99);
  });

  it("clamps impossible counts", () => {
    const p = probabilityToBeBest([{ visitors: 10, conversions: 50 }, { visitors: -3, conversions: 1 }]);
    expect(p.every((x) => x >= 0 && x <= 1)).toBe(true);
  });
});

function lgamma(x: number): number {
  // Lanczos approximation
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = c[0]!;
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i]! / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

describe("experimentResults and the verdict", () => {
  it("works out rates and uplift against the original", () => {
    const r = experimentResults([{ key: "a", name: "Original", visitors: 1000, conversions: 100 }, { key: "b", name: "Variant B", visitors: 1000, conversions: 120 }]);
    expect(r[0]).toMatchObject({ rate: 0.1, uplift: null });
    expect(r[1]!.uplift).toBeCloseTo(0.2, 10);
    expect(r[0]!.probBest + r[1]!.probBest).toBeCloseTo(1, 10);
  });

  it("waits for enough visitors", () => {
    const v = experimentVerdict(experimentResults([{ key: "a", name: "Original", visitors: 40, conversions: 4 }, { key: "b", name: "Variant B", visitors: 30, conversions: 9 }]));
    expect(v.level).toBe("wait");
    expect(v.text).toMatch(/^Not enough visitors yet — about 70 more per variant/);
  });

  it("says keep running below 95% and names a winner above it", () => {
    const close = experimentVerdict([{ key: "a", name: "Original", visitors: 1000, conversions: 100, probBest: 0.06 }, { key: "b", name: "Variant B", visitors: 1000, conversions: 118, probBest: 0.94 }]);
    expect(close).toEqual({ level: "leaning", text: "Variant B is 94% likely better — keep running until 95%.", bestKey: "b" });
    const won = experimentVerdict(experimentResults([{ key: "a", name: "Original", visitors: 2000, conversions: 200 }, { key: "b", name: "Variant B", visitors: 2000, conversions: 280 }]));
    expect(won.level).toBe("winner");
    expect(won.bestKey).toBe("b");
    expect(won.text).toMatch(/^Variant B is (9[5-9]|100)% likely better — you can pick it as the winner\.$/);
    const even = experimentVerdict(experimentResults([{ key: "a", name: "Original", visitors: 1000, conversions: 100 }, { key: "b", name: "Variant B", visitors: 1000, conversions: 100 }]));
    expect(even.bestKey).toBeNull();
    expect(even.text).toMatch(/^No clear difference yet/);
  });
});

describe("experiment input", () => {
  const base = { name: "Hero headline", path: "/pricing", goal: "form_submit" };
  it("accepts an original plus text, hide and link changes", () => {
    const ok = createExperimentSchema.safeParse({
      ...base,
      variants: [
        { name: "Original", weight: 50 },
        { name: "Variant B", weight: 50, changes: [{ selector: "h1", kind: "text", value: "Save 20%" }, { selector: ".banner", kind: "hide" }, { selector: "a.cta", kind: "href", value: "/book" }] },
      ],
    });
    expect(ok.success).toBe(true);
  });
  it("refuses splits that do not add up, a changed original, HTML-ish selectors and script links", () => {
    expect(createExperimentSchema.safeParse({ ...base, variants: [{ name: "A", weight: 50 }, { name: "B", weight: 40, redirect: "/b" }] }).success).toBe(false);
    expect(createExperimentSchema.safeParse({ ...base, variants: [{ name: "A", weight: 50, redirect: "/x" }, { name: "B", weight: 50, redirect: "/b" }] }).success).toBe(false);
    expect(createExperimentSchema.safeParse({ ...base, variants: [{ name: "A", weight: 50 }, { name: "B", weight: 50 }] }).success).toBe(false);
    expect(experimentChangeSchema.safeParse({ selector: "<img onerror=x>", kind: "hide" }).success).toBe(false);
    expect(experimentChangeSchema.safeParse({ selector: "a", kind: "href", value: "javascript:alert(1)" }).success).toBe(false);
    expect(experimentChangeSchema.safeParse({ selector: "a", kind: "href", value: "//evil.com" }).success).toBe(false);
    expect(experimentChangeSchema.safeParse({ selector: "h1", kind: "text", value: " " }).success).toBe(false);
  });
  it("knows the script's tag format", () => {
    expect(EXPERIMENT_TAG.test("cmabc12345:b")).toBe(true);
    expect(EXPERIMENT_TAG.test("cmabc12345:b,cmxyz98765:a")).toBe(true);
    expect(EXPERIMENT_TAG.test("cmabc12345:e")).toBe(false);
    expect(EXPERIMENT_TAG.test("x:b")).toBe(false);
  });
});
