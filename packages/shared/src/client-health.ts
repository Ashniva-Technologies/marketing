/**
 * Client health: one 0–100 score per client (workspace) with the reasons behind it, computed daily from signals the
 * app already has (results against goals and the period before, spend pacing, how quickly the client responds, overdue
 * invoices, feedback scores, overdue tasks, unfinished onboarding, broken ad platform connections).
 *
 * The weights and the way each signal becomes a 0–1 part score live here, in one place, so the agency can see exactly
 * why a client is "At risk". A signal that doesn't apply (no goals, no invoices, no feedback yet) is left out and the
 * other weights scale up to fill its share.
 *
 * Also the client feedback (NPS) survey: schedule, the 0–10 scale and NPS arithmetic.
 */
import { z } from "zod";

// ───────── Health score ─────────

export const HEALTH_COMPONENTS = [
  { key: "results", label: "Results", weight: 25, description: "Leads, cost per lead and ROAS against the month's goals and the 30 days before." },
  { key: "pacing", label: "Spend pacing", weight: 10, description: "Month-to-date spend against where the monthly budget should be by today." },
  { key: "responsiveness", label: "Client responsiveness", weight: 15, description: "How long approvals wait, tasks waiting on the client, portal sign-ins and replies." },
  { key: "invoices", label: "Invoices", weight: 15, description: "Invoices past their due date and how late they are." },
  { key: "feedback", label: "Feedback (NPS)", weight: 15, description: "The client's latest 0–10 ratings (last 120 days)." },
  { key: "tasks", label: "Overdue tasks", weight: 5, description: "The agency's own open tasks for this client past their due date." },
  { key: "onboarding", label: "Onboarding", weight: 5, description: "An onboarding checklist still open after 14 days." },
  { key: "connections", label: "Connections and sync", weight: 10, description: "Ad platform logins that expired or failed, and accounts that stopped syncing." },
] as const;
export type HealthComponentKey = (typeof HEALTH_COMPONENTS)[number]["key"];
export const HEALTH_WEIGHTS: Record<HealthComponentKey, number> = Object.fromEntries(HEALTH_COMPONENTS.map((c) => [c.key, c.weight])) as Record<HealthComponentKey, number>;

export const HEALTH_LEVELS = [
  { key: "healthy", label: "Healthy", min: 70 },
  { key: "watch", label: "Watch", min: 45 },
  { key: "at_risk", label: "At risk", min: 0 },
] as const;
export type HealthLevel = (typeof HEALTH_LEVELS)[number]["key"];
export const healthLevelOf = (score: number): HealthLevel => HEALTH_LEVELS.find((l) => score >= l.min)?.key ?? "at_risk";
export const healthLevelLabel = (level: HealthLevel) => HEALTH_LEVELS.find((l) => l.key === level)?.label ?? level;
/** Worse = higher. */
export const healthLevelRank = (level: HealthLevel) => HEALTH_LEVELS.findIndex((l) => l.key === level);

/** An alert goes to the account owner when the level gets worse, or the score falls this much below the best of the last 7 days. */
export const HEALTH_DROP_ALERT_POINTS = 10;
/** And at most once in this many days for the same client (a worse level always alerts). */
export const HEALTH_ALERT_GAP_DAYS = 3;

/** Everything the score is computed from. Null fields are signals that don't apply. */
export interface HealthSignals {
  results: {
    /** Last 30 days against the 30 before */
    leads: number;
    leadsPrev: number;
    cpl: number | null;
    cplPrev: number | null;
    roas: number | null;
    roasPrev: number | null;
    spend: number;
    /** This month's goals: how many are on track out of those with a verdict */
    goalsOnTrack: number;
    goalsJudged: number;
  } | null;
  pacing: {
    /** Month-to-date spend against the expected spend by today (1 = on pace) */
    ratio: number;
  } | null;
  responsiveness: {
    /** Average days approvals decided in the last 60 days waited */
    avgApprovalWaitDays: number | null;
    /** Approvals waiting on the client past their due date (or older than 7 days without one) */
    approvalsOverdue: number;
    /** Tasks marked "Waiting on client" for more than 7 days */
    tasksWaitingOnClient: number;
    /** Client sign-ins to the portal in the last 30 days; null when the client has no live portal */
    portalLogins30d: number | null;
    /** Days since the client last commented, replied or answered anything; null when never */
    daysSinceClientActivity: number | null;
  } | null;
  invoices: {
    overdue: number;
    /** Days the oldest overdue invoice is past its due date */
    maxDaysOverdue: number;
  } | null;
  feedback: {
    /** Average 0–10 rating of the last 120 days */
    average: number;
    responses: number;
  } | null;
  tasks: { overdue: number };
  onboarding: { daysOpen: number } | null;
  connections: {
    /** Logins expired / in error, and accounts whose last sync failed */
    broken: number;
    /** Accounts not synced for more than 2 days */
    stale: number;
  } | null;
}

