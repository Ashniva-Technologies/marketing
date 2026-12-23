import { addTotals, rangeShares, changeCampaignBudget, changeCampaignStatus, fxContext, roundMoney, scaleMoney, type Actor } from "@ashniva/core";
import { num, prisma, type Prisma } from "@ashniva/db";
import {
  bulkCampaignActionSchema,
  cleanLayout,
  conversionCategoryLabel,
  counterSpecs,
  isDynamicKey,
  isLiveMetric,
  parseDynamicKey,
  type OverviewCatalogExtras,
  defaultLayout,
  isLayoutScope,
  overviewLayoutSchema,
  campaignListQuery,
  dateRangeQuery,
  deriveMetrics,
  emptyTotals,
  platformParam,
  COMPARE_MODES,
  comparisonRange,
  updateCampaignBudgetSchema,
  updateCampaignStatusSchema,
  type AdGroupRowDTO,
  type AdPreviewData,
  type AdRowDTO,
  type CampaignDetailResponse,
  type CampaignListResponse,
  type ExtraTotals,
  type MetricTotals,
  type TimeseriesPoint,
  type OverviewLayout,
  type OverviewResponse,
  type PlatformBreakdown,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { badRequest, notFound, parse } from "../lib/errors";
import { aiRouter } from "./ai.routes";
import { adMediaRouter } from "./ad-media.routes";
import { builderRouter } from "./builder.routes";
import { creativesRouter } from "./creatives.routes";
import { conversionsRouter } from "./conversions.routes";
import { audiencesRouter } from "./audiences.routes";
import { leadsRouter } from "./leads.routes";
import { leadAutomationRouter } from "./lead-automation.routes";
import { whatsappInboxRouter } from "./whatsapp-inbox.routes";
import { leadSourcesRouter } from "./lead-sources.routes";
import { siteAnalyticsRouter } from "./site-analytics.routes";
import { siteServerRouter } from "./site-server.routes";
import { siteAiSummaryRouter } from "./site-ai-summary.routes";
import { aiCopilotRouter } from "./ai-copilot.routes";
import { creativeFatigueRouter } from "./creative-fatigue.routes";
import { creativeInsightsRouter } from "./creative-insights.routes"; // Creative analytics + competitor ads
import { replaySummaryRouter } from "./replay-summary.routes";
import { siteCallsRouter } from "./site-calls.routes";
import { siteExperimentsRouter } from "./site-experiments.routes";
import { landingPagesRouter } from "./landing-pages.routes";
import { leadRoiRouter } from "./lead-roi.routes";
import { dataExportsRouter } from "./data-exports.routes";
import { crmRouter } from "./crm.routes";
import { leadScoringRouter } from "./lead-scoring.routes";
import { siteUtmRouter } from "./site-utm.routes";
import { reportsRouter } from "./reports.routes";
import { dashboardCollabRouter } from "./dashboards-collab.routes";
import { dashboardDataRouter } from "./dashboards-data.routes";
import { dashboardsRouter } from "./dashboards.routes";
import { dashboardsExportRouter } from "./dashboards-export.routes";
import { dashboardTemplatesRouter } from "./dashboard-templates.routes";
import { dashboardsHistoryRouter } from "./dashboards-history.routes";
import { alertsRouter } from "./alerts.routes";
import { insightsRouter } from "./insights.routes";
import { rulesRouter } from "./rules.routes";
import { spendRouter } from "./spend.routes";
import { budgetOptimizerRouter } from "./budget-optimizer.routes";
import { shopifyLtvRouter } from "./shopify-ltv.routes";
import { clientUpdatesRouter } from "./client-updates.routes"; // Client updates + monthly goals
import { clientWorkRouter } from "./client-work.routes";
import { incrementalityRouter } from "./incrementality.routes";
import { clientBillingRouter } from "./client-billing.routes"; // Client billing
import { callTrackingRouter } from "./call-tracking.routes"; // Call tracking
import { measurementRouter } from "./measurement.routes"; // GA4 + Search Console, root cause, MMM
import { offlineSalesRouter } from "./offline-sales.routes"; // Offline sales import
import { shortLinksRouter } from "./short-links.routes"; // UTM link builder, short links, QR codes
import { mediaPlanRouter } from "./media-plan.routes"; // Media plan and pacing
import { clientHealthRouter } from "./client-health.routes"; // Client health, feedback, change log, meeting decks
import { campaignAgentRouter } from "./campaign-agent.routes"; // AI campaign agent (Ashniva)
import { toAuditDTO } from "../lib/serialize";
import { loadWorkspace, requireActivePlanForWrites, requirePermission } from "../middleware/auth";
import {
  convertedByEntity,
  convertedDaily,
  dateFilter,
  metricsByEntity,
  seriesOf,
  sumMetrics,
  sumRows,
  timeseries,
  toCampaignRow,
  workspaceAccountIds,
  workspaceAccounts,
} from "./analytics.service";

export const workspacesRouter = Router({ mergeParams: true });
workspacesRouter.use(loadWorkspace, requireActivePlanForWrites);
workspacesRouter.use(siteExperimentsRouter);
workspacesRouter.use(landingPagesRouter); // Landing pages and forms
workspacesRouter.use(siteAiSummaryRouter);
workspacesRouter.use(aiCopilotRouter, creativeFatigueRouter, replaySummaryRouter); // AI copilot, tired ads + variants, recording summaries
workspacesRouter.use(creativeInsightsRouter); // Creative analytics (tags, what works) + competitor ads
workspacesRouter.use(creativesRouter, adMediaRouter, leadsRouter, builderRouter, reportsRouter, dashboardCollabRouter, dashboardsExportRouter, dashboardDataRouter, dashboardsRouter, dashboardTemplatesRouter, dashboardsHistoryRouter, rulesRouter, alertsRouter, insightsRouter, aiRouter, spendRouter, conversionsRouter, audiencesRouter, leadSourcesRouter, siteAnalyticsRouter, siteCallsRouter, siteUtmRouter, leadRoiRouter);
workspacesRouter.use(dataExportsRouter);
workspacesRouter.use(crmRouter, leadScoringRouter);
workspacesRouter.use(leadAutomationRouter, whatsappInboxRouter);
workspacesRouter.use(siteServerRouter);
workspacesRouter.use(budgetOptimizerRouter, incrementalityRouter); // Budget optimizer, geo holdout tests and lift studies
workspacesRouter.use(shopifyLtvRouter); // Shopify orders: LTV and true ROAS
workspacesRouter.use(clientBillingRouter); // Client billing: invoices, payments, time, costs, profit
workspacesRouter.use(clientUpdatesRouter); // Client updates (AI summaries, milestones) and monthly goals
workspacesRouter.use(clientWorkRouter); // Client approvals, requests and tasks
workspacesRouter.use(callTrackingRouter); // Call tracking (Leads → Calls)
workspacesRouter.use(measurementRouter); // GA4 + Search Console, why did this change?, marketing mix model
workspacesRouter.use(offlineSalesRouter); // Offline sales import and report
workspacesRouter.use(shortLinksRouter); // UTM link builder, short links, QR codes
workspacesRouter.use(mediaPlanRouter); // Media plan and pacing
workspacesRouter.use(clientHealthRouter); // Client health, feedback (NPS), change log, meeting decks
workspacesRouter.use(campaignAgentRouter); // AI campaign agent (Ashniva): /agent/*

const campaignInclude = { adAccount: { select: { id: true, name: true, currency: true } } } as const;

// ───────── Overview dashboard ─────────

type ExtraDay = ExtraTotals & { date: string };

/** Per-day sums of the counters only Google reports, over campaign rows of the given accounts. */
async function extraDaily(accountIds: string[], r: { from: string; to: string }): Promise<Map<string, ExtraTotals>> {
  const rows = await prisma.$queryRaw<(ExtraDay & { date: Date })[]>`
    SELECT date,
           SUM(interactions)::float8 AS interactions,
           SUM("allConversions")::float8 AS "allConversions",
           SUM("phoneCalls")::float8 AS "phoneCalls",
           COALESCE(SUM(impressions) FILTER (WHERE interactions IS NOT NULL), 0)::float8 AS "impCovered",
           COALESCE(SUM(conversions) FILTER (WHERE interactions IS NOT NULL), 0)::float8 AS "convCovered",
           SUM("linkClicks")::float8 AS "linkClicks",
           SUM("landingPageViews")::float8 AS "landingPageViews",
           SUM(purchases)::float8 AS purchases,
           SUM(leads)::float8 AS leads,
           SUM("postEngagement")::float8 AS "postEngagement",
           COALESCE(SUM(impressions) FILTER (WHERE "linkClicks" IS NOT NULL), 0)::float8 AS "metaImpCovered",
           COALESCE(SUM(spend) FILTER (WHERE "linkClicks" IS NOT NULL), 0)::float8 AS "metaSpendCovered",
           COALESCE(SUM(spend) FILTER (WHERE platform = 'META'), 0)::float8 AS "metaSpendAll"
    FROM metrics_daily
    WHERE level = 'CAMPAIGN' AND "adAccountId" = ANY(${accountIds}) AND date >= ${r.from}::date AND date <= ${r.to}::date
    GROUP BY date`;
  return new Map(rows.map((x) => [x.date.toISOString().slice(0, 10), { interactions: x.interactions, allConversions: x.allConversions, phoneCalls: x.phoneCalls, impCovered: x.impCovered, convCovered: x.convCovered, linkClicks: x.linkClicks, landingPageViews: x.landingPageViews, purchases: x.purchases, leads: x.leads, postEngagement: x.postEngagement, metaImpCovered: x.metaImpCovered, metaSpendCovered: x.metaSpendCovered, metaSpendAll: x.metaSpendAll }]));
}

const NO_EXTRA: ExtraTotals = { interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0 };
const NULLABLE_COUNTERS = ["interactions", "allConversions", "phoneCalls", "linkClicks", "landingPageViews", "purchases", "leads", "postEngagement"] as const;
const PLAIN_SUMS = ["impCovered", "convCovered", "metaImpCovered", "metaSpendCovered", "metaSpendAll"] as const;

/** Per day sums of a platform's `extra` counters, with the common totals of the same days for ratios. */
async function counterDaily(accountIds: string[], r: { from: string; to: string }): Promise<Map<string, { counters: Record<string, number>; cov: NonNullable<ExtraTotals["cov"]> }>> {
  const [counts, cov] = await Promise.all([
    prisma.$queryRaw<{ date: Date; key: string; total: number }[]>`
      SELECT m.date, e.key, SUM(e.value::float8) AS total
      FROM metrics_daily m, jsonb_each_text(m.extra) e
      WHERE m.level = 'CAMPAIGN' AND m."adAccountId" = ANY(${accountIds}) AND m.extra IS NOT NULL AND m.date >= ${r.from}::date AND m.date <= ${r.to}::date
      GROUP BY m.date, e.key`,
    prisma.$queryRaw<{ date: Date; imp: number; clicks: number; conv: number; videoViews: number; spendCov: number; spendAll: number }[]>`
      SELECT date,
             COALESCE(SUM(impressions) FILTER (WHERE extra IS NOT NULL), 0)::float8 AS imp,
             COALESCE(SUM(clicks) FILTER (WHERE extra IS NOT NULL), 0)::float8 AS clicks,
             COALESCE(SUM(conversions) FILTER (WHERE extra IS NOT NULL), 0)::float8 AS conv,
             COALESCE(SUM("videoViews") FILTER (WHERE extra IS NOT NULL), 0)::float8 AS "videoViews",
             COALESCE(SUM(spend) FILTER (WHERE extra IS NOT NULL), 0)::float8 AS "spendCov",
             COALESCE(SUM(spend), 0)::float8 AS "spendAll"
      FROM metrics_daily
      WHERE level = 'CAMPAIGN' AND "adAccountId" = ANY(${accountIds}) AND date >= ${r.from}::date AND date <= ${r.to}::date
      GROUP BY date`,
  ]);
  const out = new Map<string, { counters: Record<string, number>; cov: NonNullable<ExtraTotals["cov"]> }>();
  for (const c of cov) out.set(c.date.toISOString().slice(0, 10), { counters: {}, cov: { imp: c.imp, clicks: c.clicks, conv: c.conv, videoViews: c.videoViews, spendCov: c.spendCov, spendAll: c.spendAll } });
  for (const c of counts) {
    const day = out.get(c.date.toISOString().slice(0, 10));
    if (day) day.counters[c.key] = c.total;
  }
  return out;
}

function mergeCounters(days: Map<string, ExtraTotals> | null, counters: Map<string, { counters: Record<string, number>; cov: NonNullable<ExtraTotals["cov"]> }> | null) {
  if (!days || !counters) return;
  for (const [day, c] of counters) days.set(day, { ...(days.get(day) ?? NO_EXTRA), counters: c.counters, cov: c.cov });
}

function sumExtras(days: Map<string, ExtraTotals>): ExtraTotals {
  const t: ExtraTotals = { ...NO_EXTRA };
  for (const d of days.values()) {
    for (const k of NULLABLE_COUNTERS) {
      const v = d[k] ?? null;
      if (v != null) t[k] = (t[k] ?? 0) + v;
    }
    for (const k of PLAIN_SUMS) t[k] = (t[k] ?? 0) + (d[k] ?? 0);
    if (d.counters) {
      t.counters = t.counters ?? {};
      for (const [k, v] of Object.entries(d.counters)) t.counters[k] = (t.counters[k] ?? 0) + v;
    }
    if (d.cov) {
      const c = (t.cov = t.cov ?? { imp: 0, clicks: 0, conv: 0, videoViews: 0, spendCov: 0, spendAll: 0 });
      for (const k of Object.keys(c) as (keyof typeof c)[]) c[k] += d.cov[k];
    }
  }
  return t;
}

function withExtraSeries(points: TimeseriesPoint[], days: Map<string, ExtraTotals> | null, dyn: Map<string, Record<string, number>> | null): TimeseriesPoint[] {
  if (!days) return points;
  return points.map((p) => ({ ...p, extra: { ...(days.get(p.date) ?? NO_EXTRA), dyn: dyn?.get(p.date) ?? {} } }));
}

/** Per day, the conversions (or value) of each asked-for conversion action or category. */
async function dynDaily(accountIds: string[], r: { from: string; to: string }, keys: string[]): Promise<Map<string, Record<string, number>> | null> {
  const wanted = keys.flatMap((k) => { const p = parseDynamicKey(k); return p ? [{ key: k, ...p }] : []; });
  if (wanted.length === 0) return null;
  const rows = await prisma.conversionActionDaily.findMany({
    where: {
      adAccountId: { in: accountIds },
      date: { gte: new Date(`${r.from}T00:00:00Z`), lte: new Date(`${r.to}T00:00:00Z`) },
      OR: [{ actionId: { in: wanted.filter((w) => w.by === "action").map((w) => w.id) } }, { category: { in: wanted.filter((w) => w.by === "category").map((w) => w.id) } }],
    },
  });
  const out = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const day = row.date.toISOString().slice(0, 10);
    const rec = out.get(day) ?? {};
    for (const w of wanted) {
      const hit = w.by === "action" ? row.actionId === w.id : row.category === w.id;
      if (hit) rec[w.key] = (rec[w.key] ?? 0) + Number(w.kind === "conv" ? row.conversions : row.conversionValue);
    }
    out.set(day, rec);
  }
  // A day with no row for a wanted action is a real zero: the action was synced, it just had none.
  return out;
}

