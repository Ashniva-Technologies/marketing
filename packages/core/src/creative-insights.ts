/**
 * "What works": ad performance by creative tag across a workspace's ads (spend-weighted CTR, CPA, ROAS and,
 * for Meta video, hook rate), each tag compared with the workspace's other tagged ads using a bootstrap over
 * ads (creative-stats.ts). Tags with too little spend or too few ads get no verdict.
 */
import { prisma } from "@ashniva/db";
import {
  CREATIVE_TAXONOMY,
  CREATIVE_TAXONOMY_VERSION,
  VISIBLE_PLATFORMS,
  addDays,
  normalizeTags,
  tagKeys,
  tagValueLabel,
  type CreativeCompareDTO,
  type CreativeInsightDTO,
  type CreativeInsightsDTO,
  type CreativeInsightsQuery,
  type CreativeMetric,
  type CreativeTagDimension,
  type CreativeTags,
  type Platform,
  type TagStatsDTO,
  type TaggedAdDTO,
} from "@ashniva/shared";
import { aiBlockedReason } from "./ai-metered";
import { MIN_ADS_FOR_VERDICT, confidenceOf, estimate, liftOf, lowerIsBetter, metricOf, verdictOf, type AdPoint } from "./creative-stats";
import { dayIn } from "./digest";
import { fxContext } from "./fx";

export const DEFAULT_RANGE_DAYS = 90;
/** Without a minimum from the caller, a tag needs this share of the tagged spend for a verdict. */
export const DEFAULT_MIN_SPEND_SHARE = 0.03;
/** Conversions across tagged ads before CPA (not CTR) decides the verdicts. */
export const MIN_CONVERSIONS_FOR_CPA = 10;

export const HOLD_RATE_NOTE = "Hold rate (ThruPlays ÷ 3-second plays) isn't available yet: the Meta sync brings 3-second video plays only, so hook rate is shown for Meta video ads.";

interface AdRow extends AdPoint {
  adId: string;
  tags: CreativeTags;
  keys: string[];
}

export interface LoadedPoints {
  from: string;
  to: string;
  currency: string;
  fxNote: string | null;
  adsWithSpend: number;
  totalSpend: number;
  tagged: AdRow[];
  pending: number;
  failed: number;
}

function resolveRange(q: Pick<CreativeInsightsQuery, "from" | "to">, today: string) {
  const to = q.to && q.to <= today ? q.to : today;
  let from = q.from ?? addDays(to, -(DEFAULT_RANGE_DAYS - 1));
  if (from > to) from = to;
  if (from < addDays(to, -730)) from = addDays(to, -730);
  return { from, to };
}

/** Per-ad totals in the workspace currency for the range, joined with each ad's tags. */
export async function loadTagPoints(workspaceId: string, q: CreativeInsightsQuery, now = new Date()): Promise<LoadedPoints> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true, timezone: true } });
  const { from, to } = resolveRange(q, dayIn(now, ws.timezone));
  const platform = q.platform && (VISIBLE_PLATFORMS as readonly string[]).includes(q.platform) ? (q.platform as Platform) : undefined;
  const accounts = await prisma.adAccount.findMany({
    where: { workspaceId, platform: platform ?? { in: [...VISIBLE_PLATFORMS] } },
    select: { id: true, currency: true, platform: true },
  });
  const fx = await fxContext(ws.currency, accounts, { from, to });
  const platformOf = new Map(accounts.map((a) => [a.id, a.platform]));
  const rows = accounts.length
    ? await prisma.metricDaily.findMany({
        where: { level: "AD", adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } },
        select: { entityId: true, adAccountId: true, date: true, impressions: true, clicks: true, spend: true, conversions: true, conversionValue: true, videoViews: true },
      })
    : [];
  const per = new Map<string, AdPoint & { meta: boolean }>();
  for (const r of rows) {
    const f = fx.accountFactor(r.adAccountId, r.date);
    const p = per.get(r.entityId) ?? { spend: 0, impressions: 0, clicks: 0, conversions: 0, conversionValue: 0, videoViews: 0, hookEligible: false, meta: platformOf.get(r.adAccountId) === "META" };
    p.spend += Number(r.spend) * f;
    p.conversionValue += Number(r.conversionValue) * f;
    p.impressions += r.impressions;
    p.clicks += r.clicks;
    p.conversions += Number(r.conversions);
    p.videoViews += r.videoViews;
    per.set(r.entityId, p);
  }
  const spent = [...per.entries()].filter(([, p]) => p.spend > 0);
  const ids = spent.map(([id]) => id);
  const taggings = ids.length
    ? await prisma.creativeTagging.findMany({ where: { adId: { in: ids }, workspaceId }, select: { adId: true, status: true, tags: true } })
    : [];
  const tagOf = new Map(taggings.map((t) => [t.adId!, t]));
  const tagged: AdRow[] = [];
  let pending = 0;
  let failed = 0;
  for (const [adId, p] of spent) {
    const t = tagOf.get(adId);
    if (t?.status === "PENDING") pending++;
    if (t?.status === "FAILED") failed++;
    if (t?.status !== "DONE") continue;
    const tags = normalizeTags(t.tags);
    const keys = tagKeys(tags);
    if (!keys.length) continue;
    const video = (tags.format ?? []).includes("video");
    tagged.push({ ...p, hookEligible: p.meta && video && p.videoViews > 0, adId, tags, keys });
  }
  const fxNote =
    fx.info.conversion === "converted"
      ? `Amounts in ${ws.currency}, converted from ${fx.info.from.join(", ")} at ECB reference rates.`
      : fx.info.conversion === "unavailable"
        ? `Some accounts aren't in ${ws.currency} and no exchange rate was found, so amounts are added as they are.`
        : null;
  return { from, to, currency: ws.currency, fxNote, adsWithSpend: spent.length, totalSpend: spent.reduce((s, [, p]) => s + p.spend, 0), tagged, pending, failed };
}

