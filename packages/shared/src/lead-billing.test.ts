import { describe, expect, it } from "vitest";
import { leadBilling } from "./lead-billing";

describe("leadBilling", () => {
  it("reads the Carelix feed's amounts", () => {
    expect(leadBilling({ "Billing total": ["₹1,23,456.5"], Received: ["₹20,000"] })).toEqual({
      invoiced: { amount: 123456.5, currency: "INR" },
      received: { amount: 20000, currency: "INR" },
    });
  });

  it("is empty for a dash, a date, or a lead without those fields", () => {
    expect(leadBilling({ "Billing total": ["-"], Received: ["21 Dec 2026"] })).toEqual({ invoiced: null, received: null });
    expect(leadBilling({ City: ["Delhi"] })).toEqual({ invoiced: null, received: null });
  });

  it("takes a plain number as the workspace's currency", () => {
    expect(leadBilling({ invoice_amount: ["500"] }).invoiced).toEqual({ amount: 500, currency: null });
  });
});
