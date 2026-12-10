/**
 * Sample-data connector. Produces realistic, deterministic campaigns and
 * daily metrics so new workspaces can explore the product before their ad
 * platform API access is approved. Same input → same numbers on every sync.
 */
import {
  addDays,
  eachDay,
  type BuilderDraft,
  type BuilderOptions,
  type Platform,
  type TargetingKind,
  type TargetingSearchResult,
} from "@ashniva/shared";
import { builderZone, dayIn } from "../builder-values";
import { ConnectorError } from "../errors";
import type {
  AccountBilling,
  AccountRef,
  AccountStructure,
  AdPlatformConnector,
  DataManagerRequestStatus,
  ExternalAdAccount,
  ExternalMetricRow,
  OAuthTokens,
} from "../types";
import { demoBuilderOptions, demoCreateCampaign, demoSearchTargeting } from "./builder";
import { DEMO_ACCOUNTS, demoIds as ids, type DemoAccountSpec, type DemoCampaignSpec } from "./catalog";
import { DEMO_LEAD_DAYS, generateDemoLeads } from "./leads";
import { between } from "./random";

export { DEMO_ACCOUNTS } from "./catalog";

/** Platforms whose API cannot change campaigns, so their sample accounts can't either. */
const READ_ONLY_PLATFORMS = new Set<Platform>(["QUORA"]);

/** Platforms that have sample data. */
export const DEMO_PLATFORMS = Object.keys(DEMO_ACCOUNTS) as Platform[];

/** The sample Shopify store (LTV report): no ads of its own, so syncing it brings no campaigns; its orders come from shopify-orders.ts. */
const SAMPLE_SHOPIFY_STORE: DemoAccountSpec = { externalId: "ashniva-retail.myshopify.com", name: "Ashniva Retail (sample store)", currency: "INR", timezone: "Asia/Kolkata", campaigns: [] };

function findAccount(externalId: string): DemoAccountSpec {
  const acc = Object.values(DEMO_ACCOUNTS).find((a) => a?.externalId === externalId) ?? (externalId === SAMPLE_SHOPIFY_STORE.externalId ? SAMPLE_SHOPIFY_STORE : undefined);
  if (!acc) throw new ConnectorError("INVALID_REQUEST", `Unknown sample account ${externalId}`);
  return acc;
}

/** Spend multiplier for a date: weekly rhythm, gentle growth and a festive bump. */
function dayFactor(date: string, key: string) {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = d.getUTCDay();
  const weekly = [0.86, 1.02, 1.04, 1.03, 1.06, 1.1, 0.92][dow]!;
  const daysAgo = (Date.now() - d.getTime()) / 86_400_000;
  const growth = 1 + Math.max(0, 90 - daysAgo) * 0.0025;
  const noise = between(`${key}|${date}|n`, 0.84, 1.16);
  return weekly * growth * noise;
}

interface DayMetrics {
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  conversionValue: number;
  videoViews: number;
}

function campaignDay(c: DemoCampaignSpec, campaignId: string, date: string, today: string): DayMetrics | null {
  const start = addDays(today, -c.startedDaysAgo);
  if (date < start || date > today) return null;
  // Paused sample campaigns stopped delivering 12 days ago.
  if (c.status === "PAUSED" && date > addDays(today, -12)) return null;

  const spend = Math.round(c.dailyBudget * between(`${campaignId}|${date}|pace`, 0.78, 0.99) * dayFactor(date, campaignId) * 100) / 100;
  const cpm = c.cpm * between(`${campaignId}|${date}|cpm`, 0.88, 1.14);
  const impressions = Math.round((spend / cpm) * 1000);
  const clicks = Math.round(impressions * c.ctr * between(`${campaignId}|${date}|ctr`, 0.85, 1.15));
  const conversions = Math.round(clicks * c.cvr * between(`${campaignId}|${date}|cvr`, 0.7, 1.3) * 10) / 10;
  const conversionValue = Math.round(conversions * c.aov * between(`${campaignId}|${date}|aov`, 0.85, 1.2));
  const videoViews = Math.round(impressions * (c.videoRate ?? 0) * between(`${campaignId}|${date}|vv`, 0.85, 1.1));
  return { impressions, clicks, spend, conversions, conversionValue, videoViews };
}