const round = (v: number | null, d = 4) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

function statsOf(key: string, group: AdRow[], rest: AdRow[], opts: { minSpend: number; taggedSpend: number; verdictMetric: CreativeMetric; seed: string }): TagStatsDTO {
  const [dimension, value] = key.split(":") as [CreativeTagDimension, string];
  const sum = (f: (p: AdRow) => number) => group.reduce((s, p) => s + f(p), 0);
  const spend = sum((p) => p.spend);
  const est = (m: CreativeMetric) => {
    const e = estimate(group, rest, m, `${opts.seed}|${key}`);
    const d = m === "roas" ? 3 : m === "cpa" ? 2 : 5;
    return { value: round(e.value, d), low: round(e.low, d), high: round(e.high, d), probBetter: round(e.probBetter, 3), lift: round(liftOf(e.value, metricOf(rest, m), m), 4) };
  };
  const ctr = est("ctr");
  const cpa = est("cpa");
  const roas = est("roas");
  const hookRate = est("hookRate");
  const enoughData = group.length >= MIN_ADS_FOR_VERDICT && rest.length >= MIN_ADS_FOR_VERDICT && spend >= opts.minSpend && spend > 0;
  const main = { ctr, cpa, roas, hookRate }[opts.verdictMetric];
  const confidence = confidenceOf(main.probBetter, enoughData);
  return {
    key,
    dimension,
    value,
    label: tagValueLabel(dimension, value),
    ads: group.length,
    spend: round(spend, 2)!,
    impressions: sum((p) => p.impressions),
    clicks: sum((p) => p.clicks),
    conversions: round(sum((p) => p.conversions), 2)!,
    conversionValue: round(sum((p) => p.conversionValue), 2)!,
    ctr,
    cpa,
    roas,
    hookRate,
    spendShare: opts.taggedSpend > 0 ? round(spend / opts.taggedSpend, 4)! : 0,
    enoughData,
    confidence,
    verdictMetric: opts.verdictMetric,
    verdict: verdictOf(main.probBetter, confidence),
  };
}

const METRIC_WORDS: Record<CreativeMetric, { name: string; up: string; down: string }> = {
  cpa: { name: "cost per result", up: "higher", down: "lower" },
  ctr: { name: "click-through rate", up: "higher", down: "lower" },
  roas: { name: "ROAS", up: "higher", down: "lower" },
  hookRate: { name: "hook rate", up: "higher", down: "lower" },
};

export function insightText(s: TagStatsDTO, metric: CreativeMetric, lift: number, prob: number) {
  const dim = CREATIVE_TAXONOMY.find((d) => d.key === s.dimension)!;
  const w = METRIC_WORDS[metric];
  // `lift` is in the good direction; turn it back into the metric's own direction for the sentence.
  const raw = lowerIsBetter(metric) ? -lift : lift;
  const pct = Math.round(Math.abs(raw) * 100);
  const sure = Math.round(Math.max(prob, 1 - prob) * 100);
  return `Ads with ${dim.label.toLowerCase()} “${s.label}”: ${pct}% ${raw >= 0 ? w.up : w.down} ${w.name} than your other tagged ads (${s.ads} ads, ${sure}% sure).`;
}

