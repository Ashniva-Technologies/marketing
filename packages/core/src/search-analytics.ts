/**
 * GA4 + Search Console import: the daily sync (with a backfill that walks back over several runs, paced by the GA4
 * token quota and the Search Console load limits) and the reports built on the stored rows: organic vs paid,
 * top queries and pages, branded vs non-branded, paid–organic overlap and GA4 vs the Ashniva tracker.
 */
import { prisma, Prisma } from "@ashniva/db";
import {
  GA4_BACKFILL_DAYS,
  GA4_REFRESH_DAYS,
  GSC_BACKFILL_DAYS,
  GSC_REFRESH_DAYS,
  GSC_ROWS_PER_DAY_DEFAULT,
  addDays,
  classifyChannelGroup,
  eachDay,
  ga4Date,
  isBrandedQuery,
  normalizeQuery,
  type ChannelSplitRow,
  type OverlapRow,
  type SearchAnalyticsLinkDTO,
  type SearchAnalyticsReportDTO,
  type TrafficClass,
} from "@ashniva/shared";
import { dayStartIn } from "./crm-sync";
import { dayIn } from "./digest";
import { isOrgLocked } from "./entitlements";
import { fxContext } from "./fx";
import { GoogleAnalyticsError, analyticsAccessToken, queryGsc, runGa4Report, type Ga4PropertyQuota } from "./google-analytics-api";

const DAY = 86_400_000;
const date = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Backfill chunk sizes per run: GA4 60 days per report call, Search Console 30 days (3 requests a day). */
const GA4_CHUNK_DAYS = 60;
const GA4_CHUNKS_PER_RUN = 4;
const GSC_BACKFILL_DAYS_PER_RUN = 45;
/** Stop the GA4 backfill for this run when the hourly project tokens or daily property tokens run this low. */
const GA4_MIN_HOURLY_TOKENS = 2_000;
const GA4_MIN_DAILY_TOKENS = 20_000;
/** Landing pages kept per day (by sessions). */
const LANDING_PER_DAY = 500;

export function toSearchLinkDTO(l: {
  connectionId: string | null;
  ga4Property: string | null;
  ga4PropertyName: string | null;
  ga4Currency: string | null;
  gscSiteUrl: string | null;
  brandTerms: string[];
  syncStatus: string;
  lastSyncedAt: Date | null;
  lastError: string | null;
  ga4OldestDay: string | null;
  gscOldestDay: string | null;
  nextSyncAt: Date | null;
}): SearchAnalyticsLinkDTO {
  return {
    connectionId: l.connectionId,
    ga4Property: l.ga4Property,
    ga4PropertyName: l.ga4PropertyName,
    ga4Currency: l.ga4Currency,
    gscSiteUrl: l.gscSiteUrl,
    brandTerms: l.brandTerms,
    syncStatus: l.syncStatus,
    lastSyncedAt: l.lastSyncedAt?.toISOString() ?? null,
    lastError: l.lastError,
    ga4OldestDay: l.ga4OldestDay,
    gscOldestDay: l.gscOldestDay,
    nextSyncAt: l.nextSyncAt?.toISOString() ?? null,
  };
}

// ───────── Sync ─────────

const CHANNEL_DIMS = ["date", "sessionDefaultChannelGroup", "sessionSource", "sessionMedium", "sessionCampaignName"];
const METRICS = ["sessions", "totalUsers", "engagedSessions", "keyEvents", "totalRevenue"];

const quotaLow = (q: Ga4PropertyQuota | null) =>
  !!q && ((q.tokensPerProjectPerHour?.remaining ?? Infinity) < GA4_MIN_HOURLY_TOKENS || (q.tokensPerHour?.remaining ?? Infinity) < GA4_MIN_HOURLY_TOKENS || (q.tokensPerDay?.remaining ?? Infinity) < GA4_MIN_DAILY_TOKENS);

