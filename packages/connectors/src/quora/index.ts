/**
 * Quora Ads API (v0), read-only.
 *
 * What exists: Quora opens a reporting API to approved partners only (OAuth 2.0 authorization code, scope ads_read):
 *   https://api.quora.com/ads/v0  — /me, /accounts, /accounts/{id} with reporting parameters
 * Third-party references for the same routes: https://dlthub.com/context/source/quora-ads ,
 *   https://docs.adriel.com/data-sources/o-z/quora/data-reference (daily grain only, spend in the account currency).
 * Quora's current public OpenAPI contract covers only the Conversion API (POST /ads/v0/conversion[s]); there is no
 * public endpoint to create, pause or budget campaigns, so setCampaignStatus / setCampaignDailyBudget refuse with
 * UNSUPPORTED and the catalog entry says so. Partner field names should be checked against the docs Quora sends
 * with API access (https://www.quora.com/ads/api_docs) before going live.
 *
 * Structure and stats come from one report per level: GET /accounts/{id}?level=AD&granularity=DAY&fields=… returns
 * one row per ad and day with the campaign and ad set ids and names, so the tree is built from the rows.
 */
import { addDays } from "@ashniva/shared";
import { ConnectorError, expiredGrant } from "../errors";
import { requestJson, MAX_PAGES, type RequestOptions } from "../http";
import { apiError, formToken, mapStatus } from "../oauth-flow";
import type { AccountRef, AccountStructure, AdPlatformConnector, ConnectorAuth, ExternalAdAccount, ExternalMetricRow, MetricLevel, OAuthTokens } from "../types";

export interface QuoraConfig {
  clientId?: string;
  clientSecret?: string;
}

export const QUORA_API = "https://api.quora.com/ads/v0";
const AUTHORIZE = "https://www.quora.com/_/oauth/authorize";
const TOKEN = "https://www.quora.com/_/oauth/token";
const SCOPES = ["ads_read"];
/** Long windows are split so one report stays small. */
const REPORT_CHUNK_DAYS = 30;
/** Structure is read from this many recent days of delivery (Quora has no plain entity list in the partner API). */
const STRUCTURE_DAYS = 90;

type Row = Record<string, any>;

const ENTITY_FIELDS = ["campaignId", "campaignName", "campaignStatus", "adSetId", "adSetName", "adSetStatus", "adId", "adName", "adStatus"];
const METRIC_FIELDS = ["spend", "impressions", "clicks", "conversions"];

const UNSUPPORTED = "Quora's Ads API is read-only: pause, resume and budgets are changed in Quora Ads Manager.";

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
    return { id: String(me.id ?? me.userId ?? "quora"), name: String(me.name ?? me.email ?? "Quora Ads user") };
  }

  async listAdAccounts(auth: ConnectorAuth): Promise<ExternalAdAccount[]> {
    const accounts = await this.rows("/accounts", auth, {});
    return accounts.map((a) => ({
      externalId: String(a.accountId ?? a.id),
      name: String(a.accountName ?? a.name ?? a.accountId ?? a.id),
      currency: String(a.currency ?? "USD"),
      timezone: typeof a.timezone === "string" ? a.timezone : null,
      status: String(a.accountStatus ?? a.status ?? "ACTIVE").toUpperCase(),
    }));
  }

  private report(auth: ConnectorAuth, account: AccountRef, level: "CAMPAIGN" | "AD_SET" | "AD", fields: string[], from: string, to: string) {
    return this.rows(`/accounts/${encodeURIComponent(account.externalId)}`, auth, {
      level,
      granularity: "DAY",
      fields: fields.join(","),
      startTime: `${from}T00:00:00Z`,
      endTime: `${addDays(to, 1)}T00:00:00Z`,
    });
  }

  async fetchStructure(auth: ConnectorAuth, account: AccountRef): Promise<AccountStructure> {
    const to = new Date().toISOString().slice(0, 10);
    const rows = await this.report(auth, account, "AD", ENTITY_FIELDS, addDays(to, -STRUCTURE_DAYS), to);
    const structure: AccountStructure = { campaigns: [], adGroups: [], ads: [] };
    const seen = new Set<string>();
    for (const r of rows) {
      const c = r.campaignId != null ? String(r.campaignId) : null;
      const g = r.adSetId != null ? String(r.adSetId) : null;
      const a = r.adId != null ? String(r.adId) : null;
      if (c && !seen.has(`c${c}`)) {
        seen.add(`c${c}`);
        structure.campaigns.push({ externalId: c, name: String(r.campaignName ?? c), status: mapStatus(r.campaignStatus), deliveryStatus: r.campaignStatus ?? null, objective: null, dailyBudget: null, lifetimeBudget: null, startDate: null, endDate: null, updatedAt: null, raw: {} });
      }
      if (c && g && !seen.has(`g${g}`)) {
        seen.add(`g${g}`);
        structure.adGroups.push({ externalId: g, campaignExternalId: c, name: String(r.adSetName ?? g), status: mapStatus(r.adSetStatus), dailyBudget: null, bidStrategy: null, targeting: null, raw: {} });
      }
      if (c && g && a && !seen.has(`a${a}`)) {
        seen.add(`a${a}`);
        structure.ads.push({ externalId: a, adGroupExternalId: g, campaignExternalId: c, name: String(r.adName ?? a), status: mapStatus(r.adStatus), headline: null, body: null, thumbnailUrl: null, finalUrl: null, raw: {} });
      }
    }
    return structure;
  }

  async fetchMetrics(auth: ConnectorAuth, account: AccountRef, range: { from: string; to: string }): Promise<ExternalMetricRow[]> {
    const levels: [MetricLevel, "CAMPAIGN" | "AD_SET" | "AD", string][] = [
      ["CAMPAIGN", "CAMPAIGN", "campaignId"],
      ["AD_GROUP", "AD_SET", "adSetId"],
      ["AD", "AD", "adId"],
    ];
    const out: ExternalMetricRow[] = [];
    for (const [level, quoraLevel, idKey] of levels) {
      for (let start = range.from; start <= range.to; start = addDays(start, REPORT_CHUNK_DAYS)) {
        const end = addDays(start, REPORT_CHUNK_DAYS - 1) < range.to ? addDays(start, REPORT_CHUNK_DAYS - 1) : range.to;
        for (const r of await this.report(auth, account, quoraLevel, [idKey, "startDate", ...METRIC_FIELDS], start, end)) {
          const id = r[idKey];
          const date = String(r.startDate ?? r.date ?? "").slice(0, 10);
          if (id == null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
          out.push({
            date,
            level,
            externalId: String(id),
            impressions: Number(r.impressions ?? 0),
            clicks: Number(r.clicks ?? 0),
            spend: Number(r.spend ?? 0),
            conversions: Number(r.conversions ?? 0),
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
