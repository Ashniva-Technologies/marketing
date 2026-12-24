/**
 * Data exports: a workspace's campaign, lead, website and lead-ROI numbers copied to a Google Sheet
 * or a BigQuery dataset, every day at 6:00 workspace time and whenever someone presses "Export now".
 *
 * Google Sheets: one tab per dataset, rewritten in full each run (the last 90 days), header row frozen,
 * dates and money formatted. Values are written RAW, so lead text is never read as a formula.
 *
 * BigQuery: one table per dataset with a fixed schema, partitioned by day. Each run re-writes the
 * last 3 days (the first run backfills 90; after a pause or failures, back to the last successful run, at most 90), plus, for leads and lead ROI, older leads whose status or value
 * changed since the last successful run (their lead row, and their whole day of lead ROI, up to 400 days back):
 * the rows go into a per-export staging table with a load
 * job (free, atomic, no streaming buffer), then one MERGE moves them into the table: matched keys are
 * updated, new keys inserted, and keys in the window that no longer exist are deleted. Re-running is
 * harmless, so a retried or overlapping run can't leave duplicates.
 */
import { Prisma, num, prisma, type DataExport, type DataExportRun } from "@ashniva/db";
import {
  CRM_LEADS,
  EXPORT_BQ_BACKFILL_DAYS,
  EXPORT_BQ_DAYS,
  EXPORT_DATASET_INFO,
  EXPORT_HOUR,
  EXPORT_KIND_PURPOSE,
  EXPORT_PAUSE_AFTER,
  EXPORT_SHEETS_DAYS,
  SITE_CALL_EVENTS,
  VISIBLE_PLATFORMS,
  planHasFeature,
  type ExportDataset,
  type PlanId,
  type SiteGoal,
  isQualifiedStage,
} from "@ashniva/shared";
import { isOrgLocked } from "./entitlements";
import { fxContext } from "./fx";
import {
  GoogleExportError,
  deleteBqTable,
  ensureBqDataset,
  ensureBqTable,
  exportAccessToken,
  loadBqTable,
  purposesOf,
  runBqQuery,
  writeSpreadsheet,
  type BqField,
  type BqTarget,
  type SheetTab,
} from "./google-export";
import { leadRevenue } from "./lead-revenue";
import { notify } from "./notifications";
import { getAutomationQueue } from "./queue";

// ───────── Dates in the workspace's timezone ─────────

const fmt = new Map<string, Intl.DateTimeFormat>();
function localParts(date: Date, tz: string) {
  let f = fmt.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch {
      f = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    }
    fmt.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second) };
}

/** YYYY-MM-DD in `tz` at `date`. */
export const localDay = (date: Date, tz: string) => localParts(date, tz).day;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The instant a calendar day starts in `tz`. */
function dayStartIn(day: string, tz: string) {
  const guess = new Date(`${day}T00:00:00Z`);
  const p = localParts(guess, tz);
  const local = Date.parse(`${p.day}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}:00Z`);
  return new Date(guess.getTime() - (local - guess.getTime()));
}

