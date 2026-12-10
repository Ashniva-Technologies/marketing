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
  it("lists accounts across pages", async () => {
    server.use(
      http.get(`${QUORA_API}/accounts`, ({ request }) =>
        new URL(request.url).searchParams.get("after")
          ? HttpResponse.json({ data: [{ accountId: 2, accountName: "Two", currency: "INR" }] })
          : HttpResponse.json({ data: [{ accountId: 1, accountName: "One", currency: "USD" }], paging: { next: `${QUORA_API}/accounts?after=1` } }),
      ),
    );
    const list = await quora().listAdAccounts(auth());
    expect(list.map((a) => [a.externalId, a.name, a.currency])).toEqual([["1", "One", "USD"], ["2", "Two", "INR"]]);
  });

  it("builds the structure from an ad-level report", async () => {
    server.use(
      http.get(`${QUORA_API}/accounts/777`, () =>
        HttpResponse.json({
          data: [
            { campaignId: 10, campaignName: "C", campaignStatus: "ACTIVE", adSetId: 20, adSetName: "S", adSetStatus: "PAUSED", adId: 30, adName: "A", adStatus: "ACTIVE" },
            { campaignId: 10, campaignName: "C", campaignStatus: "ACTIVE", adSetId: 20, adSetName: "S", adSetStatus: "PAUSED", adId: 31, adName: "B", adStatus: "ACTIVE" },
          ],
        }),
      ),
    );
    const s = await quora().fetchStructure(auth(), acct);
    expect(s.campaigns).toHaveLength(1);
    expect(s.adGroups[0]).toMatchObject({ externalId: "20", campaignExternalId: "10", status: "PAUSED" });
    expect(s.ads.map((a) => a.externalId)).toEqual(["30", "31"]);
    expect(queryOf((await onlyHit({ path: "/accounts/777" })).url.toString())).toMatchObject({ level: "AD", granularity: "DAY" });
  });

  it("reads daily metrics per level", async () => {
    server.use(
      http.get(`${QUORA_API}/accounts/777`, ({ request }) => {
        const level = new URL(request.url).searchParams.get("level");
        const key = level === "CAMPAIGN" ? "campaignId" : level === "AD_SET" ? "adSetId" : "adId";
        return HttpResponse.json({ data: [{ [key]: 5, startDate: "2026-10-01", spend: 12.5, impressions: 900, clicks: 9, conversions: 2 }] });
      }),
    );
    const rows = await quora().fetchMetrics(auth(), acct, { from: "2026-10-01", to: "2026-10-01" });
    expect(rows.map((r) => r.level)).toEqual(["CAMPAIGN", "AD_GROUP", "AD"]);
    expect(rows[0]).toMatchObject({ date: "2026-10-01", externalId: "5", spend: 12.5, impressions: 900, clicks: 9, conversions: 2 });
    const q = queryOf((await hits({ path: "/accounts/777" }))[0]!.url.toString());
    expect(q).toMatchObject({ startTime: "2026-10-01T00:00:00Z", endTime: "2026-10-02T00:00:00Z" });
  });

  it("is read-only: pause and budget are UNSUPPORTED and send nothing", async () => {
    await expect(quora().setCampaignStatus()).rejects.toMatchObject({ code: "UNSUPPORTED" });
    await expect(quora().setCampaignDailyBudget()).rejects.toMatchObject({ code: "UNSUPPORTED" });
    expect(await hits()).toHaveLength(0);
  });

  it.each(STATUS_CODES)("HTTP %i → %s", async (status, code) => {
    server.use(http.get(`${QUORA_API}/accounts`, () => fail(status)));
    const err = await quora().listAdAccounts(auth()).catch((e) => e);
    expect(err).toBeInstanceOf(ConnectorError);
    expect(err.code).toBe(code);
  });
});
