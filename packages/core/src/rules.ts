/**
 * Automation rule engine. Evaluates each in-scope campaign's metrics over the
 * lookback window and, when the conditions match, applies the rule's actions.
 */
import { num, prisma, type Prisma, type Rule } from "@ashniva/db";
import {
  ACTION_LABELS,
  type RuleAction,
  METRIC_FORMATS,
  OPERATOR_LABELS,
  addDays,
  compare,
  deriveMetrics,
  emptyTotals,
  planHasFeature,
  type MetricTotals,
  type PlanId,
  ruleActionSchema,
  ruleConditionSchema,
  ruleScopeSchema,
  isEntityAction,
  type RuleRunDetail,
  type SuggestionAction,
} from "@ashniva/shared";
import { z } from "zod";
import { campaignWithConnection, changeCampaignBudget, changeCampaignStatus, changeEntityStatus } from "./campaign-actions";
import { isOrgLocked } from "./entitlements";
import { addTotals, convert, fxContext, scaleMoney } from "./fx";
import { notify } from "./notifications";
import { pushToWorkspace } from "./push-notifications";
import { SUGGESTION_TTL_MS } from "./rule-suggestions";
import { todayIn } from "./reports";

const SUM = { impressions: true, clicks: true, spend: true, conversions: true, conversionValue: true, videoViews: true } as const;

export function nextRuleRun(frequency: "HOURLY" | "DAILY", from = new Date()) {
  const next = new Date(from);
  if (frequency === "HOURLY") next.setHours(next.getHours() + 1, 0, 0, 0);
  else next.setDate(next.getDate() + 1);
  return next;
}

export function describeConditions(rule: Pick<Rule, "conditions" | "conditionLogic">, currency: string) {
  const conditions = z.array(ruleConditionSchema).parse(rule.conditions);
  return conditions
    .map((c) => {
      const f = METRIC_FORMATS[c.metric]!;
      const value = ["ctr"].includes(c.metric) ? `${c.value}%` : c.metric === "roas" ? `${c.value}×` : f.format(c.value, currency);
      return `${f.label} ${OPERATOR_LABELS[c.operator]} ${value}`;
    })
    .join(rule.conditionLogic === "ANY" ? " or " : " and ");
}

type CampaignForAction = Parameters<typeof changeCampaignStatus>[0];
export type ActionActor = { orgId: string; workspaceId: string; userId: string | null; via: string };

/**
 * Applies one rule action to one campaign. Throws when the platform or the campaign refuses.
 * Returns a short note for the run history ("10 → 12"), when there is one.
 */
export async function applyRuleAction(c: CampaignForAction, action: RuleAction, actor: ActionActor): Promise<string | undefined> {
  if (action.type === "PAUSE") {
    await changeCampaignStatus(c, "PAUSED", actor);
  } else if (action.type === "ACTIVATE") {
    await changeCampaignStatus(c, "ACTIVE", actor);
  } else if (action.type === "INCREASE_BUDGET" || action.type === "DECREASE_BUDGET") {
    const current = c.dailyBudget == null ? null : num(c.dailyBudget);
    if (current == null) throw new Error("Campaign has no daily budget");
    const sign = action.type === "INCREASE_BUDGET" ? 1 : -1;
    // A balanced move carries the exact amount (ad account currency); rules change by a percentage.
    let next = action.amount != null ? Math.round((current + sign * action.amount) * 100) / 100 : Math.round(current * (1 + (sign * (action.percent ?? 10)) / 100) * 100) / 100;
    if (next <= 0) throw new Error("The cut would leave the campaign without a budget; its budget changed since the move was suggested.");
    // The cap limits how far an increase goes; it never lowers a budget that is already above it.
    if (action.maxBudget) {
      // The cap is entered in the workspace currency; the budget is in the ad account's.
      const { currency } = await prisma.workspace.findUniqueOrThrow({ where: { id: actor.workspaceId! }, select: { currency: true } });
      const cap = await convert(action.maxBudget, currency, c.adAccount.currency, new Date());
      if (cap == null) throw new Error("Exchange rates aren't available, so the budget cap can't be applied.");
      if (next > cap) next = Math.max(current, Math.round(cap * 100) / 100);
    }
    if (next === current) return "Already at the budget cap";
    await changeCampaignBudget(c, next, actor);
    return `${current} → ${next}`;
  }
  return undefined;
}

