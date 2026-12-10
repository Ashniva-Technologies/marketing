/**
 * Reddit Ads API v3.
 * Checked against Reddit's official OpenAPI contract https://ads-api.reddit.com/api/v3/openapi.json (linked from
 * https://ads-api.reddit.com/docs/v3/api/reddit-advertising-api) and the guides under
 * https://ads-api.reddit.com/docs/v3/guides/ (quick-start/authenticate, rate-limiting, versioning,
 * programs/reporting/metric-reference). v3 is supported until the end of Q3 2027 (then 410 Gone); v4 is in preview.
 * OAuth: https://www.reddit.com/api/v1/authorize (duration=permanent), /api/v1/access_token (Basic auth), revoke per
 * https://github.com/reddit-archive/reddit/wiki/OAuth2. Scopes accepted by the Ads API: adsread, adsconversions,
 * adsedit, adsdatadeletion (comma separated); we ask for adsread (read) and adsedit (pause, resume, budgets).
 *
 * - Every list and the report are paged: `page.size` (1000 at most; 700 for /me/businesses) / `page.token`, with
 *   `pagination.next_url` on each page, followed as given.
 * - Money is in microcurrency (1 unit = 1,000,000): budgets, spend_cap, bids and the report's SPEND. The report's
 *   CONVERSION_*_TOTAL_VALUE fields are in cents ("Divide by 100", per the reports endpoint description).
 * - starts_at / ends_at must be whole UTC hours (YYYY-MM-DDTHH:00:00Z); delivery data goes back 24 months.
 * - /me of a system user has no reddit_username.
 * - Writes wrap the body in `data`: PATCH /campaigns/{id} { data: { configured_status | goal_value } }.
 * - A campaign's daily budget lives on the campaign only with campaign budget optimization (CBO, goal_type
 *   DAILY_SPEND); otherwise each ad group carries its own budget, and a campaign-level change is refused.
 * - Reddit asks every client for a unique User-Agent (https://github.com/reddit-archive/reddit/wiki/API).
 */
import { addDays } from "@ashniva/shared";
import { ConnectorError, expiredGrant } from "../errors";
import { allPages, requestJson, type RequestOptions } from "../http";
import { apiError, mapStatus } from "../oauth-flow";
import type {
  AccountRef,
  AccountStructure,
  AdPlatformConnector,
  CampaignRef,
  ConnectorAuth,
  EntityStatus,
  ExternalAdAccount,
  ExternalMetricRow,
  MetricLevel,
  OAuthTokens,
} from "../types";

export interface RedditConfig {
  clientId?: string;
  clientSecret?: string;
}

export const REDDIT_API = "https://ads-api.reddit.com/api/v3";
const AUTHORIZE = "https://www.reddit.com/api/v1/authorize";
const TOKEN = "https://www.reddit.com/api/v1/access_token";
const REVOKE = "https://www.reddit.com/api/v1/revoke_token";
export const REDDIT_SCOPES = ["adsread", "adsedit"];
/** Largest page /me/businesses takes (other lists and reports take 1000). */
const BUSINESSES_PAGE = 700;
const USER_AGENT = "web:ashniva-ads:v1.0 (by /u/ashniva_ads)";
const MICRO = 1_000_000;
/** Reddit reports reach back about 12 months and take ranges a month at a time comfortably. */
const REPORT_CHUNK_DAYS = 31;

type Row = Record<string, any>;

/** configured_status is what the advertiser set; effective_status adds review, billing and parent pauses. */
export function mapRedditStatus(configured: string | undefined): EntityStatus {
  const s = (configured ?? "").toUpperCase();
  if (s === "ACTIVE") return "ACTIVE";
  if (s === "ARCHIVED") return "ARCHIVED";
  if (s === "DELETED") return "REMOVED";
  return mapStatus(s);
}

const micro = (v: unknown) => (v == null || v === "" ? null : Number(v) / MICRO);
const day = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 10) : null);

export class RedditAdsConnector implements AdPlatformConnector {
  readonly platform = "REDDIT" as const;
  constructor(private readonly config: RedditConfig) {}

  isConfigured() {
    return Boolean(this.config.clientId && this.config.clientSecret);
  }

  private assertConfigured() {
    if (!this.isConfigured()) throw new ConnectorError("NOT_CONFIGURED", "Reddit Ads credentials are not configured.");
  }

  private call<T>(path: string, auth: ConnectorAuth, opts: RequestOptions = {}) {
    const url = path.startsWith("https://") ? path : `${REDDIT_API}${path}`;
    if (!url.startsWith(`${REDDIT_API}/`)) throw new ConnectorError("PLATFORM_ERROR", "Reddit returned a page link outside its Ads API.");
    return requestJson<T>(url, { ...opts, headers: { Authorization: `Bearer ${auth.accessToken}`, "User-Agent": USER_AGENT, ...opts.headers } }, apiError("Reddit Ads"));
  }

