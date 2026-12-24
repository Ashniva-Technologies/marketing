import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  nextFollowUpOf,
  conversionLevelsReached,
  CONVERSION_LEVELS,
  LOST_REASONS,
  OPS_STATUSES,
  QUALIFIED_STAGES,
  SALES_STATUSES,
  deriveMarketingClass,
  deriveStage,
  fineFromStage,
  formatStatusTarget,
  isGenuine,
  isQualifiedStage,
  legacyToFine,
  lostAreaOf,
  lostReasonProblem,
  parseLostReason,
  parseOpsStatus,
  parseSalesStatus,
  parseStatusInput,
  parseStatusTarget,
  statusRegistry,
  statusTargetGroups,
} from "./lead-status-model";

describe("registry", () => {
  it("has the document's 12 sales statuses, 15 operation statuses and 13 lost reasons", () => {
    expect(SALES_STATUSES).toHaveLength(12);
    expect(OPS_STATUSES).toHaveLength(15);
    expect(LOST_REASONS).toHaveLength(13);
  });

  it("maps every sales status to the stage of the plan", () => {
    const stage = Object.fromEntries(SALES_STATUSES.map((s) => [s.key, s.stage]));
    expect(stage).toEqual({
      NEW_LEAD: "NEW", CONTACT_ATTEMPTED: "CONTACTED", NOT_REACHABLE: "CONTACTED", CONTACTED: "CONTACTED", REQUIREMENT_PENDING: "CONTACTED",
      QUALIFIED_LEAD: "QUALIFIED", FORWARDED_TO_OPS: "QUALIFIED", FUTURE_PROSPECT: "CONTACTED", CLOSED_LOST: "LOST", INVALID: "LOST", SPAM: "LOST", DUPLICATE: "LOST",
    });
  });

  it("only Booking Confirmed is Won; Profile Shared and Negotiation are not", () => {
    expect(OPS_STATUSES.filter((s) => s.stage === "WON").map((s) => s.key)).toEqual(["BOOKING_CONFIRMED"]);
    expect(deriveStage({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED" })).toBe("QUALIFIED");
    expect(deriveStage({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "NEGOTIATION" })).toBe("QUALIFIED");
    expect(deriveStage({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED" })).toBe("WON");
  });

  it("every lost reason has an area, and Other needs remarks", () => {
    for (const r of LOST_REASONS) expect(lostAreaOf(r.key)).toBe(r.area);
    expect(lostAreaOf("nope")).toBe("UNKNOWN");
    expect(lostReasonProblem(null, null)).toMatch(/Choose why/);
    expect(lostReasonProblem("OTHER", "abc")).toMatch(/at least 5/);
    expect(lostReasonProblem("OTHER", "customer moved abroad")).toBeNull();
    expect(lostReasonProblem("PRICE_TOO_HIGH", null)).toBeNull();
  });

  it("the four conversion levels send only Qualified and Won to ad platforms", () => {
    expect(CONVERSION_LEVELS.map((l) => [l.key, l.sendsToAds])).toEqual([["QUALIFIED", true], ["WON", true], ["DEPLOYED", false], ["PAID", false]]);
  });

  it("is exported as one JSON object for dropdowns", () => {
    const r = statusRegistry();
    expect(r.salesStatuses).toHaveLength(12);
    expect(r.opsStatuses.find((s) => s.key === "BOOKING_CONFIRMED")).toMatchObject({ outcome: "Won", stage: "WON" });
  });
});

describe("deriveStage", () => {
  it("uses the ops status once set, else the sales status, else the stored stage", () => {
    expect(deriveStage({ salesStatus: "CONTACT_ATTEMPTED" })).toBe("CONTACTED");
    expect(deriveStage({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "NEW_OPERATION_LEAD" })).toBe("QUALIFIED");
    expect(deriveStage({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "CLOSED_LOST" })).toBe("LOST");
    expect(deriveStage({ status: "WON" })).toBe("WON");
    expect(deriveStage({})).toBe("NEW");
  });

  it("Future Prospect is Qualified only if the lead was ever qualified", () => {
    expect(deriveStage({ salesStatus: "FUTURE_PROSPECT" })).toBe("CONTACTED");
    expect(deriveStage({ salesStatus: "FUTURE_PROSPECT", qualifiedAt: new Date() })).toBe("QUALIFIED");
    expect(deriveStage({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "FUTURE_PROSPECT" })).toBe("QUALIFIED");
  });

  it("Invalid, Spam and Duplicate are Lost but not genuine", () => {
    for (const k of ["INVALID", "SPAM", "DUPLICATE"]) {
      expect(deriveStage({ salesStatus: k })).toBe("LOST");
      expect(isGenuine({ salesStatus: k })).toBe(false);
    }
    expect(isGenuine({ salesStatus: "CLOSED_LOST" })).toBe(true);
    expect(isGenuine({ salesStatus: null })).toBe(true);
  });

  it("derives the class: ops outcome in operations, else the sales class", () => {
    expect(deriveMarketingClass({ salesStatus: "NOT_REACHABLE" })).toBe("Pending");
    expect(deriveMarketingClass({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_UNAVAILABLE" })).toBe("In Progress – Alert");
    expect(deriveMarketingClass({})).toBeNull();
  });
});

describe("legacyToFine", () => {
  it("does not overwrite a finer status that already has the stage", () => {
    expect(legacyToFine("CONTACTED", { salesStatus: "NOT_REACHABLE" })).toBeNull();
    expect(legacyToFine("QUALIFIED", { salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED" })).toBeNull();
  });
  it("translates a real change", () => {
    expect(legacyToFine("CONTACTED", { salesStatus: "NEW_LEAD" })).toEqual({ salesStatus: "CONTACTED" });
    expect(legacyToFine("WON", { salesStatus: "QUALIFIED_LEAD" })).toEqual({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED" });
    expect(legacyToFine("LOST", { salesStatus: "CONTACTED" })).toEqual({ salesStatus: "CLOSED_LOST" });
    expect(legacyToFine("LOST", { salesStatus: "FORWARDED_TO_OPS", opsStatus: "NEGOTIATION" })).toEqual({ opsStatus: "CLOSED_LOST" });
  });
  it("round-trips fineFromStage", () => {
    for (const s of ["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"] as const) expect(deriveStage(fineFromStage(s))).toBe(s);
  });
});

describe("parsing", () => {
  it("accepts keys, labels and stages ignoring case and spacing", () => {
    expect(parseSalesStatus("not reachable")).toBe("NOT_REACHABLE");
    expect(parseSalesStatus("Forwarded to Operations")).toBe("FORWARDED_TO_OPS");
    expect(parseOpsStatus("profile_shared")).toBe("PROFILE_SHARED");
    expect(parseOpsStatus("Awaiting Booking Confirmation")).toBe("AWAITING_BOOKING_CONFIRMATION");
    expect(parseLostReason("Price too high")).toBe("PRICE_TOO_HIGH");
    expect(parseStatusInput("Won")).toEqual({ kind: "stage", stage: "WON" });
    expect(parseStatusInput("Booking Confirmed")).toEqual({ kind: "ops", key: "BOOKING_CONFIRMED" });
    expect(parseStatusInput("Spam Lead")).toEqual({ kind: "sales", key: "SPAM" });
    expect(parseStatusInput("banana")).toBeNull();
  });
  it("reads prefixed targets and rejects unknown ones", () => {
    expect(parseStatusTarget("QUALIFIED")).toEqual({ kind: "stage", stage: "QUALIFIED" });
    expect(parseStatusTarget("sales:QUALIFIED_LEAD")).toEqual({ kind: "sales", key: "QUALIFIED_LEAD" });
    expect(parseStatusTarget("ops:profile shared")).toEqual({ kind: "ops", key: "PROFILE_SHARED" });
    expect(parseStatusTarget("service:ONGOING")).toEqual({ kind: "service", key: "ONGOING" });
    expect(parseStatusTarget("payment:PAID")).toEqual({ kind: "payment", key: "PAID" });
    expect(parseStatusTarget("ops:NOPE")).toBeNull();
    expect(parseStatusTarget("x:y")).toBeNull();
    expect(formatStatusTarget({ kind: "ops", key: "PROFILE_SHARED" })).toBe("ops:PROFILE_SHARED");
    expect(statusTargetGroups().map((g) => g.group)).toEqual(["Stage", "Sales status", "Operation status", "Service status", "Payment status"]);
  });
  it("qualified helper", () => {
    expect(QUALIFIED_STAGES).toEqual(["QUALIFIED", "WON"]);
    expect(isQualifiedStage("WON")).toBe(true);
    expect(isQualifiedStage("CONTACTED")).toBe(false);
  });
});

/** A lint-style guard: the "QUALIFIED or WON" pair is written once, in the registry. */
describe("no hard-coded qualified pairs", () => {
  const root = path.resolve(import.meta.dirname, "../../..");
  const PAIR = /status === "QUALIFIED" \|\| (?:\w+\.)?status === "WON"|(?<!enum\()\["QUALIFIED", "WON"\]|IN \('QUALIFIED', 'WON'\)/;
  const walk = (dir: string, out: string[] = []) => {
    for (const name of readdirSync(dir)) {
      if (["node_modules", ".next", "dist", "generated", ".git"].includes(name) || name.startsWith("._")) continue;
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
    }
    return out;
  };
  it("finds none outside the registry", () => {
    const hits = [...walk(path.join(root, "apps")), ...walk(path.join(root, "packages"))]
      .filter((f) => !f.endsWith("lead-status-model.ts"))
      .filter((f) => PAIR.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(root, f));
    expect(hits).toEqual([]);
  });
});

describe("conversionLevelsReached", () => {
  it("lists the levels a lead has reached, in order, and keeps them after a later change", () => {
    const at = new Date("2026-12-01T00:00:00Z");
    expect(conversionLevelsReached({ status: "NEW" })).toEqual([]);
    expect(conversionLevelsReached({ status: "QUALIFIED", qualifiedAt: at }).map((l) => l.key)).toEqual(["QUALIFIED"]);
    expect(conversionLevelsReached({ status: "WON", qualifiedAt: at, bookingConfirmedAt: at, deployedAt: at, paidAt: at }).map((l) => l.key)).toEqual(["QUALIFIED", "WON", "DEPLOYED", "PAID"]);
    // Lost after booking: the Won level stays reached.
    expect(conversionLevelsReached({ status: "LOST", bookingConfirmedAt: at }).map((l) => l.key)).toContain("WON");
    // Any payment received counts as Paid, even with no date for it.
    expect(conversionLevelsReached({ status: "WON", bookingConfirmedAt: at, paidAmount: 7700 })).toContainEqual({ key: "PAID", at: null });
    expect(conversionLevelsReached({ status: "WON", bookingConfirmedAt: at, paidAmount: 0 }).map((l) => l.key)).not.toContain("PAID");
  });
});

describe("nextFollowUpOf", () => {
  it("is the soonest valid time, or null", () => {
    expect(nextFollowUpOf([])).toBeNull();
    expect(nextFollowUpOf(["2026-12-05T10:00:00Z", new Date("2026-12-03T10:00:00Z"), "nonsense"])?.toISOString()).toBe("2026-12-03T10:00:00.000Z");
  });
});
