/**
 * The life of an agent run: brief → questions → plan → build (worker) → review → launch (worker), every step a
 * chat message, every build/launch step a stored progress event (published live on Redis, replayable from the
 * table). Status claims keep a retried or doubled job from doing the work twice.
 */
import { prisma, type AgentMessage, type AgentRun, type Prisma } from "@ashniva/db";
import {
  AGENT_PLATFORMS,
  AGENT_RUNS_PER_DAY,
  COUNTRIES,
  PLATFORM_INFO,
  agentSettingsSchema,
  type AgentBrief,
  type AgentEvent,
  type ApprovalStatus,
  type AgentLaunchResult,
  type AgentMessageDto,
  type AgentMessageKind,
  type AgentPlan,
  type AgentPlatform,
  type AgentQuestion,
  type AgentReview,
  type AgentReviewDraft,
  type AgentRunDto,
  type AgentRunListItem,
  type AgentRunStatus,
  type AgentSettingsDto,
  type BuilderDraft,
} from "@ashniva/shared";
import type { z } from "zod";
import { aiBlockedReason, clip, type AiCaller } from "../ai-metered";
import { AiError } from "../ai-client";
import { audit } from "../audit";
import { inspectDraft } from "../builder";
import { draftApprovalGate } from "../client-work";
import { EntitlementError } from "../entitlements";
import { dayInZone } from "../spend";
import { detectLanguage, parseBrief } from "./brief";
import { buildPlatformDraft, regenerateNodes, reviewOf, type WhyNotes } from "./build";
import { AgentError, agentAi, enqueueAgentJob, publishAgentEvent } from "./infra";
import { launchRunDrafts } from "./launch";
import { detectSpecialCategories, planCampaign } from "./plan";
import { applyAnswers, missingQuestions, type QuestionContext } from "./questions";

export interface AgentActor {
  orgId: string;
  workspaceId: string;
  userId: string;
}

type Workspace = { id: string; orgId: string; name: string; currency: string; timezone: string };

const caller = (run: Pick<AgentRun, "orgId" | "workspaceId" | "userId">): AiCaller => ({ orgId: run.orgId, workspaceId: run.workspaceId, userId: run.userId });

// ───────── Settings ─────────

const LANGS = ["en", "hi", "hinglish"] as const;

export async function getAgentSettings(workspaceId: string): Promise<AgentSettingsDto> {
  const s = await prisma.agentSettings.findUnique({ where: { workspaceId } });
  return {
    startPaused: true,
    defaultPlatforms: (s?.defaultPlatforms ?? []).filter((p): p is AgentPlatform => (AGENT_PLATFORMS as readonly string[]).includes(p)),
    language: (LANGS as readonly string[]).includes(s?.language ?? "") ? (s!.language as AgentSettingsDto["language"]) : "hinglish",
  };
}

export async function saveAgentSettings(workspaceId: string, input: z.infer<typeof agentSettingsSchema>): Promise<AgentSettingsDto> {
  await prisma.agentSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, defaultPlatforms: input.defaultPlatforms ?? [], language: input.language ?? "hinglish" },
    update: { ...(input.defaultPlatforms ? { defaultPlatforms: input.defaultPlatforms } : {}), ...(input.language ? { language: input.language } : {}) },
  });
  return getAgentSettings(workspaceId);
}

// ───────── Messages and events ─────────

const toMessageDto = (m: AgentMessage): AgentMessageDto => ({ id: m.id, role: m.role === "user" ? "user" : "tara", kind: m.kind as AgentMessageKind, text: m.text, data: m.data ?? null, createdAt: m.createdAt.toISOString() });

/** SSE cursor of a stored row: its time and id, so equal timestamps are never skipped or repeated. */
export const eventCursor = (m: Pick<AgentMessage, "id" | "createdAt">) => `${m.createdAt.toISOString()}|${m.id}`;

/** A stored row as the event the stream sends. */
export function eventOf(m: AgentMessage): AgentEvent {
  if (m.kind === "progress" && m.data && typeof m.data === "object" && "type" in (m.data as object)) return { ...(m.data as unknown as AgentEvent), id: eventCursor(m) };
  return { type: "message", message: toMessageDto(m), at: m.createdAt.toISOString(), id: eventCursor(m) };
}

async function say(runId: string, kind: AgentMessageKind, text: string, data: unknown = null, role: "user" | "tara" = "tara") {
  const m = await prisma.agentMessage.create({ data: { runId, role, kind, text: clip(text, 4000), data: (data ?? undefined) as Prisma.InputJsonValue | undefined } });
  await publishAgentEvent(runId, { cursor: eventCursor(m), event: eventOf(m) });
  return m;
}

