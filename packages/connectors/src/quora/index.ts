/**
 * Quora Ads API (v0, "Quora Ads Reporting API"), read-only.
 *
 * Checked against Quora's own OpenAPI contract (served to the Redoc page Quora links for API partners):
 *   https://www.quora.com/openapi1684b8ed77ea8ef481af8c65e191b49a2522f5dfcbd0fa18f7df8826.yaml
 *   (Redoc: https://www.quora.com/ads/api9169a6d6e9b42452d500a61717d87d15d5fa49ec5b53030741178130). It is marked beta.
 * - OAuth 2.0 authorization code: https://www.quora.com/_/oauth/authorize and /_/oauth/token, client id and secret in
 *   the form body, scope ads_read (the only scope). Access tokens last an hour; refresh tokens are not rotated.
 *   OAuth clients are registered by hand by Quora (ads-api-help@quora.com).
 * - Every path is a GET: there is no API to pause campaigns or change budgets, so those refuse with UNSUPPORTED.
 * - GET /me -> data.{id, publicName}; GET /accounts/ (trailing slash) -> data[].{accountId, accountName}.
 * - Reports: GET /accounts/{id}, /campaigns/{id}, /ad-sets/{id}, /ads/{id} with fields, level (ACCOUNT | CAMPAIGN |
 *   AD_SET | AD), granularity (TOTAL default | DAY), startDate / endDate (YYYY-MM-DD, inclusive). DAY is allowed
 *   only at the endpoint's own level, so per campaign / ad set / ad days are read one day at a time (TOTAL).
 * - Money (spend, dailyBudget, lifetimeBudget, cpc, bidAmount) is in ten-thousandths of the account currency
 *   (24500 USD = $2.45). Days are in the account time zone, which Quora says is always Pacific time for now.
 * - conversions is an object per conversion type, e.g. {"Generic": 508}; there is no conversion value field.
 * - status is RUNNING, PAUSED or DELETED. Pages hold up to 25 rows, with paging.next (a full URL).
 * - Rate limit: 2000 requests an hour per OAuth client and ad account.
 */
import { addDays } from "@ashniva/shared";
import { ConnectorError, expiredGrant } from "../errors";
import { requestJson, MAX_PAGES, type RequestOptions } from "../http";
import { apiError, formToken, mapStatus } from "../oauth-flow";
import type { AccountRef, AccountStructure, AdPlatformConnector, ConnectorAuth, EntityStatus, ExternalAdAccount, ExternalMetricRow, MetricLevel, OAuthTokens } from "../types";

export interface QuoraConfig {
  clientId?: string;
  clientSecret?: string;
}

export const QUORA_API = "https://api.quora.com/ads/v0";
const AUTHORIZE = "https://www.quora.com/_/oauth/authorize";
const TOKEN = "https://www.quora.com/_/oauth/token";
const SCOPES = ["ads_read"];
/** Quora reports dates in Pacific time for every account. */
export const QUORA_TIMEZONE = "America/Los_Angeles";
/** Money comes in ten-thousandths of the account currency. */
const MONEY_UNIT = 10_000;

type Row = Record<string, any>;
type Level = "CAMPAIGN" | "AD_SET" | "AD";

const METRIC_FIELDS = ["spend", "impressions", "clicks", "conversions"];

const UNSUPPORTED = "Quora's Ads API is read-only: pause, resume and budgets are changed in Quora Ads Manager.";

const money = (v: unknown) => (v == null || v === "" ? null : Number(v) / MONEY_UNIT);
/** conversions is { "<type>": count }; a plain number is taken as is. */
export function quoraConversions(v: unknown): number {
  if (typeof v === "number") return v;
  if (v && typeof v === "object") return Object.values(v as Record<string, unknown>).reduce<number>((a, n) => a + (Number(n) || 0), 0);
  return Number(v ?? 0) || 0;
}
export function mapQuoraStatus(v: unknown): EntityStatus {
  const s = String(v ?? "").toUpperCase();
  if (s === "RUNNING") return "ACTIVE";
  if (s === "DELETED") return "REMOVED";
  return mapStatus(s);
}

