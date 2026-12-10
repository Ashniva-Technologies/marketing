/** Offline (physical_store) sales to Google, against a mocked fetch: gclid when known, else hashed user identifiers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoogleAdsConnector } from "./google";
import { storeIdentifiers } from "./google/data-manager";
import type { ConversionPayload } from "./types";

type Call = { url: string; body: unknown };
let calls: Call[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL | string, init: RequestInit) => {
      calls.push({ url: String(url), body: init.body ? JSON.parse(init.body as string) : null });
      const body = String(url).includes("datamanager") ? { requestId: "req-1" } : { results: [{}] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const google = new GoogleAdsConnector({ clientId: "a", clientSecret: "b", apiVersion: "v25", developerToken: "dev" } as ConstructorParameters<typeof GoogleAdsConnector>[0]);
const sale = (patch: Partial<ConversionPayload> = {}): ConversionPayload => ({
  event_name: "Purchase",
  event_time: 1_765_000_000,
  event_id: "offline:B-1",
  action_source: "physical_store",
  user_data: { em: ["e".repeat(64)], ph: ["p".repeat(64)] },
  custom_data: { value: 1500, currency: "INR" },
  ...patch,
});

describe("store sales on the Data Manager API", () => {
  it("goes on hashed email / phone with encoding HEX and eventSource IN_STORE when there is no gclid", async () => {
    const r = await google.sendConversions({ accessToken: "t" }, "123:456", [sale()]);
    expect(r.received).toBe(1);
    const body = calls[0]!.body as { encoding: string; events: Record<string, unknown>[] };
    expect(body.encoding).toBe("HEX");
    expect(body.events[0]).toEqual({
      userData: { userIdentifiers: [{ emailAddress: "e".repeat(64) }, { phoneNumber: "p".repeat(64) }] },
      transactionId: "offline:B-1",
      eventTimestamp: new Date(1_765_000_000_000).toISOString(),
      conversionValue: 1500,
      currency: "INR",
      eventSource: "IN_STORE",
    });
  });
  it("uses the gclid alone when there is one, and sends no customer data", async () => {
    await google.sendConversions({ accessToken: "t" }, "123:456", [sale({ gclid: "Cj0" })]);
    const body = calls[0]!.body as { encoding?: string; events: Record<string, unknown>[] };
    expect(body.encoding).toBeUndefined();
    expect(body.events[0]).toMatchObject({ adIdentifiers: { gclid: "Cj0" }, eventSource: "IN_STORE" });
    expect(body.events[0]).not.toHaveProperty("userData");
  });
  it("never attaches user data to lead or website events", () => {
    expect(storeIdentifiers(sale({ action_source: "system_generated" }))).toEqual([]);
    expect(storeIdentifiers(sale({ action_source: "website" }))).toEqual([]);
  });
});

describe("store sales on the legacy Google Ads API", () => {
  it("sends user identifiers on the click conversion", async () => {
    vi.spyOn(google as unknown as { ads: (...a: unknown[]) => Promise<unknown> }, "ads").mockImplementation(async (_path: unknown, _auth: unknown, opts: unknown) => {
      calls.push({ url: String(_path), body: (opts as { body: unknown }).body });
      return { results: [{}] };
    });
    await google.sendConversions({ accessToken: "t" }, "123:456", [sale()], null, { api: "GOOGLE_ADS", consentGranted: true });
    const body = calls[0]!.body as { conversions: Record<string, unknown>[] };
    expect(calls[0]!.url).toBe("/customers/123:uploadClickConversions");
    expect(body.conversions[0]).toMatchObject({
      userIdentifiers: [{ hashedEmail: "e".repeat(64), userIdentifierSource: "FIRST_PARTY" }, { hashedPhoneNumber: "p".repeat(64), userIdentifierSource: "FIRST_PARTY" }],
      orderId: "offline:B-1",
      conversionValue: 1500,
      consent: { adUserData: "GRANTED" },
    });
    expect(body.conversions[0]).not.toHaveProperty("gclid");
  });
});
