/**
 * Morning summaries. At 9:00 in each workspace's own timezone the worker sends yesterday's results
 * (and on Mondays, last week's) through the usual alert channels: bell, email, Slack and webhooks.
 * Nothing is sent for a period with no spend at all.
 */
import { prisma } from "@ashniva/db";
import { PLATFORM_INFO, addDays, breakEvenRoas, deriveMetrics, emptyTotals, money, multiple, number, profitAfterAds, type MetricSet, type MetricTotals, type Platform } from "@ashniva/shared";
import { isOrgLocked } from "./entitlements";
import { addTotals, fxContext, scaleMoney } from "./fx";
import { notify } from "./notifications";

export type DigestKind = "daily" | "weekly";

/** The local hour a summary goes out. */
export const DIGEST_HOUR = 9;

export interface DigestRanges {
  current: { from: string; to: string };
  previous: { from: string; to: string };
  /** "Yesterday", "Last week" */
  label: string;
  versus: string;
}

/** Whole days before `today`: a daily summary is yesterday against the day before, a weekly one is the last 7 days against the 7 before. */
export function digestRanges(kind: DigestKind, today: string): DigestRanges {
  if (kind === "daily") {
    const y = addDays(today, -1);
    const b = addDays(today, -2);
    return { current: { from: y, to: y }, previous: { from: b, to: b }, label: "Yesterday", versus: "the day before" };
  }
  return {
    current: { from: addDays(today, -7), to: addDays(today, -1) },
    previous: { from: addDays(today, -14), to: addDays(today, -8) },
    label: "Last week",
    versus: "the week before",
  };
}

export interface DigestCampaign {
  id: string;
  name: string;
  platform: Platform;
  spend: number;
  conversions: number;
  roas: number | null;
}

export interface DigestData {
  kind: DigestKind;
  currency: string;
  ranges: DigestRanges;
  current: MetricSet;
  previous: MetricSet;
  campaigns: DigestCampaign[];
  running: number;
  /** The workspace's profit margin (1-100), when set. */
  marginPct: number | null;
  /** Spend, and the number of campaigns, that spent in the period without a single conversion. */
  wastedSpend: number;
  wastedCampaigns: number;
}

/** "▲ 18%" or "▼ 4%"; nothing when there is no earlier figure to compare with. */
export function changeText(current: number, previous: number): string {
  if (previous <= 0) return current > 0 ? "new" : "";
  const pct = ((current - previous) / previous) * 100;
  if (Math.abs(pct) < 1) return "flat";
  return `${pct > 0 ? "▲" : "▼"} ${Math.abs(Math.round(pct))}%`;
}

const label = (c: DigestCampaign) => `${c.name} (${PLATFORM_INFO[c.platform].name})`;