/** Stores and publishes one progress event (status changes, build steps, errors). */
export async function emitAgentEvent(runId: string, event: AgentEvent) {
  const text = event.type === "status" ? `Status: ${event.status}` : event.type === "step" ? `${event.platform} ${event.step} ${event.state}${event.detail ? `: ${event.detail}` : ""}` : event.type === "error" ? event.message : "";
  const m = await prisma.agentMessage.create({ data: { runId, role: "tara", kind: "progress", text: clip(text, 1000), data: event as unknown as Prisma.InputJsonValue } });
  await publishAgentEvent(runId, { cursor: eventCursor(m), event: { ...event, id: eventCursor(m) } });
  return m;
}

/** Events after a cursor (or an ISO time), oldest first, for a reconnecting stream. */
export async function agentEventsAfter(runId: string, after: string | null, limit = 500) {
  let where: Prisma.AgentMessageWhereInput = { runId };
  if (after) {
    const [iso, id] = after.split("|");
    const at = new Date(iso ?? "");
    if (!Number.isNaN(at.getTime())) where = id ? { runId, OR: [{ createdAt: { gt: at } }, { createdAt: at, id: { gt: id } }] } : { runId, createdAt: { gt: at } };
  }
  const rows = await prisma.agentMessage.findMany({ where, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: limit });
  return rows.map((m) => ({ cursor: eventCursor(m), event: eventOf(m) }));
}

async function setStatus(runId: string, status: AgentRunStatus, data: Prisma.AgentRunUpdateInput = {}) {
  await prisma.agentRun.update({ where: { id: runId }, data: { ...data, status } });
  await emitAgentEvent(runId, { type: "status", status, at: new Date().toISOString() });
}

/** Moves a run from one status to another only if nobody else did first. */
async function claim(runId: string, from: AgentRunStatus[], to: AgentRunStatus, data: Prisma.AgentRunUpdateManyMutationInput = {}) {
  const r = await prisma.agentRun.updateMany({ where: { id: runId, status: { in: from } }, data: { ...data, status: to } });
  if (r.count === 1) await emitAgentEvent(runId, { type: "status", status: to, at: new Date().toISOString() });
  return r.count === 1;
}

// ───────── DTOs ─────────

export function toRunDto(run: AgentRun, messages: AgentMessage[]): AgentRunDto {
  return {
    id: run.id,
    status: run.status,
    title: run.title,
    brief: (run.brief ?? {}) as AgentBrief,
    plan: (run.plan as AgentPlan | null) ?? null,
    review: (run.review as AgentReview | null) ?? null,
    launch: (run.launch as AgentLaunchResult[] | null) ?? null,
    messages: messages.map(toMessageDto),
    tokensUsed: run.tokensUsed,
    error: run.error,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
    questions: run.status === "ASKING" ? ((run.questions as AgentQuestion[] | null) ?? []) : [],
    draftIds: run.draftIds,
  };
}

/** A run of this workspace (any member who can view may read it). */
export async function findRun(workspaceId: string, runId: string) {
  const run = await prisma.agentRun.findFirst({ where: { id: runId, workspaceId } });
  if (!run) throw new AgentError(404, "NOT_FOUND", "Run not found.");
  return run;
}

export async function runDto(workspaceId: string, runId: string, opts: { refresh?: boolean } = {}): Promise<AgentRunDto> {
  let run = await findRun(workspaceId, runId);
  if (opts.refresh && run.review && ["REVIEW", "DONE"].includes(run.status)) {
    const review = await refreshReview(run);
    run = await prisma.agentRun.update({ where: { id: run.id }, data: { review: review as unknown as Prisma.InputJsonValue } });
  }
  const messages = await prisma.agentMessage.findMany({ where: { runId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 1000 });
  return toRunDto(run, messages);
}

export async function listRuns(workspaceId: string): Promise<AgentRunListItem[]> {
  const rows = await prisma.agentRun.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, title: true, status: true, createdAt: true } });
  return rows.map((r) => ({ id: r.id, title: r.title, status: r.status, createdAt: r.createdAt.toISOString() }));
}

// ───────── Context ─────────

async function workspaceOf(workspaceId: string): Promise<Workspace> {
  return prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { id: true, orgId: true, name: true, currency: true, timezone: true } });
}

const countryOf = (ws: Workspace) => (ws.currency === "INR" || /Kolkata|Calcutta/.test(ws.timezone) ? "IN" : (COUNTRIES.find((c) => ws.timezone.includes(c.name.replace(/\s+/g, "_")))?.code ?? "IN"));

async function questionContext(ws: Workspace, language: QuestionContext["language"]): Promise<QuestionContext> {
  const [accounts, settings] = await Promise.all([
    prisma.adAccount.findMany({ where: { workspaceId: ws.id, platform: { in: [...AGENT_PLATFORMS] }, connection: { status: { not: "REVOKED" } } }, select: { platform: true } }),
    getAgentSettings(ws.id),
  ]);
  return { connected: [...new Set(accounts.map((a) => a.platform as AgentPlatform))], currency: ws.currency, countryCode: countryOf(ws), defaultPlatforms: settings.defaultPlatforms, language };
}