/** Applies one action of an approved suggestion: a campaign rule action, or an ad / ad group status change. */
export async function applySuggestionAction(c: CampaignForAction, action: SuggestionAction, actor: ActionActor): Promise<string | undefined> {
  if (!isEntityAction(action)) return applyRuleAction(c, action, actor);
  const level = action.type.endsWith("AD_GROUP") ? "AD_GROUP" : "AD";
  const status = action.type.startsWith("PAUSE") ? "PAUSED" : "ACTIVE";
  const changed = await changeEntityStatus(c, level, action.entityId, status, actor);
  return changed ? action.entityName : `${action.entityName}: already ${status === "PAUSED" ? "paused" : "running"}`;
}

export interface EvaluateOptions {
  dryRun?: boolean;
  /** User who triggered a manual run (for the audit log) */
  userId?: string | null;
}

export async function evaluateRule(ruleId: string, opts: EvaluateOptions = {}) {
  const rule = await prisma.rule.findUniqueOrThrow({ where: { id: ruleId }, include: { workspace: true, org: true } });
  const dryRun = Boolean(opts.dryRun);
  const run = await prisma.ruleRun.create({ data: { ruleId, status: "RUNNING", dryRun } });

  try {
    if (!dryRun && isOrgLocked(rule.org)) throw new Error("Organization is on an inactive plan; automation is paused.");
    if (!dryRun && !planHasFeature(rule.org.plan as PlanId, "automation_rules")) throw new Error("Automation rules aren't part of your current plan.");

    const scope = ruleScopeSchema.parse(rule.scope);
    const conditions = z.array(ruleConditionSchema).parse(rule.conditions);
    const actions = z.array(ruleActionSchema).parse(rule.actions);

    const today = todayIn(rule.workspace.timezone);
    const from = addDays(today, -(rule.lookbackDays - 1));
    const accounts = await prisma.adAccount.findMany({
      where: { workspaceId: rule.workspaceId, ...(scope.platforms.length ? { platform: { in: scope.platforms } } : {}) },
      select: { id: true, currency: true },
    });
    const campaigns = await prisma.campaign.findMany({
      where: {
        adAccountId: { in: accounts.map((a) => a.id) },
        status: { in: ["ACTIVE", "PAUSED"] },
        ...(scope.campaignIds.length ? { id: { in: scope.campaignIds } } : {}),
      },
      include: campaignWithConnection,
    });

    // Conditions are entered in the workspace currency, so each account's amounts are converted day by day.
    const fx = await fxContext(rule.workspace.currency, accounts, { from, to: today });
    const usesMoney = scope.minSpend > 0 || conditions.some((c) => ["spend", "cpc", "cpm", "cpa"].includes(c.metric));
    if (usesMoney && fx.info.conversion === "unavailable") throw new Error("Exchange rates aren't available, so amounts can't be compared. The rule will try again.");
    const metricRows = await prisma.metricDaily.groupBy({
      by: ["entityId", "adAccountId", "date"],
      where: {
        level: "CAMPAIGN",
        entityId: { in: campaigns.map((c) => c.id) },
        date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${today}T00:00:00Z`) },
      },
      _sum: SUM,
    });
    const totalsOf = new Map<string, MetricTotals>();
    for (const r of metricRows) {
      const totals = {
        impressions: r._sum.impressions ?? 0,
        clicks: r._sum.clicks ?? 0,
        spend: num(r._sum.spend),
        conversions: num(r._sum.conversions),
        conversionValue: num(r._sum.conversionValue),
        videoViews: r._sum.videoViews ?? 0,
      };
      totalsOf.set(r.entityId, addTotals(totalsOf.get(r.entityId) ?? emptyTotals(), scaleMoney(totals, fx.accountFactor(r.adAccountId, r.date))));
    }
    const metricsOf = new Map([...totalsOf].map(([id, t]) => [id, deriveMetrics(t)]));

    const cooldowns = new Map(
      (await prisma.ruleTarget.findMany({ where: { ruleId } })).map((t) => [t.campaignId, t.lastActionAt]),
    );
    const cooldownCutoff = Date.now() - rule.cooldownHours * 3600_000;

    // In "ask me first" mode a campaign already waiting for a decision isn't suggested again.
    const pending = new Set(
      rule.requireApproval && !dryRun
        ? (await prisma.ruleSuggestion.findMany({ where: { ruleId, status: "PENDING" }, select: { campaignId: true } })).map((s) => s.campaignId)
        : [],
    );
    if (rule.requireApproval && !dryRun) {
      await prisma.ruleSuggestion.updateMany({ where: { ruleId, status: "PENDING", createdAt: { lt: new Date(Date.now() - SUGGESTION_TTL_MS) } }, data: { status: "EXPIRED" } });
    }
    let suggested = 0;
    const details: RuleRunDetail[] = [];
    let evaluated = 0;
    for (const c of campaigns) {
      const m = metricsOf.get(c.id);
      if (!m || m.spend < scope.minSpend) continue;
      // PAUSE only makes sense on active campaigns and ACTIVATE on paused ones.
      if (actions.every((a) => a.type === "PAUSE") && c.status !== "ACTIVE") continue;
      if (actions.every((a) => a.type === "ACTIVATE") && c.status !== "PAUSED") continue;
      if (pending.has(c.id)) continue;
      evaluated++;

      // Ratio metrics are stored as fractions; conditions are entered as percentages.
      const valueOf = (metric: string) => {
        const v = m[metric as keyof typeof m] as number | null;
        return metric === "ctr" && v != null ? v * 100 : v;
      };
      const results = conditions.map((cond) => compare(valueOf(cond.metric), cond.operator, cond.value));
      const matched = rule.conditionLogic === "ANY" ? results.some(Boolean) : results.every(Boolean);
      if (!matched) continue;

      const values = Object.fromEntries(conditions.map((cond) => [cond.metric, valueOf(cond.metric)]));
      const detail: RuleRunDetail = { campaignId: c.id, campaignName: c.name, platform: c.platform, values, actions: [] };
      const last = cooldowns.get(c.id);
      if (last && last.getTime() > cooldownCutoff) {
        detail.actions.push({ type: "SKIPPED", ok: true, detail: `In cooldown until ${new Date(last.getTime() + rule.cooldownHours * 3600_000).toISOString()}` });
        details.push(detail);
        continue;
      }

      const actor = { orgId: rule.orgId, workspaceId: rule.workspaceId, userId: opts.userId ?? null, via: `Rule: ${rule.name}` };
      for (const action of actions) {
        if (dryRun) {
          detail.actions.push({ type: action.type, ok: true, detail: "Would run (preview)" });
          continue;
        }
        if (rule.requireApproval && action.type !== "NOTIFY") {
          detail.actions.push({ type: action.type, ok: true, detail: "Waiting for approval" });
          continue;
        }
        try {
          const note = await applyRuleAction(c, action, actor);
          detail.actions.push({ type: action.type, ok: true, ...(note ? { detail: note } : {}) });
        } catch (err) {
          detail.actions.push({ type: action.type, ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      }

      if (!dryRun && rule.requireApproval) {
        const proposed = actions.filter((a) => a.type !== "NOTIFY");
        if (proposed.length > 0 && !pending.has(c.id)) {
          await prisma.ruleSuggestion.create({
            data: {
              ruleId,
              orgId: rule.orgId,
              workspaceId: rule.workspaceId,
              campaignId: c.id,
              campaignName: c.name,
              platform: c.platform,
              actions: proposed as unknown as Prisma.InputJsonValue,
              values: values as unknown as Prisma.InputJsonValue,
            },
          });
          suggested++;
        }
      }

      if (!dryRun) {
        await prisma.ruleTarget.upsert({
          where: { ruleId_campaignId: { ruleId, campaignId: c.id } },
          create: { ruleId, campaignId: c.id, lastActionAt: new Date() },
          update: { lastActionAt: new Date() },
        });
      }
      details.push(detail);
    }

    const acted = details.filter((d) => d.actions.some((a) => a.type !== "SKIPPED"));
    const notifyAction = actions.find((a) => a.type === "NOTIFY");
    // Campaigns, ad sets or ads this run really paused (not ones waiting for a yes).
    const paused = dryRun || rule.requireApproval ? [] : details.filter((d) => d.actions.some((a) => a.type.startsWith("PAUSE") && a.ok));
    const announce = !dryRun && !(rule.requireApproval && actions.some((a) => a.type !== "NOTIFY")) && notifyAction && acted.length > 0;
    // A rule without a Notify step sends no alert, but people who asked to hear about paused ads still get a push.
    if (!announce && paused.length > 0) {
      const names = paused.slice(0, 5).map((d) => d.campaignName);
      await pushToWorkspace({
        orgId: rule.orgId,
        workspaceId: rule.workspaceId,
        type: "rule.paused",
        title: `Rule “${rule.name}” paused ads`,
        body: `${names.join(", ")}${paused.length > names.length ? ` and ${paused.length - names.length} more` : ""}`,
        link: `/w/${rule.workspaceId}/automations/${rule.id}`,
      }).catch((err) => console.error("[rules] pause push failed", rule.id, err));
    }
    if (announce) {
      const names = acted.slice(0, 5).map((d) => d.campaignName);
      const other = actions.filter((a) => a.type !== "NOTIFY").map((a) => ACTION_LABELS[a.type].toLowerCase());
      await notify({
        orgId: rule.orgId,
        workspaceId: rule.workspaceId,
        type: "rule.triggered",
        adsPaused: paused.length > 0,
        title: `Rule “${rule.name}” matched ${acted.length} ${acted.length === 1 ? "campaign" : "campaigns"}`,
        body: `${describeConditions(rule, rule.workspace.currency)}.${other.length ? ` Actions: ${other.join(", ")}.` : ""} ${names.join(", ")}${acted.length > 5 ? ` and ${acted.length - 5} more` : ""}.`,
        link: `/w/${rule.workspaceId}/automations/${rule.id}`,
        roles: ["OWNER", "ADMIN"],
        userIds: rule.createdById ? [rule.createdById] : [],
        email: Boolean(notifyAction.email),
        emailPref: "ruleAlerts",
      });
    }

    if (!dryRun && suggested > 0) {
      const names = details.filter((d) => d.actions.some((a) => a.detail === "Waiting for approval")).slice(0, 5).map((d) => d.campaignName);
      await notify({
        orgId: rule.orgId,
        workspaceId: rule.workspaceId,
        type: "rule.suggested",
        title: `Rule “${rule.name}” suggests changes to ${suggested} ${suggested === 1 ? "campaign" : "campaigns"}`,
        body: `${describeConditions(rule, rule.workspace.currency)}. Nothing has changed yet: review and approve in Automations. ${names.join(", ")}${suggested > names.length ? ` and ${suggested - names.length} more` : ""}.`,
        link: `/w/${rule.workspaceId}/automations`,
        ctaLabel: "Review suggestions",
        roles: ["OWNER", "ADMIN", "MANAGER"],
        userIds: rule.createdById ? [rule.createdById] : [],
        email: Boolean(actions.find((a) => a.type === "NOTIFY")?.email),
        emailPref: "ruleAlerts",
      });
    }

    const finished = new Date();
    await prisma.ruleRun.update({
      where: { id: run.id },
      data: { status: "SUCCESS", evaluated, matched: details.length, details: details as unknown as Prisma.InputJsonValue, finishedAt: finished },
    });
    if (!dryRun) {
      await prisma.rule.update({ where: { id: ruleId }, data: { lastRunAt: finished, nextRunAt: nextRuleRun(rule.frequency, finished) } });
    }
    return prisma.ruleRun.findUniqueOrThrow({ where: { id: run.id } });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.ruleRun.update({ where: { id: run.id }, data: { status: "FAILED", error: message.slice(0, 1000), finishedAt: new Date() } });
    if (!dryRun) {
      await prisma.rule.update({ where: { id: ruleId }, data: { lastRunAt: new Date(), nextRunAt: nextRuleRun(rule.frequency) } });
    }
    throw err;
  }
}