/** Replaces the GA4 rows of one window. Returns the quota after the last report. */
async function syncGa4Window(workspaceId: string, token: string, property: string, from: string, to: string) {
  const range = [{ startDate: from, endDate: to }];
  const channel = await runGa4Report(token, property, { dateRanges: range, dimensions: CHANNEL_DIMS, metrics: METRICS });
  const landing = await runGa4Report(token, property, { dateRanges: range, dimensions: ["date", "landingPage"], metrics: METRICS });
  const ads = await runGa4Report(token, property, { dateRanges: range, dimensions: ["date", "sessionGoogleAdsQuery"], metrics: ["sessions", "keyEvents", "totalRevenue"] });
  const m = (r: { metrics: number[] }) => ({ sessions: Math.round(r.metrics[0] ?? 0), totalUsers: Math.round(r.metrics[1] ?? 0), engagedSessions: Math.round(r.metrics[2] ?? 0), keyEvents: r.metrics[3] ?? 0, revenue: r.metrics[4] ?? 0 });
  const rows: Prisma.Ga4DailyCreateManyInput[] = [];
  for (const r of channel.rows) {
    const [d, group, source, medium, campaign] = r.dimensions;
    rows.push({ workspaceId, date: date(ga4Date(d!)), kind: "channel", channelGroup: (group ?? "").slice(0, 120), source: (source ?? "").slice(0, 200), medium: (medium ?? "").slice(0, 120), campaign: (campaign ?? "").slice(0, 300), ...m(r) });
  }
  const byDay = new Map<string, typeof landing.rows>();
  for (const r of landing.rows) byDay.set(r.dimensions[0]!, [...(byDay.get(r.dimensions[0]!) ?? []), r]);
  for (const [d, list] of byDay) {
    for (const r of list.sort((a, b) => (b.metrics[0] ?? 0) - (a.metrics[0] ?? 0)).slice(0, LANDING_PER_DAY)) {
      rows.push({ workspaceId, date: date(ga4Date(d)), kind: "landing", landingPage: (r.dimensions[1] ?? "").slice(0, 1000), ...m(r) });
    }
  }
  for (const r of ads.rows) {
    const q = r.dimensions[1] ?? "";
    if (!q || q === "(not set)" || q === "(not provided)") continue;
    rows.push({ workspaceId, date: date(ga4Date(r.dimensions[0]!)), kind: "adsQuery", adsQuery: q.slice(0, 300), sessions: Math.round(r.metrics[0] ?? 0), keyEvents: r.metrics[1] ?? 0, revenue: r.metrics[2] ?? 0 });
  }
  await prisma.$transaction([
    prisma.ga4Daily.deleteMany({ where: { workspaceId, date: { gte: date(from), lte: date(to) } } }),
    prisma.ga4Daily.createMany({ data: rows }),
  ]);
  return { rows: rows.length, quota: ads.quota ?? landing.quota ?? channel.quota };
}

/** Replaces the Search Console rows of each day in a window: the site total, then queries and pages (top rows by clicks). */
async function syncGscDays(workspaceId: string, token: string, siteUrl: string, from: string, to: string, rowsPerDay: number) {
  const totals = await queryGsc(token, siteUrl, { startDate: from, endDate: to, dimensions: ["date"] }, { maxRows: 1000 });
  let count = 0;
  for (const day of eachDay(from, to).reverse()) {
    const total = totals.find((t) => t.keys[0] === day);
    const rows: Prisma.GscDailyCreateManyInput[] = [];
    if (total) {
      rows.push({ workspaceId, date: date(day), kind: "total", key: "", clicks: Math.round(total.clicks), impressions: Math.round(total.impressions), position: total.position });
      const queries = await queryGsc(token, siteUrl, { startDate: day, endDate: day, dimensions: ["query"] }, { maxRows: rowsPerDay });
      const pages = await queryGsc(token, siteUrl, { startDate: day, endDate: day, dimensions: ["page"] }, { maxRows: rowsPerDay });
      for (const q of queries) rows.push({ workspaceId, date: date(day), kind: "query", key: (q.keys[0] ?? "").slice(0, 500), clicks: Math.round(q.clicks), impressions: Math.round(q.impressions), position: q.position });
      for (const p of pages) rows.push({ workspaceId, date: date(day), kind: "page", key: (p.keys[0] ?? "").slice(0, 1000), clicks: Math.round(p.clicks), impressions: Math.round(p.impressions), position: p.position });
    }
    await prisma.$transaction([prisma.gscDaily.deleteMany({ where: { workspaceId, date: date(day) } }), prisma.gscDaily.createMany({ data: rows })]);
    count += rows.length;
  }
  return count;
}

