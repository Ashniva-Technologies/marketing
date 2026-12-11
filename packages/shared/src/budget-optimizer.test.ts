import { describe, expect, it } from "vitest";
import {
  allocateBudget,
  budgetOptimizerSettingsSchema,
  compareWindows,
  expectedResults,
  fitResponseCurve,
  marginalReturn,
  pairBudgetMoves,
  planReallocation,
  recencyWeight,
  splitAmount,
  type DayPoint,
  type PlanCampaignInput,
} from "./budget-optimizer";

const settings = (over: Record<string, unknown> = {}) => budgetOptimizerSettingsSchema.parse({ minSpend: 0, minResults: 1, minDays: 3, learningDays: 0, ...over });

/** 28 days of spend cycling 800 / 1000 / 1200 with results = k·spend^0.7 (fractional, so the curve is exact). */
const curveDays = (k: number, b = 0.7): DayPoint[] =>
  Array.from({ length: 28 }, (_, age) => {
    const spend = [800, 1000, 1200][age % 3]!;
    return { age, spend, results: k * spend ** b };
  });

const camp = (id: string, over: Partial<PlanCampaignInput> = {}): PlanCampaignInput => ({ id, name: id, platform: "META", budget: 1000, active: true, inLearning: false, days: curveDays(0.1), ...over });

describe("curve fitting", () => {
  it("recovers an exact power curve", () => {
    // results = 2·√spend at 100, 400, 900, 1600 → a = 2, b = 0.5.
    const days = [100, 400, 900, 1600].map((spend, age) => ({ age, spend, results: 2 * Math.sqrt(spend) }));
    const c = fitResponseCurve(days, 7)!;
    expect(c.b).toBeCloseTo(0.5, 3);
    expect(c.a).toBeCloseTo(2, 6);
    expect(c.fromData).toBe(true);
    // Slope at 400: a·b·400^(−0.5) = 2·0.5/20 = 0.05 results per rupee.
    expect(marginalReturn(c, 400)).toBeCloseTo(0.05, 6);
    expect(expectedResults(c, 900)).toBeCloseTo(60, 6);
  });

  it("falls back to the default bend when spend never changed", () => {
    const days = Array.from({ length: 10 }, (_, age) => ({ age, spend: 500, results: 3 }));
    const c = fitResponseCurve(days, 7)!;
    expect(c.b).toBe(0.7);
    expect(c.fromData).toBe(false);
    // a matches the results at the spend seen: 3 = a·500^0.7.
    expect(expectedResults(c, 500)).toBeCloseTo(3, 6);
    expect(fitResponseCurve([{ age: 0, spend: 0, results: 0 }], 7)).toBeNull();
  });

  it("weights recent days more: half the weight every half-life", () => {
    expect(recencyWeight(0, 7)).toBe(1);
    expect(recencyWeight(7, 7)).toBeCloseTo(0.5);
    expect(recencyWeight(14, 7)).toBeCloseTo(0.25);
  });
});

describe("allocation", () => {
  const curve = (a: number) => ({ a, b: 0.5, fromData: true });

  it("ends every campaign at the same marginal return", () => {
    // a·0.5·x^−0.5 equal → x ∝ a². a = 1 and 2 share 1000 as 200 / 800.
    const out = allocateBudget(
      [
        { id: "x", current: 500, lo: 0, hi: 10_000, curve: curve(1) },
        { id: "y", current: 500, lo: 0, hi: 10_000, curve: curve(2) },
      ],
      1000,
    );
    expect(out.get("x")).toBeCloseTo(200, 4);
    expect(out.get("y")).toBeCloseTo(800, 4);
  });

  it("keeps limits and leaves campaigns without a curve alone", () => {
    const out = allocateBudget(
      [
        { id: "x", current: 500, lo: 400, hi: 600, curve: curve(1) },
        { id: "y", current: 500, lo: 400, hi: 600, curve: curve(5) },
        { id: "z", current: 300, lo: 300, hi: 300, curve: null },
      ],
      1000,
    );
    expect(out.get("x")).toBeCloseTo(400, 4);
    expect(out.get("y")).toBeCloseTo(600, 4);
    expect(out.get("z")).toBe(300);
  });
});

