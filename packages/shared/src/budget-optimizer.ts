/**
 * Budget optimizer: once a day, work out where the next rupee does the most good and move daily budget
 * from the campaigns where it does the least, inside the limits the team sets.
 *
 * For each campaign, the daily spend and what it brought (qualified leads, won leads or won value, from
 * Lead ROI) over the lookback are fitted to a diminishing-returns curve  results = a · spend^b  (0 < b ≤ 1),
 * with recent days weighted more. The slope of that curve at today's budget is the campaign's marginal
 * return. Budget is then shared so every campaign ends at the same marginal return (or at its limit).
 *
 * Pure functions, no I/O.
 */
import { z } from "zod";
import { PLATFORMS, type Platform } from "./platforms";

export const BUDGET_GOALS = ["qualified", "won", "roas"] as const;
export type BudgetGoal = (typeof BUDGET_GOALS)[number];

export const BUDGET_GOAL_INFO: Record<BudgetGoal, { label: string; result: string; explain: string }> = {
  qualified: { label: "Cost per qualified lead", result: "qualified leads", explain: "Moves money to campaigns that bring qualified (or won) leads for less." },
  won: { label: "Cost per won lead", result: "won leads", explain: "Moves money to campaigns whose leads turn into customers for less." },
  roas: { label: "Won-value ROAS", result: "won value", explain: "Moves money to campaigns whose won leads bring the most money back per rupee spent." },
};

/** The curve's bend when the data can't tell (a campaign whose budget barely changed): a moderate diminishing return. */
export const PRIOR_CURVE_EXPONENT = 0.7;
export const PROPOSAL_REPORT_DAYS = 7;

export const budgetOptimizerSettingsSchema = z
  .object({
    goal: z.enum(BUDGET_GOALS).default("qualified"),
    /** Days of history to learn from. */
    lookbackDays: z.number().int().min(14, "Use at least 14 days").max(90).default(28),
    /** A day this many days older counts half as much. */
    halfLifeDays: z.number().int().min(3).max(60).default(7),
    /** fixed: the total daily budget stays the same. capped: it may go up or down, never above `totalCap`. */
    totalMode: z.enum(["fixed", "capped"]).default("fixed"),
    /** Most the campaigns may spend per day together (workspace currency), for "capped". */
    totalCap: z.number().positive().nullable().default(null),
    /** For "capped": only add money while the next rupee still beats this (cost per result, or ROAS for the ROAS goal). */
    target: z.number().positive().nullable().default(null),
    /** Largest change to one campaign's budget in one day, in percent. */
    maxChangePct: z.number().min(1).max(50).default(20),
    /** No campaign is cut below this daily budget (workspace currency). */
    minBudget: z.number().min(0).default(0),
    excludedCampaignIds: z.array(z.string()).max(500).default([]),
    /** Empty = every platform. */
    platforms: z.array(z.enum(PLATFORMS)).default([]),
    /** Leave campaigns alone that were edited (or started) in the last N days, so the platform can finish learning. */
    learningDays: z.number().int().min(0).max(30).default(3),
    /** A campaign needs at least this much spend (workspace currency) and this many results in the lookback to be judged. */
    minSpend: z.number().min(0).default(1000),
    minResults: z.number().int().min(1).max(1000).default(5),
    /** …and spend on at least this many days. */
    minDays: z.number().int().min(3).max(60).default(7),
  })
  .refine((s) => s.totalMode !== "capped" || s.totalCap != null, { path: ["totalCap"], message: "Enter the most the campaigns may spend per day" });
export type BudgetOptimizerSettings = z.infer<typeof budgetOptimizerSettingsSchema>;

export const budgetOptimizerSchema = z.object({
  name: z.string().trim().min(2, "Name the optimizer").max(120),
  isActive: z.boolean().default(true),
  /** Apply the moves without asking. Off by default: every move waits for a person's approval. */
  autoApply: z.boolean().default(false),
  settings: budgetOptimizerSettingsSchema,
});
export type BudgetOptimizerInput = z.infer<typeof budgetOptimizerSchema>;

