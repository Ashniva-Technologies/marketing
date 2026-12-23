import { describe, expect, it } from "vitest";
import { crmBackfillSchema, crmSettingsSchema, leadSquaredConnectSchema, stageForStatus, stageKey, statusFromStages, suggestStageMap, suggestStatus, type CrmStageOption } from "./crm";

describe("suggestStatus", () => {
  it.each([
    ["Closed Won", "WON"],
    ["customer", "WON"],
    ["Closed Lost", "LOST"],
    ["Unqualified", "LOST"],
    ["Junk Lead", "LOST"],
    ["Sales Qualified Lead", "QUALIFIED"],
    ["Appointment Scheduled", "QUALIFIED"],
    ["Attempted to Contact", "CONTACTED"],
    ["Working - Contacted", "CONTACTED"],
    ["New", "NEW"],
    ["Open - Not Contacted", "NEW"],
    ["Something odd", null],
  ])("%s → %s", (label, status) => {
    expect(suggestStatus(label)).toBe(status);
  });
});

describe("suggestStageMap / statusFromStages", () => {
  const options: CrmStageOption[] = [
    { key: stageKey("lead", "lifecyclestage", "customer"), label: "Customer", object: "lead", group: "Lifecycle stage" },
    { key: stageKey("deal", "dealstage", "closedwon"), label: "Closed won", object: "deal", group: "Deals" },
    { key: stageKey("deal", "dealstage", "12345"), label: "Weird custom", object: "deal", group: "Deals" },
  ];

  it("keeps what is already mapped and guesses the rest", () => {
    const map = suggestStageMap(options, { "lead:lifecyclestage:customer": "QUALIFIED" });
    expect(map).toEqual({ "lead:lifecyclestage:customer": "QUALIFIED", "deal:dealstage:closedwon": "WON" });
  });

  it("uses the first mapped key, deal stages first", () => {
    const map = { "deal:dealstage:closedwon": "WON", "lead:lifecyclestage:customer": "QUALIFIED" } as const;
    expect(statusFromStages(["deal:dealstage:closedwon", "lead:lifecyclestage:customer"], map)).toMatchObject({ status: "WON", key: "deal:dealstage:closedwon" });
    expect(statusFromStages(["deal:dealstage:unknown", "lead:lifecyclestage:customer"], map)).toMatchObject({ status: "QUALIFIED", key: "lead:lifecyclestage:customer" });
    expect(statusFromStages(["x"], map)).toBeNull();
  });
});

describe("schemas", () => {
  it("only accepts documented LeadSquared hosts", () => {
    expect(leadSquaredConnectSchema.safeParse({ host: "api-in21.leadsquared.com", accessKey: "u$abcdefgh", secretKey: "secret-1234" }).success).toBe(true);
    expect(leadSquaredConnectSchema.safeParse({ host: "evil.example.com", accessKey: "u$abcdefgh", secretKey: "secret-1234" }).success).toBe(false);
  });
  it("rejects unknown statuses and field names that could break a query", () => {
    expect(crmSettingsSchema.safeParse({ stageMap: { "deal:x:y": "WON" }, valueField: "Amount" }).success).toBe(true);
    expect(crmSettingsSchema.safeParse({ stageMap: { "deal:x:y": "DONE" } }).success).toBe(false);
    expect(crmSettingsSchema.safeParse({ valueField: "Amount FROM Lead--" }).success).toBe(false);
  });
});

