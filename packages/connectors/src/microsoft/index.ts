/**
 * Microsoft Advertising (Bing Ads) connector using the v13 REST (JSON) endpoints.
 * Docs: https://learn.microsoft.com/advertising/guides/
 *
 * Reporting is asynchronous: submit a report request, poll until it is ready,
 * then download a zipped CSV.
 */
import type { BuilderDraft, BuilderOptions, EntityStatus, TargetingKind, TargetingSearchResult } from "@ashniva/shared";
import { unzipSync, strFromU8 } from "fflate";
import { ConnectorError, expiredGrant, noRowsUnlessFatal, type ConnectorErrorCode } from "../errors";
import { codeFromStatus, MAX_PAGES, requestJson } from "../http";
import { ianaTimeZone } from "./timezones";
import type {
  AccountBilling,
  AccountRef,
  AccountStructure,
  AdPlatformConnector,
  BuilderAsset,
  ConnectorAuth,
  ExternalAdAccount,
  ExternalMetricRow,
  MetricLevel,
  OAuthTokens,
} from "../types";
import { microsoftBuilderOptions, microsoftCreateCampaign, microsoftSearchTargeting, type MicrosoftApi } from "./builder";

export interface MicrosoftConfig {
  clientId?: string;
  clientSecret?: string;
  developerToken?: string;
  /** Azure AD tenant; "common" supports both work and personal Microsoft accounts. */
  tenant: string;
}

const SCOPES = ["https://ads.microsoft.com/msads.manage", "offline_access"];
const CAMPAIGN_API = "https://campaign.api.bingads.microsoft.com/CampaignManagement/v13";
const CUSTOMER_API = "https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13";
const REPORTING_API = "https://reporting.api.bingads.microsoft.com/Reporting/v13";

type Row = Record<string, any>;

export function mapMicrosoftStatus(status: string | undefined): EntityStatus {
  switch (status) {
    case "Active":
      return "ACTIVE";
    case "Deleted":
      return "REMOVED";
    default:
      return "PAUSED";
  }
}

/** Minimal CSV parser for Microsoft's report files (quoted fields, no embedded newlines). */
function parseCsv(text: string): Row[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
  const split = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = !quoted;
      } else if (ch === "," && !quoted) {
        out.push(cur);
        cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const [header, ...rows] = lines;
  if (!header) return [];
  const cols = split(header);
  return rows.map((l) => Object.fromEntries(split(l).map((v, i) => [cols[i], v])));
}

/** Fault error codes (https://learn.microsoft.com/advertising/guides/operation-error-codes). */
const MS_FAULT_CODES: Record<number, ConnectorErrorCode> = {
  105: "AUTH_EXPIRED", // InvalidCredentials
  106: "PERMISSION_DENIED", // UserIsNotAuthorized
  109: "AUTH_EXPIRED", // AuthenticationTokenExpired
  117: "RATE_LIMITED", // CallRateExceeded
};

const num = (v: unknown) => Number(String(v ?? "0").replace(/,/g, "")) || 0;

export class MicrosoftAdsConnector implements AdPlatformConnector {
  readonly platform = "MICROSOFT" as const;

  constructor(private readonly config: MicrosoftConfig) {}

  isConfigured() {
    return Boolean(this.config.clientId && this.config.clientSecret && this.config.developerToken);
  }

  /**
   * Bing Ads faults (AdApiFaultDetail.Errors[], ApiFaultDetail.OperationErrors[]) usually come back
   * as HTTP 500/400; the fault's error Code says what happened, so it wins over the HTTP status
   * (handle-service-errors-exceptions doc).
   */
  private mapError = (status: number, body: unknown) => {
    type FaultError = { Code?: number | string; Message?: string };
    const b = body as { Errors?: FaultError[]; OperationErrors?: FaultError[]; error_description?: string; Message?: string };
    const errors = [...(b?.Errors ?? []), ...(b?.OperationErrors ?? [])];
    const code = errors.map((e) => MS_FAULT_CODES[Number(e.Code)]).find(Boolean) ?? codeFromStatus(status);
    return new ConnectorError(
      code,
      errors[0]?.Message ?? b?.Message ?? b?.error_description ?? `Microsoft Advertising error (${status})`,
      body,
    );
  };