/** Days since 1899-12-30: how spreadsheets store dates. */
const serialOfDay = (day: string) => (Date.parse(`${day}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000;
function serialOfInstant(d: Date, tz: string) {
  const p = localParts(d, tz);
  return serialOfDay(p.day) + (p.hour * 3600 + p.minute * 60 + p.second) / 86_400;
}

// ───────── Datasets ─────────

type ColType = "date" | "timestamp" | "string" | "int" | "money" | "number" | "bool";
interface Column {
  key: string;
  label: string;
  type: ColType;
  /** Personal contact details: left out unless an owner turned them on. */
  contact?: boolean;
}
type Cell = string | number | boolean | Date | null;
type Row = Record<string, Cell>;

interface DatasetDef {
  /** The day column BigQuery partitions on and the incremental window is measured by. */
  partition: string;
  /** With workspace_id, what makes a row unique. */
  keys: string[];
  columns: Column[];
}

const ws = { key: "workspace_id", label: "Workspace id", type: "string" } as const;

export const DATASETS: Record<ExportDataset, DatasetDef> = {
  campaign_daily: {
    partition: "date",
    keys: ["date", "campaign_id"],
    columns: [
      { key: "date", label: "Date", type: "date" },
      ws,
      { key: "platform", label: "Platform", type: "string" },
      { key: "ad_account_id", label: "Ad account id", type: "string" },
      { key: "ad_account_name", label: "Ad account", type: "string" },
      { key: "campaign_id", label: "Campaign id", type: "string" },
      { key: "campaign_external_id", label: "Platform campaign id", type: "string" },
      { key: "campaign_name", label: "Campaign", type: "string" },
      { key: "currency", label: "Currency", type: "string" },
      { key: "impressions", label: "Impressions", type: "int" },
      { key: "clicks", label: "Clicks", type: "int" },
      { key: "spend", label: "Spend", type: "money" },
      { key: "conversions", label: "Conversions", type: "number" },
      { key: "conversion_value", label: "Conversion value", type: "money" },
      { key: "video_views", label: "Video views", type: "int" },
    ],
  },
  leads: {
    partition: "created_date",
    keys: ["lead_id"],
    columns: [
      { key: "created_date", label: "Date", type: "date" },
      { key: "created_at", label: "Received", type: "timestamp" },
      ws,
      { key: "lead_id", label: "Lead id", type: "string" },
      { key: "platform", label: "Platform", type: "string" },
      { key: "source", label: "Source", type: "string" },
      { key: "is_organic", label: "Organic", type: "bool" },
      { key: "campaign_id", label: "Campaign id", type: "string" },
      { key: "campaign_name", label: "Campaign", type: "string" },
      { key: "ad_group_name", label: "Ad set / ad group", type: "string" },
      { key: "ad_name", label: "Ad", type: "string" },
      { key: "form_name", label: "Form", type: "string" },
      { key: "status", label: "Status", type: "string" },
      { key: "value", label: "Value", type: "money" },
      { key: "currency", label: "Currency", type: "string" },
      { key: "status_updated_at", label: "Status changed", type: "timestamp" },
      { key: "name", label: "Name", type: "string", contact: true },
      { key: "email", label: "Email", type: "string", contact: true },
      { key: "phone", label: "Phone", type: "string", contact: true },
    ],
  },
  site_daily: {
    partition: "date",
    keys: ["date", "site_id", "channel", "campaign"],
    columns: [
      { key: "date", label: "Date", type: "date" },
      ws,
      { key: "site_id", label: "Site id", type: "string" },
      { key: "site_domain", label: "Site", type: "string" },
      { key: "channel", label: "Channel", type: "string" },
      { key: "campaign", label: "Campaign (utm_campaign)", type: "string" },
      { key: "visitors", label: "Visitors", type: "int" },
      { key: "sessions", label: "Sessions", type: "int" },
      { key: "pageviews", label: "Page views", type: "int" },
      { key: "leads", label: "Form leads", type: "int" },
      { key: "calls", label: "Call & WhatsApp taps", type: "int" },
      { key: "goal_conversions", label: "Goal conversions", type: "int" },
    ],
  },
  lead_roi: {
    partition: "date",
    keys: ["date", "campaign_key"],
    columns: [
      { key: "date", label: "Date", type: "date" },
      ws,
      { key: "campaign_key", label: "Campaign key", type: "string" },
      { key: "campaign_id", label: "Campaign id", type: "string" },
      { key: "campaign_name", label: "Campaign", type: "string" },
      { key: "platform", label: "Platform", type: "string" },
      { key: "currency", label: "Currency", type: "string" },
      { key: "spend", label: "Spend", type: "money" },
      { key: "leads", label: "Leads", type: "int" },
      { key: "qualified", label: "Qualified", type: "int" },
      { key: "won", label: "Won", type: "int" },
      { key: "revenue", label: "Revenue", type: "money" },
      { key: "roas", label: "ROAS", type: "number" },
    ],
  },
};

const BQ_TYPE: Record<ColType, BqField["type"]> = { date: "DATE", timestamp: "TIMESTAMP", string: "STRING", int: "INT64", money: "NUMERIC", number: "FLOAT64", bool: "BOOL" };

export function bqFields(dataset: ExportDataset): BqField[] {
  const def = DATASETS[dataset];
  return def.columns.map((c) => ({ name: c.key, type: BQ_TYPE[c.type], mode: c.key === "workspace_id" || def.keys.includes(c.key) ? "REQUIRED" : "NULLABLE" }));
}

interface Scope {
  workspaceId: string;
  timezone: string;
  currency: string;
  /** Inclusive local days. */
  from: string;
  to: string;
  includeContacts: boolean;
  /** BigQuery: also leads whose status or value changed since then (the last successful run), so their row is updated. */
  changedSince?: Date;
  /** BigQuery lead ROI: older local days (before `from`) to rebuild in full, because a lead from that day changed. */
  extraDays?: string[];
}

const cents = (n: number) => Math.round(n * 100) / 100;
/** Hard cap per dataset and run, far above a normal workspace's 90 days. */
const MAX_ROWS = 200_000;

async function workspaceAdAccounts(workspaceId: string) {
  return prisma.adAccount.findMany({
    where: { workspaceId, platform: { in: [...VISIBLE_PLATFORMS] }, connection: { status: { not: "REVOKED" } } },
    select: { id: true, name: true, currency: true, platform: true },
  });
}

const dayRange = (s: { from: string; to: string }) => ({ gte: new Date(`${s.from}T00:00:00Z`), lte: new Date(`${s.to}T00:00:00Z`) });

/** How far back a changed lead still re-exports its day of lead ROI. */
export const EXPORT_CHANGED_MAX_DAYS = 400;

/** Sorted days folded into runs of consecutive days. */
function dayRuns(days: string[]): { from: string; to: string }[] {
  const runs: { from: string; to: string }[] = [];
  for (const d of [...new Set(days)].sort()) {
    const last = runs.at(-1);
    if (last && addDays(last.to, 1) === d) last.to = d;
    else runs.push({ from: d, to: d });
  }
  return runs;
}

/**
 * The local days before `from` (and at most EXPORT_CHANGED_MAX_DAYS back from `to`) of leads whose status or value
 * changed at or after `since`. Their lead ROI rows were written by an earlier run and are stale now.
 */
export async function changedLeadDays(workspaceId: string, timezone: string, since: Date, from: string, to: string): Promise<string[]> {
  const oldest = addDays(to, -(EXPORT_CHANGED_MAX_DAYS - 1));
  if (oldest >= from) return [];
  const leads = await prisma.lead.findMany({
    where: { workspaceId, statusUpdatedAt: { gte: since }, createdTime: { gte: dayStartIn(oldest, timezone), lt: dayStartIn(from, timezone) } },
    select: { createdTime: true },
    take: MAX_ROWS,
  });
  return [...new Set(leads.map((l) => localDay(l.createdTime, timezone)))].filter((d) => d >= oldest && d < from).sort();
}

async function campaignDaily(s: Scope): Promise<Row[]> {
  const accounts = await workspaceAdAccounts(s.workspaceId);
  if (!accounts.length) return [];
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const metrics = await prisma.metricDaily.findMany({
    where: { level: "CAMPAIGN", adAccountId: { in: accounts.map((a) => a.id) }, date: dayRange(s) },
    orderBy: [{ date: "asc" }, { campaignId: "asc" }],
    take: MAX_ROWS,
  });
  const campaigns = new Map(
    (await prisma.campaign.findMany({ where: { id: { in: [...new Set(metrics.map((m) => m.entityId))] } }, select: { id: true, name: true, externalId: true } })).map((c) => [c.id, c]),
  );
  return metrics.map((m) => {
    const a = byId.get(m.adAccountId)!;
    const c = campaigns.get(m.entityId);
    return {
      date: m.date.toISOString().slice(0, 10),
      workspace_id: s.workspaceId,
      platform: m.platform,
      ad_account_id: m.adAccountId,
      ad_account_name: a.name,
      campaign_id: m.entityId,
      campaign_external_id: c?.externalId ?? null,
      campaign_name: c?.name ?? null,
      currency: a.currency,
      impressions: m.impressions,
      clicks: m.clicks,
      spend: cents(num(m.spend)),
      conversions: num(m.conversions),
      conversion_value: cents(num(m.conversionValue)),
      video_views: m.videoViews,
    };
  });
}

async function leadRows(s: Scope): Promise<Row[]> {
  const createdTime = { gte: dayStartIn(s.from, s.timezone), lt: dayStartIn(addDays(s.to, 1), s.timezone) };
  const where: Prisma.LeadWhereInput = s.changedSince
    ? { workspaceId: s.workspaceId, OR: [{ createdTime }, { statusUpdatedAt: { gte: s.changedSince } }] }
    : { workspaceId: s.workspaceId, createdTime };
  const leads = await prisma.lead.findMany({ where, orderBy: { createdTime: "asc" }, take: MAX_ROWS });
  return leads.map((l) => ({
    created_date: localDay(l.createdTime, s.timezone),
    created_at: l.createdTime,
    workspace_id: s.workspaceId,
    lead_id: l.id,
    platform: l.platform ?? CRM_LEADS,
    source: l.source,
    is_organic: l.isOrganic,
    campaign_id: l.campaignId,
    campaign_name: l.campaignName,
    ad_group_name: l.adGroupName,
    ad_name: l.adName,
    form_name: l.formName,
    status: l.status,
    value: l.value == null ? null : cents(num(l.value)),
    currency: s.currency,
    status_updated_at: l.statusUpdatedAt,
    name: s.includeContacts ? l.name : null,
    email: s.includeContacts ? l.email : null,
    phone: s.includeContacts ? l.phone : null,
  }));
}

/** LIKE pattern for a page goal: the path and anything under it ("/" matches only the home page). */
const pageLike = (p: string) => (p === "/" ? "/" : `${p.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);

async function siteDaily(s: Scope): Promise<Row[]> {
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId: s.workspaceId, archivedAt: null }, select: { id: true, domain: true, goals: true } });
  const out: Row[] = [];
  const local = Prisma.sql`(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${s.timezone})`;
  for (const site of sites) {
    const goals = (site.goals as SiteGoal[] | null) ?? [];
    const eventGoals = goals.filter((g) => g.type === "event").map((g) => g.match);
    const pageGoals = goals.filter((g) => g.type === "page").map((g) => pageLike(g.match));
    // A session counts on the day it started, under the channel and campaign it arrived with.
    const rows = await prisma.$queryRaw<{ day: string; channel: string; campaign: string; visitors: bigint; sessions: bigint; pageviews: bigint; leads: bigint; calls: bigint; goals: bigint }[]>`
      WITH ev AS (
        SELECT "sessionId", "visitorId", "createdAt", type, name, path, channel, "utmCampaign", ${local}::date AS day
        FROM site_events
        WHERE "propertyId" = ${site.id}
          AND "createdAt" >= (${s.from}::date - 1) AND "createdAt" < (${s.to}::date + 2)
          AND ${local}::date >= ${s.from}::date AND ${local}::date <= ${s.to}::date
      ), se AS (
        SELECT "sessionId",
          min(day) AS day,
          min("visitorId") AS visitor,
          (array_agg(channel ORDER BY "createdAt") FILTER (WHERE channel IS NOT NULL))[1] AS channel,
          (array_agg("utmCampaign" ORDER BY "createdAt") FILTER (WHERE "utmCampaign" IS NOT NULL))[1] AS campaign,
          count(*) FILTER (WHERE type = 'pageview') AS pageviews,
          bool_or(type = 'event' AND name = 'form_submit') AS lead,
          bool_or(type = 'event' AND name = ANY(${[...SITE_CALL_EVENTS]}::text[])) AS call,
          bool_or((type = 'event' AND name = ANY(${eventGoals}::text[])) OR (type = 'pageview' AND path LIKE ANY(${pageGoals}::text[]))) AS goal
        FROM ev GROUP BY "sessionId"
      )
      SELECT to_char(day, 'YYYY-MM-DD') AS day, coalesce(channel, 'direct') AS channel, coalesce(campaign, '(none)') AS campaign,
        count(DISTINCT visitor) AS visitors, count(*) AS sessions, coalesce(sum(pageviews), 0)::bigint AS pageviews,
        count(*) FILTER (WHERE lead) AS leads, count(*) FILTER (WHERE call) AS calls, count(*) FILTER (WHERE goal) AS goals
      FROM se WHERE pageviews > 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`;
    for (const r of rows) {
      out.push({
        date: r.day,
        workspace_id: s.workspaceId,
        site_id: site.id,
        site_domain: site.domain,
        channel: r.channel,
        campaign: r.campaign,
        visitors: Number(r.visitors),
        sessions: Number(r.sessions),
        pageviews: Number(r.pageviews),
        leads: Number(r.leads),
        calls: Number(r.calls),
        goal_conversions: Number(r.goals),
      });
    }
  }
  return out;
}