/** The person's language for Ashniva's replies: what they wrote in, else the workspace setting. */
async function runLanguage(run: Pick<AgentRun, "id" | "workspaceId">): Promise<"en" | "hi" | "hinglish"> {
  const first = await prisma.agentMessage.findFirst({ where: { runId: run.id, role: "user" }, orderBy: { createdAt: "asc" }, select: { text: true } });
  return first ? detectLanguage(first.text) : (await getAgentSettings(run.workspaceId)).language;
}

const T = (lang: string, en: string, hinglish: string) => (lang === "en" ? en : hinglish);

/** Out of tokens, AI off or a locked plan: a clear refusal before anything is spent. */
async function assertAiReady(orgId: string) {
  const blocked = await aiBlockedReason(orgId, agentAi() !== null);
  if (!blocked) return;
  const code = /tokens/.test(blocked) ? "AI_TOKENS_EXHAUSTED" : /set up/.test(blocked) ? "AI_NOT_CONFIGURED" : "AI_UNAVAILABLE";
  throw new AgentError(code === "AI_NOT_CONFIGURED" ? 503 : 402, code, blocked);
}

/** Readable reason for an AI / entitlement failure. */
function failureMessage(err: unknown) {
  if (err instanceof EntitlementError) return err.message;
  if (err instanceof AiError) return err.message;
  if (err instanceof AgentError) return err.message;
  return "Something went wrong. Please try again.";
}

async function addTokens(runId: string, tokens: number) {
  if (tokens > 0) await prisma.agentRun.update({ where: { id: runId }, data: { tokensUsed: { increment: tokens } } });
}

// ───────── Brief → questions → plan ─────────

async function nextStep(runId: string, ws: Workspace, lang: "en" | "hi" | "hinglish", reply: string) {
  const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: runId } });
  const brief = run.brief as AgentBrief;
  const qctx = await questionContext(ws, lang);
  const questions = missingQuestions(brief, qctx);
  if (questions.length) {
    await prisma.agentRun.update({ where: { id: runId }, data: { questions: questions as unknown as Prisma.InputJsonValue } });
    if (run.status !== "ASKING") await setStatus(runId, "ASKING");
    await say(runId, "questions", [reply, T(lang, "A few quick questions:", "Bas kuch sawaal:")].filter(Boolean).join(" "), questions);
    return;
  }
  await makePlan(run, ws, lang, reply);
}

async function makePlan(run: AgentRun, ws: Workspace, lang: "en" | "hi" | "hinglish", reply: string, shares?: Partial<Record<AgentPlatform, number>>) {
  const settings = await getAgentSettings(ws.id);
  const rawText = (await prisma.agentMessage.findMany({ where: { runId: run.id, role: "user" }, select: { text: true } })).map((m) => m.text).join("\n");
  const { plan, tokens } = await planCampaign(caller(run), agentAi(), { workspace: ws, brief: run.brief as AgentBrief, rawText, defaultPlatforms: settings.defaultPlatforms, language: lang, shares });
  await addTokens(run.id, tokens);
  await prisma.agentRun.update({ where: { id: run.id }, data: { plan: plan as unknown as Prisma.InputJsonValue, questions: [] } });
  if (run.status !== "PLANNED") await setStatus(run.id, "PLANNED");
  const text = plan.allocations.length
    ? [reply, plan.summary ?? T(lang, "Here's the plan. Change anything, or say build.", "Ye raha plan. Kuch badalna ho to batao, warna 'banao' bolo.")].filter(Boolean).join(" ")
    : (plan.warnings[0] ?? T(lang, "There's nothing I can build from this yet.", "Abhi isse kuch nahi ban sakta."));
  await say(run.id, "plan", text, plan);
}

export async function startAgentRun(actor: AgentActor, text: string): Promise<AgentRunDto> {
  const since = new Date(Date.now() - 86_400_000);
  const recent = await prisma.agentRun.count({ where: { userId: actor.userId, createdAt: { gte: since } } });
  if (recent >= AGENT_RUNS_PER_DAY) throw new AgentError(429, "RATE_LIMITED", `You've started ${AGENT_RUNS_PER_DAY} campaign agent runs in the last 24 hours. Try again tomorrow, or open an earlier run.`);
  await assertAiReady(actor.orgId);
  const ws = await workspaceOf(actor.workspaceId);
  const lang = detectLanguage(text);
  const run = await prisma.agentRun.create({ data: { orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, title: clip(text, 60), status: "ASKING", brief: { currency: ws.currency } } });
  await say(run.id, "text", text, null, "user");
  await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "agent.run.started", entityType: "agent_run", entityId: run.id, entityName: run.title });
  try {
    const parsed = await parseBrief(caller(run), agentAi(), text, { today: dayInZone(new Date(), ws.timezone), timezone: ws.timezone, currency: ws.currency });
    await prisma.agentRun.update({ where: { id: run.id }, data: { brief: parsed.brief as Prisma.InputJsonValue, title: parsed.title, tokensUsed: { increment: parsed.tokens } } });
    await nextStep(run.id, ws, lang, parsed.reply);
  } catch (err) {
    await failRun(run.id, err);
  }
  return runDto(actor.workspaceId, run.id);
}

