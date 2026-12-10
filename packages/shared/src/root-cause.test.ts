import { describe, expect, it } from "vitest";
import { decomposeChange, emptyRcaTotals, rcaDirection, rcaValue, rcaVerdict, weekdayEffect, type RcaSegmentInput, type RcaTotals } from "./root-cause";

const t = (p: Partial<RcaTotals>): RcaTotals => ({ ...emptyRcaTotals(), ...p });
const seg = (key: string, before: Partial<RcaTotals>, after: Partial<RcaTotals>): RcaSegmentInput => ({ key, label: key, before: t(before), after: t(after) });
const total = (d: ReturnType<typeof decomposeChange>) => d.segments.reduce((s, x) => s + x.contribution, 0);

describe("decomposeChange: cost per lead", () => {
  it("is exact and blames the campaign whose own cost per lead rose (rate)", () => {
    // A: ₹100/lead both periods. B: ₹100 → ₹200/lead with the same spend. Overall 100 → 133.33.
    const d = decomposeChange("cpl", [seg("A", { spend: 1000, leads: 10 }, { spend: 1000, leads: 10 }), seg("B", { spend: 1000, leads: 10 }, { spend: 1000, leads: 5 })]);
    expect(d.before).toBeCloseTo(100);
    expect(d.after).toBeCloseTo(133.333, 2);
    expect(total(d)).toBeCloseTo(d.change!, 6);
    expect(d.residual).toBeCloseTo(0, 6);
    expect(d.segments[0]!.key).toBe("B");
    expect(d.segments[0]!.rate).toBeCloseTo(d.change!, 6);
    expect(d.segments[0]!.mix).toBeCloseTo(0, 6);
    expect(d.segments.find((s) => s.key === "A")!.contribution).toBeCloseTo(0, 6);
  });

  it("puts budget moved to a pricier campaign under mix, not rate", () => {
    // Rates never change (A ₹50/lead, B ₹200/lead); the budget moves from A to B.
    const d = decomposeChange("cpl", [seg("A", { spend: 1500, leads: 30 }, { spend: 500, leads: 10 }), seg("B", { spend: 500, leads: 2.5 }, { spend: 1500, leads: 7.5 })]);
    expect(total(d)).toBeCloseTo(d.change!, 6);
    for (const s of d.segments) expect(s.rate).toBeCloseTo(0, 6);
    expect(d.change!).toBeGreaterThan(0);
    // Both moves made it worse: less of the cheap one, more of the expensive one.
    for (const s of d.segments) expect(s.mix).toBeGreaterThan(0);
  });

  it("handles a new campaign, a stopped one and leads with no spend", () => {
    const d = decomposeChange("cpl", [
      seg("old", { spend: 1000, leads: 20 }, {}),
      seg("new", {}, { spend: 1000, leads: 8 }),
      seg("organic", { leads: 5 }, { leads: 1 }),
    ]);
    expect(total(d)).toBeCloseTo(d.change!, 6);
    expect(d.segments.find((s) => s.key === "new")!.state).toBe("new");
    expect(d.segments.find((s) => s.key === "old")!.state).toBe("stopped");
    expect(d.segments.find((s) => s.key === "organic")!.unpaid).toBeGreaterThan(0);
  });

  it("falls back to explaining leads when there were none before", () => {
    const d = decomposeChange("cpl", [seg("A", { spend: 1000 }, { spend: 1000, leads: 4 })]);
    expect(d.undefinedReason).toMatch(/no leads in the earlier period/);
    expect(total(d)).toBeCloseTo(4);
  });
});

describe("decomposeChange: ROAS and CTR", () => {
  it("ROAS parts add up", () => {
    const d = decomposeChange("roas", [seg("M", { spend: 100, revenue: 400 }, { spend: 200, revenue: 500 }), seg("G", { spend: 100, revenue: 200 }, { spend: 50, revenue: 150 }), seg("Shop", { revenue: 30 }, { revenue: 10 })]);
    expect(total(d)).toBeCloseTo(d.change!, 6);
  });
  it("CTR uses impressions as the base", () => {
    const d = decomposeChange("ctr", [seg("a", { impressions: 1000, clicks: 20 }, { impressions: 1000, clicks: 10 }), seg("b", { impressions: 500, clicks: 5 }, { impressions: 1500, clicks: 15 })]);
    expect(d.before).toBeCloseTo(25 / 1500);
    expect(total(d)).toBeCloseTo(d.change!, 9);
  });
});

describe("decomposeChange: volume", () => {
  it("splits leads into a spend effect and an efficiency effect", () => {
    // Spend doubles at the same efficiency: every extra lead is the spend effect.
    const d = decomposeChange("leads", [seg("A", { spend: 100, leads: 10 }, { spend: 200, leads: 20 })]);
    expect(d.change).toBe(10);
    expect(d.segments[0]!.mix).toBeCloseTo(10);
    expect(d.segments[0]!.rate).toBeCloseTo(0);
  });
  it("spend is a plain sum", () => {
    const d = decomposeChange("spend", [seg("A", { spend: 100 }, { spend: 50 }), seg("B", { spend: 0 }, { spend: 80 })]);
    expect(d.change).toBe(30);
    expect(d.segments[0]!.key).toBe("B");
  });
});

describe("weekdayEffect", () => {
  const days = (start: string, n: number, f: (dow: number) => Partial<RcaTotals>) =>
    Array.from({ length: n }, (_, i) => {
      const date = new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
      return { date, totals: t(f(new Date(`${date}T00:00:00Z`).getUTCDay())) };
    });
  const pattern = (dow: number) => (dow === 0 || dow === 6 ? { spend: 100, leads: 1 } : { spend: 100, leads: 4 });

  it("is zero for whole weeks", () => {
    expect(weekdayEffect("cpl", days("2026-11-02", 14, pattern), days("2026-11-16", 14, pattern))).toBeCloseTo(0);
  });
  it("is positive when the current period holds more weekend days (weekends are pricier)", () => {
    // Baseline Mon–Fri ×2 + weekends; current: Fri–Sun (two weekend days of three).
    const before = days("2026-11-02", 14, pattern);
    const after = days("2026-11-20", 3, pattern);
    expect(weekdayEffect("cpl", before, after)!).toBeGreaterThan(0);
  });
});

describe("helpers", () => {
  it("value, direction and verdict", () => {
    expect(rcaValue("cpl", t({ spend: 100 }))).toBeNull();
    expect(rcaDirection("cpl", 5)).toBe("worse");
    expect(rcaDirection("roas", 0.5)).toBe("better");
    expect(rcaVerdict("cpl", 100, 125, (v) => `₹${v}`)).toBe("Cost per lead went up 25% (₹100 → ₹125).");
  });
});
