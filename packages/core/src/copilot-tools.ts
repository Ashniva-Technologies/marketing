/**
 * The copilot's read tools. Each one is a fixed query (no free-form SQL), scoped to one workspace,
 * checked against the asking person's permissions, and returns aggregates. Lead contact details never
 * leave here: the only per-lead tool needs leads:manage and returns a first name, status and campaign.
 */
import { num, prisma, Prisma } from "@ashniva/db";
import {
  COPILOT_TOOLS,
  CRM_LEADS,
  PLATFORMS,
  PLATFORM_INFO,
  VISIBLE_PLATFORMS,
  addDays,
  can,
  daysBetween,
  deriveMetrics,
  eachDay,
  emptyTotals,
  previousPeriod,
  type CopilotChartSpec,
  type CopilotToolName,
  type MetricTotals,
  type Permission,
  type Platform,
  type PlanId,
  type Role,
  RCA_METRICS,
  type RcaMetric,
  isQualifiedStage,
  LEAD_STATUSES,
} from "@ashniva/shared";
import { z } from "zod";
import { clip, scrubPersonal } from "./ai-metered";
import { listFatiguedAds, refreshWorkspaceFatigue } from "./creative-fatigue";
import { compareCreativeTags, getCreativeInsights } from "./creative-insights"; // Creative analytics
import { listCompetitorAds, listCompetitors } from "./competitor-ads"; // Competitor ads
import { dayIn } from "./digest";
import { addTotals, fxContext, roundMoney, scaleMoney, type FxContext } from "./fx";
import { BOOKED_VALUE_ONLY } from "./lead-revenue";
import { rootCauseAnalysis } from "./root-cause"; // Why did this change?

export interface CopilotContext {
  orgId: string;
  workspaceId: string;
  userId: string;
  role: Role;
  plan: PlanId;
  currency: string;
  timezone: string;
  /** YYYY-MM-DD in the workspace's timezone */
  today: string;
}

export class CopilotToolError extends Error {}

export interface ToolOutput {
  data: unknown;
  chart?: CopilotChartSpec | null;
}

interface ToolDef<A> {
  name: CopilotToolName;
  description: string;
  args: z.ZodType<A>;
  argsHelp: string;
  run: (ctx: CopilotContext, args: A) => Promise<ToolOutput>;
}

// ───────── Shared helpers ─────────

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const rangeArgs = { from: isoDate.optional(), to: isoDate.optional() };
const MAX_RANGE_DAYS = 366;

/** The asked range, defaulting to the last 7 days up to today; never past today or longer than a year. */
export function resolveRange(ctx: CopilotContext, a: { from?: string; to?: string }, defaultDays = 7) {
  let to = a.to && a.to <= ctx.today ? a.to : ctx.today;
  let from = a.from ?? addDays(to, -(defaultDays - 1));
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
  return { from, to };
}

/** Midnight of `day` in `tz`, as an instant. */
export function zonedDayStart(day: string, tz: string): Date {
  const guess = new Date(`${day}T00:00:00Z`);
  try {
    const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(guess);
    const get = (t: string) => f.find((p) => p.type === t)?.value ?? "00";
    const wall = new Date(`${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:00Z`);
    return new Date(guess.getTime() - (wall.getTime() - guess.getTime()));
  } catch {
    return guess;
  }
}
const zonedRange = (ctx: CopilotContext, r: { from: string; to: string }) => ({ gte: zonedDayStart(r.from, ctx.timezone), lt: zonedDayStart(addDays(r.to, 1), ctx.timezone) });
const metricDates = (r: { from: string; to: string }) => ({ gte: new Date(`${r.from}T00:00:00Z`), lte: new Date(`${r.to}T00:00:00Z`) });

const money = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);
const pct = (n: number | null) => (n == null ? null : Math.round(n * 10_000) / 100);
const changePct = (now: number | null, before: number | null) => (now != null && before != null && before !== 0 ? Math.round(((now - before) / Math.abs(before)) * 1000) / 10 : null);
const div = (a: number, b: number) => (b > 0 ? a / b : null);

async function accountsOf(ctx: CopilotContext, platform?: Platform) {
  return prisma.adAccount.findMany({
    where: { workspaceId: ctx.workspaceId, platform: platform ? platform : { in: [...VISIBLE_PLATFORMS] }, connection: { status: { not: "REVOKED" } } },
    select: { id: true, currency: true, platform: true },
  });
}

/** A campaign id the model passed, checked against this workspace. */
async function ownCampaign(ctx: CopilotContext, campaignId: string) {
  const c = await prisma.campaign.findFirst({ where: { id: campaignId, adAccount: { workspaceId: ctx.workspaceId } }, select: { id: true, name: true, platform: true } });
  if (!c) throw new CopilotToolError(`No campaign with id ${clip(campaignId, 40)} in this workspace. Use list_campaigns to find ids.`);
  return c;
}

async function ownSite(ctx: CopilotContext, siteId: string) {
  const s = await prisma.siteProperty.findFirst({ where: { id: siteId, workspaceId: ctx.workspaceId, archivedAt: null }, select: { id: true, name: true, domain: true } });
  if (!s) throw new CopilotToolError(`No website with id ${clip(siteId, 40)} in this workspace.`);
  return s;
}

const platformName = (p: Platform | null) => (p ? PLATFORM_INFO[p]?.name ?? p : "CRM & website");

// ───────── list_campaigns ─────────

const listCampaigns: ToolDef<{ platform?: Platform; status?: "ACTIVE" | "PAUSED" | "ARCHIVED" | "REMOVED"; search?: string }> = {
  name: "list_campaigns",
  description: "Campaigns in this workspace with their ids, platform, status and daily budget. Use it to find campaign ids.",
  args: z.object({ platform: z.enum(PLATFORMS).optional(), status: z.enum(["ACTIVE", "PAUSED", "ARCHIVED", "REMOVED"]).optional(), search: z.string().max(80).optional() }),
  argsHelp: '{"platform"?: "META" | "GOOGLE" | ..., "status"?: "ACTIVE" | "PAUSED", "search"?: "part of a name"}',
  async run(ctx, a) {
    const rows = await prisma.campaign.findMany({
      where: {
        adAccount: { workspaceId: ctx.workspaceId },
        platform: a.platform ? a.platform : { in: [...VISIBLE_PLATFORMS] },
        ...(a.status ? { status: a.status } : {}),
        ...(a.search ? { name: { contains: a.search, mode: "insensitive" as const } } : {}),
      },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      take: 50,
      select: { id: true, name: true, platform: true, status: true, deliveryStatus: true, objective: true, dailyBudget: true, adAccount: { select: { currency: true } } },
    });
    return {
      data: {
        campaigns: rows.map((c) => ({
          id: c.id,
          name: clip(c.name, 120),
          platform: c.platform,
          status: c.status,
          delivery: c.deliveryStatus,
          objective: c.objective,
          dailyBudget: c.dailyBudget == null ? null : num(c.dailyBudget),
          currency: c.adAccount.currency,
        })),
      },
    };
  },
};

