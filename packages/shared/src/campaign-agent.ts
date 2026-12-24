/**
 * AI Campaign Agent ("Ashniva"): someone describes the ads they want in plain words, Ashniva asks only what is missing,
 * proposes a plan (platforms, budget split, structure), builds normal builder drafts on each platform, shows a review,
 * and launches only after a person approves. Plan: docs/plans/ai-campaign-agent.md.
 *
 * This file is the contract between the API, the worker and the web app. Phase 1 covers META and GOOGLE.
 */
import { z } from "zod";
import type { AdPreviewData } from "./builder/preview";
import type { ApprovalStatus } from "./client-work";
import { PLATFORMS, type Platform } from "./platforms";

/** Platforms Ashniva can build on in phase 1. */
export const AGENT_PLATFORMS = ["META", "GOOGLE"] as const satisfies readonly Platform[];
export type AgentPlatform = (typeof AGENT_PLATFORMS)[number];

export const AGENT_BRIEF_MAX = 2000;
export const AGENT_MAX_QUESTIONS = 4;
/** Runs a person may start in 24 hours (each run costs AI tokens). */
export const AGENT_RUNS_PER_DAY = 30;

export const AGENT_RUN_STATUSES = ["ASKING", "PLANNED", "BUILDING", "REVIEW", "LAUNCHING", "DONE", "FAILED", "CANCELLED"] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export const AGENT_GOALS = ["LEADS", "SALES", "TRAFFIC", "AWARENESS", "APP_INSTALLS", "STORE_VISITS"] as const;
export type AgentGoal = (typeof AGENT_GOALS)[number];

/** Where people leave their details / land. */
export const AGENT_DESTINATIONS = ["LEAD_FORM", "WEBSITE", "WHATSAPP", "CALL"] as const;
export type AgentDestination = (typeof AGENT_DESTINATIONS)[number];

const place = z.object({ name: z.string().trim().min(1).max(120), countryCode: z.string().length(2).optional() });

/** What Ashniva understood from the brief. Every field is optional until asked; `missingQuestions` decides what to ask. */
export const agentBriefSchema = z.object({
  goal: z.enum(AGENT_GOALS).optional(),
  product: z.string().trim().max(300).optional(),
  offer: z.string().trim().max(300).optional(),
  platforms: z.array(z.enum(PLATFORMS)).max(10).optional(),
  locations: z.array(place).max(25).optional(),
  budget: z.object({ amount: z.number().positive().max(1e9), period: z.enum(["DAILY", "TOTAL"]) }).optional(),
  currency: z.string().length(3).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  ageMin: z.number().int().min(13).max(65).optional(),
  ageMax: z.number().int().min(13).max(65).optional(),
  gender: z.enum(["ALL", "MALE", "FEMALE"]).optional(),
  interests: z.array(z.string().trim().max(80)).max(20).optional(),
  languages: z.array(z.string().trim().max(40)).max(5).optional(),
  destination: z.enum(AGENT_DESTINATIONS).optional(),
  websiteUrl: z.string().url().max(500).optional(),
  /** For calls (destination CALL): the number people call. */
  phone: z.string().trim().min(6).max(30).optional(),
  tone: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(500).optional(),
});
export type AgentBrief = z.infer<typeof agentBriefSchema>;

/** A question Ashniva asks, with tap-to-answer chips. `field` is the brief key the answer fills. */
export interface AgentQuestion {
  id: string;
  field: keyof AgentBrief;
  text: string;
  choices: { value: string; label: string }[];
  /** True when the person may also type their own answer. */
  allowText: boolean;
  multi: boolean;
}

/** One platform's share of the plan. */
export interface AgentAllocation {
  platform: AgentPlatform;
  adAccountId: string;
  adAccountName: string;
  /** Budget in the brief's period and currency. */
  budget: number;
  share: number; // 0..1
  /** Builder setup choice (e.g. Meta objective, Google campaign type) — a key of the platform's builder spec setup. */
  setup: Record<string, unknown>;
  structure: { campaigns: number; adGroups: number; ads: number; summary: string };
  reason: string;
  /** Meta: the places of each ad set (one ad set per group). */
  locationGroups?: string[][];
  /** Google Search: one ad group per theme. */
  themes?: string[];
  /** The ad account's currency when it differs from the plan's (budget is still in the plan's currency). */
  accountCurrency?: string;
}