interface RoiAcc {
  date: string;
  key: string;
  campaignId: string | null;
  name: string;
  platform: string | null;
  spend: number;
  leads: number;
  qualified: number;
  won: number;
  revenue: number;
}

async function leadRoiDaily(s: Scope): Promise<Row[]> {
  const accounts = await workspaceAdAccounts(s.workspaceId);
  // The window, plus whole older days that a changed lead belongs to.
  const runs = [...dayRuns((s.extraDays ?? []).filter((d) => d < s.from)), { from: s.from, to: s.to }];
  const fx = await fxContext(s.currency, accounts, { from: runs[0]!.from, to: s.to });
  const [spendRows, leads] = await Promise.all([
    accounts.length
      ? prisma.metricDaily.findMany({
          where: { level: "CAMPAIGN", adAccountId: { in: accounts.map((a) => a.id) }, OR: runs.map((r) => ({ date: dayRange(r) })) },
          select: { entityId: true, adAccountId: true, platform: true, date: true, spend: true },
        })
      : [],
    prisma.lead.findMany({
      where: { workspaceId: s.workspaceId, OR: runs.map((r) => ({ createdTime: { gte: dayStartIn(r.from, s.timezone), lt: dayStartIn(addDays(r.to, 1), s.timezone) } })) },
      select: { campaignId: true, campaignName: true, platform: true, status: true, value: true, netCollections: true, createdTime: true },
    }),
  ]);
  const ids = [...new Set([...spendRows.map((m) => m.entityId), ...leads.flatMap((l) => (l.campaignId ? [l.campaignId] : []))])];
  const names = new Map((ids.length ? await prisma.campaign.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((c) => [c.id, c.name]));

  const accs = new Map<string, RoiAcc>();
  const acc = (date: string, campaignId: string | null, fallback: string | null, platform: string | null) => {
    const key = campaignId ?? `name:${fallback ?? ""}`;
    const k = `${date}|${key}`;
    let a = accs.get(k);
    if (!a) {
      a = { date, key, campaignId, name: (campaignId ? names.get(campaignId) : null) ?? fallback ?? "No campaign", platform, spend: 0, leads: 0, qualified: 0, won: 0, revenue: 0 };
      accs.set(k, a);
    }
    a.platform ??= platform;
    return a;
  };
  for (const m of spendRows) acc(m.date.toISOString().slice(0, 10), m.entityId, null, m.platform).spend += num(m.spend) * fx.accountFactor(m.adAccountId, m.date);
  for (const l of leads) {
    const a = acc(localDay(l.createdTime, s.timezone), l.campaignId, l.campaignName, l.platform ?? CRM_LEADS);
    a.leads++;
    if (isQualifiedStage(l.status)) a.qualified++;
    if (l.status === "WON") a.won++;
    a.revenue += leadRevenue(l);
  }
  return [...accs.values()]
    .filter((a) => a.spend > 0 || a.leads > 0)
    .sort((x, y) => x.date.localeCompare(y.date) || x.key.localeCompare(y.key))
    .map((a) => ({
      date: a.date,
      workspace_id: s.workspaceId,
      campaign_key: a.key,
      campaign_id: a.campaignId,
      campaign_name: a.name,
      platform: a.platform,
      currency: s.currency,
      spend: cents(a.spend),
      leads: a.leads,
      qualified: a.qualified,
      won: a.won,
      revenue: cents(a.revenue),
      roas: a.spend > 0 ? Math.round((a.revenue / a.spend) * 100) / 100 : null,
    }));
}

const BUILDERS: Record<ExportDataset, (s: Scope) => Promise<Row[]>> = {
  campaign_daily: campaignDaily,
  leads: leadRows,
  site_daily: siteDaily,
  lead_roi: leadRoiDaily,
};

/** The rows of one dataset for a workspace and range of local days. */
export const buildExportRows = (dataset: ExportDataset, scope: Scope) => BUILDERS[dataset](scope);

// ───────── Google Sheets ─────────

function currencySymbol(code: string) {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((p) => p.type === "currency")?.value ?? code;
  } catch {
    return code;
  }
}