function sumDyn(days: Map<string, Record<string, number>> | null): Record<string, number> | undefined {
  if (!days) return undefined;
  const t: Record<string, number> = {};
  for (const rec of days.values()) for (const [k, v] of Object.entries(rec)) t[k] = (t[k] ?? 0) + v;
  return t;
}

workspacesRouter.get("/overview", async (req, res) => {
  const range = parse(dateRangeQuery, req.query);
  const { compare, platform, cards } = parse(z.object({ compare: z.enum(COMPARE_MODES as [string, ...string[]]).default("previous"), platform: platformParam.optional(), cards: z.string().max(2000).optional() }), req.query);
  const wanted = (cards ?? "").split(",").filter(Boolean);
  const compareRange = comparisonRange(compare as "previous" | "year", range.from, range.to);
  const allAccounts = await workspaceAccounts(req.workspace!.id);
  // `platform` narrows every number on the page to that platform's accounts.
  const accounts = platform ? allAccounts.filter((a) => a.platform === platform) : allAccounts;
  const accountIds = accounts.map((a) => a.id);
  const platformOf = new Map(accounts.map((a) => [a.id, a.platform]));
  // One rates load covers both periods; every amount below is in the workspace currency.
  const fx = await fxContext(req.workspace!.currency, accounts, { from: compareRange.from, to: range.to });

  const base = { adAccountId: { in: accountIds }, level: "CAMPAIGN" as const };
  const current = { ...base, date: dateFilter(range) };

  const [currentRows, previousRows, byCampaign, connections] = await Promise.all([
    convertedDaily(current, fx),
    convertedDaily({ ...base, date: dateFilter(compareRange) }, fx),
    convertedByEntity(current, fx, accountIds),
    prisma.platformConnection.findMany({
      where: { adAccounts: { some: { id: { in: accountIds } } } },
      select: { status: true, syncStatus: true, lastSyncedAt: true },
    }),
  ]);

  // Google's own counters (interactions, all conversions, phone calls). Counts, so no currency to convert.
  const googleIds = accounts.filter((a) => a.platform === "GOOGLE" || a.platform === "META").map((a) => a.id);
  const counterIds = platform && counterSpecs(platform) ? accounts.map((a) => a.id) : [];
  const [counterNow, counterBefore] = counterIds.length ? await Promise.all([counterDaily(counterIds, range), counterDaily(counterIds, compareRange)]) : [null, null];
  const dynKeys = wanted.filter(isDynamicKey).slice(0, 16);
  const liveWanted = wanted.some(isLiveMetric);
  const [extraNow0, extraBefore0, dynNow, dynBefore, liveNow, liveBefore] = googleIds.length
    ? await Promise.all([
        extraDaily(googleIds, range),
        extraDaily(googleIds, compareRange),
        dynDaily(googleIds, range, dynKeys),
        dynDaily(googleIds, compareRange, dynKeys),
        liveWanted ? rangeShares(googleIds, range) : null,
        liveWanted && compare !== "none" ? rangeShares(googleIds, compareRange) : null,
      ])
    : [null, null, null, null, null, null];
  // Platforms without Google/Meta columns still get a day map when they keep counters.
  const extraNow = extraNow0 ?? (counterNow ? new Map<string, ExtraTotals>() : null);
  const extraBefore = extraBefore0 ?? (counterBefore ? new Map<string, ExtraTotals>() : null);
  mergeCounters(extraNow, counterNow);
  mergeCounters(extraBefore, counterBefore);

  const platformTotals = new Map<string, { totals: MetricTotals }[]>();
  for (const r of currentRows) {
    const p = platformOf.get(r.adAccountId)!;
    const list = platformTotals.get(p);
    if (list) list.push(r);
    else platformTotals.set(p, [r]);
  }
  const byPlatform: PlatformBreakdown[] = [...platformTotals.entries()]
    .map(([platform, rows]) => ({ platform: platform as PlatformBreakdown["platform"], metrics: deriveMetrics(sumRows(rows)) }))
    .sort((a, b) => b.metrics.spend - a.metrics.spend);

  // Ranked by spend in the workspace currency, so a ₹ account can't outrank a $ one on raw digits.
  const topIds = [...byCampaign.entries()]
    .sort((a, b) => b[1].spend - a[1].spend)
    .slice(0, 6)
    .map(([id]) => id);
  const top = await prisma.campaign.findMany({ where: { id: { in: topIds } }, include: campaignInclude });
  const topCampaigns = topIds
    .map((id) => top.find((c) => c.id === id))
    .filter((c) => c !== undefined)
    .map((c) => ({
      ...toCampaignRow(c, deriveMetrics(byCampaign.get(c.id)!)),
      currency: fx.converts(c.adAccountId) || c.adAccount.currency === fx.currency ? fx.currency : c.adAccount.currency,
    }));

  const lastSyncedAt = connections
    .map((c) => c.lastSyncedAt)
    .filter((d): d is Date => d !== null)
    .sort((a, b) => b.getTime() - a.getTime())[0];

  const body: OverviewResponse = {
    range,
    compareRange,
    currency: req.workspace!.currency,
    totals: deriveMetrics(sumRows(currentRows)),
    previous: deriveMetrics(sumRows(previousRows)),
    timeseries: withExtraSeries(seriesOf(currentRows, range), extraNow, dynNow),
    previousTimeseries: withExtraSeries(seriesOf(previousRows, compareRange), extraBefore, dynBefore),
    extras: extraNow && extraBefore ? { totals: { ...sumExtras(extraNow), dyn: sumDyn(dynNow), live: liveNow ? { ...liveNow } : undefined }, previous: { ...sumExtras(extraBefore), dyn: sumDyn(dynBefore), live: liveBefore ? { ...liveBefore } : undefined } } : null,
    byPlatform,
    availablePlatforms: [...new Set(allAccounts.map((a) => a.platform))].sort(),
    topCampaigns,
    accounts: {
      total: allAccounts.length,
      connections: connections.length,
      failing: connections.filter((c) => c.status !== "ACTIVE" || c.syncStatus === "FAILED").length,
    },
    lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
    fx: fx.info,
  };
  res.json(body);
});

