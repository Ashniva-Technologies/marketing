import { describe, expect, it } from "vitest";
import { leadRevenue } from "./lead-revenue";

describe("leadRevenue", () => {
  it("uses net collections when the CRM reports them, whatever the status, zero included", () => {
    expect(leadRevenue({ status: "WON", value: 15400, netCollections: 5500 })).toBe(5500);
    expect(leadRevenue({ status: "LOST", value: 9000, netCollections: 400 })).toBe(400);
    expect(leadRevenue({ status: "WON", value: 15400, netCollections: 0 })).toBe(0);
  });

  it("falls back to the booked value of won leads only", () => {
    expect(leadRevenue({ status: "WON", value: 3000, netCollections: null })).toBe(3000);
    expect(leadRevenue({ status: "QUALIFIED", value: 3000, netCollections: null })).toBe(0);
    expect(leadRevenue({ status: "WON", value: null, netCollections: null })).toBe(0);
  });
});