/** Header row + rows as spreadsheet values, with a number format per column. Contact columns only when allowed. */
export function sheetTab(dataset: ExportDataset, rows: Row[], opts: { timezone: string; includeContacts: boolean }): SheetTab {
  const columns = DATASETS[dataset].columns.filter((c) => !c.contact || opts.includeContacts);
  const currencies = new Set(rows.map((r) => r.currency).filter((c): c is string => typeof c === "string"));
  const money = currencies.size === 1 ? `"${currencySymbol([...currencies][0]!).replace(/"/g, "")}"#,##0.00` : "#,##0.00";
  const formats = columns.map((c) =>
    c.type === "date" ? "yyyy-mm-dd" : c.type === "timestamp" ? "yyyy-mm-dd hh:mm" : c.type === "money" ? money : c.type === "int" ? "#,##0" : c.type === "number" ? "#,##0.00" : null,
  );
  const cell = (c: Column, v: Cell): string | number | boolean => {
    if (v == null) return "";
    if (c.type === "date" && typeof v === "string") return serialOfDay(v);
    if (c.type === "timestamp" && v instanceof Date) return serialOfInstant(v, opts.timezone);
    if (v instanceof Date) return v.toISOString();
    return v;
  };
  return { title: EXPORT_DATASET_INFO[dataset].label, values: [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => cell(c, r[c.key] ?? null)))], formats };
}

