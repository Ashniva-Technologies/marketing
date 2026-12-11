/**
 * Budget optimizer: per-workspace optimizers (goal and limits), their daily proposals, and approving or
 * dismissing a whole proposal at once. Single moves are approved like any rule suggestion
 * (/rule-suggestions/:id/approve). Mounted under /api/workspaces/:workspaceId after loadWorkspace.
 */
import {
  OptimizerError,
  SuggestionError,
  approveSuggestion,
  audit,
  dismissSuggestion,
  nextOptimizerRun,
  optimizerDTO,
  proposalDTOs,
  runBudgetOptimizer,
} from "@ashniva/core";
import { num, prisma, type Prisma } from "@ashniva/db";
import { budgetOptimizerSchema, type BudgetOptimizerDTO, type BudgetProposalDTO, type Platform } from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requireFeature, requirePermission } from "../middleware/auth";

export const budgetOptimizerRouter = Router({ mergeParams: true });

const MAX_OPTIMIZERS = 10;

async function findOptimizer(req: Request) {
  const o = await prisma.budgetOptimizer.findFirst({ where: { id: String(req.params.optimizerId), workspaceId: req.workspace!.id } });
  if (!o) throw notFound("Budget optimizer");
  return o;
}

/** Campaigns the optimizer and geo tests can pick from, with their daily budgets in the ad account's currency. */
budgetOptimizerRouter.get("/optimization/campaigns", requirePermission("data:view"), async (req, res) => {
  const campaigns = await prisma.campaign.findMany({
    where: { adAccount: { workspaceId: req.workspace!.id }, status: { in: ["ACTIVE", "PAUSED"] } },
    select: { id: true, name: true, platform: true, status: true, dailyBudget: true, adAccount: { select: { currency: true, name: true } } },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    take: 1000,
  });
  res.json(
    campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      platform: c.platform as Platform,
      status: c.status,
      dailyBudget: c.dailyBudget == null ? null : num(c.dailyBudget),
      currency: c.adAccount.currency,
      account: c.adAccount.name,
    })),
  );
});

budgetOptimizerRouter.get("/budget-optimizers", requirePermission("data:view"), async (req, res) => {
  const list = await prisma.budgetOptimizer.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: { createdAt: "asc" } });
  const out: BudgetOptimizerDTO[] = [];
  for (const o of list) out.push(await optimizerDTO(o));
  res.json(out);
});

budgetOptimizerRouter.post("/budget-optimizers", requirePermission("campaigns:edit"), requireFeature("automation_rules"), async (req, res) => {
  const input = parse(budgetOptimizerSchema, req.body ?? {});
  const ws = req.workspace!;
  if ((await prisma.budgetOptimizer.count({ where: { workspaceId: ws.id } })) >= MAX_OPTIMIZERS) throw badRequest(`A workspace can have at most ${MAX_OPTIMIZERS} budget optimizers.`);
  await assertOwnCampaigns(ws.id, input.settings.excludedCampaignIds);
  const o = await prisma.budgetOptimizer.create({
    data: {
      orgId: req.org!.id,
      workspaceId: ws.id,
      name: input.name,
      isActive: input.isActive,
      autoApply: input.autoApply,
      settings: input.settings as unknown as Prisma.InputJsonValue,
      nextRunAt: input.isActive ? nextOptimizerRun() : null,
      createdById: req.userId,
    },
  });
  await audit({ orgId: req.org!.id, workspaceId: ws.id, userId: req.userId, action: "budget_optimizer.created", entityType: "budget_optimizer", entityId: o.id, entityName: o.name, changes: { autoApply: { from: null, to: o.autoApply }, settings: { from: null, to: input.settings } }, ip: req.ip });
  res.status(201).json(await optimizerDTO(o));
});

async function assertOwnCampaigns(workspaceId: string, ids: string[]) {
  if (!ids.length) return;
  const n = await prisma.campaign.count({ where: { id: { in: ids }, adAccount: { workspaceId } } });
  if (n !== new Set(ids).size) throw badRequest("Some of the picked campaigns aren't in this workspace.");
}

budgetOptimizerRouter.get("/budget-optimizers/:optimizerId", requirePermission("data:view"), async (req, res) => {
  const o = await findOptimizer(req);
  const proposals = await prisma.budgetProposal.findMany({ where: { optimizerId: o.id }, orderBy: { createdAt: "desc" }, take: 20 });
  res.json({ optimizer: await optimizerDTO(o), proposals: await proposalDTOs(proposals) });
});