/** Splits a day's totals across children by weight, keeping integer metrics whole and sums exact. */
function split(total: DayMetrics, weights: number[]): DayMetrics[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map(() => ({ impressions: 0, clicks: 0, spend: 0, conversions: 0, conversionValue: 0, videoViews: 0 }));
  for (const key of Object.keys(total) as (keyof DayMetrics)[]) {
    const round = key === "impressions" || key === "clicks" || key === "videoViews"
      ? Math.round
      : (v: number) => Math.round(v * 100) / 100;
    let assigned = 0;
    weights.forEach((w, i) => {
      // The last child takes the remainder so children always sum to the parent.
      const v = i === weights.length - 1 ? round(total[key] - assigned) : round((total[key] * w) / sum);
      parts[i]![key] = Math.max(0, v);
      assigned += v;
    });
  }
  return parts;
}

/** Today's calendar day in the ad account's zone: report dates are account-local (ExternalMetricRow.date). */
function accountToday(account: { timezone?: string | null }, now = new Date()) {
  return dayIn(now, builderZone(account));
}

export function generateDemoStructure(accountExternalId: string): AccountStructure {
  const account = findAccount(accountExternalId);
  const today = accountToday(account);
  const structure: AccountStructure = { campaigns: [], adGroups: [], ads: [] };

  for (const c of account.campaigns) {
    const id = ids(account, c);
    structure.campaigns.push({
      externalId: id.campaign,
      name: c.name,
      status: c.status,
      deliveryStatus: c.status === "ACTIVE" ? "ACTIVE" : "CAMPAIGN_PAUSED",
      objective: c.objective,
      dailyBudget: c.dailyBudget,
      lifetimeBudget: null,
      startDate: addDays(today, -c.startedDaysAgo),
      endDate: null,
      updatedAt: null,
      raw: { daily_budget: c.dailyBudget, sample: true },
    });
    c.groups.forEach((g, gi) => {
      structure.adGroups.push({
        externalId: id.group(gi),
        campaignExternalId: id.campaign,
        name: g,
        status: c.status,
        dailyBudget: null,
        bidStrategy: "LOWEST_COST",
        targeting: null,
        raw: { sample: true },
      });
      c.ads.forEach((ad, ai) => {
        structure.ads.push({
          externalId: id.ad(gi, ai),
          adGroupExternalId: id.group(gi),
          campaignExternalId: id.campaign,
          name: ad.name,
          status: c.status,
          headline: ad.headline,
          body: ad.body,
          thumbnailUrl: null,
          finalUrl: "https://example.com/collections/festive",
          raw: { sample: true },
        });
      });
    });
  }
  return structure;
}

export function generateDemoMetrics(accountExternalId: string, range: { from: string; to: string }): ExternalMetricRow[] {
  const account = findAccount(accountExternalId);
  const today = accountToday(account);
  const rows: ExternalMetricRow[] = [];

  for (const c of account.campaigns) {
    const id = ids(account, c);
    for (const date of eachDay(range.from, range.to)) {
      const day = campaignDay(c, id.campaign, date, today);
      if (!day) continue;
      rows.push({ date, level: "CAMPAIGN", externalId: id.campaign, ...day });

      const groupWeights = c.groups.map((_, gi) => between(`${id.group(gi)}|w`, 0.6, 1.4) * between(`${id.group(gi)}|${date}`, 0.85, 1.15));
      split(day, groupWeights).forEach((g, gi) => {
        rows.push({ date, level: "AD_GROUP", externalId: id.group(gi), ...g });
        const adWeights = c.ads.map((_, ai) => between(`${id.ad(gi, ai)}|w`, 0.4, 1.6));
        split(g, adWeights).forEach((a, ai) => {
          rows.push({ date, level: "AD", externalId: id.ad(gi, ai), ...a });
        });
      });
    }
  }
  return rows;
}

