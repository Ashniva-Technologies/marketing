/**
 * The SQL behind each dashboard source. Everything here is written by us: a dashboard can only name a dimension or a
 * measure by its key, and values always travel as placeholders, so nothing a user types becomes SQL.
 */
import { Prisma } from "@ashniva/db";
import { GROUPING_PREFIX, parseTextFormula, textFormulaFields, type TextNode, type StudioGrain, type StudioGrouping, type StudioSourceKey, QUALIFIED_STAGES_SQL, CONTACTED_OR_LATER_STAGES, LOST_REASONS, OPS_STATUSES, PAYMENT_STATUSES, RESPONSIBLE_AREA_LABELS, SALES_STATUSES, SERVICE_STATUSES } from "@ashniva/shared";

type Sql = Prisma.Sql;
const sql = Prisma.sql;
const raw = Prisma.raw;
const CONTACTED_OR_LATER_SQL = CONTACTED_OR_LATER_STAGES.map((s) => `'${s}'`).join(", ");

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
  dims: Record<string, { sql: (grain: StudioGrain, ctx: StudioCtx) => Sql; join?: string; also?: string[] }>;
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

/** A column's registry key shown as its label ("NOT_REACHABLE" as "Not Reachable"); blank as `empty`. */
const labelled = (col: Sql, defs: readonly { key: string; label: string }[], empty: string): Sql =>
  sql`CASE ${col} ${Prisma.join(defs.map((d) => sql`WHEN ${d.key} THEN ${d.label}`), " ")} ELSE coalesce(${col}, ${empty}) END`;
const NOT_GENUINE = sql`l."marketingClass" IN ('Invalid', 'Duplicate', 'Spam')`;
const days = (to: string, from: string) => sql`avg(extract(epoch FROM (l.${raw(`"${to}"`)} - l.${raw(`"${from}"`)})) / 86400) FILTER (WHERE l.${raw(`"${to}"`)} IS NOT NULL AND l.${raw(`"${from}"`)} IS NOT NULL)`;

