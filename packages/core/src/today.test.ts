import { emptyTotals, type MetricTotals, type Platform } from "@ashniva/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("@ashniva/db", () => ({ prisma: {} }));

const { rankToday } = await import("./today");
type Input = Parameters<typeof rankToday>[0];

const t = (spend: number, conversions: number, conversionValue: number): MetricTotals => ({ ...emptyTotals(), spend, conversions, conversionValue, impressions: 1000, clicks: 50 });
const camp = (id: string, platform: Platform = "META", deliveryStatus: string | null = "ACTIVE") => ({ id, name: `Camp ${id}`, platform, deliveryStatus });

const input = (over: Partial<Input> = {}): Input => ({
  workspaceId: "w1",
  currency: "INR",
  profitMarginPct: null,
  campaigns: [],
  last3: new Map(),
  last7: new Map(),
  conversions14: 50,
  brokenConnections: [],
  pendingSuggestions: 0,
  ...over,
});

describe("rankToday", () => {
  it("is empty when everything is fine", () => {
    const i = input({ campaigns: [camp("a")], last3: new Map([["a", t(900, 5, 4000)]]), last7: new Map([["a", t(2000, 12, 9000)]]) });
    expect(rankToday(i)).toEqual([]);
  });

  it("flags a campaign that spent for 3 days with no conversion, and offers a pause", () => {
    const [item] = rankToday(input({ campaigns: [camp("a")], last3: new Map([["a", t(2100, 0, 0)]]) }));
    expect(item).toMatchObject({ kind: "no_conversions", campaignId: "a", canPause: true, href: "/w/w1/campaigns/a" });
    expect(item!.detail).toContain("₹2,100 in the last 3 days");
  });

  it("does not call a campaign stuck when nothing converts anywhere (tracking may simply be off)", () => {
    expect(rankToday(input({ conversions14: 0, campaigns: [camp("a")], last3: new Map([["a", t(2100, 0, 0)]]) }))).toEqual([]);
  });

  it("uses 1× as the loss line, or the break-even ROAS once a margin is set", () => {
    const base = { campaigns: [camp("a")], last7: new Map([["a", t(1000, 4, 2000)]]) }; // ROAS 2×
    expect(rankToday(input(base))).toEqual([]);
    const [item] = rankToday(input({ ...base, profitMarginPct: 40 })); // needs 2.5×
    expect(item).toMatchObject({ kind: "losing_money", canPause: true });
    expect(item!.detail).toContain("ROAS 2.00×");
    expect(item!.detail).toContain("40% margin it needs 2.50×");
    expect(rankToday(input({ campaigns: [camp("a")], last7: new Map([["a", t(1000, 1, 600)]]) }))[0]!.detail).toContain("at least 1.00×");
  });

  it("ignores a small campaign when judging who loses money", () => {
    const i = input({ campaigns: [camp("big"), camp("tiny")], last7: new Map([["big", t(9000, 40, 30_000)], ["tiny", t(100, 1, 50)]]) });
    expect(rankToday(i)).toEqual([]);
  });

  it("puts a rejected campaign first and does not list the same campaign twice", () => {
    const items = rankToday(input({ campaigns: [camp("a", "META", "DISAPPROVED"), camp("b")], last3: new Map([["a", t(900, 0, 0)], ["b", t(500, 0, 0)]]) }));
    expect(items.map((i) => i.id)).toEqual(["delivery:a", "no_conversions:b"]);
    expect(items[0]).toMatchObject({ canPause: false });
    expect(items[0]!.detail).toContain("Disapproved");
  });

  it("lists a broken login once per platform, and waiting approvals", () => {
    const items = rankToday(input({ brokenConnections: [{ platform: "META" }, { platform: "META" }, { platform: "GOOGLE" }], pendingSuggestions: 3 }));
    expect(items.map((i) => i.id)).toEqual(["connection:META", "connection:GOOGLE", "suggestions"]);
    expect(items.at(-1)!.title).toBe("3 changes are waiting for your approval");
  });

  it("shows at most 8 things", () => {
    const many = Array.from({ length: 12 }, (_, i) => camp(`c${i}`, "META", "DISAPPROVED"));
    expect(rankToday(input({ campaigns: many, brokenConnections: [{ platform: "META" }], pendingSuggestions: 1 })).length).toBeLessThanOrEqual(8);
  });
});
