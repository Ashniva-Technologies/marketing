/**
 * The SQL behind each dashboard source. Everything here is written by us: a dashboard can only name a dimension or a
 * measure by its key, and values always travel as placeholders, so nothing a user types becomes SQL.
 */
import { Prisma } from "@ashniva/db";
import type { StudioGrain, StudioSourceKey } from "@ashniva/shared";

type Sql = Prisma.Sql;
const sql = Prisma.sql;
const raw = Prisma.raw;

export interface StudioCtx {
  orgId: string;
  workspaceId: string;
  currency: string;
  timezone: string;
  /** Ad accounts of this workspace on platforms that are switched on. Never user supplied. */
  accounts: { id: string; currency: string; platform: string }[];
}

/** A unit of the query the source needs for the dimensions, filters and measures used. */
export interface SourcePlan {
  /** CTEs, in order */
  with: Sql[];
  from: Sql;
  where: Sql[];
}

export interface Fx {
  currencies: string[];
  days: string[];
  factors: number[];
}

export interface SourceDef {
  key: StudioSourceKey;
  /** Dimension key → SQL text expression (dates as YYYY-MM-DD), and the joins it needs */
  dims: Record<string, { sql: (grain: StudioGrain, ctx: StudioCtx) => Sql; join?: string }>;
  /** Base measure key → SQL aggregate returning a number */
  measures: Record<string, Sql>;
  /** Ratios: the base measures they need and how to work them out */
  derived: Record<string, { needs: string[]; fn: (m: Record<string, number | null>) => number | null }>;
  /** Everything before WHERE conditions beyond the scope */
  plan(ctx: StudioCtx, range: { from: string; to: string }, joins: Set<string>, fx: Fx, dimKeys: string[]): SourcePlan;
}

const ratio = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null || b === 0 ? null : a / b);
const trunc = (col: Sql, grain: StudioGrain): Sql => sql`to_char(date_trunc(${raw(`'${grain}'`)}, ${col})::date, 'YYYY-MM-DD')`;

/** The date in the workspace's time zone, for a timestamp stored in UTC. */
const localDay = (col: Sql, tz: string): Sql => sql`((${col} AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date`;

const fxCte = (fx: Fx): Sql =>
  sql`fx AS (SELECT t.currency, t.day, t.factor FROM unnest(${fx.currencies}::text[], ${fx.days}::date[], ${fx.factors}::float8[]) AS t(currency, day, factor))`;

const addDay = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// ───────── Ad performance ─────────

const ADS_AD = "ad";
const ADS_GROUP = "adGroup";

export const adsSource: SourceDef = {
  key: "ads",
  dims: {
    date: { sql: (g) => trunc(sql`m.date`, g) },
    platform: { sql: () => sql`a.platform::text` },
    adAccount: { sql: () => sql`a.name` },
    campaign: { sql: () => sql`c.name`, join: "c" },
    campaignStatus: { sql: () => sql`c.status::text`, join: "c" },
    objective: { sql: () => sql`coalesce(c.objective, 'Not set')`, join: "c" },
    adGroup: { sql: () => sql`g.name`, join: ADS_GROUP },
    ad: { sql: () => sql`x.name`, join: ADS_AD },
  },
  measures: {
    spend: sql`coalesce(sum(m.spend * coalesce(fx.factor, 1)), 0)::float8`,
    impressions: sql`coalesce(sum(m.impressions), 0)::float8`,
    clicks: sql`coalesce(sum(m.clicks), 0)::float8`,
    conversions: sql`coalesce(sum(m.conversions), 0)::float8`,
    conversionValue: sql`coalesce(sum(m."conversionValue" * coalesce(fx.factor, 1)), 0)::float8`,
    videoViews: sql`coalesce(sum(m."videoViews"), 0)::float8`,
  },
  derived: {
    ctr: { needs: ["clicks", "impressions"], fn: (m) => ratio(m.clicks, m.impressions) },
    cpc: { needs: ["spend", "clicks"], fn: (m) => ratio(m.spend, m.clicks) },
    cpm: { needs: ["spend", "impressions"], fn: (m) => (m.impressions ? ((m.spend ?? 0) / m.impressions) * 1000 : null) },
    cpa: { needs: ["spend", "conversions"], fn: (m) => ratio(m.spend, m.conversions) },
    roas: { needs: ["conversionValue", "spend"], fn: (m) => ratio(m.conversionValue, m.spend) },
    conversionRate: { needs: ["conversions", "clicks"], fn: (m) => ratio(m.conversions, m.clicks) },
  },
  plan(ctx, range, joins, fx) {
    // One level only: the table holds the same spend at campaign, ad group and ad level, so mixing them would count it three times.
    const level = joins.has(ADS_AD) ? "AD" : joins.has(ADS_GROUP) ? "AD_GROUP" : "CAMPAIGN";
    const ids = ctx.accounts.map((a) => a.id);
    const parts: Sql[] = [sql`metrics_daily m JOIN ad_accounts a ON a.id = m."adAccountId" LEFT JOIN fx ON fx.currency = a.currency AND fx.day = m.date`];
    if (joins.has("c")) parts.push(sql`JOIN campaigns c ON c.id = m."campaignId"`);
    if (level === "AD") parts.push(sql`JOIN ads x ON x.id = m."entityId"`);
    if (joins.has(ADS_GROUP)) parts.push(level === "AD" ? sql`JOIN ad_groups g ON g.id = x."adGroupId"` : sql`JOIN ad_groups g ON g.id = m."entityId"`);
    return {
      with: [fxCte(fx)],
      from: Prisma.join(parts, " "),
      where: [sql`m."adAccountId" = ANY(${ids}::text[])`, sql`m.level = ${level}::"MetricLevel"`, sql`m.date >= ${range.from}::date AND m.date <= ${range.to}::date`],
    };
  },
};

