/**
 * Budget optimizer runs: read each campaign's spend and lead results (Lead ROI's numbers), plan the day's
 * budget moves (see @ashniva/shared budget-optimizer.ts) and either put them up for approval as rule
 * suggestions (the "ask first" flow) or, when the team turned auto-apply on, apply them through the
 * connectors. A week after a proposal is applied, a before/after report is written.
 */
import { Prisma, num, prisma, type BudgetOptimizer, type BudgetProposal, type RuleSuggestion } from "@ashniva/db";
import {
  BUDGET_GOAL_INFO,
  PROPOSAL_REPORT_DAYS,
  addDays,
  budgetOptimizerSettingsSchema,
  compareWindows,
  money,
  pairBudgetMoves,
  planHasFeature,
  planReallocation,
  splitAmount,
  type BudgetGoal,
  type BudgetMoveDTO,
  type BudgetOptimizerDTO,
  type BudgetOptimizerSettings,
  type BudgetPairDTO,
  type BudgetProposalDTO,
  type BudgetProposalStatus,
  type BudgetReportDTO,
  type PlanCampaign,
  type PlanCampaignInput,
  type PlanId,
  type RuleAction,
} from "@ashniva/shared";
import { audit } from "./audit";
import { campaignWithConnection } from "./campaign-actions";
import { isOrgLocked } from "./entitlements";
import { fxContext } from "./fx";
import { notify } from "./notifications";
import { todayIn } from "./reports";
import { applyRuleAction } from "./rules";
import { SUGGESTION_TTL_MS } from "./rule-suggestions";

const DAY = 86_400_000;
const round2 = (v: number) => Math.round(v * 100) / 100;

export class OptimizerError extends Error {}