export interface AgentForecast {
  /** Null when there is not enough history to estimate honestly. */
  results: { low: number; high: number } | null;
  costPerResult: { low: number; high: number } | null;
  basis: string;
}

export interface AgentPlan {
  allocations: AgentAllocation[];
  /** Platforms asked for that Ashniva can't build on, with the reason (not connected, no API, phase 2…). */
  skipped: { platform: Platform; reason: string }[];
  forecast: AgentForecast;
  warnings: string[];
  estimatedTokens: number;
  /** Currency and period of every budget in the plan (the brief's). */
  currency?: string;
  period?: "DAILY" | "TOTAL";
  /** Days the plan runs, when it has an end date. */
  days?: number | null;
  /** Total budget of the plan (sum of allocations, never above the brief's budget). */
  budget?: number;
  /** Ashniva's short note about the plan, in the person's language. */
  summary?: string;
}

export const AGENT_BUILD_STEPS = ["locations", "audience", "copy", "creative", "checks"] as const;
export type AgentBuildStep = (typeof AGENT_BUILD_STEPS)[number];

/** Live progress events (streamed over SSE as `event: progress`). */
export type AgentEvent = (
  | { type: "status"; status: AgentRunStatus; at: string }
  | { type: "step"; platform: AgentPlatform; step: AgentBuildStep; state: "start" | "done" | "warn"; detail?: string; at: string }
  | { type: "message"; message: AgentMessageDto; at: string }
  | { type: "error"; message: string; at: string }
) & {
  /** Unique per stored event (the SSE `id`, usable as `?after=`); for de-duplication. */
  id?: string;
};

export const AGENT_MESSAGE_KINDS = ["text", "questions", "plan", "progress", "review", "launch", "error"] as const;
export type AgentMessageKind = (typeof AGENT_MESSAGE_KINDS)[number];

export interface AgentMessageDto {
  id: string;
  role: "user" | "tara";
  kind: AgentMessageKind;
  text: string;
  /** kind=questions → AgentQuestion[]; plan → AgentPlan; review → AgentReview; launch → AgentLaunchResult[] */
  data: unknown;
  createdAt: string;
}

/** One built draft, as shown on the review board. */
export interface AgentReviewDraft {
  platform: AgentPlatform;
  draftId: string;
  name: string;
  campaign: { name: string; budget: string; why: string };
  adGroups: { key: string; name: string; summary: string; why: string; ads: { key: string; headline: string; body: string; cta: string | null; imageUrl: string | null; finalUrl?: string | null; previewData?: AdPreviewData }[] }[];
  /** Issues left after auto-fix (from validateDraft); launch is blocked while any has level error. */
  issues: { level: string; message: string; field?: string; nodeKey?: string; where?: string }[];
  /** Null when no client approval is needed or it is approved. */
  approval: { status: ApprovalStatus; approvalId: string; /** Approved, but the draft changed since. */ stale?: boolean } | null;
}
export interface AgentReview { drafts: AgentReviewDraft[] }

export interface AgentLaunchResult { platform: AgentPlatform; draftId: string; ok: boolean; paused: boolean; message: string; campaignIds: string[] }

export interface AgentRunDto {
  id: string;
  status: AgentRunStatus;
  title: string;
  brief: AgentBrief;
  plan: AgentPlan | null;
  review: AgentReview | null;
  launch: AgentLaunchResult[] | null;
  messages: AgentMessageDto[];
  tokensUsed: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  /** Open questions while status is ASKING (also in the latest kind=questions message). */
  questions?: AgentQuestion[];
  /** CampaignDraft ids built for this run (open them in the builder: /w/<ws>/campaigns/new?draft=<id>). */
  draftIds?: string[];
}
export interface AgentRunListItem { id: string; title: string; status: AgentRunStatus; createdAt: string }

export interface AgentSettingsDto {
  /** Always true in phase 1: drafts launch paused, and a person turns them on. */
  startPaused: boolean;
  defaultPlatforms: AgentPlatform[];
  /** Ashniva always answers in English. */
  language: "en";
}

/* ───────── Request bodies ───────── */

