/**
 * "What to do today": the few things in a workspace that most deserve a person's attention, worked out
 * from data we already have (no extra sync): campaigns spending without converting or below break-even,
 * campaigns that stopped delivering, logins that need reconnecting, and changes waiting for approval.
 */
import { prisma } from "@ashniva/db";
import { PLATFORM_INFO, VISIBLE_PLATFORMS, addDays, breakEvenRoas, deriveMetrics, emptyTotals, money, multiple, type MetricTotals, type Platform, type TodayDTO, type TodayItemDTO } from "@ashniva/shared";
import { describeDelivery, isProblemDelivery } from "./delivery-alerts";
import { addTotals, fxContext, scaleMoney } from "./fx";

const PER_KIND = 3;
const MAX_ITEMS = 8;
/** A campaign must carry at least this share of the workspace's spend to be called a money-loser. */
const MIN_SHARE = 0.05;

interface CampaignRow {
  id: string;
  name: string;
  platform: Platform;
  deliveryStatus: string | null;
}

export interface TodayInput {
  workspaceId: string;
  currency: string;
  profitMarginPct: number | null;
  campaigns: CampaignRow[];
  /** Last 3 days and last 7 days per running campaign, in the workspace currency. */
  last3: Map<string, MetricTotals>;
  last7: Map<string, MetricTotals>;
  /** Conversions anywhere in the workspace over 14 days: without any, "no conversions" says nothing. */
  conversions14: number;
  brokenConnections: { platform: Platform }[];
  pendingSuggestions: number;
}

/** The ranking itself, apart from the queries, so every rule can be tested with plain numbers. */
export function rankToday(i: TodayInput): TodayItemDTO[] {
  const base = `/w/${i.workspaceId}`;
  const items: TodayItemDTO[] = [];
  const used = new Set<string>();
  const take = (c: CampaignRow) => used.add(c.id);

  // 1. Campaigns that stopped delivering: nothing else matters while an ad is rejected.
  for (const c of i.campaigns.filter((c) => isProblemDelivery(c.deliveryStatus)).slice(0, PER_KIND)) {
    take(c);
    items.push({
      id: `delivery:${c.id}`,
      kind: "delivery",
      title: `${c.name} isn't delivering`,
      detail: `${PLATFORM_INFO[c.platform].name} reports: ${describeDelivery(c.deliveryStatus!)}. Open it on the platform to see what it needs.`,
      campaignId: c.id,
      platform: c.platform,
      href: `${base}/campaigns/${c.id}`,
      canPause: false,
    });
  }

  // 2. Spending, tracked elsewhere in the workspace, yet no conversions for 3 days.
  if (i.conversions14 > 0) {
    const stuck = i.campaigns
      .filter((c) => !used.has(c.id))
      .flatMap((c) => {
        const t = i.last3.get(c.id);
        return t && t.spend > 0 && t.conversions === 0 ? [{ c, spend: t.spend }] : [];
      })
      .sort((a, b) => b.spend - a.spend)
      .slice(0, PER_KIND);
    for (const { c, spend } of stuck) {
      take(c);
      items.push({
        id: `no_conversions:${c.id}`,
        kind: "no_conversions",
        title: `${c.name} spent without a conversion`,
        detail: `${money(spend, i.currency)} in the last 3 days and nothing came back. Pause it, or check its tracking.`,
        campaignId: c.id,
        platform: c.platform,
        href: `${base}/campaigns/${c.id}`,
        canPause: true,
      });
    }
  }

  // 3. Below break-even over the week. With a margin set that is the real line; without one, 1× is the floor.
  const floor = i.profitMarginPct != null ? breakEvenRoas(i.profitMarginPct) : 1;
  const total7 = [...i.last7.values()].reduce((s, t) => s + t.spend, 0);
  const losers = i.campaigns
    .filter((c) => !used.has(c.id))
    .flatMap((c) => {
      const t = i.last7.get(c.id);
      if (!t || t.conversionValue <= 0 || t.spend < total7 * MIN_SHARE) return [];
      const roas = deriveMetrics(t).roas;
      return roas != null && roas < floor ? [{ c, roas, spend: t.spend }] : [];
    })
    .sort((a, b) => b.spend - a.spend)
    .slice(0, PER_KIND);
  for (const { c, roas, spend } of losers) {
    take(c);
    items.push({
      id: `losing_money:${c.id}`,
      kind: "losing_money",
      title: `${c.name} is losing money`,
      detail: `ROAS ${multiple(roas)} over 7 days on ${money(spend, i.currency)}; ${i.profitMarginPct != null ? `with your ${i.profitMarginPct}% margin it needs ${multiple(floor)} to break even` : "it needs at least 1.00× to cover its ad spend"}.`,
      campaignId: c.id,
      platform: c.platform,
      href: `${base}/campaigns/${c.id}`,
      canPause: true,
    });
  }

  // 4. Logins that stopped syncing: every number above is stale until they are fixed.
  const seen = new Set<Platform>();
  for (const b of i.brokenConnections) {
    if (seen.has(b.platform)) continue;
    seen.add(b.platform);
    items.push({
      id: `connection:${b.platform}`,
      kind: "connection",
      title: `Reconnect ${PLATFORM_INFO[b.platform].name}`,
      detail: "Its access expired or a sync is failing, so numbers from it are going stale.",
      campaignId: null,
      platform: b.platform,
      href: `${base}/integrations`,
      canPause: false,
    });
  }

  // 5. Changes a rule suggested and nobody has answered.
  if (i.pendingSuggestions > 0) {
    items.push({
      id: "suggestions",
      kind: "suggestions",
      title: `${i.pendingSuggestions} ${i.pendingSuggestions === 1 ? "change is" : "changes are"} waiting for your approval`,
      detail: "Your rules suggested these. Nothing happens on the platform until you approve.",
      campaignId: null,
      platform: null,
      href: `${base}/automations`,
      canPause: false,
    });
  }
  return items.slice(0, MAX_ITEMS);
}