  /** Follows `pagination.next_url` to the last page (capped like every list). */
  private list(path: string, auth: ConnectorAuth, query: Record<string, string | number> = {}) {
    return allPages<Row, { url: string; query?: Record<string, string | number> }>(
      { url: path, query: { "page.size": 1000, ...query } },
      async (cursor) => {
        const res = await this.call<{ data?: Row[]; pagination?: { next_url?: string | null } }>(cursor.url, auth, { query: cursor.query });
        const next = res.pagination?.next_url;
        return { items: res.data ?? [], next: next ? { url: next } : null };
      },
      `Reddit ${path} list`,
    );
  }

  getAuthUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    this.assertConfigured();
    const u = new URL(AUTHORIZE);
    u.searchParams.set("client_id", this.config.clientId!);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("state", state);
    u.searchParams.set("redirect_uri", redirectUri);
    // permanent = a refresh token comes back, so the connection outlives the one-hour access token.
    u.searchParams.set("duration", "permanent");
    // The Ads API docs list scopes comma separated.
    u.searchParams.set("scope", REDDIT_SCOPES.join(","));
    return u.toString();
  }

  private async token(body: Record<string, string>): Promise<OAuthTokens> {
    this.assertConfigured();
    const basic = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64");
    const res = await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }>(
      TOKEN,
      { method: "POST", form: true, headers: { Authorization: `Basic ${basic}`, "User-Agent": USER_AGENT }, body },
      apiError("Reddit"),
    );
    return {
      accessToken: res.access_token,
      refreshToken: res.refresh_token,
      expiresAt: res.expires_in ? new Date(Date.now() + res.expires_in * 1000) : undefined,
      scopes: typeof res.scope === "string" ? res.scope.split(/[ ,]/).filter(Boolean) : REDDIT_SCOPES,
    };
  }

  async exchangeCode({ code, redirectUri }: { code: string; redirectUri: string }) {
    const tokens = await this.token({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
    if (tokens.scopes.length && !tokens.scopes.includes("adsread")) {
      throw new ConnectorError("PERMISSION_DENIED", "Reddit did not grant access to ads data. Approve the ads permissions and connect again.");
    }
    return tokens;
  }

  async refreshTokens(refreshToken: string) {
    const tokens = await this.token({ grant_type: "refresh_token", refresh_token: refreshToken }).catch(expiredGrant);
    // Reddit keeps the same refresh token unless it sends a new one.
    return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
  }

  async revokeAccess(token: string) {
    this.assertConfigured();
    const basic = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64");
    await requestJson(REVOKE, { method: "POST", form: true, headers: { Authorization: `Basic ${basic}`, "User-Agent": USER_AGENT }, body: { token, token_type_hint: "refresh_token" } }, apiError("Reddit"));
  }

  async getUser(auth: ConnectorAuth) {
    const res = await this.call<{ data?: Row }>("/me", auth);
    const me = res.data ?? {};
    return { id: String(me.id ?? me.reddit_user_id ?? "reddit"), name: String(me.reddit_username ?? (([me.firstname, me.lastname].filter(Boolean).join(" ")) || "Reddit Ads user")) };
  }

  /** Ad accounts of every business this login belongs to. */
  async listAdAccounts(auth: ConnectorAuth): Promise<ExternalAdAccount[]> {
    const businesses = await this.list("/me/businesses", auth, { "page.size": BUSINESSES_PAGE });
    const out = new Map<string, ExternalAdAccount>();
    for (const b of businesses) {
      for (const a of await this.list(`/businesses/${encodeURIComponent(String(b.id))}/ad_accounts`, auth)) {
        out.set(String(a.id), {
          externalId: String(a.id),
          name: String(a.name ?? a.id),
          currency: String(a.currency ?? "USD"),
          timezone: typeof a.time_zone_id === "string" ? a.time_zone_id : null,
          status: a.admin_approval === "SUSPENDED" || a.admin_approval === "BANNED" ? "DISABLED" : "ACTIVE",
          meta: { businessId: String(b.id), businessName: b.name ?? null, type: a.type ?? null },
        });
      }
    }
    return [...out.values()];
  }

  async fetchStructure(auth: ConnectorAuth, account: AccountRef): Promise<AccountStructure> {
    const id = encodeURIComponent(account.externalId);
    const [campaigns, groups, ads] = await Promise.all([
      this.list(`/ad_accounts/${id}/campaigns`, auth),
      this.list(`/ad_accounts/${id}/ad_groups`, auth),
      this.list(`/ad_accounts/${id}/ads`, auth),
    ]);
    return {
      campaigns: campaigns.map((c) => {
        const cbo = c.is_campaign_budget_optimization === true;
        return {
          externalId: String(c.id),
          name: String(c.name ?? c.id),
          status: mapRedditStatus(c.configured_status),
          deliveryStatus: c.effective_status ?? null,
          objective: c.objective ?? null,
          dailyBudget: cbo && c.goal_type === "DAILY_SPEND" ? micro(c.goal_value) : null,
          lifetimeBudget: cbo && c.goal_type === "LIFETIME_SPEND" ? micro(c.goal_value) : micro(c.spend_cap),
          startDate: day(c.start_time),
          endDate: day(c.end_time),
          updatedAt: c.modified_at ? new Date(c.modified_at) : null,
          raw: { cbo, goal_type: c.goal_type ?? null },
        };
      }),
      adGroups: groups.map((g) => ({
        externalId: String(g.id),
        campaignExternalId: String(g.campaign_id),
        name: String(g.name ?? g.id),
        status: mapRedditStatus(g.configured_status),
        dailyBudget: g.goal_type === "DAILY_SPEND" ? micro(g.goal_value) : null,
        bidStrategy: g.bid_strategy ?? g.bid_type ?? null,
        targeting: null,
        raw: { goal_type: g.goal_type ?? null },
      })),
      ads: ads.map((a) => ({
        externalId: String(a.id),
        adGroupExternalId: String(a.ad_group_id),
        campaignExternalId: String(a.campaign_id),
        name: String(a.name ?? a.id),
        status: mapRedditStatus(a.configured_status),
        headline: null,
        body: null,
        thumbnailUrl: null,
        finalUrl: a.click_url ?? null,
        raw: { post_id: a.post_id ?? null },
      })),
    };
  }

  /**
   * Daily rows per campaign, ad group and ad from POST /ad_accounts/{id}/reports. Reddit wants whole-hour UTC
   * bounds; the account's time zone makes the DATE breakdown the account's own calendar day.
   */
  async fetchMetrics(auth: ConnectorAuth, account: AccountRef, range: { from: string; to: string }): Promise<ExternalMetricRow[]> {
    const levels: [MetricLevel, string, string][] = [
      ["CAMPAIGN", "CAMPAIGN_ID", "campaign_id"],
      ["AD_GROUP", "AD_GROUP_ID", "ad_group_id"],
      ["AD", "AD_ID", "ad_id"],
    ];
    const fields = ["IMPRESSIONS", "CLICKS", "SPEND", "KEY_CONVERSION_TOTAL_COUNT", "CONVERSION_PURCHASE_TOTAL_VALUE", "VIDEO_STARTED"];
    const out: ExternalMetricRow[] = [];
    for (const [level, breakdown, idKey] of levels) {
      for (let start = range.from; start <= range.to; start = addDays(start, REPORT_CHUNK_DAYS)) {
        const last = addDays(start, REPORT_CHUNK_DAYS - 1) < range.to ? addDays(start, REPORT_CHUNK_DAYS - 1) : range.to;
        const body = {
          data: {
            starts_at: `${start}T00:00:00Z`,
            ends_at: `${addDays(last, 1)}T00:00:00Z`,
            breakdowns: [breakdown, "DATE"],
            fields,
            ...(account.timezone ? { time_zone_id: account.timezone } : {}),
          },
        };
        let pageUrl: string | null = `/ad_accounts/${encodeURIComponent(account.externalId)}/reports`;
        for (let page = 0; pageUrl && page < 100; page++) {
          const res: { data?: { metrics?: Row[] }; pagination?: { next_url?: string | null } } = await this.call(pageUrl, auth, { method: "POST", body, query: page === 0 ? { "page.size": 1000 } : undefined });
          for (const r of res.data?.metrics ?? []) {
            const id = r[idKey];
            if (!id || !r.date) continue;
            out.push({
              date: String(r.date).slice(0, 10),
              level,
              externalId: String(id),
              impressions: Number(r.impressions ?? 0),
              clicks: Number(r.clicks ?? 0),
              spend: Number(r.spend ?? 0) / MICRO,
              conversions: Number(r.key_conversion_total_count ?? 0),
              // Reddit reports conversion values in cents of the account currency (spend in micros).
              conversionValue: Number(r.conversion_purchase_total_value ?? 0) / 100,
              videoViews: Number(r.video_started ?? 0),
            });
          }
          pageUrl = res.pagination?.next_url ?? null;
        }
      }
    }
    return out;
  }

  async setCampaignStatus(auth: ConnectorAuth, _account: AccountRef, campaign: CampaignRef, status: "ACTIVE" | "PAUSED") {
    await this.call(`/campaigns/${encodeURIComponent(campaign.externalId)}`, auth, { method: "PATCH", body: { data: { configured_status: status } } });
  }

  /** Only CBO campaigns hold a daily budget; otherwise the budget is on each ad group, so this is refused. */
  async setCampaignDailyBudget(auth: ConnectorAuth, _account: AccountRef & { currency: string }, campaign: CampaignRef, amount: number) {
    const path = `/campaigns/${encodeURIComponent(campaign.externalId)}`;
    const current = await this.call<{ data?: Row }>(path, auth);
    const c = current.data ?? {};
    if (c.is_campaign_budget_optimization !== true || c.goal_type !== "DAILY_SPEND") {
      throw new ConnectorError("UNSUPPORTED", "This Reddit campaign keeps its budget on each ad group (campaign budget optimization is off). Change the ad group budgets in Reddit Ads Manager.");
    }
    await this.call(path, auth, { method: "PATCH", body: { data: { goal_value: Math.round(amount * MICRO) } } });
  }
}