function buildInsights(all: TagStatsDTO[], verdictMetric: CreativeMetric, hasValue: boolean): CreativeInsightDTO[] {
  const out: CreativeInsightDTO[] = [];
  const metrics: CreativeMetric[] = hasValue && verdictMetric !== "roas" ? [verdictMetric, "roas"] : [verdictMetric];
  for (const metric of metrics) {
    for (const s of all) {
      if (!s.enoughData) continue;
      const e = s[metric];
      if (e.probBetter == null) continue;
      const confidence = confidenceOf(e.probBetter, true);
      if (confidence !== "high" && confidence !== "medium") continue;
      const lift = e.lift;
      if (lift == null || Math.abs(lift) < 0.05) continue;
      const kind = e.probBetter >= 0.5 ? "winner" : "loser";
      if ((kind === "winner") !== lift > 0) continue;
      out.push({ key: s.key, kind, metric, text: insightText(s, metric, lift, e.probBetter), liftPct: Math.round(lift * 1000) / 10, probBetter: e.probBetter, confidence });
    }
  }
  const score = (i: CreativeInsightDTO) => (i.confidence === "high" ? 2 : 1) * Math.abs(i.liftPct) * (all.find((s) => s.key === i.key)?.spendShare ?? 0.01);
  const winners = out.filter((i) => i.kind === "winner").sort((a, b) => score(b) - score(a)).slice(0, 6);
  const losers = out.filter((i) => i.kind === "loser").sort((a, b) => score(b) - score(a)).slice(0, 4);
  return [...winners, ...losers];
}

export async function getCreativeInsights(workspaceId: string, q: CreativeInsightsQuery, now = new Date()): Promise<CreativeInsightsDTO> {
  const data = await loadTagPoints(workspaceId, q, now);
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { orgId: true, creativeInsights: { select: { autoTag: true } } } });
  const taggedSpend = data.tagged.reduce((s, p) => s + p.spend, 0);
  const conversions = data.tagged.reduce((s, p) => s + p.conversions, 0);
  const hasValue = data.tagged.some((p) => p.conversionValue > 0);
  const verdictMetric: CreativeMetric = conversions >= MIN_CONVERSIONS_FOR_CPA ? "cpa" : "ctr";
  const minSpend = q.minSpend ?? Math.round(taggedSpend * DEFAULT_MIN_SPEND_SHARE);
  const overall = {
    ctr: round(metricOf(data.tagged, "ctr"), 5),
    cpa: round(metricOf(data.tagged, "cpa"), 2),
    roas: round(metricOf(data.tagged, "roas"), 3),
    hookRate: round(metricOf(data.tagged, "hookRate"), 5),
    conversions: round(conversions, 2)!,
  };
  const keys = new Set(data.tagged.flatMap((p) => p.keys));
  const seed = `${workspaceId}|${data.from}|${data.to}`;
  const dimensions = CREATIVE_TAXONOMY.map((d) => {
    const tags = d.values
      .map((v) => `${d.key}:${v.value}`)
      .filter((k) => keys.has(k))
      .map((k) => {
        const group = data.tagged.filter((p) => p.keys.includes(k));
        const rest = data.tagged.filter((p) => !p.keys.includes(k));
        return statsOf(k, group, rest, { minSpend, taggedSpend, verdictMetric, seed });
      })
      .sort((a, b) => b.spend - a.spend);
    return { key: d.key, label: d.label, tags };
  }).filter((d) => d.tags.length);
  const all = dimensions.flatMap((d) => d.tags);
  return {
    from: data.from,
    to: data.to,
    currency: data.currency,
    taxonomyVersion: CREATIVE_TAXONOMY_VERSION,
    minSpend,
    adsWithSpend: data.adsWithSpend,
    adsTagged: data.tagged.length,
    taggedSpend: round(taggedSpend, 2)!,
    totalSpend: round(data.totalSpend, 2)!,
    pending: data.pending,
    failed: data.failed,
    autoTag: ws.creativeInsights?.autoTag ?? false,
    overall,
    dimensions,
    insights: buildInsights(all, verdictMetric, hasValue),
    fxNote: data.fxNote,
    aiBlocked: await aiBlockedReason(ws.orgId, false),
    holdRateNote: HOLD_RATE_NOTE,
  };
}