export interface SearchSyncResult {
  ok: boolean;
  ga4Rows: number;
  gscRows: number;
  rateLimited: boolean;
  error: string | null;
  backfillDone: boolean;
}

/** One sync of a workspace's GA4 property and Search Console site. Never throws for Google errors; they land on the link. */
export async function syncSearchAnalytics(workspaceId: string, opts: { now?: Date; gscRowsPerDay?: number } = {}): Promise<SearchSyncResult> {
  const now = opts.now ?? new Date();
  const link = await prisma.searchAnalyticsLink.findUnique({ where: { workspaceId }, include: { connection: true, workspace: { select: { timezone: true } } } });
  const result: SearchSyncResult = { ok: false, ga4Rows: 0, gscRows: 0, rateLimited: false, error: null, backfillDone: false };
  if (!link || (!link.ga4Property && !link.gscSiteUrl)) return { ...result, error: "Pick a GA4 property or a Search Console site first." };
  if (!link.connection || link.connection.status !== "ACTIVE") {
    const error = "The Google Analytics sign-in has expired or was removed. Sign in again.";
    await prisma.searchAnalyticsLink.update({ where: { id: link.id }, data: { syncStatus: "failed", lastError: error } });
    return { ...result, error };
  }
  await prisma.searchAnalyticsLink.update({ where: { id: link.id }, data: { syncStatus: "running" } });
  const today = dayIn(now, link.workspace.timezone);
  const yesterday = addDays(today, -1);
  let ga4Oldest = link.ga4OldestDay;
  let gscOldest = link.gscOldestDay;
  try {
    const token = await analyticsAccessToken(link.connection);
    if (link.ga4Property) {
      const refreshFrom = addDays(today, -GA4_REFRESH_DAYS);
      const r = await syncGa4Window(workspaceId, token, link.ga4Property, refreshFrom, yesterday);
      result.ga4Rows += r.rows;
      let quota = r.quota;
      ga4Oldest = ga4Oldest && ga4Oldest < refreshFrom ? ga4Oldest : refreshFrom;
      const target = addDays(today, -GA4_BACKFILL_DAYS);
      for (let i = 0; i < GA4_CHUNKS_PER_RUN && ga4Oldest > target && !quotaLow(quota); i++) {
        const to = addDays(ga4Oldest, -1);
        const from = addDays(to, -(GA4_CHUNK_DAYS - 1)) < target ? target : addDays(to, -(GA4_CHUNK_DAYS - 1));
        const c = await syncGa4Window(workspaceId, token, link.ga4Property, from, to);
        result.ga4Rows += c.rows;
        quota = c.quota;
        ga4Oldest = from;
      }
    }
    if (link.gscSiteUrl) {
      const rowsPerDay = opts.gscRowsPerDay ?? (Number(process.env.GSC_ROWS_PER_DAY) || GSC_ROWS_PER_DAY_DEFAULT);
      const refreshFrom = addDays(today, -GSC_REFRESH_DAYS);
      result.gscRows += await syncGscDays(workspaceId, token, link.gscSiteUrl, refreshFrom, yesterday, rowsPerDay);
      gscOldest = gscOldest && gscOldest < refreshFrom ? gscOldest : refreshFrom;
      const target = addDays(today, -GSC_BACKFILL_DAYS);
      if (gscOldest > target) {
        const to = addDays(gscOldest, -1);
        const from = addDays(to, -(GSC_BACKFILL_DAYS_PER_RUN - 1)) < target ? target : addDays(to, -(GSC_BACKFILL_DAYS_PER_RUN - 1));
        result.gscRows += await syncGscDays(workspaceId, token, link.gscSiteUrl, from, to, rowsPerDay);
        gscOldest = from;
      }
    }
    result.backfillDone = (!link.ga4Property || (ga4Oldest ?? today) <= addDays(today, -GA4_BACKFILL_DAYS)) && (!link.gscSiteUrl || (gscOldest ?? today) <= addDays(today, -GSC_BACKFILL_DAYS));
    await prisma.searchAnalyticsLink.update({ where: { id: link.id }, data: { syncStatus: "done", lastSyncedAt: now, lastError: null, nextSyncAt: null, ga4OldestDay: ga4Oldest, gscOldestDay: gscOldest } });
    return { ...result, ok: true };
  } catch (err) {
    const rate = err instanceof GoogleAnalyticsError && err.kind === "RATE_LIMITED";
    const message = err instanceof GoogleAnalyticsError ? err.message : "The sync failed. It will try again later.";
    if (!(err instanceof GoogleAnalyticsError)) console.error("[search analytics] sync failed", workspaceId, err);
    // Keep what was imported; after a rate limit wait (15 min for Search Console's short-term load limit, an hour for GA4 tokens).
    await prisma.searchAnalyticsLink.update({
      where: { id: link.id },
      data: {
        syncStatus: rate ? "rate_limited" : "failed",
        lastError: rate ? `Google asked us to slow down (${message}). The import continues automatically.` : message,
        nextSyncAt: new Date(now.getTime() + (rate ? (message.includes("Search Console") ? 15 : 60) : 60) * 60_000),
        ga4OldestDay: ga4Oldest,
        gscOldestDay: gscOldest,
      },
    });
    return { ...result, rateLimited: rate, error: message };
  }
}