// ───────── ad_metrics ─────────

type GroupBy = "total" | "platform" | "campaign" | "ad" | "day";
const SORTS = ["spend", "cpl", "ctr", "cpc", "roas", "conversions", "leads"] as const;

interface Bucket {
  totals: MetricTotals;
  leads: number;
}

async function metricBuckets(fx: FxContext, accountIds: string[], level: "CAMPAIGN" | "AD", r: { from: string; to: string }, groupBy: GroupBy, campaignId?: string) {
  const out = new Map<string, Bucket>();
  if (accountIds.length === 0) return out;
  const rows = await prisma.metricDaily.groupBy({
    by: ["entityId", "adAccountId", "platform", "date"],
    where: { adAccountId: { in: accountIds }, level, date: metricDates(r), ...(campaignId ? { campaignId } : {}) },
    _sum: { impressions: true, clicks: true, spend: true, conversions: true, conversionValue: true, videoViews: true },
  });
  for (const m of rows) {
    const key = groupBy === "total" ? "total" : groupBy === "platform" ? m.platform : groupBy === "day" ? m.date.toISOString().slice(0, 10) : m.entityId;
    const t: MetricTotals = {
      impressions: m._sum.impressions ?? 0,
      clicks: m._sum.clicks ?? 0,
      spend: num(m._sum.spend),
      conversions: num(m._sum.conversions),
      conversionValue: num(m._sum.conversionValue),
      videoViews: m._sum.videoViews ?? 0,
    };
    const b = out.get(key) ?? { totals: emptyTotals(), leads: 0 };
    b.totals = addTotals(b.totals, scaleMoney(t, fx.accountFactor(m.adAccountId, m.date)));
    out.set(key, b);
  }
  return out;
}

async function leadCounts(ctx: CopilotContext, r: { from: string; to: string }, groupBy: GroupBy, filter: { platform?: Platform; campaignId?: string }) {
  const where: Prisma.LeadWhereInput = {
    workspaceId: ctx.workspaceId,
    createdTime: zonedRange(ctx, r),
    ...(filter.platform ? { platform: filter.platform } : {}),
    ...(filter.campaignId ? { campaignId: filter.campaignId } : {}),
  };
  const out = new Map<string, number>();
  if (groupBy === "day") {
    const rows = await prisma.lead.findMany({ where, select: { createdTime: true }, take: 50_000 });
    for (const l of rows) {
      const d = dayIn(l.createdTime, ctx.timezone);
      out.set(d, (out.get(d) ?? 0) + 1);
    }
    return out;
  }
  if (groupBy === "total") {
    out.set("total", await prisma.lead.count({ where: { ...where, platform: filter.platform ?? { not: null } } }));
    return out;
  }
  const by = groupBy === "platform" ? "platform" : groupBy === "campaign" ? "campaignId" : "adId";
  const rows = await prisma.lead.groupBy({ by: [by], where, _count: { _all: true } });
  for (const g of rows) {
    const k = (g as Record<string, unknown>)[by];
    if (typeof k === "string") out.set(k, g._count._all);
  }
  return out;
}

function shape(b: Bucket | undefined) {
  const t = roundMoney(b?.totals ?? emptyTotals());
  const d = deriveMetrics(t);
  const leads = b?.leads ?? 0;
  return {
    spend: money(t.spend),
    impressions: t.impressions,
    clicks: t.clicks,
    conversions: Math.round(t.conversions * 100) / 100,
    conversionValue: money(t.conversionValue),
    leads,
    ctrPct: pct(d.ctr),
    cpc: money(d.cpc),
    cpm: money(d.cpm),
    cpa: money(d.cpa),
    cpl: money(div(t.spend, leads)),
    roas: d.roas == null ? null : Math.round(d.roas * 100) / 100,
  };
}