// ───────── Curve fitting ─────────

export interface DayPoint {
  /** Days before today (0 = today). */
  age: number;
  spend: number;
  results: number;
}

/** Weight of a day `age` days old: halves every `halfLife` days. */
export const recencyWeight = (age: number, halfLife: number) => 2 ** (-Math.max(0, age) / Math.max(1e-9, halfLife));

export interface ResponseCurve {
  a: number;
  b: number;
  /** True when the bend came from this campaign's own data rather than the default. */
  fromData: boolean;
}

/**
 * Fits results = a·spend^b to the days with spend, recent days weighted more. b is searched on a grid in
 * [0.2, 1]; when spend hardly varied (coefficient of variation under 0.3) the bend is pulled toward the
 * default, all the way when it never varied. `a` then matches the weighted results at the spend seen.
 */
export function fitResponseCurve(points: readonly DayPoint[], halfLife: number): ResponseCurve | null {
  const pts = points.filter((p) => p.spend > 0).map((p) => ({ x: p.spend, r: Math.max(0, p.results), w: recencyWeight(p.age, halfLife) }));
  if (!pts.length) return null;
  const sw = pts.reduce((s, p) => s + p.w, 0);
  const mean = pts.reduce((s, p) => s + p.w * p.x, 0) / sw;
  const sd = Math.sqrt(pts.reduce((s, p) => s + p.w * (p.x - mean) ** 2, 0) / sw);
  const cv = mean > 0 ? sd / mean : 0;
  const levelFor = (b: number) => {
    const den = pts.reduce((s, p) => s + p.w * p.x ** b, 0);
    return den > 0 ? pts.reduce((s, p) => s + p.w * p.r, 0) / den : 0;
  };
  let bestB = PRIOR_CURVE_EXPONENT;
  let bestErr = Infinity;
  for (let i = 20; i <= 100; i++) {
    const b = i / 100;
    const num = pts.reduce((s, p) => s + p.w * p.r * p.x ** b, 0);
    const den = pts.reduce((s, p) => s + p.w * p.x ** (2 * b), 0);
    const a = den > 0 ? num / den : 0;
    const err = pts.reduce((s, p) => s + p.w * (p.r - a * p.x ** b) ** 2, 0);
    if (err < bestErr - 1e-12) {
      bestErr = err;
      bestB = b;
    }
  }
  const trust = Math.min(1, cv / 0.3);
  const b = Math.round((trust * bestB + (1 - trust) * PRIOR_CURVE_EXPONENT) * 1000) / 1000;
  return { a: levelFor(b), b, fromData: trust >= 0.5 };
}

/** Results per extra unit of spend at `spend` (the slope of the curve). */
export const marginalReturn = (c: ResponseCurve, spend: number) => (spend > 0 ? c.a * c.b * spend ** (c.b - 1) : Infinity);
export const expectedResults = (c: ResponseCurve, spend: number) => (spend > 0 ? c.a * spend ** c.b : 0);

// ───────── Allocation ─────────

export interface AllocationItem {
  id: string;
  current: number;
  lo: number;
  hi: number;
  /** Null = leave at `current`. */
  curve: ResponseCurve | null;
}

/** Spend for one campaign where its slope equals `lambda`, kept inside its limits. */
function spendAt(item: AllocationItem, lambda: number): number {
  const c = item.curve!;
  if (c.a <= 0) return item.lo;
  const b = Math.min(c.b, 0.999);
  const x = (lambda / (c.a * b)) ** (1 / (b - 1));
  return Math.min(item.hi, Math.max(item.lo, Number.isFinite(x) ? x : item.hi));
}

/**
 * Shares `total` across the movable items so they all end at the same marginal return (or at a limit),
 * which gives the most results for that total. Items without a curve keep their budget. `total` is the
 * money for the movable items only.
 */