describe("stageForStatus (write-back: the reverse of the stage map)", () => {
  const map = {
    "lead:lifecyclestage:customer": "WON",
    "lead:hs_lead_status:CONNECTED": "CONTACTED",
    "lead:hs_lead_status:ATTEMPTED": "CONTACTED",
    "lead:hs_lead_status:UNQUALIFIED": "LOST",
    "deal:dealstage:closedwon": "WON",
  } as const;
  it("picks a stage of the record's object, by field preference, keeping the one the record is already in", () => {
    expect(stageForStatus("WON", map, { object: "lead", preferFields: ["hs_lead_status", "lifecyclestage"] })).toBe("lead:lifecyclestage:customer");
    expect(stageForStatus("WON", map, { object: "deal" })).toBe("deal:dealstage:closedwon");
    expect(stageForStatus("CONTACTED", map, { object: "lead", preferFields: ["hs_lead_status"] })).toBe("lead:hs_lead_status:CONNECTED");
    expect(stageForStatus("CONTACTED", map, { object: "lead", preferFields: ["hs_lead_status"], current: "lead:hs_lead_status:ATTEMPTED" })).toBe("lead:hs_lead_status:ATTEMPTED");
  });
  it("gives null when nothing maps to the status (that change isn't written)", () => {
    expect(stageForStatus("QUALIFIED", map, { object: "lead" })).toBeNull();
    expect(stageForStatus("LOST", map, { object: "lead", preferFields: ["Lead_Status"] })).toBeNull();
  });
});

describe("crmBackfillSchema", () => {
  it("takes a day range in order and at most two years", () => {
    expect(crmBackfillSchema.safeParse({ from: "2026-09-11", to: "2026-12-10" }).success).toBe(true);
    expect(crmBackfillSchema.safeParse({ from: "2026-12-11", to: "2026-12-10" }).success).toBe(false);
    expect(crmBackfillSchema.safeParse({ from: "2020-01-01", to: "2026-12-10" }).success).toBe(false);
    expect(crmBackfillSchema.safeParse({ from: "yesterday", to: "2026-12-10" }).success).toBe(false);
  });
});

describe("finer statuses in a CRM stage map", () => {
  it("accepts a stage, a finer status, and refuses an unknown one", () => {
    expect(crmSettingsSchema.safeParse({ stageMap: { "lead:s:a": "WON", "lead:s:b": "sales:NOT_REACHABLE", "lead:s:c": "ops:PROFILE_SHARED" } }).success).toBe(true);
    expect(crmSettingsSchema.safeParse({ stageMap: { "lead:s:a": "sales:NOPE" } }).success).toBe(false);
  });

  it("reads a mapped finer status back with the stage it implies", () => {
    const map = { "lead:s:a": "sales:NOT_REACHABLE", "lead:s:b": "ops:BOOKING_CONFIRMED", "lead:s:c": "service:ONGOING" } as const;
    expect(statusFromStages(["lead:s:a"], map)).toMatchObject({ status: "CONTACTED", target: { kind: "sales", key: "NOT_REACHABLE" } });
    expect(statusFromStages(["lead:s:b"], map)).toMatchObject({ status: "WON", target: { kind: "ops", key: "BOOKING_CONFIRMED" } });
    expect(statusFromStages(["lead:s:c"], map)).toMatchObject({ status: null, target: { kind: "service" } });
  });

  it("writes back the most specific mapped word, then the stage", () => {
    const map = { "lead:s:x": "QUALIFIED", "lead:s:y": "sales:FORWARDED_TO_OPS", "lead:s:z": "ops:PROFILE_SHARED" } as const;
    const base = { object: "lead" as const };
    expect(stageForStatus("QUALIFIED", map, { ...base, fine: { salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED" } })).toBe("lead:s:z");
    expect(stageForStatus("QUALIFIED", map, { ...base, fine: { salesStatus: "FORWARDED_TO_OPS" } })).toBe("lead:s:y");
    expect(stageForStatus("QUALIFIED", map, base)).toBe("lead:s:x");
  });

  it("suggests finer statuses only when asked", () => {
    const opts = [{ key: "lead:s:a", label: "Not Reachable", group: "g" }, { key: "lead:s:b", label: "Profile Shared", group: "g" }] as CrmStageOption[];
    expect(suggestStageMap(opts, {}, { fine: true })).toEqual({ "lead:s:a": "sales:NOT_REACHABLE", "lead:s:b": "ops:PROFILE_SHARED" });
    expect(suggestStageMap(opts, {})["lead:s:b"]).toBeUndefined();
  });
});