/** Sample leads for an account, matching its generated ad-level conversions. */
export function generateDemoLeadsFor(accountExternalId: string, params: { since: Date | null; now?: Date }) {
  const account = findAccount(accountExternalId);
  const now = params.now ?? new Date();
  const today = accountToday(account, now);
  const rows = generateDemoMetrics(accountExternalId, { from: addDays(today, -(DEMO_LEAD_DAYS - 1)), to: today });
  return generateDemoLeads(account, rows, { since: params.since, now });
}

/** Platforms whose real API lets us set an account limit (PLATFORM_BILLING.accountLimit). */
const DEMO_LIMIT_PLATFORMS = new Set<Platform>(["META", "GOOGLE"]);
/** Sample account limits set from the app, by account id (null = removed). */
const demoLimits = new Map<string, number | null>();
/** Places excluded from sample campaigns by geo holdout tests, by campaign external id. */
export const demoExclusions = new Map<string, string[]>();
/** Ad / ad group statuses set through the demo connector, by external id (tests read it). */
export const demoEntityStatus = new Map<string, "ACTIVE" | "PAUSED">();
/** Test hook: forgets sample limits set with setSpendLimit. */
export const resetDemoBilling = () => demoLimits.clear();

/**
 * Sample Data Manager requests: the id carries the record count ("sample-<count>-<uuid>"), and a check reports every
 * record accepted unless a test says otherwise with setDemoRequestStatus.
 */
type DemoRequestStatus = (requestId: string, recordCount: number) => DataManagerRequestStatus | Promise<DataManagerRequestStatus>;
let demoRequestStatus: DemoRequestStatus | null = null;
/** Test hook: what checking a sample Data Manager request reports (null: every record accepted). */
export const setDemoRequestStatus = (fn: DemoRequestStatus | null) => {
  demoRequestStatus = fn;
};
const demoRequestId = (records: number) => `sample-${records}-${globalThis.crypto.randomUUID()}`;
/** Google samples on the Data Manager path get a request id, as a live upload would. */
const demoDataManager = (platform: Platform, api: string | undefined, records: number) =>
  platform !== "GOOGLE" ? {} : (api ?? "DATA_MANAGER") === "DATA_MANAGER" ? { api: "DATA_MANAGER", requestIds: [demoRequestId(records)] } : { api };

export class DemoConnector implements AdPlatformConnector {
  constructor(readonly platform: Platform) {}

  isConfigured() {
    return Boolean(DEMO_ACCOUNTS[this.platform]);
  }

  getAuthUrl(): string {
    throw new ConnectorError("UNSUPPORTED", "Sample accounts do not use OAuth.");
  }

  async exchangeCode(): Promise<OAuthTokens> {
    throw new ConnectorError("UNSUPPORTED", "Sample accounts do not use OAuth.");
  }

  async refreshTokens() {
    return null;
  }

  async getUser() {
    return { id: `sample-${this.platform.toLowerCase()}`, name: "Sample data" };
  }

  async listAdAccounts(): Promise<ExternalAdAccount[]> {
    const a = DEMO_ACCOUNTS[this.platform];
    if (!a) return [];
    return [{ externalId: a.externalId, name: a.name, currency: a.currency, timezone: a.timezone, status: "ACTIVE", meta: { sample: true } }];
  }

  async fetchStructure(_auth: unknown, account: AccountRef) {
    return generateDemoStructure(account.externalId);
  }

  async fetchMetrics(_auth: unknown, account: AccountRef, range: { from: string; to: string }) {
    return generateDemoMetrics(account.externalId, range);
  }

  /** Sample accounts only pretend to send: nothing leaves Ashniva. */
  /** Google samples echo the API the workspace picked, so the event log shows which path a live send would take. */
  async sendConversions(_auth: unknown, _datasetId: string, events: unknown[], _testEventCode?: string | null, options: { api?: string } = {}) {
    return { received: events.length, response: { events_received: events.length, simulated: true, ...demoDataManager(this.platform, options.api, events.length) } };
  }

