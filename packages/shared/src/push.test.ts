import { describe, expect, it } from "vitest";
import { PUSH_TYPE_KEYS, pushPrefsSchema, pushSubscriptionSchema, pushTypesOf } from "./push";

describe("push types", () => {
  it("maps notification types to the push choices", () => {
    expect(pushTypesOf("lead.new")).toEqual(["newLead"]);
    expect(pushTypesOf("lead.assigned")).toEqual(["leadAssigned"]);
    expect(pushTypesOf("lead.sla_breach")).toEqual(["slaBreach"]);
    expect(pushTypesOf("lead_sla.assigned")).toEqual(["leadAssigned"]);
    expect(pushTypesOf("lead_sla.missed")).toEqual(["slaBreach"]);
    expect(pushTypesOf("lead_sla.escalated")).toEqual(["slaBreach"]);
    expect(pushTypesOf("site.ads_paused")).toEqual(["adPaused"]);
    expect(pushTypesOf("spend.budget_alert")).toEqual(["budgetAlert"]);
    expect(pushTypesOf("spend.budget_reached")).toEqual(["budgetAlert"]);
    expect(pushTypesOf("anomaly.spend_spike")).toEqual(["anomaly"]);
  });

  it("leaves everything else out of push", () => {
    for (const t of ["digest.daily", "integration.sync_failed", "lead.client_feedback", "conversions.paused", "exports.paused", "ai.low_balance", "leadnew"]) {
      expect(pushTypesOf(t), t).toEqual([]);
    }
  });

  it("validates preferences and subscriptions", () => {
    expect(pushPrefsSchema.safeParse({ types: [...PUSH_TYPE_KEYS] }).success).toBe(true);
    expect(pushPrefsSchema.safeParse({ types: ["everything"] }).success).toBe(false);
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } };
    expect(pushSubscriptionSchema.safeParse(sub).success).toBe(true);
    expect(pushSubscriptionSchema.safeParse({ ...sub, keys: { ...sub.keys, auth: "a b" } }).success).toBe(false);
    expect(pushSubscriptionSchema.safeParse({ ...sub, endpoint: "not a url" }).success).toBe(false);
  });
});
