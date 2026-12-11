/**
 * A workspace's monthly goals (leads, cost per lead, ROAS, revenue, spend) and how the month is going against them.
 * Goals are stored per month and carry forward: a month without its own row uses the latest earlier month's.
 *
 * `workspaceGoalProgress(workspaceId)` is the one call other features (client updates, the client portal) need.
 */
import { num, prisma } from "@ashniva/db";
import { addDays, money, multiple, number, type GoalProgressDTO, type GoalProgressItem, type WorkspaceGoalsDTO, type WorkspaceGoalsInput } from "@ashniva/shared";
import { periodTotals, dayIn } from "./digest";
import { dayStartIn } from "./crm-sync";

/** YYYY-MM of a YYYY-MM-DD day. */
export const monthOf = (day: string) => day.slice(0, 7);
export const daysInMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

const EMPTY: WorkspaceGoalsInput = { leads: null, cpl: null, roas: null, revenue: null, spend: null };
const hasAny = (g: WorkspaceGoalsInput) => Object.values(g).some((v) => v != null && v > 0);

/** The goals in force for a month (its own, else the latest earlier month's), and the month they were set for. */
export async function goalsFor(workspaceId: string, month: string): Promise<{ goals: WorkspaceGoalsInput; setFor: string | null }> {
  const row = await prisma.workspaceGoal.findFirst({ where: { workspaceId, month: { lte: month } }, orderBy: { month: "desc" } });
  if (!row) return { goals: EMPTY, setFor: null };
  return {
    goals: { leads: row.leads, cpl: row.cpl == null ? null : num(row.cpl), roas: row.roas, revenue: row.revenue == null ? null : num(row.revenue), spend: row.spend == null ? null : num(row.spend) },
    setFor: row.month,
  };
}

/** Saves the goals from `month` on (earlier months keep theirs). */
export async function saveGoals(ws: { id: string; orgId: string }, month: string, goals: WorkspaceGoalsInput, userId: string | null) {
  const data = { leads: goals.leads, cpl: goals.cpl, roas: goals.roas, revenue: goals.revenue, spend: goals.spend, updatedById: userId };
  await prisma.workspaceGoal.upsert({ where: { workspaceId_month: { workspaceId: ws.id, month } }, create: { orgId: ws.orgId, workspaceId: ws.id, month, ...data }, update: data });
}

/** Leads (spam and abandoned forms left out) created between two local days, inclusive. */
export async function countLeads(ws: { id: string; timezone: string }, from: string, to: string, extra: { status?: { in: ("QUALIFIED" | "WON")[] } } = {}) {
  return prisma.lead.count({
    where: { workspaceId: ws.id, createdTime: { gte: dayStartIn(from, ws.timezone), lt: dayStartIn(addDays(to, 1), ws.timezone) }, quality: { not: "SPAM" }, isPartial: false, ...extra },
  });
}

export interface MonthActuals {
  spend: number;
  revenue: number;
  leads: number;
}

/** Spend, sales value and leads from the 1st of the month to `through` (inclusive). */
export async function monthActuals(ws: { id: string; currency: string; timezone: string }, month: string, through: string): Promise<MonthActuals> {
  const from = `${month}-01`;
  const [totals, leads] = await Promise.all([periodTotals(ws, { current: { from, to: through }, previous: { from: addDays(from, -1), to: addDays(from, -1) } }), countLeads(ws, from, through)]);
  return { spend: totals?.current.spend ?? 0, revenue: totals?.current.conversionValue ?? 0, leads };
}

const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;

/** Progress against the goals, pure: actuals up to day `daysElapsed` of a month with `days` days. */
export function goalProgress(goals: WorkspaceGoalsInput, actuals: MonthActuals, opts: { month: string; currency: string; daysElapsed: number; daysInMonth: number }): GoalProgressDTO | null {
  if (!hasAny(goals)) return null;
  const { currency } = opts;
  const pace = Math.max(0, Math.min(1, opts.daysElapsed / opts.daysInMonth));
  const items: GoalProgressItem[] = [];
  const cpl = actuals.leads > 0 ? round(actuals.spend / actuals.leads, 2) : null;
  const roas = actuals.spend > 0 && actuals.revenue > 0 ? round(actuals.revenue / actuals.spend, 2) : null;
  if (goals.leads) {
    items.push({ key: "leads", label: "Leads", target: goals.leads, actual: actuals.leads, targetDisplay: number(goals.leads, { currency }), actualDisplay: number(actuals.leads, { currency }), pct: round((actuals.leads / goals.leads) * 100), onTrack: actuals.leads >= goals.leads * pace });
  }
  if (goals.cpl) {
    items.push({ key: "cpl", label: "Cost per lead", target: goals.cpl, actual: cpl, targetDisplay: money(goals.cpl, currency), actualDisplay: money(cpl, currency), pct: cpl == null ? null : round((cpl / goals.cpl) * 100), onTrack: cpl == null ? null : cpl <= goals.cpl });
  }
  if (goals.roas) {
    items.push({ key: "roas", label: "ROAS", target: goals.roas, actual: roas, targetDisplay: multiple(goals.roas), actualDisplay: multiple(roas), pct: roas == null ? null : round((roas / goals.roas) * 100), onTrack: roas == null ? null : roas >= goals.roas });
  }
  if (goals.revenue) {
    items.push({ key: "revenue", label: "Revenue", target: goals.revenue, actual: round(actuals.revenue, 2), targetDisplay: money(goals.revenue, currency), actualDisplay: money(round(actuals.revenue, 2), currency), pct: round((actuals.revenue / goals.revenue) * 100), onTrack: actuals.revenue >= goals.revenue * pace });
  }
  if (goals.spend) {
    items.push({ key: "spend", label: "Spend", target: goals.spend, actual: round(actuals.spend, 2), targetDisplay: money(goals.spend, currency), actualDisplay: money(round(actuals.spend, 2), currency), pct: round((actuals.spend / goals.spend) * 100), onTrack: actuals.spend <= goals.spend * pace * 1.1 });
  }
  return { month: opts.month, currency, daysElapsed: opts.daysElapsed, daysInMonth: opts.daysInMonth, items };
}

/** Goals and progress of a month as of a day in it (default: this month, up to today in the workspace's time zone). */
export async function workspaceGoalProgress(workspaceId: string, opts: { now?: Date; month?: string; through?: string } = {}): Promise<GoalProgressDTO | null> {
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { id: true, currency: true, timezone: true } });
  if (!ws) return null;
  const today = dayIn(opts.now ?? new Date(), ws.timezone);
  const month = opts.month ?? monthOf(opts.through ?? today);
  const days = daysInMonth(month);
  const through = opts.through ?? (monthOf(today) === month ? today : `${month}-${String(days).padStart(2, "0")}`);
  const { goals } = await goalsFor(ws.id, month);
  if (!hasAny(goals)) return null;
  const actuals = await monthActuals(ws, month, through);
  return goalProgress(goals, actuals, { month, currency: ws.currency, daysElapsed: Number(through.slice(8, 10)), daysInMonth: days });
}

/** What Settings → Client updates and the portal show: this month's goals and progress. */
export async function workspaceGoalsDTO(workspaceId: string, now = new Date()): Promise<WorkspaceGoalsDTO> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const month = monthOf(dayIn(now, ws.timezone));
  const [{ goals, setFor }, progress] = await Promise.all([goalsFor(workspaceId, month), workspaceGoalProgress(workspaceId, { now })]);
  return { month, goals, setFor, progress };
}
