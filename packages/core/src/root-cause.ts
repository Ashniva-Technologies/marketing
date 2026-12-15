/**
 * "Why did this change?": gathers a workspace's numbers for two periods and explains a KPI's move with the exact
 * decomposition in @ashniva/shared (platform → campaign → ad set → ad, mix vs rate), plus what else could explain it:
 * tired ads (B8), budget / status changes from the activity log, tracking problems (site events dropping, conversion
 * uploads failing, campaigns that stopped recording conversions, broken connections), weekday mix and last year's
 * same weeks. Every number is computed here; the optional AI narrative may only use numbers from these facts
 * (the client-update number check), otherwise a templated text is used.
 */
import { num, prisma } from "@ashniva/db";
import {
  PLATFORM_INFO,
  RCA_METRIC_INFO,
  VISIBLE_PLATFORMS,
  addDays,
  addRcaTotals,
  daysBetween,
  decomposeChange,
  eachDay,
  emptyRcaTotals,
  money,
  multiple,
  number,
  previousPeriod,
  rcaDirection,
  rcaValue,
  rcaVerdict,
  regionOfLead,
  unknownNumbers,
  weekdayEffect,
  type Platform,
  type RcaBreakdownDTO,
  type RcaDay,
  type RcaDriver,
  type RcaMetric,
  type RcaNarrativeDTO,
  type RcaQuery,
  type RcaResultDTO,
  type RcaSegmentInput,
  type RcaSignal,
  type RcaTotals,
} from "@ashniva/shared";
import { z } from "zod";
import { aiBlockedReason, clip, meteredAiCall, type AiJsonCall } from "./ai-metered";
import { dayStartIn } from "./crm-sync";
import { fxContext } from "./fx";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dateOnly = (d: string) => new Date(`${d}T00:00:00Z`);
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** A KPI value in words: money in the workspace currency, ROAS as a multiple, CTR in percent. */
export function rcaFormat(metric: RcaMetric, currency: string) {
  const unit = RCA_METRIC_INFO[metric].unit;
  return (v: number) => (unit === "money" ? money(v, currency) : unit === "multiple" ? multiple(v) : unit === "percent" ? `${(v * 100).toFixed(2)}%` : number(v, { decimals: 1, currency }));
}

const CHANGE_ACTIONS = ["campaign.paused", "campaign.activated", "campaign.budget_changed", "campaign.created", "campaign.updated", "ad.paused", "ad.activated", "ad_group.paused", "ad_group.activated", "campaign.locations_excluded", "campaign.locations_restored"];

type Level = "platform" | "campaign" | "adGroup" | "ad";
type Acc = Map<string, { label: string; parent: string | null; before: RcaTotals; after: RcaTotals }>;

function bump(acc: Acc, key: string, label: string, parent: string | null, period: "before" | "after", t: Partial<RcaTotals>) {
  const cur = acc.get(key) ?? { label, parent, before: emptyRcaTotals(), after: emptyRcaTotals() };
  cur[period] = addRcaTotals(cur[period], t);
  if (cur.label === key && label !== key) cur.label = label;
  acc.set(key, cur);
}

const segmentsOf = (acc: Acc): RcaSegmentInput[] => [...acc.entries()].map(([key, v]) => ({ key, label: v.label, parent: v.parent, before: v.before, after: v.after }));