async function failRun(runId: string, err: unknown) {
  if (!(err instanceof AiError || err instanceof EntitlementError || err instanceof AgentError)) console.error("[agent] run failed", runId, err);
  const message = failureMessage(err);
  await prisma.agentRun.update({ where: { id: runId }, data: { status: "FAILED", error: message } });
  await emitAgentEvent(runId, { type: "status", status: "FAILED", at: new Date().toISOString() });
  await say(runId, "error", message);
}

export async function answerAgentRun(actor: AgentActor, runId: string, input: { answers: Record<string, string | string[]>; text?: string }): Promise<AgentRunDto> {
  const run = await findRun(actor.workspaceId, runId);
  if (run.status !== "ASKING") throw new AgentError(409, "CONFLICT", "Ashniva isn't waiting for answers on this run.");
  if (!Object.keys(input.answers).length && !input.text) throw new AgentError(422, "VALIDATION_ERROR", "Answer a question or type a message.");
  const ws = await workspaceOf(actor.workspaceId);
  const lang = await runLanguage(run);
  const questions = (run.questions as AgentQuestion[] | null) ?? [];
  const shown = Object.entries(input.answers)
    .map(([id, v]) => {
      const q = questions.find((x) => x.id === id);
      const vals = Array.isArray(v) ? v : [v];
      return `${vals.map((x) => q?.choices.find((c) => c.value === x)?.label ?? x).join(", ")}`;
    })
    .filter(Boolean);
  await say(run.id, "text", [...shown, input.text].filter(Boolean).join(" · "), { answers: input.answers }, "user");
  const today = dayInZone(new Date(), ws.timezone);
  let brief = applyAnswers(run.brief as AgentBrief, input.answers, today);
  let reply = "";
  if (input.text) {
    await assertAiReady(actor.orgId);
    try {
      const parsed = await parseBrief(caller(run), agentAi(), input.text, { today, timezone: ws.timezone, currency: ws.currency, existing: brief });
      brief = parsed.brief;
      reply = parsed.reply;
      await addTokens(run.id, parsed.tokens);
    } catch (err) {
      await failRun(run.id, err);
      return runDto(actor.workspaceId, run.id);
    }
  }
  await prisma.agentRun.update({ where: { id: run.id }, data: { brief: brief as Prisma.InputJsonValue } });
  try {
    await nextStep(run.id, ws, lang, reply);
  } catch (err) {
    await failRun(run.id, err);
  }
  return runDto(actor.workspaceId, run.id);
}

/** Change the plan before building: budget, shares per platform, or anything in words. */
export async function changeAgentPlan(actor: AgentActor, runId: string, input: { shares?: Partial<Record<AgentPlatform, number>>; budget?: number; text?: string }): Promise<AgentRunDto> {
  const run = await findRun(actor.workspaceId, runId);
  if (run.status !== "PLANNED") throw new AgentError(409, "CONFLICT", "The plan can only be changed before building.");
  if (input.shares) {
    const sum = Object.values(input.shares).reduce((a, b) => a + (b ?? 0), 0);
    if (Math.abs(sum - 1) > 0.011) throw new AgentError(422, "VALIDATION_ERROR", "The shares must add up to 100%.");
  }
  await assertAiReady(actor.orgId);
  const ws = await workspaceOf(actor.workspaceId);
  const lang = await runLanguage(run);
  let brief = run.brief as AgentBrief;
  const said: string[] = [];
  if (input.budget) {
    brief = { ...brief, budget: { amount: input.budget, period: brief.budget?.period ?? "TOTAL" } };
    said.push(`Budget: ${input.budget}`);
  }
  if (input.shares) said.push(Object.entries(input.shares).map(([p, s]) => `${PLATFORM_INFO[p as AgentPlatform].name} ${Math.round((s ?? 0) * 100)}%`).join(", "));
  if (input.text) said.push(input.text);
  await say(run.id, "text", said.join(" · ") || "Change the plan", { change: input }, "user");
  let reply = "";
  try {
    if (input.text) {
      const parsed = await parseBrief(caller(run), agentAi(), input.text, { today: dayInZone(new Date(), ws.timezone), timezone: ws.timezone, currency: ws.currency, existing: brief });
      brief = parsed.brief;
      reply = parsed.reply;
      await addTokens(run.id, parsed.tokens);
    }
    await prisma.agentRun.update({ where: { id: run.id }, data: { brief: brief as Prisma.InputJsonValue } });
    const qctx = await questionContext(ws, lang);
    if (missingQuestions(brief, qctx).length) await nextStep(run.id, ws, lang, reply);
    else await makePlan(await prisma.agentRun.findUniqueOrThrow({ where: { id: run.id } }), ws, lang, reply, input.shares);
  } catch (err) {
    await failRun(run.id, err);
  }
  await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "agent.run.plan_changed", entityType: "agent_run", entityId: run.id, entityName: run.title });
  return runDto(actor.workspaceId, run.id);
}

