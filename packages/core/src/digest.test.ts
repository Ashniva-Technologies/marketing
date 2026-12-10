import { deriveMetrics } from "@ashniva/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("@ashniva/db", () => ({ prisma: {} }));

const { changeText, digestRanges, dueDigest, formatDigest } = await import("./digest");
type Data = Parameters<typeof formatDigest>[0];

const totals = (spend: number, conversions: number, conversionValue: number) => deriveMetrics({ impressions: 10_000, clicks: 400, spend, conversions, conversionValue, videoViews: 0 });

describe("digestRanges", () => {
  it("compares yesterday with the day before, and last week with the week before", () => {
    expect(digestRanges("daily", "2026-11-05")).toMatchObject({ current: { from: "2026-11-04", to: "2026-11-04" }, previous: { from: "2026-11-03", to: "2026-11-03" }, label: "Yesterday" });
    expect(digestRanges("weekly", "2026-11-09")).toMatchObject({ current: { from: "2026-11-02", to: "2026-11-08" }, previous: { from: "2026-10-26", to: "2026-11-01" }, label: "Last week" });
  });
});

describe("changeText", () => {
  it("says which way and by how much, and copes with no earlier figure", () => {
    expect(changeText(118, 100)).toBe("▲ 18%");
    expect(changeText(96, 100)).toBe("▼ 4%");
    expect(changeText(100.4, 100)).toBe("flat");
    expect(changeText(50, 0)).toBe("new");
    expect(changeText(0, 0)).toBe("");
  });
});

describe("dueDigest", () => {
  const ist = { timezone: "Asia/Kolkata", digestDaily: true, digestWeekly: true };
  // 9:00 in India is 03:30 UTC. 2026-11-04 is a Wednesday, 2026-11-09 a Monday.
  const at = (iso: string) => new Date(iso);

  it("is due in the workspace's own 9 o'clock hour, and only then", () => {
    expect(dueDigest(ist, at("2026-11-04T03:45:00Z"))).toBe("daily");
    expect(dueDigest(ist, at("2026-11-04T04:45:00Z"))).toBeNull();
    expect(dueDigest(ist, at("2026-11-04T09:00:00Z"))).toBeNull();
    expect(dueDigest({ ...ist, timezone: "America/New_York" }, at("2026-11-04T14:15:00Z"))).toBe("daily");
  });

  it("sends the weekly summary on Mondays instead of the daily one", () => {
    expect(dueDigest(ist, at("2026-11-09T03:45:00Z"))).toBe("weekly");
    expect(dueDigest({ ...ist, digestWeekly: false }, at("2026-11-09T03:45:00Z"))).toBe("daily");
  });

  it("respects switches that are off", () => {
    expect(dueDigest({ ...ist, digestDaily: false }, at("2026-11-04T03:45:00Z"))).toBeNull();
    expect(dueDigest({ ...ist, digestDaily: false }, at("2026-11-09T03:45:00Z"))).toBe("weekly");
    expect(dueDigest({ ...ist, digestDaily: false, digestWeekly: false }, at("2026-11-09T03:45:00Z"))).toBeNull();
  });
});

describe("formatDigest", () => {
  const base: Data = {
    kind: "daily",
    currency: "INR",
    ranges: digestRanges("daily", "2026-11-05"),
    current: totals(12_400, 31, 34_700),
    previous: totals(10_500, 32, 31_000),
    running: 7,
    marginPct: null,
    wastedSpend: 0,
    wastedCampaigns: 0,
    campaigns: [
      { id: "a", name: "Diwali Sale", platform: "META", spend: 6000, conversions: 20, roas: 3.9 },
      { id: "b", name: "Brand", platform: "GOOGLE", spend: 2100, conversions: 0, roas: null },
      { id: "c", name: "Tiny", platform: "META", spend: 100, conversions: 1, roas: 9 },
    ],
  };

  it("leads with spend and ROAS, compares with the earlier period and names the best and the worst", () => {
    const { title, body } = formatDigest(base);
    expect(title).toBe("Yesterday: ₹12,400 spent, 2.80× ROAS");
    expect(body).toContain("Spend ₹12,400 (▲ 18% vs the day before)");
    expect(body).toContain("Conversions 31 (▼ 3% vs the day before)");
    expect(body).toContain("Best: Diwali Sale (Meta Ads), 3.90× on ₹6,000");
    expect(body).toContain("Needs a look: Brand (Google Ads), ₹2,100 spent, no conversions");
    expect(body).toContain("7 campaigns running");
  });

  it("ignores tiny campaigns when picking the best one", () => {
    expect(formatDigest(base).body).not.toContain("Tiny");
  });

  it("copes with no conversion value and no campaign worth naming", () => {
    const { title, body } = formatDigest({ ...base, current: totals(500, 0, 0), previous: totals(0, 0, 0), campaigns: [], running: 1 });
    expect(title).toBe("Yesterday: ₹500.00 spent");
    expect(body).toContain("Spend ₹500.00 (new vs the day before)");
    expect(body).toContain("1 campaign running");
    expect(body).not.toContain("Best:");
  });
});

describe("formatDigest: profit and wasted spend", () => {
  const withMargin: Data = {
    kind: "daily",
    currency: "INR",
    ranges: digestRanges("daily", "2026-11-05"),
    current: totals(10_000, 20, 25_000),
    previous: totals(9_000, 18, 24_000),
    running: 4,
    campaigns: [],
    marginPct: 40,
    wastedSpend: 2_100,
    wastedCampaigns: 2,
  };

  it("adds profit after ads and break-even ROAS when a margin is set", () => {
    // 25,000 × 40% = 10,000 of margin, minus 10,000 of ads: exactly break-even at 2.5×.
    expect(formatDigest(withMargin).body).toContain("Profit after ads ₹0.00 (40% margin, break-even ROAS 2.50×)");
    expect(formatDigest({ ...withMargin, current: totals(10_000, 20, 40_000) }).body).toContain("Profit after ads ₹6,000 (40% margin");
    expect(formatDigest({ ...withMargin, current: totals(10_000, 20, 15_000) }).body).toContain("Profit after ads −₹4,000 (40% margin");
  });

  it("leaves profit out without a margin or without revenue", () => {
    expect(formatDigest({ ...withMargin, marginPct: null }).body).not.toContain("Profit after ads");
    expect(formatDigest({ ...withMargin, current: totals(10_000, 20, 0) }).body).not.toContain("Profit after ads");
  });

  it("names the money spent with no conversions, only when conversions are tracked at all", () => {
    expect(formatDigest(withMargin).body).toContain("Spent with no conversions: ₹2,100 across 2 campaigns");
    expect(formatDigest({ ...withMargin, wastedCampaigns: 1 }).body).toContain("across 1 campaign\n");
    expect(formatDigest({ ...withMargin, current: totals(10_000, 0, 0) }).body).not.toContain("Spent with no conversions");
    expect(formatDigest({ ...withMargin, wastedSpend: 0, wastedCampaigns: 0 }).body).not.toContain("Spent with no conversions");
  });
});