export class CreativeInsightsError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** One tag against another tag (or against all other tagged ads), with P(a is better). */
export async function compareCreativeTags(workspaceId: string, q: CreativeInsightsQuery & { a: string; b?: string }, now = new Date()): Promise<CreativeCompareDTO> {
  const valid = (k: string) => {
    const [d, v] = k.split(":");
    return CREATIVE_TAXONOMY.some((x) => x.key === d && x.values.some((y) => y.value === v));
  };
  if (!valid(q.a) || (q.b && !valid(q.b))) throw new CreativeInsightsError(422, "Unknown tag. Use dimension:value, for example offer:discount.");
  const data = await loadTagPoints(workspaceId, q, now);
  const taggedSpend = data.tagged.reduce((s, p) => s + p.spend, 0);
  const conversions = data.tagged.reduce((s, p) => s + p.conversions, 0);
  const metric: CreativeMetric = conversions >= MIN_CONVERSIONS_FOR_CPA ? "cpa" : "ctr";
  const minSpend = q.minSpend ?? Math.round(taggedSpend * DEFAULT_MIN_SPEND_SHARE);
  const A = data.tagged.filter((p) => p.keys.includes(q.a));
  const B = q.b ? data.tagged.filter((p) => p.keys.includes(q.b!) && !p.keys.includes(q.a)) : data.tagged.filter((p) => !p.keys.includes(q.a));
  const seed = `${workspaceId}|${data.from}|${data.to}|cmp`;
  const a = statsOf(q.a, A, B, { minSpend, taggedSpend, verdictMetric: metric, seed });
  const bKey = q.b ?? `${q.a.split(":")[0]}:others`;
  const b = statsOf(bKey, B, A, { minSpend, taggedSpend, verdictMetric: metric, seed });
  if (!q.b) b.label = "All other tagged ads";
  const prob = a[metric].probBetter;
  const lift = liftOf(a[metric].value, b[metric].value, metric);
  const text =
    !a.enoughData || prob == null || lift == null
      ? `Not enough data yet: each side needs ${MIN_ADS_FOR_VERDICT}+ ads and enough spend.`
      : insightText(a, metric, lift, prob).replace("than your other tagged ads", q.b ? `than ads with “${b.label}”` : "than your other tagged ads");
  return { metric, a, b, probABetter: prob, text };
}

/**
 * Lines for the AI that writes new ad copy (B8): what this workspace's tagged ads say works and what doesn't,
 * only where we're fairly sure. Empty when there isn't enough data.
 */
export async function creativeGuidance(workspaceId: string, now = new Date()): Promise<string[]> {
  const r = await getCreativeInsights(workspaceId, {}, now);
  return r.insights.filter((i) => i.confidence === "high" || i.confidence === "medium").slice(0, 6).map((i) => `${i.kind === "winner" ? "Works" : "Underperforms"}: ${i.text}`);
}

/** Ads with spend in the range, with their tags (or why they have none), most spend first. */
export async function listTaggedAds(workspaceId: string, q: CreativeInsightsQuery & { limit?: number }, now = new Date()): Promise<TaggedAdDTO[]> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true, currency: true } });
  const { from, to } = resolveRange(q, dayIn(now, ws.timezone));
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId, platform: { in: [...VISIBLE_PLATFORMS] } }, select: { id: true, currency: true } });
  const fx = await fxContext(ws.currency, accounts, { from, to });
  const rows = accounts.length
    ? await prisma.metricDaily.groupBy({
        by: ["entityId", "adAccountId"],
        where: { level: "AD", adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } },
        _sum: { spend: true },
      })
    : [];
  // Converted at the range's last day: good enough for sorting and a rough figure.
  const spendOf = new Map<string, number>();
  for (const r of rows) spendOf.set(r.entityId, (spendOf.get(r.entityId) ?? 0) + Number(r._sum.spend ?? 0) * fx.accountFactor(r.adAccountId, to));
  const ids = [...spendOf.entries()].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, q.limit ?? 200).map(([id]) => id);
  if (!ids.length) return [];
  const ads = await prisma.ad.findMany({
    where: { id: { in: ids }, adAccount: { workspaceId } },
    select: { id: true, name: true, headline: true, thumbnailUrl: true, campaignId: true, campaign: { select: { name: true } }, adAccount: { select: { platform: true } }, tagging: true },
  });
  const byId = new Map(ads.map((a) => [a.id, a]));
  return ids.flatMap((id) => {
    const a = byId.get(id);
    if (!a) return [];
    const t = a.tagging;
    return [
      {
        adId: a.id,
        adName: a.name,
        campaignId: a.campaignId,
        campaignName: a.campaign.name,
        platform: a.adAccount.platform as Platform,
        thumbnailUrl: a.thumbnailUrl,
        headline: a.headline,
        status: (t?.status as TaggedAdDTO["status"]) ?? "UNTAGGED",
        source: (t?.source as TaggedAdDTO["source"]) ?? null,
        tags: normalizeTags(t?.tags),
        taxonomyVersion: t?.taxonomyVersion ?? null,
        outdated: Boolean(t && t.taxonomyVersion < CREATIVE_TAXONOMY_VERSION),
        error: t?.status === "FAILED" ? t.error : null,
        taggedAt: t?.taggedAt?.toISOString() ?? null,
        spend: Math.round((spendOf.get(id) ?? 0) * 100) / 100,
      },
    ];
  });
}
