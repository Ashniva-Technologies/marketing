import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REDDIT_API, RedditAdsConnector, mapRedditStatus } from "../../src/reddit";
import { ConnectorError } from "../../src/errors";
import { fail, hits, http, HttpResponse, onlyHit, server, useMswServer } from "../msw/server";
import { account, auth, NOW, queryOf, REDIRECT, STATE, STATUS_CODES } from "../msw/fixtures";

useMswServer();

const reddit = () => new RedditAdsConnector({ clientId: "rd-client", clientSecret: "rd-secret" });
const acct = account("t2_acct", { timezone: "America/New_York" });
const TOKEN = "https://www.reddit.com/api/v1/access_token";

describe("Reddit OAuth", () => {
  it("getAuthUrl asks for a permanent grant with the ads scopes", () => {
    const url = reddit().getAuthUrl({ state: STATE, redirectUri: REDIRECT });
    expect(url.startsWith("https://www.reddit.com/api/v1/authorize?")).toBe(true);
    expect(queryOf(url)).toEqual({ client_id: "rd-client", response_type: "code", state: STATE, redirect_uri: REDIRECT, duration: "permanent", scope: "adsread,adsedit" });
  });

  it("is NOT_CONFIGURED without the client secret", () => {
    expect(() => new RedditAdsConnector({ clientId: "x" }).getAuthUrl({ state: STATE, redirectUri: REDIRECT })).toThrow(expect.objectContaining({ code: "NOT_CONFIGURED" }));
  });

  describe("tokens", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => vi.useRealTimers());

    it("exchangeCode uses Basic auth, a form body and a unique User-Agent", async () => {
      server.use(http.post(TOKEN, () => HttpResponse.json({ access_token: "rd-at", refresh_token: "rd-rt", expires_in: 3600, scope: "adsread adsedit" })));
      const t = await reddit().exchangeCode({ code: "c0de", redirectUri: REDIRECT });
      expect(t).toEqual({ accessToken: "rd-at", refreshToken: "rd-rt", expiresAt: new Date(NOW.getTime() + 3_600_000), scopes: ["adsread", "adsedit"] });
      const h = await onlyHit({ host: "www.reddit.com" });
      expect(h.headers.get("authorization")).toBe(`Basic ${Buffer.from("rd-client:rd-secret").toString("base64")}`);
      expect(h.headers.get("user-agent")).toMatch(/^web:ashniva-ads/);
      expect(Object.fromEntries(h.form!)).toEqual({ grant_type: "authorization_code", code: "c0de", redirect_uri: REDIRECT });
    });

    it("refuses a grant without adsread", async () => {
      server.use(http.post(TOKEN, () => HttpResponse.json({ access_token: "rd-at", refresh_token: "rd-rt", expires_in: 3600, scope: "identity" })));
      await expect(reddit().exchangeCode({ code: "c", redirectUri: REDIRECT })).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    });

    it("refreshTokens keeps the stored refresh token when Reddit sends none", async () => {
      server.use(http.post(TOKEN, () => HttpResponse.json({ access_token: "rd-at-2", expires_in: 3600, scope: "adsread adsedit" })));
      const t = await reddit().refreshTokens("rd-rt-old");
      expect(t).toMatchObject({ accessToken: "rd-at-2", refreshToken: "rd-rt-old" });
      expect(Object.fromEntries((await onlyHit({ host: "www.reddit.com" })).form!)).toEqual({ grant_type: "refresh_token", refresh_token: "rd-rt-old" });
    });

    it("a revoked refresh token means the connection expired", async () => {
      server.use(http.post(TOKEN, () => fail(400, { error: "invalid_grant" })));
      await expect(reddit().refreshTokens("gone")).rejects.toMatchObject({ code: "AUTH_EXPIRED" });
    });
  });
});