/** Worker: links due for their daily sync (or still backfilling), oldest first. */
export async function syncDueSearchAnalytics(now = new Date(), limit = 10) {
  const links = await prisma.searchAnalyticsLink.findMany({
    where: {
      connection: { status: "ACTIVE" },
      workspace: { archivedAt: null },
      OR: [{ ga4Property: { not: null } }, { gscSiteUrl: { not: null } }],
      AND: [{ OR: [{ nextSyncAt: null }, { nextSyncAt: { lte: now } }] }],
      syncStatus: { not: "running" },
    },
    include: { workspace: { select: { timezone: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
    orderBy: { lastSyncedAt: { sort: "asc", nulls: "first" } },
  });
  let synced = 0;
  let failed = 0;
  for (const l of links) {
    if (synced + failed >= limit) break;
    if (isOrgLocked(l.workspace.org, now)) continue;
    const today = dayIn(now, l.workspace.timezone);
    const backfilling = (l.ga4Property && (!l.ga4OldestDay || l.ga4OldestDay > addDays(today, -GA4_BACKFILL_DAYS))) || (l.gscSiteUrl && (!l.gscOldestDay || l.gscOldestDay > addDays(today, -GSC_BACKFILL_DAYS)));
    const age = l.lastSyncedAt ? now.getTime() - l.lastSyncedAt.getTime() : Infinity;
    if (age < (backfilling ? 60 * 60_000 : 20 * 60 * 60_000)) continue;
    const r = await syncSearchAnalytics(l.workspaceId, { now });
    if (r.ok) synced++;
    else failed++;
  }
  return { synced, failed };
}

/** A sync stuck in "running" (worker restart) is picked up again after 2 hours. */
export async function releaseStuckSearchSyncs(now = new Date()) {
  const r = await prisma.searchAnalyticsLink.updateMany({ where: { syncStatus: "running", updatedAt: { lt: new Date(now.getTime() - 2 * 60 * 60_000) } }, data: { syncStatus: "failed", lastError: "The last sync didn't finish. It will run again." } });
  return r.count;
}

// ───────── Reports ─────────

const CLASS_LABEL: Record<TrafficClass, string> = { paid: "Paid", organic: "Organic", other: "Direct, referral & other" };
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** Every report on the search page for one date range, from the stored rows. Revenue is in the workspace currency. */
export async function searchAnalyticsReport(workspaceId: string, range: { from: string; to: string }): Promise<SearchAnalyticsReportDTO> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true, timezone: true } });
  const link = await prisma.searchAnalyticsLink.findUnique({ where: { workspaceId } });
  const brandTerms = link?.brandTerms ?? [];
  const dates = { gte: date(range.from), lte: date(range.to) };
  const ga4Currency = link?.ga4Currency ?? ws.currency;
  const fx = await fxContext(ws.currency, [{ id: "ga4", currency: ga4Currency }], range);

  const [channelRows, landingRows, adsRows, gscTotals, latestGa4, latestGsc] = await Promise.all([
    prisma.ga4Daily.findMany({ where: { workspaceId, kind: "channel", date: dates }, select: { date: true, channelGroup: true, source: true, medium: true, campaign: true, sessions: true, totalUsers: true, engagedSessions: true, keyEvents: true, revenue: true } }),
    prisma.ga4Daily.groupBy({ by: ["landingPage"], where: { workspaceId, kind: "landing", date: dates }, _sum: { sessions: true, engagedSessions: true, keyEvents: true, revenue: true }, orderBy: { _sum: { sessions: "desc" } }, take: 25 }),
    prisma.ga4Daily.groupBy({ by: ["adsQuery"], where: { workspaceId, kind: "adsQuery", date: dates }, _sum: { sessions: true, keyEvents: true }, orderBy: { _sum: { sessions: "desc" } }, take: 5000 }),
    prisma.gscDaily.findMany({ where: { workspaceId, kind: "total", date: dates }, orderBy: { date: "asc" }, select: { date: true, clicks: true, impressions: true, position: true } }),
    prisma.ga4Daily.findFirst({ where: { workspaceId }, orderBy: { date: "desc" }, select: { date: true } }),
    prisma.gscDaily.findFirst({ where: { workspaceId }, orderBy: { date: "desc" }, select: { date: true } }),
  ]);

  const hasGa4 = channelRows.length > 0;
  const hasGsc = gscTotals.length > 0;

  // ── GA4 overview ──
  let overview: SearchAnalyticsReportDTO["overview"] = null;
  const ga4Daily = new Map<string, number>();
  if (hasGa4) {
    const split = new Map<TrafficClass, ChannelSplitRow>();
    const daily = new Map<string, { paid: number; organic: number; other: number }>();
    const groups = new Map<string, { sessions: number; keyEvents: number; revenue: number }>();
    const campaigns = new Map<string, { campaign: string; source: string; medium: string; sessions: number; keyEvents: number; revenue: number }>();
    const totals = { sessions: 0, users: 0, engagedSessions: 0, keyEvents: 0, revenue: 0 };
    for (const r of channelRows) {
      const d = iso(r.date);
      const revenue = r.revenue * fx.factor(ga4Currency, d);
      const cls = classifyChannelGroup(r.channelGroup);
      const s = split.get(cls) ?? { key: cls, label: CLASS_LABEL[cls], sessions: 0, engagedSessions: 0, keyEvents: 0, revenue: 0, share: 0 };
      s.sessions += r.sessions;
      s.engagedSessions += r.engagedSessions;
      s.keyEvents += r.keyEvents;
      s.revenue += revenue;
      split.set(cls, s);
      const dd = daily.get(d) ?? { paid: 0, organic: 0, other: 0 };
      dd[cls] += r.sessions;
      daily.set(d, dd);
      ga4Daily.set(d, (ga4Daily.get(d) ?? 0) + r.sessions);
      const g = groups.get(r.channelGroup) ?? { sessions: 0, keyEvents: 0, revenue: 0 };
      g.sessions += r.sessions;
      g.keyEvents += r.keyEvents;
      g.revenue += revenue;
      groups.set(r.channelGroup, g);
      if (r.campaign && r.campaign !== "(not set)" && r.campaign !== "(direct)" && r.campaign !== "(organic)" && r.campaign !== "(referral)") {
        const key = `${r.campaign}|${r.source}|${r.medium}`;
        const c = campaigns.get(key) ?? { campaign: r.campaign, source: r.source, medium: r.medium, sessions: 0, keyEvents: 0, revenue: 0 };
        c.sessions += r.sessions;
        c.keyEvents += r.keyEvents;
        c.revenue += revenue;
        campaigns.set(key, c);
      }
      totals.sessions += r.sessions;
      totals.users += r.totalUsers;
      totals.engagedSessions += r.engagedSessions;
      totals.keyEvents += r.keyEvents;
      totals.revenue += revenue;
    }
    overview = {
      split: (["paid", "organic", "other"] as const).map((k) => {
        const s = split.get(k) ?? { key: k, label: CLASS_LABEL[k], sessions: 0, engagedSessions: 0, keyEvents: 0, revenue: 0, share: 0 };
        return { ...s, keyEvents: round(s.keyEvents), revenue: round(s.revenue), share: totals.sessions ? round(s.sessions / totals.sessions, 4) : 0 };
      }),
      daily: eachDay(range.from, range.to).map((d) => ({ date: d, ...(daily.get(d) ?? { paid: 0, organic: 0, other: 0 }) })),
      totals: { ...totals, keyEvents: round(totals.keyEvents), revenue: round(totals.revenue), engagementRate: totals.sessions ? round(totals.engagedSessions / totals.sessions, 4) : null },
      channels: [...groups.entries()].map(([channelGroup, g]) => ({ channelGroup, class: classifyChannelGroup(channelGroup), sessions: g.sessions, keyEvents: round(g.keyEvents), revenue: round(g.revenue) })).sort((a, b) => b.sessions - a.sessions),
      campaigns: [...campaigns.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 20).map((c) => ({ ...c, keyEvents: round(c.keyEvents), revenue: round(c.revenue) })),
      landingPages: landingRows.map((l) => ({ page: l.landingPage, sessions: l._sum.sessions ?? 0, engagedSessions: l._sum.engagedSessions ?? 0, keyEvents: round(l._sum.keyEvents ?? 0), revenue: round((l._sum.revenue ?? 0) * fx.factor(ga4Currency, range.to)) })),
    };
  }

  // ── Search Console ──
  let search: SearchAnalyticsReportDTO["search"] = null;
  let gscQueries: { key: string; clicks: number; impressions: number; position: number }[] = [];
  if (hasGsc) {
    gscQueries = (
      await prisma.$queryRaw<{ key: string; clicks: bigint; impressions: bigint; position: number | null }[]>`
        SELECT key, sum(clicks) AS clicks, sum(impressions) AS impressions, sum(position * impressions) / NULLIF(sum(impressions), 0) AS position
        FROM gsc_daily WHERE "workspaceId" = ${workspaceId} AND kind = 'query' AND date >= ${dates.gte} AND date <= ${dates.lte}
        GROUP BY key ORDER BY sum(clicks) DESC, sum(impressions) DESC LIMIT 50000`
    ).map((r) => ({ key: r.key, clicks: Number(r.clicks), impressions: Number(r.impressions), position: Number(r.position ?? 0) }));
    const pages = (
      await prisma.$queryRaw<{ key: string; clicks: bigint; impressions: bigint; position: number | null }[]>`
        SELECT key, sum(clicks) AS clicks, sum(impressions) AS impressions, sum(position * impressions) / NULLIF(sum(impressions), 0) AS position
        FROM gsc_daily WHERE "workspaceId" = ${workspaceId} AND kind = 'page' AND date >= ${dates.gte} AND date <= ${dates.lte}
        GROUP BY key ORDER BY sum(clicks) DESC LIMIT 25`
    ).map((r) => ({ page: r.key, clicks: Number(r.clicks), impressions: Number(r.impressions), ctr: Number(r.impressions) ? round(Number(r.clicks) / Number(r.impressions), 4) : 0, position: round(Number(r.position ?? 0), 1) }));
    const totalClicks = gscTotals.reduce((s, t) => s + t.clicks, 0);
    const totalImpr = gscTotals.reduce((s, t) => s + t.impressions, 0);
    const posW = gscTotals.reduce((s, t) => s + t.position * t.impressions, 0);
    const branded = { clicks: 0, impressions: 0, queries: 0 };
    const nonBranded = { clicks: 0, impressions: 0, queries: 0 };
    for (const q of gscQueries) {
      const b = brandTerms.length > 0 && isBrandedQuery(q.key, brandTerms) ? branded : nonBranded;
      b.clicks += q.clicks;
      b.impressions += q.impressions;
      b.queries++;
    }
    const queryClicks = branded.clicks + nonBranded.clicks;
    search = {
      totals: { clicks: totalClicks, impressions: totalImpr, ctr: totalImpr ? round(totalClicks / totalImpr, 4) : null, position: totalImpr ? round(posW / totalImpr, 1) : null },
      daily: gscTotals.map((t) => ({ date: iso(t.date), clicks: t.clicks, impressions: t.impressions })),
      topQueries: gscQueries.slice(0, 50).map((q) => ({ query: q.key, clicks: q.clicks, impressions: q.impressions, ctr: q.impressions ? round(q.clicks / q.impressions, 4) : 0, position: round(q.position, 1), branded: brandTerms.length > 0 && isBrandedQuery(q.key, brandTerms) })),
      topPages: pages,
      branded: { ...branded, share: queryClicks ? round(branded.clicks / queryClicks, 4) : null },
      nonBranded,
      hiddenClicks: Math.max(0, totalClicks - queryClicks),
      brandTermsSet: brandTerms.length > 0,
    };
  }

  // ── Paid–organic overlap: queries we pay for (GA4 Google Ads query, tracker utm_term on paid visits) and also rank for ──
  const paid = new Map<string, { sessions: number; keyEvents: number; ga4: boolean; tracker: boolean }>();
  for (const a of adsRows) {
    const k = normalizeQuery(a.adsQuery);
    const p = paid.get(k) ?? { sessions: 0, keyEvents: 0, ga4: false, tracker: false };
    p.sessions += a._sum.sessions ?? 0;
    p.keyEvents += a._sum.keyEvents ?? 0;
    p.ga4 = true;
    paid.set(k, p);
  }
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId, archivedAt: null }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  const start = dayStartIn(range.from, ws.timezone);
  const end = dayStartIn(addDays(range.to, 1), ws.timezone);
  if (sites.length) {
    const terms = await prisma.$queryRaw<{ term: string; sessions: bigint }[]>`
      SELECT lower("utmTerm") AS term, count(DISTINCT "sessionId") AS sessions FROM site_events
      WHERE "propertyId" IN (${Prisma.join(sites.map((s) => s.id))}) AND "createdAt" >= ${start} AND "createdAt" < ${end}
        AND type = 'pageview' AND channel = 'paid' AND "utmTerm" IS NOT NULL AND "utmTerm" <> ''
      GROUP BY lower("utmTerm") ORDER BY sessions DESC LIMIT 5000`;
    for (const t of terms) {
      const k = normalizeQuery(t.term.replace(/\+/g, " "));
      const p = paid.get(k) ?? { sessions: 0, keyEvents: 0, ga4: false, tracker: false };
      if (!p.ga4) p.sessions += Number(t.sessions);
      p.tracker = true;
      paid.set(k, p);
    }
  }
  const overlap: OverlapRow[] = [];
  for (const q of gscQueries) {
    const p = paid.get(normalizeQuery(q.key));
    if (!p || q.clicks + q.impressions === 0) continue;
    const brandedQ = brandTerms.length > 0 && isBrandedQuery(q.key, brandTerms);
    const position = round(q.position, 1);
    overlap.push({
      query: q.key,
      organicClicks: q.clicks,
      organicImpressions: q.impressions,
      position,
      paidSessions: p.sessions,
      paidKeyEvents: round(p.keyEvents),
      paidSource: p.ga4 && p.tracker ? "both" : p.ga4 ? "ga4" : "tracker",
      branded: brandedQ,
      hint:
        position > 0 && position <= 3 && brandedQ
          ? "You rank near the top for this brand term. A short test without ads here shows whether organic clicks make up the difference."
          : position > 10
            ? "You rank low organically, so ads are doing the work for this query."
            : null,
    });
  }
  overlap.sort((a, b) => b.paidSessions + b.organicClicks - (a.paidSessions + a.organicClicks));

  // ── GA4 vs the Ashniva tracker ──
  let tracker: SearchAnalyticsReportDTO["tracker"] = null;
  if (hasGa4) {
    const site = sites[0] ?? null;
    const trackerDaily = new Map<string, number>();
    if (site) {
      const rows = await prisma.$queryRaw<{ day: string; sessions: bigint }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${ws.timezone}, 'YYYY-MM-DD') AS day, count(DISTINCT "sessionId") AS sessions
        FROM site_events WHERE "propertyId" IN (${Prisma.join(sites.map((s) => s.id))}) AND "createdAt" >= ${start} AND "createdAt" < ${end} AND type = 'pageview'
        GROUP BY 1`;
      for (const r of rows) trackerDaily.set(r.day, Number(r.sessions));
    }
    const days = eachDay(range.from, range.to).map((d) => ({ date: d, ga4: ga4Daily.get(d) ?? 0, tracker: trackerDaily.get(d) ?? 0 }));
    const g = days.reduce((s, d) => s + d.ga4, 0);
    const t = days.reduce((s, d) => s + d.tracker, 0);
    const diff = g > 0 && site ? round(t / g - 1, 4) : null;
    tracker = {
      siteId: site?.id ?? null,
      siteName: site?.name ?? null,
      days,
      ga4Sessions: g,
      trackerSessions: t,
      differencePct: diff,
      note: !site
        ? "Add the Ashniva tracker to the website to compare its visits with GA4."
        : diff == null
          ? "No GA4 sessions in this period to compare with."
          : Math.abs(diff) <= 0.15
            ? "The two agree within 15%: normal, since consent banners, ad blockers and session rules differ."
            : diff < 0
              ? "The Ashniva tracker sees noticeably fewer visits than GA4. Check that its script is on every page (and on every domain GA4 tracks)."
              : "The Ashniva tracker sees noticeably more visits than GA4. GA4 may be missing pages, or consent mode is holding GA4 back.",
    };
  }

  return {
    range,
    currency: ws.currency,
    hasGa4,
    hasGsc,
    overview,
    search,
    overlap: overlap.slice(0, 100),
    tracker,
    freshness: { ga4: latestGa4 ? iso(latestGa4.date) : null, gsc: latestGsc ? iso(latestGsc.date) : null },
  };
}

/** Days with data (for the page's date picker defaults). */
export const searchDataDays = (from: string, to: string) => Math.round((date(to).getTime() - date(from).getTime()) / DAY) + 1;