/** Root cause analysis for one KPI between the current range and its baseline. */
export async function rootCauseAnalysis(workspaceId: string, q: RcaQuery, opts: { now?: Date } = {}): Promise<RcaResultDTO> {
  const now = opts.now ?? new Date();
  const metric = q.metric;
  const def = RCA_METRIC_INFO[metric];
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { id: true, currency: true, timezone: true } });
  const range = { from: q.from, to: q.to };
  const compare = q.compareFrom && q.compareTo ? { from: q.compareFrom, to: q.compareTo } : previousPeriod(q.from, q.to);
  const platformFilter = q.platform && (VISIBLE_PLATFORMS as readonly string[]).includes(q.platform) ? (q.platform as Platform) : null;

  const accounts = await prisma.adAccount.findMany({
    where: { workspaceId, platform: platformFilter ? platformFilter : { in: [...VISIBLE_PLATFORMS] }, connection: { status: { not: "REVOKED" } } },
    select: { id: true, currency: true, platform: true },
  });
  const accountIds = accounts.map((a) => a.id);
  const lyCompare = { from: addDays(compare.from, -364), to: addDays(compare.to, -364) };
  const span = { from: [compare.from, range.from, lyCompare.from].sort()[0]!, to: [compare.to, range.to].sort().at(-1)! };
  const fx = await fxContext(ws.currency, accounts, span);
  const periodOf = (day: string): "before" | "after" | null => (day >= range.from && day <= range.to ? "after" : day >= compare.from && day <= compare.to ? "before" : null);

  const metricWhere = (from: string, to: string) => ({
    adAccountId: { in: accountIds },
    date: { gte: dateOnly(from), lte: dateOnly(to) },
    ...(q.campaignId ? { campaignId: q.campaignId } : {}),
  });
  const leadWhere = (from: string, to: string) => ({
    workspaceId,
    createdTime: { gte: dayStartIn(from, ws.timezone), lt: dayStartIn(addDays(to, 1), ws.timezone) },
    quality: { not: "SPAM" as const },
    isPartial: false,
    ...(platformFilter ? { platform: platformFilter } : {}),
    ...(q.campaignId ? { campaignId: q.campaignId } : {}),
  });
  const metricSelect = { level: true, entityId: true, campaignId: true, adAccountId: true, platform: true, date: true, spend: true, impressions: true, clicks: true, conversions: true, conversionValue: true } as const;

  const [metricRowsA, metricRowsB, leadRowsA, leadRowsB] = await Promise.all([
    prisma.metricDaily.findMany({ where: metricWhere(compare.from, compare.to), select: metricSelect }),
    prisma.metricDaily.findMany({ where: metricWhere(range.from, range.to), select: metricSelect }),
    prisma.lead.findMany({ where: leadWhere(compare.from, compare.to), select: { platform: true, campaignId: true, campaignName: true, adGroupId: true, adId: true, createdTime: true, fields: true, phone: true } }),
    prisma.lead.findMany({ where: leadWhere(range.from, range.to), select: { platform: true, campaignId: true, campaignName: true, adGroupId: true, adId: true, createdTime: true, fields: true, phone: true } }),
  ]);
  const metricRows = [...metricRowsA, ...metricRowsB];
  const leadRows = [...leadRowsA.map((l) => ({ ...l, period: "before" as const })), ...leadRowsB.map((l) => ({ ...l, period: "after" as const }))];

  // Names of everything that shows up.
  const campaignIds = [...new Set([...metricRows.map((m) => m.campaignId), ...leadRows.flatMap((l) => (l.campaignId ? [l.campaignId] : []))])];
  const adGroupIds = [...new Set([...metricRows.filter((m) => m.level === "AD_GROUP").map((m) => m.entityId), ...leadRows.flatMap((l) => (l.adGroupId ? [l.adGroupId] : []))])];
  const adIds = [...new Set([...metricRows.filter((m) => m.level === "AD").map((m) => m.entityId), ...leadRows.flatMap((l) => (l.adId ? [l.adId] : []))])];
  const [campaigns, adGroups, ads] = await Promise.all([
    prisma.campaign.findMany({ where: { id: { in: campaignIds }, adAccount: { workspaceId } }, select: { id: true, name: true, platform: true } }),
    adGroupIds.length ? prisma.adGroup.findMany({ where: { id: { in: adGroupIds }, adAccount: { workspaceId } }, select: { id: true, name: true, campaignId: true } }) : [],
    adIds.length ? prisma.ad.findMany({ where: { id: { in: adIds }, adAccount: { workspaceId } }, select: { id: true, name: true, adGroupId: true, campaignId: true } }) : [],
  ]);
  const campaignById = new Map(campaigns.map((c) => [c.id, c]));
  const adGroupById = new Map(adGroups.map((g) => [g.id, g]));
  const adById = new Map(ads.map((a) => [a.id, a]));
  const platformLabel = (p: Platform | null) => (p ? (PLATFORM_INFO[p]?.name ?? p) : "CRM & website");

  const levels: Record<Level, Acc> = { platform: new Map(), campaign: new Map(), adGroup: new Map(), ad: new Map() };
  const daily = new Map<string, RcaTotals>();
  const lyTotals = { before: emptyRcaTotals(), after: emptyRcaTotals() };

  for (const m of metricRows) {
    const day = iso(m.date);
    const period = periodOf(day);
    if (!period) continue;
    const f = fx.accountFactor(m.adAccountId, m.date);
    const t: Partial<RcaTotals> = { spend: num(m.spend) * f, impressions: m.impressions, clicks: m.clicks, conversions: num(m.conversions), revenue: num(m.conversionValue) * f };
    const c = campaignById.get(m.campaignId);
    if (m.level === "CAMPAIGN") {
      bump(levels.platform, m.platform, platformLabel(m.platform), null, period, t);
      bump(levels.campaign, m.campaignId, c?.name ?? "Removed campaign", m.platform, period, t);
      daily.set(day, addRcaTotals(daily.get(day) ?? emptyRcaTotals(), t));
    } else if (m.level === "AD_GROUP") bump(levels.adGroup, m.entityId, adGroupById.get(m.entityId)?.name ?? "Removed ad set", m.campaignId, period, t);
    else bump(levels.ad, m.entityId, adById.get(m.entityId)?.name ?? "Removed ad", adById.get(m.entityId)?.adGroupId ?? m.campaignId, period, t);
  }
  const NO_CAMPAIGN = "__none__";
  for (const l of leadRows) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: ws.timezone }).format(l.createdTime);
    const t = { leads: 1 };
    bump(levels.platform, l.platform ?? "CRM", platformLabel(l.platform), null, l.period, t);
    const cKey = l.campaignId && campaignById.has(l.campaignId) ? l.campaignId : NO_CAMPAIGN;
    bump(levels.campaign, cKey, cKey === NO_CAMPAIGN ? (l.campaignName ? "Campaigns not synced here" : "No campaign (CRM, website, organic)") : campaignById.get(cKey)!.name, l.platform ?? "CRM", l.period, t);
    if (levels.adGroup.size || l.adGroupId) bump(levels.adGroup, l.adGroupId && adGroupById.has(l.adGroupId) ? l.adGroupId : NO_CAMPAIGN, l.adGroupId ? (adGroupById.get(l.adGroupId)?.name ?? "Unknown ad set") : "No ad set recorded", l.campaignId, l.period, t);
    if (levels.ad.size || l.adId) bump(levels.ad, l.adId && adById.has(l.adId) ? l.adId : NO_CAMPAIGN, l.adId ? (adById.get(l.adId)?.name ?? "Unknown ad") : "No ad recorded", l.adGroupId, l.period, t);
    daily.set(day, addRcaTotals(daily.get(day) ?? emptyRcaTotals(), t));
  }

  const campaignDecomp = decomposeChange(metric, segmentsOf(levels.campaign));
  const T0 = segmentsOf(levels.campaign).reduce((t, s) => addRcaTotals(t, s.before), emptyRcaTotals());
  const T1 = segmentsOf(levels.campaign).reduce((t, s) => addRcaTotals(t, s.after), emptyRcaTotals());
  const before = rcaValue(metric, T0);
  const after = rcaValue(metric, T1);
  const change = before != null && after != null ? after - before : null;
  const changePct = change != null && before ? (change / Math.abs(before)) * 100 : null;
  const fmt = rcaFormat(metric, ws.currency);

  const breakdowns: RcaBreakdownDTO[] = [
    { key: "platform", label: "Platform", metric, decomposition: decomposeChange(metric, segmentsOf(levels.platform)), note: null },
    { key: "campaign", label: "Campaign", metric, decomposition: campaignDecomp, note: null },
  ];
  const coverage = (acc: Acc) => {
    const s = segmentsOf(acc).reduce((x, g) => x + g.after.spend + g.before.spend, 0);
    const all = T0.spend + T1.spend;
    return all > 0 ? s / all : 1;
  };
  if (levels.adGroup.size) {
    const c = coverage(levels.adGroup);
    breakdowns.push({ key: "adGroup", label: "Ad set / ad group", metric, decomposition: decomposeChange(metric, segmentsOf(levels.adGroup)), note: c < 0.95 ? `Ad-set numbers cover ${Math.round(c * 100)}% of spend (some platforms sync campaign totals only).` : null });
  }
  if (levels.ad.size) {
    const c = coverage(levels.ad);
    breakdowns.push({ key: "ad", label: "Ad", metric, decomposition: decomposeChange(metric, segmentsOf(levels.ad)), note: c < 0.95 ? `Ad-level numbers cover ${Math.round(c * 100)}% of spend.` : null });
  }

  // Leads by state (from the lead form), for lead KPIs: spend isn't split by region, so it's a count comparison.
  if (metric === "cpl" || metric === "leads") {
    const regions: Acc = new Map();
    for (const l of leadRows) {
      const r = regionOfLead("state", l.fields, l.phone) ?? "Unknown";
      bump(regions, r, r, null, l.period, { leads: 1 });
    }
    if (regions.size > 1) breakdowns.push({ key: "region", label: "State (from the lead form)", metric: "leads", decomposition: decomposeChange("leads", segmentsOf(regions)), note: "Leads per state; ad spend isn't split by region." });
  }

  // Website sessions by device (Ashniva tracker), when a site is tracked.
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId, archivedAt: null }, select: { id: true } });
  const siteIds = sites.map((s) => s.id);
  const sessionsByPeriod = { before: 0, after: 0 };
  const siteDays = new Map<string, number>();
  if (siteIds.length) {
    const rows = await prisma.$queryRawUnsafe<{ period: string; device: string | null; day: string; sessions: bigint }[]>(
      `SELECT CASE WHEN "createdAt" >= $3 THEN 'after' ELSE 'before' END AS period, device,
              to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE $5, 'YYYY-MM-DD') AS day, count(DISTINCT "sessionId") AS sessions
       FROM site_events WHERE "propertyId" = ANY($1::text[]) AND type = 'pageview'
         AND (("createdAt" >= $2 AND "createdAt" < $6) OR ("createdAt" >= $3 AND "createdAt" < $4))
       GROUP BY 1, 2, 3`,
      siteIds,
      dayStartIn(compare.from, ws.timezone),
      dayStartIn(range.from, ws.timezone),
      dayStartIn(addDays(range.to, 1), ws.timezone),
      ws.timezone,
      dayStartIn(addDays(compare.to, 1), ws.timezone),
    );
    const devices: Acc = new Map();
    for (const r of rows) {
      const p = r.period as "before" | "after";
      const n = Number(r.sessions);
      sessionsByPeriod[p] += n;
      siteDays.set(r.day, (siteDays.get(r.day) ?? 0) + n);
      const d = r.device ?? "unknown";
      bump(devices, d, d.charAt(0).toUpperCase() + d.slice(1), null, p, { leads: n });
    }
    if (devices.size > 1) breakdowns.push({ key: "device", label: "Website visits by device", metric: "sessions", decomposition: decomposeChange("leads", segmentsOf(devices)), note: "Visits (sessions) the Ashniva tracker counted, per device." });
  }

  // ── Signals ──
  const signals: RcaSignal[] = [];
  const fromInstant = dayStartIn(addDays(compare.from, 0), ws.timezone);
  const toInstant = dayStartIn(addDays(range.to, 1), ws.timezone);

  // Tired ads that were tired during the current period.
  const fatigue = await prisma.adFatigue.findMany({
    where: { workspaceId, since: { lte: range.to }, OR: [{ clearedAt: null }, { clearedAt: { gte: dayStartIn(range.from, ws.timezone) } }], ...(q.campaignId ? { campaignId: q.campaignId } : {}) },
    include: { ad: { select: { name: true, campaign: { select: { name: true } } } } },
    take: 20,
  });
  for (const f of fatigue) {
    const s = f.signals as { baselineCtr?: number; recentCtr?: number } | null;
    signals.push({
      kind: "fatigue",
      severity: "medium",
      title: `Tired ad: ${clip(f.ad.name, 60)}`,
      detail: `In ${clip(f.ad.campaign.name, 60)}, since ${f.since}. ${s?.baselineCtr != null && s?.recentCtr != null ? `Click rate fell from ${(s.baselineCtr * 100).toFixed(2)}% to ${(s.recentCtr * 100).toFixed(2)}%.` : f.reason}`,
      at: f.since,
      entityId: f.campaignId,
    });
  }

  // Budget and status changes from the activity log.
  const changes = await prisma.auditLog.findMany({
    where: { workspaceId, action: { in: CHANGE_ACTIONS }, createdAt: { gte: fromInstant, lt: toInstant } },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: { action: true, entityId: true, entityName: true, changes: true, createdAt: true },
  });
  const changedCampaigns = new Map<string, number>();
  for (const c of changes) {
    const campaignId = c.action.startsWith("campaign.") ? c.entityId : c.entityId ? (adById.get(c.entityId)?.campaignId ?? adGroupById.get(c.entityId)?.campaignId ?? null) : null;
    if (campaignId) changedCampaigns.set(campaignId, (changedCampaigns.get(campaignId) ?? 0) + 1);
    const ch = (c.changes ?? {}) as { dailyBudget?: { from?: number | null; to?: number | null } };
    const what =
      c.action === "campaign.budget_changed" && ch.dailyBudget?.from != null && ch.dailyBudget?.to != null
        ? `Daily budget ${money(ch.dailyBudget.from, ws.currency)} → ${money(ch.dailyBudget.to, ws.currency)}`
        : c.action.replace(/_/g, " ").replace(".", " ");
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: ws.timezone }).format(c.createdAt);
    signals.push({ kind: "change", severity: c.action === "campaign.budget_changed" || c.action.endsWith("paused") ? "medium" : "low", title: `${what}: ${clip(c.entityName ?? "a campaign", 60)}`, detail: `Changed on ${day}${day < range.from ? " (before this period started)" : ""}.`, at: day, entityId: campaignId });
  }

  // Changes the team logged by hand in the client change log (bids, offers, website, offline work).
  const manual = await prisma.clientChangeLogEntry.findMany({
    where: { workspaceId, source: "manual", hidden: false, day: { gte: compare.from, lte: range.to } },
    orderBy: { happenedAt: "desc" },
    take: 10,
    select: { title: true, reason: true, day: true, kind: true },
  });
  for (const m of manual) signals.push({ kind: "change", severity: "low", title: clip(m.title ?? `Logged change (${m.kind})`, 80), detail: `Logged on ${m.day}${m.reason ? `: ${clip(m.reason, 160)}` : "."}`, at: m.day });

  // Tracking: site visits dropping, conversion uploads failing, campaigns that stopped recording conversions, broken connections.
  if (siteIds.length) {
    const lenA = daysBetween(compare.from, compare.to);
    const lenB = daysBetween(range.from, range.to);
    const perDayA = sessionsByPeriod.before / lenA;
    const perDayB = sessionsByPeriod.after / lenB;
    const spendRatio = T0.spend > 0 ? T1.spend / lenB / (T0.spend / lenA) : 1;
    if (perDayA >= 10 && perDayB < perDayA * 0.6 && spendRatio > 0.7) {
      signals.push({ kind: "tracking", severity: "high", title: "Website visits dropped while ads kept spending", detail: `The tracker counted ${round(perDayB, 1)} visits a day, down from ${round(perDayA, 1)}. A broken tracker or landing page can look like worse ads.` });
    }
    const silent = eachDay(range.from, range.to).filter((d) => (daily.get(d)?.spend ?? 0) > 0 && !siteDays.get(d));
    if (perDayA >= 10 && silent.length >= 2) signals.push({ kind: "tracking", severity: "high", title: `No website visits recorded on ${silent.length} days with ad spend`, detail: `For example ${silent.slice(0, 3).join(", ")}. Check that the tracking script is still on the site.` });
  }
  const [failedA, failedB] = await Promise.all([
    prisma.conversionEvent.count({ where: { workspaceId, status: "FAILED", eventTime: { gte: dayStartIn(compare.from, ws.timezone), lt: dayStartIn(addDays(compare.to, 1), ws.timezone) } } }),
    prisma.conversionEvent.count({ where: { workspaceId, status: "FAILED", eventTime: { gte: dayStartIn(range.from, ws.timezone), lt: toInstant } } }),
  ]);
  if (failedB >= 3 && failedB > failedA * 1.5) signals.push({ kind: "tracking", severity: "medium", title: `${failedB} conversion uploads failed`, detail: `Up from ${failedA} in the period before. Platforms that miss conversions optimize worse. See Conversions → Events log.` });
  for (const s of segmentsOf(levels.campaign)) {
    if (s.before.conversions >= 3 && s.after.conversions === 0 && s.after.spend > 0) {
      signals.push({ kind: "tracking", severity: "high", title: `${clip(s.label, 60)} stopped recording conversions`, detail: `${s.before.conversions} conversions before, none now with ${money(s.after.spend, ws.currency)} spent. Check the pixel or conversion setup.`, entityId: s.key });
    }
  }
  const broken = await prisma.platformConnection.findMany({ where: { adAccounts: { some: { id: { in: accountIds } } }, OR: [{ status: { not: "ACTIVE" } }, { syncStatus: "FAILED" }] }, select: { platform: true, status: true, lastSyncError: true } });
  for (const b of broken) signals.push({ kind: "tracking", severity: "high", title: `${platformLabel(b.platform)} isn't syncing`, detail: b.status !== "ACTIVE" ? "The connection needs to be signed in again, so recent numbers may be missing." : `Last sync failed${b.lastSyncError ? `: ${clip(b.lastSyncError, 120)}` : ""}. Recent numbers may be incomplete.` });

  // ── Seasonality ──
  const toDays = (from: string, to: string): RcaDay[] => eachDay(from, to).map((d) => ({ date: d, totals: daily.get(d) ?? emptyRcaTotals() }));
  const wd = def.kind === "volume" && metric !== "spend" ? null : weekdayEffect(metric, toDays(compare.from, compare.to), toDays(range.from, range.to));
  const lyRows = await prisma.metricDaily.findMany({
    where: { ...metricWhere(lyCompare.from, addDays(range.to, -364)), level: "CAMPAIGN" },
    select: { date: true, adAccountId: true, spend: true, impressions: true, clicks: true, conversions: true, conversionValue: true },
  });
  for (const m of lyRows) {
    const day = iso(m.date);
    const p = day >= addDays(range.from, -364) ? "after" : day <= lyCompare.to ? "before" : null;
    if (!p) continue;
    const f = fx.accountFactor(m.adAccountId, m.date);
    lyTotals[p] = addRcaTotals(lyTotals[p], { spend: num(m.spend) * f, impressions: m.impressions, clicks: m.clicks, conversions: num(m.conversions), revenue: num(m.conversionValue) * f });
  }
  if (metric === "cpl" || metric === "leads") {
    const [la, lb] = await Promise.all([
      prisma.lead.count({ where: leadWhere(lyCompare.from, lyCompare.to) }),
      prisma.lead.count({ where: leadWhere(addDays(range.from, -364), addDays(range.to, -364)) }),
    ]);
    lyTotals.before.leads = la;
    lyTotals.after.leads = lb;
  }
  const ly0 = lyTotals.before.spend > 0 ? rcaValue(metric, lyTotals.before) : null;
  const ly1 = lyTotals.after.spend > 0 ? rcaValue(metric, lyTotals.after) : null;
  const lastYearChangePct = ly0 != null && ly1 != null && ly0 !== 0 ? round(((ly1 - ly0) / Math.abs(ly0)) * 100, 1) : null;
  let seasonNote: string | null = null;
  if (lastYearChangePct != null && changePct != null && Math.sign(lastYearChangePct) === Math.sign(changePct) && Math.abs(lastYearChangePct) >= Math.abs(changePct) * 0.5 && Math.abs(changePct) >= 5) {
    seasonNote = `The same weeks last year moved the same way (${lastYearChangePct > 0 ? "+" : ""}${lastYearChangePct}%), so part of this looks seasonal.`;
  } else if (lastYearChangePct != null) {
    seasonNote = `The same weeks last year moved ${lastYearChangePct > 0 ? "+" : ""}${lastYearChangePct}%.`;
  }

  // ── Drivers, ranked by size ──
  const drivers: RcaDriver[] = [];
  const shareOf = (c: number) => (change != null && Math.abs(change) > 1e-12 ? round(c / change, 4) : null);
  const fatigueBy = new Map<string, number>();
  for (const f of fatigue) fatigueBy.set(f.campaignId, (fatigueBy.get(f.campaignId) ?? 0) + 1);
  const unpaidTotal = campaignDecomp.segments.reduce((s, x) => s + x.unpaid, 0);
  for (const s of campaignDecomp.segments.slice(0, 8)) {
    if (Math.abs(s.contribution) < 1e-9) continue;
    const paidPart = s.contribution - s.unpaid;
    if (Math.abs(paidPart) < 1e-9) continue;
    const notes: string[] = [];
    if (def.kind === "volume") {
      if (Math.abs(s.mix) > 1e-9) notes.push(`spend change ${fmtSigned(s.mix, fmt)}`);
      if (Math.abs(s.rate) > 1e-9) notes.push(`efficiency ${fmtSigned(s.rate, fmt)}`);
    } else {
      if (Math.abs(s.rate) > 1e-9) notes.push(`its own ${def.label.toLowerCase()} ${fmtSigned(s.rate, fmt)}`);
      if (Math.abs(s.mix) > 1e-9) notes.push(`budget share ${fmtSigned(s.mix, fmt)}`);
    }
    const tired = fatigueBy.get(s.key);
    const changed = changedCampaigns.get(s.key);
    const extra = [tired ? `${tired} tired ad${tired === 1 ? "" : "s"}` : null, changed ? `${changed} change${changed === 1 ? "" : "s"} in the activity log` : null].filter(Boolean).join(", ");
    const beforeTxt = s.before != null ? fmt(s.before) : "—";
    const afterTxt = s.after != null ? fmt(s.after) : "—";
    drivers.push({
      kind: "segment",
      level: "campaign",
      entityId: s.key === NO_CAMPAIGN ? null : s.key,
      link: s.key === NO_CAMPAIGN ? null : `/w/${workspaceId}/campaigns/${s.key}`,
      title: s.state === "new" ? `${s.label} (new)` : s.state === "stopped" ? `${s.label} (stopped)` : s.label,
      detail: `${def.label} ${beforeTxt} → ${afterTxt}; spend ${money(s.spendBefore, ws.currency)} → ${money(s.spendAfter, ws.currency)}${def.kind !== "volume" || metric !== "spend" ? `; ${def.word} ${number(s.amountBefore, { decimals: 1 })} → ${number(s.amountAfter, { decimals: 1 })}` : ""}.${notes.length ? ` Split: ${notes.join(", ")}.` : ""}${extra ? ` Also: ${extra}.` : ""}`,
      contribution: round(paidPart, 6),
      shareOfChange: shareOf(paidPart),
      direction: rcaDirection(metric, paidPart),
    });
  }
  if (Math.abs(unpaidTotal) > 1e-9 && def.kind !== "volume") {
    drivers.push({ kind: "unpaid", title: `${def.word === "leads" ? "Leads" : "Results"} with no ad spend`, detail: `Leads from CRM, website and organic sources (no spend) changed, which moves the blended ${def.label.toLowerCase()} by ${fmtSigned(unpaidTotal, fmt)}.`, contribution: round(unpaidTotal, 6), shareOfChange: shareOf(unpaidTotal), direction: rcaDirection(metric, unpaidTotal) });
  }
  if (wd != null && change != null && Math.abs(wd) > Math.abs(change) * 0.05) {
    drivers.push({ kind: "weekday", title: "A different mix of weekdays", detail: `The periods hold different weekdays; with every weekday at its earlier level, ${def.label.toLowerCase()} would still have moved ${fmtSigned(wd, fmt)}.`, contribution: round(wd, 6), shareOfChange: null, direction: rcaDirection(metric, wd) });
  }
  if (seasonNote && lastYearChangePct != null && changePct != null && Math.sign(lastYearChangePct) === Math.sign(changePct)) {
    drivers.push({ kind: "seasonal", title: "Seasonality", detail: seasonNote, contribution: null, shareOfChange: null, direction: "neutral" });
  }
  for (const s of signals.filter((x) => x.kind === "tracking")) drivers.push({ kind: "tracking", title: s.title, detail: s.detail, contribution: null, shareOfChange: null, direction: "worse", entityId: s.entityId ?? null });
  drivers.sort((a, b) => (b.contribution == null ? -1 : Math.abs(b.contribution)) - (a.contribution == null ? -1 : Math.abs(a.contribution)) || (a.kind === "tracking" ? -1 : 1));

  // ── Drill path: biggest platform → its biggest campaign → ad set → ad ──
  const drillPath: RcaResultDTO["drillPath"] = [];
  const pick = (key: RcaBreakdownDTO["key"], parent: string | null) => {
    const b = breakdowns.find((x) => x.key === key);
    const s = b?.decomposition.segments.filter((x) => parent == null || x.parent === parent).find((x) => Math.abs(x.contribution) > 1e-9);
    if (s) drillPath.push({ level: b!.label, key: s.key, label: s.label, contribution: round(s.contribution, 6) });
    return s?.key ?? null;
  };
  const p = pick("platform", null);
  const c = p ? pick("campaign", p) : null;
  const g = c ? pick("adGroup", c) : null;
  if (g) pick("ad", g);

  const verdict = rcaVerdict(metric, before, after, fmt);
  return {
    metric,
    metricLabel: def.label,
    unit: def.unit,
    higherIsBetter: def.higherIsBetter,
    currency: ws.currency,
    range,
    compare,
    before: before == null ? null : round(before, 6),
    after: after == null ? null : round(after, 6),
    change: change == null ? null : round(change, 6),
    changePct: changePct == null ? null : round(changePct, 1),
    // The reason already says the KPI can't be compared, so don't say it twice.
    verdict: campaignDecomp.undefinedReason ?? verdict,
    totals: { before: roundTotals(T0), after: roundTotals(T1) },
    drivers: drivers.slice(0, 14),
    breakdowns: breakdowns.map((b) => ({ ...b, decomposition: { ...b.decomposition, segments: b.decomposition.segments.slice(0, 25) } })),
    signals: signals.sort((a, b) => sev(a.severity) - sev(b.severity)).slice(0, 20),
    seasonality: { weekdayEffect: wd == null ? null : round(wd, 6), lastYearChangePct, note: seasonNote },
    drillPath,
    fxNote: fx.info.conversion === "converted" ? `Amounts in other currencies were converted to ${ws.currency} at ECB rates.` : fx.info.conversion === "unavailable" ? "Some accounts use another currency and no exchange rate was available; their amounts are added unconverted." : null,
    generatedAt: now.toISOString(),
  };
}

