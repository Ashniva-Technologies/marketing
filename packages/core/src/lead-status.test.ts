import { describe, expect, it } from "vitest";
import { LeadChangeError, NEW_LEAD_FIELDS, planStatusChange, stageColumns, type LeadStatusFields } from "./lead-status";

const at = new Date("2026-12-10T10:00:00Z");
const flag = { at, lostReason: "flag" as const };
const strict = { at, lostReason: "strict" as const };
const lead = (over: Partial<LeadStatusFields> = {}): LeadStatusFields => ({ ...NEW_LEAD_FIELDS, ...over });
const forwarded = (over: Partial<LeadStatusFields> = {}) =>
  lead({ status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED", marketingClass: "In Progress", opsOutcome: "In Progress", qualifiedAt: at, forwardedAt: at, ...over });

describe("planStatusChange: stage from the finer status", () => {
  it("derives the stage and class from a sales status and sets the qualified milestone once", () => {
    const p = planStatusChange(lead({ status: "CONTACTED", salesStatus: "CONTACTED" }), { salesStatus: "QUALIFIED_LEAD" }, flag);
    expect(p.stage).toBe("QUALIFIED");
    expect(p.data).toMatchObject({ status: "QUALIFIED", salesStatus: "QUALIFIED_LEAD", marketingClass: "Qualified", qualifiedAt: at });
    expect(p.events.map((e) => e.field)).toEqual(["stage", "sales"]);
    // later qualification does not move the date
    const q = planStatusChange(lead({ status: "QUALIFIED", salesStatus: "QUALIFIED_LEAD", qualifiedAt: new Date("2026-12-01") }), { salesStatus: "FORWARDED_TO_OPS" }, flag);
    expect(q.data.qualifiedAt).toBeUndefined();
  });

  it("a CRM's milestone date fills one we never saw, even when the lead has moved on, and never moves a date already set", () => {
    const sent = new Date("2026-12-09T08:00:00Z");
    // Qualified and then marked Duplicate between two reads: the Qualified date still arrives.
    const p = planStatusChange(lead(), { salesStatus: "DUPLICATE", milestones: { qualifiedAt: sent } }, flag);
    expect(p.data).toMatchObject({ salesStatus: "DUPLICATE", qualifiedAt: sent });
    expect(p.stage).not.toBe("QUALIFIED");
    // A date we already hold stays.
    const kept = planStatusChange(lead({ status: "LOST", salesStatus: "DUPLICATE", marketingClass: "Duplicate", qualifiedAt: at }), { salesStatus: "DUPLICATE", milestones: { qualifiedAt: sent } }, flag);
    expect(kept.data.qualifiedAt).toBeUndefined();
    expect(kept.data.status).toBeUndefined();
  });

  it("Contact Attempted and Not Reachable are Contacted: only the finer status changes between them", () => {
    const p = planStatusChange(lead({ status: "CONTACTED", salesStatus: "CONTACT_ATTEMPTED" }), { salesStatus: "NOT_REACHABLE" }, flag);
    expect(p.stageChanged).toBe(false);
    expect(p.fineChanged).toBe(true);
    expect(p.events.map((e) => e.field)).toEqual(["sales"]);
  });

  it("Forward to Operations is the same lead: sales Forwarded and ops New Operation Lead, forwardedAt set", () => {
    const p = planStatusChange(lead({ status: "QUALIFIED", salesStatus: "QUALIFIED_LEAD", qualifiedAt: at }), { salesStatus: "FORWARDED_TO_OPS" }, flag);
    expect(p.data).toMatchObject({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "NEW_OPERATION_LEAD", forwardedAt: at, opsOutcome: "Qualified", marketingClass: "Qualified" });
    expect(p.stage).toBe("QUALIFIED");
  });

  it("Won only from Booking Confirmed; Profile Shared and Negotiation stay Qualified", () => {
    expect(planStatusChange(forwarded(), { opsStatus: "NEGOTIATION" }, flag).stage).toBe("QUALIFIED");
    const won = planStatusChange(forwarded(), { opsStatus: "BOOKING_CONFIRMED" }, flag);
    expect(won.stage).toBe("WON");
    expect(won.data).toMatchObject({ status: "WON", bookingConfirmedAt: at, opsOutcome: "Won", marketingClass: "Won" });
    expect(won.changes.status).toEqual({ from: "QUALIFIED", to: "WON" });
  });

  it("skipping profile stages is allowed: Booking Confirmed straight from New Operation Lead", () => {
    const p = planStatusChange(forwarded({ opsStatus: "NEW_OPERATION_LEAD" }), { opsStatus: "BOOKING_CONFIRMED" }, flag);
    expect(p.stage).toBe("WON");
  });
});

describe("planStatusChange: service and payment never change the stage", () => {
  const won = () => forwarded({ status: "WON", opsStatus: "BOOKING_CONFIRMED", bookingConfirmedAt: at, opsOutcome: "Won", marketingClass: "Won" });
  it("Discontinued or Cancelled after a booking leaves the lead Won", () => {
    for (const s of ["DISCONTINUED", "CANCELLED"] as const) {
      const p = planStatusChange(won(), { serviceStatus: s }, flag);
      expect(p.stageChanged).toBe(false);
      expect(p.stage).toBe("WON");
    }
  });
  it("sets deployedAt when the service starts and paidAt when paid, once", () => {
    const d = planStatusChange(won(), { serviceStatus: "ONGOING" }, flag);
    expect(d.data).toMatchObject({ serviceStatus: "ONGOING", deployedAt: at });
    const again = planStatusChange(won(), { serviceStatus: "DEPLOYMENT_SCHEDULED" }, flag);
    expect(again.data.deployedAt).toBeUndefined();
    const paid = planStatusChange(won(), { paymentStatus: "PAID", paidAmount: 12000.456 }, flag);
    expect(paid.data).toMatchObject({ paymentStatus: "PAID", paidAt: at, paidAmount: 12000.46 });
    // A part payment is the first payment received; nothing paid yet is not.
    expect(planStatusChange(won(), { paymentStatus: "PARTIAL", paidAmount: 7700 }, flag).data).toMatchObject({ paymentStatus: "PARTIAL", paidAt: at });
    expect(planStatusChange(won(), { paymentStatus: "UNPAID", paidAmount: 0 }, flag).data.paidAt).toBeUndefined();
    const earlier = new Date("2026-11-01T00:00:00Z");
    expect(planStatusChange({ ...won(), paidAt: earlier }, { paymentStatus: "PAID" }, flag).data.paidAt).toBeUndefined();
  });
  it("cancelled before deployment counts as cancelled after booking; after deployment it does not", () => {
    expect(planStatusChange(won(), { serviceStatus: "CANCELLED" }, flag).data.cancelledAfterBookingAt).toEqual(at);
    expect(planStatusChange({ ...won(), deployedAt: at }, { serviceStatus: "CANCELLED" }, flag).data.cancelledAfterBookingAt).toBeUndefined();
    expect(planStatusChange(lead({ status: "CONTACTED", salesStatus: "CONTACTED" }), { serviceStatus: "CANCELLED" }, flag).data.cancelledAfterBookingAt).toBeUndefined();
  });
});

describe("planStatusChange: lost reason", () => {
  const open = () => lead({ status: "CONTACTED", salesStatus: "CONTACTED" });
  it("strict: Closed Lost without a reason is refused; with a reason it saves the area", () => {
    expect(() => planStatusChange(open(), { salesStatus: "CLOSED_LOST" }, strict)).toThrow(LeadChangeError);
    try {
      planStatusChange(open(), { salesStatus: "CLOSED_LOST" }, strict);
    } catch (e) {
      expect((e as LeadChangeError).code).toBe("lost_reason_required");
    }
    const p = planStatusChange(open(), { salesStatus: "CLOSED_LOST", lostReason: "PRICE_TOO_HIGH" }, strict);
    expect(p.data).toMatchObject({ status: "LOST", lostReason: "PRICE_TOO_HIGH", lostArea: "PRICING", lostAt: at });
    expect(p.data.lostReasonMissing).toBeUndefined();
  });
  it("Other needs remarks of at least 5 characters", () => {
    expect(() => planStatusChange(open(), { salesStatus: "CLOSED_LOST", lostReason: "OTHER", lostRemarks: "no" }, strict)).toThrow(/at least 5/);
    expect(planStatusChange(open(), { salesStatus: "CLOSED_LOST", lostReason: "OTHER", lostRemarks: "moved abroad" }, strict).data).toMatchObject({ lostArea: "REVIEW_REQUIRED", lostRemarks: "moved abroad" });
  });
  it("flag: a CRM close with no reason is accepted and marked for review", () => {
    const p = planStatusChange(open(), { status: "LOST" }, flag);
    expect(p.data).toMatchObject({ status: "LOST", salesStatus: "CLOSED_LOST", lostReasonMissing: true, lostArea: "UNKNOWN" });
  });
  it("an unknown reason from a CRM is dropped and flagged, not stored", () => {
    const p = planStatusChange(open(), { salesStatus: "CLOSED_LOST", lostReason: "weird" }, flag);
    expect(p.data).toMatchObject({ lostReasonMissing: true, lostArea: "UNKNOWN" });
    expect(p.data.lostReason).toBeUndefined();
  });
  it("a reason filled in later clears the flag and adds a timeline row", () => {
    const closed = lead({ status: "LOST", salesStatus: "CLOSED_LOST", lostReasonMissing: true, lostArea: "UNKNOWN", lostAt: at });
    const p = planStatusChange(closed, { lostReason: "CHOSE_COMPETITOR" }, strict);
    expect(p.data).toMatchObject({ lostReason: "CHOSE_COMPETITOR", lostArea: "SALES", lostReasonMissing: false });
    expect(p.events.map((e) => e.field)).toEqual(["lostReason"]);
  });
  it("closed lost on the operation side takes the reason; re-opening clears it", () => {
    const p = planStatusChange(forwarded(), { opsStatus: "CLOSED_LOST", lostReason: "NO_SUITABLE_PROFILE" }, strict);
    expect(p.data).toMatchObject({ status: "LOST", lostArea: "OPERATIONS" });
    const reopened = planStatusChange(lead({ status: "LOST", salesStatus: "CLOSED_LOST", lostReason: "PRICE_TOO_HIGH", lostArea: "PRICING" }), { salesStatus: "CONTACTED" }, strict);
    expect(reopened.data).toMatchObject({ status: "CONTACTED", lostReason: null, lostArea: null });
  });
  it("Invalid, Spam and Duplicate need no reason", () => {
    for (const k of ["INVALID", "SPAM", "DUPLICATE"] as const) {
      const p = planStatusChange(open(), { salesStatus: k }, strict);
      expect(p.stage).toBe("LOST");
      expect(p.data.lostReasonMissing).toBeUndefined();
    }
  });
});

describe("planStatusChange: spam and legacy writes", () => {
  it("Spam sets quality SPAM by a person's decision; leaving it clears it", () => {
    const p = planStatusChange(lead({ status: "CONTACTED", salesStatus: "CONTACTED" }), { salesStatus: "SPAM" }, flag);
    expect(p.data).toMatchObject({ quality: "SPAM", qualityOverride: true });
    const back = planStatusChange(lead({ status: "LOST", salesStatus: "SPAM", quality: "SPAM", qualityOverride: true }), { salesStatus: "CONTACTED" }, flag);
    expect(back.data).toMatchObject({ quality: "VALID", qualityOverride: true });
  });
  it("a legacy stage that already matches changes nothing, so a re-sent Contacted keeps Not Reachable", () => {
    const p = planStatusChange(lead({ status: "CONTACTED", salesStatus: "NOT_REACHABLE", marketingClass: "Pending" }), { status: "CONTACTED" }, flag);
    expect(Object.keys(p.changes)).toEqual([]);
    expect(p.data).toEqual({});
  });
  it("a legacy stage on a lead that predates the model fills the finer fields", () => {
    const p = planStatusChange(lead({ status: "CONTACTED" }), { status: "WON" }, flag);
    expect(p.data).toMatchObject({ status: "WON", salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED", bookingConfirmedAt: at });
  });
  it("a no-op on a lead that predates the model stays a no-op", () => {
    expect(planStatusChange(lead({ status: "CONTACTED" }), { status: "CONTACTED" }, flag).changes).toEqual({});
  });
  it("rejects keys that are not in the registry", () => {
    expect(() => planStatusChange(lead(), { salesStatus: "NOPE" as never }, flag)).toThrow(/Unknown sales status/);
    expect(() => planStatusChange(lead(), { serviceStatus: "NOPE" as never }, flag)).toThrow(/Unknown service status/);
  });
  it("stageColumns carries a portal 'bad' rating's reason", () => {
    const d = stageColumns(lead({ status: "CONTACTED", salesStatus: "CONTACTED" }), "LOST", at, { reason: "OTHER", remarks: "Client rated as bad" });
    expect(d).toMatchObject({ status: "LOST", salesStatus: "CLOSED_LOST", lostReason: "OTHER", lostArea: "REVIEW_REQUIRED" });
  });
});
