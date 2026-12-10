import { describe, expect, it } from "vitest";
import {
  bootstrapLift,
  geoGuard,
  geoLift,
  geoTestSchema,
  liftFromGroups,
  liftVerdict,
  manualHoldoutSteps,
  normalizeRegion,
  parseLiftCsv,
  quantile,
  regionOfLead,
  studyResult,
} from "./incrementality";

describe("difference in differences", () => {
  it("matches a hand-worked holdout", () => {
    // Before: test 10/day, control 20/day. During (ads off in test): test 5/day, control still 20/day.
    // Test index 0.5, control index 1 → lift = 1/0.5 − 1 = 100%; the ads would have added 10 leads over 2 days.
    const r = geoLift({ testPre: [10, 10], controlPre: [20, 20], testDuring: [5, 5], controlDuring: [20, 20] })!;
    expect(r.testIndex).toBe(0.5);
    expect(r.controlIndex).toBe(1);
    expect(r.lift).toBeCloseTo(1, 10);
    expect(r.incremental).toBeCloseTo(10, 10);
    expect(r.did).toBeCloseTo(0.5, 10);
  });

  it("scales a bigger control group and its own trend", () => {
    // Test 10 → 8 per day (index 0.8), control 30 → 33 (index 1.1, the market grew 10%).
    // lift = 1.1/0.8 − 1 = 0.375; over 2 days the test regions had 16, so ads would have added 6.
    const r = geoLift({ testPre: [10, 10, 10, 10], controlPre: [30, 30, 30, 30], testDuring: [8, 8], controlDuring: [33, 33] })!;
    expect(r.lift).toBeCloseTo(0.375, 10);
    expect(r.incremental).toBeCloseTo(6, 10);
  });

  it("can't be read with nothing before or nothing during", () => {
    expect(geoLift({ testPre: [0, 0], controlPre: [5, 5], testDuring: [1], controlDuring: [1] })).toBeNull();
    expect(geoLift({ testPre: [5], controlPre: [5], testDuring: [0], controlDuring: [3] })).toBeNull();
  });

  it("bootstraps a range around the lift, the same every time", () => {
    const flat = { testPre: [10, 10, 10], controlPre: [20, 20, 20], testDuring: [5, 5, 5], controlDuring: [20, 20, 20] };
    const f = bootstrapLift(flat, { samples: 200 })!;
    expect(f.low).toBeCloseTo(1, 10);
    expect(f.high).toBeCloseTo(1, 10);

    const noisy = {
      testPre: [9, 12, 10, 8, 11, 13, 9, 10, 12, 11, 7, 10, 9, 13],
      controlPre: [19, 22, 21, 18, 20, 24, 17, 21, 23, 20, 16, 19, 22, 25],
      testDuring: [6, 8, 7, 5, 9, 7, 6, 8, 7, 6, 5, 8, 7, 9],
      controlDuring: [20, 23, 19, 21, 22, 18, 20, 24, 21, 19, 22, 20, 23, 21],
    };
    const point = geoLift(noisy)!.lift;
    const ci = bootstrapLift(noisy)!;
    expect(ci.low).toBeLessThan(point);
    expect(ci.high).toBeGreaterThan(point);
    expect(ci.low).toBeGreaterThan(0);
    expect(bootstrapLift(noisy)).toEqual(ci);
    expect(bootstrapLift(noisy, { seed: 9 })).not.toEqual(ci);
  });

  it("takes quantiles between points", () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([0, 10], 0.25)).toBe(2.5);
  });

  it("says it plainly", () => {
    expect(liftVerdict("leads", 0.375, 0.21, 0.55)).toBe("Ads brought about 38% extra leads (range 21–55%).");
    expect(liftVerdict("sales", 0.1, -0.05, 0.3)).toMatch(/^No clear effect yet.*range \(-5–30%\) includes zero/);
    expect(liftVerdict("leads", -0.2, -0.4, -0.1)).toMatch(/without ads did better/);
  });

  it("asks for enough data", () => {
    const base = { testPre: Array(14).fill(1), controlPre: Array(14).fill(2), testDuring: [1, 1, 1], controlDuring: [2, 2, 2] };
    expect(geoGuard(base, "leads")).toBeNull();
    expect(geoGuard({ ...base, testPre: [1, 1] , controlPre: [1, 1] }, "leads")).toMatch(/at least 7 days/);
    expect(geoGuard({ ...base, testPre: Array(14).fill(0.5) }, "leads")).toMatch(/Too few leads.*test regions 7/);
    expect(geoGuard({ ...base, testDuring: [], controlDuring: [] }, "leads")).toMatch(/hasn't started/);
    expect(geoGuard({ ...base, testDuring: [0, 0, 0] }, "leads")).toMatch(/No leads at all/);
  });
});

