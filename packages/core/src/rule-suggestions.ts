import { prisma, type RuleSuggestion } from "@ashniva/db";
import { isEntityAction, suggestionActionSchema, type RuleAction, type SuggestionAction } from "@ashniva/shared";
import { z } from "zod";
import { audit } from "./audit";
import { campaignWithConnection } from "./campaign-actions";
import { isOrgLocked } from "./entitlements";
import { applyRuleAction, applySuggestionAction } from "./rules";

export class SuggestionError extends Error {}

/** A week without an answer and the moment has passed. */
export const SUGGESTION_TTL_MS = 7 * 86_400_000;

const actionsOf = (s: Pick<RuleSuggestion, "actions">): SuggestionAction[] => z.array(suggestionActionSchema).parse(s.actions);

/** Cuts (and anything that isn't a budget increase) run before the increases they fund. */
const isIncrease = (s: Pick<RuleSuggestion, "actions">) => actionsOf(s).some((a) => a.type === "INCREASE_BUDGET");

/** The undo of a budget step that already went through, when the other half of its pair fails. */
const inverse = (a: SuggestionAction): RuleAction | null =>
  !isEntityAction(a) && a.amount != null && (a.type === "INCREASE_BUDGET" || a.type === "DECREASE_BUDGET") ? { type: a.type === "INCREASE_BUDGET" ? "DECREASE_BUDGET" : "INCREASE_BUDGET", amount: a.amount } : null;

/**
 * Approves a suggestion: applies its actions now, as that person. A suggestion with a pair key is one half
 * of a balanced budget move (a cut and the increase it funds): both halves are claimed together, the cut
 * goes first, and if the increase then fails the cut is undone, so the total daily budget never changes
 * through a partial approval.
 */
