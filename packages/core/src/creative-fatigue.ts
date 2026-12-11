/**
 * Creative fatigue: per ad, its click-through rate in the last few active days against its own first days,
 * backed by a rise in cost per click, cost per result or (where the platform reports reach) frequency.
 * Open findings live in ad_fatigue (one row per ad); the worker alerts once per tired stretch.
 */
import { num, prisma, Prisma } from "@ashniva/db";
import { FATIGUE, VISIBLE_PLATFORMS, addDays, type FatiguedAdDTO, type FatigueSignals, type Platform } from "@ashniva/shared";
import { dayIn } from "./digest";
import { isOrgLocked } from "./entitlements";
import { notify } from "./notifications";

export interface AdDay {
  date: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  reach: number | null;
}

export interface FatigueVerdict {
  fatigued: boolean;
  since: string | null;
  reason: string | null;
  signals: FatigueSignals | null;
}

const NOT_TIRED: FatigueVerdict = { fatigued: false, since: null, reason: null, signals: null };

interface Window {
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  reach: number | null;
}

function sumDays(days: AdDay[]): Window {
  const reachKnown = days.length > 0 && days.every((d) => d.reach != null && d.reach > 0);
  return days.reduce<Window>(
    (a, d) => ({
      impressions: a.impressions + d.impressions,
      clicks: a.clicks + d.clicks,
      spend: a.spend + d.spend,
      conversions: a.conversions + d.conversions,
      reach: reachKnown ? (a.reach ?? 0) + (d.reach ?? 0) : null,
    }),
    { impressions: 0, clicks: 0, spend: 0, conversions: 0, reach: reachKnown ? 0 : null },
  );
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);
const change = (now: number | null, before: number | null) => (now != null && before != null && before > 0 ? now / before - 1 : null);
const r4 = (n: number | null) => (n == null ? null : Math.round(n * 10_000) / 10_000);
const pctText = (share: number) => `${Math.round(Math.abs(share) * 100)}%`;
const ctrText = (ctr: number) => `${(ctr * 100).toFixed(2)}%`;

/**
 * The verdict for one ad from its daily rows. `today` (YYYY-MM-DD) decides whether it is still running:
 * an ad with no impressions in the last 3 days is not called tired (it has stopped).
 */
export function detectFatigue(rows: AdDay[], today: string): FatigueVerdict {
  const active = [...rows].filter((d) => d.impressions > 0).sort((a, b) => a.date.localeCompare(b.date));
  if (active.length < FATIGUE.minActiveDays) return NOT_TIRED;
  const last = active.at(-1)!;
  if (last.date < addDays(today, -3)) return NOT_TIRED;

  const baseDays = active.slice(0, FATIGUE.baselineDays);
  const recentDays = active.slice(-FATIGUE.recentDays);
  const base = sumDays(baseDays);
  const recent = sumDays(recentDays);
  if (base.impressions < FATIGUE.minImpressions || recent.impressions < FATIGUE.minImpressions) return NOT_TIRED;
  const baseCtr = div(base.clicks, base.impressions);
  const recentCtr = div(recent.clicks, recent.impressions) ?? 0;
  if (!baseCtr || base.clicks < 10) return NOT_TIRED;

  const ctrRatio = recentCtr / baseCtr;
  if (ctrRatio > FATIGUE.ctrRatio) return NOT_TIRED;

  const baseCpc = div(base.spend, base.clicks);
  const recentCpc = div(recent.spend, recent.clicks);
  const baseCpl = div(base.spend, base.conversions);
  const recentCpl = div(recent.spend, recent.conversions);
  const baseFreq = base.reach != null ? div(base.impressions, base.reach) : null;
  const recentFreq = recent.reach != null ? div(recent.impressions, recent.reach) : null;
  const cpcChange = change(recentCpc, baseCpc);
  const cplChange = change(recentCpl, baseCpl);
  const freqChange = change(recentFreq, baseFreq);

  const support: string[] = [];
  if (cpcChange != null && cpcChange >= FATIGUE.cpcRise) support.push(`cost per click up ${pctText(cpcChange)}`);
  if (cplChange != null && cplChange >= FATIGUE.cplRise) support.push(`cost per result up ${pctText(cplChange)}`);
  if (freqChange != null && freqChange >= FATIGUE.frequencyRise && recentFreq != null && baseFreq != null) {
    support.push(`frequency up from ${baseFreq.toFixed(1)} to ${recentFreq.toFixed(1)}`);
  }
  // CTR halved is wear-out on its own; a smaller drop needs a cost or frequency signal with it.
  if (support.length === 0 && ctrRatio > 0.5) return NOT_TIRED;

  // Since: walking back from the latest day, the earliest day at or below the line; one good day in
  // between is a blip, two good days in a row end the tired stretch.
  const line = baseCtr * FATIGUE.ctrRatio;
  const dayCtr = (i: number) => div(active[i]!.clicks, active[i]!.impressions) ?? 0;
  let earliest: number | null = null;
  for (let i = active.length - 1; i >= FATIGUE.baselineDays; i--) {
    if (dayCtr(i) <= line) earliest = i;
    else if (i - 1 < FATIGUE.baselineDays || dayCtr(i - 1) > line) break;
  }
  const since = earliest != null ? active[earliest]!.date : recentDays[0]!.date;

  const reason = [`CTR down ${pctText(ctrRatio - 1)} against its first ${baseDays.length} days (${ctrText(baseCtr)} → ${ctrText(recentCtr)})`, ...support].join(", ") + ".";
  const signals: FatigueSignals = {
    baselineFrom: baseDays[0]!.date,
    baselineTo: baseDays.at(-1)!.date,
    recentFrom: recentDays[0]!.date,
    recentTo: last.date,
    baselineCtr: r4(baseCtr)!,
    recentCtr: r4(recentCtr)!,
    ctrChange: r4(ctrRatio - 1)!,
    baselineCpc: r4(baseCpc),
    recentCpc: r4(recentCpc),
    cpcChange: r4(cpcChange),
    baselineCpl: r4(baseCpl),
    recentCpl: r4(recentCpl),
    cplChange: r4(cplChange),
    baselineFrequency: r4(baseFreq),
    recentFrequency: r4(recentFreq),
    frequencyChange: r4(freqChange),
    daily: active.slice(-21).map((d) => ({ date: d.date, ctr: r4(div(d.clicks, d.impressions)), impressions: d.impressions })),
  };
  return { fatigued: true, since, reason, signals };
}

