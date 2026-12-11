/**
 * Ad / ad group pause and resume, and geo holdout location exclusions, on Meta and Google against a mocked
 * fetch: the exact requests each platform gets, the saved state, and the exact restore at the end.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoConnector, demoEntityStatus, demoExclusions } from "./demo";
import { ConnectorError } from "./errors";
import { GoogleAdsConnector } from "./google";
import { MetaConnector } from "./meta";

type Call = { url: URL; method: string; body: string | undefined };
let calls: Call[] = [];
/** Replies matched by a substring of "METHOD path?query"; unmatched calls get {}. */
let routes: [string, unknown][] = [];

beforeEach(() => {
  calls = [];
  routes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL | string, init: RequestInit = {}) => {
      const u = new URL(String(url));
      const call = { url: u, method: init.method ?? "GET", body: init.body as string | undefined };
      calls.push(call);
      const key = `${call.method} ${u.pathname}${u.search} ${call.body ?? ""}`;
      const hit = routes.find(([k]) => key.includes(k));
      return new Response(JSON.stringify(hit ? hit[1] : {}), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const auth = { accessToken: "tok" };
const form = (c: Call) => Object.fromEntries(new URLSearchParams(c.body ?? ""));
const json = (c: Call) => JSON.parse(c.body ?? "null");
const posts = () => calls.filter((c) => c.method === "POST");

const meta = new MetaConnector({ apiVersion: "v26.0", appId: "a", appSecret: "b" });
const google = new GoogleAdsConnector({ clientId: "a", clientSecret: "b", apiVersion: "v25" });
const gAccount = { externalId: "1234567890", meta: { loginCustomerId: "999" } };

describe("ad and ad group status", () => {
  it("Meta posts status to the ad and the ad set", async () => {
    await meta.setAdStatus(auth, {}, { externalId: "ad1" }, "PAUSED");
    await meta.setAdGroupStatus(auth, {}, { externalId: "set1" }, "ACTIVE");
    expect(calls.map((c) => [c.method, c.url.pathname, form(c).status])).toEqual([
      ["POST", "/v26.0/ad1", "PAUSED"],
      ["POST", "/v26.0/set1", "ACTIVE"],
    ]);
  });

  it("Google updates ad_group_ad and ad_group status with an update mask", async () => {
    await google.setAdStatus(auth, gAccount, { externalId: "55~77" }, "PAUSED");
    await google.setAdGroupStatus(auth, gAccount, { externalId: "55" }, "ACTIVE");
    expect(calls[0]!.url.pathname).toBe("/v25/customers/1234567890/adGroupAds:mutate");
    expect(json(calls[0]!)).toEqual({ operations: [{ update: { resourceName: "customers/1234567890/adGroupAds/55~77", status: "PAUSED" }, updateMask: "status" }] });
    expect(calls[1]!.url.pathname).toBe("/v25/customers/1234567890/adGroups:mutate");
    expect(json(calls[1]!).operations[0].update).toEqual({ resourceName: "customers/1234567890/adGroups/55", status: "ENABLED" });
    await expect(google.setAdStatus(auth, gAccount, { externalId: "77" }, "PAUSED")).rejects.toBeInstanceOf(ConnectorError);
  });

  it("the demo connector keeps the status locally", async () => {
    const demo = new DemoConnector("META");
    await demo.setAdStatus(auth, { externalId: "x" }, { externalId: "demo-ad" }, "PAUSED");
    expect(demoEntityStatus.get("demo-ad")).toBe("PAUSED");
    expect(calls).toHaveLength(0);
    await expect(new DemoConnector("QUORA").setAdStatus(auth, { externalId: "x" }, { externalId: "q" }, "PAUSED")).rejects.toThrow(/read-only/);
  });
});

describe("Meta location exclusions", () => {
  const original = { geo_locations: { countries: ["IN"] }, age_min: 25, excluded_geo_locations: { cities: [{ key: "111" }] } };

  it("adds the region keys to every ad set, keeps what was there, and restores the original targeting exactly", async () => {
    routes = [
      ["GET /v26.0/c1?", { name: "C", smart_promotion_type: "GUIDED_CREATION" }],
      ["GET /v26.0/c1/adsets", { data: [{ id: "s1", targeting: original }, { id: "s2", targeting: { geo_locations: { countries: ["IN"] } } }] }],
      // Two "Punjab"s: the one in a targeted country wins.
      ["GET /v26.0/search", { data: [{ key: "PK1", name: "Punjab", type: "region", country_code: "PK" }, { key: "1739", name: "Punjab", type: "region", country_code: "IN" }] }],
    ];
    const saved = await meta.setCampaignLocationExclusions(auth, { externalId: "act" }, { externalId: "c1" }, { level: "state", names: ["Punjab"] });
    const search = calls.find((c) => c.url.pathname.endsWith("/search"))!;
    expect(Object.fromEntries(search.url.searchParams)).toMatchObject({ type: "adgeolocation", q: "Punjab", location_types: '["region"]' });
    const updates = posts();
    expect(updates.map((c) => c.url.pathname)).toEqual(["/v26.0/s1", "/v26.0/s2"]);
    expect(JSON.parse(form(updates[0]!).targeting!)).toEqual({ ...original, excluded_geo_locations: { cities: [{ key: "111" }], regions: [{ key: "1739" }] } });
    expect(JSON.parse(form(updates[1]!).targeting!).excluded_geo_locations).toEqual({ regions: [{ key: "1739" }] });
    expect(saved).toEqual({ kind: "meta_adset_targeting", adSets: [{ id: "s1", targeting: original }, { id: "s2", targeting: { geo_locations: { countries: ["IN"] } } }] });

    calls = [];
    await meta.setCampaignLocationExclusions(auth, { externalId: "act" }, { externalId: "c1" }, null, saved as Record<string, unknown>);
    expect(posts().map((c) => [c.url.pathname, JSON.parse(form(c).targeting!)])).toEqual([
      ["/v26.0/s1", original],
      ["/v26.0/s2", { geo_locations: { countries: ["IN"] } }],
    ]);
  });

  it("excludes countries by code without a search", async () => {
    routes = [["GET /v26.0/c1/adsets", { data: [{ id: "s1", targeting: { geo_locations: { countries: ["IN", "AE"] } } }] }]];
    await meta.setCampaignLocationExclusions(auth, { externalId: "act" }, { externalId: "c1" }, { level: "country", names: ["United Arab Emirates"] });
    expect(calls.some((c) => c.url.pathname.endsWith("/search"))).toBe(false);
    expect(JSON.parse(form(posts()[0]!).targeting!).excluded_geo_locations).toEqual({ countries: ["AE"] });
  });

  it("refuses Advantage+ shopping campaigns and unknown places with the reason, changing nothing", async () => {
    routes = [["GET /v26.0/c1?", { smart_promotion_type: "AUTOMATED_SHOPPING_ADS" }]];
    const asc = meta.setCampaignLocationExclusions(auth, { externalId: "act" }, { externalId: "c1" }, { level: "state", names: ["Goa"] });
    await expect(asc).rejects.toMatchObject({ code: "UNSUPPORTED", message: expect.stringMatching(/Advantage\+ shopping/) });
    routes = [
      ["GET /v26.0/c1/adsets", { data: [{ id: "s1", targeting: { geo_locations: { countries: ["IN"] } } }] }],
      ["GET /v26.0/search", { data: [{ key: "9", name: "Goa Velha", type: "city", country_code: "IN" }] }],
    ];
    await expect(meta.setCampaignLocationExclusions(auth, { externalId: "act" }, { externalId: "c1" }, { level: "city", names: ["Atlantis"] })).rejects.toMatchObject({ code: "UNSUPPORTED", message: expect.stringMatching(/no city called "Atlantis"/) });
    expect(posts()).toHaveLength(0);
  });

  it("refuses to guess when the original targeting wasn't saved", async () => {
    await expect(meta.setCampaignLocationExclusions(auth, { externalId: "act" }, { externalId: "c1" }, null, null)).rejects.toThrow(/wasn't saved/);
  });
});

describe("Google location exclusions", () => {
  const suggest = {
    geoTargetConstantSuggestions: [
      { geoTargetConstant: { resourceName: "geoTargetConstants/21152", name: "Maharashtra", countryCode: "IN", targetType: "State", status: "ENABLED" } },
      { geoTargetConstant: { resourceName: "geoTargetConstants/21155", name: "Karnataka", countryCode: "IN", targetType: "State", status: "ENABLED" } },
    ],
  };

  it("adds negative LOCATION criteria (skipping the advertiser's own) and removes exactly those", async () => {
    routes = [
      ["advertising_channel_type", { results: [{ campaign: { id: "42", advertisingChannelType: "PERFORMANCE_MAX" } }] }],
      ["campaign_criterion.negative = TRUE", { results: [{ campaignCriterion: { location: { geoTargetConstant: "geoTargetConstants/21155" } } }] }],
      ["geoTargetConstants:suggest", suggest],
      ["campaignCriteria:mutate", { results: [{ resourceName: "customers/1234567890/campaignCriteria/42~900" }] }],
    ];
    const saved = await google.setCampaignLocationExclusions(auth, gAccount, { externalId: "42" }, { level: "state", names: ["Maharashtra", "Karnataka"] });
    const sug = calls.find((c) => c.url.pathname.endsWith("geoTargetConstants:suggest"))!;
    expect(sug.url.pathname).toBe("/v25/geoTargetConstants:suggest");
    expect(json(sug)).toEqual({ locale: "en", locationNames: { names: ["Maharashtra", "Karnataka"] } });
    const mutate = calls.find((c) => c.url.pathname.endsWith("campaignCriteria:mutate"))!;
    expect(mutate.url.pathname).toBe("/v25/customers/1234567890/campaignCriteria:mutate");
    expect(json(mutate)).toEqual({ operations: [{ create: { campaign: "customers/1234567890/campaigns/42", negative: true, location: { geoTargetConstant: "geoTargetConstants/21152" } } }] });
    expect(saved).toEqual({ kind: "google_campaign_criteria", criteria: ["customers/1234567890/campaignCriteria/42~900"] });

    calls = [];
    await google.setCampaignLocationExclusions(auth, gAccount, { externalId: "42" }, null, saved as Record<string, unknown>);
    expect(calls).toHaveLength(1);
    expect(json(calls[0]!)).toEqual({ operations: [{ remove: "customers/1234567890/campaignCriteria/42~900" }] });
  });

  it("falls back with the reason for Smart campaigns, and for places Google doesn't know", async () => {
    routes = [["advertising_channel_type", { results: [{ campaign: { id: "42", advertisingChannelType: "SMART" } }] }]];
    await expect(google.setCampaignLocationExclusions(auth, gAccount, { externalId: "42" }, { level: "city", names: ["Pune"] })).rejects.toMatchObject({ code: "UNSUPPORTED", message: expect.stringMatching(/Smart campaign/) });
    routes = [
      ["advertising_channel_type", { results: [{ campaign: { id: "42", advertisingChannelType: "SEARCH" } }] }],
      ["geoTargetConstants:suggest", suggest],
    ];
    await expect(google.setCampaignLocationExclusions(auth, gAccount, { externalId: "42" }, { level: "city", names: ["Maharashtra"] })).rejects.toMatchObject({ code: "UNSUPPORTED", message: expect.stringMatching(/no city called "Maharashtra"/) });
    expect(calls.some((c) => c.url.pathname.endsWith("campaignCriteria:mutate"))).toBe(false);
  });
});

describe("demo location exclusions", () => {
  it("returns what was there and restores exactly that", async () => {
    const demo = new DemoConnector("META");
    demoExclusions.set("dc", ["Goa"]);
    const saved = await demo.setCampaignLocationExclusions(auth, { externalId: "x" }, { externalId: "dc" }, { level: "state", names: ["Kerala"] });
    expect(demoExclusions.get("dc")).toEqual(["Goa", "Kerala"]);
    await demo.setCampaignLocationExclusions(auth, { externalId: "x" }, { externalId: "dc" }, null, saved as Record<string, unknown>);
    expect(demoExclusions.get("dc")).toEqual(["Goa"]);
  });
});