// ───────── BigQuery ─────────

export function bqRow(dataset: ExportDataset, row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of DATASETS[dataset].columns) {
    const v = row[c.key] ?? null;
    out[c.key] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

const q = (s: string) => `\`${s.replace(/`/g, "")}\``;

/**
 * The MERGE that moves a run's staged rows into the table. Rows the run didn't send are deleted from the window
 * (partition day >= @since) and from `extraDays`, older days the run rebuilt in full. Exported for tests.
 */
export function mergeSql(dataset: ExportDataset, t: BqTarget, stage: string, includeContacts: boolean, extraDays: string[] = []): string {
  const def = DATASETS[dataset];
  const keys = ["workspace_id", ...def.keys];
  const rest = def.columns.map((c) => c.key).filter((k) => !keys.includes(k));
  const target = q(`${t.projectId}.${t.datasetId}.${dataset}`);
  const contactCols = def.columns.filter((c) => c.contact).map((c) => c.key);
  const older = extraDays.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const days = older.length ? `(T.${def.partition} >= @since OR T.${def.partition} IN (${older.map((d) => `DATE '${d}'`).join(", ")}))` : `T.${def.partition} >= @since`;
  const scrub = !includeContacts && contactCols.length
    ? `\nWHEN NOT MATCHED BY SOURCE AND T.workspace_id = @workspace_id AND (${contactCols.map((k) => `T.${k} IS NOT NULL`).join(" OR ")}) THEN UPDATE SET ${contactCols.map((k) => `${k} = NULL`).join(", ")}`
    : "";
  return `MERGE ${target} T
USING ${q(`${t.projectId}.${t.datasetId}.${stage}`)} S
ON ${keys.map((k) => `T.${k} = S.${k}`).join(" AND ")}
WHEN MATCHED THEN UPDATE SET ${rest.map((k) => `${k} = S.${k}`).join(", ")}
WHEN NOT MATCHED BY TARGET THEN INSERT ROW
WHEN NOT MATCHED BY SOURCE AND T.workspace_id = @workspace_id AND ${days} THEN DELETE${scrub}`;
}