const CONTACTED = sql`(l."firstContactedAt" IS NOT NULL OR l.status IN (${raw(CONTACTED_OR_LATER_SQL)}))`;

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
    // The sales / operation statuses
    salesStatus: { sql: () => labelled(sql`l."salesStatus"`, SALES_STATUSES, "Not set") },
    opsStatus: { sql: () => labelled(sql`l."opsStatus"`, OPS_STATUSES, "Not in operations") },
    marketingClass: { sql: () => sql`coalesce(l."marketingClass", 'Not set')` },
    lostReason: { sql: () => labelled(sql`l."lostReason"`, LOST_REASONS, "No reason given") },
    lostArea: { sql: () => labelled(sql`l."lostArea"`, Object.entries(RESPONSIBLE_AREA_LABELS).map(([key, label]) => ({ key, label })), "Not lost") },
    serviceStatus: { sql: () => labelled(sql`l."serviceStatus"`, SERVICE_STATUSES, "Not started") },
    paymentStatus: { sql: () => labelled(sql`l."paymentStatus"`, PAYMENT_STATUSES, "Not set") },
  },
  measures: {
    leads: sql`count(*)::float8`,
    genuineLeads: sql`(count(*) FILTER (WHERE NOT coalesce(${NOT_GENUINE}, false)))::float8`,
    forwarded: sql`(count(*) FILTER (WHERE l."forwardedAt" IS NOT NULL))::float8`,
    booked: sql`(count(*) FILTER (WHERE l."bookingConfirmedAt" IS NOT NULL))::float8`,
    cancelledAfterBooking: sql`(count(*) FILTER (WHERE l."cancelledAfterBookingAt" IS NOT NULL))::float8`,
    netBookings: sql`(count(*) FILTER (WHERE l."bookingConfirmedAt" IS NOT NULL AND l."cancelledAfterBookingAt" IS NULL))::float8`,
    deployed: sql`(count(*) FILTER (WHERE l."deployedAt" IS NOT NULL))::float8`,
    paid: sql`(count(*) FILTER (WHERE l."paidAt" IS NOT NULL OR l."paidAmount" > 0))::float8`,
    lostWithoutReason: sql`(count(*) FILTER (WHERE l.status = 'LOST' AND l."lostReasonMissing"))::float8`,
    opsAlerts: sql`(count(*) FILTER (WHERE l."opsStatus" = 'PROFILE_UNAVAILABLE'))::float8`,
    bookingValue: sql`coalesce(sum(coalesce(l."bookingValue", l.value)) FILTER (WHERE l."bookingConfirmedAt" IS NOT NULL AND l."cancelledAfterBookingAt" IS NULL), 0)::float8`,
    paidAmount: sql`coalesce(sum(l."paidAmount"), 0)::float8`,
    refundedAmount: sql`coalesce(sum(l."refundedAmount"), 0)::float8`,
    netCollections: sql`coalesce(sum(l."netCollections"), 0)::float8`,
    daysToBooking: sql`(${days("bookingConfirmedAt", "createdTime")})::float8`,
    daysToQualify: sql`(${days("qualifiedAt", "createdTime")})::float8`,
    contacted: sql`(count(*) FILTER (WHERE ${CONTACTED}))::float8`,
    qualified: sql`(count(*) FILTER (WHERE l.status IN (${raw(QUALIFIED_STAGES_SQL)})))::float8`,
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
    genuineRate: { needs: ["genuineLeads", "leads"], fn: (m) => ratio(m.genuineLeads, m.leads) },
    bookingRate: { needs: ["booked", "genuineLeads"], fn: (m) => ratio(m.booked, m.genuineLeads) },
    cancellationRate: { needs: ["cancelledAfterBooking", "booked"], fn: (m) => ratio(m.cancelledAfterBooking, m.booked) },
    deploymentRate: { needs: ["deployed", "booked"], fn: (m) => ratio(m.deployed, m.booked) },
    paidRate: { needs: ["paid", "booked"], fn: (m) => ratio(m.paid, m.booked) },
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
    genuineLeads: sql`coalesce(sum(r.genuine), 0)::float8`,
    qualified: sql`coalesce(sum(r.qualified), 0)::float8`,
    won: sql`coalesce(sum(r.won), 0)::float8`,
    revenue: sql`coalesce(sum(r.revenue), 0)::float8`,
  },
  derived: {
    cpl: { needs: ["spend", "leads"], fn: (m) => ratio(m.spend, m.leads) },
    costPerGenuineLead: { needs: ["spend", "genuineLeads"], fn: (m) => ratio(m.spend, m.genuineLeads) },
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
        count(*) FILTER (WHERE NOT coalesce(${NOT_GENUINE}, false)) AS genuine,
        count(*) FILTER (WHERE l.status IN (${raw(QUALIFIED_STAGES_SQL)})) AS qualified,
        count(*) FILTER (WHERE l.status = 'WON') AS won,
        coalesce(sum(coalesce(l."netCollections", CASE WHEN l.status = 'WON' THEN l.value END)), 0) AS revenue
      FROM leads l
      WHERE l."workspaceId" = ${ctx.workspaceId} AND l.quality <> 'SPAM' AND NOT l."isPartial"
        AND l."createdTime" >= ${addDay(range.from, -1)}::timestamp AND l."createdTime" < ${addDay(range.to, 2)}::timestamp
        AND ${day} BETWEEN ${range.from}::date AND ${range.to}::date
      GROUP BY 1, 2, 3)`;
    const roi = sql`roi AS (
      SELECT coalesce(spend.d, lead.d) AS d, coalesce(spend.cid, lead.cid) AS cid, coalesce(spend.platform, lead.platform) AS platform,
        coalesce(spend.spend, 0) AS spend, coalesce(lead.leads, 0) AS leads, coalesce(lead.genuine, 0) AS genuine, coalesce(lead.qualified, 0) AS qualified,
        coalesce(lead.won, 0) AS won, coalesce(lead.revenue, 0) AS revenue
      FROM spend FULL OUTER JOIN lead ON spend.d = lead.d AND spend.cid IS NOT DISTINCT FROM lead.cid)`;
    return {
      with: [fxCte(fx), spend, lead, roi],
      from: Prisma.join([sql`roi r`, ...(joins.has("c") ? [sql`LEFT JOIN campaigns c ON c.id = r.cid`] : [])], " "),
      where: [],
    };
  },
};

// ───────── Website ─────────

const SITE_EVENT = (name: string) => sql`(count(*) FILTER (WHERE e.type = 'event' AND e.name = ${name}))::float8`;

export const websiteSource: SourceDef = {
  key: "website",
  dims: {
    date: { sql: (g, ctx) => trunc(localDay(sql`e."createdAt"`, ctx.timezone), g) },
    site: { sql: () => sql`p.name` },
    // How a visit arrived is the session's first event, so a later click without UTM tags stays with its visit.
    channel: { sql: () => sql`coalesce(s.channel, 'direct')` },
    utmSource: { sql: () => sql`coalesce(s.us, '(none)')` },
    utmMedium: { sql: () => sql`coalesce(s.um, '(none)')` },
    campaign: { sql: () => sql`coalesce(s.uc, '(none)')` },
    device: { sql: () => sql`coalesce(s.device, 'unknown')` },
    page: { sql: () => sql`coalesce(e.path, '/')` },
  },
  measures: {
    visitors: sql`count(DISTINCT e."visitorId")::float8`,
    sessions: sql`count(DISTINCT e."sessionId")::float8`,
    pageviews: sql`(count(*) FILTER (WHERE e.type = 'pageview'))::float8`,
    formSubmits: SITE_EVENT("form_submit"),
    callTaps: sql`(count(*) FILTER (WHERE e.type = 'event' AND e.name IN ('call_click', 'whatsapp_click')))::float8`,
  },
  derived: {
    pagesPerSession: { needs: ["pageviews", "sessions"], fn: (m) => ratio(m.pageviews, m.sessions) },
    formRate: { needs: ["formSubmits", "sessions"], fn: (m) => ratio(m.formSubmits, m.sessions) },
  },
  plan(ctx, range) {
    const window = sql`e."createdAt" >= ${addDay(range.from, -1)}::timestamp AND e."createdAt" < ${addDay(range.to, 2)}::timestamp`;
    const sessions = sql`sess AS (
      SELECT DISTINCT ON (e."propertyId", e."sessionId") e."propertyId" AS pid, e."sessionId" AS sid, e.channel, e."utmSource" AS us, e."utmMedium" AS um, e."utmCampaign" AS uc, e.device
      FROM site_events e JOIN site_properties p ON p.id = e."propertyId"
      WHERE p."workspaceId" = ${ctx.workspaceId} AND ${window}
      ORDER BY e."propertyId", e."sessionId", e."createdAt")`;
    return {
      with: [sessions],
      from: sql`site_events e JOIN site_properties p ON p.id = e."propertyId" LEFT JOIN sess s ON s.pid = e."propertyId" AND s.sid = e."sessionId"`,
      where: [
        sql`p."workspaceId" = ${ctx.workspaceId}`,
        window,
        sql`${localDay(sql`e."createdAt"`, ctx.timezone)} BETWEEN ${range.from}::date AND ${range.to}::date`,
      ],
    };
  },
};

// ───────── Calls ─────────

export const callsSource: SourceDef = {
  key: "calls",
  dims: {
    date: { sql: (g, ctx) => trunc(localDay(sql`k."startedAt"`, ctx.timezone), g) },
    platform: { sql: () => sql`coalesce(k.platform::text, 'OTHER')` },
    campaign: { sql: () => sql`coalesce(k."campaignName", 'No campaign')` },
    source: { sql: () => sql`coalesce(k."sourceLabel", 'Unknown')` },
    outcome: { sql: () => sql`k.status` },
    intent: { sql: () => sql`coalesce(k.intent, 'Not analysed')` },
  },
  measures: {
    calls: sql`count(*)::float8`,
    answered: sql`(count(*) FILTER (WHERE k.answered))::float8`,
    missed: sql`(count(*) FILTER (WHERE NOT k.answered))::float8`,
    qualified: sql`(count(*) FILTER (WHERE k.qualified IS TRUE))::float8`,
    minutes: sql`coalesce(sum(k."durationSec"), 0)::float8 / 60`,
  },
  derived: {
    answerRate: { needs: ["answered", "calls"], fn: (m) => ratio(m.answered, m.calls) },
    qualifiedRate: { needs: ["qualified", "calls"], fn: (m) => ratio(m.qualified, m.calls) },
    avgMinutes: { needs: ["minutes", "answered"], fn: (m) => ratio(m.minutes, m.answered) },
  },
  plan(ctx, range) {
    return {
      with: [],
      from: sql`calls k`,
      where: [
        sql`k."workspaceId" = ${ctx.workspaceId}`,
        sql`k."startedAt" >= ${addDay(range.from, -1)}::timestamp AND k."startedAt" < ${addDay(range.to, 2)}::timestamp`,
        sql`${localDay(sql`k."startedAt"`, ctx.timezone)} BETWEEN ${range.from}::date AND ${range.to}::date`,
      ],
    };
  },
};

// ───────── Offline sales ─────────

export const offlineSalesSource: SourceDef = {
  key: "offline_sales",
  dims: {
    date: { sql: (g, ctx) => trunc(localDay(sql`s."orderedAt"`, ctx.timezone), g) },
    channel: { sql: () => sql`s.channel` },
    platform: { sql: () => sql`coalesce(s.platform::text, 'OTHER')` },
    campaign: { sql: () => sql`coalesce(c.name, 'No campaign')`, join: "c" },
    location: { sql: () => sql`coalesce(s.location, 'Not set')` },
    matchedBy: { sql: () => sql`coalesce(s."matchedBy", 'Unmatched')` },
  },
  measures: {
    orders: sql`count(*)::float8`,
    revenue: sql`coalesce(sum(s.amount * coalesce(fx.factor, 1)), 0)::float8`,
    customers: sql`count(DISTINCT s."customerKey")::float8`,
    newCustomers: sql`(count(*) FILTER (WHERE s."isFirstSale"))::float8`,
  },
  derived: { avgOrder: { needs: ["revenue", "orders"], fn: (m) => ratio(m.revenue, m.orders) } },
  plan(ctx, range, joins, fx) {
    const day = localDay(sql`s."orderedAt"`, ctx.timezone);
    return {
      with: [fxCte(fx)],
      from: Prisma.join([sql`offline_sales s LEFT JOIN fx ON fx.currency = s.currency AND fx.day = ${day}`, ...(joins.has("c") ? [sql`LEFT JOIN campaigns c ON c.id = s."campaignId"`] : [])], " "),
      where: [
        sql`s."workspaceId" = ${ctx.workspaceId}`,
        sql`s."orderedAt" >= ${addDay(range.from, -1)}::timestamp AND s."orderedAt" < ${addDay(range.to, 2)}::timestamp`,
        sql`${day} BETWEEN ${range.from}::date AND ${range.to}::date`,
      ],
    };
  },
};

// ───────── Google Analytics, Search Console, Shopify, uploaded data ─────────

const dailyPlan = (table: Sql, where: Sql[]): SourcePlan => ({ with: [], from: table, where });

export const analyticsSource: SourceDef = {
  key: "analytics",
  dims: {
    date: { sql: (g) => trunc(sql`t.date`, g) },
    channelGroup: { sql: () => sql`coalesce(nullif(t."channelGroup", ''), '(not set)')` },
    source: { sql: () => sql`coalesce(nullif(t.source, ''), '(not set)')` },
    medium: { sql: () => sql`coalesce(nullif(t.medium, ''), '(not set)')` },
    campaign: { sql: () => sql`coalesce(nullif(t.campaign, ''), '(not set)')` },
  },
  measures: {
    sessions: sql`coalesce(sum(t.sessions), 0)::float8`,
    totalUsers: sql`coalesce(sum(t."totalUsers"), 0)::float8`,
    engagedSessions: sql`coalesce(sum(t."engagedSessions"), 0)::float8`,
    keyEvents: sql`coalesce(sum(t."keyEvents"), 0)::float8`,
    revenue: sql`coalesce(sum(t.revenue), 0)::float8`,
  },
  derived: { engagementRate: { needs: ["engagedSessions", "sessions"], fn: (m) => ratio(m.engagedSessions, m.sessions) } },
  plan: (ctx, range) => dailyPlan(sql`ga4_daily t`, [sql`t."workspaceId" = ${ctx.workspaceId}`, sql`t.kind = 'channel'`, sql`t.date >= ${range.from}::date AND t.date <= ${range.to}::date`]),
};

export const searchSource: SourceDef = {
  key: "search",
  dims: {
    date: { sql: (g) => trunc(sql`t.date`, g) },
    query: { sql: () => sql`t.key`, join: "q" },
    page: { sql: () => sql`t.key`, join: "p" },
  },
  measures: {
    clicks: sql`coalesce(sum(t.clicks), 0)::float8`,
    impressions: sql`coalesce(sum(t.impressions), 0)::float8`,
    // Weighted by impressions here, so a quiet day doesn't count as much as a busy one.
    position: sql`(sum(t.position * t.impressions) / nullif(sum(t.impressions), 0))::float8`,
  },
  derived: {
    ctr: { needs: ["clicks", "impressions"], fn: (m) => ratio(m.clicks, m.impressions) },
  },
  // Google reports totals, queries and pages as separate lists, so one question can only read one of them.
  plan(ctx, range, joins) {
    const kind = joins.has("q") && joins.has("p") ? "none" : joins.has("q") ? "query" : joins.has("p") ? "page" : "total";
    return dailyPlan(sql`gsc_daily t`, [sql`t."workspaceId" = ${ctx.workspaceId}`, sql`t.kind = ${kind}`, sql`t.date >= ${range.from}::date AND t.date <= ${range.to}::date`]);
  },
};

export const shopifySource: SourceDef = {
  key: "shopify",
  dims: {
    date: { sql: (g, ctx) => trunc(localDay(sql`o."orderedAt"`, ctx.timezone), g) },
    store: { sql: () => sql`st."shopDomain"` },
    channel: { sql: () => sql`o.channel` },
    platform: { sql: () => sql`coalesce(o.platform::text, 'OTHER')` },
    utmSource: { sql: () => sql`coalesce(o."utmSource", '(none)')` },
    utmCampaign: { sql: () => sql`coalesce(o."utmCampaign", '(none)')` },
    financialStatus: { sql: () => sql`coalesce(o."financialStatus", 'unknown')` },
  },
  measures: {
    orders: sql`count(*)::float8`,
    revenue: sql`coalesce(sum((o."totalPrice" - o."refundedAmount") * coalesce(fx.factor, 1)), 0)::float8`,
    refunds: sql`coalesce(sum(o."refundedAmount" * coalesce(fx.factor, 1)), 0)::float8`,
    newCustomers: sql`(count(*) FILTER (WHERE o."isFirstOrder"))::float8`,
  },
  derived: { avgOrder: { needs: ["revenue", "orders"], fn: (m) => ratio(m.revenue, m.orders) } },
  plan(ctx, range, _joins, fx) {
    const day = localDay(sql`o."orderedAt"`, ctx.timezone);
    return {
      with: [fxCte(fx)],
      from: sql`shopify_orders o JOIN shopify_stores st ON st.id = o."storeId" LEFT JOIN fx ON fx.currency = o.currency AND fx.day = ${day}`,
      where: [
        sql`st."adAccountId" = ANY(${ctx.accounts.map((a) => a.id)}::text[])`,
        sql`NOT o.test AND o."cancelledAt" IS NULL`,
        sql`o."orderedAt" >= ${addDay(range.from, -1)}::timestamp AND o."orderedAt" < ${addDay(range.to, 2)}::timestamp`,
        sql`${day} BETWEEN ${range.from}::date AND ${range.to}::date`,
      ],
    };
  },
};

export const importsSource: SourceDef = {
  key: "imports",
  dims: {
    date: { sql: (g) => trunc(sql`t.date`, g) },
    dataset: { sql: () => sql`d.name` },
    category: { sql: () => sql`coalesce(nullif(t.category, ''), '(blank)')` },
    subcategory: { sql: () => sql`coalesce(nullif(t.subcategory, ''), '(blank)')` },
  },
  measures: {
    value1: sql`coalesce(sum(t.n1), 0)::float8`,
    value2: sql`coalesce(sum(t.n2), 0)::float8`,
    value3: sql`coalesce(sum(t.n3), 0)::float8`,
    rowCount: sql`count(*)::float8`,
  },
  derived: {},
  plan: (ctx, range) => dailyPlan(sql`studio_dataset_rows t JOIN studio_datasets d ON d.id = t."datasetId"`, [sql`d."workspaceId" = ${ctx.workspaceId}`, sql`t.date >= ${range.from}::date AND t.date <= ${range.to}::date`]),
};

export const SOURCES: Record<StudioSourceKey, SourceDef> = {
  analytics: analyticsSource,
  search: searchSource,
  shopify: shopifySource,
  imports: importsSource,
  ads: adsSource,
  leads: leadsSource,
  lead_roi: leadRoiSource,
  website: websiteSource,
  calls: callsSource,
  offline_sales: offlineSalesSource,
};

// Weekday and hour of the same moment each source dates its rows by.
const weekday = (day: Sql): Sql => sql`to_char(${day}, 'ID Dy')`;
const hourOf = (col: Sql, tz: string): Sql => sql`to_char((${col} AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'HH24:00')`;
adsSource.dims.weekday = { sql: () => weekday(sql`m.date`) };
for (const source of [analyticsSource, searchSource, importsSource]) source.dims.weekday = { sql: () => weekday(sql`t.date`) };
leadRoiSource.dims.weekday = { sql: () => weekday(sql`r.d`) };
for (const [source, col] of [[leadsSource, sql`l."createdTime"`], [websiteSource, sql`e."createdAt"`], [callsSource, sql`k."startedAt"`], [offlineSalesSource, sql`s."orderedAt"`], [shopifySource, sql`o."orderedAt"`]] as const) {
  source.dims.weekday = { sql: (_g, ctx) => weekday(localDay(col, ctx.timezone)) };
  source.dims.hour = { sql: (_g, ctx) => hourOf(col, ctx.timezone) };
}

/** Whether a source's money needs currency conversion (so the rates are loaded). */
export const usesFx = (key: StudioSourceKey) => key === "ads" || key === "lead_roi" || key === "offline_sales" || key === "shopify";

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The SQL for one grouping: a CASE over the field it groups. Labels and values are placeholders. */
export function groupingSql(base: Sql, g: StudioGrouping): Sql {
  const arms = g.rules.map((r) => {
    const test =
      r.match === "contains" ? sql`${base} ILIKE ANY(${r.values.map((v) => `%${escapeLike(v)}%`)}::text[])`
      : r.match === "starts_with" ? sql`${base} ILIKE ANY(${r.values.map((v) => `${escapeLike(v)}%`)}::text[])`
      : r.match === "equals" ? sql`lower(${base}) = ANY(${r.values.map((v) => v.toLowerCase())}::text[])`
      : r.match === "ends_with" ? sql`${base} ILIKE ANY(${r.values.map((v) => `%${escapeLike(v)}`)}::text[])`
      // A pattern is a placeholder like any value; a slow one is cut off by the query's time limit.
      : r.match === "regex" ? sql`${base} ~* ANY(${r.values}::text[])`
      : sql`${base} = ANY(${r.values}::text[])`;
    return sql`WHEN ${test} THEN ${r.label}`;
  });
  return sql`(CASE ${Prisma.join(arms, " ")} ELSE ${g.otherLabel} END)`;
}

/** A text or date formula as SQL. Every function is written here; literals are placeholders. */
function formulaSql(n: TextNode, field: (name: string) => Sql): Sql {
  if (n.t === "text") return sql`${n.v}::text`;
  if (n.t === "num") return sql`${n.v}::int`;
  if (n.t === "field") return sql`(${field(n.name)})::text`;
  const a = n.args.map((x) => formulaSql(x, field));
  const day = () => sql`(${field("date")})::date`;
  switch (n.fn) {
    case "concat": return sql`concat(${Prisma.join(a, ", ")})`;
    case "upper": return sql`upper(${a[0]!})`;
    case "lower": return sql`lower(${a[0]!})`;
    case "proper": return sql`initcap(${a[0]!})`;
    case "trim": return sql`btrim(${a[0]!})`;
    case "left": return sql`left(${a[0]!}, ${a[1]!})`;
    case "right": return sql`right(${a[0]!}, ${a[1]!})`;
    case "substr": return sql`substr(${a[0]!}, ${a[1]!}, ${a[2]!})`;
    case "replace": return sql`replace(${a[0]!}, ${a[1]!}, ${a[2]!})`;
    case "split": return sql`split_part(${a[0]!}, ${a[1]!}, ${a[2]!})`;
    case "extract": return sql`coalesce(substring(${a[0]!} from ${a[1]!}), '')`;
    case "length": return sql`length(${a[0]!})::text`;
    case "contains": return sql`(CASE WHEN strpos(lower(${a[0]!}), lower(${a[1]!})) > 0 THEN ${a[2]!}::text ELSE ${a[3]!}::text END)`;
    case "year": return sql`to_char(${day()}, 'YYYY')`;
    case "quarter": return sql`to_char(${day()}, '"Q"Q YYYY')`;
    case "month": return sql`to_char(${day()}, 'YYYY-MM')`;
    case "monthname": return sql`to_char(${day()}, 'MM Mon')`;
    case "dayname": return sql`to_char(${day()}, 'ID Dy')`;
    case "dayofmonth": return sql`to_char(${day()}, 'DD')`;
    case "week": return sql`to_char(${day()}, 'IYYY"-W"IW')`;
    case "dayssince": return sql`(current_date - ${day()})::text`;
  }
}

/** The source with the dashboard's groupings added as dimensions named grp:<id>. */
export function withGroupings(def: SourceDef, groupings: readonly StudioGrouping[]): SourceDef {
  const mine = groupings.filter((g) => g.source === def.key && def.dims[g.field] && !def.dims[`${GROUPING_PREFIX}${g.id}`]);
  if (!mine.length) return def;
  const dims = { ...def.dims };
  for (const g of mine) {
    const field = def.dims[g.field]!;
    if (g.formula !== undefined) {
      const used = textFormulaFields(g.formula);
      if (!used.every((f) => Object.hasOwn(def.dims, f))) continue;
      const tree = parseTextFormula(g.formula);
      const joins = used.flatMap((f) => def.dims[f]!.join ?? []);
      // A formula reads the day itself, whatever the chart buckets dates by.
      dims[`${GROUPING_PREFIX}${g.id}`] = { sql: (_grain, ctx) => formulaSql(tree, (f) => def.dims[f]!.sql("day", ctx)), join: joins[0], also: joins.slice(1) };
      continue;
    }
    dims[`${GROUPING_PREFIX}${g.id}`] = { sql: (grain, ctx) => groupingSql(field.sql(grain, ctx), g), join: field.join };
  }
  return { ...def, dims };
}
