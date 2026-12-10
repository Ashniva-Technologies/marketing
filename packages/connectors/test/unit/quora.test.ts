import { describe, expect, it } from "vitest";
import { QUORA_API, QuoraAdsConnector } from "../../src/quora";
import { ConnectorError } from "../../src/errors";
import { fail, hits, http, HttpResponse, onlyHit, server, useMswServer } from "../msw/server";
import { account, auth, queryOf, REDIRECT, STATE, STATUS_CODES } from "../msw/fixtures";

useMswServer();

const quora = () => new QuoraAdsConnector({ clientId: "q-client", clientSecret: "q-secret" });
const acct = account("777");

describe("Quora OAuth", () => {
  it("getAuthUrl asks for ads_read only", () => {
    const url = quora().getAuthUrl({ state: STATE, redirectUri: REDIRECT });
    expect(url.startsWith("https://www.quora.com/_/oauth/authorize?")).toBe(true);
    expect(queryOf(url)).toMatchObject({ client_id: "q-client", response_type: "code", redirect_uri: REDIRECT, scope: "ads_read", state: STATE });
  });

  it("exchangeCode posts the client credentials in a form", async () => {
    server.use(http.post("https://www.quora.com/_/oauth/token", () => HttpResponse.json({ access_token: "q-at", refresh_token: "q-rt", expires_in: 3600 })));
    const t = await quora().exchangeCode({ code: "abc", redirectUri: REDIRECT });
    expect(t).toMatchObject({ accessToken: "q-at", refreshToken: "q-rt" });
    expect(Object.fromEntries((await onlyHit({ host: "www.quora.com" })).form!)).toMatchObject({ grant_type: "authorization_code", code: "abc", client_id: "q-client", client_secret: "q-secret" });
  });
});

describe("Quora reporting", () => {
  it("lists accounts (GET /accounts/) across pages, with each account's currency and Pacific time", async () => {
    server.use(
      http.get(`${QUORA_API}/accounts/`, ({ request }) =>
        new URL(request.url).searchParams.get("after")
          ? HttpResponse.json({ data: [{ accountId: 2, accountName: "Two" }] })
          : HttpResponse.json({ data: [{ accountId: 1, accountName: "One" }], paging: { next: `${QUORA_API}/accounts/?after=1`, totalResults: 2 } }),
      ),
      http.get(`${QUORA_API}/accounts/:id`, ({ params }) => HttpResponse.json({ data: [{ accountCurrency: params.id === "2" ? "INR" : "USD" }] })),
    );
    const list = await quora().listAdAccounts(auth());
    expect(list.map((a) => [a.externalId, a.name, a.currency, a.timezone])).toEqual([
      ["1", "One", "USD", "America/Los_Angeles"],
      ["2", "Two", "INR", "America/Los_Angeles"],
    ]);
    expect(queryOf((await hits({ path: "/accounts/1" }))[0]!.url.toString())).toMatchObject({ fields: "accountCurrency" });
  });

  it("builds the structure from all-time reports per level, money in ten-thousandths", async () => {
    server.use(
      http.get(`${QUORA_API}/accounts/777`, ({ request }) => {
        const level = new URL(request.url).searchParams.get("level");
        if (level === "CAMPAIGN") return HttpResponse.json({ data: [{ campaignId: 10, campaignName: "C", status: "RUNNING", dailyBudget: 500000, lifetimeBudget: null }] });
        if (level === "AD_SET") return HttpResponse.json({ data: [{ campaignId: 10, adSetId: 20, adSetName: "S", status: "PAUSED", dailyBudget: 24500 }] });
        return HttpResponse.json({
          data: [
            { campaignId: 10, adSetId: 20, adId: 30, adName: "A", status: "RUNNING", landingURL: "https://shop.example/a" },
            { campaignId: 10, adSetId: 20, adId: 31, adName: "B", status: "DELETED" },
          ],
        });
      }),
    );
    const s = await quora().fetchStructure(auth(), acct);
    expect(s.campaigns).toEqual([expect.objectContaining({ externalId: "10", status: "ACTIVE", dailyBudget: 50, lifetimeBudget: null })]);
    expect(s.adGroups[0]).toMatchObject({ externalId: "20", campaignExternalId: "10", status: "PAUSED", dailyBudget: 2.45 });
    expect(s.ads.map((a) => [a.externalId, a.status, a.finalUrl])).toEqual([["30", "ACTIVE", "https://shop.example/a"], ["31", "REMOVED", null]]);
    const q = (await hits({ path: "/accounts/777" })).map((h) => queryOf(h.url.toString()));
    expect(q.map((x) => x.level).sort()).toEqual(["AD", "AD_SET", "CAMPAIGN"]);
    for (const x of q) {
      expect(x).toMatchObject({ presetTimeRange: "ALL_TIME" });
      expect(x).not.toHaveProperty("granularity");
      expect(x.fields).toContain("status");
    }
  });

  it("reads each day as a TOTAL report per level: spend ÷ 10,000, conversions summed over types", async () => {
    server.use(
      http.get(`${QUORA_API}/accounts/777`, ({ request }) => {
        const sp = new URL(request.url).searchParams;
        const level = sp.get("level");
        const key = level === "CAMPAIGN" ? "campaignId" : level === "AD_SET" ? "adSetId" : "adId";
        return HttpResponse.json({ data: [{ [key]: 5, spend: 125000, impressions: 900, clicks: 9, conversions: { Generic: 2, Purchase: 1 } }], startDate: sp.get("startDate"), endDate: sp.get("endDate") });
      }),
    );
    const rows = await quora().fetchMetrics(auth(), acct, { from: "2026-10-01", to: "2026-10-02" });
    expect(rows.map((r) => [r.date, r.level])).toEqual([
      ["2026-10-01", "CAMPAIGN"],
      ["2026-10-01", "AD_GROUP"],
      ["2026-10-01", "AD"],
      ["2026-10-02", "CAMPAIGN"],
      ["2026-10-02", "AD_GROUP"],
      ["2026-10-02", "AD"],
    ]);
    expect(rows[0]).toMatchObject({ externalId: "5", spend: 12.5, impressions: 900, clicks: 9, conversions: 3, conversionValue: 0 });
    const q = (await hits({ path: "/accounts/777" })).map((h) => queryOf(h.url.toString()));
    expect(q[0]).toMatchObject({ level: "CAMPAIGN", startDate: "2026-10-01", endDate: "2026-10-01", fields: "campaignId,spend,impressions,clicks,conversions" });
    for (const x of q) expect(x).not.toHaveProperty("granularity");
  });

  it("is read-only: pause and budget are UNSUPPORTED and send nothing", async () => {
    await expect(quora().setCampaignStatus()).rejects.toMatchObject({ code: "UNSUPPORTED" });
    await expect(quora().setCampaignDailyBudget()).rejects.toMatchObject({ code: "UNSUPPORTED" });
    expect(await hits()).toHaveLength(0);
  });

  it.each(STATUS_CODES)("HTTP %i → %s", async (status, code) => {
    server.use(http.get(`${QUORA_API}/accounts/`, () => fail(status)));
    const err = await quora().listAdAccounts(auth()).catch((e) => e);
    expect(err).toBeInstanceOf(ConnectorError);
    expect(err.code).toBe(code);
  });
});