const adMetrics: ToolDef<{ from?: string; to?: string; groupBy: GroupBy; platform?: Platform; campaignId?: string; compare: boolean; sortBy: (typeof SORTS)[number]; limit: number }> = {
  name: "ad_metrics",
  description:
    "Ad performance (spend, impressions, clicks, CTR, CPC, CPM, conversions, CPA, ROAS, leads and cost per lead; leads = leads from the ad platforms' own forms) in the workspace currency, for a date range, grouped by total, platform, campaign, ad or day, with the previous period of the same length for comparison.",
  args: z.object({
    ...rangeArgs,
    groupBy: z.enum(["total", "platform", "campaign", "ad", "day"]).default("total"),
    platform: z.enum(PLATFORMS).optional(),
    campaignId: z.string().max(60).optional(),
    compare: z.boolean().default(true),
    sortBy: z.enum(SORTS).default("spend"),
    limit: z.number().int().min(1).max(25).default(10),
  }),
  argsHelp: '{"from"?: "YYYY-MM-DD", "to"?: "YYYY-MM-DD", "groupBy"?: "total"|"platform"|"campaign"|"ad"|"day", "platform"?: "META"|..., "campaignId"?: "...", "compare"?: true, "sortBy"?: "spend"|"cpl"|"ctr"|"cpc"|"roas"|"conversions"|"leads", "limit"?: 10}',
  async run(ctx, a) {
    const range = resolveRange(ctx, a);
    const prevRange = previousPeriod(range.from, range.to);
    const campaign = a.campaignId ? await ownCampaign(ctx, a.campaignId) : null;
    const accounts = await accountsOf(ctx, a.platform);
    const fx = await fxContext(ctx.currency, accounts, { from: prevRange.from, to: range.to });
    const ids = accounts.map((x) => x.id);
    const level = a.groupBy === "ad" ? "AD" : "CAMPAIGN";
    const filter = { platform: a.platform, campaignId: campaign?.id };
    const collect = async (r: { from: string; to: string }) => {
      const [buckets, leads] = await Promise.all([metricBuckets(fx, ids, level, r, a.groupBy, campaign?.id), leadCounts(ctx, r, a.groupBy, filter)]);
      for (const [k, n] of leads) {
        if (a.groupBy === "platform" && !(PLATFORMS as readonly string[]).includes(k)) continue;
        const b = buckets.get(k) ?? { totals: emptyTotals(), leads: 0 };
        b.leads += n;
        buckets.set(k, b);
      }
      return buckets;
    };
    const [now, before] = await Promise.all([collect(range), a.compare && a.groupBy !== "day" ? collect(prevRange) : Promise.resolve(new Map<string, Bucket>())]);

    // Names for campaign and ad rows, only from this workspace.
    const keys = [...new Set([...now.keys(), ...before.keys()])];
    const names = new Map<string, { name: string; platform: Platform; campaignId?: string }>();
    if (a.groupBy === "campaign" && keys.length) {
      for (const c of await prisma.campaign.findMany({ where: { id: { in: keys }, adAccount: { workspaceId: ctx.workspaceId } }, select: { id: true, name: true, platform: true } })) names.set(c.id, { name: c.name, platform: c.platform });
    }
    if (a.groupBy === "ad" && keys.length) {
      for (const x of await prisma.ad.findMany({ where: { id: { in: keys }, adAccount: { workspaceId: ctx.workspaceId } }, select: { id: true, name: true, campaignId: true, campaign: { select: { platform: true } } } })) names.set(x.id, { name: x.name, platform: x.campaign.platform, campaignId: x.campaignId });
    }

    let rows = (a.groupBy === "day" ? eachDay(range.from, range.to) : keys)
      .filter((k) => a.groupBy !== "campaign" && a.groupBy !== "ad" ? true : names.has(k))
      .map((k) => {
        const cur = shape(now.get(k));
        const prev = a.compare && a.groupBy !== "day" ? shape(before.get(k)) : null;
        const label = a.groupBy === "campaign" || a.groupBy === "ad" ? clip(names.get(k)!.name, 100) : a.groupBy === "platform" ? platformName(k as Platform) : k;
        return {
          key: k,
          label,
          ...(names.get(k)?.campaignId ? { campaignId: names.get(k)!.campaignId } : {}),
          ...(a.groupBy === "campaign" || a.groupBy === "ad" ? { platform: names.get(k)!.platform } : {}),
          ...cur,
          ...(prev
            ? {
                previous: prev,
                change: { spendPct: changePct(cur.spend, prev.spend), ctrPct: changePct(cur.ctrPct, prev.ctrPct), cpcPct: changePct(cur.cpc, prev.cpc), cpmPct: changePct(cur.cpm, prev.cpm), cplPct: changePct(cur.cpl, prev.cpl), leadsPct: changePct(cur.leads, prev.leads), roasPct: changePct(cur.roas, prev.roas) },
              }
            : {}),
        };
      });
    if (a.groupBy !== "day") {
      const lowerFirst = a.sortBy === "cpl" || a.sortBy === "cpc";
      const v = (r: (typeof rows)[number]) => {
        const map = { spend: r.spend, cpl: r.cpl, ctr: r.ctrPct, cpc: r.cpc, roas: r.roas, conversions: r.conversions, leads: r.leads };
        return map[a.sortBy];
      };
      rows = rows.filter((r) => (r.spend ?? 0) > 0 || r.leads > 0 || r.impressions > 0 || (r as { previous?: { spend: number | null } }).previous?.spend);
      rows.sort((x, y) => {
        const vx = v(x);
        const vy = v(y);
        if (vx == null) return 1;
        if (vy == null) return -1;
        return lowerFirst ? vx - vy : vy - vx;
      });
      rows = rows.slice(0, a.limit);
    }

    let chart: CopilotChartSpec | null = null;
    if (a.groupBy === "day" && rows.length > 1) {
      const useCpl = rows.some((r) => r.leads > 0);
      chart = {
        type: "line",
        title: useCpl ? "Cost per lead by day" : "Spend by day",
        unit: "money",
        currency: ctx.currency,
        x: rows.map((r) => r.key),
        series: [{ key: useCpl ? "cpl" : "spend", label: useCpl ? "Cost per lead" : "Spend", values: rows.map((r) => (useCpl ? r.cpl : r.spend)) }],
      };
    } else if (a.groupBy !== "day" && a.groupBy !== "total" && rows.length > 0) {
      const metric = a.sortBy;
      const pick = (r: (typeof rows)[number]) => ({ spend: r.spend, cpl: r.cpl, ctr: r.ctrPct, cpc: r.cpc, roas: r.roas, conversions: r.conversions, leads: r.leads })[metric];
      const unit: CopilotChartSpec["unit"] = metric === "ctr" ? "percent" : metric === "roas" || metric === "conversions" || metric === "leads" ? "number" : "money";
      const titles = { spend: "Spend", cpl: "Cost per lead", ctr: "CTR", cpc: "Cost per click", roas: "ROAS", conversions: "Conversions", leads: "Leads" };
      const top = rows.slice(0, 8);
      chart = {
        type: "bar",
        title: `${titles[metric]} by ${a.groupBy}`,
        unit,
        currency: unit === "money" ? ctx.currency : null,
        x: top.map((r) => r.label),
        series: [
          { key: "current", label: `${range.from} to ${range.to}`, values: top.map(pick) },
          ...(a.compare ? [{ key: "previous", label: `${prevRange.from} to ${prevRange.to}`, values: top.map((r) => { const p = (r as { previous?: typeof r }).previous; return p ? pick(p as typeof r) : null; }) }] : []),
        ],
      };
    }
    return { data: { currency: ctx.currency, range, previousRange: a.compare && a.groupBy !== "day" ? prevRange : null, fx: fx.info.conversion, groupBy: a.groupBy, rows }, chart };
  },
};

// ───────── leads_breakdown ─────────

