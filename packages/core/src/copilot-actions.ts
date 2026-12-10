/**
 * The copilot's suggested actions. The model only proposes; the server checks every id against the
 * workspace and the person's rights, and a click turns a proposal into an "ask first" suggestion
 * (Automations → waiting for approval) or a notify-only alert rule. The copilot never pauses a campaign
 * or an ad, or moves a budget, by itself. A budget shift is one balanced pair (cut + increase, approved together).
 */
import { randomBytes } from "node:crypto";
import { num, prisma, type Prisma } from "@ashniva/db";
import {
  ENTITY_ACTIONS,
  RULE_METRICS,
  RULE_OPERATORS,
  can,
  planHasFeature,
  type CopilotActionDTO,
  type CopilotActionProposal,
  type CopilotAnswerPayload,
  type EntityAction,
  type RuleAction,
  type RuleMetric,
  type RuleOperator,
} from "@ashniva/shared";
import { clip } from "./ai-metered";
import { audit } from "./audit";
import { connectors } from "./connectors";
import type { CopilotContext } from "./copilot-tools";

const ENTITY_ACTION_TYPES = new Set<string>(ENTITY_ACTIONS);

export class CopilotActionError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The hidden "ask first" rule copilot suggestions hang off. It is off, so it never runs by itself. */
export const COPILOT_RULE_NAME = "AI Copilot suggestions";

/** Whether this person may turn copilot suggestions into approvals: campaigns:edit and a plan with automations. */
export const copilotCanAct = (ctx: Pick<CopilotContext, "role" | "plan">) => can(ctx.role, "campaigns:edit") && planHasFeature(ctx.plan, "automation_rules");

const OP_TEXT: Record<RuleOperator, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤" };
const METRIC_TEXT: Record<RuleMetric, string> = { spend: "spend", impressions: "impressions", clicks: "clicks", ctr: "CTR", cpc: "CPC", cpm: "CPM", conversions: "conversions", cpa: "cost per conversion", roas: "ROAS" };