describe("Reddit accounts and structure", () => {
  it("lists ad accounts of every business, following next_url", async () => {
    server.use(
      http.get(`${REDDIT_API}/me/businesses`, () => HttpResponse.json({ data: [{ id: "biz1", name: "Acme" }], pagination: { next_url: null } })),
      http.get(`${REDDIT_API}/businesses/biz1/ad_accounts`, ({ request }) =>
        new URL(request.url).searchParams.get("page.token")
          ? HttpResponse.json({ data: [{ id: "t2_b", name: "B", currency: "INR", time_zone_id: "Asia/Kolkata", admin_approval: "SUSPENDED" }], pagination: {} })
          : HttpResponse.json({ data: [{ id: "t2_a", name: "A", currency: "USD" }], pagination: { next_url: `${REDDIT_API}/businesses/biz1/ad_accounts?page.token=p2` } }),
      ),
    );
    const list = await reddit().listAdAccounts(auth("tok"));
    expect(list).toEqual([
      { externalId: "t2_a", name: "A", currency: "USD", timezone: null, status: "ACTIVE", meta: { businessId: "biz1", businessName: "Acme", type: null } },
      { externalId: "t2_b", name: "B", currency: "INR", timezone: "Asia/Kolkata", status: "DISABLED", meta: { businessId: "biz1", businessName: "Acme", type: null } },
    ]);
    const h = await hits({ path: "/me/businesses" });
    expect(h[0]!.headers.get("authorization")).toBe("Bearer tok");
    expect(h[0]!.url.searchParams.get("page.size")).toBe("700");
    expect((await hits({ path: "/businesses/biz1/ad_accounts" }))[0]!.url.searchParams.get("page.size")).toBe("1000");
  });

  it("refuses a next_url outside the Ads API", async () => {
    server.use(http.get(`${REDDIT_API}/me/businesses`, () => HttpResponse.json({ data: [{ id: "biz1" }], pagination: { next_url: "https://evil.example/steal" } })));
    await expect(reddit().listAdAccounts(auth())).rejects.toMatchObject({ code: "PLATFORM_ERROR" });
  });

  it("maps campaigns, ad groups and ads; CBO daily budgets come from goal_value in micros", async () => {
    server.use(
      http.get(`${REDDIT_API}/ad_accounts/t2_acct/campaigns`, () =>
        HttpResponse.json({
          data: [
            { id: "c1", name: "Prospecting", configured_status: "ACTIVE", objective: "CONVERSIONS", is_campaign_budget_optimization: true, goal_type: "DAILY_SPEND", goal_value: 50_000_000, start_time: "2026-09-01T00:00:00Z" },
            { id: "c2", name: "Retargeting", configured_status: "PAUSED", objective: "CLICKS", is_campaign_budget_optimization: false },
          ],
        }),
      ),
      http.get(`${REDDIT_API}/ad_accounts/t2_acct/ad_groups`, () => HttpResponse.json({ data: [{ id: "g1", campaign_id: "c2", name: "G", configured_status: "ACTIVE", goal_type: "DAILY_SPEND", goal_value: 12_500_000, bid_strategy: "MAXIMIZE_VOLUME" }] })),
      http.get(`${REDDIT_API}/ad_accounts/t2_acct/ads`, () => HttpResponse.json({ data: [{ id: "a1", ad_group_id: "g1", campaign_id: "c2", name: "Ad", configured_status: "ARCHIVED", click_url: "https://shop.example/" }] })),
    );
    const s = await reddit().fetchStructure(auth(), acct);
    expect(s.campaigns[0]).toMatchObject({ externalId: "c1", status: "ACTIVE", dailyBudget: 50, startDate: "2026-09-01" });
    expect(s.campaigns[1]).toMatchObject({ externalId: "c2", status: "PAUSED", dailyBudget: null });
    expect(s.adGroups[0]).toMatchObject({ externalId: "g1", campaignExternalId: "c2", dailyBudget: 12.5, bidStrategy: "MAXIMIZE_VOLUME" });
    expect(s.ads[0]).toMatchObject({ externalId: "a1", status: "ARCHIVED", finalUrl: "https://shop.example/" });
  });

  it("maps statuses", () => {
    expect(mapRedditStatus("ACTIVE")).toBe("ACTIVE");
    expect(mapRedditStatus("PAUSED")).toBe("PAUSED");
    expect(mapRedditStatus("ARCHIVED")).toBe("ARCHIVED");
    expect(mapRedditStatus("DELETED")).toBe("REMOVED");
  });
});

