import { describe, expect, it } from "vitest";
import { changeTitle } from "./change-log";
import { HEALTH_COMPONENTS, HEALTH_WEIGHTS, componentScore, computeHealthScore, healthAlertReason, healthLevelOf, npsGroupOf, npsOf, type HealthSignals } from "./client-health";
import { deckPeriod } from "./meeting-deck";
import { can } from "./roles";

/** A client with nothing wrong: on goal, steady trend, quick approvals, paid invoices, happy, syncing. */
const healthy = (): HealthSignals => ({
  results: { leads: 40, leadsPrev: 38, cpl: 500, cplPrev: 520, roas: null, roasPrev: null, spend: 20000, goalsOnTrack: 2, goalsJudged: 2 },
  pacing: { ratio: 1.02 },
  responsiveness: { avgApprovalWaitDays: 1, approvalsOverdue: 0, tasksWaitingOnClient: 0, portalLogins30d: 6, daysSinceClientActivity: 3 },
  invoices: { overdue: 0, maxDaysOverdue: 0 },
  feedback: { average: 9.5, responses: 2 },
  tasks: { overdue: 0 },
  onboarding: null,
  connections: { broken: 0, stale: 0 },
});

describe("health weights", () => {
  it("add up to 100 and are listed once each", () => {
    expect(HEALTH_COMPONENTS.reduce((s, c) => s + c.weight, 0)).toBe(100);
    expect(new Set(HEALTH_COMPONENTS.map((c) => c.key)).size).toBe(HEALTH_COMPONENTS.length);
    expect(HEALTH_WEIGHTS.results).toBe(25);
  });
});

describe("computeHealthScore", () => {
  it("scores a client with nothing wrong at 100, Healthy, without reasons", () => {
    const r = computeHealthScore(healthy());
    expect(r.score).toBe(100);
    expect(r.level).toBe("healthy");
    expect(r.reasons).toEqual([]);
    expect(r.components.find((c) => c.key === "onboarding")).toMatchObject({ applicable: false, score: null, pointsLost: 0 });
  });

  it("leaves out signals that don't apply and scales the others up", () => {
    const s = healthy();
    s.invoices = null;
    s.feedback = null;
    s.tasks = { overdue: 5 };
    // Only tasks is wrong (score 0): its weight 5 of the 65 that apply → 92.
    const r = computeHealthScore(s);
    expect(r.score).toBe(92);
    expect(r.reasons[0]).toMatch(/^Overdue tasks: 5 tasks past the due date \(−8\)$/);
  });

  it("puts overdue invoices, low ratings and broken syncs in the reasons, worst first, and drops the level", () => {
    const s = healthy();
    s.invoices = { overdue: 2, maxDaysOverdue: 45 };
    s.feedback = { average: 4, responses: 1 };
    s.connections = { broken: 2, stale: 0 };
    s.results = { ...s.results!, leads: 10, leadsPrev: 40, cpl: 2000, cplPrev: 500, goalsOnTrack: 0, goalsJudged: 2 };
    const r = computeHealthScore(s);
    expect(r.level).toBe("at_risk");
    expect(r.score).toBeLessThan(45);
    expect(r.reasons[0]).toMatch(/^Results:/);
    expect(r.reasons.join(" ")).toMatch(/2 invoices overdue, the oldest by 45 days/);
    expect(r.reasons.join(" ")).toMatch(/Average rating 4\/10 from 1 answer/);
    expect(r.reasons.join(" ")).toMatch(/2 connections or accounts with sync errors/);
  });

  it("is the same for the same signals (pure)", () => {
    expect(computeHealthScore(healthy())).toEqual(computeHealthScore(healthy()));
  });
});