// ───────── Per workspace ─────────

async function workspaceAccountIds(workspaceId: string) {
  const rows = await prisma.adAccount.findMany({
    where: { workspaceId, platform: { in: [...VISIBLE_PLATFORMS] }, connection: { status: { not: "REVOKED" } } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Daily rows per running ad: its first active days (the baseline) plus the lookback window. */
async function adDays(accountIds: string[], today: string): Promise<Map<string, AdDay[]>> {
  const out = new Map<string, AdDay[]>();
  if (accountIds.length === 0) return out;
  const since = new Date(`${addDays(today, -FATIGUE.lookbackDays)}T00:00:00Z`);
  const rows = await prisma.$queryRaw<{ entityId: string; date: Date; impressions: number; clicks: number; spend: Prisma.Decimal; conversions: Prisma.Decimal; reach: number | null }[]>`
    WITH running AS (
      SELECT a.id FROM ads a WHERE a."adAccountId" IN (${Prisma.join(accountIds)}) AND a.status = 'ACTIVE'
    ), ranked AS (
      SELECT m."entityId", m.date, m.impressions, m.clicks, m.spend, m.conversions, m.reach,
             row_number() OVER (PARTITION BY m."entityId" ORDER BY m.date) AS rn
      FROM metrics_daily m
      WHERE m.level = 'AD' AND m."adAccountId" IN (${Prisma.join(accountIds)}) AND m.impressions > 0 AND m."entityId" IN (SELECT id FROM running)
    )
    SELECT "entityId", date, impressions, clicks, spend, conversions, reach FROM ranked
    WHERE rn <= ${FATIGUE.baselineDays} OR date >= ${since}
    ORDER BY "entityId", date`;
  for (const r of rows) {
    const list = out.get(r.entityId) ?? [];
    list.push({ date: r.date.toISOString().slice(0, 10), impressions: r.impressions, clicks: r.clicks, spend: num(r.spend), conversions: num(r.conversions), reach: r.reach });
    out.set(r.entityId, list);
  }
  return out;
}

/**
 * Re-checks every running ad in a workspace and brings ad_fatigue up to date.
 * Returns the rows that turned tired in this pass (not yet alerted).
 */
export async function refreshWorkspaceFatigue(workspaceId: string, now = new Date()) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { orgId: true, timezone: true } });
  const today = dayIn(now, ws.timezone);
  const accountIds = await workspaceAccountIds(workspaceId);
  const byAd = await adDays(accountIds, today);
  const ads = byAd.size ? await prisma.ad.findMany({ where: { id: { in: [...byAd.keys()] } }, select: { id: true, campaignId: true } }) : [];
  const campaignOf = new Map(ads.map((a) => [a.id, a.campaignId]));
  const open = await prisma.adFatigue.findMany({ where: { workspaceId, clearedAt: null } });
  const openByAd = new Map(open.map((o) => [o.adId, o]));
  const fresh: string[] = [];

  for (const [adId, days] of byAd) {
    const v = detectFatigue(days, today);
    const existing = openByAd.get(adId);
    if (!v.fatigued) continue;
    openByAd.delete(adId);
    const data = { reason: v.reason!, signals: v.signals as unknown as Prisma.InputJsonValue, checkedAt: now };
    if (existing) {
      await prisma.adFatigue.update({ where: { id: existing.id }, data: { ...data, since: existing.since < v.since! ? existing.since : v.since! } });
    } else {
      await prisma.adFatigue.upsert({
        where: { adId },
        create: { adId, orgId: ws.orgId, workspaceId, campaignId: campaignOf.get(adId) ?? "", since: v.since!, detectedAt: now, ...data },
        update: { ...data, since: v.since!, detectedAt: now, notifiedAt: null, clearedAt: null, workspaceId, campaignId: campaignOf.get(adId) ?? "" },
      });
      fresh.push(adId);
    }
  }
  // Anything still open recovered, stopped, or moved out of this workspace.
  const recovered = [...openByAd.values()].map((o) => o.id);
  if (recovered.length) await prisma.adFatigue.updateMany({ where: { id: { in: recovered } }, data: { clearedAt: now, checkedAt: now } });
  return { checked: byAd.size, fresh, cleared: recovered.length };
}

/** Open findings for a workspace (or one campaign), newest first. */
export async function listFatiguedAds(workspaceId: string, opts: { campaignId?: string } = {}): Promise<FatiguedAdDTO[]> {
  const rows = await prisma.adFatigue.findMany({
    where: { workspaceId, clearedAt: null, ...(opts.campaignId ? { campaignId: opts.campaignId } : {}), ad: { adAccount: { workspaceId } } },
    orderBy: { detectedAt: "desc" },
    take: 100,
    include: { ad: { select: { name: true, headline: true, thumbnailUrl: true, campaign: { select: { id: true, name: true, platform: true } }, adAccount: { select: { currency: true } } } } },
  });
  return rows.map((r) => ({
    adId: r.adId,
    adName: r.ad.name,
    headline: r.ad.headline,
    thumbnailUrl: r.ad.thumbnailUrl,
    campaignId: r.ad.campaign.id,
    campaignName: r.ad.campaign.name,
    platform: r.ad.campaign.platform as Platform,
    currency: r.ad.adAccount.currency,
    since: r.since,
    reason: r.reason,
    signals: r.signals as unknown as FatigueSignals,
    detectedAt: r.detectedAt.toISOString(),
  }));
}

/** Worker pass: every workspace of an active organization; one alert per workspace for ads that just turned tired. */
export async function checkCreativeFatigue(now = new Date()) {
  const workspaces = await prisma.workspace.findMany({
    where: { archivedAt: null, adAccounts: { some: {} } },
    select: { id: true, orgId: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } },
  });
  let checked = 0;
  let alerts = 0;
  for (const w of workspaces) {
    if (isOrgLocked(w.org, now)) continue;
    try {
      const run = await refreshWorkspaceFatigue(w.id, now);
      checked += run.checked;
      if (await alertFatigue(w.id, w.orgId, now)) alerts++;
    } catch (err) {
      console.error("[fatigue] workspace check failed", w.id, err);
    }
  }
  return { workspaces: workspaces.length, checked, alerts };
}

