/**
 * Shared plumbing for the copilot, ad copy variants and recording summaries: whether AI may run for an
 * organization, one metered call (balance check, call, token charge), and a swappable model call so tests
 * never reach a real AI service.
 */
import { prisma } from "@ashniva/db";
import { PRICING, planHasFeature, type AiFeatureKey, type PlanId } from "@ashniva/shared";
import type { z } from "zod";
import { AiError, aiAvailable, aiGenerateJson, type AiCallResult, type AiImage } from "./ai-client";
import { assertAiTokens, chargeAiUsage } from "./ai-tokens";
import { isOrgLocked } from "./entitlements";

export type AiJsonCall = <S extends z.ZodType>(opts: { schema: S; system: string; prompt: string; maxTokens?: number; images?: AiImage[] }) => Promise<AiCallResult<z.infer<S>>>;

export interface AiCaller {
  orgId: string;
  workspaceId: string;
  userId?: string | null;
}

/** Why AI can't run for this organization right now, or null when it can. */
export async function aiBlockedReason(orgId: string, hasOverride: boolean, now = new Date()): Promise<string | null> {
  if (!hasOverride && !aiAvailable()) return "AI isn't switched on for this server yet. The platform administrator needs to add an AI key.";
  const blocked = await assistantBlockedReason(orgId, now);
  if (blocked) return blocked;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { aiTokenBalance: true } });
  return org && org.aiTokenBalance < PRICING.aiMinBalance ? "Your organization is out of AI tokens." : null;
}

/** Why the organization can't use the assistant at all, even for answers that cost nothing. */
export async function assistantBlockedReason(orgId: string, now = new Date()): Promise<string | null> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } });
  if (!org || isOrgLocked(org, now)) return "Your organization is read-only until a plan is active.";
  return planHasFeature(org.plan as PlanId, "ai_assistant") ? null : "Your plan doesn't include the AI assistant.";
}

/** One model call that checks the balance first and charges what it used. Throws AiError / EntitlementError. */
export async function meteredAiCall<S extends z.ZodType>(
  caller: AiCaller,
  feature: AiFeatureKey,
  override: AiJsonCall | null,
  opts: { schema: S; system: string; prompt: string; maxTokens?: number; images?: AiImage[] },
): Promise<AiCallResult<z.infer<S>>> {
  if (!override && !aiAvailable()) throw new AiError(503, "AI_NOT_CONFIGURED", "AI isn't available on this deployment yet. Ask the platform administrator to add an AI key.");
  await assertAiTokens(caller.orgId);
  const call: AiJsonCall = override ?? aiGenerateJson;
  const r = await call(opts);
  await chargeAiUsage({ orgId: caller.orgId, feature, model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens, userId: caller.userId ?? null, workspaceId: caller.workspaceId });
  return r;
}

/** Trims text for a prompt or a label: collapses whitespace and cuts at `max` characters. */
export const clip = (s: string | null | undefined, max: number) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Removes things that look like contact details or long numbers (emails, phone numbers, card-like digits). */
export const scrubPersonal = (s: string) =>
  s
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[number]");