describe("regions", () => {
  it("normalizes names, codes and old names", () => {
    expect(normalizeRegion("state", "MH")).toBe("Maharashtra");
    expect(normalizeRegion("state", "tamil  nadu")).toBe("Tamil Nadu");
    expect(normalizeRegion("state", "jammu and kashmir")).toBe("Jammu and Kashmir");
    expect(normalizeRegion("city", "Bangalore")).toBe("Bengaluru");
    expect(normalizeRegion("city", "new delhi")).toBe("Delhi");
    expect(normalizeRegion("city", "some town")).toBe("Some Town");
    expect(normalizeRegion("country", "usa")).toBe("United States");
    expect(normalizeRegion("country", "IN")).toBe("India");
    expect(normalizeRegion("city", "  ")).toBeNull();
  });

  it("reads a lead's region from its form answers and phone", () => {
    const f = { full_name: ["Asha"], city: ["Bombay"] };
    expect(regionOfLead("city", f)).toBe("Mumbai");
    expect(regionOfLead("state", f)).toBe("Maharashtra");
    expect(regionOfLead("country", f)).toBe("India");
    expect(regionOfLead("state", { "State / Province": "KA" })).toBe("Karnataka");
    expect(regionOfLead("country", { country: ["AE"] })).toBe("United Arab Emirates");
    expect(regionOfLead("country", {}, "+971 50 123 4567")).toBe("United Arab Emirates");
    expect(regionOfLead("country", {}, "+91 98765 43210")).toBe("India");
    expect(regionOfLead("state", { city: ["Unknownpur"] })).toBeNull();
    expect(regionOfLead("city", null)).toBeNull();
  });

  it("validates a geo test: dates, and no region in both groups", () => {
    const ok = { name: "Holdout", regionLevel: "city", testRegions: ["Pune"], controlRegions: ["Mumbai"], startDate: "2027-01-01", endDate: "2027-01-21" };
    const parsed = geoTestSchema.parse(ok);
    expect(parsed).toMatchObject({ metric: "leads", preDays: 28, applyMode: "exclude" });
    expect(geoTestSchema.safeParse({ ...ok, testRegions: ["Bombay"] }).success).toBe(false);
    expect(geoTestSchema.safeParse({ ...ok, endDate: "2027-01-03" }).success).toBe(false);
    expect(geoTestSchema.parse({ ...ok, testRegions: ["bangalore", "Bengaluru"] }).testRegions).toEqual(["Bengaluru"]);
  });

  it("writes exact manual steps per platform", () => {
    const steps = manualHoldoutSteps("META", "Winter sale", ["United Arab Emirates"], "country", "2027-01-01", "2027-01-21");
    expect(steps.join(" ")).toMatch(/Ads Manager.*"Winter sale".*Exclude.*United Arab Emirates \(codes: AE\).*2027-01-21/);
    expect(manualHoldoutSteps("GOOGLE", "X", ["Pune"], "city", "a", "b")[1]).toMatch(/Exclude.*Pune/);
    expect(manualHoldoutSteps("TIKTOK", "X", ["Pune"], "city", "a", "b")[1]).toMatch(/pause the campaign/);
  });
});

describe("conversion lift studies", () => {
  it("works out lift and a range from the two groups", () => {
    // 1,200 vs 1,000 in equal groups: lift 20%, 200 extra. se(log ratio) = √(1/1200 + 1/1000) ≈ 0.04282.
    // Range: 1.2·e^(∓1.96·0.04282) − 1 ≈ 10.3% to 30.5%.
    const r = liftFromGroups(1200, 1000, 50_000, 50_000)!;
    expect(r.lift).toBeCloseTo(0.2, 10);
    expect(r.incremental).toBeCloseTo(200, 10);
    expect(r.low).toBeCloseTo(0.1034, 3);
    expect(r.high).toBeCloseTo(0.3050, 3);
    // A holdout half the size: its 500 stand for 1,000.
    expect(liftFromGroups(1200, 500, 100_000, 50_000)!.lift).toBeCloseTo(0.2, 10);
    expect(liftFromGroups(0, 10, null, null)).toBeNull();
  });

  it("prefers the platform's own figures when entered", () => {
    const r = studyResult({ testConversions: 1380, controlConversions: null, testSize: null, controlSize: null, incrementalConversions: null, liftPct: 38, lowPct: 21, highPct: 55 });
    expect(r.lift).toBeCloseTo(0.38);
    expect(r.low).toBeCloseTo(0.21);
    // 1,380 with ads at 38% lift → 1,000 without → 380 extra.
    expect(r.incremental).toBeCloseTo(380, 6);
  });

  it("reads a CSV with loose headers", () => {
    const csv = [
      "Study name,Study ID,Reporting starts,Reporting ends,Conversion lift %,Lower bound,Upper bound,Confidence,Incremental conversions,Amount spent",
      '"Diwali lift, wave 1",123,2026-10-01,2026-10-28,38%,21%,55%,97%,"1,240","₹2,50,000"',
      "Bad row,,not a date,2026-10-28,,,,,,",
    ].join("\n");
    const { rows, errors } = parseLiftCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Diwali lift, wave 1", studyId: "123", startDate: "2026-10-01", endDate: "2026-10-28", liftPct: 38, lowPct: 21, highPct: 55, confidencePct: 97, incrementalConversions: 1240, spend: 250000, platform: "META" });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^Row 3/);
    expect(parseLiftCsv("only a header").errors[0]).toMatch(/header row/);
    // Semicolons and day-first dates.
    expect(parseLiftCsv("name;start;end;lift\nQ4 test;01/10/2026;28/10/2026;12").rows[0]).toMatchObject({ startDate: "2026-10-01", endDate: "2026-10-28", liftPct: 12 });
  });
});