// ───────── Build ─────────

/** PLANNED → BUILDING and hands the build to the worker (or runs it here when the queue is unreachable). */
export async function requestAgentBuild(actor: AgentActor, runId: string): Promise<AgentRunDto> {
  const run = await findRun(actor.workspaceId, runId);
  const plan = run.plan as AgentPlan | null;
  if (run.status !== "PLANNED" || !plan) throw new AgentError(409, "CONFLICT", run.status === "BUILDING" ? "Ashniva is already building this run." : "Make a plan before building.");
  if (!plan.allocations.length) throw new AgentError(409, "NOTHING_TO_BUILD", plan.warnings[0] ?? "There's nothing to build in this plan.");
  await assertAiReady(actor.orgId);
  if (!(await claim(run.id, ["PLANNED"], "BUILDING", { error: null }))) throw new AgentError(409, "CONFLICT", "Ashniva is already building this run.");
  await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "agent.run.build_requested", entityType: "agent_run", entityId: run.id, entityName: run.title });
  const queued = await enqueueAgentJob({ name: "build", runId: run.id }, `agent-build-${run.id}`);
  if (!queued) void runAgentBuild(run.id, { finalAttempt: true }).catch((err: unknown) => console.error("[agent] inline build failed", err));
  return runDto(actor.workspaceId, run.id);
}

/**
 * The worker's build job. Only a BUILDING run is built; platforms that already have a draft (an earlier attempt)
 * are skipped, so a retry never makes duplicates or charges twice. Returns the final status.
 */
export async function runAgentBuild(runId: string, opts: { finalAttempt?: boolean } = {}): Promise<AgentRunStatus | "skipped"> {
  const run = await prisma.agentRun.findUnique({ where: { id: runId } });
  if (!run || run.status !== "BUILDING") return "skipped";
  const plan = run.plan as unknown as AgentPlan;
  const brief = run.brief as AgentBrief;
  const ws = await workspaceOf(run.workspaceId);
  const lang = await runLanguage(run);
  const currency = plan.currency ?? brief.currency ?? ws.currency;
  const period = plan.period ?? brief.budget?.period ?? "DAILY";
  const rawText = (await prisma.agentMessage.findMany({ where: { runId, role: "user" }, select: { text: true } })).map((m) => m.text).join("\n");
  const special = detectSpecialCategories(brief, rawText).map((s) => s.meta);
  const prior = ((run.review as AgentReview | null)?.drafts ?? []) as AgentReviewDraft[];
  const reviewDrafts: AgentReviewDraft[] = [...prior];
  const whyStore = (run.review as (AgentReview & { why?: Record<string, WhyNotes> }) | null)?.why ?? {};
  const failures: string[] = [];

  for (const allocation of plan.allocations) {
    const fresh = await prisma.agentRun.findUnique({ where: { id: runId }, select: { status: true, draftIds: true } });
    if (fresh?.status !== "BUILDING") return fresh?.status ?? "skipped";
    if (reviewDrafts.some((d) => d.platform === allocation.platform)) continue;
    const step = async (s: Parameters<Parameters<typeof buildPlatformDraft>[0]["step"]>[0], state: "start" | "done" | "warn", detail?: string) => {
      await emitAgentEvent(runId, { type: "step", platform: allocation.platform, step: s, state, ...(detail ? { detail: clip(detail, 300) } : {}), at: new Date().toISOString() });
    };
    try {
      await assertAiReady(run.orgId);
      const built = await buildPlatformDraft({ caller: caller(run), ai: agentAi(), workspace: ws, brief, title: run.title, language: lang, allocation, period, currency, specialCategories: special, userId: run.userId, step });
      await prisma.agentRun.update({ where: { id: runId }, data: { draftIds: { push: built.draftId }, tokensUsed: { increment: built.tokens } } });
      whyStore[built.draftId] = built.why;
      const { issues } = await inspectDraft(run.workspaceId, built.draft);
      const review = reviewOf({ platform: allocation.platform, draftId: built.draftId, name: String(built.draft.campaign.name ?? run.title), draft: built.draft, why: built.why, issues, warnings: built.warnings, currency: await accountCurrency(built.draft.adAccountId, currency), ...(await mediaOf(run.workspaceId, built.draft)), identityName: ws.name, approval: null });
      reviewDrafts.push(review);
      await prisma.agentRun.update({ where: { id: runId }, data: { review: { drafts: reviewDrafts, why: whyStore } as unknown as Prisma.InputJsonValue } });
    } catch (err) {
      // Passing AI trouble: let the queue retry (drafts already built are kept and skipped next time).
      if (err instanceof AiError && [429, 502, 503].includes(err.status) && err.code !== "AI_NOT_CONFIGURED" && !opts.finalAttempt) throw err;
      const message = failureMessage(err) === "Something went wrong. Please try again." && err instanceof Error ? err.message : failureMessage(err);
      if (!(err instanceof AiError || err instanceof EntitlementError || err instanceof AgentError)) console.error("[agent] build failed", runId, allocation.platform, err);
      failures.push(`${PLATFORM_INFO[allocation.platform].name}: ${message}`);
      await emitAgentEvent(runId, { type: "error", message: `${PLATFORM_INFO[allocation.platform].name}: ${message}`, at: new Date().toISOString() });
      // Out of tokens or AI blocked: stop the whole build cleanly.
      if (err instanceof EntitlementError || (err instanceof AgentError && err.status === 402)) break;
    }
  }

  if (!reviewDrafts.length) {
    const message = failures.join(" ") || "Nothing could be built.";
    await prisma.agentRun.update({ where: { id: runId }, data: { status: "FAILED", error: clip(message, 500) } });
    await emitAgentEvent(runId, { type: "status", status: "FAILED", at: new Date().toISOString() });
    await say(runId, "error", message);
    return "FAILED";
  }
  const review: AgentReview = { drafts: reviewDrafts };
  const blocked = reviewDrafts.reduce((a, d) => a + d.issues.filter((i) => i.level === "error").length, 0);
  await prisma.agentRun.update({ where: { id: runId }, data: { status: "REVIEW", error: failures.length ? clip(failures.join(" "), 500) : null } });
  await emitAgentEvent(runId, { type: "status", status: "REVIEW", at: new Date().toISOString() });
  await say(
    runId,
    "review",
    [
      T(lang, `Drafts are ready on ${reviewDrafts.map((d) => PLATFORM_INFO[d.platform].name).join(" and ")}.`, `${reviewDrafts.map((d) => PLATFORM_INFO[d.platform].name).join(" aur ")} par drafts taiyaar hain.`),
      blocked ? T(lang, `${blocked} thing${blocked > 1 ? "s" : ""} still need${blocked > 1 ? "" : "s"} you before launch.`, `Launch se pehle ${blocked} cheez${blocked > 1 ? "on" : ""} par aapko dekhna hoga.`) : T(lang, "Everything passed the checks.", "Saare checks paas."),
      failures.length ? failures.join(" ") : null,
    ]
      .filter(Boolean)
      .join(" "),
    review,
  );
  await audit({ orgId: run.orgId, workspaceId: run.workspaceId, userId: run.userId, action: "agent.run.built", entityType: "agent_run", entityId: run.id, entityName: run.title, changes: { drafts: { from: null, to: reviewDrafts.map((d) => d.draftId) } } });
  return "REVIEW";
}

