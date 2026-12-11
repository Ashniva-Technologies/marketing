/**
 * Launching a run's drafts: each one through the builder's own launchDraft (validation, structure sync, previews,
 * audit), behind the client approval gate (J4) and spend control (B7), always created PAUSED in phase 1, and never
 * with more budget than the plan gave the platform. One platform failing never stops the others.
 */
import { prisma, type Prisma } from "@ashniva/db";
import { PLATFORM_INFO, isBuilderDraft, type AgentLaunchResult, type AgentPlan, type AgentPlatform, type BuilderDraft, type DraftResult } from "@ashniva/shared";
import { DraftAlreadyLaunchedError, DraftInvalidError, launchDraft } from "../builder";
import { draftApprovalGate } from "../client-work";
import { convert } from "../fx";
import { dayInZone, monthSpendByAccount } from "../spend";
import { formatMoney } from "./plan";

/** Campaign-level budget of a draft (or its ad sets' total when the budget lives on them), with its period. */
export function draftBudget(draft: BuilderDraft): { amount: number; period: "DAILY" | "TOTAL" } {
  const c = draft.campaign;
  const lifetime = (t: unknown) => t === "LIFETIME" || t === "TOTAL";
  if (c.budget != null && c.budget !== "" && (draft.platform !== "META" || c.cbo !== false)) return { amount: Number(c.budget) || 0, period: lifetime(c.budgetType) ? "TOTAL" : "DAILY" };
  const groups = draft.adGroups.map((g) => ({ amount: Number(g.values.budget) || 0, lifetime: lifetime(g.values.budgetType) }));
  return { amount: groups.reduce((a, g) => a + g.amount, 0), period: groups.some((g) => g.lifetime) ? "TOTAL" : "DAILY" };
}

const resultOf = (platform: AgentPlatform, draftId: string, ok: boolean, message: string, extra: Partial<AgentLaunchResult> = {}): AgentLaunchResult => ({ platform, draftId, ok, paused: true, message, campaignIds: [], ...extra });

async function launchedResult(platform: AgentPlatform, draftId: string, results: unknown): Promise<AgentLaunchResult> {
  const list = (Array.isArray(results) ? results : []) as DraftResult[];
  const r = list[0];
  if (!r?.ok) return resultOf(platform, draftId, false, r?.error ?? "The platform refused the campaign.");
  const ids = list.map((x) => x.campaignId).filter((x): x is string => Boolean(x));
  const campaigns = ids.length ? await prisma.campaign.findMany({ where: { id: { in: ids } }, select: { status: true } }) : [];
  const paused = campaigns.every((c) => c.status !== "ACTIVE");
  const warn = r.warnings?.length ? ` ${r.warnings.join(" ")}` : "";
  return resultOf(platform, draftId, true, `Created on ${PLATFORM_INFO[platform].name}${paused ? ", paused" : ""}. Turn it on when you're ready.${warn}`, { paused, campaignIds: ids });
}

export interface LaunchInput {
  run: { id: string; orgId: string; workspaceId: string; draftIds: string[]; plan: AgentPlan | null };
  userId: string;
  draftIds?: string[] | null;
  now?: Date;
}