/**
 * How many days (ending today) a BigQuery run re-writes: the first run backfills 90; after that 3, or, when the last
 * successful run is older (paused, failing), back to the days that run re-wrote, so nothing in between is skipped.
 * Never more than the 90-day backfill.
 */
export function bqWindowDays(lastSuccessAt: Date | null, today: string, timezone: string): number {
  if (!lastSuccessAt) return EXPORT_BQ_BACKFILL_DAYS;
  const gap = Math.max(0, Math.round((Date.parse(today) - Date.parse(localDay(lastSuccessAt, timezone))) / 86_400_000));
  return Math.min(EXPORT_BQ_BACKFILL_DAYS, Math.max(EXPORT_BQ_DAYS, gap + EXPORT_BQ_DAYS - 1));
}

// ───────── Running an export ─────────

type ExportWithContext = DataExport & {
  connection: Prisma.DataConnectionGetPayload<object> | null;
  workspace: { id: string; name: string; timezone: string; currency: string; archivedAt: Date | null; org: { plan: string; trialEndsAt: Date | null; subscriptionStatus: string; currentPeriodEnd: Date | null } };
};

/** The plan feature exports come with (the one scheduled reports use). */
export const EXPORT_FEATURE = "scheduled_reports" as const;

export const exportsAllowed = (org: ExportWithContext["workspace"]["org"], now = new Date()) =>
  !isOrgLocked(org as Parameters<typeof isOrgLocked>[0], now) && planHasFeature(org.plan as PlanId, EXPORT_FEATURE);

export class ExportBusyError extends Error {}

export interface RunOptions {
  now?: Date;
  /** BigQuery job polling interval (tests use 0). */
  pollMs?: number;
}

/**
 * Runs one export and records it. Returns the run, or throws ExportBusyError when another run of this
 * export is still going. Failures are recorded on the run, not thrown.
 */