// ───────── Leads ─────────

const CONTACTED = sql`(l."firstContactedAt" IS NOT NULL OR l.status IN ('CONTACTED', 'QUALIFIED', 'WON'))`;

export const leadsSource: SourceDef = {
  key: "leads",
  dims: {
    date: { sql: (g, ctx) => trunc(localDay(sql`l."createdTime"`, ctx.timezone), g) },
    platform: { sql: () => sql`coalesce(l.platform::text, 'CRM')` },
    leadSource: { sql: () => sql`coalesce(ls.name, 'Ad platform')`, join: "ls" },
    campaign: { sql: () => sql`coalesce(c.name, l."campaignName", 'No campaign')`, join: "c" },
    ad: { sql: () => sql`coalesce(x.name, l."adName", 'No ad')`, join: "x" },
    form: { sql: () => sql`coalesce(l."formName", 'No form')` },
    status: { sql: () => sql`l.status::text` },
    quality: { sql: () => sql`l.quality::text` },
    owner: { sql: () => sql`coalesce(u.name, 'Unassigned')`, join: "u" },
  },
  measures: {
    leads: sql`count(*)::float8`,
    contacted: sql`(count(*) FILTER (WHERE ${CONTACTED}))::float8`,
    qualified: sql`(count(*) FILTER (WHERE l.status IN ('QUALIFIED', 'WON')))::float8`,
    won: sql`(count(*) FILTER (WHERE l.status = 'WON'))::float8`,
    lost: sql`(count(*) FILTER (WHERE l.status = 'LOST'))::float8`,
    wonValue: sql`coalesce(sum(l.value) FILTER (WHERE l.status = 'WON'), 0)::float8`,
    predictedValue: sql`coalesce(sum(l."predictedValue"), 0)::float8`,
    avgScore: sql`avg(l.score)::float8`,
    medianMinutesToContact: sql`(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (l."firstContactedAt" - l."createdTime")) / 60) FILTER (WHERE l."firstContactedAt" IS NOT NULL))::float8`,
  },
  derived: {
    contactRate: { needs: ["contacted", "leads"], fn: (m) => ratio(m.contacted, m.leads) },
    qualifiedRate: { needs: ["qualified", "leads"], fn: (m) => ratio(m.qualified, m.leads) },
    winRate: { needs: ["won", "leads"], fn: (m) => ratio(m.won, m.leads) },
  },
  plan(ctx, range, joins) {
    const parts: Sql[] = [sql`leads l`];
    if (joins.has("ls")) parts.push(sql`LEFT JOIN lead_sources ls ON ls.id = l."leadSourceId"`);
    if (joins.has("c")) parts.push(sql`LEFT JOIN campaigns c ON c.id = l."campaignId"`);
    if (joins.has("x")) parts.push(sql`LEFT JOIN ads x ON x.id = l."adId"`);
    if (joins.has("u")) parts.push(sql`LEFT JOIN users u ON u.id = l."assignedToId"`);
    return {
      with: [],
      from: Prisma.join(parts, " "),
      where: [
        sql`l."workspaceId" = ${ctx.workspaceId}`,
        sql`l.quality <> 'SPAM' AND NOT l."isPartial"`,
        // A day either side first, so the index narrows the rows; the exact local day is checked after.
        sql`l."createdTime" >= ${addDay(range.from, -1)}::timestamp AND l."createdTime" < ${addDay(range.to, 2)}::timestamp`,
        sql`${localDay(sql`l."createdTime"`, ctx.timezone)} BETWEEN ${range.from}::date AND ${range.to}::date`,
      ],
    };
  },
};
// ───────── Lead ROI ─────────