describe("componentScore", () => {
  it("results: 60% goals, 40% trend; spending without any leads is half marks", () => {
    const s = healthy();
    s.results = { leads: 20, leadsPrev: 40, cpl: null, cplPrev: null, roas: null, roasPrev: null, spend: 1000, goalsOnTrack: 1, goalsJudged: 2 };
    // goals 0.5, leads −50% → 0 → 0.5 × 0.6 + 0 × 0.4
    expect(componentScore("results", s)!.score).toBeCloseTo(0.3);
    s.results = { leads: 0, leadsPrev: 0, cpl: null, cplPrev: null, roas: null, roasPrev: null, spend: 1000, goalsOnTrack: 0, goalsJudged: 0 };
    expect(componentScore("results", s)).toEqual({ score: 0.5, detail: "Spending, but no leads recorded in 60 days" });
    s.results = { ...s.results, spend: 0 };
    expect(componentScore("results", s)).toBeNull();
  });

  it("pacing: within 10% is full marks, 50% off is zero", () => {
    const s = healthy();
    s.pacing = { ratio: 0.92 };
    expect(componentScore("pacing", s)!.score).toBe(1);
    s.pacing = { ratio: 1.5 };
    expect(componentScore("pacing", s)!.score).toBe(0);
    s.pacing = { ratio: 0.7 };
    expect(componentScore("pacing", s)!.score).toBeCloseTo(0.5);
    expect(componentScore("pacing", s)!.detail).toMatch(/behind pace \(70%/);
  });

  it("responsiveness: slow approvals, waiting tasks, no portal visits and silence all count", () => {
    const s = healthy();
    s.responsiveness = { avgApprovalWaitDays: 10, approvalsOverdue: 3, tasksWaitingOnClient: 3, portalLogins30d: 0, daysSinceClientActivity: 60 };
    const r = componentScore("responsiveness", s)!;
    expect(r.score).toBeCloseTo(0.06);
    expect(r.detail).toMatch(/^Approvals take 10 days on average, 3 approvals overdue, 3 tasks waiting on the client for over a week, no portal sign-ins in 30 days, last heard from the client 60 days ago$/);
  });

  it("feedback: 9+ full marks, 7–8 good, 0–6 low", () => {
    const at = (average: number) => componentScore("feedback", { ...healthy(), feedback: { average, responses: 1 } })!.score;
    expect(at(10)).toBe(1);
    expect(at(7)).toBe(0.75);
    expect(at(5)).toBeCloseTo(0.4);
    expect(at(0)).toBeCloseTo(0.1);
  });

  it("onboarding: open for a month costs most of its part", () => {
    expect(componentScore("onboarding", { ...healthy(), onboarding: { daysOpen: 5 } })!.score).toBe(0.8);
    expect(componentScore("onboarding", { ...healthy(), onboarding: { daysOpen: 44 } })!.score).toBe(0);
  });
});

describe("levels and alerts", () => {
  it("70+ Healthy, 45–69 Watch, below At risk", () => {
    expect([100, 70, 69, 45, 44, 0].map(healthLevelOf)).toEqual(["healthy", "healthy", "watch", "watch", "at_risk", "at_risk"]);
  });

  it("alerts on a worse level at once, on a 10-point weekly drop at most every 3 days", () => {
    const now = new Date("2026-12-10T06:00:00Z");
    const week = [80, 82, 81, 79, 78, 77, 76].map((score) => ({ score, level: healthLevelOf(score) }));
    expect(healthAlertReason({ score: 66, level: "watch" }, week, null, now)).toBe("went from Healthy to Watch");
    expect(healthAlertReason({ score: 72, level: "healthy" }, week, null, now)).toBe("dropped 10 points in a week (82 → 72)");
    expect(healthAlertReason({ score: 72, level: "healthy" }, week, new Date("2026-12-09T06:00:00Z"), now)).toBeNull();
    expect(healthAlertReason({ score: 75, level: "healthy" }, week, null, now)).toBeNull();
    expect(healthAlertReason({ score: 40, level: "at_risk" }, [], null, now)).toBeNull();
  });
});

describe("NPS", () => {
  it("is % promoters minus % detractors", () => {
    expect(npsOf([])).toBeNull();
    expect(npsOf([10, 9, 8, 3])).toBe(25);
    expect(npsOf([0, 6])).toBe(-100);
    expect([10, 9, 8, 7, 6, 0].map(npsGroupOf)).toEqual(["promoter", "promoter", "passive", "passive", "detractor", "detractor"]);
  });
});

describe("change log titles", () => {
  it("are written from the activity data, in the client's language", () => {
    expect(changeTitle({ action: "campaign.paused", entityName: "Old Promo (Meta Ads)" })).toBe("Paused Old Promo");
    expect(changeTitle({ action: "campaign.budget_changed", entityName: "Diwali Sale", from: 500, to: 800, currency: "INR" })).toBe("Raised the daily budget of Diwali Sale from ₹500.00 to ₹800.00");
    expect(changeTitle({ action: "campaign.budget_changed", entityName: "Diwali Sale", from: 500, to: 800, currency: "INR" }, "hinglish")).toBe("Diwali Sale ka daily budget ₹500.00 se ₹800.00 kiya");
    expect(changeTitle({ action: "campaign.created", entityName: "Winter" }, "hi")).toBe("Winter शुरू किया");
    expect(changeTitle({ action: "approval.approved", entityName: "New banners" })).toBe('Went ahead with "New banners" after your approval');
  });
});

describe("deckPeriod", () => {
  it("is the last full month or quarter by default, or the one containing a day", () => {
    expect(deckPeriod("monthly", "2026-12-10")).toEqual({ from: "2026-11-01", to: "2026-11-30", label: "November 2026" });
    expect(deckPeriod("monthly", "2027-01-03")).toEqual({ from: "2026-12-01", to: "2026-12-31", label: "December 2026" });
    expect(deckPeriod("quarterly", "2026-12-10")).toEqual({ from: "2026-07-01", to: "2026-09-30", label: "Q3 2026" });
    expect(deckPeriod("quarterly", "2027-02-01")).toEqual({ from: "2026-10-01", to: "2026-12-31", label: "Q4 2026" });
    expect(deckPeriod("monthly", "2026-12-10", "2024-02-14")).toEqual({ from: "2024-02-01", to: "2024-02-29", label: "February 2024" });
  });
});

describe("permission", () => {
  it("client health is for owners, admins and managers only", () => {
    expect((["OWNER", "ADMIN", "MANAGER", "ANALYST", "CLIENT"] as const).filter((r) => can(r, "client_health:view"))).toEqual(["OWNER", "ADMIN", "MANAGER"]);
  });
});