/** The title and lines of a summary. Pure, so it is easy to read back and test. */
export function formatDigest(d: DigestData): { title: string; body: string } {
  const cur = d.current;
  const prev = d.previous;
  // No conversion value tracked means no ROAS to speak of: "0.00×" would read as a loss.
  const curRoas = cur.conversionValue > 0 ? cur.roas : null;
  const prevRoas = prev.conversionValue > 0 ? prev.roas : null;
  const cmp = (c: number, p: number) => {
    const t = changeText(c, p);
    return t ? ` (${t} vs ${d.ranges.versus})` : "";
  };
  const lines = [`Spend ${money(cur.spend, d.currency)}${cmp(cur.spend, prev.spend)}`];
  if (cur.conversions > 0 || prev.conversions > 0) lines.push(`Conversions ${number(Math.round(cur.conversions))}${cmp(cur.conversions, prev.conversions)}`);
  if (curRoas != null) lines.push(`ROAS ${multiple(curRoas)}${prevRoas != null ? ` (${multiple(prevRoas)} ${d.ranges.versus})` : ""}`);
  if (cur.cpa != null) lines.push(`Cost per conversion ${money(cur.cpa, d.currency)}`);

  // Best: the highest ROAS among campaigns that carry real spend. Worst: the biggest spender that is losing money or not converting.
  const meaningful = d.campaigns.filter((c) => c.spend >= cur.spend * 0.05);
  const best = [...meaningful].filter((c) => (c.roas ?? 0) > 0).sort((a, b) => (b.roas ?? 0) - (a.roas ?? 0))[0];
  const worst = [...d.campaigns].filter((c) => c.spend > 0 && (c.conversions === 0 || (c.roas != null && c.roas < 1))).sort((a, b) => b.spend - a.spend)[0];
  if (best) lines.push(`Best: ${label(best)}, ${multiple(best.roas)} on ${money(best.spend, d.currency)}`);
  if (worst && worst.id !== best?.id) {
    lines.push(`Needs a look: ${label(worst)}, ${worst.conversions === 0 ? `${money(worst.spend, d.currency)} spent, no conversions` : `${multiple(worst.roas)} on ${money(worst.spend, d.currency)}`}`);
  }
  // Real profit needs both a margin and revenue to apply it to.
  if (d.marginPct != null && cur.conversionValue > 0) {
    const profit = profitAfterAds(cur.spend, cur.conversionValue, d.marginPct);
    lines.push(`Profit after ads ${profit < 0 ? "−" : ""}${money(Math.abs(profit), d.currency)} (${d.marginPct}% margin, break-even ROAS ${multiple(breakEvenRoas(d.marginPct))})`);
  }
  // Only when conversions are tracked at all: otherwise every campaign would look wasted.
  if (d.wastedSpend > 0 && cur.conversions > 0) {
    lines.push(`Spent with no conversions: ${money(d.wastedSpend, d.currency)} across ${d.wastedCampaigns} ${d.wastedCampaigns === 1 ? "campaign" : "campaigns"}`);
  }
  lines.push(`${d.running} ${d.running === 1 ? "campaign" : "campaigns"} running`);

  const headline = curRoas != null ? `${money(cur.spend, d.currency)} spent, ${multiple(curRoas)} ROAS` : `${money(cur.spend, d.currency)} spent`;
  return { title: `${d.ranges.label}: ${headline}`, body: lines.join("\n") };
}

/** Totals for the workspace in both periods, with every account converted into the workspace currency. Null when both periods had no spend. */
export async function buildDigest(workspace: { id: string; currency: string; profitMarginPct?: number | null }, kind: DigestKind, today: string): Promise<DigestData | null> {
  const ranges = digestRanges(kind, today);
  const totals = await periodTotals(workspace, ranges);
  if (!totals) return null;
  return { kind, currency: workspace.currency, ranges, ...totals, marginPct: workspace.profitMarginPct ?? null };
}

export type PeriodTotals = Pick<DigestData, "current" | "previous" | "campaigns" | "running" | "wastedSpend" | "wastedCampaigns">;

/** Ad totals of any two periods (and per campaign for the current one), in the workspace currency. Null when both had no spend. Also used by client updates. */
export async function periodTotals(workspace: { id: string; currency: string }, ranges: Pick<DigestRanges, "current" | "previous">): Promise<PeriodTotals | null> {
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId: workspace.id }, select: { id: true, currency: true } });
  if (accounts.length === 0) return null;
  const span = { from: ranges.previous.from, to: ranges.current.to };
  const [fx, rows, active] = await Promise.all([
    fxContext(workspace.currency, accounts, span),
    prisma.metricDaily.findMany({
      where: { level: "CAMPAIGN", adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: new Date(`${span.from}T00:00:00Z`), lte: new Date(`${span.to}T00:00:00Z`) } },
      select: { entityId: true, adAccountId: true, date: true, impressions: true, clicks: true, spend: true, conversions: true, conversionValue: true, videoViews: true },
    }),
    prisma.campaign.findMany({ where: { adAccountId: { in: accounts.map((a) => a.id) }, status: "ACTIVE" }, select: { id: true, name: true, platform: true } }),
  ]);

  let current = emptyTotals();
  let previous = emptyTotals();
  const perCampaign = new Map<string, MetricTotals>();
  for (const r of rows) {
    const day = r.date.toISOString().slice(0, 10);
    const t = scaleMoney(
      { impressions: r.impressions, clicks: r.clicks, spend: Number(r.spend), conversions: Number(r.conversions), conversionValue: Number(r.conversionValue), videoViews: r.videoViews },
      fx.accountFactor(r.adAccountId, day),
    );
    if (day >= ranges.current.from && day <= ranges.current.to) {
      current = addTotals(current, t);
      perCampaign.set(r.entityId, addTotals(perCampaign.get(r.entityId) ?? emptyTotals(), t));
    } else previous = addTotals(previous, t);
  }
  if (current.spend === 0 && previous.spend === 0) return null;

  const names = new Map(active.map((c) => [c.id, c]));
  const missing = [...perCampaign.keys()].filter((id) => !names.has(id));
  if (missing.length) for (const c of await prisma.campaign.findMany({ where: { id: { in: missing } }, select: { id: true, name: true, platform: true } })) names.set(c.id, c);
  const campaigns = [...perCampaign].flatMap(([id, t]) => {
    const c = names.get(id);
    return c ? [{ id, name: c.name, platform: c.platform, spend: t.spend, conversions: t.conversions, roas: deriveMetrics(t).roas }] : [];
  });
  const wasted = campaigns.filter((c) => c.spend > 0 && c.conversions === 0);
  return {
    current: deriveMetrics(current),
    previous: deriveMetrics(previous),
    campaigns,
    running: active.length,
    wastedSpend: wasted.reduce((sum, c) => sum + c.spend, 0),
    wastedCampaigns: wasted.length,
  };
}