export async function buildToday(workspace: { id: string; currency: string; timezone: string; profitMarginPct: number | null }, now = new Date()): Promise<TodayDTO> {
  const accounts = await prisma.adAccount.findMany({
    where: { workspaceId: workspace.id, platform: { in: [...VISIBLE_PLATFORMS] }, connection: { status: { not: "REVOKED" } } },
    select: { id: true, currency: true },
  });
  if (accounts.length === 0) return { items: [], running: 0 };
  const ids = accounts.map((a) => a.id);
  const dayIn = (d: Date) => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: workspace.timezone }).format(d);
    } catch {
      return d.toISOString().slice(0, 10);
    }
  };
  const today = dayIn(now);
  const from14 = addDays(today, -13);
  const from7 = addDays(today, -6);
  const from3 = addDays(today, -2);

  const [campaigns, rows, connections, pending] = await Promise.all([
    prisma.campaign.findMany({ where: { adAccountId: { in: ids }, status: "ACTIVE" }, select: { id: true, name: true, platform: true, deliveryStatus: true } }),
    prisma.metricDaily.findMany({
      where: { level: "CAMPAIGN", adAccountId: { in: ids }, date: { gte: new Date(`${from14}T00:00:00Z`), lte: new Date(`${today}T00:00:00Z`) } },
      select: { entityId: true, adAccountId: true, date: true, impressions: true, clicks: true, spend: true, conversions: true, conversionValue: true, videoViews: true },
    }),
    prisma.platformConnection.findMany({
      where: { mode: "LIVE", OR: [{ status: "EXPIRED" }, { syncStatus: "FAILED" }], adAccounts: { some: { workspaceId: workspace.id } } },
      select: { platform: true },
    }),
    prisma.ruleSuggestion.count({ where: { workspaceId: workspace.id, status: "PENDING" } }),
  ]);

  const fx = await fxContext(workspace.currency, accounts, { from: from14, to: today });
  const last3 = new Map<string, MetricTotals>();
  const last7 = new Map<string, MetricTotals>();
  let conversions14 = 0;
  for (const r of rows) {
    const day = r.date.toISOString().slice(0, 10);
    const t = scaleMoney(
      { impressions: r.impressions, clicks: r.clicks, spend: Number(r.spend), conversions: Number(r.conversions), conversionValue: Number(r.conversionValue), videoViews: r.videoViews },
      fx.accountFactor(r.adAccountId, day),
    );
    conversions14 += t.conversions;
    if (day >= from7) last7.set(r.entityId, addTotals(last7.get(r.entityId) ?? emptyTotals(), t));
    if (day >= from3) last3.set(r.entityId, addTotals(last3.get(r.entityId) ?? emptyTotals(), t));
  }
  return {
    items: rankToday({ workspaceId: workspace.id, currency: workspace.currency, profitMarginPct: workspace.profitMarginPct, campaigns, last3, last7, conversions14, brokenConnections: connections, pendingSuggestions: pending }),
    running: campaigns.length,
  };
}