describe("Reddit metrics", () => {
  it("posts one report per level with DATE breakdown; spend from micros, value from cents", async () => {
    server.use(
      http.post(`${REDDIT_API}/ad_accounts/t2_acct/reports`, async ({ request }) => {
        const body = (await request.json()) as { data: { breakdowns: string[] } };
        const key = body.data.breakdowns[0]!.toLowerCase();
        return HttpResponse.json({ data: { metrics: [{ [key]: "x1", date: "2026-10-01", impressions: 1000, clicks: 20, spend: 12_340_000, key_conversion_total_count: 3, conversion_purchase_total_value: 45_600, video_started: 7 }] } });
      }),
    );
    const rows = await reddit().fetchMetrics(auth(), acct, { from: "2026-10-01", to: "2026-10-02" });
    expect(rows.map((r) => r.level)).toEqual(["CAMPAIGN", "AD_GROUP", "AD"]);
    expect(rows[0]).toEqual({ date: "2026-10-01", level: "CAMPAIGN", externalId: "x1", impressions: 1000, clicks: 20, spend: 12.34, conversions: 3, conversionValue: 456, videoViews: 7 });
    const h = await hits({ method: "POST", path: "/reports" });
    expect(h).toHaveLength(3);
    expect(h[0]!.json.data).toMatchObject({ starts_at: "2026-10-01T00:00:00Z", ends_at: "2026-10-03T00:00:00Z", breakdowns: ["CAMPAIGN_ID", "DATE"], time_zone_id: "America/New_York" });
  });

  it("splits long ranges into 31-day reports", async () => {
    server.use(http.post(`${REDDIT_API}/ad_accounts/t2_acct/reports`, () => HttpResponse.json({ data: { metrics: [] } })));
    await reddit().fetchMetrics(auth(), acct, { from: "2026-01-01", to: "2026-03-15" });
    expect(await hits({ method: "POST", path: "/reports" })).toHaveLength(9);
  });
});

describe("Reddit writes", () => {
  it("pauses with configured_status in a data envelope", async () => {
    server.use(http.patch(`${REDDIT_API}/campaigns/c1`, () => HttpResponse.json({ data: { id: "c1" } })));
    await reddit().setCampaignStatus(auth(), acct, { externalId: "c1" }, "PAUSED");
    expect((await onlyHit({ method: "PATCH" })).json).toEqual({ data: { configured_status: "PAUSED" } });
  });

  it("changes a CBO daily budget in micros", async () => {
    server.use(
      http.get(`${REDDIT_API}/campaigns/c1`, () => HttpResponse.json({ data: { id: "c1", is_campaign_budget_optimization: true, goal_type: "DAILY_SPEND", goal_value: 1 } })),
      http.patch(`${REDDIT_API}/campaigns/c1`, () => HttpResponse.json({ data: { id: "c1" } })),
    );
    await reddit().setCampaignDailyBudget(auth(), acct, { externalId: "c1" }, 75.5);
    expect((await onlyHit({ method: "PATCH" })).json).toEqual({ data: { goal_value: 75_500_000 } });
  });

  it("refuses a campaign budget when budgets live on ad groups", async () => {
    server.use(http.get(`${REDDIT_API}/campaigns/c2`, () => HttpResponse.json({ data: { id: "c2", is_campaign_budget_optimization: false } })));
    await expect(reddit().setCampaignDailyBudget(auth(), acct, { externalId: "c2" }, 10)).rejects.toMatchObject({ code: "UNSUPPORTED" });
    expect(await hits({ method: "PATCH" })).toHaveLength(0);
  });
});

describe("Reddit error mapping", () => {
  it.each(STATUS_CODES)("HTTP %i → %s", async (status, code) => {
    server.use(http.get(`${REDDIT_API}/me`, () => fail(status, { error: { message: `msg ${status}` } })));
    const err = await reddit().getUser(auth()).catch((e) => e);
    expect(err).toBeInstanceOf(ConnectorError);
    expect(err.code).toBe(code);
  });
});