/** A failed last attempt of a job leaves the run FAILED with the reason (so it never hangs in BUILDING). */
export async function failAgentJob(runId: string, err: unknown) {
  const run = await prisma.agentRun.findUnique({ where: { id: runId }, select: { status: true } });
  if (!run || !["BUILDING", "LAUNCHING"].includes(run.status)) return;
  if (run.status === "LAUNCHING") {
    await prisma.agentRun.update({ where: { id: runId }, data: { status: "REVIEW", error: failureMessage(err) } });
    await emitAgentEvent(runId, { type: "status", status: "REVIEW", at: new Date().toISOString() });
    await say(runId, "error", failureMessage(err));
    return;
  }
  await failRun(runId, err);
}

async function accountCurrency(adAccountId: string, fallback: string) {
  return (await prisma.adAccount.findUnique({ where: { id: adAccountId }, select: { currency: true } }))?.currency ?? fallback;
}

/** Library files an agent draft uses: URLs for the review cards and PreviewMedia for the ad previews. */
async function mediaOf(workspaceId: string, draft: BuilderDraft) {
  const ids = draft.adGroups.flatMap((g) => g.ads.flatMap((a) => (Array.isArray(a.values.media) ? (a.values.media as string[]) : [])));
  const rows = ids.length ? await prisma.creative.findMany({ where: { id: { in: ids }, workspaceId }, select: { id: true, url: true, type: true, width: true, height: true, name: true } }) : [];
  return {
    imageUrls: new Map(rows.map((r) => [r.id, r.url])),
    media: Object.fromEntries(rows.map((r) => [r.id, { id: r.id, url: r.url, type: r.type, width: r.width, height: r.height, name: r.name }])),
  };
}