export const leadRoiSource: SourceDef = {
  key: "lead_roi",
  dims: {
    date: { sql: (g) => trunc(sql`r.d`, g) },
    platform: { sql: () => sql`r.platform` },
    campaign: { sql: () => sql`coalesce(c.name, CASE WHEN r.cid LIKE 'name:%' THEN substr(r.cid, 6) END, 'No campaign')`, join: "c" },
  },
  measures: {
    spend: sql`coalesce(sum(r.spend), 0)::float8`,
    leads: sql`coalesce(sum(r.leads), 0)::float8`,
    qualified: sql`coalesce(sum(r.qualified), 0)::float8`,
    won: sql`coalesce(sum(r.won), 0)::float8`,
    revenue: sql`coalesce(sum(r.revenue), 0)::float8`,
  },
  derived: {
    cpl: { needs: ["spend", "leads"], fn: (m) => ratio(m.spend, m.leads) },
    costPerWon: { needs: ["spend", "won"], fn: (m) => ratio(m.spend, m.won) },
    trueRoas: { needs: ["revenue", "spend"], fn: (m) => ratio(m.revenue, m.spend) },
    winRate: { needs: ["won", "leads"], fn: (m) => ratio(m.won, m.leads) },
  },
  plan(ctx, range, joins, fx) {
    const ids = ctx.accounts.map((a) => a.id);
    const spend = sql`spend AS (
      SELECT m.date AS d, m."campaignId" AS cid, a.platform::text AS platform, sum(m.spend * coalesce(fx.factor, 1)) AS spend
      FROM metrics_daily m JOIN ad_accounts a ON a.id = m."adAccountId" LEFT JOIN fx ON fx.currency = a.currency AND fx.day = m.date
      WHERE m."adAccountId" = ANY(${ids}::text[]) AND m.level = 'CAMPAIGN'::"MetricLevel" AND m.date >= ${range.from}::date AND m.date <= ${range.to}::date
      GROUP BY 1, 2, 3)`;
    const day = localDay(sql`l."createdTime"`, ctx.timezone);
    const lead = sql`lead AS (
      SELECT ${day} AS d, coalesce(l."campaignId", 'name:' || l."campaignName") AS cid, coalesce(l.platform::text, 'CRM') AS platform,
        count(*) AS leads,
        count(*) FILTER (WHERE l.status IN ('QUALIFIED', 'WON')) AS qualified,
        count(*) FILTER (WHERE l.status = 'WON') AS won,
        coalesce(sum(l.value) FILTER (WHERE l.status = 'WON'), 0) AS revenue
      FROM leads l
      WHERE l."workspaceId" = ${ctx.workspaceId} AND l.quality <> 'SPAM' AND NOT l."isPartial"
        AND l."createdTime" >= ${addDay(range.from, -1)}::timestamp AND l."createdTime" < ${addDay(range.to, 2)}::timestamp
        AND ${day} BETWEEN ${range.from}::date AND ${range.to}::date
      GROUP BY 1, 2, 3)`;
    const roi = sql`roi AS (
      SELECT coalesce(spend.d, lead.d) AS d, coalesce(spend.cid, lead.cid) AS cid, coalesce(spend.platform, lead.platform) AS platform,
        coalesce(spend.spend, 0) AS spend, coalesce(lead.leads, 0) AS leads, coalesce(lead.qualified, 0) AS qualified,
        coalesce(lead.won, 0) AS won, coalesce(lead.revenue, 0) AS revenue
      FROM spend FULL OUTER JOIN lead ON spend.d = lead.d AND spend.cid IS NOT DISTINCT FROM lead.cid)`;
    return {
      with: [fxCte(fx), spend, lead, roi],
      from: Prisma.join([sql`roi r`, ...(joins.has("c") ? [sql`LEFT JOIN campaigns c ON c.id = r.cid`] : [])], " "),
      where: [],
    };
  },
};

export const SOURCES: Record<StudioSourceKey, SourceDef> = { ads: adsSource, leads: leadsSource, lead_roi: leadRoiSource };

/** Whether a source's money needs currency conversion (so the rates are loaded). */
export const usesFx = (key: StudioSourceKey) => key === "ads" || key === "lead_roi";