describe("daily plan", () => {
  it("moves money from the weak campaign to the strong one, at most 20% a day, total unchanged", () => {
    const plan = planReallocation(settings({ maxChangePct: 20 }), [camp("good", { days: curveDays(1) }), camp("weak", { days: curveDays(0.1) })]);
    const by = Object.fromEntries(plan.campaigns.map((c) => [c.id, c]));
    expect(by.good).toMatchObject({ verdict: "move", proposed: 1200, changePct: 20 });
    expect(by.weak).toMatchObject({ verdict: "move", proposed: 800, changePct: -20 });
    expect(plan.totalBefore).toBe(2000);
    expect(plan.totalAfter).toBe(2000);
    expect(plan.expectedAfter).toBeGreaterThan(plan.expectedBefore);
    expect(plan.moves).toBe(2);
    expect(by.good!.why).toMatch(/More budget/);
    expect(by.weak!.why).toMatch(/limited to 20% a day/);
    // Cost per result on the curve: 1000 / (1·1000^0.7) ≈ 7.94; the weak one ten times that.
    expect(by.good!.efficiency).toBeCloseTo(1000 / 1000 ** 0.7, 0);
    expect(by.weak!.efficiency! / by.good!.efficiency!).toBeCloseTo(10, 1);
  });

  it("never cuts below the minimum budget", () => {
    const plan = planReallocation(settings({ maxChangePct: 20, minBudget: 900 }), [camp("good", { days: curveDays(1) }), camp("weak")]);
    const by = Object.fromEntries(plan.campaigns.map((c) => [c.id, c]));
    expect(by.weak!.proposed).toBe(900);
    expect(by.good!.proposed).toBe(1100);
  });

  it("leaves out excluded, learning, paused, other-platform, no-budget and thin campaigns", () => {
    const plan = planReallocation(settings({ excludedCampaignIds: ["ex"], platforms: ["META"], minResults: 50, learningDays: 3 }), [
      camp("ex"),
      camp("learn", { inLearning: true }),
      camp("off", { active: false }),
      camp("g", { platform: "GOOGLE" }),
      camp("adset", { budget: null }),
      camp("thin", { days: curveDays(0.01) }),
    ]);
    expect(Object.fromEntries(plan.campaigns.map((c) => [c.id, c.verdict]))).toEqual({
      ex: "excluded",
      learn: "learning",
      off: "paused",
      g: "platform_excluded",
      adset: "no_daily_budget",
      thin: "not_enough_data",
    });
    expect(plan.moves).toBe(0);
    expect(plan.campaigns.find((c) => c.id === "thin")!.why).toMatch(/needs 50 qualified leads/);
    expect(plan.summary).toMatch(/No campaign can be moved/);
  });

  it("does nothing when campaigns are already balanced", () => {
    const plan = planReallocation(settings(), [camp("a", { days: curveDays(1) }), camp("b", { days: curveDays(1) })]);
    expect(plan.moves).toBe(0);
    expect(plan.summary).toMatch(/already close/);
  });

  it("capped: adds money only while the next result costs less than the target, never above the cap", () => {
    // results = 1·x^0.7 → cost of the next result = x^0.3 / 0.7. At 1000: ≈ 11.3. Target 12.5 → room to grow.
    const grow = planReallocation(settings({ totalMode: "capped", totalCap: 5000, target: 12.5, maxChangePct: 50 }), [camp("a", { days: curveDays(1) })]);
    const a = grow.campaigns[0]!;
    // x^0.3 / 0.7 = 12.5 → x = 8.75^(1/0.3) ≈ 1384.
    expect(a.proposed).toBeCloseTo(8.75 ** (1 / 0.3), -1);
    expect(grow.totalAfter).toBeGreaterThan(grow.totalBefore);
    const capped = planReallocation(settings({ totalMode: "capped", totalCap: 1100, target: 12.5, maxChangePct: 50 }), [camp("a", { days: curveDays(1) })]);
    expect(capped.totalAfter).toBeLessThanOrEqual(1100);
  });

  it("asks for a cap in capped mode", () => {
    expect(budgetOptimizerSettingsSchema.safeParse({ totalMode: "capped" }).success).toBe(false);
  });

  it("ROAS goal reads efficiency as money back per rupee", () => {
    const plan = planReallocation(settings({ goal: "roas" }), [camp("a", { days: curveDays(50) }), camp("b", { days: curveDays(5) })]);
    const a = plan.campaigns.find((c) => c.id === "a")!;
    expect(a.changePct).toBeGreaterThan(0);
    expect(a.efficiency).toBeCloseTo((50 * 1000 ** 0.7) / 1000, 0);
  });
});

describe("before and after", () => {
  it("compares cost per result and ROAS windows", () => {
    const cost = compareWindows("qualified", { spend: 7000, results: 10 }, { spend: 7000, results: 14 });
    expect(cost.before.efficiency).toBe(700);
    expect(cost.after.efficiency).toBe(500);
    expect(cost.better).toBe(true);
    expect(cost.changePct).toBeCloseTo(-28.57, 2);
    const roas = compareWindows("roas", { spend: 1000, results: 3000 }, { spend: 1000, results: 2000 });
    expect(roas.better).toBe(false);
    expect(compareWindows("won", { spend: 100, results: 0 }, { spend: 100, results: 1 }).better).toBeNull();
  });
});

describe("balanced pairs", () => {
  const total = (ts: { fromId: string | null; toId: string | null; amount: number }[], id: string) =>
    Math.round(ts.reduce((s, t) => s + (t.toId === id ? t.amount : 0) - (t.fromId === id ? t.amount : 0), 0) * 100) / 100;

  it("links each increase to the cuts that fund it, biggest first, and every pair nets to zero", () => {
    const ts = pairBudgetMoves([
      { id: "a", delta: -300 },
      { id: "b", delta: -100 },
      { id: "c", delta: 250 },
      { id: "d", delta: 150 },
    ]);
    expect(ts).toEqual([
      { fromId: "a", toId: "c", amount: 250 },
      { fromId: "a", toId: "d", amount: 50 },
      { fromId: "b", toId: "d", amount: 100 },
    ]);
    // Each campaign's own change is the sum of its sides.
    expect(["a", "b", "c", "d"].map((id) => total(ts, id))).toEqual([-300, -100, 250, 150]);
  });

  it("keeps a leftover cut, or an increase the cap allows, as a one-sided move", () => {
    expect(pairBudgetMoves([{ id: "a", delta: -200 }, { id: "b", delta: 150.5 }])).toEqual([
      { fromId: "a", toId: "b", amount: 150.5 },
      { fromId: "a", toId: null, amount: 49.5 },
    ]);
    expect(pairBudgetMoves([{ id: "a", delta: 80 }, { id: "z", delta: 0 }])).toEqual([{ fromId: null, toId: "a", amount: 80 }]);
  });

  it("splits a campaign's change over its pairs to the cent, adding up exactly", () => {
    const parts = splitAmount(100, [1, 1, 1]);
    expect(parts).toEqual([33.33, 33.33, 33.34]);
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
    // A different account currency: same proportions as the workspace-currency transfers.
    expect(splitAmount(3.6, [250, 50])).toEqual([3, 0.6]);
    expect(splitAmount(10, [0, 0])).toEqual([0, 0]);
  });
});