/** Sends the "ads wearing out" alert for open findings nobody was told about yet. */
export async function alertFatigue(workspaceId: string, orgId: string, now = new Date()) {
  const due = await prisma.adFatigue.findMany({
    where: { workspaceId, clearedAt: null, notifiedAt: null },
    include: { ad: { select: { name: true, campaign: { select: { name: true } } } } },
    orderBy: { detectedAt: "asc" },
  });
  if (due.length === 0) return false;
  // Claim first so two workers never send the same alert.
  const claimed = await prisma.adFatigue.updateMany({ where: { id: { in: due.map((d) => d.id) }, notifiedAt: null }, data: { notifiedAt: now } });
  if (claimed.count === 0) return false;
  const lines = due.slice(0, 3).map((d) => `• ${d.ad.name} (${d.ad.campaign.name}), tired since ${d.since}: ${d.reason}`);
  if (due.length > 3) lines.push(`…and ${due.length - 3} more.`);
  await notify({
    orgId,
    workspaceId,
    type: "creative.fatigue",
    title: due.length === 1 ? `An ad is wearing out: ${due[0]!.ad.name}` : `${due.length} ads are wearing out`,
    body: `${lines.join("\n")}\nOpen Creatives to make fresh copy variants and put them into the builder as a draft.`,
    link: `/w/${workspaceId}/creatives`,
    ctaLabel: "See tired ads",
    roles: ["OWNER", "ADMIN", "MANAGER"],
  });
  return true;
}
