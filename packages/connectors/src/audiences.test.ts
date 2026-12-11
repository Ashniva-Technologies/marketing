/** Customer lists and Google value restatements, against a mocked fetch: the exact requests each platform gets. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoConnector } from "./demo";
import { GoogleAdsConnector } from "./google";
import { MetaConnector } from "./meta";
import { META_AUDIENCE_BATCH } from "./meta/audiences";

type Call = { url: URL; method: string; body: string | undefined };
let calls: Call[] = [];
let replies: unknown[] = [];

beforeEach(() => {
  calls = [];
  replies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL | string, init: RequestInit) => {
      calls.push({ url: new URL(String(url)), method: init.method ?? "GET", body: init.body as string | undefined });
      return new Response(JSON.stringify(replies.shift() ?? {}), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const auth = { accessToken: "tok" };
const form = (c: Call) => new URLSearchParams(c.body);
const json = (c: Call) => JSON.parse(c.body ?? "null");

describe("Meta custom audiences", () => {
  const meta = new MetaConnector({ appId: "a", appSecret: "b", apiVersion: "v26.0" });

  it("creates a customer-list audience on the ad account", async () => {
    replies.push({ id: "238000001" });
    expect(await meta.createCustomerAudience(auth, { externalId: "1234" }, { name: "Won customers", description: "Leads marked won." })).toEqual({ id: "238000001" });
    const [c] = calls;
    expect(c!.method).toBe("POST");
    expect(c!.url.href).toBe("https://graph.facebook.com/v26.0/act_1234/customaudiences");
    expect(Object.fromEntries(form(c!))).toMatchObject({ name: "Won customers", subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY", access_token: "tok" });
  });

  it("adds hashed members in 10,000-row batches of one session, and removes with DELETE", async () => {
    const members = Array.from({ length: META_AUDIENCE_BATCH + 1 }, (_, i) => ({ email: `e${i}`, phone: i % 2 ? `p${i}` : null }));
    replies.push({ num_received: META_AUDIENCE_BATCH }, { num_received: 1 });
    expect((await meta.addAudienceMembers(auth, { externalId: "1234" }, "238000001", members)).received).toBe(META_AUDIENCE_BATCH + 1);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.method === "POST" && c.url.pathname === "/v26.0/238000001/users")).toBe(true);
    const [p1, p2] = calls.map((c) => JSON.parse(form(c).get("payload")!));
    const [s1, s2] = calls.map((c) => JSON.parse(form(c).get("session")!));
    expect(p1.schema).toEqual(["EMAIL", "PHONE"]);
    expect(p1.data).toHaveLength(META_AUDIENCE_BATCH);
    expect(p1.data[0]).toEqual(["e0", ""]);
    expect(p2.data).toEqual([[`e${META_AUDIENCE_BATCH}`, ""]]);
    expect(s1).toMatchObject({ batch_seq: 1, last_batch_flag: false, estimated_num_total: META_AUDIENCE_BATCH + 1 });
    expect(s2).toMatchObject({ session_id: s1.session_id, batch_seq: 2, last_batch_flag: true });

    calls = [];
    await meta.removeAudienceMembers(auth, { externalId: "1234" }, "238000001", [{ email: "e1" }]);
    expect(calls[0]!.method).toBe("DELETE");
    expect(JSON.parse(form(calls[0]!).get("payload")!).data).toEqual([["e1", ""]]);
  });
});

describe("Google Customer Match", () => {
  const google = new GoogleAdsConnector({ clientId: "a", clientSecret: "b", apiVersion: "v25" });
  const account = { externalId: "1234567890", meta: { loginCustomerId: "999" } };

  it("creates a CRM-based user list", async () => {
    replies.push({ results: [{ resourceName: "customers/1234567890/userLists/555" }] });
    expect(await google.createCustomerAudience(auth, account, { name: "Won customers" })).toEqual({ id: "555" });
    const [c] = calls;
    expect(c!.url.href).toBe("https://googleads.googleapis.com/v25/customers/1234567890/userLists:mutate");
    expect(json(c!).operations[0].create).toMatchObject({ name: "Won customers", membershipLifeSpan: 540, crmBasedUserList: { uploadKeyType: "CONTACT_INFO", dataSourceType: "FIRST_PARTY" } });
  });

  it("legacy API: uploads through an offline user data job: create, add operations, run", async () => {
    replies.push({ resourceName: "customers/1234567890/offlineUserDataJobs/77" }, {}, { name: "operations/1" });
    const r = await google.addAudienceMembers(auth, account, "555", [{ email: "he", phone: "hp" }, { email: null, phone: null }], { api: "GOOGLE_ADS", consentGranted: true });
    expect(r.received).toBe(1);
    expect(calls.map((c) => c.url.pathname)).toEqual([
      "/v25/customers/1234567890/offlineUserDataJobs:create",
      "/v25/customers/1234567890/offlineUserDataJobs/77:addOperations",
      "/v25/customers/1234567890/offlineUserDataJobs/77:run",
    ]);
    expect(json(calls[0]!).job).toMatchObject({
      type: "CUSTOMER_MATCH_USER_LIST",
      customerMatchUserListMetadata: { userList: "customers/1234567890/userLists/555", consent: { adUserData: "GRANTED", adPersonalization: "GRANTED" } },
    });
    expect(json(calls[1]!)).toEqual({ enablePartialFailure: true, operations: [{ create: { userIdentifiers: [{ hashedEmail: "he" }, { hashedPhoneNumber: "hp" }] } }] });

    calls = [];
    replies.push({ resourceName: "customers/1234567890/offlineUserDataJobs/78" }, {}, {});
    await google.removeAudienceMembers(auth, account, "555", [{ email: "he" }], { api: "GOOGLE_ADS" });
    expect(json(calls[0]!).job.customerMatchUserListMetadata).not.toHaveProperty("consent");
    expect(json(calls[1]!).operations).toEqual([{ remove: { userIdentifiers: [{ hashedEmail: "he" }] } }]);
  });

  it("legacy API: restates a late value as a conversion adjustment, never as a second conversion", async () => {
    replies.push({ results: [{}] });
    const r = await google.sendConversions(auth, "1234567890:987:999", [
      {
        event_name: "Converted",
        event_time: 1_765_000_000,
        event_id: "lead1-WON-v",
        adjust_order_id: "lead1-WON",
        action_source: "system_generated",
        gclid: "Cj0",
        user_data: {},
        custom_data: { event_source: "crm", lead_event_source: "x", value: 2500, currency: "INR" },
      },
    ], null, { api: "GOOGLE_ADS" });
    expect(r.received).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.pathname).toBe("/v25/customers/1234567890:uploadConversionAdjustments");
    const body = json(calls[0]!);
    expect(body.partialFailure).toBe(true);
    expect(body.conversionAdjustments[0]).toMatchObject({
      conversionAction: "customers/1234567890/conversionActions/987",
      adjustmentType: "RESTATEMENT",
      orderId: "lead1-WON",
      restatementValue: { adjustedValue: 2500, currencyCode: "INR" },
    });
    expect(body.conversionAdjustments[0]).not.toHaveProperty("gclidDateTimePair");
    expect(body.conversionAdjustments[0].adjustmentDateTime).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\+00:00$/);
  });
});

describe("demo connector", () => {
  it("simulates customer lists without any request", async () => {
    const demo = new DemoConnector("META");
    const { id } = await demo.createCustomerAudience(auth, { externalId: "1" }, { name: "x" });
    expect(id).toMatch(/^\d+$/);
    expect((await demo.addAudienceMembers(auth, {}, id, [{ email: "a" }, {}])).received).toBe(1);
    expect(calls).toHaveLength(0);
  });
});
