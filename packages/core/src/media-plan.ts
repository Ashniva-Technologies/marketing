/**
 * Media plan pacing: plan vs actual spend and results so far, projections, and the daily pacing alerts.
 *
 * Spend and sales value come from synced campaign metrics (in the workspace currency, ECB rates); leads
 * from the leads inbox (spam and abandoned forms left out), matched to a line by campaign. Pacing counts
 * full days only (up to yesterday in the workspace's time zone), so a half-synced today doesn't look slow.
 */
import { num, prisma, type MediaPlan } from "@ashniva/db";
import {
  PACING_REALERT_DAYS,
  addDays,
  assignCampaigns,
  linePacing,
  mediaPlanLineSchema,
  monthEnd,
  monthStart,
  money,
  monthDays,
  offPace,
  pacingSeries,
  pacingAlertLine,
  planTotals,
  totalPacing,
  type MediaPlanLine,
  type MediaPlanPacingDTO,
  type PacingActuals,
  type Platform,
  type PortalMediaPlanDTO,
  type WorkspaceGoalsInput,
} from "@ashniva/shared";
import { dayStartIn } from "./crm-sync";
import { dayIn } from "./digest";
import { isOrgLocked } from "./entitlements";
import { fxContext } from "./fx";
import { notify } from "./notifications";
import { goalsFor, monthOf, saveGoals, workspaceGoalProgress } from "./workspace-goals";

type Ws = { id: string; orgId: string; name: string; currency: string; timezone: string };

/** Lines stored on a plan (bad rows are dropped rather than breaking the page). */
export function planLines(raw: unknown): MediaPlanLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((l) => {
    const p = mediaPlanLineSchema.safeParse(l);
    return p.success ? [p.data] : [];
  });
}

/** The last full day counted for a month: yesterday while the month runs, its last day once it's over. */
export function pacingAsOf(month: string, today: string): string {
  const yesterday = addDays(today, -1);
  if (yesterday > monthEnd(month)) return monthEnd(month);
  return yesterday;
}

