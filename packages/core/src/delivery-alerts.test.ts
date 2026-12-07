import { describe, expect, it, vi } from "vitest";

vi.mock("@ashniva/db", () => ({ prisma: {} }));

const { describeDelivery, isProblemDelivery, newDeliveryProblems } = await import("./delivery-alerts");

describe("isProblemDelivery", () => {
  it.each(["DISAPPROVED", "WITH_ISSUES", "PENDING_BILLING_INFO", "CAMPAIGN_STATUS_BUDGET_EXCEED", "NOT_ELIGIBLE", "NOT_SERVABLE", "ADVERTISER_POLICY_SUSPENDED", "CAMPAIGN_OUT_OF_BUDGET", "BudgetPaused", "MISCONFIGURED", "ACCOUNT_SPEND_LIMIT_REACHED"])("%s is a problem", (s) => {
    expect(isProblemDelivery(s)).toBe(true);
  });

  it.each(["ACTIVE", "LEARNING", "IN_PROCESS", "ELIGIBLE", "RUNNING", "READY", "CAMPAIGN_PAUSED", "PAUSED", "", null, undefined])("%s is not", (s) => {
    expect(isProblemDelivery(s)).toBe(false);
  });
});

describe("describeDelivery", () => {
  it("drops platform prefixes and reads like words", () => {
    expect(describeDelivery("CAMPAIGN_STATUS_BUDGET_EXCEED")).toBe("Budget Exceed");
    expect(describeDelivery("DISAPPROVED")).toBe("Disapproved");
  });
});

describe("newDeliveryProblems", () => {
  const c = (externalId: string, deliveryStatus: string | null, status = "ACTIVE") => ({ externalId, name: `Camp ${externalId}`, status, deliveryStatus });

  it("reports a running campaign that has just moved into a problem", () => {
    const before = new Map<string, string | null>([["1", "ACTIVE"]]);
    expect(newDeliveryProblems(before, [c("1", "DISAPPROVED")])).toEqual([{ externalId: "1", name: "Camp 1", status: "DISAPPROVED" }]);
  });

  it("stays quiet when the problem was already there, the campaign is new, or it is paused", () => {
    const before = new Map<string, string | null>([["1", "DISAPPROVED"], ["2", "ACTIVE"]]);
    expect(newDeliveryProblems(before, [c("1", "DISAPPROVED")])).toEqual([]); // not new
    expect(newDeliveryProblems(before, [c("9", "DISAPPROVED")])).toEqual([]); // first time we see it
    expect(newDeliveryProblems(before, [c("2", "DISAPPROVED", "PAUSED")])).toEqual([]); // not running
  });

  it("alerts again when a campaign recovers and then fails once more", () => {
    expect(newDeliveryProblems(new Map([["1", "ACTIVE"]]), [c("1", "WITH_ISSUES")])).toHaveLength(1);
    expect(newDeliveryProblems(new Map([["1", "WITH_ISSUES"]]), [c("1", "DISAPPROVED")])).toHaveLength(1);
  });
});
