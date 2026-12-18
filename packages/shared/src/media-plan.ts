/**
 * Media plan and pacing: a workspace's monthly plan (budget and planned results per platform, campaign
 * or objective, with flight dates) compared with what was actually spent and achieved so far.
 *
 * The maths here is pure, so the API, the worker's pacing alerts and the tests share it.
 */
import { z } from "zod";
import { PLATFORMS, type Platform } from "./platforms";
import type { GoalProgressDTO } from "./client-updates";

export const MEDIA_PLAN_LINES_MAX = 40;
export const MEDIA_PLAN_VERSIONS_MAX = 50;
/** Pacing flags need this many full days of the flight first (one slow day isn't a trend). */
export const PACING_MIN_DAYS = 2;
export const PACING_THRESHOLDS = [10, 15, 20, 25, 30] as const;
/** The same off-pace lines are alerted again after this many days. */
export const PACING_REALERT_DAYS = 3;

export const MEDIA_OBJECTIVES = [
  { key: "LEADS", label: "Leads" },
  { key: "SALES", label: "Sales" },
  { key: "TRAFFIC", label: "Traffic" },
  { key: "AWARENESS", label: "Awareness" },
  { key: "ENGAGEMENT", label: "Engagement" },
  { key: "APP", label: "App installs" },
  { key: "OTHER", label: "Other" },
] as const;
export type MediaObjective = (typeof MEDIA_OBJECTIVES)[number]["key"];
export const MEDIA_OBJECTIVE_KEYS = MEDIA_OBJECTIVES.map((o) => o.key) as [MediaObjective, ...MediaObjective[]];
export const mediaObjectiveLabel = (k: MediaObjective) => MEDIA_OBJECTIVES.find((o) => o.key === k)?.label ?? k;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date");
const money = z.number().min(0).max(1e12);

export const mediaPlanLineSchema = z
  .object({
    id: z.string().trim().regex(/^[a-z0-9_-]{1,40}$/i),
    platform: z.enum(PLATFORMS).nullable(),
    /** Campaign, objective or line name as the client reads it */
    label: z.string().trim().min(1, "Name the line").max(120),
    objective: z.enum(MEDIA_OBJECTIVE_KEYS).default("LEADS"),
    /** Campaigns whose spend and results count for this line. Empty = the platform's campaigns no other line picked. */
    campaignIds: z.array(z.string().min(1).max(40)).max(100).default([]),
    budget: money,
    plannedLeads: z.number().int().min(0).max(1e9).nullable().default(null),
    plannedCpl: money.nullable().default(null),
    plannedRevenue: money.nullable().default(null),
    plannedRoas: z.number().min(0).max(1000).nullable().default(null),
    flightStart: day.nullable().default(null),
    flightEnd: day.nullable().default(null),
    notes: z.string().trim().max(500).nullable().default(null),
  })
  .refine((l) => !l.flightStart || !l.flightEnd || l.flightStart <= l.flightEnd, { message: "The flight ends before it starts", path: ["flightEnd"] });
export type MediaPlanLine = z.infer<typeof mediaPlanLineSchema>;
export type MediaPlanLineInput = z.input<typeof mediaPlanLineSchema>;

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const mediaPlanSaveSchema = z
  .object({
    lines: z.array(mediaPlanLineSchema).max(MEDIA_PLAN_LINES_MAX),
    notes: z.string().trim().max(3000).nullable().default(null),
    alertsEnabled: z.boolean().default(true),
    alertThreshold: z
      .number()
      .int()
      .refine((v) => (PACING_THRESHOLDS as readonly number[]).includes(v), "Pick one of the listed thresholds")
      .default(15),
    /** Also set the month's workspace goals (spend, leads, cost per lead, ROAS) from the plan's totals */
    syncGoals: z.boolean().default(false),
  })
  .refine((p) => new Set(p.lines.map((l) => l.id)).size === p.lines.length, { message: "Two lines have the same id", path: ["lines"] });
export type MediaPlanSaveInput = z.input<typeof mediaPlanSaveSchema>;