/** The calendar day of `d` in a timezone, as YYYY-MM-DD. */
export function localDayOf(timezone: string, d: Date): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** The next daily run: tomorrow at 07:00 UTC (≈ 12:30 in India), after the night's syncs. */
export function nextOptimizerRun(from = new Date()): Date {
  const next = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), 7));
  if (next.getTime() <= from.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

const isResult = (goal: BudgetGoal, l: { status: string; value: Prisma.Decimal | null }) =>
  goal === "qualified" ? (l.status === "QUALIFIED" || l.status === "WON" ? 1 : 0) : goal === "won" ? (l.status === "WON" ? 1 : 0) : l.status === "WON" && l.value != null ? num(l.value) : 0;

interface CampaignDays {
  /** Per day (YYYY-MM-DD): spend in workspace currency and results. */
  days: Map<string, { spend: number; results: number }>;
}

/** Spend (workspace currency) and results per campaign per day, from synced metrics and the workspace's leads. */
export async function campaignDailyResults(
  workspace: { id: string; currency: string; timezone: string },
  campaigns: { id: string; adAccountId: string }[],
  accounts: { id: string; currency: string }[],
  goal: BudgetGoal,
  range: { from: string; to: string },
): Promise<Map<string, CampaignDays>> {
  const out = new Map<string, CampaignDays>(campaigns.map((c) => [c.id, { days: new Map() }]));
  if (!campaigns.length) return out;
  const fx = await fxContext(workspace.currency, accounts, range);
  const ids = campaigns.map((c) => c.id);
  const [metrics, leads] = await Promise.all([
    prisma.metricDaily.findMany({
      where: { level: "CAMPAIGN", entityId: { in: ids }, date: { gte: new Date(`${range.from}T00:00:00Z`), lte: new Date(`${range.to}T00:00:00Z`) } },
      select: { entityId: true, adAccountId: true, date: true, spend: true },
    }),
    prisma.lead.findMany({
      // A day either side, then cut by the workspace's own calendar day.
      where: { workspaceId: workspace.id, campaignId: { in: ids }, createdTime: { gte: new Date(Date.parse(`${range.from}T00:00:00Z`) - DAY), lt: new Date(Date.parse(`${range.to}T00:00:00Z`) + 2 * DAY) } },
      select: { campaignId: true, createdTime: true, status: true, value: true },
    }),
  ]);
  const cell = (id: string, day: string) => {
    const c = out.get(id)!;
    let d = c.days.get(day);
    if (!d) c.days.set(day, (d = { spend: 0, results: 0 }));
    return d;
  };
  for (const m of metrics) cell(m.entityId, m.date.toISOString().slice(0, 10)).spend += num(m.spend) * fx.accountFactor(m.adAccountId, m.date);
  for (const l of leads) {
    const day = localDayOf(workspace.timezone, l.createdTime);
    if (day < range.from || day > range.to || !l.campaignId) continue;
    cell(l.campaignId, day).results += isResult(goal, l);
  }
  return out;
}

const EDIT_ACTIONS = ["campaign.budget_changed", "campaign.paused", "campaign.activated", "campaign.updated", "campaign.created"];

/** Runs one optimizer now and saves the proposal. Throws OptimizerError when it can't run. */
export async function runBudgetOptimizer(optimizerId: string, opts: { userId?: string | null; now?: Date } = {}): Promise<BudgetProposal> {
  const now = opts.now ?? new Date();
  const opt = await prisma.budgetOptimizer.findUniqueOrThrow({ where: { id: optimizerId }, include: { workspace: { include: { org: true } } } });
  const ws = opt.workspace;
  if (isOrgLocked(ws.org)) throw new OptimizerError("Your organization is read-only until a plan is active.");
  if (!planHasFeature(ws.org.plan as PlanId, "automation_rules")) throw new OptimizerError("The budget optimizer is part of the automation features on the Growth plan and above.");
  const settings = budgetOptimizerSettingsSchema.parse(opt.settings);

  // Yesterday is the last full day of data.
  const to = addDays(todayIn(ws.timezone), -1);
  const from = addDays(to, -(settings.lookbackDays - 1));
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId: ws.id }, select: { id: true, currency: true } });
  const campaigns = await prisma.campaign.findMany({
    where: { adAccountId: { in: accounts.map((a) => a.id) }, status: { in: ["ACTIVE", "PAUSED"] } },
    include: campaignWithConnection,
    orderBy: { name: "asc" },
  });
  const fx = await fxContext(ws.currency, accounts, { from, to });
  if (fx.info.conversion === "unavailable") throw new OptimizerError("Exchange rates aren't available, so campaigns in different currencies can't be compared. It will try again tomorrow.");
  const data = await campaignDailyResults(ws, campaigns, accounts, settings.goal, { from, to });

  const cutoff = new Date(now.getTime() - settings.learningDays * DAY);
  const edited = settings.learningDays
    ? new Set(
        (
          await prisma.auditLog.findMany({
            where: { entityType: "campaign", entityId: { in: campaigns.map((c) => c.id) }, action: { in: EDIT_ACTIONS }, createdAt: { gte: cutoff } },
            select: { entityId: true },
          })
        ).map((a) => a.entityId!),
      )
    : new Set<string>();
  const inLearning = (c: (typeof campaigns)[number]) =>
    settings.learningDays > 0 &&
    (edited.has(c.id) || (c.startDate != null && c.startDate >= cutoff) || (c.platformUpdatedAt != null && c.platformUpdatedAt >= cutoff) || (c.deliveryStatus ?? "").toUpperCase().includes("LEARNING"));

  const inputs: PlanCampaignInput[] = campaigns.map((c) => {
    const factor = fx.accountFactor(c.adAccountId, to);
    const days = [...(data.get(c.id)?.days.entries() ?? [])].map(([day, v]) => ({ age: Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY), spend: v.spend, results: v.results }));
    return {
      id: c.id,
      name: c.name,
      platform: c.platform,
      budget: c.dailyBudget == null ? null : num(c.dailyBudget) * factor,
      active: c.status === "ACTIVE",
      inLearning: inLearning(c),
      days,
    };
  });
  const plan = planReallocation(settings, inputs, (v) => money(v, ws.currency, { decimals: 0 }));

  const byId = new Map(campaigns.map((c) => [c.id, c]));
  const moves: Omit<BudgetMoveDTO, "status" | "suggestionId" | "error">[] = plan.campaigns
    .filter((r) => r.verdict === "move")
    .map((r) => {
      const c = byId.get(r.id)!;
      const fromBudget = num(c.dailyBudget!);
      return {
        campaignId: c.id,
        campaignName: c.name,
        platform: c.platform,
        from: fromBudget,
        to: round2(fromBudget * (1 + r.changePct / 100)),
        currency: c.adAccount.currency,
        changePct: r.changePct,
        why: r.why,
      };
    })
    // Cuts first, so an approval in order never lifts the total above the limit.
    .sort((a, b) => a.changePct - b.changePct);

  // A new day's plan replaces anything still waiting from an earlier one.
  const older = await prisma.budgetProposal.findMany({ where: { optimizerId: opt.id, status: "PENDING" }, select: { id: true } });
  if (older.length) {
    await prisma.ruleSuggestion.updateMany({ where: { proposalId: { in: older.map((p) => p.id) }, status: "PENDING" }, data: { status: "EXPIRED" } });
    await prisma.budgetProposal.updateMany({ where: { id: { in: older.map((p) => p.id) } }, data: { status: "EXPIRED" } });
  }

  const mode = opt.autoApply ? "auto" : "ask";
  const proposal = await prisma.budgetProposal.create({
    data: {
      optimizerId: opt.id,
      orgId: opt.orgId,
      workspaceId: ws.id,
      status: moves.length ? "PENDING" : "NO_CHANGE",
      mode,
      goal: settings.goal,
      currency: ws.currency,
      summary: plan.summary,
      totalBefore: plan.totalBefore,
      totalAfter: plan.totalAfter,
      expectedBefore: plan.expectedBefore,
      expectedAfter: plan.expectedAfter,
      moves: moves.map((m) => ({ ...m, result: null })) as unknown as Prisma.InputJsonValue,
      campaigns: plan.campaigns.map(({ curve: _curve, ...rest }) => rest) as unknown as Prisma.InputJsonValue,
    },
  });
  await prisma.budgetOptimizer.update({ where: { id: opt.id }, data: { lastRunAt: now, nextRunAt: nextOptimizerRun(now) } });
  await audit({
    orgId: opt.orgId,
    workspaceId: ws.id,
    userId: opts.userId ?? null,
    action: "budget_optimizer.proposed",
    entityType: "budget_optimizer",
    entityId: opt.id,
    entityName: opt.name,
    changes: { moves: { from: null, to: moves.map((m) => `${m.campaignName}: ${m.from} → ${m.to} ${m.currency}`) }, mode: { from: null, to: mode } },
  });
  if (!moves.length) return proposal;

  const actionOf = (m: (typeof moves)[number]): RuleAction => ({ type: m.changePct > 0 ? "INCREASE_BUDGET" : "DECREASE_BUDGET", percent: Math.abs(m.changePct) });
  const link = `/w/${ws.id}/automations/budget-optimizer`;
  if (mode === "ask") {
    // Balanced pairs: each increase is linked to the cuts that fund it, and a pair is approved as one, so
    // approving only some moves never changes the total daily budget.
    const rowOf = (id: string) => plan.campaigns.find((r) => r.id === id)!;
    const transfers = pairBudgetMoves(moves.map((m) => ({ id: m.campaignId, delta: (rowOf(m.campaignId).proposed ?? 0) - (rowOf(m.campaignId).budget ?? 0) })));
    // Each campaign's change in its own account currency, split over its transfers to the cent.
    const legAmount = new Map<string, number>();
    for (const m of moves) {
      const mine = transfers.map((t, i) => ({ t, i })).filter(({ t }) => t.fromId === m.campaignId || t.toId === m.campaignId);
      const parts = splitAmount(Math.abs(round2(m.to - m.from)), mine.map(({ t }) => t.amount));
      mine.forEach(({ i }, k) => legAmount.set(`${i}|${m.campaignId}`, parts[k]!));
    }
    for (const [i, t] of transfers.entries()) {
      const pairKey = `${proposal.id}:${i}`;
      const legs = [t.fromId ? { id: t.fromId, type: "DECREASE_BUDGET" as const } : null, t.toId ? { id: t.toId, type: "INCREASE_BUDGET" as const } : null].filter((x) => x != null);
      for (const leg of legs) {
        const m = moves.find((x) => x.campaignId === leg.id)!;
        const row = rowOf(leg.id);
        let amount = legAmount.get(`${i}|${leg.id}`) ?? 0;
        // Same currency on both sides: the increase never exceeds the cut that funds it (rounding).
        if (leg.type === "INCREASE_BUDGET" && t.fromId) {
          const from = moves.find((x) => x.campaignId === t.fromId)!;
          if (from.currency === m.currency) amount = Math.min(amount, legAmount.get(`${i}|${t.fromId}`) ?? amount);
        }
        if (amount < 0.01) continue;
        await prisma.ruleSuggestion.create({
          data: {
            proposalId: proposal.id,
            pairKey: legs.length > 1 ? pairKey : null,
            orgId: opt.orgId,
            workspaceId: ws.id,
            campaignId: m.campaignId,
            campaignName: m.campaignName,
            platform: m.platform,
            actions: [{ type: leg.type, amount }] as unknown as Prisma.InputJsonValue,
            values: { budget: m.from, proposed: m.to, amount, transfer: t.amount, efficiency: row.efficiency, marginalNow: row.marginalNow, marginalAfter: row.marginalAfter } as Prisma.InputJsonValue,
          },
        });
      }
    }
    await notify({
      orgId: opt.orgId,
      workspaceId: ws.id,
      type: "budget_optimizer",
      title: `Budget optimizer suggests ${moves.length} budget ${moves.length === 1 ? "change" : "changes"}`,
      body: plan.summary,
      link,
      roles: ["OWNER", "ADMIN", "MANAGER"],
    }).catch(() => undefined);
    return proposal;
  }

  // Auto-apply: straight to the platforms, each move audited by changeCampaignBudget.
  const results: { campaignId: string; ok: boolean; error: string | null }[] = [];
  for (const m of moves) {
    const c = await prisma.campaign.findUnique({ where: { id: m.campaignId }, include: campaignWithConnection });
    if (!c) {
      results.push({ campaignId: m.campaignId, ok: false, error: "The campaign is gone." });
      continue;
    }
    try {
      await applyRuleAction(c, actionOf(m), { orgId: opt.orgId, workspaceId: ws.id, userId: null, via: `Budget optimizer: ${opt.name} (auto)` });
      results.push({ campaignId: m.campaignId, ok: true, error: null });
    } catch (err) {
      results.push({ campaignId: m.campaignId, ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
    }
  }
  const okCount = results.filter((r) => r.ok).length;
  const applied = await prisma.budgetProposal.update({
    where: { id: proposal.id },
    data: {
      status: okCount === moves.length ? "APPLIED" : okCount ? "PARTIAL" : "FAILED",
      moves: moves.map((m) => ({ ...m, result: results.find((r) => r.campaignId === m.campaignId) ?? null })) as unknown as Prisma.InputJsonValue,
      ...(okCount ? { appliedAt: now, reportDueAt: new Date(now.getTime() + PROPOSAL_REPORT_DAYS * DAY) } : {}),
    },
  });
  await notify({
    orgId: opt.orgId,
    workspaceId: ws.id,
    type: "budget_optimizer",
    title: `Budget optimizer changed ${okCount} of ${moves.length} budgets`,
    body: plan.summary + (okCount < moves.length ? ` ${moves.length - okCount} could not be changed; see the optimizer page.` : ""),
    link,
    roles: ["OWNER", "ADMIN"],
  }).catch(() => undefined);
  return applied;
}

type StoredMove = Omit<BudgetMoveDTO, "status" | "suggestionId" | "error"> & { result: { ok: boolean; error: string | null } | null };

type SuggestionRow = Pick<RuleSuggestion, "id" | "campaignId" | "campaignName" | "platform" | "status" | "error" | "createdAt" | "pairKey" | "actions" | "values">;

const legStatus = (s: Pick<RuleSuggestion, "status" | "createdAt">, now: Date): BudgetPairDTO["status"] =>
  s.status === "EXPIRED" || (s.status === "PENDING" && s.createdAt.getTime() < now.getTime() - SUGGESTION_TTL_MS)
    ? "expired"
    : s.status === "APPLIED"
      ? "applied"
      : s.status === "DISMISSED"
        ? "dismissed"
        : s.status === "FAILED"
          ? "failed"
          : "pending";

/** The balanced pairs of an "ask first" proposal, from its suggestions (one per side). */
function pairsOf(stored: StoredMove[], suggestions: SuggestionRow[], now: Date): BudgetPairDTO[] {
  const groups = new Map<string, SuggestionRow[]>();
  for (const s of suggestions) {
    const amount = (s.values as Record<string, unknown> | null)?.amount;
    if (typeof amount !== "number") continue; // older proposals: one percent move per campaign
    const key = s.pairKey ?? `single:${s.id}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.entries()].map(([key, legs]) => {
    const side = (type: "DECREASE_BUDGET" | "INCREASE_BUDGET") => {
      const s = legs.find((l) => (l.actions as { type?: string }[] | null)?.[0]?.type === type);
      if (!s) return null;
      const m = stored.find((x) => x.campaignId === s.campaignId);
      return { campaignId: s.campaignId, campaignName: s.campaignName, platform: s.platform, amount: Number((s.values as Record<string, unknown>).amount), currency: m?.currency ?? "", suggestionId: s.id };
    };
    const statuses = legs.map((l) => legStatus(l, now));
    const status = statuses.includes("pending") ? "pending" : statuses.includes("failed") ? "failed" : statuses[0]!;
    const transfer = (legs[0]!.values as Record<string, unknown>).transfer;
    return { key, amount: typeof transfer === "number" ? transfer : 0, from: side("DECREASE_BUDGET"), to: side("INCREASE_BUDGET"), status, error: legs.find((l) => l.error)?.error ?? null };
  });
}

/** A proposal as the app shows it; for "ask" proposals each move's state comes from its suggestions (one per balanced pair it is in). */
export function toProposalDTO(p: BudgetProposal, suggestions: SuggestionRow[], now = new Date()): BudgetProposalDTO {
  const stored = (p.moves as unknown as StoredMove[]) ?? [];
  const moves: BudgetMoveDTO[] = stored.map(({ result, ...m }) => {
    if (p.mode === "auto") return { ...m, suggestionId: null, status: result?.ok ? "applied" : "failed", error: result?.error ?? null };
    const mine = suggestions.filter((x) => x.campaignId === m.campaignId);
    const statuses = mine.map((x) => legStatus(x, now));
    const status: BudgetMoveDTO["status"] = !mine.length
      ? "expired"
      : statuses.includes("pending")
        ? "pending"
        : statuses.every((x) => x === "applied")
          ? "applied"
          : statuses.includes("applied")
            ? "partial"
            : statuses.includes("failed")
              ? "failed"
              : statuses[0]!;
    const open = mine.find((x) => legStatus(x, now) === "pending") ?? mine[0];
    return { ...m, suggestionId: open?.id ?? null, status, error: mine.find((x) => x.error)?.error ?? null };
  });
  let status = p.status as BudgetProposalStatus;
  if (p.mode === "ask" && moves.length && status !== "EXPIRED") {
    const n = (k: BudgetMoveDTO["status"]) => moves.filter((m) => m.status === k).length;
    const some = n("applied") + n("partial");
    status = n("pending") ? (some ? "PARTIAL" : "PENDING") : n("applied") === moves.length ? "APPLIED" : some ? "PARTIAL" : n("failed") ? "FAILED" : n("expired") ? "EXPIRED" : "DISMISSED";
  }
  return {
    id: p.id,
    optimizerId: p.optimizerId,
    status,
    mode: p.mode === "auto" ? "auto" : "ask",
    goal: p.goal as BudgetGoal,
    currency: p.currency,
    summary: p.summary,
    totalBefore: num(p.totalBefore),
    totalAfter: num(p.totalAfter),
    expectedBefore: p.expectedBefore,
    expectedAfter: p.expectedAfter,
    moves,
    pairs: p.mode === "ask" ? pairsOf(stored, suggestions, now) : [],
    campaigns: (p.campaigns as unknown as Omit<PlanCampaign, "curve">[]) ?? [],
    createdAt: p.createdAt.toISOString(),
    appliedAt: p.appliedAt?.toISOString() ?? null,
    reportDueAt: p.reportDueAt?.toISOString() ?? null,
    report: (p.report as unknown as BudgetReportDTO | null) ?? null,
  };
}

export async function proposalDTOs(proposals: BudgetProposal[]): Promise<BudgetProposalDTO[]> {
  if (!proposals.length) return [];
  const suggestions = await prisma.ruleSuggestion.findMany({
    where: { proposalId: { in: proposals.map((p) => p.id) } },
    orderBy: { createdAt: "asc" },
    select: { id: true, proposalId: true, campaignId: true, campaignName: true, platform: true, status: true, error: true, createdAt: true, pairKey: true, actions: true, values: true },
  });
  return proposals.map((p) => toProposalDTO(p, suggestions.filter((s) => s.proposalId === p.id)));
}

export async function optimizerDTO(o: BudgetOptimizer): Promise<BudgetOptimizerDTO> {
  const latest = await prisma.budgetProposal.findFirst({ where: { optimizerId: o.id }, orderBy: { createdAt: "desc" } });
  return {
    id: o.id,
    name: o.name,
    isActive: o.isActive,
    autoApply: o.autoApply,
    settings: budgetOptimizerSettingsSchema.parse(o.settings) as BudgetOptimizerSettings,
    lastRunAt: o.lastRunAt?.toISOString() ?? null,
    nextRunAt: o.nextRunAt?.toISOString() ?? null,
    createdAt: o.createdAt.toISOString(),
    latest: latest ? (await proposalDTOs([latest]))[0]! : null,
  };
}

/**
 * The before/after report: the 7 days before the first move was applied against the 7 days from it,
 * for each moved campaign and in total, in the optimizer's goal.
 */
export async function writeProposalReport(proposalId: string): Promise<BudgetReportDTO | null> {
  const p = await prisma.budgetProposal.findUniqueOrThrow({ where: { id: proposalId } });
  if (!p.appliedAt) return null;
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: p.workspaceId }, select: { id: true, currency: true, timezone: true } });
  const [dto] = await proposalDTOs([p]);
  const movedIds = dto!.moves.filter((m) => m.status === "applied" || m.status === "partial").map((m) => m.campaignId);
  const goal = p.goal as BudgetGoal;
  const appliedDay = localDayOf(ws.timezone, p.appliedAt);
  const before = { from: addDays(appliedDay, -PROPOSAL_REPORT_DAYS), to: addDays(appliedDay, -1) };
  const after = { from: appliedDay, to: addDays(appliedDay, PROPOSAL_REPORT_DAYS - 1) };
  const campaigns = await prisma.campaign.findMany({ where: { id: { in: movedIds } }, select: { id: true, name: true, adAccountId: true } });
  const accounts = await prisma.adAccount.findMany({ where: { id: { in: [...new Set(campaigns.map((c) => c.adAccountId))] } }, select: { id: true, currency: true } });
  const data = await campaignDailyResults(ws, campaigns, accounts, goal, { from: before.from, to: after.to });
  const sumIn = (id: string, r: { from: string; to: string }) => {
    let spend = 0;
    let results = 0;
    for (const [day, v] of data.get(id)?.days ?? []) if (day >= r.from && day <= r.to) {
      spend += v.spend;
      results += v.results;
    }
    return { spend: round2(spend), results: round2(results) };
  };
  const rows = campaigns.map((c) => {
    const cmp = compareWindows(goal, sumIn(c.id, before), sumIn(c.id, after));
    return { campaignId: c.id, campaignName: c.name, changePct: dto!.moves.find((m) => m.campaignId === c.id)?.changePct ?? 0, before: cmp.before, after: cmp.after, better: cmp.better };
  });
  const tot = (k: "before" | "after") => ({ spend: round2(rows.reduce((s, r) => s + r[k].spend, 0)), results: round2(rows.reduce((s, r) => s + r[k].results, 0)) });
  const total = compareWindows(goal, tot("before"), tot("after"));
  const word = BUDGET_GOAL_INFO[goal].label.toLowerCase();
  const fmt = (v: number | null) => (v == null ? "—" : goal === "roas" ? `${v.toFixed(2)}×` : money(v, ws.currency, { decimals: 0 }));
  const verdict =
    total.better == null
      ? `Not enough results in one of the weeks to compare ${word}.`
      : total.better
        ? `After the moves, ${word} went from ${fmt(total.before.efficiency)} to ${fmt(total.after.efficiency)} on the changed campaigns: better.`
        : `After the moves, ${word} went from ${fmt(total.before.efficiency)} to ${fmt(total.after.efficiency)} on the changed campaigns: not better. Consider reverting or tightening the limits.`;
  const report: BudgetReportDTO = { days: PROPOSAL_REPORT_DAYS, currency: ws.currency, goal, rows, total, verdict, createdAt: new Date().toISOString() };
  await prisma.budgetProposal.update({ where: { id: p.id }, data: { report: report as unknown as Prisma.InputJsonValue } });
  await audit({ orgId: p.orgId, workspaceId: p.workspaceId, userId: null, action: "budget_optimizer.reported", entityType: "budget_optimizer", entityId: p.optimizerId, entityName: verdict.slice(0, 120) });
  return report;
}

/** The worker's pass: run optimizers that are due and write reports that are due. */
export async function runDueOptimizers(now = new Date()) {
  const due = await prisma.budgetOptimizer.findMany({ where: { isActive: true, OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }] }, select: { id: true } });
  let ran = 0;
  let failed = 0;
  for (const o of due) {
    try {
      await runBudgetOptimizer(o.id, { now });
      ran++;
    } catch (err) {
      failed++;
      // Try again tomorrow; the reason is kept in the activity log.
      const opt = await prisma.budgetOptimizer.update({ where: { id: o.id }, data: { lastRunAt: now, nextRunAt: nextOptimizerRun(now) } });
      await audit({ orgId: opt.orgId, workspaceId: opt.workspaceId, userId: null, action: "budget_optimizer.failed", entityType: "budget_optimizer", entityId: opt.id, entityName: opt.name, changes: { error: { from: null, to: err instanceof Error ? err.message : String(err) } } });
    }
  }
  const reports = await prisma.budgetProposal.findMany({ where: { reportDueAt: { lte: now }, report: { equals: Prisma.DbNull } }, select: { id: true }, take: 50 });
  let reported = 0;
  for (const r of reports) if (await writeProposalReport(r.id).catch(() => null)) reported++;
  return { ran, failed, reported };
}