const sev = (s: RcaSignal["severity"]) => (s === "high" ? 0 : s === "medium" ? 1 : 2);
const roundTotals = (t: RcaTotals): RcaTotals => ({ spend: round(t.spend), impressions: t.impressions, clicks: t.clicks, conversions: round(t.conversions), revenue: round(t.revenue), leads: t.leads });
const fmtSigned = (v: number, fmt: (v: number) => string) => `${v >= 0 ? "+" : "−"}${fmt(Math.abs(v))}`;

// ───────── Narrative ─────────

export type RootCauseAi = AiJsonCall;
let aiOverride: RootCauseAi | null = null;
/** Tests replace the model call; nothing leaves the machine. */
export function setRootCauseAi(fn: RootCauseAi | null) {
  aiOverride = fn;
}

const narrativeSchema = z.object({ text: z.string().max(2000) });

/** The facts the narrative may use: the verdict and the ranked drivers, as text the app wrote. */
export function rootCauseFacts(r: RcaResultDTO) {
  const fmt = rcaFormat(r.metric, r.currency);
  return {
    metric: r.metricLabel,
    period: `${r.range.from} to ${r.range.to}`,
    comparedWith: `${r.compare.from} to ${r.compare.to}`,
    verdict: r.verdict,
    before: r.before == null ? null : fmt(r.before),
    after: r.after == null ? null : fmt(r.after),
    changePct: r.changePct,
    drivers: r.drivers.slice(0, 6).map((d) => ({ title: d.title, detail: d.detail, effect: d.contribution == null ? null : fmtSigned(d.contribution, fmt), sharePct: d.shareOfChange == null ? null : Math.round(d.shareOfChange * 100) })),
    signals: r.signals.slice(0, 6).map((s) => ({ title: s.title, detail: s.detail })),
    seasonality: r.seasonality.note,
  };
}