export const mediaPlanApprovalSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  note: z.string().trim().max(2000).optional(),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
});

/** Fills planned leads from cost per lead (or the other way round), and revenue from ROAS (or the other way round). */
export function normalizeLine(l: MediaPlanLine): MediaPlanLine {
  const out = { ...l };
  if (out.plannedLeads == null && out.plannedCpl && out.plannedCpl > 0) out.plannedLeads = Math.round(out.budget / out.plannedCpl);
  else if (out.plannedCpl == null && out.plannedLeads && out.plannedLeads > 0) out.plannedCpl = Math.round((out.budget / out.plannedLeads) * 100) / 100;
  if (out.plannedRevenue == null && out.plannedRoas && out.plannedRoas > 0) out.plannedRevenue = Math.round(out.budget * out.plannedRoas * 100) / 100;
  else if (out.plannedRoas == null && out.plannedRevenue && out.plannedRevenue > 0 && out.budget > 0) out.plannedRoas = Math.round((out.plannedRevenue / out.budget) * 100) / 100;
  return out;
}

export interface PlanTotals {
  budget: number;
  plannedLeads: number | null;
  plannedRevenue: number | null;
  plannedCpl: number | null;
  plannedRoas: number | null;
}

export function planTotals(lines: MediaPlanLine[]): PlanTotals {
  const budget = round2(lines.reduce((s, l) => s + l.budget, 0));
  const leadLines = lines.filter((l) => l.plannedLeads != null);
  const revLines = lines.filter((l) => l.plannedRevenue != null);
  const plannedLeads = leadLines.length ? leadLines.reduce((s, l) => s + (l.plannedLeads ?? 0), 0) : null;
  const plannedRevenue = revLines.length ? round2(revLines.reduce((s, l) => s + (l.plannedRevenue ?? 0), 0)) : null;
  const leadBudget = leadLines.reduce((s, l) => s + l.budget, 0);
  const revBudget = revLines.reduce((s, l) => s + l.budget, 0);
  return {
    budget,
    plannedLeads,
    plannedRevenue,
    plannedCpl: plannedLeads ? round2(leadBudget / plannedLeads) : null,
    plannedRoas: plannedRevenue != null && revBudget > 0 ? round2(plannedRevenue / revBudget) : null,
  };
}

// ───────── Dates ─────────