export interface HealthComponentResult {
  key: HealthComponentKey;
  label: string;
  weight: number;
  applicable: boolean;
  /** 0–100 part score; null when it doesn't apply */
  score: number | null;
  /** Points of the total score this part cost (0 when perfect) */
  pointsLost: number;
  /** One line about what was seen, e.g. "2 invoices overdue, the oldest by 34 days" */
  detail: string;
}

export interface HealthResult {
  score: number;
  level: HealthLevel;
  components: HealthComponentResult[];
  /** What pulls the score down, worst first (short sentences) */
  reasons: string[];
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 1 at `good` or better, 0 at `bad` or worse, straight line between (works both directions). */
export const healthScale = (v: number, good: number, bad: number) => clamp01((v - bad) / (good - bad));
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Each signal as a 0–1 part score and a line saying what was seen. Null = doesn't apply. */
export function componentScore(key: HealthComponentKey, s: HealthSignals): { score: number; detail: string } | null {
  switch (key) {
    case "results": {
      const r = s.results;
      if (!r || (r.spend <= 0 && r.leads === 0 && r.leadsPrev === 0)) return null;
      const notes: string[] = [];
      const trend: number[] = [];
      if (r.leadsPrev > 0) {
        const ch = (r.leads - r.leadsPrev) / r.leadsPrev;
        trend.push(healthScale(ch, 0, -0.5));
        notes.push(`leads ${pct(ch)}`);
      }
      if (r.cpl != null && r.cplPrev != null && r.cplPrev > 0) {
        const ch = (r.cpl - r.cplPrev) / r.cplPrev;
        trend.push(healthScale(ch, 0, 0.5));
        notes.push(`cost per lead ${pct(ch)}`);
      }
      if (r.roas != null && r.roasPrev != null && r.roasPrev > 0) {
        const ch = (r.roas - r.roasPrev) / r.roasPrev;
        trend.push(healthScale(ch, 0, -0.5));
        notes.push(`ROAS ${pct(ch)}`);
      }
      const goal = r.goalsJudged > 0 ? r.goalsOnTrack / r.goalsJudged : null;
      if (goal != null) notes.unshift(`${r.goalsOnTrack} of ${plural(r.goalsJudged, "goal")} on track`);
      const t = avg(trend);
      if (goal == null && t == null) {
        // Spending with nothing to compare against: no leads at all is a bad sign, anything else is neutral.
        if (r.spend > 0 && r.leads === 0 && r.leadsPrev === 0) return { score: 0.5, detail: "Spending, but no leads recorded in 60 days" };
        return null;
      }
      const score = goal != null && t != null ? goal * 0.6 + t * 0.4 : (goal ?? t)!;
      return { score, detail: `Last 30 days vs the 30 before: ${notes.join(", ")}` };
    }
    case "pacing": {
      const p = s.pacing;
      if (!p) return null;
      const off = Math.abs(p.ratio - 1);
      const score = off <= 0.1 ? 1 : healthScale(off, 0.1, 0.5);
      const where = p.ratio > 1.1 ? "ahead of" : p.ratio < 0.9 ? "behind" : "on";
      return { score, detail: `Spend is ${where} pace (${Math.round(p.ratio * 100)}% of where the budget should be today)` };
    }
    case "responsiveness": {
      const r = s.responsiveness;
      if (!r) return null;
      const parts: number[] = [];
      const notes: string[] = [];
      if (r.avgApprovalWaitDays != null) {
        parts.push(healthScale(r.avgApprovalWaitDays, 2, 10));
        notes.push(`approvals take ${Math.round(r.avgApprovalWaitDays * 10) / 10} days on average`);
      }
      if (r.approvalsOverdue > 0 || r.avgApprovalWaitDays != null) {
        parts.push(healthScale(r.approvalsOverdue, 0, 3));
        if (r.approvalsOverdue) notes.push(`${plural(r.approvalsOverdue, "approval")} overdue`);
      }
      parts.push(healthScale(r.tasksWaitingOnClient, 0, 3));
      if (r.tasksWaitingOnClient) notes.push(`${plural(r.tasksWaitingOnClient, "task")} waiting on the client for over a week`);
      if (r.portalLogins30d != null) {
        parts.push(r.portalLogins30d > 0 ? 1 : 0.3);
        notes.push(r.portalLogins30d > 0 ? `${plural(r.portalLogins30d, "portal sign-in")} in 30 days` : "no portal sign-ins in 30 days");
      }
      if (r.daysSinceClientActivity != null) {
        parts.push(healthScale(r.daysSinceClientActivity, 14, 45));
        if (r.daysSinceClientActivity > 14) notes.push(`last heard from the client ${r.daysSinceClientActivity} days ago`);
      }
      const score = avg(parts)!;
      return { score, detail: notes.length ? capitalize(notes.join(", ")) : "The client responds on time" };
    }
    case "invoices": {
      const i = s.invoices;
      if (!i) return null;
      if (i.overdue === 0) return { score: 1, detail: "No invoices overdue" };
      const score = clamp01(healthScale(i.maxDaysOverdue, 0, 60) - 0.15 * (i.overdue - 1));
      return { score, detail: `${plural(i.overdue, "invoice")} overdue, the oldest by ${plural(i.maxDaysOverdue, "day")}` };
    }
    case "feedback": {
      const f = s.feedback;
      if (!f || f.responses === 0) return null;
      const a = f.average;
      const score = a >= 9 ? 1 : a >= 7 ? 0.75 + ((a - 7) / 2) * 0.25 : a >= 5 ? 0.4 + ((a - 5) / 2) * 0.35 : 0.1 + (a / 5) * 0.3;
      return { score, detail: `Average rating ${Math.round(a * 10) / 10}/10 from ${plural(f.responses, "answer")}` };
    }
    case "tasks": {
      const n = s.tasks.overdue;
      const score = [1, 0.7, 0.45, 0.25, 0.1][n] ?? 0;
      return { score, detail: n ? `${plural(n, "task")} past the due date` : "No overdue tasks" };
    }
    case "onboarding": {
      const o = s.onboarding;
      if (!o) return null;
      const score = o.daysOpen <= 14 ? 0.8 : healthScale(o.daysOpen, 14, 44) * 0.8;
      return { score, detail: `Onboarding open for ${plural(o.daysOpen, "day")}` };
    }
    case "connections": {
      const c = s.connections;
      if (!c) return null;
      const score = c.broken > 0 ? (c.broken === 1 ? 0.3 : 0) : c.stale > 0 ? 0.6 : 1;
      const notes = [c.broken ? `${plural(c.broken, "connection or account", "connections or accounts")} with sync errors` : "", c.stale ? `${plural(c.stale, "account")} not synced for 2 days` : ""].filter(Boolean);
      return { score, detail: notes.length ? capitalize(notes.join(", ")) : "Every account syncs" };
    }
  }
}

const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** The 0–100 score, its level and the parts, from the signals. Pure: the same signals always give the same score. */
export function computeHealthScore(signals: HealthSignals): HealthResult {
  const parts = HEALTH_COMPONENTS.map((c) => ({ c, r: componentScore(c.key, signals) }));
  const totalWeight = parts.reduce((sum, p) => sum + (p.r ? p.c.weight : 0), 0) || 1;
  const raw = parts.reduce((sum, p) => sum + (p.r ? p.c.weight * p.r.score : 0), 0) / totalWeight;
  const score = Math.round(raw * 100);
  const components: HealthComponentResult[] = parts.map(({ c, r }) => ({
    key: c.key,
    label: c.label,
    weight: c.weight,
    applicable: !!r,
    score: r ? Math.round(r.score * 100) : null,
    pointsLost: r ? Math.round(((c.weight * (1 - r.score)) / totalWeight) * 1000) / 10 : 0,
    detail: r?.detail ?? "Doesn't apply yet",
  }));
  const reasons = components
    .filter((c) => c.applicable && c.pointsLost >= 1)
    .sort((a, b) => b.pointsLost - a.pointsLost)
    .map((c) => `${c.label}: ${c.detail} (−${Math.round(c.pointsLost)})`);
  return { score, level: healthLevelOf(score), components, reasons };
}

/** Whether a new score should alert the account owner, against the recent history (newest last, today excluded). */
export function healthAlertReason(today: { score: number; level: HealthLevel }, recent: { score: number; level: HealthLevel }[], lastAlertAt: Date | null, now: Date): string | null {
  const prev = recent[recent.length - 1];
  if (!prev) return null;
  if (healthLevelRank(today.level) > healthLevelRank(prev.level)) return `went from ${healthLevelLabel(prev.level)} to ${healthLevelLabel(today.level)}`;
  if (lastAlertAt && now.getTime() - lastAlertAt.getTime() < HEALTH_ALERT_GAP_DAYS * 86_400_000) return null;
  const best = Math.max(...recent.slice(-7).map((r) => r.score));
  if (best - today.score >= HEALTH_DROP_ALERT_POINTS) return `dropped ${best - today.score} points in a week (${best} → ${today.score})`;
  return null;
}

// ───────── Feedback (NPS) ─────────

export const FEEDBACK_EVERY_MONTHS = [1, 2, 3, 6] as const;
export const FEEDBACK_TTL_DAYS = 21;
/** A rating at or below this makes a task for the account owner and an alert. */
export const LOW_FEEDBACK_SCORE = 6;
export const MAX_FEEDBACK_COMMENT = 2000;

export const clientSuccessSettingsSchema = z.object({
  /** The agency member who looks after this client (health alerts and low-score tasks go to them) */
  ownerId: z.string().max(40).nullable(),
  feedbackEnabled: z.boolean(),
  feedbackEveryMonths: z.number().int().refine((v) => (FEEDBACK_EVERY_MONTHS as readonly number[]).includes(v), "Pick one of the listed frequencies"),
  /** Day of the month the survey goes out (1–28), workspace time zone, 10:00 */
  feedbackDay: z.number().int().min(1).max(28),
});
export type ClientSuccessSettingsInput = z.infer<typeof clientSuccessSettingsSchema>;

export const feedbackAnswerSchema = z.object({
  score: z.number().int().min(0).max(10),
  comment: z.string().trim().max(MAX_FEEDBACK_COMMENT).nullable().optional(),
});
export type FeedbackAnswerInput = z.infer<typeof feedbackAnswerSchema>;

export type NpsGroup = "promoter" | "passive" | "detractor";
export const npsGroupOf = (score: number): NpsGroup => (score >= 9 ? "promoter" : score >= 7 ? "passive" : "detractor");

/** NPS: % promoters (9–10) minus % detractors (0–6), −100 to 100; null without answers. */
export function npsOf(scores: number[]): number | null {
  if (!scores.length) return null;
  const p = scores.filter((s) => s >= 9).length;
  const d = scores.filter((s) => s <= 6).length;
  return Math.round(((p - d) / scores.length) * 100);
}

// ───────── DTOs ─────────

export interface HealthPointDTO {
  day: string;
  score: number;
  level: HealthLevel;
}

export interface ClientHealthRowDTO {
  workspaceId: string;
  workspaceName: string;
  score: number | null;
  level: HealthLevel | null;
  /** Against 7 days before (null without history) */
  change7d: number | null;
  day: string | null;
  topReason: string | null;
  owner: { id: string; name: string } | null;
  /** NPS of the last 120 days, and the latest rating */
  nps: number | null;
  lastRating: number | null;
  /** Last 30 daily scores, oldest first */
  trend: number[];
}

export interface ClientHealthOverviewDTO {
  clients: ClientHealthRowDTO[];
  counts: Record<HealthLevel, number>;
  /** Agency-wide NPS per month, oldest first (last 12 months) */
  npsTrend: { month: string; nps: number | null; responses: number }[];
  nps: number | null;
}

export interface FeedbackResponseDTO {
  id: string;
  name: string | null;
  email: string | null;
  round: string;
  score: number | null;
  comment: string | null;
  respondedAt: string | null;
  sentAt: string | null;
  expiresAt: string;
  channel: string | null;
  taskId: string | null;
}

export interface ClientHealthDetailDTO {
  workspaceId: string;
  workspaceName: string;
  current: (HealthResult & { day: string; computedAt: string }) | null;
  history: HealthPointDTO[];
  settings: ClientSuccessSettingsInput & { nextFeedbackAt: string | null; lastFeedbackAt: string | null };
  /** Agency members who can be the account owner */
  team: { id: string; name: string }[];
  /** Who would get the survey: contacts from Client updates and the workspace's Client users */
  recipients: { name: string; email: string }[];
  feedback: {
    nps: number | null;
    average: number | null;
    responses: number;
    byRound: { round: string; nps: number | null; average: number | null; responses: number; sent: number }[];
    recent: FeedbackResponseDTO[];
  };
  weights: { key: HealthComponentKey; label: string; weight: number; description: string }[];
}

/** The survey as the client sees it (email link page and portal). */
export interface FeedbackPublicDTO {
  agency: string;
  workspace: string;
  name: string | null;
  color: string | null;
  logoUrl: string | null;
  score: number | null;
  comment: string | null;
  respondedAt: string | null;
  expiresAt: string;
}

export interface PortalFeedbackDTO {
  open: (FeedbackPublicDTO & { id: string }) | null;
}