/** The text used when AI isn't available or its answer used numbers not in the facts. */
export function templateRootCause(r: RcaResultDTO): string {
  const facts = rootCauseFacts(r);
  const top = facts.drivers.filter((d) => d.effect).slice(0, 3);
  const parts = [r.verdict];
  if (top.length) parts.push(`Biggest drivers: ${top.map((d) => `${d.title} (${d.effect}${d.sharePct != null ? `, ${d.sharePct}% of the change` : ""})`).join("; ")}.`);
  const tracking = r.signals.find((s) => s.kind === "tracking");
  if (tracking) parts.push(`Check first: ${tracking.title}.`);
  if (r.seasonality.note) parts.push(r.seasonality.note);
  return parts.join(" ");
}

const SYSTEM = `You explain why a marketing KPI changed, for a busy agency team. You get JSON facts the app computed: the verdict, ranked drivers with their effect and share of the change, warning signals and seasonality.
Write 3 to 5 short plain-English sentences: what moved, the biggest one or two drivers and why, anything to check first (tracking problems, tired ads, recent changes), and one next step.
Only use numbers that appear in the facts, written exactly as they appear there. Never invent numbers, names or causes that aren't in the facts. Return JSON {"text": "..."}.`;

/** An AI narrative grounded in the computed drivers; the template when AI is off, out of tokens, or used a number not in the facts. */
export async function rootCauseNarrative(r: RcaResultDTO, caller: { orgId: string; workspaceId: string; userId?: string | null }, now = new Date()): Promise<RcaNarrativeDTO> {
  const facts = rootCauseFacts(r);
  let fallbackReason = await aiBlockedReason(caller.orgId, !!aiOverride, now);
  if (!fallbackReason) {
    try {
      const res = await meteredAiCall(caller, "rca.narrative", aiOverride, { schema: narrativeSchema, system: SYSTEM, prompt: JSON.stringify(facts), maxTokens: 800 });
      const parsed = narrativeSchema.safeParse(res.data);
      const text = parsed.success ? parsed.data.text.replace(/\s+/g, " ").trim() : "";
      const unknown = text ? unknownNumbers(text, facts) : [];
      if (text && !unknown.length) return { text, source: "AI", fallbackReason: null };
      fallbackReason = text ? `The AI text was not used because it used numbers that aren't in the analysis (${unknown.slice(0, 5).join(", ")}).` : "The AI text was not used because the answer had the wrong shape.";
    } catch (err) {
      fallbackReason = err instanceof Error ? err.message : "The AI service failed.";
    }
  }
  return { text: templateRootCause(r), source: "TEMPLATE", fallbackReason };
}