export class QuoraAdsConnector implements AdPlatformConnector {
  readonly platform = "QUORA" as const;
  constructor(private readonly config: QuoraConfig) {}

  isConfigured() {
    return Boolean(this.config.clientId && this.config.clientSecret);
  }

  private assertConfigured() {
    if (!this.isConfigured()) throw new ConnectorError("NOT_CONFIGURED", "Quora Ads credentials are not configured.");
  }

  private call<T>(path: string, auth: ConnectorAuth, opts: RequestOptions = {}) {
    const url = path.startsWith("https://") ? path : `${QUORA_API}${path}`;
    if (!url.startsWith(`${QUORA_API}/`)) throw new ConnectorError("PLATFORM_ERROR", "Quora returned a page link outside its Ads API.");
    return requestJson<T>(url, { ...opts, headers: { Authorization: `Bearer ${auth.accessToken}`, ...opts.headers } }, apiError("Quora Ads"));
  }

  /** Rows of a paged reply: `data`, with `paging.next` (a full URL) while more pages remain. */
  private async rows(path: string, auth: ConnectorAuth, query: Record<string, string | number | undefined>): Promise<Row[]> {
    const out: Row[] = [];
    let next: string | null = path;
    for (let page = 0; next; page++) {
      if (page >= MAX_PAGES) throw new ConnectorError("PLATFORM_ERROR", `The Quora report has more than ${MAX_PAGES} pages; stopped so a partial report is not saved.`);
      const res: { data?: Row[] | Row; paging?: { next?: string | null } } = await this.call(next, auth, page === 0 ? { query } : {});
      const data = res.data;
      out.push(...(Array.isArray(data) ? data : data ? [data] : []));
      next = res.paging?.next ?? null;
    }
    return out;
  }

  getAuthUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    this.assertConfigured();
    const u = new URL(AUTHORIZE);
    u.searchParams.set("client_id", this.config.clientId!);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("scope", SCOPES.join(" "));
    u.searchParams.set("state", state);
    return u.toString();
  }

  exchangeCode({ code, redirectUri }: { code: string; redirectUri: string }): Promise<OAuthTokens> {
    this.assertConfigured();
    return formToken(TOKEN, { grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: this.config.clientId!, client_secret: this.config.clientSecret! });
  }

  async refreshTokens(refreshToken: string) {
    this.assertConfigured();
    const tokens = await formToken(TOKEN, { grant_type: "refresh_token", refresh_token: refreshToken, client_id: this.config.clientId!, client_secret: this.config.clientSecret! }).catch(expiredGrant);
    return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
  }

  async getUser(auth: ConnectorAuth) {
    const res = await this.call<{ data?: Row } & Row>("/me", auth);
    const me = res.data ?? res;
    return { id: String(me.id ?? "quora"), name: String(me.publicName ?? me.name ?? "Quora Ads user") };
  }

  async listAdAccounts(auth: ConnectorAuth): Promise<ExternalAdAccount[]> {
    const accounts = await this.rows("/accounts/", auth, {});
    const out: ExternalAdAccount[] = [];
    for (const a of accounts) {
      const id = String(a.accountId ?? a.id);
      // The list carries only id and name; the currency is a report field of the account.
      const [info] = await this.rows(`/accounts/${encodeURIComponent(id)}`, auth, { fields: "accountCurrency", presetTimeRange: "LAST_7_DAYS" });
      out.push({ externalId: id, name: String(a.accountName ?? id), currency: String(info?.accountCurrency ?? "USD"), timezone: QUORA_TIMEZONE, status: "ACTIVE" });
    }
    return out;
  }

  /** One report of the account at `level` (granularity TOTAL) for the days from-to, inclusive, or all time. */
  private report(auth: ConnectorAuth, account: AccountRef, level: Level, fields: string[], range: { from: string; to: string } | "ALL_TIME") {
    return this.rows(`/accounts/${encodeURIComponent(account.externalId)}`, auth, {
      level,
      fields: fields.join(","),
      ...(range === "ALL_TIME" ? { presetTimeRange: "ALL_TIME" } : { startDate: range.from, endDate: range.to }),
    });
  }

  /** Campaigns, ad sets and ads from one all-time report per level (the partner API has no plain entity list). */
  async fetchStructure(auth: ConnectorAuth, account: AccountRef): Promise<AccountStructure> {
    const [campaigns, sets, ads] = await Promise.all([
      this.report(auth, account, "CAMPAIGN", ["campaignId", "campaignName", "status", "dailyBudget", "lifetimeBudget"], "ALL_TIME"),
      this.report(auth, account, "AD_SET", ["campaignId", "adSetId", "adSetName", "status", "dailyBudget"], "ALL_TIME"),
      this.report(auth, account, "AD", ["campaignId", "adSetId", "adId", "adName", "status", "landingURL"], "ALL_TIME"),
    ]);
    const structure: AccountStructure = { campaigns: [], adGroups: [], ads: [] };
    const seen = new Set<string>();
    const once = (key: string) => (seen.has(key) ? false : (seen.add(key), true));
    for (const r of campaigns) {
      if (r.campaignId == null || !once(`c${r.campaignId}`)) continue;
      const c = String(r.campaignId);
      structure.campaigns.push({ externalId: c, name: String(r.campaignName ?? c), status: mapQuoraStatus(r.status), deliveryStatus: r.status ?? null, objective: null, dailyBudget: money(r.dailyBudget), lifetimeBudget: money(r.lifetimeBudget), startDate: null, endDate: null, updatedAt: null, raw: {} });
    }
    for (const r of sets) {
      if (r.adSetId == null || r.campaignId == null || !once(`g${r.adSetId}`)) continue;
      structure.adGroups.push({ externalId: String(r.adSetId), campaignExternalId: String(r.campaignId), name: String(r.adSetName ?? r.adSetId), status: mapQuoraStatus(r.status), dailyBudget: money(r.dailyBudget), bidStrategy: null, targeting: null, raw: {} });
    }
    for (const r of ads) {
      if (r.adId == null || r.adSetId == null || r.campaignId == null || !once(`a${r.adId}`)) continue;
      structure.ads.push({ externalId: String(r.adId), adGroupExternalId: String(r.adSetId), campaignExternalId: String(r.campaignId), name: String(r.adName ?? r.adId), status: mapQuoraStatus(r.status), headline: null, body: null, thumbnailUrl: null, finalUrl: typeof r.landingURL === "string" ? r.landingURL : null, raw: {} });
    }
    return structure;
  }

  /**
   * Daily rows per campaign, ad set and ad. Quora gives DAY granularity only at an endpoint's own level, so each day
   * is one TOTAL report per level (dates are Pacific time, the account's reporting day).
   */
  async fetchMetrics(auth: ConnectorAuth, account: AccountRef, range: { from: string; to: string }): Promise<ExternalMetricRow[]> {
    const levels: [MetricLevel, Level, string][] = [
      ["CAMPAIGN", "CAMPAIGN", "campaignId"],
      ["AD_GROUP", "AD_SET", "adSetId"],
      ["AD", "AD", "adId"],
    ];
    const out: ExternalMetricRow[] = [];
    for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
      for (const [level, quoraLevel, idKey] of levels) {
        for (const r of await this.report(auth, account, quoraLevel, [idKey, ...METRIC_FIELDS], { from: date, to: date })) {
          const id = r[idKey];
          if (id == null) continue;
          out.push({
            date,
            level,
            externalId: String(id),
            impressions: Number(r.impressions ?? 0),
            clicks: Number(r.clicks ?? 0),
            spend: money(r.spend) ?? 0,
            conversions: quoraConversions(r.conversions),
            // Quora reports no conversion value or video views.
            conversionValue: 0,
            videoViews: 0,
          });
        }
      }
    }
    return out;
  }

  setCampaignStatus(): Promise<void> {
    return Promise.reject(new ConnectorError("UNSUPPORTED", UNSUPPORTED));
  }

  setCampaignDailyBudget(): Promise<void> {
    return Promise.reject(new ConnectorError("UNSUPPORTED", UNSUPPORTED));
  }
}