/** The review rebuilt from the drafts as they are now (edited in the builder, approvals sent) with Ashniva's notes. */
export async function refreshReview(run: AgentRun): Promise<AgentReview & { why?: Record<string, WhyNotes> }> {
  const stored = (run.review as (AgentReview & { why?: Record<string, WhyNotes> }) | null) ?? { drafts: [] };
  const why = stored.why ?? {};
  const drafts: AgentReviewDraft[] = [];
  const rows = await prisma.campaignDraft.findMany({ where: { id: { in: run.draftIds }, workspaceId: run.workspaceId } });
  for (const id of run.draftIds) {
    const row = rows.find((r) => r.id === id);
    const old = stored.drafts.find((d) => d.draftId === id);
    if (!row) continue;
    const draft = row.payload as unknown as BuilderDraft;
    const { issues } = await inspectDraft(run.workspaceId, row.payload).catch(() => ({ issues: [] }));
    const gate = await draftApprovalGate(row);
    const approval = gate.approval && gate.blocked ? { status: gate.approval.status as ApprovalStatus, approvalId: gate.approval.id, ...(gate.stale ? { stale: true } : {}) } : null;
    const keep = old?.issues.filter((i) => i.level === "warning") ?? [];
    drafts.push({
      ...reviewOf({
        platform: draft.platform as AgentPlatform,
        draftId: id,
        name: row.name,
        draft,
        why: why[id] ?? { campaign: old?.campaign.why ?? "", adGroups: Object.fromEntries((old?.adGroups ?? []).map((g) => [g.key, g.why])) },
        issues: row.status === "LAUNCHED" ? [] : issues,
        warnings: [],
        currency: await accountCurrency(draft.adAccountId, (run.plan as unknown as AgentPlan | null)?.currency ?? "INR"),
        ...(await mediaOf(run.workspaceId, draft)),
        identityName: (await prisma.workspace.findUnique({ where: { id: run.workspaceId }, select: { name: true } }))?.name,
        approval,
      }),
      issues: [...(row.status === "LAUNCHED" ? [] : issues.map((i) => ({ level: "error", message: i.message, ...(i.field ? { field: i.field } : {}), ...(i.nodeKey ? { nodeKey: i.nodeKey } : {}), where: i.level }))), ...keep],
    });
  }
  return { drafts, why };
}

// ───────── Regenerate ─────────

export async function regenerateAgentDraft(actor: AgentActor, runId: string, input: { draftId: string; adGroupKey?: string; adKey?: string; instruction?: string }): Promise<AgentRunDto> {
  const run = await findRun(actor.workspaceId, runId);
  if (run.status !== "REVIEW") throw new AgentError(409, "CONFLICT", "Ads can be rewritten while the run is in review.");
  if (!run.draftIds.includes(input.draftId)) throw new AgentError(404, "NOT_FOUND", "That draft isn't part of this run.");
  if (!input.adGroupKey && !input.adKey) throw new AgentError(422, "VALIDATION_ERROR", "Choose an ad or an ad group to rewrite.");
  const row = await prisma.campaignDraft.findFirst({ where: { id: input.draftId, workspaceId: actor.workspaceId } });
  if (!row) throw new AgentError(404, "NOT_FOUND", "Draft not found.");
  if (row.status === "LAUNCHING" || row.status === "LAUNCHED") throw new AgentError(409, "CONFLICT", "This campaign has already been launched.");
  await assertAiReady(actor.orgId);
  const draft = row.payload as unknown as BuilderDraft;
  let result: Awaited<ReturnType<typeof regenerateNodes>>;
  try {
    result = await regenerateNodes({ caller: { ...actor }, ai: agentAi(), draft, brief: run.brief as AgentBrief, language: await runLanguage(run), adGroupKey: input.adGroupKey, adKey: input.adKey, instruction: input.instruction, workspaceId: actor.workspaceId });
  } catch (err) {
    if (err instanceof AiError || err instanceof EntitlementError) throw err;
    throw new AgentError(422, "UNSUPPORTED", err instanceof Error ? err.message : "Couldn't rewrite that.");
  }
  await prisma.campaignDraft.update({ where: { id: row.id }, data: { payload: draft as unknown as Prisma.InputJsonValue, status: "DRAFT" } });
  const stored = (run.review as (AgentReview & { why?: Record<string, WhyNotes> }) | null) ?? { drafts: [] };
  const why = stored.why ?? {};
  if (why[row.id] && result.why) why[row.id]!.adGroups[result.groupKey] = result.why;
  await prisma.agentRun.update({ where: { id: run.id }, data: { tokensUsed: { increment: result.tokens }, review: { ...stored, why } as unknown as Prisma.InputJsonValue } });
  await say(run.id, "text", input.instruction ? `Rewrite: ${input.instruction}` : "Rewrite this", { regenerate: input }, "user");
  const fresh = await prisma.agentRun.findUniqueOrThrow({ where: { id: run.id } });
  const review = await refreshReview(fresh);
  await prisma.agentRun.update({ where: { id: run.id }, data: { review: review as unknown as Prisma.InputJsonValue } });
  await say(run.id, "review", result.why || "Rewritten.", { drafts: review.drafts });
  await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "agent.run.regenerated", entityType: "agent_run", entityId: run.id, entityName: run.title, changes: { draft: { from: null, to: row.name } } });
  return runDto(actor.workspaceId, run.id);
}

// ───────── Launch ─────────