// The signed-in user's own metric cards for one platform (or "ALL"). Nothing saved means the default set.
const layoutScope = z.object({ scope: z.string().default("ALL") }).transform((q, ctx) => {
  if (!isLayoutScope(q.scope)) {
    ctx.addIssue({ code: "custom", message: "Unknown platform" });
    return z.NEVER;
  }
  return q.scope;
});

/** Conversion actions and categories on the workspace's Google accounts (what had conversions in the last 90 days), for the picker. */
workspacesRouter.get("/overview/catalog", async (req, res) => {
  const scope = parse(layoutScope, req.query);
  const empty: OverviewCatalogExtras = { actions: [], categories: [] };
  if (scope !== "GOOGLE") return res.json(empty);
  const accounts = (await workspaceAccounts(req.workspace!.id)).filter((a) => a.platform === "GOOGLE");
  if (accounts.length === 0) return res.json(empty);
  const since = new Date(Date.now() - 90 * 86_400_000);
  const rows = await prisma.conversionActionDaily.findMany({
    where: { adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: since } },
    distinct: ["actionId"],
    orderBy: [{ date: "desc" }],
    select: { actionId: true, actionName: true, category: true },
  });
  const actions = rows.map((r) => ({ id: r.actionId, name: r.actionName, category: r.category })).sort((a, b) => a.name.localeCompare(b.name));
  const counts = new Map<string, number>();
  for (const a of actions) counts.set(a.category, (counts.get(a.category) ?? 0) + 1);
  const categories = [...counts.entries()].map(([category, n]) => ({ category, label: conversionCategoryLabel(category), actions: n })).sort((a, b) => a.label.localeCompare(b.label));
  res.json({ actions, categories } satisfies OverviewCatalogExtras);
});