export async function launchRunDrafts(input: LaunchInput): Promise<AgentLaunchResult[]> {
  const { run } = input;
  const now = input.now ?? new Date();
  const wanted = input.draftIds?.length ? run.draftIds.filter((id) => input.draftIds!.includes(id)) : run.draftIds;
  const results: AgentLaunchResult[] = [];
  for (const draftId of wanted) {
    const row = await prisma.campaignDraft.findFirst({ where: { id: draftId, workspaceId: run.workspaceId } });
    if (!row || !isBuilderDraft(row.payload)) {
      results.push(resultOf("META", draftId, false, "This draft was deleted or damaged. Build it again."));
      continue;
    }
    const platform = row.payload.platform as AgentPlatform;
    try {
      if (row.status === "LAUNCHED") {
        results.push(await launchedResult(platform, draftId, row.results));
        continue;
      }
      if (row.status === "LAUNCHING") {
        results.push(resultOf(platform, draftId, false, "This campaign is being launched right now."));
        continue;
      }
      let draft = row.payload as BuilderDraft;
      // Phase 1: always created paused. Fix the draft itself so the builder shows the truth.
      if (draft.campaign.launchStatus !== "PAUSED") {
        draft = { ...draft, campaign: { ...draft.campaign, launchStatus: "PAUSED" } };
        await prisma.campaignDraft.update({ where: { id: row.id }, data: { payload: draft as unknown as Prisma.InputJsonValue } });
      }

      // Never more than the plan's share (someone may have raised it in the builder).
      const allocation = run.plan?.allocations.find((a) => a.adAccountId === draft.adAccountId) ?? run.plan?.allocations.find((a) => a.platform === platform);
      const account = await prisma.adAccount.findFirst({ where: { id: draft.adAccountId, workspaceId: run.workspaceId }, select: { id: true, currency: true, timezone: true } });
      if (allocation && account && run.plan) {
        const planCurrency = run.plan.currency ?? account.currency;
        const cap = account.currency === planCurrency ? allocation.budget : await convert(allocation.budget, planCurrency, account.currency, dayInZone(now, account.timezone)).catch(() => null);
        const b = draftBudget(draft);
        const planPeriod = run.plan.period ?? "DAILY";
        const days = run.plan.days ?? null;
        const comparable = b.period === planPeriod ? b.amount : b.period === "TOTAL" && days ? b.amount / days : b.period === "DAILY" && days ? b.amount * days : null;
        if (cap != null && comparable != null && comparable > cap * 1.005) {
          results.push(resultOf(platform, draftId, false, `The budget in this draft (${formatMoney(b.amount, account.currency)}) is more than the plan gave ${PLATFORM_INFO[platform].name} (${formatMoney(cap, account.currency)}). Lower it in the builder, or change the plan.`));
          continue;
        }
      }

      // Spend control: an account already stopped for reaching its monthly budget gets nothing new.
      if (account) {
        const sb = await prisma.spendBudget.findUnique({ where: { adAccountId: account.id } });
        if (sb) {
          const month = (await monthSpendByAccount([account], now)).get(account.id);
          if ((month && month.spend >= Number(sb.monthlyLimit)) || (sb.pausedAt && sb.alertedMonth === month?.month)) {
            results.push(resultOf(platform, draftId, false, `This ad account has reached its monthly budget of ${formatMoney(Number(sb.monthlyLimit), account.currency)} (Spend & billing). Raise the budget there first.`));
            continue;
          }
        }
      }

      // Client approval (J4): the exact version must be approved; Ashniva never overrides.
      const gate = await draftApprovalGate({ id: row.id, name: row.name, payload: draft });
      if (gate.blocked && gate.approval) {
        results.push(
          resultOf(
            platform,
            draftId,
            false,
            gate.stale
              ? "This draft changed after the client approved it. Send the client the new version first."
              : gate.approval.status === "CHANGES_REQUESTED"
                ? "The client asked for changes. Send them a new version and wait for their approval."
                : "This draft is waiting for the client's approval.",
          ),
        );
        continue;
      }

      const launched = await launchDraft(row.id, input.userId);
      results.push(await launchedResult(platform, draftId, launched.results));
    } catch (err) {
      if (err instanceof DraftAlreadyLaunchedError) {
        const fresh = await prisma.campaignDraft.findUnique({ where: { id: draftId } });
        results.push(fresh?.status === "LAUNCHED" ? await launchedResult(platform, draftId, fresh.results) : resultOf(platform, draftId, false, err.message));
      } else if (err instanceof DraftInvalidError) {
        results.push(resultOf(platform, draftId, false, `Not ready yet: ${err.issues[0]?.message ?? err.message}${err.issues.length > 1 ? ` (and ${err.issues.length - 1} more)` : ""}`));
      } else {
        console.error("[agent] launch failed", draftId, err);
        results.push(resultOf(platform, draftId, false, err instanceof Error ? err.message : "The launch failed."));
      }
    }
  }
  return results;
}