/** REVIEW → LAUNCHING and hands the launch to the worker (inline when the queue is unreachable). */
export async function requestAgentLaunch(actor: AgentActor, runId: string, draftIds?: string[]): Promise<AgentRunDto> {
  const run = await findRun(actor.workspaceId, runId);
  if (!["REVIEW", "DONE"].includes(run.status)) throw new AgentError(409, "CONFLICT", run.status === "LAUNCHING" ? "This run is launching right now." : "Build and review the drafts first.");
  if (draftIds?.some((id) => !run.draftIds.includes(id))) throw new AgentError(404, "NOT_FOUND", "That draft isn't part of this run.");
  if (!run.draftIds.length) throw new AgentError(409, "NOTHING_TO_BUILD", "This run has no drafts to launch.");
  if (!(await claim(run.id, ["REVIEW", "DONE"], "LAUNCHING", { error: null }))) throw new AgentError(409, "CONFLICT", "This run is launching right now.");
  await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "agent.run.launch_requested", entityType: "agent_run", entityId: run.id, entityName: run.title });
  const queued = await enqueueAgentJob({ name: "launch", runId: run.id, userId: actor.userId, draftIds: draftIds ?? null }, `agent-launch-${run.id}-${Date.now()}`);
  if (!queued) void runAgentLaunch(run.id, actor.userId, draftIds ?? null).catch((err: unknown) => console.error("[agent] inline launch failed", err));
  return runDto(actor.workspaceId, run.id);
}

/** The worker's launch job: only a LAUNCHING run; drafts already launched report their result again. */
export async function runAgentLaunch(runId: string, userId: string, draftIds: string[] | null): Promise<AgentRunStatus | "skipped"> {
  const run = await prisma.agentRun.findUnique({ where: { id: runId } });
  if (!run || run.status !== "LAUNCHING") return "skipped";
  const lang = await runLanguage(run);
  const results = await launchRunDrafts({ run: { id: run.id, orgId: run.orgId, workspaceId: run.workspaceId, draftIds: run.draftIds, plan: run.plan as AgentPlan | null }, userId, draftIds });
  for (const r of results) await emitAgentEvent(runId, { type: "step", platform: r.platform, step: "checks", state: r.ok ? "done" : "warn", detail: clip(r.message, 300), at: new Date().toISOString() });
  // Earlier results for drafts not in this launch stay.
  const previous = ((run.launch as AgentLaunchResult[] | null) ?? []).filter((p) => !results.some((r) => r.draftId === p.draftId));
  const all = [...previous, ...results];
  const allLaunched = run.draftIds.every((id) => all.some((r) => r.draftId === id && r.ok));
  const status: AgentRunStatus = allLaunched ? "DONE" : "REVIEW";
  const okCount = results.filter((r) => r.ok).length;
  await prisma.agentRun.update({ where: { id: runId }, data: { launch: all as unknown as Prisma.InputJsonValue, status, error: okCount === results.length ? null : clip(results.filter((r) => !r.ok).map((r) => `${PLATFORM_INFO[r.platform].name}: ${r.message}`).join(" "), 500) } });
  await emitAgentEvent(runId, { type: "status", status, at: new Date().toISOString() });
  await say(
    runId,
    "launch",
    okCount === results.length
      ? T(lang, `Done! Created paused on ${results.map((r) => PLATFORM_INFO[r.platform].name).join(" and ")}. Turn them on when you're ready.`, `Ho gaya! ${results.map((r) => PLATFORM_INFO[r.platform].name).join(" aur ")} par paused bana diya. Jab ready ho, on kar dena.`)
      : T(lang, `${okCount} of ${results.length} created. The rest need a fix (see below).`, `${results.length} mein se ${okCount} ban gaye. Baaki ko theek karna hoga (neeche dekho).`),
    all,
  );
  await audit({
    orgId: run.orgId,
    workspaceId: run.workspaceId,
    userId,
    action: "agent.run.launched",
    entityType: "agent_run",
    entityId: run.id,
    entityName: run.title,
    changes: { launched: { from: null, to: results.filter((r) => r.ok).map((r) => `${PLATFORM_INFO[r.platform].name} (paused)`) }, failed: { from: null, to: results.filter((r) => !r.ok).map((r) => `${PLATFORM_INFO[r.platform].name}: ${r.message}`) } },
  });
  return status;
}

// ───────── Cancel ─────────

export async function cancelAgentRun(actor: AgentActor, runId: string): Promise<AgentRunDto> {
  const run = await findRun(actor.workspaceId, runId);
  if (!(await claim(run.id, ["ASKING", "PLANNED", "BUILDING", "REVIEW"], "CANCELLED"))) throw new AgentError(409, "CONFLICT", run.status === "LAUNCHING" ? "This run is launching right now." : "This run is already finished.");
  await say(run.id, "text", T(await runLanguage(run), "Stopped. Drafts already built stay in Campaigns → Drafts.", "Ruk gayi. Jo drafts ban chuke hain wo Campaigns → Drafts mein hain."));
  await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "agent.run.cancelled", entityType: "agent_run", entityId: run.id, entityName: run.title });
  return runDto(actor.workspaceId, run.id);
}

/** Statuses after which a run's event stream has nothing more to say. */
export const AGENT_STREAM_DONE: readonly AgentRunStatus[] = ["ASKING", "PLANNED", "REVIEW", "DONE", "FAILED", "CANCELLED"];