workspacesRouter.get("/overview/layout", async (req, res) => {
  const scope = parse(layoutScope, req.query);
  const row = await prisma.overviewLayout.findUnique({ where: { userId_workspaceId_scope: { userId: req.userId!, workspaceId: req.workspace!.id, scope } } });
  if (!row) return res.json(defaultLayout(scope));
  const clean = cleanLayout(scope, row);
  res.json({ scope, ...clean, custom: true } satisfies OverviewLayout);
});

workspacesRouter.put("/overview/layout", async (req, res) => {
  const scope = parse(layoutScope, req.query);
  const input = parse(overviewLayoutSchema, req.body);
  const clean = cleanLayout(scope, input);
  if (clean.cards.length === 0) throw badRequest("Keep at least one metric.");
  const key = { userId: req.userId!, workspaceId: req.workspace!.id, scope };
  await prisma.overviewLayout.upsert({ where: { userId_workspaceId_scope: key }, create: { ...key, ...clean }, update: clean });
  res.json({ scope, ...clean, custom: true } satisfies OverviewLayout);
});

/** Back to the default set. */
workspacesRouter.delete("/overview/layout", async (req, res) => {
  const scope = parse(layoutScope, req.query);
  await prisma.overviewLayout.deleteMany({ where: { userId: req.userId!, workspaceId: req.workspace!.id, scope } });
  res.json(defaultLayout(scope));
});

