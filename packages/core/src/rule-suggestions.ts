import { prisma, type RuleSuggestion } from "@ashniva/db";
import { ruleActionSchema, type RuleAction } from "@ashniva/shared";
import { z } from "zod";
import { audit } from "./audit";
import { campaignWithConnection } from "./campaign-actions";
import { isOrgLocked } from "./entitlements";
import { applyRuleAction } from "./rules";

export class SuggestionError extends Error {}

/** A week without an answer and the moment has passed. */
export const SUGGESTION_TTL_MS = 7 * 86_400_000;

const actionsOf = (s: Pick<RuleSuggestion, "actions">): RuleAction[] => z.array(ruleActionSchema).parse(s.actions);

/** Approves a suggestion: applies its actions to the campaign now, as that person. */
export async function approveSuggestion(workspaceId: string, suggestionId: string, userId: string) {
  const s = await prisma.ruleSuggestion.findFirst({ where: { id: suggestionId, workspaceId }, include: { rule: true, proposal: { include: { optimizer: { select: { name: true } } } } } });
  if (!s) throw new SuggestionError("That suggestion no longer exists.");
  const source = s.rule ? `Rule: ${s.rule.name}` : `Budget optimizer: ${s.proposal?.optimizer.name ?? "removed"}`;
  if (s.status !== "PENDING") throw new SuggestionError(s.status === "APPLIED" ? "This suggestion was already applied." : "This suggestion is no longer open.");
  if (s.createdAt.getTime() < Date.now() - SUGGESTION_TTL_MS) {
    await prisma.ruleSuggestion.updateMany({ where: { id: s.id, status: "PENDING" }, data: { status: "EXPIRED" } });
    throw new SuggestionError("This suggestion has expired.");
  }
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: s.orgId } });
  if (isOrgLocked(org)) throw new SuggestionError("Your organization is read-only until a plan is active.");

  const campaign = await prisma.campaign.findFirst({ where: { id: s.campaignId }, include: campaignWithConnection });
  if (!campaign) {
    await prisma.ruleSuggestion.update({ where: { id: s.id }, data: { status: "FAILED", error: "The campaign is gone.", resolvedAt: new Date(), resolvedById: userId } });
    throw new SuggestionError("That campaign is no longer in your account.");
  }

  // Claimed in one step, so two people approving at once can't apply a budget change twice.
  const claimed = await prisma.ruleSuggestion.updateMany({ where: { id: s.id, status: "PENDING" }, data: { status: "APPLIED", resolvedAt: new Date(), resolvedById: userId } });
  if (claimed.count === 0) throw new SuggestionError("This suggestion is no longer open.");

  const actor = { orgId: s.orgId, workspaceId: s.workspaceId, userId, via: `${source} (approved)` };
  const done: string[] = [];
  try {
    for (const action of actionsOf(s)) {
      const note = await applyRuleAction(campaign, action, actor);
      done.push(note ? `${action.type}: ${note}` : action.type);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.ruleSuggestion.update({ where: { id: s.id }, data: { status: "FAILED", error: message.slice(0, 500), resolvedAt: new Date(), resolvedById: userId } });
    throw new SuggestionError(message);
  }
  // A budget optimizer proposal gets its before/after report a week after its first move is applied.
  if (s.proposalId) await prisma.budgetProposal.updateMany({ where: { id: s.proposalId, appliedAt: null }, data: { appliedAt: new Date(), reportDueAt: new Date(Date.now() + 7 * 86_400_000) } });
  await audit({ orgId: s.orgId, workspaceId: s.workspaceId, userId, action: "rule_suggestion.approved", entityType: "campaign", entityId: s.campaignId, entityName: s.campaignName, changes: { actions: { from: null, to: done }, rule: { from: null, to: s.rule?.name ?? source } } });
  return { applied: done };
}

export async function dismissSuggestion(workspaceId: string, suggestionId: string, userId: string) {
  const s = await prisma.ruleSuggestion.findFirst({ where: { id: suggestionId, workspaceId } });
  if (!s) throw new SuggestionError("That suggestion no longer exists.");
  if (s.status !== "PENDING") return;
  await prisma.ruleSuggestion.update({ where: { id: s.id }, data: { status: "DISMISSED", resolvedAt: new Date(), resolvedById: userId } });
}