  private api<T>(url: string, auth: ConnectorAuth, body: unknown, account?: AccountRef, method: "POST" | "PUT" | "DELETE" = "POST") {
    if (!this.config.developerToken) {
      throw new ConnectorError("NOT_CONFIGURED", "Microsoft Advertising developer token is missing. Paste it in Platform admin → API keys.");
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${auth.accessToken}`,
      DeveloperToken: this.config.developerToken,
    };
    if (account) {
      const customerId = account.meta?.customerId;
      if (customerId == null || customerId === "") {
        throw new ConnectorError(
          "INVALID_REQUEST",
          "Microsoft Ads customer id is missing for this account. Disconnect and connect Microsoft Ads again.",
        );
      }
      headers.CustomerAccountId = account.externalId;
      headers.CustomerId = String(customerId);
    }
    return requestJson<T>(url, { method, headers, body }, (status, resBody) => {
      const err = this.mapError(status, resBody);
      // NullRequest (100) means the API could not bind the body; the path pinpoints which call.
      if (/request message is null/i.test(err.message)) {
        return new ConnectorError(err.code, `${err.message} (${new URL(url).pathname})`, err.details);
      }
      return err;
    });
  }

  /** Campaign and reporting calls need CustomerId. Older connections may not have saved it. */
  private async withCustomer(auth: ConnectorAuth, account: AccountRef): Promise<AccountRef> {
    if (account.meta?.customerId != null && account.meta.customerId !== "") return account;
    // SearchAccounts returns ParentCustomerId in one call (GetAccountsInfo does not).
    const { Accounts = [] } = await this.api<{ Accounts?: Row[] }>(`${CUSTOMER_API}/Accounts/Search`, auth, {
      Predicates: [{ Field: "AccountId", Operator: "Equals", Value: String(account.externalId) }],
      PageInfo: { Index: 0, Size: 1 },
    });
    const customerId = Accounts[0]?.ParentCustomerId;
    if (customerId == null || customerId === "") {
      throw new ConnectorError(
        "INVALID_REQUEST",
        "Microsoft Ads could not find the customer id for this account. Disconnect and connect Microsoft Ads again.",
      );
    }
    return { ...account, meta: { ...(account.meta ?? {}), customerId } };
  }

  getAuthUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    if (!this.isConfigured()) throw new ConnectorError("NOT_CONFIGURED", "Microsoft Advertising credentials are not configured.");
    const u = new URL(`https://login.microsoftonline.com/${this.config.tenant}/oauth2/v2.0/authorize`);
    u.searchParams.set("client_id", this.config.clientId!);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("response_mode", "query");
    u.searchParams.set("scope", SCOPES.join(" "));
    u.searchParams.set("state", state);
    return u.toString();
  }

  private async token(body: Record<string, string>): Promise<OAuthTokens> {
    const res = await requestJson<{ access_token: string; refresh_token?: string; expires_in: number; scope?: string }>(
      `https://login.microsoftonline.com/${this.config.tenant}/oauth2/v2.0/token`,
      {
        method: "POST",
        form: true,
        body: { client_id: this.config.clientId!, client_secret: this.config.clientSecret!, scope: SCOPES.join(" "), ...body },
      },
      this.mapError,
    );
    return {
      accessToken: res.access_token,
      refreshToken: res.refresh_token,
      expiresAt: new Date(Date.now() + res.expires_in * 1000),
      scopes: res.scope?.split(" ") ?? SCOPES,
    };
  }

  exchangeCode({ code, redirectUri }: { code: string; redirectUri: string }) {
    return this.token({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  }

  refreshTokens(refreshToken: string) {
    // An expired or revoked refresh token is 400 invalid_grant: an expired login, not a bad request.
    return this.token({ grant_type: "refresh_token", refresh_token: refreshToken }).catch(expiredGrant);
  }

  async getUser(auth: ConnectorAuth) {
    const res = await this.api<{ User?: Row }>(`${CUSTOMER_API}/User/Query`, auth, { UserId: null });
    const u = res.User ?? {};
    return { id: String(u.Id ?? "microsoft"), name: [u.Name?.FirstName, u.Name?.LastName].filter(Boolean).join(" ") || u.UserName || "Microsoft user" };
  }

  async listAdAccounts(auth: ConnectorAuth): Promise<ExternalAdAccount[]> {
    // SearchAccounts returns ParentCustomerId (required as the CustomerId header on campaign/reporting
    // calls). GetAccountsInfo alone does not. https://learn.microsoft.com/advertising/guides/get-started
    const { id: userId } = await this.getUser(auth);
    const out: ExternalAdAccount[] = [];
    const pageSize = 1000;
    for (let index = 0; index < MAX_PAGES; index++) {
      const { Accounts = [] } = await this.api<{ Accounts?: Row[] }>(`${CUSTOMER_API}/Accounts/Search`, auth, {
        Predicates: [{ Field: "UserId", Operator: "Equals", Value: String(userId) }],
        Ordering: [{ Field: "Id", Order: "Ascending" }],
        PageInfo: { Index: index, Size: pageSize },
      });
      for (const a of Accounts) {
        out.push({
          externalId: String(a.Id),
          name: a.Name ?? `Microsoft Ads ${a.Id}`,
          currency: a.CurrencyCode ?? "USD",
          // AccountRef.timezone is IANA; createCampaign maps it back to Microsoft's value.
          timezone: ianaTimeZone(a.TimeZone),
          status: a.AccountLifeCycleStatus ?? "Active",
          meta: { customerId: a.ParentCustomerId ?? null, number: a.Number },
        });
      }
      if (Accounts.length < pageSize) break;
    }
    return out;
  }

  async fetchStructure(auth: ConnectorAuth, account: AccountRef): Promise<AccountStructure> {
    account = await this.withCustomer(auth, account);
    const accountId = Number(account.externalId);
    const { Campaigns = [] } = await this.api<{ Campaigns?: Row[] }>(
      `${CAMPAIGN_API}/Campaigns/QueryByAccountId`,
      auth,
      // REST CampaignType is a flags enum: comma-separated string on the wire (msads CampaignType.php).
      // SOAP used spaces; a JSON array also fails to bind and returns NullRequest.
      {
        AccountId: String(accountId),
        CampaignType: "Search,Shopping,Audience,PerformanceMax",
      },
      account,
    );
    const structure: AccountStructure = { campaigns: [], adGroups: [], ads: [] };
    for (const c of Campaigns) {
      structure.campaigns.push({
        externalId: String(c.Id),
        name: c.Name,
        status: mapMicrosoftStatus(c.Status),
        deliveryStatus: c.Status ?? null,
        objective: c.CampaignType ?? null,
        dailyBudget: c.BudgetType?.startsWith("Daily") ? num(c.DailyBudget) : null,
        lifetimeBudget: null,
        startDate: null,
        endDate: null,
        updatedAt: null,
        raw: { budgetType: c.BudgetType, budgetId: c.BudgetId ?? null },
      });
      const { AdGroups = [] } = await this.api<{ AdGroups?: Row[] }>(
        `${CAMPAIGN_API}/AdGroups/QueryByCampaignId`,
        auth,
        { CampaignId: c.Id },
        account,
      );
      for (const g of AdGroups) {
        structure.adGroups.push({
          externalId: String(g.Id),
          campaignExternalId: String(c.Id),
          name: g.Name,
          status: mapMicrosoftStatus(g.Status),
          dailyBudget: null,
          bidStrategy: g.BiddingScheme?.Type ?? null,
          targeting: null,
          raw: {},
        });
        const { Ads = [] } = await this.api<{ Ads?: Row[] }>(
          `${CAMPAIGN_API}/Ads/QueryByAdGroupId`,
          auth,
          { AdGroupId: g.Id, AdTypes: ["ResponsiveSearch", "ExpandedText", "ResponsiveAd"] },
          account,
        ).catch((err) => ({ Ads: noRowsUnlessFatal<Row>(err) }));
        for (const ad of Ads) {
          structure.ads.push({
            externalId: `${g.Id}~${ad.Id}`,
            adGroupExternalId: String(g.Id),
            campaignExternalId: String(c.Id),
            name: ad.Headlines?.[0]?.Asset?.Text ?? `${ad.Type ?? "Ad"} #${ad.Id}`,
            status: mapMicrosoftStatus(ad.Status),
            headline: ad.Headlines?.[0]?.Asset?.Text ?? null,
            body: ad.Descriptions?.[0]?.Asset?.Text ?? null,
            thumbnailUrl: null,
            finalUrl: ad.FinalUrls?.[0] ?? null,
            raw: { type: ad.Type },
          });
        }
      }
    }
    return structure;
  }

  /** Submits a report, waits for it, and returns its rows. */
  private async runReport(auth: ConnectorAuth, account: AccountRef, type: string, columns: string[], range: { from: string; to: string }) {
    account = await this.withCustomer(auth, account);
    const [fy, fm, fd] = range.from.split("-").map(Number);
    const [ty, tm, td] = range.to.split("-").map(Number);
    const submit = await this.api<{ ReportRequestId: string }>(
      `${REPORTING_API}/GenerateReport/Submit`,
      auth,
      {
        ReportRequest: {
          Type: type,
          Format: "Csv",
          ExcludeReportHeader: true,
          ExcludeReportFooter: true,
          ReturnOnlyCompleteData: false,
          Aggregation: "Daily",
          Columns: columns,
          Scope: { AccountIds: [Number(account.externalId)] },
          Time: {
            CustomDateRangeStart: { Year: fy, Month: fm, Day: fd },
            CustomDateRangeEnd: { Year: ty, Month: tm, Day: td },
          },
        },
      },
      account,
    );

    for (let attempt = 0; attempt < 30; attempt++) {
      const poll = await this.api<{ ReportRequestStatus: { Status: string; ReportDownloadUrl?: string } }>(
        `${REPORTING_API}/GenerateReport/Poll`,
        auth,
        { ReportRequestId: submit.ReportRequestId },
        account,
      );
      const s = poll.ReportRequestStatus;
      if (s.Status === "Success") {
        if (!s.ReportDownloadUrl) return []; // no data in range
        let res: Response;
        try {
          res = await fetch(s.ReportDownloadUrl, { signal: AbortSignal.timeout(60_000) });
        } catch (err) {
          throw new ConnectorError("PLATFORM_ERROR", "Couldn't download the Microsoft Advertising report.", String(err));
        }
        // An expired or failed download URL answers with an XML error, not a zip.
        if (!res.ok) throw new ConnectorError("PLATFORM_ERROR", `Couldn't download the Microsoft Advertising report (${res.status}).`, await res.text().catch(() => null));
        let files: Record<string, Uint8Array>;
        try {
          files = unzipSync(new Uint8Array(await res.arrayBuffer()));
        } catch (err) {
          throw new ConnectorError("PLATFORM_ERROR", "The Microsoft Advertising report download wasn't a valid zip.", String(err));
        }
        const first = Object.values(files)[0];
        return first ? parseCsv(strFromU8(first)) : [];
      }
      if (s.Status === "Error") throw new ConnectorError("PLATFORM_ERROR", "Microsoft Advertising report failed.");
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new ConnectorError("PLATFORM_ERROR", "Microsoft Advertising report timed out.");
  }

  async fetchMetrics(auth: ConnectorAuth, account: AccountRef, range: { from: string; to: string }) {
    const base = ["TimePeriod", "Impressions", "Clicks", "Spend", "Conversions", "Revenue"];
    const reports: [MetricLevel, string, string[], (r: Row) => string][] = [
      ["CAMPAIGN", "CampaignPerformanceReportRequest", ["CampaignId", ...base], (r) => r.CampaignId],
      ["AD_GROUP", "AdGroupPerformanceReportRequest", ["AdGroupId", ...base], (r) => r.AdGroupId],
      ["AD", "AdPerformanceReportRequest", ["AdGroupId", "AdId", ...base], (r) => `${r.AdGroupId}~${r.AdId}`],
    ];
    const out: ExternalMetricRow[] = [];
    for (const [level, type, columns, idOf] of reports) {
      // All conversions, view-through and all revenue on top; a report that refuses one asks again for the basics.
      let rows: Row[];
      let withExtras = true;
      try {
        rows = await this.runReport(auth, account, type, [...columns, "AllConversions", "ViewThroughConversions", "AllRevenue"], range);
      } catch (err) {
        if (!(err instanceof ConnectorError) || err.code !== "INVALID_REQUEST") throw err;
        withExtras = false;
        rows = await this.runReport(auth, account, type, columns, range);
      }
      for (const r of rows) {
        out.push({
          date: String(r.TimePeriod).slice(0, 10),
          level,
          externalId: String(idOf(r)),
          impressions: num(r.Impressions),
          clicks: num(r.Clicks),
          spend: num(r.Spend),
          conversions: num(r.Conversions),
          conversionValue: num(r.Revenue),
          videoViews: 0,
          extra: withExtras ? { allConversions: num(r.AllConversions), viewThroughConversions: num(r.ViewThroughConversions), allRevenue: num(r.AllRevenue) } : null,
        });
      }
    }
    return out;
  }

  private updateCampaign(auth: ConnectorAuth, account: AccountRef, campaign: Row) {
    return this.api(`${CAMPAIGN_API}/Campaigns`, auth, { AccountId: Number(account.externalId), Campaigns: [campaign] }, account, "PUT");
  }

  async setCampaignStatus(auth: ConnectorAuth, account: AccountRef, campaign: { externalId: string }, status: "ACTIVE" | "PAUSED") {
    account = await this.withCustomer(auth, account);
    await this.updateCampaign(auth, account, { Id: Number(campaign.externalId), Status: status === "ACTIVE" ? "Active" : "Paused" });
  }

  /**
   * Payment state from the account's AccountFinancialStatus (Customer Management Account/Query).
   * Microsoft has no account spending limit to read here; insertion orders are invoice-only.
   * https://learn.microsoft.com/en-us/advertising/customer-management-service/accountfinancialstatus
   */
  async getBilling(auth: ConnectorAuth, account: AccountRef & { currency: string }): Promise<AccountBilling> {
    const { Account: a = {} } = await this.api<{ Account?: Row }>(`${CUSTOMER_API}/Account/Query`, auth, { AccountId: Number(account.externalId) });
    return { spendLimit: null, spentTowardLimit: null, balanceDue: null, fundsRemaining: null, ...microsoftBillingHealth(a.AccountFinancialStatus, a.AccountLifeCycleStatus) };
  }

  async setCampaignDailyBudget(
    auth: ConnectorAuth,
    account: AccountRef,
    campaign: { externalId: string; raw?: Record<string, unknown> | null },
    amount: number,
  ) {
    if (campaign.raw?.budgetId) {
      throw new ConnectorError("UNSUPPORTED", "This campaign uses a shared budget. Edit it in Microsoft Advertising.");
    }
    account = await this.withCustomer(auth, account);
    await this.updateCampaign(auth, account, { Id: Number(campaign.externalId), DailyBudget: amount });
  }

  /** API calls used by the campaign builder. */
  private builderApi(auth: ConnectorAuth, account: AccountRef): MicrosoftApi {
    return {
      call: (path, body, method = "POST") => this.api(`${CAMPAIGN_API}${path}`, auth, body, account, method),
      download: async (url) => {
        const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
        if (!res.ok) throw new ConnectorError("PLATFORM_ERROR", `Couldn't download Microsoft's locations file (${res.status}).`);
        return res.text();
      },
    };
  }

  async getBuilderOptions(auth: ConnectorAuth, account: AccountRef): Promise<BuilderOptions> {
    account = await this.withCustomer(auth, account);
    return microsoftBuilderOptions(this.builderApi(auth, account), account.externalId);
  }

  async searchTargeting(auth: ConnectorAuth, account: AccountRef, kind: TargetingKind, query: string): Promise<TargetingSearchResult[]> {
    account = await this.withCustomer(auth, account);
    return microsoftSearchTargeting(this.builderApi(auth, account), kind, query);
  }

  async createCampaign(
    auth: ConnectorAuth,
    account: AccountRef & { currency: string; timezone?: string | null },
    draft: BuilderDraft,
    assets: Map<string, BuilderAsset>,
  ): Promise<AccountStructure> {
    account = { ...account, ...(await this.withCustomer(auth, account)) };
    return microsoftCreateCampaign(this.builderApi(auth, account), account, draft, assets);
  }
}

/** AccountFinancialStatus (and a suspended or paused lifecycle) as billing health. */
export function microsoftBillingHealth(financial: string | undefined, lifecycle: string | undefined): Pick<AccountBilling, "health" | "note"> {
  if (lifecycle === "Suspended") return { health: "blocked", note: "Microsoft suspended this account." };
  if (lifecycle === "Inactive") return { health: "blocked", note: "This account is inactive." };
  if (financial === "Hold" || financial === "SoldToOnlyOnHold" || financial === "SoldToAndBillToOnHold") {
    return { health: "blocked", note: "Billing hold. Ads stop until the payment issue is fixed in Microsoft Advertising." };
  }
  if (financial === "CreditWarning" || financial === "Warning") return { health: "attention", note: "Microsoft flagged a payment problem." };
  if (financial === "PendingCreditCheck" || financial === "ProposalsPendingCreditCheck") return { health: "attention", note: "Credit check pending." };
  if (lifecycle === "Pause") return { health: "attention", note: "This account is paused." };
  return financial === "ClearFinancialStatus" ? { health: "ok", note: null } : { health: "unknown", note: null };
}