budgetOptimizerRouter.put("/budget-optimizers/:optimizerId", requirePermission("campaigns:edit"), requireFeature("automation_rules"), async (req, res) => {
  const o = await findOptimizer(req);
  const input = parse(budgetOptimizerSchema, req.body ?? {});
  await assertOwnCampaigns(o.workspaceId, input.settings.excludedCampaignIds);
  const updated = await prisma.budgetOptimizer.update({
    where: { id: o.id },
    data: {
      name: input.name,
      isActive: input.isActive,
      autoApply: input.autoApply,
      settings: input.settings as unknown as Prisma.InputJsonValue,
      nextRunAt: input.isActive ? (o.nextRunAt ?? nextOptimizerRun()) : null,
    },
  });
  // Waiting moves were planned under the old limits, so any change withdraws them.
  const pending = await prisma.budgetProposal.findMany({ where: { optimizerId: o.id, status: "PENDING" }, select: { id: true } });
  if (pending.length) {
    await prisma.ruleSuggestion.updateMany({ where: { proposalId: { in: pending.map((p) => p.id) }, status: "PENDING" }, data: { status: "EXPIRED" } });
    await prisma.budgetProposal.updateMany({ where: { id: { in: pending.map((p) => p.id) } }, data: { status: "EXPIRED" } });
  }
  await audit({
    orgId: req.org!.id,
    workspaceId: o.workspaceId,
    userId: req.userId,
    action: "budget_optimizer.updated",
    entityType: "budget_optimizer",
    entityId: o.id,
    entityName: updated.name,
    changes: {
      ...(o.autoApply !== updated.autoApply ? { autoApply: { from: o.autoApply, to: updated.autoApply } } : {}),
      ...(o.isActive !== updated.isActive ? { isActive: { from: o.isActive, to: updated.isActive } } : {}),
      settings: { from: o.settings, to: input.settings },
    },
    ip: req.ip,
  });
  res.json(await optimizerDTO(updated));
});

budgetOptimizerRouter.delete("/budget-optimizers/:optimizerId", requirePermission("campaigns:edit"), async (req, res) => {
  const o = await findOptimizer(req);
  await prisma.budgetOptimizer.delete({ where: { id: o.id } });
  await audit({ orgId: req.org!.id, workspaceId: o.workspaceId, userId: req.userId, action: "budget_optimizer.deleted", entityType: "budget_optimizer", entityId: o.id, entityName: o.name, ip: req.ip });
  res.status(204).end();
});

/** Plans now instead of waiting for the daily run (with auto-apply on, the moves are applied). */
budgetOptimizerRouter.post("/budget-optimizers/:optimizerId/run", requirePermission("campaigns:edit"), requireFeature("automation_rules"), async (req, res) => {
  const o = await findOptimizer(req);
  try {
    const p = await runBudgetOptimizer(o.id, { userId: req.userId });
    res.json((await proposalDTOs([p]))[0]);
  } catch (err) {
    if (err instanceof OptimizerError) throw badRequest(err.message);
    throw err;
  }
});

async function findProposal(req: Request) {
  const p = await prisma.budgetProposal.findFirst({ where: { id: String(req.params.proposalId), workspaceId: req.workspace!.id } });
  if (!p) throw notFound("Proposal");
  return p;
}

/** Approves every waiting move of a proposal, cuts first, each through the normal approval (audited, applied on the platform). */
budgetOptimizerRouter.post("/budget-proposals/:proposalId/approve-all", requirePermission("campaigns:edit"), async (req, res) => {
  const p = await findProposal(req);
  const [dto] = await proposalDTOs([p]);
  // Balanced pairs are approved one pair at a time (cut-only ones first); older proposals move by move, cuts first.
  const pairs = dto!.pairs.filter((x) => x.status === "pending");
  const waiting: { suggestionId: string; campaignName: string }[] = pairs.length
    ? [...pairs]
        .sort((a, b) => Number(!a.from) - Number(!b.from) || Number(Boolean(a.to)) - Number(Boolean(b.to)))
        .map((x) => ({ suggestionId: (x.from ?? x.to)!.suggestionId, campaignName: [x.from?.campaignName, x.to?.campaignName].filter(Boolean).join(" → ") }))
    : dto!.moves.filter((m) => m.status === "pending" && m.suggestionId).sort((a, b) => a.changePct - b.changePct).map((m) => ({ suggestionId: m.suggestionId!, campaignName: m.campaignName }));
  if (!waiting.length) throw badRequest("Nothing in this proposal is waiting for approval.");
  const errors: { campaignName: string; error: string }[] = [];
  for (const m of waiting) {
    try {
      await approveSuggestion(req.workspace!.id, m.suggestionId, req.userId!);
    } catch (err) {
      errors.push({ campaignName: m.campaignName, error: err instanceof SuggestionError || err instanceof Error ? err.message : String(err) });
    }
  }
  const fresh = await prisma.budgetProposal.findUniqueOrThrow({ where: { id: p.id } });
  const body: { proposal: BudgetProposalDTO; errors: typeof errors } = { proposal: (await proposalDTOs([fresh]))[0]!, errors };
  res.json(body);
});

budgetOptimizerRouter.post("/budget-proposals/:proposalId/dismiss-all", requirePermission("campaigns:edit"), async (req, res) => {
  const p = await findProposal(req);
  const pending = await prisma.ruleSuggestion.findMany({ where: { proposalId: p.id, status: "PENDING" }, select: { id: true } });
  for (const s of pending) await dismissSuggestion(req.workspace!.id, s.id, req.userId!);
  await audit({ orgId: req.org!.id, workspaceId: p.workspaceId, userId: req.userId, action: "budget_optimizer.dismissed", entityType: "budget_optimizer", entityId: p.optimizerId, entityName: p.summary.slice(0, 120), ip: req.ip });
  const fresh = await prisma.budgetProposal.findUniqueOrThrow({ where: { id: p.id } });
  res.json((await proposalDTOs([fresh]))[0]);
});