/** Spend and sales value per campaign (workspace currency), and leads per campaign, from the 1st to `through`. */
async function actualsByCampaign(ws: Ws, month: string, through: string) {
  const from = monthStart(month);
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId: ws.id }, select: { id: true, currency: true } });
  const campaigns = accounts.length
    ? await prisma.campaign.findMany({ where: { adAccountId: { in: accounts.map((a) => a.id) } }, select: { id: true, platform: true } })
    : [];
  const spend = new Map<string, { spend: number; revenue: number }>();
  const daily = new Map<string, Map<string, number>>();
  const leads = new Map<string | null, number>();
  if (through < from) return { campaigns, spend, leads, daily };
  if (accounts.length) {
    const fx = await fxContext(ws.currency, accounts, { from, to: through });
    const rows = await prisma.metricDaily.groupBy({
      by: ["entityId", "adAccountId", "date"],
      where: { level: "CAMPAIGN", adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${through}T00:00:00Z`) } },
      _sum: { spend: true, conversionValue: true },
    });
    for (const r of rows) {
      const f = fx.accountFactor(r.adAccountId, r.date);
      const cur = spend.get(r.entityId) ?? { spend: 0, revenue: 0 };
      cur.spend += num(r._sum.spend ?? 0) * f;
      cur.revenue += num(r._sum.conversionValue ?? 0) * f;
      spend.set(r.entityId, cur);
      const days = daily.get(r.entityId) ?? new Map<string, number>();
      const key = r.date.toISOString().slice(0, 10);
      days.set(key, (days.get(key) ?? 0) + num(r._sum.spend ?? 0) * f);
      daily.set(r.entityId, days);
    }
  }
  const leadRows = await prisma.lead.groupBy({
    by: ["campaignId"],
    where: { workspaceId: ws.id, createdTime: { gte: dayStartIn(from, ws.timezone), lt: dayStartIn(addDays(through, 1), ws.timezone) }, quality: { not: "SPAM" }, isPartial: false },
    _count: { _all: true },
  });
  for (const r of leadRows) leads.set(r.campaignId, r._count._all);
  return { campaigns: campaigns as { id: string; platform: Platform }[], spend, leads, daily };
}

/** How the plan's lines are pacing in their month. */
export async function mediaPlanPacing(ws: Ws, plan: Pick<MediaPlan, "month" | "lines" | "alertThreshold">, now = new Date()): Promise<MediaPlanPacingDTO> {
  const lines = planLines(plan.lines);
  const today = dayIn(now, ws.timezone);
  const asOf = pacingAsOf(plan.month, today);
  const { campaigns, spend, leads, daily } = await actualsByCampaign(ws, plan.month, asOf);
  const { byLine, warnings } = assignCampaigns(lines, campaigns);
  const counted = new Set<string>();
  const paced = lines.map((l) => {
    const ids = byLine.get(l.id) ?? [];
    const actual: PacingActuals = { spend: 0, leads: 0, revenue: 0 };
    for (const id of ids) {
      counted.add(id);
      const s = spend.get(id);
      if (s) {
        actual.spend += s.spend;
        actual.revenue += s.revenue;
      }
      actual.leads += leads.get(id) ?? 0;
    }
    return linePacing(l, plan.month, asOf, actual, plan.alertThreshold, ids);
  });
  // The graph counts what the lines count: spend of campaigns a line owns.
  const plannedDaily = new Map<string, number>();
  for (const id of counted) for (const [date, v] of daily.get(id) ?? []) plannedDaily.set(date, (plannedDaily.get(date) ?? 0) + v);
  const unplanned: PacingActuals = { spend: 0, leads: 0, revenue: 0 };
  for (const [id, s] of spend) {
    if (counted.has(id)) continue;
    unplanned.spend += s.spend;
    unplanned.revenue += s.revenue;
  }
  for (const [id, n] of leads) if (id === null || !counted.has(id)) unplanned.leads += n;
  unplanned.spend = Math.round(unplanned.spend * 100) / 100;
  unplanned.revenue = Math.round(unplanned.revenue * 100) / 100;

  const [goals, current] = await Promise.all([workspaceGoalProgress(ws.id, { month: plan.month, now }), goalsFor(ws.id, plan.month)]);
  const totals = planTotals(lines);
  const goalsMismatch: string[] = [];
  const g = current.goals;
  if (lines.length && g.spend != null && Math.abs(g.spend - totals.budget) >= 1) goalsMismatch.push(`The monthly goals say spend ${money(g.spend, ws.currency)}; the plan's budget is ${money(totals.budget, ws.currency)}.`);
  if (lines.length && g.leads != null && totals.plannedLeads != null && g.leads !== totals.plannedLeads) goalsMismatch.push(`The monthly goals say ${g.leads} leads; the plan expects ${totals.plannedLeads}.`);

  return {
    month: plan.month,
    asOf,
    currency: ws.currency,
    daysInMonth: monthDays(plan.month),
    lines: paced,
    total: totalPacing(paced, plan.month, asOf, plan.alertThreshold),
    series: pacingSeries(lines, plan.month, asOf, plannedDaily),
    unplanned,
    warnings,
    goals,
    goalsMismatch,
  };
}

/** Workspace goals for the plan's month from its totals (values the plan doesn't have keep the current goals). */
export async function goalsFromPlan(ws: { id: string; orgId: string }, month: string, lines: MediaPlanLine[], userId: string | null): Promise<WorkspaceGoalsInput> {
  const t = planTotals(lines);
  const { goals } = await goalsFor(ws.id, month);
  const next: WorkspaceGoalsInput = {
    spend: t.budget > 0 ? t.budget : goals.spend,
    leads: t.plannedLeads ?? goals.leads,
    cpl: t.plannedCpl ?? goals.cpl,
    roas: t.plannedRoas ?? goals.roas,
    revenue: t.plannedRevenue ?? goals.revenue,
  };
  await saveGoals(ws, month, next, userId);
  return next;
}

/** What the client portal shows: this month's plan if it's shared, with spend so far per line. */
export async function portalMediaPlan(workspaceId: string, now = new Date()): Promise<PortalMediaPlanDTO | null> {
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { id: true, orgId: true, name: true, currency: true, timezone: true } });
  if (!ws) return null;
  const month = monthOf(dayIn(now, ws.timezone));
  const plan = await prisma.mediaPlan.findUnique({ where: { workspaceId_month: { workspaceId, month } } });
  if (!plan?.sharedAt) return null;
  const lines = planLines(plan.lines);
  const pacing = await mediaPlanPacing(ws, plan, now);
  const byId = new Map(pacing.lines.map((l) => [l.id, l]));
  const totals = planTotals(lines);
  return {
    month,
    currency: ws.currency,
    version: plan.version,
    notes: plan.notes,
    asOf: pacing.asOf,
    lines: lines.map((l) => {
      const p = byId.get(l.id);
      return {
        label: l.label,
        platform: l.platform,
        objective: l.objective,
        budget: l.budget,
        plannedLeads: p?.plannedLeads ?? l.plannedLeads,
        plannedCpl: p?.plannedCpl ?? l.plannedCpl,
        plannedRoas: p?.plannedRoas ?? l.plannedRoas,
        flight: { from: p?.flight.from ?? monthStart(month), to: p?.flight.to ?? monthEnd(month) },
        spent: p?.actual.spend ?? 0,
        pacePct: p?.pacePct ?? null,
        status: p?.status ?? "not_started",
      };
    }),
    totals: { ...totals, spent: pacing.total.actual.spend, pacePct: pacing.total.pacePct },
  };
}

export interface PacingCheckRun {
  checked: number;
  alerted: number;
}

/**
 * Worker (hourly): once a day per plan, after 09:00 in the workspace's time zone, alerts the team when lines
 * are under- or over-pacing or their results are behind. The same set of off-pace lines is alerted again only
 * after PACING_REALERT_DAYS days.
 */
export async function checkMediaPlanPacing(now = new Date()): Promise<PacingCheckRun> {
  const utcMonth = now.toISOString().slice(0, 7);
  const months = [addDays(`${utcMonth}-01`, -1).slice(0, 7), utcMonth, addDays(monthEnd(utcMonth), 1).slice(0, 7)];
  const plans = await prisma.mediaPlan.findMany({
    where: { month: { in: months }, alertsEnabled: true, workspace: { archivedAt: null } },
    include: { workspace: { select: { id: true, orgId: true, name: true, currency: true, timezone: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
  });
  const run: PacingCheckRun = { checked: 0, alerted: 0 };
  for (const plan of plans) {
    const ws = plan.workspace;
    if (isOrgLocked(ws.org, now)) continue;
    const today = dayIn(now, ws.timezone);
    if (monthOf(today) !== plan.month || plan.checkedDay === today) continue;
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: ws.timezone, hour: "2-digit", hourCycle: "h23" }).format(now));
    if (hour < 9) continue;
    // Claim the day first, so two workers don't both alert.
    const claimed = await prisma.mediaPlan.updateMany({ where: { id: plan.id, OR: [{ checkedDay: null }, { checkedDay: { not: today } }] }, data: { checkedDay: today } });
    if (claimed.count === 0) continue;
    run.checked++;
    try {
      const pacing = await mediaPlanPacing(ws, plan, now);
      const off = offPace(pacing.lines);
      const keys = off.map((l) => `${l.id}:${l.status}${l.resultsBehind ? ":results" : ""}`).sort();
      if (off.length === 0) {
        if (plan.alertedKeys.length) await prisma.mediaPlan.update({ where: { id: plan.id }, data: { alertedKeys: [] } });
        continue;
      }
      const same = keys.length === plan.alertedKeys.length && keys.every((k, i) => k === [...plan.alertedKeys].sort()[i]);
      const recent = plan.alertedAt && now.getTime() - plan.alertedAt.getTime() < PACING_REALERT_DAYS * 86_400_000;
      if (same && recent) continue;
      const fmt = (n: number) => money(n, ws.currency);
      const t = pacing.total;
      await notify({
        orgId: ws.orgId,
        workspaceId: ws.id,
        type: "spend.pacing",
        title: `Media plan off pace: ${ws.name}`,
        body: [
          `Spent ${fmt(t.actual.spend)} of ${fmt(t.budget)} by ${pacing.asOf} (${t.pacePct ?? 0}% of the expected spend); heading for ${fmt(t.projectedSpend)}.`,
          ...off.slice(0, 8).map((l) => `• ${pacingAlertLine(l, fmt)}`),
        ].join("\n"),
        link: `/w/${ws.id}/media-plan`,
        ctaLabel: "Open the media plan",
        roles: ["OWNER", "ADMIN", "MANAGER"],
        email: true,
        emailPref: "spendAlerts",
      });
      await prisma.mediaPlan.update({ where: { id: plan.id }, data: { alertedKeys: keys, alertedAt: now } });
      run.alerted++;
    } catch (err) {
      console.error("[media-plan] pacing check failed", plan.id, err);
    }
  }
  return run;
}
