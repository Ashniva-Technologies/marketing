import type { LeadRoiResponse, LeadRoiRow } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { roiInsights } from "./lead-roi-insights";

const row = (o: Partial<LeadRoiRow>): LeadRoiRow => ({ campaignId: "c", name: "C", platform: "META", spend: 0, leads: 0, qualified: 0, won: 0, revenue: 0, wonWithoutValue: 0, costPerLead: null, costPerQualified: null, costPerWon: null, roas: null, profit: null, ...o });
const report = (campaigns: LeadRoiRow[], o: Partial<LeadRoiResponse> = {}): LeadRoiResponse => ({
  from: "2026-10-01", to: "2026-10-31", currency: "INR", fx: { conversion: "none", currency: "INR", from: [], source: "ECB" }, marginPct: null, breakEvenRoas: null,
  totals: row({ costPerQualified: 1000 }), byCampaign: campaigns, byPlatform: [], wonWithoutValue: 0, received: 0, ...o,
});

describe("roiInsights", () => {
  it("says nothing when nothing stands out", () => {
    expect(roiInsights(report([row({ spend: 100, leads: 1, qualified: 1, costPerQualified: 100, roas: 2, revenue: 200 })]))).toEqual([]);
  });

  it("flags won leads without a value first, with the right grammar", () => {
    expect(roiInsights(report([], { wonWithoutValue: 1 }))[0]).toMatch(/^1 won lead has no value yet/);
    expect(roiInsights(report([], { wonWithoutValue: 3 }))[0]).toMatch(/^3 won leads have no value yet/);
  });

  it("calls out a campaign whose good leads cost far more than average", () => {
    const lines = roiInsights(report([row({ name: "Pricey", spend: 8400, leads: 4, qualified: 2, costPerQualified: 4200 }), row({ campaignId: "d", name: "Cheap", spend: 500, leads: 5, qualified: 1, costPerQualified: 500 })], { totals: row({ costPerQualified: 1400 }) }));
    expect(lines).toContain("Pricey: ₹4,200 per qualified lead, 3x your average.");
  });

  it("flags spend with no qualified leads and a losing ROAS", () => {
    const lines = roiInsights(report([row({ name: "Dud", spend: 3000, leads: 6 }), row({ campaignId: "d", name: "Meh", spend: 1000, leads: 2, qualified: 1, won: 1, revenue: 500, roas: 0.5 })]));
    expect(lines.some((l) => l.startsWith("Dud spent") && l.includes("none of them qualified"))).toBe(true);
    expect(lines.some((l) => l.startsWith("Meh returns"))).toBe(true);
  });
});
