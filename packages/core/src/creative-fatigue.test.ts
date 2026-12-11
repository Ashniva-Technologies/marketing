import { addDays } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { detectFatigue, type AdDay } from "./creative-fatigue";

const TODAY = "2026-12-10";

/** `n` days ending today; `ctr(i)` and `cpc(i)` per day, oldest first. */
function days(n: number, ctr: (i: number) => number, opts: { impressions?: number; cpc?: (i: number) => number; reach?: (i: number) => number | null; conversions?: (i: number) => number } = {}): AdDay[] {
  return Array.from({ length: n }, (_, i) => {
    const impressions = opts.impressions ?? 2000;
    const clicks = Math.round(impressions * ctr(i));
    return { date: addDays(TODAY, i - (n - 1)), impressions, clicks, spend: clicks * (opts.cpc?.(i) ?? 5), conversions: opts.conversions?.(i) ?? 0, reach: opts.reach ? opts.reach(i) : null };
  });
}

describe("detectFatigue", () => {
  it("flags CTR decay backed by a rising cost per click, with the day it started", () => {
    // 2% for 7 days, then 1.2% for 5 days; spend per day stays flat, so CPC rises as clicks fall.
    const rows = days(12, (i) => (i < 7 ? 0.02 : 0.012)).map((d) => ({ ...d, spend: 200 }));
    const v = detectFatigue(rows, TODAY);
    expect(v.fatigued).toBe(true);
    expect(v.since).toBe(addDays(TODAY, -4));
    expect(v.reason).toMatch(/^CTR down 40% against its first 3 days \(2\.00% → 1\.20%\), cost per click up 67%\.$/);
    expect(v.signals).toMatchObject({ baselineCtr: 0.02, recentCtr: 0.012, ctrChange: -0.4 });
    expect(v.signals!.daily).toHaveLength(12);
  });

  it("uses frequency where the platform reports reach", () => {
    const rows = days(10, (i) => (i < 6 ? 0.02 : 0.013), { cpc: () => 5, reach: (i) => (i < 6 ? 1800 : 900) });
    const v = detectFatigue(rows, TODAY);
    expect(v.fatigued).toBe(true);
    expect(v.reason).toContain("frequency up from 1.1 to 2.2");
    expect(v.signals!.baselineFrequency).toBeCloseTo(1.1111, 3);
  });

  it("flags a halved CTR on its own, even with steady costs", () => {
    const v = detectFatigue(days(9, (i) => (i < 5 ? 0.03 : 0.012)), TODAY);
    expect(v.fatigued).toBe(true);
    expect(v.reason).toBe("CTR down 60% against its first 3 days (3.00% → 1.20%).");
  });

  it("does not flag a mild dip without a cost signal, a young ad, tiny volume or a stopped ad", () => {
    expect(detectFatigue(days(12, (i) => (i < 7 ? 0.02 : 0.013)), TODAY).fatigued).toBe(false);
    expect(detectFatigue(days(6, (i) => (i < 3 ? 0.03 : 0.005)), TODAY).fatigued).toBe(false);
    expect(detectFatigue(days(12, (i) => (i < 7 ? 0.03 : 0.005), { impressions: 200 }), TODAY).fatigued).toBe(false);
    const stopped = days(12, (i) => (i < 7 ? 0.03 : 0.005)).map((d) => ({ ...d, date: addDays(d.date, -10) }));
    expect(detectFatigue(stopped, TODAY).fatigued).toBe(false);
  });

  it("ignores days without impressions when picking the baseline and the recent window", () => {
    const rows = [...days(3, () => 0).map((d) => ({ ...d, impressions: 0, clicks: 0, date: addDays(d.date, -20) })), ...days(10, (i) => (i < 5 ? 0.04 : 0.015))];
    const v = detectFatigue(rows, TODAY);
    expect(v.fatigued).toBe(true);
    expect(v.signals!.baselineFrom).toBe(addDays(TODAY, -9));
  });

  it("reports a rising cost per result", () => {
    const rows = days(10, (i) => (i < 5 ? 0.02 : 0.013), { cpc: () => 5, conversions: (i) => (i < 5 ? 10 : 2) });
    const v = detectFatigue(rows, TODAY);
    expect(v.fatigued).toBe(true);
    expect(v.reason).toContain("cost per result up");
  });
});