  /** Sample customer lists: nothing leaves Ashniva; the id is made up from the account and name. */
  async createCustomerAudience(_auth: unknown, account: { externalId: string }, input: { name: string }) {
    let h = 0;
    for (const ch of `${account.externalId}:${input.name}:${Date.now()}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return { id: `23${String(h).padStart(10, "0")}` };
  }

  async addAudienceMembers(_auth: unknown, _account: unknown, _audienceId: string, members: { email?: string | null; phone?: string | null }[], options: { api?: string } = {}) {
    const received = members.filter((m) => m.email || m.phone).length;
    return { received, response: { num_received: received, simulated: true, ...demoDataManager(this.platform, options.api, received) } };
  }

  async removeAudienceMembers(_auth: unknown, _account: unknown, _audienceId: string, members: { email?: string | null; phone?: string | null }[], options: { api?: string } = {}) {
    const received = members.filter((m) => m.email || m.phone).length;
    return { received, response: { num_received: received, simulated: true, ...demoDataManager(this.platform, options.api, received) } };
  }

  async retrieveRequestStatus(_auth: unknown, requestId: string): Promise<DataManagerRequestStatus> {
    const records = Number(/^sample-(\d+)-/.exec(requestId)?.[1] ?? 0);
    if (demoRequestStatus) return demoRequestStatus(requestId, records);
    return { state: "SUCCESS", recordCount: records, failedCount: 0, errors: [], warnings: [] };
  }

  async listDatasets(_auth: unknown, account: { externalId: string }) {
    return [{ id: `9${account.externalId.replace(/\D/g, "").padEnd(14, "0").slice(0, 14)}`, name: "Sample CRM dataset" }];
  }

  /** Sample form leads for this platform's lead-gen campaigns (none for platforms without one). */
  async fetchLeads(_auth: unknown, params: { since: Date | null }) {
    const account = DEMO_ACCOUNTS[this.platform];
    if (!account?.campaigns.some((c) => c.leadForm)) return [];
    return generateDemoLeadsFor(account.externalId, params);
  }

  /**
   * Sample billing. Meta and Google samples have an account limit (Meta spend cap, Google
   * account budget) sized to the month's sample spend, and Meta an unpaid balance of the
   * last three days; a limit set here is kept in memory, like an edit on the platform.
   */
  async getBilling(_auth: unknown, ref: AccountRef & { currency: string }): Promise<AccountBilling> {
    const account = findAccount(ref.externalId);
    const none: AccountBilling = { spendLimit: null, spentTowardLimit: null, balanceDue: null, fundsRemaining: null, health: "ok", note: null };
    if (!DEMO_LIMIT_PLATFORMS.has(this.platform)) return none;
    const today = accountToday(account);
    const spendSince = (from: string) =>
      Math.round(generateDemoMetrics(account.externalId, { from, to: today }).reduce((sum, r) => sum + (r.level === "CAMPAIGN" ? r.spend : 0), 0) * 100) / 100;
    const monthSpend = spendSince(`${today.slice(0, 7)}-01`);
    const spendLimit = demoLimits.has(account.externalId) ? demoLimits.get(account.externalId)! : Math.ceil((monthSpend * 1.6 + 1) / 10_000) * 10_000;
    const used = spendLimit ? monthSpend / spendLimit : 0;
    return {
      spendLimit,
      spentTowardLimit: monthSpend,
      balanceDue: this.platform === "META" ? spendSince(addDays(today, -2)) : null,
      fundsRemaining: this.platform === "GOOGLE" && spendLimit != null ? Math.max(0, Math.round((spendLimit - monthSpend) * 100) / 100) : null,
      ...(used >= 1
        ? { health: "blocked" as const, note: "Spending limit reached. Ads are paused until it's raised." }
        : used >= 0.9
          ? { health: "attention" as const, note: `${Math.floor(used * 100)}% of the spending limit used.` }
          : { health: "ok" as const, note: null }),
    };
  }

  async setSpendLimit(_auth: unknown, ref: AccountRef & { currency: string }, amount: number | null) {
    if (!DEMO_LIMIT_PLATFORMS.has(this.platform)) {
      throw new ConnectorError("UNSUPPORTED", "This platform has no account spending limit. Use the monthly budget instead.");
    }
    findAccount(ref.externalId);
    demoLimits.set(ref.externalId, amount);
  }

  // Changes to sample campaigns are applied to our database only.
  /** Sample accounts behave like the real API: Quora's is read-only, so it refuses pauses and budgets too. */
  async setCampaignStatus() {
    if (READ_ONLY_PLATFORMS.has(this.platform)) throw new ConnectorError("UNSUPPORTED", `${this.platform === "QUORA" ? "Quora" : this.platform}'s Ads API is read-only: pause and resume in its own ads manager.`);
  }
  async setCampaignDailyBudget() {
    if (READ_ONLY_PLATFORMS.has(this.platform)) throw new ConnectorError("UNSUPPORTED", `${this.platform === "QUORA" ? "Quora" : this.platform}'s Ads API is read-only: change budgets in its own ads manager.`);
  }
  /** Sample ads and ad groups: the status is mirrored in the app only (nothing leaves the app). */
  async setAdStatus(_auth: unknown, _account: AccountRef, ad: { externalId: string }, status: "ACTIVE" | "PAUSED") {
    if (READ_ONLY_PLATFORMS.has(this.platform)) throw new ConnectorError("UNSUPPORTED", `${this.platform === "QUORA" ? "Quora" : this.platform}'s Ads API is read-only: pause and resume ads in its own ads manager.`);
    demoEntityStatus.set(ad.externalId, status);
  }
  async setAdGroupStatus(_auth: unknown, _account: AccountRef, adGroup: { externalId: string }, status: "ACTIVE" | "PAUSED") {
    if (READ_ONLY_PLATFORMS.has(this.platform)) throw new ConnectorError("UNSUPPORTED", `${this.platform === "QUORA" ? "Quora" : this.platform}'s Ads API is read-only: pause and resume ad groups in its own ads manager.`);
    demoEntityStatus.set(adGroup.externalId, status);
  }

  /**
   * Geo holdouts on sample campaigns: the excluded places are remembered here only (nothing leaves the app).
   * Like the real connectors it hands back what it had before, and restores exactly that.
   */
  async setCampaignLocationExclusions(_auth: unknown, _account: AccountRef, campaign: { externalId: string }, exclusions: { level: string; names: string[] } | null, restore?: Record<string, unknown> | null) {
    if (READ_ONLY_PLATFORMS.has(this.platform)) throw new ConnectorError("UNSUPPORTED", "This platform's Ads API is read-only: change locations in its own ads manager.");
    if (exclusions) {
      const before = demoExclusions.get(campaign.externalId) ?? null;
      demoExclusions.set(campaign.externalId, [...(before ?? []), ...exclusions.names.filter((n) => !before?.includes(n))]);
      return { kind: "demo", before };
    }
    const before = Array.isArray(restore?.before) ? (restore.before as string[]) : null;
    if (before) demoExclusions.set(campaign.externalId, before);
    else demoExclusions.delete(campaign.externalId);
  }

  getBuilderOptions(): Promise<BuilderOptions> {
    return Promise.resolve(demoBuilderOptions(this.platform));
  }

  searchTargeting(_auth: unknown, _account: AccountRef, kind: TargetingKind, query: string): Promise<TargetingSearchResult[]> {
    return Promise.resolve(demoSearchTargeting(kind, query));
  }

  /** Sample campaigns are created locally only; nothing is sent to an ad platform. */
  createCampaign(_auth: unknown, account: AccountRef, draft: BuilderDraft): Promise<AccountStructure> {
    return Promise.resolve(demoCreateCampaign(account.externalId, draft, builderZone(account)));
  }
}