export function allocateBudget(items: readonly AllocationItem[], total: number): Map<string, number> {
  const out = new Map(items.map((i) => [i.id, i.current]));
  const movable = items.filter((i) => i.curve);
  if (!movable.length) return out;
  const lo = movable.reduce((s, i) => s + i.lo, 0);
  const hi = movable.reduce((s, i) => s + i.hi, 0);
  if (total <= lo) {
    for (const i of movable) out.set(i.id, i.lo);
    return out;
  }
  if (total >= hi) {
    for (const i of movable) out.set(i.id, i.hi);
    return out;
  }
  // Σ spendAt(λ) falls as λ grows; bisect on log λ.
  let a = -60;
  let b = 60;
  for (let it = 0; it < 200; it++) {
    const mid = (a + b) / 2;
    const s = movable.reduce((acc, i) => acc + spendAt(i, Math.exp(mid)), 0);
    if (s > total) a = mid;
    else b = mid;
  }
  const lambda = Math.exp((a + b) / 2);
  for (const i of movable) out.set(i.id, spendAt(i, lambda));
  return out;
}

/** Spend per movable item at one marginal return (the "capped" mode: add money while the next unit beats a target). */
export function allocateAtMarginal(items: readonly AllocationItem[], lambda: number): Map<string, number> {
  const out = new Map(items.map((i) => [i.id, i.current]));
  for (const i of items) if (i.curve) out.set(i.id, spendAt(i, lambda));
  return out;
}

// ───────── The daily plan ─────────

export type CampaignVerdict = "move" | "keep" | "excluded" | "platform_excluded" | "learning" | "not_enough_data" | "no_daily_budget" | "paused";

export interface PlanCampaignInput {
  id: string;
  name: string;
  platform: Platform;
  /** Today's daily budget in the workspace currency, or null when the budget sits on ad sets. */
  budget: number | null;
  active: boolean;
  /** Edited or started within the learning window. */
  inLearning: boolean;
  days: DayPoint[];
}

export interface PlanCampaign {
  id: string;
  name: string;
  platform: Platform;
  verdict: CampaignVerdict;
  /** Plain reason for the verdict or the move. */
  why: string;
  budget: number | null;
  proposed: number | null;
  /** Percent change (rounded to 2 decimals); 0 when unchanged. */
  changePct: number;
  spend: number;
  results: number;
  /** Recent-weighted cost per result (CPA goals) or return per rupee (ROAS goal). */
  efficiency: number | null;
  /** Cost of the next result (CPA goals) or return on the next rupee (ROAS goal), at today's budget and after the move. */
  marginalNow: number | null;
  marginalAfter: number | null;
  /** Recent half of the lookback vs the older half: +0.2 = efficiency 20% better lately. */
  trend: number | null;
  curve: ResponseCurve | null;
}