/** The calendar day it is in `timezone` at `now`, as YYYY-MM-DD. */
export const dayIn = (now: Date, timezone: string) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
};

export const parts = (now: Date, timezone: string) => {
  try {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now);
    return { hour: Number(f.find((p) => p.type === "hour")?.value), weekday: f.find((p) => p.type === "weekday")?.value ?? "" };
  } catch {
    return { hour: now.getUTCHours(), weekday: now.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short" }) };
  }
};

/** Which summary a workspace gets at this moment: weekly on Monday if on, else daily if on, else none. Null outside the 9:00 hour. */
export function dueDigest(w: { timezone: string; digestDaily: boolean; digestWeekly: boolean }, now: Date): DigestKind | null {
  const { hour, weekday } = parts(now, w.timezone);
  if (hour !== DIGEST_HOUR) return null;
  if (weekday === "Mon" && w.digestWeekly) return "weekly";
  return w.digestDaily ? "daily" : null;
}

export interface DigestRun {
  checked: number;
  sent: number;
}

/** Sends the summaries that are due. The worker calls this every half hour; a summary is never sent twice in its period. */
export async function sendDueDigests(now = new Date()): Promise<DigestRun> {
  const workspaces = await prisma.workspace.findMany({
    where: { archivedAt: null, OR: [{ digestDaily: true }, { digestWeekly: true }], adAccounts: { some: { campaigns: { some: { status: "ACTIVE" } } } } },
    select: {
      id: true,
      orgId: true,
      currency: true,
      timezone: true,
      profitMarginPct: true,
      digestDaily: true,
      digestWeekly: true,
      org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } },
    },
  });
  let sent = 0;
  let checked = 0;
  for (const w of workspaces) {
    if (isOrgLocked(w.org, now)) continue;
    const kind = dueDigest(w, now);
    if (!kind) continue;
    checked++;
    const type = `digest.${kind}`;
    const windowMs = kind === "daily" ? 20 * 3600_000 : 6 * 86_400_000;
    if (await prisma.notification.findFirst({ where: { orgId: w.orgId, workspaceId: w.id, type, createdAt: { gte: new Date(now.getTime() - windowMs) } }, select: { id: true } })) continue;
    const data = await buildDigest(w, kind, dayIn(now, w.timezone));
    if (!data) continue;
    const { title, body } = formatDigest(data);
    await notify({
      orgId: w.orgId,
      workspaceId: w.id,
      type,
      title,
      body,
      link: `/w/${w.id}/overview`,
      ctaLabel: "Open the dashboard",
      roles: ["OWNER", "ADMIN", "MANAGER"],
      email: true,
      emailPref: "digests",
    });
    sent++;
  }
  return { checked, sent };
}