const leadsBreakdown: ToolDef<{ from?: string; to?: string; by: "status" | "source" | "platform" | "campaign" | "day"; platform?: Platform | typeof CRM_LEADS; campaignId?: string }> = {
  name: "leads_breakdown",
  description: "Lead counts (no personal details) for a date range, by status (NEW, CONTACTED, QUALIFIED, WON, LOST), source, platform, campaign or day, with qualified and won counts and total value.",
  args: z.object({ ...rangeArgs, by: z.enum(["status", "source", "platform", "campaign", "day"]).default("status"), platform: z.enum([...PLATFORMS, CRM_LEADS]).optional(), campaignId: z.string().max(60).optional() }),
  argsHelp: '{"from"?: "YYYY-MM-DD", "to"?: "YYYY-MM-DD", "by"?: "status"|"source"|"platform"|"campaign"|"day", "platform"?: "META"|"GOOGLE"|"CRM"|..., "campaignId"?: "..."}',
  async run(ctx, a) {
    const range = resolveRange(ctx, a);
    if (a.campaignId) await ownCampaign(ctx, a.campaignId);
    const rows = await prisma.lead.findMany({
      where: {
        workspaceId: ctx.workspaceId,
        createdTime: zonedRange(ctx, range),
        ...(a.platform ? { platform: a.platform === CRM_LEADS ? null : a.platform } : {}),
        ...(a.campaignId ? { campaignId: a.campaignId } : {}),
      },
      select: { status: true, source: true, platform: true, campaignId: true, campaignName: true, createdTime: true, value: true, leadSourceId: true },
      take: 50_000,
    });
    const groups = new Map<string, { label: string; leads: number; qualified: number; won: number; lost: number; value: number }>();
    for (const l of rows) {
      const key =
        a.by === "status" ? l.status : a.by === "source" ? (l.source ?? (l.leadSourceId ? "crm" : l.platform ?? "crm")) : a.by === "platform" ? (l.platform ?? CRM_LEADS) : a.by === "campaign" ? (l.campaignId ?? `name:${l.campaignName ?? ""}`) : dayIn(l.createdTime, ctx.timezone);
      const label = a.by === "campaign" ? clip(l.campaignName ?? "No campaign", 100) : a.by === "platform" ? platformName(l.platform) : key;
      const g = groups.get(key) ?? { label, leads: 0, qualified: 0, won: 0, lost: 0, value: 0 };
      g.leads++;
      if (isQualifiedStage(l.status)) g.qualified++;
      if (l.status === "WON") g.won++;
      if (l.status === "LOST") g.lost++;
      if (l.value != null) g.value += num(l.value);
      groups.set(key, g);
    }
    let list = [...groups.entries()].map(([key, g]) => ({ key: a.by === "campaign" && key.startsWith("name:") ? null : key, ...g, value: money(g.value) }));
    if (a.by === "day") {
      const by = new Map(list.map((g) => [g.key, g]));
      list = eachDay(range.from, range.to).map((d) => by.get(d) ?? { key: d, label: d, leads: 0, qualified: 0, won: 0, lost: 0, value: 0 });
    } else list.sort((x, y) => y.leads - x.leads);
    const top = a.by === "day" ? list : list.slice(0, 15);
    const chart: CopilotChartSpec | null =
      top.length > 1
        ? { type: a.by === "day" ? "line" : "bar", title: `Leads by ${a.by}`, unit: "number", currency: null, x: top.map((g) => g.label), series: [{ key: "leads", label: "Leads", values: top.map((g) => g.leads) }, { key: "qualified", label: "Qualified or won", values: top.map((g) => g.qualified) }] }
        : null;
    return { data: { range, total: rows.length, currency: ctx.currency, groups: top }, chart };
  },
};

// ───────── recent_leads (needs leads:manage) ─────────

const recentLeads: ToolDef<{ from?: string; to?: string; status?: "NEW" | "CONTACTED" | "QUALIFIED" | "WON" | "LOST"; platform?: Platform | typeof CRM_LEADS; campaignId?: string; limit: number }> = {
  name: "recent_leads",
  description: "The latest individual leads with only first name, status, platform, campaign, date and value (no email, phone or form answers).",
  args: z.object({ ...rangeArgs, status: z.enum(LEAD_STATUSES).optional(), platform: z.enum([...PLATFORMS, CRM_LEADS]).optional(), campaignId: z.string().max(60).optional(), limit: z.number().int().min(1).max(10).default(10) }),
  argsHelp: '{"from"?: "YYYY-MM-DD", "to"?: "YYYY-MM-DD", "status"?: "NEW"|"CONTACTED"|"QUALIFIED"|"WON"|"LOST", "platform"?: "META"|"CRM"|..., "campaignId"?: "...", "limit"?: 10}',
  async run(ctx, a) {
    const range = resolveRange(ctx, a, 30);
    if (a.campaignId) await ownCampaign(ctx, a.campaignId);
    const rows = await prisma.lead.findMany({
      where: {
        workspaceId: ctx.workspaceId,
        createdTime: zonedRange(ctx, range),
        ...(a.status ? { status: a.status } : {}),
        ...(a.platform ? { platform: a.platform === CRM_LEADS ? null : a.platform } : {}),
        ...(a.campaignId ? { campaignId: a.campaignId } : {}),
      },
      orderBy: { createdTime: "desc" },
      take: a.limit,
      // Deliberately narrow: no email, phone, form fields, notes or comments.
      select: { id: true, name: true, status: true, platform: true, campaignName: true, createdTime: true, value: true },
    });
    return {
      data: {
        range,
        leads: rows.map((l) => ({
          id: l.id,
          firstName: clip(scrubPersonal((l.name ?? "").trim().split(/\s+/)[0] ?? ""), 20) || null,
          status: l.status,
          platform: l.platform ?? CRM_LEADS,
          campaign: l.campaignName ? clip(l.campaignName, 100) : null,
          date: dayIn(l.createdTime, ctx.timezone),
          value: l.value == null ? null : num(l.value),
        })),
      },
    };
  },
};

// ───────── lead_roi ─────────