// ───────── Campaigns ─────────

workspacesRouter.get("/campaigns", async (req, res) => {
  const q = parse(campaignListQuery, req.query);
  const accounts = await workspaceAccounts(req.workspace!.id);
  const scoped = q.adAccountId ? accounts.filter((a) => a.id === q.adAccountId) : accounts;
  const scopedAccounts = scoped.map((a) => a.id);
  const fx = await fxContext(req.workspace!.currency, scoped, q);

  const where: Prisma.CampaignWhereInput = {
    adAccountId: { in: scopedAccounts },
    status: q.status ?? { not: "REMOVED" },
    ...(q.platform ? { platform: q.platform } : {}),
    ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}),
  };
  const campaigns = await prisma.campaign.findMany({ where, include: campaignInclude, orderBy: { name: "asc" } });
  const metricWhere: Prisma.MetricDailyWhereInput = {
    level: "CAMPAIGN",
    adAccountId: { in: scopedAccounts },
    entityId: { in: campaigns.map((c) => c.id) },
    date: dateFilter(q),
  };
  // Rows stay in each account's own currency; accounts in another currency also get a converted copy.
  const [metrics, converted] = await Promise.all([
    metricsByEntity(metricWhere),
    convertedByEntity(metricWhere, fx, scopedAccounts.filter((id) => fx.converts(id))),
  ]);

  const empty = deriveMetrics(emptyTotals());
  const rows = campaigns.map((c) => {
    const row = toCampaignRow(c, metrics.get(c.id));
    if (fx.converts(c.adAccountId)) row.converted = deriveMetrics(converted.get(c.id) ?? empty);
    return row;
  });
  const inWorkspace = (r: (typeof rows)[number]) => r.converted ?? r.metrics;
  const totals = rows.reduce<MetricTotals>((acc, r) => addTotals(acc, inWorkspace(r)), emptyTotals());

  const body: CampaignListResponse = {
    range: { from: q.from, to: q.to },
    currency: req.workspace!.currency,
    campaigns: rows.sort((a, b) => inWorkspace(b).spend - inWorkspace(a).spend),
    totals: deriveMetrics(roundMoney(totals)),
    fx: fx.info,
  };
  res.json(body);
});