export const agentStartSchema = z.object({ text: z.string().trim().min(3, "Tell Ashniva what you want to run").max(AGENT_BRIEF_MAX) });
/** Answers keyed by question id; values are chip values or typed text. Free text is also accepted. */
export const agentAnswerSchema = z.object({
  answers: z.record(z.string().max(40), z.union([z.string().max(300), z.array(z.string().max(120)).max(20)])).default({}),
  text: z.string().trim().max(AGENT_BRIEF_MAX).optional(),
});
/** Change the plan before building: shares per platform (sum 1) and/or total budget. */
export const agentPlanChangeSchema = z.object({
  shares: z.record(z.enum(AGENT_PLATFORMS), z.number().min(0).max(1)).optional(),
  budget: z.number().positive().max(1e9).optional(),
  text: z.string().trim().max(AGENT_BRIEF_MAX).optional(),
});
export const agentRegenerateSchema = z.object({ draftId: z.string().min(1).max(40), adGroupKey: z.string().max(60).optional(), adKey: z.string().max(60).optional(), instruction: z.string().trim().max(300).optional() });
export const agentLaunchSchema = z.object({ draftIds: z.array(z.string().min(1).max(40)).min(1).max(10).optional() });
/** Older clients may still send "hi" or "hinglish" as the language; both mean English now. */
export const agentSettingsSchema = z.object({ defaultPlatforms: z.array(z.enum(AGENT_PLATFORMS)).max(2).optional(), language: z.enum(["en", "hi", "hinglish"]).transform(() => "en" as const).optional() });

/* ───────── Pure helpers (unit-tested) ───────── */

const MIN_DAILY: Record<AgentPlatform, number> = { META: 100, GOOGLE: 100 }; // in INR-ish units; scaled by currency in core

/**
 * Split a budget between platforms. `cpr` is each platform's recent cost per result (null = no history).
 * Cheaper platforms get more, but never below `minShare`; with no history the split is even.
 */
export function splitBudget(platforms: readonly AgentPlatform[], cpr: Partial<Record<AgentPlatform, number | null>>, minShare = 0.2): Record<AgentPlatform, number> {
  const out = {} as Record<AgentPlatform, number>;
  if (platforms.length === 0) return out;
  if (platforms.length === 1) { out[platforms[0]!] = 1; return out; }
  const known = platforms.filter((p) => typeof cpr[p] === "number" && (cpr[p] as number) > 0);
  if (known.length !== platforms.length) { for (const p of platforms) out[p] = 1 / platforms.length; return out; }
  const inv = platforms.map((p) => 1 / (cpr[p] as number));
  const sum = inv.reduce((a, b) => a + b, 0);
  let shares = inv.map((v) => v / sum);
  const floor = Math.min(minShare, 1 / platforms.length);
  const lowIdx = shares.map((s, i) => (s < floor ? i : -1)).filter((i) => i >= 0);
  if (lowIdx.length) {
    const rest = 1 - floor * lowIdx.length;
    const highSum = shares.filter((_, i) => !lowIdx.includes(i)).reduce((a, b) => a + b, 0);
    shares = shares.map((s, i) => (lowIdx.includes(i) ? floor : (s / highSum) * rest));
  }
  platforms.forEach((p, i) => { out[p] = Math.round(shares[i]! * 100) / 100; });
  const drift = 1 - Object.values(out).reduce((a, b) => a + b, 0);
  out[platforms[0]!] = Math.round((out[platforms[0]!] + drift) * 100) / 100;
  return out;
}

export function minDailyBudget(platform: AgentPlatform): number { return MIN_DAILY[platform]; }

/**
 * Path of a run's live progress stream (Server-Sent Events), relative to the API root (`/api`):
 * `new EventSource("/api" + agentEventsPath(ws, runId), { withCredentials: true })`.
 * Each event is `event: progress` with an AgentEvent as JSON; `id` can be sent back as `?after=` (or Last-Event-ID).
 */
export const agentEventsPath = (workspaceId: string, runId: string, after?: string) =>
  `/workspaces/${encodeURIComponent(workspaceId)}/agent/runs/${encodeURIComponent(runId)}/events${after ? `?after=${encodeURIComponent(after)}` : ""}`;