const leadRoi: ToolDef<{ from?: string; to?: string; platform?: Platform }> = {
  name: "lead_roi",
  description: "Lead ROI per campaign: spend, leads, qualified and won leads, revenue from won leads, cost per lead / qualified lead / won lead and true ROAS, worst first.",
  args: z.object({ ...rangeArgs, platform: z.enum(PLATFORMS).optional() }),
  argsHelp: '{"from"?: "YYYY-MM-DD", "to"?: "YYYY-MM-DD", "platform"?: "META"|...}',
  async run(ctx, a) {
    const range = resolveRange(ctx, a, 30);
    const accounts = await accountsOf(ctx, a.platform);
    const fx = await fxContext(ctx.currency, accounts, range);
    const ids = accounts.map((x) => x.id);
    const leadWhere = { workspaceId: ctx.workspaceId, createdTime: zonedRange(ctx, range), ...(a.platform ? { platform: a.platform } : {}) };
    const [spendRows, leadRows, bookedRows] = await Promise.all([
      ids.length ? prisma.metricDaily.findMany({ where: { level: "CAMPAIGN", adAccountId: { in: ids }, date: metricDates(range) }, select: { entityId: true, adAccountId: true, date: true, spend: true } }) : [],
      prisma.lead.groupBy({ by: ["campaignId", "campaignName", "status"], where: leadWhere, _count: { _all: true }, _sum: { netCollections: true } }),
      prisma.lead.groupBy({ by: ["campaignId", "campaignName"], where: { ...leadWhere, ...BOOKED_VALUE_ONLY }, _sum: { value: true } }),
    ]);
    type Acc = { name: string; spend: number; leads: number; qualified: number; won: number; revenue: number };
    const acc = new Map<string, Acc>();
    const get = (k: string, name: string) => {
      const x = acc.get(k) ?? { name, spend: 0, leads: 0, qualified: 0, won: 0, revenue: 0 };
      acc.set(k, x);
      return x;
    };
    const campaignIds = [...new Set([...spendRows.map((s) => s.entityId), ...leadRows.flatMap((l) => (l.campaignId ? [l.campaignId] : []))])];
    const names = new Map((campaignIds.length ? await prisma.campaign.findMany({ where: { id: { in: campaignIds }, adAccount: { workspaceId: ctx.workspaceId } }, select: { id: true, name: true } }) : []).map((c) => [c.id, c.name]));
    for (const s of spendRows) get(s.entityId, names.get(s.entityId) ?? "Unknown campaign").spend += num(s.spend) * fx.accountFactor(s.adAccountId, s.date);
    for (const l of leadRows) {
      const k = l.campaignId && names.has(l.campaignId) ? l.campaignId : `name:${l.campaignName ?? "No campaign"}`;
      const x = get(k, (l.campaignId && names.get(l.campaignId)) || l.campaignName || "No campaign");
      x.leads += l._count._all;
      if (isQualifiedStage(l.status)) x.qualified += l._count._all;
      if (l.status === "WON") {
        x.won += l._count._all;
      }
      x.revenue += num(l._sum.netCollections);
    }
    for (const l of bookedRows) {
      const k = l.campaignId && names.has(l.campaignId) ? l.campaignId : `name:${l.campaignName ?? "No campaign"}`;
      get(k, (l.campaignId && names.get(l.campaignId)) || l.campaignName || "No campaign").revenue += num(l._sum.value);
    }
    const row = (k: string | null, x: Acc) => ({
      campaignId: k && !k.startsWith("name:") ? k : null,
      name: clip(x.name, 100),
      spend: money(x.spend),
      leads: x.leads,
      qualified: x.qualified,
      won: x.won,
      revenue: money(x.revenue),
      costPerLead: money(div(x.spend, x.leads)),
      costPerQualified: money(div(x.spend, x.qualified)),
      costPerWon: money(div(x.spend, x.won)),
      roas: x.spend > 0 ? Math.round((x.revenue / x.spend) * 100) / 100 : null,
    });
    const rows = [...acc.entries()].filter(([, x]) => x.spend > 0 || x.leads > 0).map(([k, x]) => row(k, x));
    rows.sort((p, q) => ((q.spend ?? 0) > 0 ? 1 : 0) - ((p.spend ?? 0) > 0 ? 1 : 0) || (p.roas ?? 0) - (q.roas ?? 0) || (q.spend ?? 0) - (p.spend ?? 0));
    const total = [...acc.values()].reduce<Acc>((t, x) => ({ name: "All campaigns", spend: t.spend + x.spend, leads: t.leads + x.leads, qualified: t.qualified + x.qualified, won: t.won + x.won, revenue: t.revenue + x.revenue }), { name: "All campaigns", spend: 0, leads: 0, qualified: 0, won: 0, revenue: 0 });
    const charted = rows.filter((r) => r.costPerQualified != null).slice(0, 8);
    return {
      data: { range, currency: ctx.currency, totals: row(null, total), campaigns: rows.slice(0, 20) },
      chart: charted.length > 1 ? { type: "bar", title: "Cost per qualified lead", unit: "money", currency: ctx.currency, x: charted.map((r) => r.name), series: [{ key: "cpq", label: "Cost per qualified lead", values: charted.map((r) => r.costPerQualified) }] } : null,
    };
  },
};

// ───────── site_analytics ─────────

const n = (v: unknown) => Number(v ?? 0);