/** Proposals from the model, checked and labelled; anything that doesn't hold up is dropped. */
export async function resolveCopilotActions(ctx: CopilotContext, proposals: CopilotActionProposal[]): Promise<CopilotActionDTO[]> {
  if (!copilotCanAct(ctx) || proposals.length === 0) return [];
  const ids = [...new Set(proposals.flatMap((p) => [p.campaignId, p.toCampaignId]).filter((x) => x && x.length <= 60))];
  const campaigns = ids.length
    ? await prisma.campaign.findMany({ where: { id: { in: ids }, adAccount: { workspaceId: ctx.workspaceId } }, select: { id: true, name: true, platform: true, status: true, dailyBudget: true, adAccountId: true } })
    : [];
  const byId = new Map(campaigns.map((c) => [c.id, c]));
  const adIds = [...new Set(proposals.map((p) => p.adId).filter((x) => x && x.length <= 60))];
  const ads = adIds.length
    ? await prisma.ad.findMany({ where: { id: { in: adIds }, adAccount: { workspaceId: ctx.workspaceId } }, select: { id: true, name: true, status: true, campaignId: true, campaign: { select: { name: true, platform: true } }, adAccount: { select: { connection: { select: { mode: true } } } } } })
    : [];
  const adsById = new Map(ads.map((a) => [a.id, a]));
  // Only platforms whose connector can pause a single ad get the button.
  const adStatusPlatforms = new Set(ads.filter((a) => connectors().get(a.campaign.platform, a.adAccount.connection.mode).setAdStatus).map((a) => a.campaign.platform));
  const out: CopilotActionDTO[] = [];
  const seen = new Set<string>();
  for (const p of proposals.slice(0, 3)) {
    const reason = clip(p.reason, 200);
    const id = randomBytes(6).toString("hex");
    if (p.type === "pause_campaign") {
      const c = byId.get(p.campaignId);
      if (!c || c.status !== "ACTIVE") continue;
      const key = `pause|${c.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id, type: "pause_campaign", campaignId: c.id, campaignName: c.name, platform: c.platform, label: `Pause “${clip(c.name, 60)}”`, reason, status: "proposed", href: null });
    } else if (p.type === "pause_ad") {
      const ad = p.adId ? adsById.get(p.adId) : undefined;
      if (!ad || ad.status !== "ACTIVE" || !adStatusPlatforms.has(ad.campaign.platform)) continue;
      const key = `pause_ad|${ad.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id, type: "pause_ad", campaignId: ad.campaignId, campaignName: ad.campaign.name, adId: ad.id, adName: ad.name, platform: ad.campaign.platform, label: `Pause ad “${clip(ad.name, 50)}”`, reason, status: "proposed", href: null });
    } else if (p.type === "shift_budget") {
      const from = byId.get(p.campaignId);
      const to = byId.get(p.toCampaignId);
      if (!from || !to || from.id === to.id || from.adAccountId !== to.adAccountId) continue;
      if (from.dailyBudget == null || to.dailyBudget == null || num(from.dailyBudget) <= 0 || num(to.dailyBudget) <= 0) continue;
      const percent = Math.round(Math.min(50, Math.max(5, Number.isFinite(p.percent) ? p.percent : 20)));
      const key = `shift|${from.id}|${to.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id, type: "shift_budget", campaignId: from.id, campaignName: from.name, toCampaignId: to.id, toCampaignName: to.name, platform: from.platform, percent, label: `Move ${percent}% of “${clip(from.name, 40)}” budget to “${clip(to.name, 40)}”`, reason, status: "proposed", href: null });
    } else if (p.type === "create_alert") {
      const metric = (RULE_METRICS as readonly string[]).includes(p.metric) ? (p.metric as RuleMetric) : null;
      const operator = (RULE_OPERATORS as readonly string[]).includes(p.operator) ? (p.operator as RuleOperator) : null;
      if (!metric || !operator || !Number.isFinite(p.value) || p.value < 0) continue;
      const c = p.campaignId ? byId.get(p.campaignId) : null;
      if (p.campaignId && !c) continue;
      const value = Math.round(p.value * 100) / 100;
      out.push({
        id,
        type: "create_alert",
        campaignId: c?.id ?? null,
        campaignName: c?.name ?? null,
        metric,
        operator,
        value,
        label: `Alert me when ${METRIC_TEXT[metric]} ${OP_TEXT[operator]} ${value}${c ? ` on “${clip(c.name, 40)}”` : ""}`,
        reason,
        status: "proposed",
        href: null,
      });
    }
  }
  return out;
}

async function copilotRule(ctx: CopilotContext, tx: Prisma.TransactionClient) {
  const found = await tx.rule.findFirst({ where: { workspaceId: ctx.workspaceId, name: COPILOT_RULE_NAME, isActive: false, requireApproval: true }, select: { id: true } });
  if (found) return found.id;
  const made = await tx.rule.create({
    data: {
      orgId: ctx.orgId,
      workspaceId: ctx.workspaceId,
      name: COPILOT_RULE_NAME,
      isActive: false,
      requireApproval: true,
      scope: { platforms: [], campaignIds: [], minSpend: 0 },
      conditionLogic: "ALL",
      // Never true: this rule exists only to carry the copilot's suggestions into the approval list.
      conditions: [{ metric: "spend", operator: "lt", value: 0 }],
      actions: [{ type: "NOTIFY" }],
      createdById: ctx.userId,
      nextRunAt: null,
    },
    select: { id: true },
  });
  return made.id;
}

/**
 * Carries out one click on a suggested action: pause and budget moves become pending "ask first"
 * suggestions; an alert becomes a notify-only rule. Only the person who asked can do this, once.
 */
export async function runCopilotAction(ctx: CopilotContext, messageId: string, actionId: string): Promise<CopilotActionDTO> {
  if (!copilotCanAct(ctx)) throw new CopilotActionError(403, "You need permission to edit campaigns, on a plan with automations, to act on suggestions.");
  const msg = await prisma.aiMessage.findFirst({
    where: { id: messageId, role: "assistant", conversation: { userId: ctx.userId, workspaceId: ctx.workspaceId } },
    select: { id: true, payload: true },
  });
  if (!msg) throw new CopilotActionError(404, "That answer no longer exists.");
  const payload = (msg.payload ?? {}) as unknown as CopilotAnswerPayload;
  const action = payload.actions?.find((a) => a.id === actionId);
  if (!action) throw new CopilotActionError(404, "That suggestion no longer exists.");
  if (action.status !== "proposed") return action;

  const base = `/w/${ctx.workspaceId}`;
  const done = await prisma.$transaction(async (tx) => {
    const campaignIds = action.type === "shift_budget" ? [action.campaignId, action.toCampaignId] : action.campaignId ? [action.campaignId] : [];
    const campaigns = campaignIds.length
      ? await tx.campaign.findMany({ where: { id: { in: campaignIds }, adAccount: { workspaceId: ctx.workspaceId } }, select: { id: true, name: true, platform: true, status: true, dailyBudget: true } })
      : [];
    const c = (id: string) => {
      const hit = campaigns.find((x) => x.id === id);
      if (!hit) throw new CopilotActionError(409, "That campaign is no longer in this workspace.");
      return hit;
    };
    if (action.type === "create_alert") {
      const rule = await tx.rule.create({
        data: {
          orgId: ctx.orgId,
          workspaceId: ctx.workspaceId,
          name: clip(`${action.label} (from AI copilot)`, 120),
          isActive: true,
          requireApproval: false,
          scope: { platforms: [], campaignIds: action.campaignId ? [c(action.campaignId).id] : [], minSpend: 0 },
          conditionLogic: "ALL",
          conditions: [{ metric: action.metric, operator: action.operator, value: action.value }],
          actions: [{ type: "NOTIFY", email: true }],
          lookbackDays: 3,
          frequency: "DAILY",
          cooldownHours: 24,
          createdById: ctx.userId,
          nextRunAt: new Date(),
        },
        select: { id: true },
      });
      return { ...action, status: "created" as const, href: `${base}/automations/${rule.id}` };
    }
    const ruleId = await copilotRule(ctx, tx);
    /** Campaign-level suggestions: a newer one replaces any still waiting for the campaign (and its pair). */
    const suggest = async (campaign: (typeof campaigns)[number], actions: RuleAction[], pairKey: string | null = null) => {
      const open = await tx.ruleSuggestion.findMany({ where: { ruleId, campaignId: campaign.id, status: "PENDING" }, select: { id: true, actions: true, pairKey: true } });
      const replaced = open.filter((o) => !(o.actions as { type?: string }[]).some((a) => a.type && ENTITY_ACTION_TYPES.has(a.type)));
      const pairs = replaced.map((o) => o.pairKey).filter((k): k is string => Boolean(k));
      if (replaced.length) await tx.ruleSuggestion.updateMany({ where: { OR: [{ id: { in: replaced.map((o) => o.id) } }, ...(pairs.length ? [{ pairKey: { in: pairs }, status: "PENDING" as const }] : [])] }, data: { status: "EXPIRED", resolvedAt: new Date() } });
      await tx.ruleSuggestion.create({
        data: { ruleId, pairKey, orgId: ctx.orgId, workspaceId: ctx.workspaceId, campaignId: campaign.id, campaignName: campaign.name, platform: campaign.platform, actions: actions as unknown as Prisma.InputJsonValue, values: {} },
      });
    };
    /** One ad's change; a newer one for the same ad replaces the one waiting. */
    const suggestAd = async (campaign: (typeof campaigns)[number], action: EntityAction) => {
      const open = await tx.ruleSuggestion.findMany({ where: { ruleId, campaignId: campaign.id, status: "PENDING" }, select: { id: true, actions: true } });
      const same = open.filter((o) => (o.actions as { entityId?: string }[]).some((a) => a.entityId === action.entityId));
      if (same.length) await tx.ruleSuggestion.updateMany({ where: { id: { in: same.map((o) => o.id) } }, data: { status: "EXPIRED", resolvedAt: new Date() } });
      await tx.ruleSuggestion.create({
        data: { ruleId, orgId: ctx.orgId, workspaceId: ctx.workspaceId, campaignId: campaign.id, campaignName: campaign.name, platform: campaign.platform, actions: [action] as unknown as Prisma.InputJsonValue, values: {} },
      });
    };
    if (action.type === "pause_campaign") {
      await suggest(c(action.campaignId), [{ type: "PAUSE" }]);
    } else if (action.type === "pause_ad") {
      const ad = await tx.ad.findFirst({ where: { id: action.adId, campaignId: action.campaignId }, select: { id: true, name: true } });
      if (!ad) throw new CopilotActionError(409, "That ad is no longer in this campaign.");
      await suggestAd(c(action.campaignId), { type: "PAUSE_AD", entityId: ad.id, entityName: clip(ad.name, 200) });
    } else {
      const from = c(action.campaignId);
      const to = c(action.toCampaignId);
      const fromBudget = from.dailyBudget == null ? 0 : num(from.dailyBudget);
      const toBudget = to.dailyBudget == null ? 0 : num(to.dailyBudget);
      if (fromBudget <= 0 || toBudget <= 0) throw new CopilotActionError(409, "Both campaigns need a daily budget to move money between them.");
      // One balanced pair: the same amount out of one and into the other, approved together (both campaigns
      // are in one ad account, so one currency), so approving it never changes the total budget.
      const amount = Math.round(fromBudget * action.percent) / 100;
      const pairKey = `copilot:${msg.id}:${action.id}`;
      await suggest(from, [{ type: "DECREASE_BUDGET", amount }], pairKey);
      await suggest(to, [{ type: "INCREASE_BUDGET", amount }], pairKey);
    }
    return { ...action, status: "queued" as const, href: `${base}/automations` };
  });

  const actions = (payload.actions ?? []).map((a) => (a.id === actionId ? done : a));
  await prisma.aiMessage.update({ where: { id: msg.id }, data: { payload: { ...payload, actions } as unknown as Prisma.InputJsonValue } });
  await audit({
    orgId: ctx.orgId,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    action: done.type === "create_alert" ? "copilot.alert_created" : "copilot.suggestion_queued",
    entityType: done.type === "create_alert" ? "rule" : "campaign",
    entityId: done.type === "create_alert" ? (done.href?.split("/").pop() ?? null) : done.campaignId,
    entityName: done.label,
    changes: { reason: { from: null, to: done.reason } },
  });
  return done;
}