export interface BudgetPlan {
  campaigns: PlanCampaign[];
  totalBefore: number;
  totalAfter: number;
  /** Results per day the curves expect at the old and new budgets (movable campaigns only). */
  expectedBefore: number;
  expectedAfter: number;
  moves: number;
  /** One sentence for the top of the proposal. */
  summary: string;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const isCostGoal = (g: BudgetGoal) => g !== "roas";

/** Efficiency in the goal's own terms: cost per result for lead goals, value per rupee for ROAS. Higher-is-better as a number in `score`. */
function efficiencyOf(goal: BudgetGoal, spend: number, results: number) {
  if (isCostGoal(goal)) return results > 0 ? spend / results : null;
  return spend > 0 ? results / spend : null;
}
/** The slope turned into the goal's terms: cost of one more result, or return on one more rupee. */
const marginalInGoal = (goal: BudgetGoal, slope: number) => (isCostGoal(goal) ? (slope > 0 ? 1 / slope : null) : slope);

/** Builds the plan for one day. Settings in workspace currency; inputs already converted to it. */
export function planReallocation(settings: BudgetOptimizerSettings, input: readonly PlanCampaignInput[], fmtMoney: (v: number) => string = (v) => v.toFixed(0)): BudgetPlan {
  const goal = settings.goal;
  const resultWord = BUDGET_GOAL_INFO[goal].result;
  const excluded = new Set(settings.excludedCampaignIds);
  const half = Math.floor(settings.lookbackDays / 2);

  const items: AllocationItem[] = [];
  const rows: PlanCampaign[] = input.map((c) => {
    const days = c.days.filter((d) => d.age < settings.lookbackDays);
    const spend = days.reduce((s, d) => s + d.spend, 0);
    const results = days.reduce((s, d) => s + d.results, 0);
    const w = days.map((d) => recencyWeight(d.age, settings.halfLifeDays));
    const wSpend = days.reduce((s, d, i) => s + w[i]! * d.spend, 0);
    const wResults = days.reduce((s, d, i) => s + w[i]! * d.results, 0);
    const efficiency = efficiencyOf(goal, wSpend, wResults);
    const recent = days.filter((d) => d.age < half);
    const older = days.filter((d) => d.age >= half);
    const effOf = (ds: DayPoint[]) => efficiencyOf(goal, ds.reduce((s, d) => s + d.spend, 0), ds.reduce((s, d) => s + d.results, 0));
    const eRecent = effOf(recent);
    const eOlder = effOf(older);
    const trend = eRecent != null && eOlder != null && eOlder > 0 ? (isCostGoal(goal) ? eOlder / eRecent - 1 : eRecent / eOlder - 1) : null;
    const spendDays = days.filter((d) => d.spend > 0).length;
    const row: PlanCampaign = {
      id: c.id,
      name: c.name,
      platform: c.platform,
      verdict: "keep",
      why: "",
      budget: c.budget,
      proposed: c.budget,
      changePct: 0,
      spend: round2(spend),
      results: round2(results),
      efficiency: efficiency == null ? null : round2(efficiency),
      marginalNow: null,
      marginalAfter: null,
      trend: trend == null ? null : round2(trend),
      curve: null,
    };
    if (excluded.has(c.id)) return { ...row, verdict: "excluded", why: "You left this campaign out." };
    if (settings.platforms.length && !settings.platforms.includes(c.platform)) return { ...row, verdict: "platform_excluded", why: "Its platform isn't one the optimizer may change." };
    if (!c.active) return { ...row, verdict: "paused", why: "The campaign isn't running." };
    if (c.budget == null || c.budget <= 0) return { ...row, verdict: "no_daily_budget", why: "Its budget is set on ad sets or as a lifetime budget, so there's no daily campaign budget to move." };
    if (c.inLearning) return { ...row, verdict: "learning", why: `Edited or started in the last ${settings.learningDays} days; left alone while the platform learns.` };
    if (spend < settings.minSpend || spendDays < settings.minDays || results < settings.minResults) {
      const need = [
        spend < settings.minSpend ? `${fmtMoney(settings.minSpend)} spend (has ${fmtMoney(spend)})` : null,
        spendDays < settings.minDays ? `${settings.minDays} days with spend (has ${spendDays})` : null,
        results < settings.minResults ? `${settings.minResults} ${isCostGoal(goal) ? resultWord : "won leads with a value"} (has ${round2(results)})` : null,
      ].filter(Boolean);
      return { ...row, verdict: "not_enough_data", why: `Not enough data to judge yet: needs ${need.join(", ")}.` };
    }
    const curve = fitResponseCurve(days, settings.halfLifeDays);
    if (!curve || curve.a <= 0) return { ...row, verdict: "not_enough_data", why: "Not enough data to judge yet." };
    const pct = settings.maxChangePct / 100;
    const lo = Math.min(c.budget, Math.max(settings.minBudget, c.budget * (1 - pct)));
    const hi = Math.max(c.budget * (1 + pct), lo);
    items.push({ id: c.id, current: c.budget, lo, hi, curve });
    return { ...row, curve, marginalNow: marginalOrNull(goal, curve, c.budget) };
  });

  const movableTotal = items.reduce((s, i) => s + i.current, 0);
  let target = new Map<string, number>();
  if (items.length >= 2 || (settings.totalMode === "capped" && items.length >= 1)) {
    if (settings.totalMode === "fixed") {
      target = allocateBudget(items, movableTotal);
    } else {
      const fixedOthers = input.filter((c) => !items.some((i) => i.id === c.id) && c.active && c.budget).reduce((s, c) => s + (c.budget ?? 0), 0);
      const room = Math.max(0, (settings.totalCap ?? Infinity) - fixedOthers);
      if (settings.target != null) {
        // Cost goals: the next result must cost at most the target → slope ≥ 1/target. ROAS: slope ≥ target.
        const lambda = isCostGoal(goal) ? 1 / settings.target : settings.target;
        target = allocateAtMarginal(items, lambda);
        const want = items.reduce((s, i) => s + target.get(i.id)!, 0);
        if (want > room) target = allocateBudget(items, room);
      } else {
        target = allocateBudget(items, Math.min(movableTotal, room));
      }
    }
  }

  // Round to whole percent steps of 0.01 and drop moves too small to bother the platform with.
  const proposed = new Map<string, number>();
  for (const i of items) {
    const t = target.get(i.id) ?? i.current;
    const pct = round2(((t - i.current) / i.current) * 100);
    if (Math.abs(pct) < 1 || Math.abs(t - i.current) < 1) proposed.set(i.id, i.current);
    else proposed.set(i.id, round2(i.current * (1 + pct / 100)));
  }
  // A fixed total must not grow through rounding: trim the largest increases.
  if (settings.totalMode === "fixed") {
    let over = round2([...proposed.values()].reduce((s, v) => s + v, 0) - movableTotal);
    const ups = items.filter((i) => proposed.get(i.id)! > i.current).sort((x, y) => proposed.get(y.id)! - y.current - (proposed.get(x.id)! - x.current));
    for (const i of ups) {
      if (over <= 0) break;
      const cut = Math.min(over, proposed.get(i.id)! - i.current);
      proposed.set(i.id, round2(proposed.get(i.id)! - cut));
      over = round2(over - cut);
    }
  }

  let moves = 0;
  let expectedBefore = 0;
  let expectedAfter = 0;
  const avgEff = (() => {
    const movable = rows.filter((r) => items.some((i) => i.id === r.id));
    const s = movable.reduce((a, r) => a + r.spend, 0);
    const res = movable.reduce((a, r) => a + r.results, 0);
    return efficiencyOf(goal, s, res);
  })();
  for (const r of rows) {
    const item = items.find((i) => i.id === r.id);
    if (!item) continue;
    const next = proposed.get(r.id)!;
    expectedBefore += expectedResults(item.curve!, item.current);
    expectedAfter += expectedResults(item.curve!, next);
    r.proposed = next;
    r.changePct = round2(((next - item.current) / item.current) * 100);
    r.marginalAfter = marginalOrNull(goal, item.curve!, next);
    const effText = r.efficiency == null ? "no results" : isCostGoal(goal) ? `${fmtMoney(r.efficiency)} per ${resultWord.replace(/s$/, "")}` : `${r.efficiency.toFixed(2)}× back`;
    const avgText = avgEff == null ? "" : isCostGoal(goal) ? ` (average ${fmtMoney(avgEff)})` : ` (average ${avgEff.toFixed(2)}×)`;
    const trendText = r.trend == null || Math.abs(r.trend) < 0.1 ? "" : r.trend > 0 ? ", improving lately" : ", getting worse lately";
    if (r.changePct === 0) {
      r.verdict = "keep";
      r.why = `Already about right: ${effText}${avgText}${trendText}.`;
    } else {
      moves++;
      r.verdict = "move";
      const at = item.hi <= next + 0.01 || item.lo >= next - 0.01 ? ` (limited to ${settings.maxChangePct}% a day)` : "";
      r.why =
        r.changePct > 0
          ? `More budget: ${effText}${avgText}${trendText}; the next ${fmtMoney(100)} here is expected to do more than elsewhere${at}.`
          : `Less budget: ${effText}${avgText}${trendText}; extra spend here brings less back${at}.`;
    }
  }

  const totalBefore = round2(input.filter((c) => c.active && c.budget).reduce((s, c) => s + (c.budget ?? 0), 0));
  const totalAfter = round2(totalBefore + rows.reduce((s, r) => s + (r.verdict === "move" ? (r.proposed ?? 0) - (r.budget ?? 0) : 0), 0));
  const gain = expectedAfter - expectedBefore;
  const unit = isCostGoal(goal) ? resultWord : `${resultWord} a day`;
  const summary = !items.length
    ? "No campaign can be moved today: see the reason next to each."
    : !moves
      ? "Budgets are already close to the best split within your limits. Nothing to change today."
      : isCostGoal(goal)
        ? `Move budget between ${moves} campaign${moves === 1 ? "" : "s"}: about ${round2(gain).toLocaleString("en-IN", { maximumFractionDigits: 1 })} more ${unit} a day expected for ${totalAfter === totalBefore ? "the same" : fmtMoney(totalAfter) + " instead of " + fmtMoney(totalBefore) + " in"} daily budget.`
        : `Move budget between ${moves} campaign${moves === 1 ? "" : "s"}: about ${fmtMoney(gain)} more won value a day expected for ${totalAfter === totalBefore ? "the same" : fmtMoney(totalAfter) + " instead of " + fmtMoney(totalBefore) + " in"} daily budget.`;

  return { campaigns: rows, totalBefore, totalAfter, expectedBefore: round2(expectedBefore), expectedAfter: round2(expectedAfter), moves, summary };
}

function marginalOrNull(goal: BudgetGoal, curve: ResponseCurve, spend: number) {
  const m = marginalInGoal(goal, marginalReturn(curve, spend));
  return m == null || !Number.isFinite(m) ? null : round2(m);
}

// ───────── Balanced pairs ─────────

/** Money moved from one campaign to another (workspace currency per day). A null side: an unfunded increase or an unspent cut. */
export interface BudgetTransfer {
  fromId: string | null;
  toId: string | null;
  amount: number;
}

/**
 * Splits a plan's budget changes into transfers: each increase is linked to the cuts that fund it, biggest
 * first. Approving a transfer applies its cut and its increase together, so approving only some of them never
 * changes the total. With a fixed total every increase is fully funded; a cut left over (or, in "capped" mode,
 * an increase the cap allows without a cut) becomes a one-sided transfer that only lowers (or stays within) the total.
 * `delta` is in one currency (the workspace's); changes under one cent are ignored.
 */
export function pairBudgetMoves(changes: readonly { id: string; delta: number }[]): BudgetTransfer[] {
  const cuts = changes.filter((c) => c.delta <= -0.01).map((c) => ({ id: c.id, left: round2(-c.delta) })).sort((a, b) => b.left - a.left || a.id.localeCompare(b.id));
  const ups = changes.filter((c) => c.delta >= 0.01).map((c) => ({ id: c.id, left: round2(c.delta) })).sort((a, b) => b.left - a.left || a.id.localeCompare(b.id));
  const out: BudgetTransfer[] = [];
  let i = 0;
  let j = 0;
  while (i < cuts.length && j < ups.length) {
    const amount = round2(Math.min(cuts[i]!.left, ups[j]!.left));
    if (amount >= 0.01) out.push({ fromId: cuts[i]!.id, toId: ups[j]!.id, amount });
    cuts[i]!.left = round2(cuts[i]!.left - amount);
    ups[j]!.left = round2(ups[j]!.left - amount);
    if (cuts[i]!.left < 0.01) i++;
    if (ups[j]!.left < 0.01) j++;
  }
  for (; i < cuts.length; i++) if (cuts[i]!.left >= 0.01) out.push({ fromId: cuts[i]!.id, toId: null, amount: cuts[i]!.left });
  for (; j < ups.length; j++) if (ups[j]!.left >= 0.01) out.push({ fromId: null, toId: ups[j]!.id, amount: ups[j]!.left });
  return out;
}

/**
 * Splits one campaign's change (`total`, in its own account currency) over its transfers in proportion to
 * their workspace-currency amounts, to the cent, so the parts add up exactly to the change.
 */
export function splitAmount(total: number, shares: readonly number[]): number[] {
  const sum = shares.reduce((a, b) => a + b, 0);
  if (sum <= 0) return shares.map(() => 0);
  const parts = shares.map((x) => round2((total * x) / sum));
  if (parts.length) parts[parts.length - 1] = round2(total - parts.slice(0, -1).reduce((a, b) => a + b, 0));
  return parts;
}

// ───────── Before / after ─────────

export interface WindowTotals {
  spend: number;
  results: number;
}

/** Plain before/after of one window pair, in the goal's terms. */
export function compareWindows(goal: BudgetGoal, before: WindowTotals, after: WindowTotals) {
  const eb = efficiencyOf(goal, before.spend, before.results);
  const ea = efficiencyOf(goal, after.spend, after.results);
  const better = eb == null || ea == null ? null : isCostGoal(goal) ? ea < eb : ea > eb;
  const changePct = eb == null || ea == null || eb === 0 ? null : round2(((ea - eb) / eb) * 100);
  return { before: { ...before, efficiency: eb == null ? null : round2(eb) }, after: { ...after, efficiency: ea == null ? null : round2(ea) }, better, changePct };
}

// ───────── DTOs ─────────

export type BudgetProposalStatus = "PENDING" | "APPLIED" | "PARTIAL" | "DISMISSED" | "EXPIRED" | "FAILED" | "NO_CHANGE";

export interface BudgetMoveDTO {
  campaignId: string;
  campaignName: string;
  platform: Platform;
  /** Daily budget in the ad account's currency. */
  from: number;
  to: number;
  currency: string;
  changePct: number;
  why: string;
  suggestionId: string | null;
  /** partial: some of its balanced pairs were applied, the others dismissed, failed or expired. */
  status: "pending" | "applied" | "partial" | "dismissed" | "failed" | "expired";
  error: string | null;
}

/** One side of a balanced pair: a campaign's cut or increase, in its ad account's currency. */
export interface BudgetPairSideDTO {
  campaignId: string;
  campaignName: string;
  platform: Platform;
  amount: number;
  currency: string;
  suggestionId: string;
}

/** A balanced move: the cut and the increase it funds, approved or dismissed together. */
export interface BudgetPairDTO {
  key: string;
  /** Per day, in the proposal's (workspace) currency. */
  amount: number;
  /** Null: an increase the "capped" total allows without a cut. */
  from: BudgetPairSideDTO | null;
  /** Null: a cut nothing needs (it only lowers the total). */
  to: BudgetPairSideDTO | null;
  status: "pending" | "applied" | "dismissed" | "failed" | "expired";
  error: string | null;
}

export interface BudgetReportRowDTO {
  campaignId: string;
  campaignName: string;
  changePct: number;
  before: { spend: number; results: number; efficiency: number | null };
  after: { spend: number; results: number; efficiency: number | null };
  better: boolean | null;
}

export interface BudgetReportDTO {
  days: number;
  /** Workspace currency. */
  currency: string;
  goal: BudgetGoal;
  rows: BudgetReportRowDTO[];
  total: { before: { spend: number; results: number; efficiency: number | null }; after: { spend: number; results: number; efficiency: number | null }; better: boolean | null; changePct: number | null };
  verdict: string;
  createdAt: string;
}

export interface BudgetProposalDTO {
  id: string;
  optimizerId: string;
  status: BudgetProposalStatus;
  mode: "ask" | "auto";
  goal: BudgetGoal;
  currency: string;
  summary: string;
  totalBefore: number;
  totalAfter: number;
  expectedBefore: number;
  expectedAfter: number;
  moves: BudgetMoveDTO[];
  /** "Ask first" proposals: the moves as balanced pairs, each approved as one. Empty for older proposals and auto mode. */
  pairs: BudgetPairDTO[];
  campaigns: Omit<PlanCampaign, "curve">[];
  createdAt: string;
  appliedAt: string | null;
  reportDueAt: string | null;
  report: BudgetReportDTO | null;
}

export interface BudgetOptimizerDTO {
  id: string;
  name: string;
  isActive: boolean;
  autoApply: boolean;
  settings: BudgetOptimizerSettings;
  lastRunAt: string | null;
  nextRunAt: string | null;
  createdAt: string;
  latest: BudgetProposalDTO | null;
}
