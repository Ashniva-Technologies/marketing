import { describe, expect, it } from "vitest";
import { crmSettingsSchema, leadSquaredConnectSchema, stageKey, statusFromStages, suggestStageMap, suggestStatus, type CrmStageOption } from "./crm";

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
    expect(statusFromStages(["deal:dealstage:closedwon", "lead:lifecyclestage:customer"], map)).toEqual({ status: "WON", key: "deal:dealstage:closedwon" });
    expect(statusFromStages(["deal:dealstage:unknown", "lead:lifecyclestage:customer"], map)).toEqual({ status: "QUALIFIED", key: "lead:lifecyclestage:customer" });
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
