/** Google offline conversions and Customer Match through the Data Manager API, against a mocked fetch: the exact requests Google gets. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoConnector, setDemoRequestStatus } from "./demo";
import { ConnectorError } from "./errors";
import { GoogleAdsConnector } from "./google";
import { DATA_MANAGER_MEMBER_BATCH, mapDataManagerError, parseRequestStatus } from "./google/data-manager";
import type { ConversionPayload } from "./types";

type Call = { url: URL; method: string; headers: Record<string, string>; body: string | undefined };
let calls: Call[] = [];
let replies: { status: number; body: unknown }[] = [];

beforeEach(() => {
  calls = [];
  replies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL | string, init: RequestInit) => {
      calls.push({ url: new URL(String(url)), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body as string | undefined });
      const r = replies.shift() ?? { status: 200, body: { requestId: "req-1" } };
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const auth = { accessToken: "tok" };
const json = (c: Call) => JSON.parse(c.body ?? "null");
const google = new GoogleAdsConnector({ clientId: "a", clientSecret: "b", apiVersion: "v25" });

const event = (patch: Partial<ConversionPayload> = {}): ConversionPayload => ({
  event_name: "Converted",
  event_time: 1_765_000_000,
  event_id: "lead1-WON",
  action_source: "system_generated",
  gclid: "Cj0",
  user_data: {},
  custom_data: { event_source: "crm", lead_event_source: "x" },
  ...patch,
});

describe("Data Manager offline conversions", () => {
  it("is the default: one events:ingest with the destination, gclid, transaction id and value", async () => {
    const r = await google.sendConversions(auth, "1234567890:987:999", [event({ custom_data: { event_source: "crm", value: 2500, currency: "INR" } })]);
    expect(r).toEqual({ received: 1, response: { api: "DATA_MANAGER", requestIds: ["req-1"] } });
    expect(calls).toHaveLength(1);
    const [c] = calls;
    expect(c!.method).toBe("POST");
    expect(c!.url.href).toBe("https://datamanager.googleapis.com/v1/events:ingest");
    expect(c!.headers.Authorization).toBe("Bearer tok");
    expect(c!.headers).not.toHaveProperty("developer-token");
    expect(json(c!)).toEqual({
      destinations: [
        {
          operatingAccount: { accountType: "GOOGLE_ADS", accountId: "1234567890" },
          loginAccount: { accountType: "GOOGLE_ADS", accountId: "999" },
          productDestinationId: "987",
        },
      ],
      events: [
        {
          adIdentifiers: { gclid: "Cj0" },
          transactionId: "lead1-WON",
          eventTimestamp: new Date(1_765_000_000_000).toISOString(),
          conversionValue: 2500,
          currency: "INR",
        },
      ],
      validateOnly: false,
    });
  });

  it("claims consent only when the business confirmed it; the login account is the account itself without a manager", async () => {
    await google.sendConversions(auth, "1234567890:987", [event()], null, { consentGranted: true });
    const body = json(calls[0]!);
    expect(body.consent).toEqual({ adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" });
    expect(body.destinations[0].loginAccount).toEqual({ accountType: "GOOGLE_ADS", accountId: "1234567890" });
    expect(body.events[0]).not.toHaveProperty("conversionValue");
    calls = [];
    await google.sendConversions(auth, "1234567890:987", [event()], null, { consentGranted: false });
    expect(json(calls[0]!)).not.toHaveProperty("consent");
  });

  it("restates a late value with the same transaction id: an adjustment, never a second conversion", async () => {
    const r = await google.sendConversions(auth, "1234567890:987:999", [
      event({ event_id: "lead1-WON-v", adjust_order_id: "lead1-WON", custom_data: { event_source: "crm", value: 3000, currency: "INR" } }),
    ]);
    expect(r.received).toBe(1);
    expect(r.response).toMatchObject({ adjustment: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.pathname).toBe("/v1/events:ingest");
    expect(json(calls[0]!).events[0]).toMatchObject({ transactionId: "lead1-WON", conversionValue: 3000, currency: "INR", adIdentifiers: { gclid: "Cj0" } });
  });

  it("sends nothing without a click id", async () => {
    expect(await google.sendConversions(auth, "1:2", [event({ gclid: undefined })])).toEqual({ received: 0, response: { skipped: "no click id" } });
    expect(calls).toHaveLength(0);
  });

  it("takes back a predicted conversion: a restatement to 0 on Data Manager (no retractions there), a RETRACTION on the legacy API", async () => {
    const retraction = event({ event_id: "lead1-WON-x", adjust_order_id: "lead1-WON", retract: true, custom_data: { event_source: "crm", value: 0, currency: "INR" } });
    await google.sendConversions(auth, "1234567890:987", [retraction]);
    expect(calls[0]!.url.pathname).toBe("/v1/events:ingest");
    expect(json(calls[0]!).events[0]).toMatchObject({ transactionId: "lead1-WON", conversionValue: 0, currency: "INR" });

    calls = [];
    replies.push({ status: 200, body: { results: [{}] } });
    const r = await google.sendConversions(auth, "1234567890:987", [retraction], null, { api: "GOOGLE_ADS" });
    expect(r.received).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.pathname).toMatch(/\/customers\/1234567890:uploadConversionAdjustments$/);
    const adj = json(calls[0]!).conversionAdjustments[0];
    expect(adj).toMatchObject({ adjustmentType: "RETRACTION", orderId: "lead1-WON", conversionAction: "customers/1234567890/conversionActions/987" });
    expect(adj).not.toHaveProperty("restatementValue");
    expect(adj.adjustmentDateTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  });
});

describe("Data Manager Customer Match", () => {
  const account = { externalId: "1234567890", meta: { loginCustomerId: "999" } };

  it("ingests hashed members with the Customer Match terms, HEX encoding and confirmed consent", async () => {
    const r = await google.addAudienceMembers(auth, account, "555", [{ email: "he", phone: "hp" }, { email: null, phone: null }], { consentGranted: true });
    expect(r).toEqual({ received: 1, response: { api: "DATA_MANAGER", members: 1, requestIds: ["req-1"] } });
    expect(calls[0]!.url.href).toBe("https://datamanager.googleapis.com/v1/audienceMembers:ingest");
    expect(json(calls[0]!)).toEqual({
      destinations: [
        { operatingAccount: { accountType: "GOOGLE_ADS", accountId: "1234567890" }, loginAccount: { accountType: "GOOGLE_ADS", accountId: "999" }, productDestinationId: "555" },
      ],
      audienceMembers: [{ userData: { userIdentifiers: [{ emailAddress: "he" }, { phoneNumber: "hp" }] } }],
      encoding: "HEX",
      termsOfService: { customerMatchTermsOfServiceStatus: "ACCEPTED" },
      consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
      validateOnly: false,
    });
  });

  it("removes with audienceMembers:remove, in batches of 10,000, with no consent claimed", async () => {
    const members = Array.from({ length: DATA_MANAGER_MEMBER_BATCH + 1 }, (_, i) => ({ email: `e${i}` }));
    expect((await google.removeAudienceMembers(auth, account, "555", members)).received).toBe(DATA_MANAGER_MEMBER_BATCH + 1);
    expect(calls.map((c) => c.url.pathname)).toEqual(["/v1/audienceMembers:remove", "/v1/audienceMembers:remove"]);
    const [b1, b2] = calls.map(json);
    expect(b1.audienceMembers).toHaveLength(DATA_MANAGER_MEMBER_BATCH);
    expect(b2.audienceMembers).toEqual([{ userData: { userIdentifiers: [{ emailAddress: `e${DATA_MANAGER_MEMBER_BATCH}` }] } }]);
    expect(b1).not.toHaveProperty("consent");
    expect(b1).not.toHaveProperty("termsOfService");
    expect(b1.encoding).toBe("HEX");
  });
});

describe("Data Manager errors", () => {
  const rpc = (code: number, status: string, message: string, details: unknown[] = []) => ({ error: { code, status, message, details } });

  it("names the field Google rejected (fast fail: nothing in the request was taken)", async () => {
    replies.push({
      status: 400,
      body: rpc(400, "INVALID_ARGUMENT", "Request contains an invalid argument.", [
        { "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations: [{ field: "events[0].currency", description: "Invalid currency code.", reason: "INVALID_CURRENCY_CODE" }] },
      ]),
    });
    const err = await google.sendConversions(auth, "1:2", [event()]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConnectorError);
    expect(err).toMatchObject({ code: "INVALID_REQUEST", message: "Google rejected the upload: Invalid currency code. (events[0].currency)" });
    expect((err as ConnectorError).retryable).toBe(false);
  });

  it("maps a missing scope, a disabled API and refused access to PERMISSION_DENIED (sending pauses at once)", () => {
    const scope = mapDataManagerError(403, rpc(403, "PERMISSION_DENIED", "Request had insufficient authentication scopes.", [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }]));
    expect(scope.code).toBe("PERMISSION_DENIED");
    expect(scope.message).toMatch(/Allow Data Manager access/);
    const disabled = mapDataManagerError(403, rpc(403, "PERMISSION_DENIED", "Data Manager API has not been used", [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "SERVICE_DISABLED" }]));
    expect(disabled.message).toMatch(/isn't enabled/);
    expect(mapDataManagerError(403, rpc(403, "PERMISSION_DENIED", "The caller does not have permission")).code).toBe("PERMISSION_DENIED");
  });

  it("retries quota and server errors, and asks to reconnect on UNAUTHENTICATED", () => {
    expect(mapDataManagerError(429, rpc(429, "RESOURCE_EXHAUSTED", "Quota exceeded")).retryable).toBe(true);
    expect(mapDataManagerError(503, rpc(503, "UNAVAILABLE", "Try again")).retryable).toBe(true);
    expect(mapDataManagerError(401, rpc(401, "UNAUTHENTICATED", "Invalid credentials")).code).toBe("AUTH_EXPIRED");
  });

  it("legacy API: CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE says to switch to Data Manager, and stops sending", async () => {
    replies.push({
      status: 403,
      body: { error: { code: 403, status: "PERMISSION_DENIED", message: "The caller does not have permission", details: [{ errors: [{ errorCode: { notAllowlistedError: "CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE" }, message: "Customer is not allowlisted." }] }] } },
    });
    const err = await google.sendConversions(auth, "1:2", [event()], null, { api: "GOOGLE_ADS" }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "PERMISSION_DENIED" });
    expect((err as Error).message).toMatch(/Switch to the Data Manager API/);
  });
});

describe("Google sign-in", () => {
  it("asks for the Data Manager scope only when the feature is turned on, keeping earlier grants", () => {
    const plain = new URL(google.getAuthUrl({ state: "s", redirectUri: "https://x/cb" }));
    expect(plain.searchParams.get("scope")).not.toContain("datamanager");
    const withDm = new URL(google.getAuthUrl({ state: "s", redirectUri: "https://x/cb", features: ["data_manager"] }));
    expect(withDm.searchParams.get("scope")!.split(" ")).toEqual(expect.arrayContaining(["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/datamanager"]));
    expect(withDm.searchParams.get("include_granted_scopes")).toBe("true");
  });
});

describe("Data Manager request status", () => {
  const dest = { operatingAccount: { accountType: "GOOGLE_ADS", accountId: "123" }, productDestinationId: "987" };

  it("asks requestStatus:retrieve with the request id (GET, no body) and reads a success", async () => {
    replies.push({ status: 200, body: { requestStatusPerDestination: [{ destination: dest, requestStatus: "SUCCESS", eventsIngestionStatus: { recordCount: "1" } }] } });
    expect(await google.retrieveRequestStatus(auth, "req-42")).toEqual({ state: "SUCCESS", recordCount: 1, failedCount: 0, errors: [], warnings: [], rejectedRecords: [] });
    const [c] = calls;
    expect(c!.method).toBe("GET");
    expect(c!.url.origin + c!.url.pathname).toBe("https://datamanager.googleapis.com/v1/requestStatus:retrieve");
    expect(c!.url.searchParams.get("requestId")).toBe("req-42");
    expect(c!.body).toBeUndefined();
    expect(c!.headers.Authorization).toBe("Bearer tok");
  });

  it("counts rejected records once each, with the reasons, most first, and keeps warnings apart", () => {
    const r = parseRequestStatus({
      requestStatusPerDestination: [
        {
          destination: dest,
          requestStatus: "PARTIAL_SUCCESS",
          audienceMembersIngestionStatus: { recordCount: "10", userIdentifierCount: "12" },
          errorInfo: {
            errorCounts: [
              { reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT", recordCount: "1", recordIndices: ["4"] },
              { reason: "PROCESSING_ERROR_REASON_HASHING", recordCount: "2", recordIndices: ["4", "7"] },
            ],
          },
          warningInfo: { warningCounts: [{ reason: "PROCESSING_WARNING_REASON_INTERNAL_ERROR", recordCount: "3", recordIndices: ["0", "1", "2"] }] },
        },
      ],
    });
    expect(r).toEqual({
      state: "PARTIAL_SUCCESS",
      recordCount: 10,
      failedCount: 2,
      errors: [
        { reason: "PROCESSING_ERROR_REASON_HASHING", recordCount: 2 },
        { reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT", recordCount: 1 },
      ],
      warnings: [{ reason: "PROCESSING_WARNING_REASON_INTERNAL_ERROR", recordCount: 3 }],
      // Positions in the request's audienceMembers list, each with the first reason given.
      rejectedRecords: [
        { index: 4, reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT" },
        { index: 7, reason: "PROCESSING_ERROR_REASON_HASHING" },
      ],
    });
  });

  it("reads the indices whether Google sends them as numbers or strings, and gives none when it sent a count only", () => {
    const withIndices = parseRequestStatus({
      requestStatusPerDestination: [{ requestStatus: "PARTIAL_SUCCESS", audienceMembersIngestionStatus: { recordCount: "3" }, errorInfo: { errorCounts: [{ reason: "R1", recordCount: 2, recordIndices: [2, "0"] }] } }],
    });
    expect(withIndices.rejectedRecords).toEqual([{ index: 0, reason: "R1" }, { index: 2, reason: "R1" }]);
    const countOnly = parseRequestStatus({
      requestStatusPerDestination: [{ requestStatus: "PARTIAL_SUCCESS", audienceMembersIngestionStatus: { recordCount: "3" }, errorInfo: { errorCounts: [{ reason: "R1", recordCount: "2" }] } }],
    });
    expect(countOnly).toMatchObject({ failedCount: 2, rejectedRecords: null });
    // Some indices but fewer than the count: not trusted.
    const partial = parseRequestStatus({
      requestStatusPerDestination: [{ requestStatus: "PARTIAL_SUCCESS", errorInfo: { errorCounts: [{ reason: "R1", recordCount: "2", recordIndices: ["1"] }] } }],
    });
    expect(partial.rejectedRecords).toBeNull();
    expect(parseRequestStatus({ requestStatusPerDestination: [{ requestStatus: "SUCCESS" }] }).rejectedRecords).toEqual([]);
  });

  it("treats FAILED as every record rejected, PROCESSING as not done, and anything unknown as not done either", () => {
    const failed = parseRequestStatus({
      requestStatusPerDestination: [{ requestStatus: "FAILED", eventsIngestionStatus: { recordCount: "3" }, errorInfo: { errorCounts: [{ reason: "PROCESSING_ERROR_REASON_INVALID_GCLID", recordCount: "1" }] } }],
    });
    expect(failed).toMatchObject({ state: "FAILED", recordCount: 3, failedCount: 3 });
    expect(parseRequestStatus({ requestStatusPerDestination: [{ requestStatus: "PROCESSING" }, { requestStatus: "SUCCESS" }] })).toMatchObject({ state: "PROCESSING", recordCount: null });
    expect(parseRequestStatus({ requestStatusPerDestination: [{ requestStatus: "SUCCESS" }, { requestStatus: "FAILED" }] }).state).toBe("PARTIAL_SUCCESS");
    expect(parseRequestStatus({ requestStatusPerDestination: [{ requestStatus: "REQUEST_STATUS_UNKNOWN" }] }).state).toBe("UNKNOWN");
    expect(parseRequestStatus({}).state).toBe("UNKNOWN");
  });

  it("answers NOT_FOUND for a request id Google doesn't know (or no longer keeps), and maps other errors", async () => {
    replies.push({ status: 404, body: { error: { code: 404, status: "NOT_FOUND", message: "Request not found." } } });
    expect(await google.retrieveRequestStatus(auth, "gone")).toMatchObject({ state: "NOT_FOUND", recordCount: null, failedCount: 0 });
    replies.push({ status: 400, body: { error: { code: 400, status: "INVALID_ARGUMENT", message: "Bad id." } } });
    await expect(google.retrieveRequestStatus(auth, "bad")).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    replies.push({ status: 403, body: { error: { code: 403, status: "PERMISSION_DENIED", message: "The caller does not have permission" } } });
    await expect(google.retrieveRequestStatus(auth, "other-login")).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
  });
});

describe("demo connector", () => {
  afterEach(() => setDemoRequestStatus(null));

  it("echoes the Google upload API without any request", async () => {
    const demo = new DemoConnector("GOOGLE");
    expect((await demo.sendConversions(auth, "1:2", [event()], null, { api: "GOOGLE_ADS" })).response).toMatchObject({ simulated: true, api: "GOOGLE_ADS" });
    expect((await demo.sendConversions(auth, "1:2", [event()], null, { api: "GOOGLE_ADS" })).response).not.toHaveProperty("requestIds");
    expect((await demo.addAudienceMembers(auth, {}, "1", [{ email: "a" }])).response).toMatchObject({ simulated: true, api: "DATA_MANAGER", requestIds: [expect.stringMatching(/^sample-1-/)] });
    expect(calls).toHaveLength(0);
  });

  it("confirms sample requests unless told otherwise", async () => {
    const demo = new DemoConnector("GOOGLE");
    const { response } = await demo.addAudienceMembers(auth, {}, "1", [{ email: "a" }, { email: "b" }]);
    const [id] = response.requestIds as string[];
    expect(await demo.retrieveRequestStatus(auth, id!)).toEqual({ state: "SUCCESS", recordCount: 2, failedCount: 0, errors: [], warnings: [] });
    setDemoRequestStatus((_id, records) => ({ state: "FAILED", recordCount: records, failedCount: records, errors: [{ reason: "PROCESSING_ERROR_REASON_HASHING", recordCount: records }], warnings: [] }));
    expect(await demo.retrieveRequestStatus(auth, id!)).toMatchObject({ state: "FAILED", failedCount: 2 });
    expect(calls).toHaveLength(0);
  });
});