async function findCampaign(req: Request) {
  const accountIds = await workspaceAccountIds(req.workspace!.id);
  const campaign = await prisma.campaign.findFirst({
    where: { id: req.params.campaignId as string, adAccountId: { in: accountIds } },
    include: { adAccount: { include: { connection: true } } },
  });
  if (!campaign) throw notFound("Campaign");
  return campaign;
}

workspacesRouter.get("/campaigns/:campaignId", async (req, res) => {
  const range = parse(dateRangeQuery, req.query);
  const campaign = await findCampaign(req);
  const date = dateFilter(range);

  const [totals, series, groups, ads, groupMetrics, adMetrics, logs] = await Promise.all([
    sumMetrics({ level: "CAMPAIGN", entityId: campaign.id, date }),
    timeseries({ level: "CAMPAIGN", entityId: campaign.id, date }, range),
    prisma.adGroup.findMany({ where: { campaignId: campaign.id }, include: { _count: { select: { ads: true } } } }),
    prisma.ad.findMany({ where: { campaignId: campaign.id } }),
    metricsByEntity({ level: "AD_GROUP", campaignId: campaign.id, date }),
    metricsByEntity({ level: "AD", campaignId: campaign.id, date }),
    prisma.auditLog.findMany({
      where: { entityId: campaign.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { user: { select: { id: true, name: true } } },
    }),
  ]);

  const empty = deriveMetrics(emptyTotals());
  const bySpend = <T extends { metrics: { spend: number } }>(a: T, b: T) => b.metrics.spend - a.metrics.spend;

  // The campaign is shown in what its account bills in, with the workspace-currency equivalent alongside.
  const row = toCampaignRow(campaign, totals);
  const fx = await fxContext(req.workspace!.currency, [campaign.adAccount], range);
  if (fx.converts(campaign.adAccountId)) {
    const sum = series.reduce<MetricTotals>((acc, p) => addTotals(acc, scaleMoney(p, fx.factor(campaign.adAccount.currency, p.date))), emptyTotals());
    row.converted = deriveMetrics(roundMoney(sum));
  }

  const body: CampaignDetailResponse = {
    fx: fx.info,
    campaign: row,
    timeseries: series,
    adGroups: groups
      .map(
        (g): AdGroupRowDTO => ({
          id: g.id,
          externalId: g.externalId,
          name: g.name,
          status: g.status,
          dailyBudget: g.dailyBudget == null ? null : num(g.dailyBudget),
          adCount: g._count.ads,
          metrics: groupMetrics.get(g.id) ?? empty,
        }),
      )
      .sort(bySpend),
    ads: ads
      .map(
        (a): AdRowDTO => ({
          id: a.id,
          externalId: a.externalId,
          adGroupId: a.adGroupId,
          name: a.name,
          status: a.status,
          headline: a.headline,
          body: a.body,
          finalUrl: a.finalUrl,
          thumbnailUrl: a.thumbnailUrl,
          preview: (a.preview as AdPreviewData | null) ?? null,
          metrics: adMetrics.get(a.id) ?? empty,
        }),
      )
      .sort(bySpend),
    activity: logs.map(toAuditDTO),
  };
  res.json(body);
});

const actorOf = (req: Request): Actor => ({
  orgId: req.org!.id,
  workspaceId: req.workspace!.id,
  userId: req.userId!,
  ip: req.ip,
});

workspacesRouter.patch("/campaigns/:campaignId/status", requirePermission("campaigns:edit"), async (req, res) => {
  const { status } = parse(updateCampaignStatusSchema, req.body);
  const campaign = await findCampaign(req);
  await changeCampaignStatus(campaign, status, actorOf(req));
  res.json({ id: campaign.id, status });
});

workspacesRouter.patch("/campaigns/:campaignId/budget", requirePermission("campaigns:edit"), async (req, res) => {
  const { dailyBudget } = parse(updateCampaignBudgetSchema, req.body);
  const campaign = await findCampaign(req);
  await changeCampaignBudget(campaign, dailyBudget, actorOf(req));
  res.json({ id: campaign.id, dailyBudget });
});

workspacesRouter.post("/campaigns/bulk-status", requirePermission("campaigns:edit"), async (req, res) => {
  const { campaignIds, status } = parse(bulkCampaignActionSchema, req.body);
  const accountIds = await workspaceAccountIds(req.workspace!.id);
  const campaigns = await prisma.campaign.findMany({
    where: { id: { in: campaignIds }, adAccountId: { in: accountIds } },
    include: { adAccount: { include: { connection: true } } },
  });

  // Platforms are independent, so one failure should not block the rest.
  const results = await Promise.allSettled(campaigns.map((c) => changeCampaignStatus(c, status, actorOf(req))));
  const failed = results.flatMap((r, i) =>
    r.status === "rejected"
      ? [{ id: campaigns[i]!.id, name: campaigns[i]!.name, error: r.reason instanceof Error ? r.reason.message : "Failed" }]
      : [],
  );
  res.json({ updated: campaigns.length - failed.length, failed });
});

workspacesRouter.get("/ad-accounts", async (req, res) => {
  const accounts = await prisma.adAccount.findMany({
    where: { workspaceId: req.workspace!.id },
    orderBy: [{ platform: "asc" }, { name: "asc" }],
    select: { id: true, name: true, externalId: true, platform: true, currency: true, timezone: true, lastSyncedAt: true, connection: { select: { mode: true, status: true } } },
  });
  res.json(accounts.map(({ connection, ...a }) => ({ ...a, sample: connection.mode === "DEMO", connected: connection.status !== "REVOKED" })));
});