export async function runDataExport(exportId: string, trigger: "schedule" | "manual", opts: RunOptions = {}): Promise<DataExportRun> {
  const now = opts.now ?? new Date();
  const exp = (await prisma.dataExport.findUnique({
    where: { id: exportId },
    include: { connection: true, workspace: { select: { id: true, name: true, timezone: true, currency: true, archivedAt: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
  })) as ExportWithContext | null;
  if (!exp) throw new Error("Export not found");
  const busy = await prisma.dataExportRun.findFirst({ where: { exportId, status: "RUNNING", startedAt: { gte: new Date(now.getTime() - 30 * 60_000) } }, select: { id: true } });
  if (busy) throw new ExportBusyError("This export is already running.");

  const run = await prisma.dataExportRun.create({ data: { exportId, trigger, status: "RUNNING", startedAt: now } });
  const counts: Partial<Record<ExportDataset, number>> = {};
  try {
    if (exp.workspace.archivedAt) throw new GoogleExportError("INVALID", "The workspace is archived.");
    if (!exportsAllowed(exp.workspace.org, now)) throw new GoogleExportError("PERMISSION", "Exports aren't included in the current plan.");
    if (!exp.connection) throw new GoogleExportError("AUTH", "The Google sign-in for this export was removed. Sign in again and pick it.");
    if (!purposesOf(exp.connection.scopes).includes(EXPORT_KIND_PURPOSE[exp.kind])) {
      throw new GoogleExportError("AUTH", `The Google sign-in doesn't allow ${exp.kind === "BIGQUERY" ? "BigQuery" : "Google Sheets"} access. Sign in again and allow it.`);
    }
    const token = await exportAccessToken(exp.connection);
    const datasets = exp.datasets.filter((d): d is ExportDataset => d in DATASETS);
    const today = localDay(now, exp.workspace.timezone);
    const base = { workspaceId: exp.workspaceId, timezone: exp.workspace.timezone, currency: exp.workspace.currency, includeContacts: exp.includeContacts, to: today };

    if (exp.kind === "GOOGLE_SHEETS") {
      if (!exp.spreadsheetId) throw new GoogleExportError("INVALID", "No spreadsheet is set for this export.");
      const scope = { ...base, from: addDays(today, -(EXPORT_SHEETS_DAYS - 1)) };
      const tabs: SheetTab[] = [];
      for (const d of datasets) {
        const rows = await buildExportRows(d, scope);
        counts[d] = rows.length;
        tabs.push(sheetTab(d, rows, { timezone: exp.workspace.timezone, includeContacts: exp.includeContacts }));
      }
      await writeSpreadsheet(token, exp.spreadsheetId, tabs);
    } else {
      if (!exp.bqProjectId || !exp.bqDataset) throw new GoogleExportError("INVALID", "No BigQuery dataset is set for this export.");
      const days = bqWindowDays(exp.lastSuccessAt, today, exp.workspace.timezone);
      const from = addDays(today, -(days - 1));
      const t: BqTarget = { projectId: exp.bqProjectId, datasetId: exp.bqDataset, location: exp.bqLocation };
      const location = await ensureBqDataset(token, t);
      if (location && location !== exp.bqLocation) {
        t.location = location;
        await prisma.dataExport.update({ where: { id: exp.id }, data: { bqLocation: location } });
      }
      // Leads changed since the last good run (it read them at its start, `now` then), wherever their day falls.
      const changedSince = exp.lastSuccessAt ?? dayStartIn(from, exp.workspace.timezone);
      const extraDays = datasets.includes("lead_roi") ? await changedLeadDays(exp.workspaceId, exp.workspace.timezone, changedSince, from, today) : [];
      const scope = { ...base, from, changedSince, extraDays };
      const stamp = `${now.getTime()}_${run.id}`.replace(/[^A-Za-z0-9_]/g, "");
      for (const d of datasets) {
        const fields = bqFields(d);
        await ensureBqTable(token, t, d, fields, DATASETS[d].partition, `Ashniva export: ${EXPORT_DATASET_INFO[d].description}.`);
        const rows = await buildExportRows(d, scope);
        counts[d] = rows.length;
        const stage = `_ashniva_stage_${d}_${exp.id}`;
        const params = [
          { name: "workspace_id", type: "STRING" as const, value: exp.workspaceId },
          { name: "since", type: "DATE" as const, value: from },
        ];
        if (rows.length) {
          await loadBqTable(token, t, stage, fields, rows.map((r) => bqRow(d, r)), { jobId: `ashniva_load_${d}_${stamp}`, pollMs: opts.pollMs });
        } else {
          // Nothing new: an empty staging table still lets the MERGE delete rows that are gone.
          await runBqQuery(token, t, `CREATE OR REPLACE TABLE ${q(`${t.projectId}.${t.datasetId}.${stage}`)} AS SELECT * FROM ${q(`${t.projectId}.${t.datasetId}.${d}`)} WHERE FALSE`, [], { jobId: `ashniva_stage_${d}_${stamp}`, pollMs: opts.pollMs });
        }
        // Only lead ROI rebuilds whole older days; the leads table gets just the changed leads, so it must not delete there.
        await runBqQuery(token, t, mergeSql(d, t, stage, exp.includeContacts, d === "lead_roi" ? extraDays : []), params, { jobId: `ashniva_merge_${d}_${stamp}`, pollMs: opts.pollMs });
        await deleteBqTable(token, t, stage).catch(() => undefined);
      }
    }

    const finished = await prisma.dataExportRun.update({ where: { id: run.id }, data: { status: "SUCCESS", rowCounts: counts, finishedAt: new Date() } });
    await prisma.dataExport.update({ where: { id: exp.id }, data: { failuresInRow: 0, pausedAt: null, pauseReason: null, lastRunAt: now, lastSuccessAt: now } });
    return finished;
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const failed = await prisma.dataExportRun.update({ where: { id: run.id }, data: { status: "FAILED", error: message, rowCounts: counts, finishedAt: new Date() } });
    await recordFailure(exp, message, err instanceof GoogleExportError && err.stopsExport, now);
    return failed;
  }
}

async function recordFailure(exp: ExportWithContext, message: string, stopNow: boolean, now: Date) {
  const updated = await prisma.dataExport.update({ where: { id: exp.id }, data: { failuresInRow: { increment: 1 }, lastRunAt: now } });
  if (!stopNow && updated.failuresInRow < EXPORT_PAUSE_AFTER) return;
  // Only the call that actually pauses sends the alert.
  const paused = await prisma.dataExport.updateMany({ where: { id: exp.id, pausedAt: null }, data: { pausedAt: now, pauseReason: message } });
  if (paused.count === 0) return;
  await notify({
    orgId: exp.orgId,
    workspaceId: exp.workspaceId,
    type: "exports.paused",
    title: `${exp.kind === "BIGQUERY" ? "BigQuery" : "Google Sheets"} export is paused`,
    body: message,
    link: `/w/${exp.workspaceId}/integrations`,
    ctaLabel: "Open Integrations",
    roles: ["OWNER", "ADMIN"],
    email: true,
    emailPref: "syncFailures",
  }).catch((err) => console.error("[exports] alert failed", err));
}

// ───────── Schedule ─────────

/**
 * Claims the exports due now: at or after 6:00 workspace time, once per local day, enabled, not paused,
 * on a plan that includes them. Returns their ids (each claimed exactly once, even with two workers).
 */
export async function claimDueExports(now = new Date()): Promise<string[]> {
  const candidates = await prisma.dataExport.findMany({
    where: { enabled: true, pausedAt: null, connectionId: { not: null }, workspace: { archivedAt: null } },
    select: { id: true, lastScheduledDay: true, workspace: { select: { timezone: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
  });
  const due: string[] = [];
  for (const c of candidates) {
    if (!exportsAllowed(c.workspace.org, now)) continue;
    const p = localParts(now, c.workspace.timezone);
    if (p.hour < EXPORT_HOUR || c.lastScheduledDay === p.day) continue;
    const claimed = await prisma.dataExport.updateMany({
      where: { id: c.id, OR: [{ lastScheduledDay: null }, { lastScheduledDay: { not: p.day } }] },
      data: { lastScheduledDay: p.day },
    });
    if (claimed.count) due.push(c.id);
  }
  return due;
}

/** Worker tick: queues one job per due export. */
export async function queueDueExports(now = new Date()) {
  const ids = await claimDueExports(now);
  const queue = getAutomationQueue();
  for (const id of ids) await queue.add("data-export", { exportId: id }, { jobId: `export-${id}-${now.toISOString().slice(0, 10)}` });
  return { queued: ids.length };
}

/** Marks today's 6:00 run as done when someone exports by hand after 6:00, so it doesn't run twice. */
export async function markManualRun(exportId: string, timezone: string, now = new Date()) {
  const p = localParts(now, timezone);
  if (p.hour >= EXPORT_HOUR) await prisma.dataExport.update({ where: { id: exportId }, data: { lastScheduledDay: p.day } });
}
