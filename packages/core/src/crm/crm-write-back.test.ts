/** Write-back requests each CRM adapter makes (status, value, owner, note), against a mocked fetch. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hubspot } from "./hubspot";
import { salesforce } from "./salesforce";
import { resetZohoUsersCache, zoho } from "./zoho";
import type { CrmContext } from "./types";

type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let reply: (c: Call) => { status: number; body: unknown } = () => ({ status: 200, body: {} });

beforeEach(() => {
  calls = [];
  reply = () => ({ status: 200, body: {} });
  resetZohoUsersCache();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const c = { url: String(url), method: init.method ?? "GET", body: typeof init.body === "string" ? JSON.parse(init.body) : null };
      calls.push(c);
      const r = reply(c);
      return new Response(r.status === 204 ? null : JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("HubSpot", () => {
  const ctx: CrmContext = { accessToken: "t", apiBase: null, valueField: null };
  it("writes status to the contact and the value to the deal; owner by email; notes associated to the contact", async () => {
    const t = hubspot.writeTargets({ externalId: "101", dealId: "9", contactId: null }, ctx);
    expect(t).toEqual({ status: { object: "lead", id: "101", fields: ["hs_lead_status", "lifecyclestage"] }, value: { object: "deal", id: "9" }, owner: { object: "lead", id: "101" }, note: { object: "lead", id: "101" } });
    await hubspot.updateRecord(ctx, t.status!, { stageKey: "lead:hs_lead_status:CONNECTED", ownerId: "77" });
    await hubspot.updateRecord(ctx, t.value!, { value: 2500 });
    expect(calls[0]).toEqual({ url: "https://api.hubapi.com/crm/v3/objects/contacts/101", method: "PATCH", body: { properties: { hs_lead_status: "CONNECTED", hubspot_owner_id: "77" } } });
    expect(calls[1]).toEqual({ url: "https://api.hubapi.com/crm/v3/objects/deals/9", method: "PATCH", body: { properties: { amount: "2500" } } });

    reply = () => ({ status: 200, body: { results: [{ id: "77", userId: 5, email: "a@x.com" }] } });
    expect(await hubspot.ownerIdFor(ctx, "A@x.com")).toBe("77");
    expect(calls[2]!.url).toBe("https://api.hubapi.com/crm/v3/owners?email=a%40x.com&limit=1");

    reply = () => ({ status: 201, body: { id: "n1" } });
    await hubspot.addNote(ctx, t.note!, "Called back");
    expect(calls[3]!.body).toMatchObject({ properties: { hs_note_body: "Called back" }, associations: [{ to: { id: "101" }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }] }] });
  });
});

describe("Zoho CRM", () => {
  const ctx: CrmContext = { accessToken: "t", apiBase: "https://www.zohoapis.in", valueField: null };
  it("writes to the lead, or to the deal once it converted; finds the owner among active users", async () => {
    expect(zoho.writeTargets({ externalId: "L1", dealId: null, contactId: null }, ctx).status).toEqual({ object: "lead", id: "L1", fields: ["Lead_Status"] });
    const t = zoho.writeTargets({ externalId: "L1", dealId: "D1", contactId: "C1" }, ctx);
    expect(t.status).toEqual({ object: "deal", id: "D1", fields: ["Stage"] });
    reply = () => ({ status: 200, body: { data: [{ code: "SUCCESS", status: "success" }] } });
    await zoho.updateRecord(ctx, t.status!, { stageKey: "deal:Stage:Closed Won", value: 9000, ownerId: "u1" });
    expect(calls[0]).toEqual({ url: "https://www.zohoapis.in/crm/v8/Deals/D1", method: "PUT", body: { data: [{ id: "D1", Stage: "Closed Won", Amount: 9000, Owner: { id: "u1" } }], trigger: ["workflow"] } });

    reply = () => ({ status: 202, body: { data: [{ code: "INVALID_DATA", message: "invalid stage" }] } });
    await expect(zoho.updateRecord(ctx, t.status!, { stageKey: "deal:Stage:Nope" })).rejects.toMatchObject({ kind: "INVALID" });

    reply = () => ({ status: 200, body: { users: [{ id: 42, email: "Sales@Acme.in" }], info: { more_records: false } } });
    expect(await zoho.ownerIdFor(ctx, "sales@acme.in")).toBe("42");
    expect(await zoho.ownerIdFor(ctx, "nobody@acme.in")).toBeNull();
    expect(calls.filter((c) => c.url.includes("/users?"))).toHaveLength(1);

    reply = () => ({ status: 201, body: { data: [{ code: "SUCCESS" }] } });
    await zoho.addNote(ctx, t.note!, "Hi");
    expect(calls.at(-1)).toMatchObject({ url: "https://www.zohoapis.in/crm/v8/Deals/D1/Notes", method: "POST", body: { data: [{ Note_Content: "Hi" }] } });
  });
});

describe("Salesforce", () => {
  const ctx: CrmContext = { accessToken: "t", apiBase: "https://acme.my.salesforce.com", valueField: null };
  it("updates the Lead until it converts, then its Opportunity; a converted lead without one only takes a note", async () => {
    const lead = salesforce.writeTargets({ externalId: "00Q1", dealId: null, contactId: null }, ctx);
    expect(lead.status).toEqual({ object: "lead", id: "00Q1", fields: ["Status"] });
    expect(lead.value).toBeNull();
    const noOpp = salesforce.writeTargets({ externalId: "00Q1", dealId: null, contactId: "0031" }, ctx);
    expect(noOpp).toMatchObject({ status: null, owner: null, value: null, note: { object: "lead", id: "0031" } });
    const opp = salesforce.writeTargets({ externalId: "00Q1", dealId: "0061", contactId: "0031" }, ctx);

    reply = () => ({ status: 204, body: null });
    await salesforce.updateRecord(ctx, opp.status!, { stageKey: "deal:StageName:Closed Won", value: 1200, ownerId: "0051" });
    expect(calls[0]).toEqual({ url: "https://acme.my.salesforce.com/services/data/v62.0/sobjects/Opportunity/0061", method: "PATCH", body: { StageName: "Closed Won", Amount: 1200, OwnerId: "0051" } });

    reply = () => ({ status: 200, body: { records: [{ Id: "0051" }], done: true } });
    expect(await salesforce.ownerIdFor(ctx, "o'neil@acme.com")).toBe("0051");
    expect(decodeURIComponent(calls[1]!.url)).toContain("SELECT Id FROM User WHERE Email = 'o\\'neil@acme.com' AND IsActive = true LIMIT 1");

    reply = () => ({ status: 201, body: { id: "00T1", success: true } });
    await salesforce.addNote(ctx, opp.note!, "Met them");
    expect(calls[2]).toMatchObject({ url: "https://acme.my.salesforce.com/services/data/v62.0/sobjects/Task", method: "POST", body: { WhatId: "0061", Subject: "Note from Ashniva", Status: "Completed", Description: "Met them" } });
  });
});