const siteAnalytics: ToolDef<{ from?: string; to?: string; siteId?: string }> = {
  name: "site_analytics",
  description: "Website analytics for a tracked site: visitors, sessions, page views, top pages and channels, frustrated clicks, site errors, form starts vs sends and the field people stop at, call/WhatsApp taps. Without siteId it lists the sites (and uses the only one if there is just one).",
  args: z.object({ ...rangeArgs, siteId: z.string().max(60).optional() }),
  argsHelp: '{"from"?: "YYYY-MM-DD", "to"?: "YYYY-MM-DD", "siteId"?: "..."}',
  async run(ctx, a) {
    const range = resolveRange(ctx, a);
    const sites = await prisma.siteProperty.findMany({ where: { workspaceId: ctx.workspaceId, archivedAt: null }, select: { id: true, name: true, domain: true }, take: 20 });
    const site = a.siteId ? await ownSite(ctx, a.siteId) : sites.length === 1 ? sites[0]! : null;
    if (!site) return { data: { range, sites, note: sites.length ? "Pass siteId to get one site's numbers." : "No website is tracked in this workspace yet." } };
    const z0 = zonedRange(ctx, range);
    const w = Prisma.sql`"propertyId" = ${site.id} AND "createdAt" >= ${z0.gte} AND "createdAt" < ${z0.lt}`;
    const [totals, events, pages, channels, forms, daily, engaged] = await Promise.all([
      prisma.$queryRaw<{ visitors: bigint; sessions: bigint; views: bigint }[]>`SELECT count(DISTINCT "visitorId") AS visitors, count(DISTINCT "sessionId") AS sessions, count(*) AS views FROM site_events WHERE ${w} AND type = 'pageview'`,
      prisma.$queryRaw<{ name: string; c: bigint }[]>`SELECT name, count(*) AS c FROM site_events WHERE ${w} AND name IN ('rage_click','dead_click','js_error','form_start','form_submit','call_click','whatsapp_click') GROUP BY 1`,
      prisma.$queryRaw<{ path: string; views: bigint; visitors: bigint }[]>`SELECT path, count(*) AS views, count(DISTINCT "visitorId") AS visitors FROM site_events WHERE ${w} AND type = 'pageview' AND path IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 5`,
      prisma.$queryRaw<{ channel: string | null; sessions: bigint }[]>`SELECT channel, count(DISTINCT "sessionId") AS sessions FROM site_events WHERE ${w} AND type = 'pageview' GROUP BY 1 ORDER BY 2 DESC LIMIT 6`,
      prisma.$queryRaw<{ path: string; form: string; starts: bigint; sent: bigint }[]>`
        WITH per AS (SELECT path, props->>'form' AS form, "sessionId", bool_or(name = 'form_submit') AS sent FROM site_events
          WHERE ${w} AND type = 'event' AND name IN ('form_start','form_submit') AND props->>'form' IS NOT NULL AND path IS NOT NULL GROUP BY 1, 2, 3)
        SELECT path, form, count(*) AS starts, count(*) FILTER (WHERE sent) AS sent FROM per GROUP BY 1, 2 ORDER BY count(*) FILTER (WHERE NOT sent) DESC LIMIT 3`,
      prisma.$queryRaw<{ d: Date; visitors: bigint }[]>`SELECT ((("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${ctx.timezone})::date) AS d, count(DISTINCT "visitorId") AS visitors FROM site_events WHERE ${w} AND type = 'pageview' GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<{ ms: number | null }[]>`SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY "engagedMs") AS ms FROM site_events WHERE ${w} AND type = 'leave' AND "engagedMs" IS NOT NULL`,
    ]);
    const count = (name: string) => n(events.find((e) => e.name === name)?.c);
    const stops = await Promise.all(
      forms.map(async (f) => {
        const [last] = await prisma.$queryRaw<{ field: string; c: bigint }[]>`
          WITH done AS (SELECT DISTINCT "sessionId" FROM site_events WHERE ${w} AND name = 'form_submit' AND props->>'form' = ${f.form}),
          last AS (SELECT DISTINCT ON ("sessionId") "sessionId", props->>'field' AS field FROM site_events WHERE ${w} AND name = 'form_field' AND path = ${f.path} AND props->>'form' = ${f.form} AND "sessionId" NOT IN (SELECT "sessionId" FROM done) ORDER BY "sessionId", "createdAt" DESC)
          SELECT field, count(*) AS c FROM last WHERE field IS NOT NULL GROUP BY 1 ORDER BY c DESC LIMIT 1`;
        return { path: f.path, form: clip(f.form, 60), starts: n(f.starts), sent: n(f.sent), mostStopAt: last ? clip(last.field, 60) : null };
      }),
    );
    const byDay = new Map(daily.map((d) => [d.d.toISOString().slice(0, 10), n(d.visitors)]));
    const days = eachDay(range.from, range.to);
    return {
      data: {
        range,
        site: { id: site.id, name: site.name, domain: site.domain },
        otherSites: sites.filter((s) => s.id !== site.id).map((s) => ({ id: s.id, name: s.name })),
        visitors: n(totals[0]?.visitors),
        sessions: n(totals[0]?.sessions),
        pageViews: n(totals[0]?.views),
        medianSecondsOnPage: engaged[0]?.ms != null ? Math.round(Number(engaged[0].ms) / 1000) : null,
        formStarts: count("form_start"),
        formSends: count("form_submit"),
        callTaps: count("call_click"),
        whatsappTaps: count("whatsapp_click"),
        frustratedClicks: count("rage_click"),
        deadClicks: count("dead_click"),
        siteErrors: count("js_error"),
        topPages: pages.map((p) => ({ path: clip(p.path, 120), views: n(p.views), visitors: n(p.visitors) })),
        channels: channels.map((c) => ({ channel: c.channel ?? "direct", sessions: n(c.sessions) })),
        formDropOffs: stops,
      },
      chart: days.length > 1 ? { type: "line", title: `Visitors by day · ${site.domain}`, unit: "number", currency: null, x: days, series: [{ key: "visitors", label: "Visitors", values: days.map((d) => byDay.get(d) ?? 0) }] } : null,
    };
  },
};

// ───────── conversions_status ─────────

const conversionsStatus: ToolDef<{ days: number }> = {
  name: "conversions_status",
  description: "Whether lead stages and website events are reaching the ad platforms (Meta Conversions API, Google offline conversions): each destination's state and the last days' sent / failed / queued counts with the main errors.",
  args: z.object({ days: z.number().int().min(1).max(90).default(7) }),
  argsHelp: '{"days"?: 7}',
  async run(ctx, a) {
    const since = new Date(Date.now() - a.days * 86_400_000);
    const [dests, counts, errors] = await Promise.all([
      prisma.conversionDestination.findMany({ where: { workspaceId: ctx.workspaceId }, select: { id: true, platform: true, datasetName: true, enabled: true, pausedAt: true, pauseReason: true, failuresInRow: true, lastTestAt: true } }),
      prisma.conversionEvent.groupBy({ by: ["destinationId", "status"], where: { workspaceId: ctx.workspaceId, createdAt: { gte: since } }, _count: { _all: true } }),
      prisma.conversionEvent.groupBy({ by: ["destinationId", "error"], where: { workspaceId: ctx.workspaceId, createdAt: { gte: since }, status: "FAILED", error: { not: null } }, _count: { _all: true }, orderBy: { _count: { id: "desc" } }, take: 10 }),
    ]);
    return {
      data: {
        days: a.days,
        destinations: dests.map((d) => ({
          platform: d.platform,
          dataset: d.datasetName ? clip(d.datasetName, 80) : null,
          state: !d.enabled ? "off" : d.pausedAt ? "paused after failures" : "on",
          pauseReason: d.pauseReason ? clip(scrubPersonal(d.pauseReason), 160) : null,
          failuresInRow: d.failuresInRow,
          lastTestAt: d.lastTestAt?.toISOString() ?? null,
          events: Object.fromEntries(counts.filter((c) => c.destinationId === d.id).map((c) => [c.status, c._count._all])),
          topErrors: errors.filter((e) => e.destinationId === d.id).slice(0, 3).map((e) => ({ error: clip(scrubPersonal(e.error ?? ""), 160), count: e._count._all })),
        })),
      },
    };
  },
};

// ───────── recent_alerts ─────────

const recentAlerts: ToolDef<{ days: number }> = {
  name: "recent_alerts",
  description: "Alerts this person received for this workspace recently (spend spikes, delivery problems, sync failures, website problems, tired ads), plus how many ask-first changes are waiting for approval.",
  args: z.object({ days: z.number().int().min(1).max(60).default(7) }),
  argsHelp: '{"days"?: 7}',
  async run(ctx, a) {
    const since = new Date(Date.now() - a.days * 86_400_000);
    const [alerts, pending, tired] = await Promise.all([
      prisma.notification.findMany({ where: { userId: ctx.userId, workspaceId: ctx.workspaceId, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 20, select: { type: true, title: true, body: true, createdAt: true, readAt: true } }),
      prisma.ruleSuggestion.count({ where: { workspaceId: ctx.workspaceId, status: "PENDING" } }),
      prisma.adFatigue.count({ where: { workspaceId: ctx.workspaceId, clearedAt: null } }),
    ]);
    return {
      data: {
        days: a.days,
        alerts: alerts.map((x) => ({ type: x.type, title: clip(x.title, 160), detail: x.body ? clip(scrubPersonal(x.body), 240) : null, at: x.createdAt.toISOString(), read: x.readAt != null })),
        changesWaitingForApproval: pending,
        tiredAds: tired,
      },
    };
  },
};

// ───────── creative_fatigue ─────────

const creativeFatigue: ToolDef<{ campaignId?: string }> = {
  name: "creative_fatigue",
  description: "Ads that are wearing out: CTR fell well below the ad's own first days while cost per click, cost per result or frequency went up, with the day it started.",
  args: z.object({ campaignId: z.string().max(60).optional() }),
  argsHelp: '{"campaignId"?: "..."}',
  async run(ctx, a) {
    if (a.campaignId) await ownCampaign(ctx, a.campaignId);
    await refreshWorkspaceFatigue(ctx.workspaceId);
    const ads = await listFatiguedAds(ctx.workspaceId, { campaignId: a.campaignId });
    return {
      data: {
        tiredAds: ads.slice(0, 15).map((x) => ({
          adId: x.adId,
          ad: clip(x.adName, 100),
          campaignId: x.campaignId,
          campaign: clip(x.campaignName, 100),
          platform: x.platform,
          since: x.since,
          reason: x.reason,
          ctrBeforePct: pct(x.signals.baselineCtr),
          ctrNowPct: pct(x.signals.recentCtr),
        })),
      },
    };
  },
};

// ───────── creative_insights (creative analytics) ─────────

const tagKey = z.string().regex(/^[a-zA-Z]+:[a-z_]+$/, "Use dimension:value, e.g. offer:discount");

const creativeInsights: ToolDef<{ from?: string; to?: string; dimension?: string; compareA?: string; compareB?: string }> = {
  name: "creative_insights",
  description:
    "What works in this workspace's ad creatives: performance by AI tag (hook, offer, format, people, product, colors, textAmount, cta, language, tone, production) with spend-weighted CTR, cost per result, ROAS and Meta video hook rate, each with a 90% interval and how sure we are it beats the other tagged ads. Optional compareA/compareB (dimension:value) compares two tags.",
  args: z.object({ ...rangeArgs, dimension: z.string().max(20).optional(), compareA: tagKey.optional(), compareB: tagKey.optional() }),
  argsHelp: '{"from"?: "YYYY-MM-DD", "to"?: "YYYY-MM-DD", "dimension"?: "offer", "compareA"?: "offer:discount", "compareB"?: "offer:free"}',
  async run(ctx, a) {
    const range = a.from || a.to ? resolveRange(ctx, a, 90) : {};
    if (a.compareA) {
      const c = await compareCreativeTags(ctx.workspaceId, { ...range, a: a.compareA, b: a.compareB }).catch((err: unknown) => {
        throw new CopilotToolError(err instanceof Error ? err.message : "Couldn't compare those tags.");
      });
      const brief = (s: typeof c.a) => ({ tag: s.key, label: s.label, ads: s.ads, spend: money(s.spend), ctrPct: pct(s.ctr.value), cpa: money(s.cpa.value), roas: s.roas.value, enoughData: s.enoughData });
      return { data: { metric: c.metric, a: brief(c.a), b: brief(c.b), probABetter: c.probABetter, summary: c.text } };
    }
    const r = await getCreativeInsights(ctx.workspaceId, range);
    const dims = a.dimension ? r.dimensions.filter((d) => d.key === a.dimension) : r.dimensions;
    return {
      data: {
        range: { from: r.from, to: r.to },
        currency: r.currency,
        adsTagged: r.adsTagged,
        adsWithSpend: r.adsWithSpend,
        waitingForTags: r.pending,
        overall: { ctrPct: pct(r.overall.ctr), cpa: money(r.overall.cpa), roas: r.overall.roas, hookRatePct: pct(r.overall.hookRate) },
        insights: r.insights.map((i) => ({ kind: i.kind, text: i.text, confidence: i.confidence })),
        byTag: dims.flatMap((d) =>
          d.tags.slice(0, 6).map((t) => ({ tag: t.key, label: `${d.label}: ${t.label}`, ads: t.ads, spend: money(t.spend), ctrPct: pct(t.ctr.value), cpa: money(t.cpa.value), roas: t.roas.value, verdict: t.verdict, confidence: t.confidence })),
        ).slice(0, 40),
        note: r.adsTagged === 0 ? "No ads are tagged yet. Someone with edit rights can run Tag ads on the Creative insights page." : null,
      },
    };
  },
};

// ───────── competitor_ads (Meta Ad Library) ─────────

const competitorAds: ToolDef<{ competitorId?: string; onlyNew: boolean }> = {
  name: "competitor_ads",
  description: "Tracked competitors and their recent Meta ads from the Ad Library (EU countries only; other countries only have Ad Library links), with new ads this week and the text-based tags (hook, offer, CTA, tone).",
  args: z.object({ competitorId: z.string().max(40).optional(), onlyNew: z.boolean().default(false) }),
  argsHelp: '{"competitorId"?: "...", "onlyNew"?: true}',
  async run(ctx, a) {
    const list = await listCompetitors(ctx.workspaceId);
    if (a.competitorId && !list.competitors.some((c) => c.id === a.competitorId)) throw new CopilotToolError(`No competitor with id ${clip(a.competitorId, 40)} in this workspace.`);
    const ads = await listCompetitorAds(ctx.workspaceId, { competitorId: a.competitorId, onlyNew: a.onlyNew, limit: 20 });
    return {
      data: {
        competitors: list.competitors.map((c) => ({ id: c.id, name: c.name, ads: c.ads, activeAds: c.activeAds, newThisWeek: c.newAds, apiCountries: c.countries.filter((x) => x.coverage === "api").map((x) => x.country), linkOnlyCountries: c.countries.filter((x) => x.coverage === "link_only").map((x) => x.country) })),
        ads: ads.map((x) => ({ competitor: x.competitorName, text: clip(x.titles[0] || x.bodies[0] || "", 160), started: x.startedAt?.slice(0, 10) ?? null, active: x.active, isNew: x.isNew, tags: x.tags })),
        commonTags: list.tagSummary.slice(0, 10),
        setupProblem: list.setup.accessProblem,
      },
    };
  },
};

// ───────── explain_change ─────────

const explainChange: ToolDef<{ metric: RcaMetric; from?: string; to?: string; campaignId?: string }> = {
  name: "explain_change",
  description:
    "Why a KPI moved between a period and the one before it (root cause analysis): the change split exactly across platforms, campaigns, ad sets and ads (budget mix vs each one's own rate), plus tired ads, budget/status changes, tracking problems and seasonality. Use it for 'why did CPL go up' questions.",
  args: z.object({ metric: z.enum(RCA_METRICS).default("cpl"), ...rangeArgs, campaignId: z.string().max(60).optional() }),
  argsHelp: '{"metric": "cpl" | "cpa" | "roas" | "leads" | "conversions" | "spend" | "cpc" | "ctr" | "revenue", "from"?: "YYYY-MM-DD", "to"?: "YYYY-MM-DD", "campaignId"?: "..."}',
  async run(ctx, a) {
    if (a.campaignId) await ownCampaign(ctx, a.campaignId);
    const r = resolveRange(ctx, a, 7);
    const res = await rootCauseAnalysis(ctx.workspaceId, { metric: a.metric, from: r.from, to: r.to, campaignId: a.campaignId });
    const top = res.drivers.filter((d) => d.contribution != null).slice(0, 6);
    return {
      data: {
        verdict: res.verdict,
        period: res.range,
        comparedWith: res.compare,
        before: res.before,
        after: res.after,
        changePct: res.changePct,
        drivers: res.drivers.slice(0, 8).map((d) => ({ title: clip(d.title, 100), detail: clip(d.detail, 260), effect: d.contribution, shareOfChangePct: d.shareOfChange == null ? null : Math.round(d.shareOfChange * 100), campaignId: d.entityId ?? null })),
        signals: res.signals.slice(0, 6).map((s) => ({ kind: s.kind, title: clip(s.title, 100), detail: clip(s.detail, 200) })),
        seasonality: res.seasonality.note,
        drillPath: res.drillPath.map((p) => `${p.level}: ${clip(p.label, 60)}`),
      },
      chart: top.length
        ? {
            type: "bar",
            title: `What moved ${res.metricLabel.toLowerCase()}`,
            unit: res.unit === "money" ? "money" : res.unit === "percent" ? "percent" : "number",
            currency: res.unit === "money" ? ctx.currency : null,
            x: top.map((d) => clip(d.title, 24)),
            series: [{ key: "effect", label: "Effect on the change", values: top.map((d) => (res.unit === "percent" ? Math.round((d.contribution ?? 0) * 10_000) / 100 : Math.round((d.contribution ?? 0) * 100) / 100)) }],
          }
        : null,
    };
  },
};

// ───────── Registry ─────────

const TOOLS: Record<CopilotToolName, ToolDef<unknown>> = {
  list_campaigns: listCampaigns as unknown as ToolDef<unknown>,
  ad_metrics: adMetrics as unknown as ToolDef<unknown>,
  leads_breakdown: leadsBreakdown as unknown as ToolDef<unknown>,
  recent_leads: recentLeads as unknown as ToolDef<unknown>,
  lead_roi: leadRoi as unknown as ToolDef<unknown>,
  site_analytics: siteAnalytics as unknown as ToolDef<unknown>,
  conversions_status: conversionsStatus as unknown as ToolDef<unknown>,
  recent_alerts: recentAlerts as unknown as ToolDef<unknown>,
  creative_fatigue: creativeFatigue as unknown as ToolDef<unknown>,
  explain_change: explainChange as unknown as ToolDef<unknown>,
  creative_insights: creativeInsights as unknown as ToolDef<unknown>, // Creative analytics
  competitor_ads: competitorAds as unknown as ToolDef<unknown>, // Competitor ads
};

const permissionOf = (name: CopilotToolName): Permission => COPILOT_TOOLS.find((t) => t.name === name)!.permission;

/** The tools this person may use. */
export const copilotToolsFor = (role: Role) => COPILOT_TOOLS.filter((t) => can(role, t.permission));

/** One line per allowed tool, for the prompt. */
export function toolCatalog(role: Role) {
  return copilotToolsFor(role)
    .map((t) => `- ${t.name}: ${TOOLS[t.name].description} Args: ${TOOLS[t.name].argsHelp}`)
    .join("\n");
}

const MAX_RESULT_CHARS = 7000;

/**
 * Runs one tool for the copilot. Never throws for a bad call: unknown tools, bad arguments, missing
 * permission and ids from another workspace come back as { ok: false, error } for the model to read.
 */
export async function runCopilotTool(ctx: CopilotContext, name: string, rawArgs: unknown): Promise<{ ok: true; data: unknown; chart: CopilotChartSpec | null } | { ok: false; error: string }> {
  const def = (TOOLS as Partial<Record<string, ToolDef<unknown>>>)[name];
  if (!def) return { ok: false, error: `Unknown tool "${clip(name, 40)}".` };
  if (!can(ctx.role, permissionOf(def.name))) return { ok: false, error: `This person doesn't have permission to use ${def.name}.` };
  let args: unknown = rawArgs;
  if (typeof rawArgs === "string") {
    try {
      args = rawArgs.trim() ? JSON.parse(rawArgs) : {};
    } catch {
      return { ok: false, error: "Arguments must be a JSON object." };
    }
  }
  const parsed = def.args.safeParse(args ?? {});
  if (!parsed.success) return { ok: false, error: `Bad arguments: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "args"}: ${i.message}`).join("; ")}` };
  try {
    const out = await def.run(ctx, parsed.data);
    return { ok: true, data: out.data, chart: out.chart ?? null };
  } catch (err) {
    if (err instanceof CopilotToolError) return { ok: false, error: err.message };
    console.error("[copilot] tool failed", def.name, err);
    return { ok: false, error: `${def.name} failed to load. Try a narrower question.` };
  }
}

/** A tool result as text for the prompt, cut to a sane size. */
export function resultText(result: { ok: boolean; data?: unknown; error?: string }) {
  const s = JSON.stringify(result.ok ? result.data : { error: result.error });
  return s.length > MAX_RESULT_CHARS ? `${s.slice(0, MAX_RESULT_CHARS)}…(cut)` : s;
}

/** The context for one person in one workspace. */
export async function copilotContext(opts: { userId: string; workspaceId: string; now?: Date }): Promise<CopilotContext> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: opts.workspaceId }, select: { id: true, orgId: true, currency: true, timezone: true, org: { select: { plan: true } } } });
  const m = await prisma.membership.findUniqueOrThrow({ where: { userId_orgId: { userId: opts.userId, orgId: ws.orgId } }, select: { role: true } });
  return { orgId: ws.orgId, workspaceId: ws.id, userId: opts.userId, role: m.role as Role, plan: ws.org.plan as PlanId, currency: ws.currency, timezone: ws.timezone, today: dayIn(opts.now ?? new Date(), ws.timezone) };
}