const round2 = (v: number) => Math.round(v * 100) / 100;
export const monthDays = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => `${month}-${String(monthDays(month)).padStart(2, "0")}`;
const dayNum = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86_400_000;
/** Days from `a` to `b`, both included (0 when b is before a). */
export const flightDaysBetween = (a: string, b: string) => Math.max(0, dayNum(b) - dayNum(a) + 1);
export const addMonths = (month: string, n: number) => {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

/** The part of the month the line runs in. */
export function flightOf(line: Pick<MediaPlanLine, "flightStart" | "flightEnd">, month: string): { from: string; to: string; days: number } {
  const from = line.flightStart && line.flightStart > monthStart(month) ? line.flightStart : monthStart(month);
  const to = line.flightEnd && line.flightEnd < monthEnd(month) ? line.flightEnd : monthEnd(month);
  return { from, to, days: flightDaysBetween(from, to) };
}

// ───────── Pacing ─────────

export type PacingStatus = "not_started" | "too_early" | "on_track" | "under" | "over" | "ended" | "no_budget";

export const PACING_STATUS_LABEL: Record<PacingStatus, string> = {
  not_started: "Not started",
  too_early: "Too early to tell",
  on_track: "On track",
  under: "Under-pacing",
  over: "Over-pacing",
  ended: "Flight ended",
  no_budget: "No budget",
};

export interface PacingActuals {
  spend: number;
  leads: number;
  revenue: number;
}

export interface LinePacing {
  id: string;
  label: string;
  platform: Platform | null;
  budget: number;
  flight: { from: string; to: string; days: number; elapsed: number; remaining: number };
  actual: PacingActuals;
  /** Spend expected by now on an even daily pace */
  expectedSpend: number;
  /** Actual ÷ expected × 100 */
  pacePct: number | null;
  /** At the current daily rate */
  projectedSpend: number;
  /** Daily budget needed from tomorrow to land on the plan */
  dailyNeeded: number | null;
  /** Average daily spend so far */
  dailyRate: number;
  status: PacingStatus;
  plannedLeads: number | null;
  projectedLeads: number | null;
  leadsPacePct: number | null;
  plannedRevenue: number | null;
  projectedRevenue: number | null;
  cpl: number | null;
  plannedCpl: number | null;
  roas: number | null;
  plannedRoas: number | null;
  /** Leads (or revenue) behind the plan by more than the threshold */
  resultsBehind: boolean;
  /** Campaigns counted for it */
  campaignIds: string[];
}

/**
 * How one line is pacing on `asOf` (the last full day counted). `threshold` is the percent off the even
 * pace that counts as under- or over-pacing.
 */
export function linePacing(line: MediaPlanLine, month: string, asOf: string, actual: PacingActuals, threshold: number, campaignIds: string[] = line.campaignIds): LinePacing {
  const l = normalizeLine(line);
  const flight = flightOf(l, month);
  const elapsed = asOf < flight.from ? 0 : Math.min(flight.days, flightDaysBetween(flight.from, asOf));
  const remaining = flight.days - elapsed;
  const share = flight.days > 0 ? elapsed / flight.days : 0;
  const expectedSpend = round2(l.budget * share);
  const dailyRate = elapsed > 0 ? round2(actual.spend / elapsed) : 0;
  const projectedSpend = round2(actual.spend + dailyRate * remaining);
  const pacePct = expectedSpend > 0 ? Math.round((actual.spend / expectedSpend) * 1000) / 10 : null;

  let status: PacingStatus;
  if (l.budget <= 0) status = "no_budget";
  else if (elapsed === 0) status = "not_started";
  else if (remaining === 0) status = actual.spend < l.budget * (1 - threshold / 100) ? "under" : actual.spend > l.budget * (1 + threshold / 100) ? "over" : "ended";
  else if (elapsed < PACING_MIN_DAYS) status = "too_early";
  else if (pacePct != null && pacePct < 100 - threshold) status = "under";
  else if (pacePct != null && pacePct > 100 + threshold) status = "over";
  else status = "on_track";

  const projectedLeads = elapsed > 0 ? Math.round(actual.leads + (actual.leads / elapsed) * remaining) : null;
  const projectedRevenue = elapsed > 0 ? round2(actual.revenue + (actual.revenue / elapsed) * remaining) : null;
  const leadsExpected = l.plannedLeads != null ? l.plannedLeads * share : null;
  const leadsPacePct = leadsExpected && leadsExpected > 0 ? Math.round((actual.leads / leadsExpected) * 1000) / 10 : null;
  const revenueExpected = l.plannedRevenue != null ? l.plannedRevenue * share : null;
  const revenuePace = revenueExpected && revenueExpected > 0 ? (actual.revenue / revenueExpected) * 100 : null;
  const judged = elapsed >= PACING_MIN_DAYS;
  const resultsBehind = judged && ((leadsPacePct != null && leadsPacePct < 100 - threshold) || (revenuePace != null && revenuePace < 100 - threshold));

  return {
    id: l.id,
    label: l.label,
    platform: l.platform,
    budget: l.budget,
    flight: { ...flight, elapsed, remaining },
    actual: { spend: round2(actual.spend), leads: actual.leads, revenue: round2(actual.revenue) },
    expectedSpend,
    pacePct,
    projectedSpend,
    dailyNeeded: remaining > 0 ? round2(Math.max(0, l.budget - actual.spend) / remaining) : null,
    dailyRate,
    status,
    plannedLeads: l.plannedLeads,
    projectedLeads,
    leadsPacePct,
    plannedRevenue: l.plannedRevenue,
    projectedRevenue,
    cpl: actual.leads > 0 ? round2(actual.spend / actual.leads) : null,
    plannedCpl: l.plannedCpl,
    roas: actual.spend > 0 && actual.revenue > 0 ? round2(actual.revenue / actual.spend) : null,
    plannedRoas: l.plannedRoas,
    resultsBehind,
    campaignIds,
  };
}

/** The whole plan as one line (the month as its flight; expected spend is the sum of the lines'). */
export function totalPacing(lines: LinePacing[], month: string, asOf: string, threshold: number): LinePacing {
  const actual = lines.reduce<PacingActuals>((s, l) => ({ spend: s.spend + l.actual.spend, leads: s.leads + l.actual.leads, revenue: s.revenue + l.actual.revenue }), { spend: 0, leads: 0, revenue: 0 });
  const t = planTotals(lines.map((l) => ({ id: l.id, platform: l.platform, label: l.label, objective: "OTHER", campaignIds: [], budget: l.budget, plannedLeads: l.plannedLeads, plannedCpl: null, plannedRevenue: l.plannedRevenue, plannedRoas: null, flightStart: null, flightEnd: null, notes: null })));
  const whole = linePacing(
    { id: "total", platform: null, label: "Whole plan", objective: "OTHER", campaignIds: [], budget: t.budget, plannedLeads: t.plannedLeads, plannedCpl: null, plannedRevenue: t.plannedRevenue, plannedRoas: null, flightStart: null, flightEnd: null, notes: null },
    month,
    asOf,
    actual,
    threshold,
    [],
  );
  // Lines with short flights expect their spend sooner; the sum of the lines' expectations is fairer than an even month.
  const expectedSpend = round2(lines.reduce((s, l) => s + l.expectedSpend, 0));
  const pacePct = expectedSpend > 0 ? Math.round((actual.spend / expectedSpend) * 1000) / 10 : null;
  const projectedSpend = round2(lines.reduce((s, l) => s + l.projectedSpend, 0));
  let status = whole.status;
  if (status === "on_track" || status === "under" || status === "over") status = pacePct == null ? "on_track" : pacePct < 100 - threshold ? "under" : pacePct > 100 + threshold ? "over" : "on_track";
  return { ...whole, expectedSpend, pacePct, projectedSpend, status, plannedCpl: t.plannedCpl, plannedRoas: t.plannedRoas };
}

/** Lines that are off plan (spend under/over, or results behind): what pacing alerts are about. */
export const offPace = (lines: LinePacing[]) => lines.filter((l) => l.status === "under" || l.status === "over" || l.resultsBehind);

/** One short line per off-pace line, for the alert ("Meta – Leads: under-pacing, 62% of plan; ₹1,450/day needed"). */
export function pacingAlertLine(l: LinePacing, fmt: (n: number) => string): string {
  const parts: string[] = [];
  if (l.status === "under" || l.status === "over") parts.push(`${PACING_STATUS_LABEL[l.status].toLowerCase()}, ${l.pacePct ?? 0}% of the expected spend`);
  if (l.resultsBehind) parts.push(l.leadsPacePct != null ? `leads at ${l.leadsPacePct}% of plan` : "results behind plan");
  if (l.dailyNeeded != null && l.status !== "ended") parts.push(`${fmt(l.dailyNeeded)}/day needed to land on ${fmt(l.budget)}`);
  return `${l.label}: ${parts.join("; ")}`;
}

/**
 * Which campaigns count for each line: its own picks, else the platform's campaigns no other line picked
 * (given to the first line of that platform without picks). Returns line id → campaign ids, and notes.
 */
export function assignCampaigns(lines: MediaPlanLine[], campaigns: { id: string; platform: Platform }[]): { byLine: Map<string, string[]>; warnings: string[] } {
  const claimed = new Set(lines.flatMap((l) => l.campaignIds));
  const byLine = new Map<string, string[]>();
  const warnings: string[] = [];
  const platformTaken = new Set<Platform>();
  for (const l of lines) {
    if (l.campaignIds.length) {
      byLine.set(l.id, [...new Set(l.campaignIds)]);
      continue;
    }
    if (!l.platform) {
      byLine.set(l.id, []);
      continue;
    }
    if (platformTaken.has(l.platform)) {
      byLine.set(l.id, []);
      warnings.push(`“${l.label}” shares its platform with another line without picked campaigns; pick its campaigns so its spend is counted.`);
      continue;
    }
    platformTaken.add(l.platform);
    byLine.set(
      l.id,
      campaigns.filter((c) => c.platform === l.platform && !claimed.has(c.id)).map((c) => c.id),
    );
  }
  return { byLine, warnings };
}

// ───────── DTOs ─────────

export interface MediaPlanVersionDTO {
  version: number;
  notes: string | null;
  budget: number;
  lines: number;
  createdBy: string | null;
  createdAt: string;
}

export interface MediaPlanDTO {
  id: string;
  month: string;
  version: number;
  lines: MediaPlanLine[];
  notes: string | null;
  totals: PlanTotals;
  sharedAt: string | null;
  approval: { id: string; status: string; version: number } | null;
  alertsEnabled: boolean;
  alertThreshold: number;
  updatedAt: string;
  updatedBy: string | null;
  versions: MediaPlanVersionDTO[];
}

/** One day of the pacing graph: the plan's cumulative spend and, for days already counted, the actual one. */
export interface PacingPoint {
  date: string;
  planned: number;
  actual: number | null;
}

/**
 * Planned vs actual cumulative spend for every day of the month. Planned spreads each line's budget evenly over
 * its dates (the same pace `linePacing` judges against); actual is the running total of `dailySpend` up to `asOf`.
 */
export function pacingSeries(lines: MediaPlanLine[], month: string, asOf: string, dailySpend: Map<string, number>): PacingPoint[] {
  const flights = lines.map((l) => {
    const n = normalizeLine(l);
    return { budget: n.budget, ...flightOf(n, month) };
  });
  const points: PacingPoint[] = [];
  let running = 0;
  for (let d = 1; d <= monthDays(month); d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    let planned = 0;
    for (const f of flights) {
      if (f.days <= 0 || f.budget <= 0) continue;
      const elapsed = date < f.from ? 0 : Math.min(f.days, flightDaysBetween(f.from, date));
      planned += (f.budget * elapsed) / f.days;
    }
    let actual: number | null = null;
    if (date <= asOf) {
      running += dailySpend.get(date) ?? 0;
      actual = Math.round(running * 100) / 100;
    }
    points.push({ date, planned: Math.round(planned * 100) / 100, actual });
  }
  return points;
}

export interface MediaPlanPacingDTO {
  month: string;
  /** Last full day counted (yesterday in the workspace's time zone, or the month's last day) */
  asOf: string;
  currency: string;
  daysInMonth: number;
  lines: LinePacing[];
  total: LinePacing;
  /** Daily planned vs actual cumulative spend, for the graph */
  series: PacingPoint[];
  /** Spend and leads of campaigns no line counts */
  unplanned: PacingActuals;
  warnings: string[];
  /** This month's workspace goals and how the plan lines up with them */
  goals: GoalProgressDTO | null;
  goalsMismatch: string[];
}

export interface MediaPlanResponse {
  month: string;
  currency: string;
  plan: MediaPlanDTO | null;
  /** Months with a plan, newest first */
  months: string[];
  /** Campaigns to pick for lines */
  campaigns: { id: string; name: string; platform: Platform; status: string }[];
  portalReady: boolean;
}

/** What the client sees in the portal. */
export interface PortalMediaPlanDTO {
  month: string;
  currency: string;
  version: number;
  notes: string | null;
  lines: { label: string; platform: Platform | null; objective: MediaObjective; budget: number; plannedLeads: number | null; plannedCpl: number | null; plannedRoas: number | null; flight: { from: string; to: string }; spent: number; pacePct: number | null; status: PacingStatus }[];
  totals: PlanTotals & { spent: number; pacePct: number | null };
  asOf: string;
}