export async function approveSuggestion(workspaceId: string, suggestionId: string, userId: string) {
  const s = await prisma.ruleSuggestion.findFirst({ where: { id: suggestionId, workspaceId }, include: { rule: true, proposal: { include: { optimizer: { select: { name: true } } } } } });
  if (!s) throw new SuggestionError("That suggestion no longer exists.");
  const source = s.rule ? `Rule: ${s.rule.name}` : `Budget optimizer: ${s.proposal?.optimizer.name ?? "removed"}`;
  if (s.status !== "PENDING") throw new SuggestionError(s.status === "APPLIED" ? "This suggestion was already applied." : "This suggestion is no longer open.");
  const group = s.pairKey ? await prisma.ruleSuggestion.findMany({ where: { workspaceId, pairKey: s.pairKey }, orderBy: { createdAt: "asc" } }) : [s];
  if (group.some((g) => g.status !== "PENDING")) throw new SuggestionError("The other half of this budget move is no longer open, so this half can't be applied on its own.");
  if (group.some((g) => g.createdAt.getTime() < Date.now() - SUGGESTION_TTL_MS)) {
    await prisma.ruleSuggestion.updateMany({ where: { id: { in: group.map((g) => g.id) }, status: "PENDING" }, data: { status: "EXPIRED" } });
    throw new SuggestionError("This suggestion has expired.");
  }
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: s.orgId } });
  if (isOrgLocked(org)) throw new SuggestionError("Your organization is read-only until a plan is active.");

  const campaigns = await prisma.campaign.findMany({ where: { id: { in: [...new Set(group.map((g) => g.campaignId))] } }, include: campaignWithConnection });
  const gone = group.filter((g) => !campaigns.some((c) => c.id === g.campaignId));
  if (gone.length) {
    await prisma.ruleSuggestion.updateMany({ where: { id: { in: group.map((g) => g.id) }, status: "PENDING" }, data: { status: "FAILED", error: "The campaign is gone.", resolvedAt: new Date(), resolvedById: userId } });
    throw new SuggestionError(`“${gone[0]!.campaignName}” is no longer in your account.`);
  }

  // Claimed in one step (all halves or none), so two people approving at once can't apply a budget change twice.
  const ids = group.map((g) => g.id);
  try {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.ruleSuggestion.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "APPLIED", resolvedAt: new Date(), resolvedById: userId } });
      if (claimed.count !== ids.length) throw new SuggestionError("This suggestion is no longer open.");
    });
  } catch (err) {
    throw err instanceof SuggestionError ? err : new SuggestionError("This suggestion is no longer open.");
  }

  const actor = { orgId: s.orgId, workspaceId: s.workspaceId, userId, via: `${source} (approved)` };
  const ordered = [...group].sort((a, b) => Number(isIncrease(a)) - Number(isIncrease(b)));
  const done: string[] = [];
  const applied: { suggestion: RuleSuggestion; actions: SuggestionAction[] }[] = [];
  for (const [i, g] of ordered.entries()) {
    const campaign = campaigns.find((c) => c.id === g.campaignId)!;
    const ran: SuggestionAction[] = [];
    try {
      for (const action of actionsOf(g)) {
        const note = await applySuggestionAction(campaign, action, actor);
        ran.push(action);
        done.push(`${group.length > 1 ? `${g.campaignName} – ` : ""}${action.type}${note ? `: ${note}` : ""}`);
      }
      applied.push({ suggestion: g, actions: ran });
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 400);
      await prisma.ruleSuggestion.update({ where: { id: g.id }, data: { status: "FAILED", error: message } });
      // The rest of the pair: undo what went through, skip what hasn't run yet.
      let undoFailed = false;
      for (const prev of [...applied, { suggestion: g, actions: ran }]) {
        const undo = prev.actions.map(inverse).filter((a): a is RuleAction => a != null);
        if (!undo.length) continue;
        let note = `Undone because “${g.campaignName}” failed: ${message}`;
        try {
          // Fresh from the database: the step being undone has just changed its budget.
          const c = await prisma.campaign.findUniqueOrThrow({ where: { id: prev.suggestion.campaignId }, include: campaignWithConnection });
          for (const a of undo) await applyRuleAction(c, a, { ...actor, via: `${source} (undone: other half failed)` });
        } catch (undoErr) {
          undoFailed = true;
          note = `Applied, but the other half failed (${message}) and undoing it failed too: ${undoErr instanceof Error ? undoErr.message : String(undoErr)}. Check the budget on the platform.`;
        }
        await prisma.ruleSuggestion.update({ where: { id: prev.suggestion.id }, data: { status: "FAILED", error: note.slice(0, 500) } });
      }
      const skipped = ordered.slice(i + 1).map((x) => x.id);
      if (skipped.length) await prisma.ruleSuggestion.updateMany({ where: { id: { in: skipped } }, data: { status: "FAILED", error: `Not applied because “${g.campaignName}” failed: ${message}`.slice(0, 500) } });
      throw new SuggestionError(group.length > 1 ? `${g.campaignName}: ${message} ${undoFailed ? "Undoing the other half failed too: check the budgets on the platform." : "Nothing in this budget move was changed."}` : message);
    }
  }
  // A budget optimizer proposal gets its before/after report a week after its first move is applied.
  if (s.proposalId) await prisma.budgetProposal.updateMany({ where: { id: s.proposalId, appliedAt: null }, data: { appliedAt: new Date(), reportDueAt: new Date(Date.now() + 7 * 86_400_000) } });
  await audit({ orgId: s.orgId, workspaceId: s.workspaceId, userId, action: "rule_suggestion.approved", entityType: "campaign", entityId: s.campaignId, entityName: group.map((g) => g.campaignName).join(" → "), changes: { actions: { from: null, to: done }, rule: { from: null, to: s.rule?.name ?? source } } });
  return { applied: done, suggestionIds: ids };
}

export async function dismissSuggestion(workspaceId: string, suggestionId: string, userId: string) {
  const s = await prisma.ruleSuggestion.findFirst({ where: { id: suggestionId, workspaceId } });
  if (!s) throw new SuggestionError("That suggestion no longer exists.");
  if (s.status !== "PENDING") return;
  // Both halves of a balanced budget move go together.
  await prisma.ruleSuggestion.updateMany({ where: s.pairKey ? { workspaceId, pairKey: s.pairKey, status: "PENDING" } : { id: s.id }, data: { status: "DISMISSED", resolvedAt: new Date(), resolvedById: userId } });
}
