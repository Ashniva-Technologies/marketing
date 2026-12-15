"use client";

/**
 * AI Campaign Agent ("Ashniva"): react-query hooks, the live progress stream (SSE with a polling fallback)
 * and the small pure helpers the agent screens share. Contract: packages/shared/src/campaign-agent.ts.
 */
import {
  AGENT_BUILD_STEPS,
  type AgentBuildStep,
  type AgentEvent,
  type AgentMessageDto,
  type AgentPlatform,
  type AgentRunDto,
  type AgentRunListItem,
  type AgentRunStatus,
  type AgentSettingsDto,
  type agentAnswerSchema,
  type agentLaunchSchema,
  type agentPlanChangeSchema,
  type agentRegenerateSchema,
  type agentSettingsSchema,
} from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { api } from "./api";
import { ApiError } from "./api";
import { toastError } from "./forms";

export type AgentAnswerBody = z.input<typeof agentAnswerSchema>;
export type AgentPlanChangeBody = z.input<typeof agentPlanChangeSchema>;
export type AgentRegenerateBody = z.input<typeof agentRegenerateSchema>;
export type AgentLaunchBody = z.input<typeof agentLaunchSchema>;
export type AgentSettingsBody = z.input<typeof agentSettingsSchema>;

const base = (ws: string) => `/workspaces/${ws}/agent`;

export const agentKeys = {
  settings: (ws: string) => ["agent-settings", ws] as const,
  runs: (ws: string) => ["agent-runs", ws] as const,
  run: (ws: string, id: string) => ["agent-run", ws, id] as const,
};

/** Statuses during which the worker is busy and progress streams in. */
export const AGENT_LIVE_STATUSES: readonly AgentRunStatus[] = ["BUILDING", "LAUNCHING"];
/** Statuses after which nothing more happens on the run. */
export const AGENT_FINAL_STATUSES: readonly AgentRunStatus[] = ["DONE", "FAILED", "CANCELLED"];
export const isLive = (s: AgentRunStatus | undefined) => !!s && AGENT_LIVE_STATUSES.includes(s);

/* ───────── Queries ───────── */

export const useAgentSettings = (ws: string, enabled = true) =>
  useQuery({ queryKey: agentKeys.settings(ws), queryFn: () => api<AgentSettingsDto>(`${base(ws)}/settings`), enabled });

export function useSaveAgentSettings(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AgentSettingsBody) => api<AgentSettingsDto>(`${base(ws)}/settings`, { method: "PUT", body }),
    onSuccess: (data) => qc.setQueryData(agentKeys.settings(ws), data),
    onError: toastError,
  });
}

export const useAgentRuns = (ws: string, enabled = true) =>
  useQuery({ queryKey: agentKeys.runs(ws), queryFn: () => api<AgentRunListItem[]>(`${base(ws)}/runs`), enabled });

/** One run. With `poll`, refetches every 2 s while the worker is busy (used when the live stream is not available). */
export const useAgentRun = (ws: string, id: string | null, opts: { poll?: boolean } = {}) =>
  useQuery({
    queryKey: agentKeys.run(ws, id ?? ""),
    queryFn: () => api<AgentRunDto>(`${base(ws)}/runs/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (opts.poll && isLive(q.state.data?.status) ? 2000 : false),
  });

/* ───────── Actions ───────── */

export type AgentAction =
  | { action: "start"; body: { text: string } }
  | { action: "answer"; body: AgentAnswerBody }
  | { action: "plan"; body: AgentPlanChangeBody }
  | { action: "build" }
  | { action: "regenerate"; body: AgentRegenerateBody }
  | { action: "launch"; body: AgentLaunchBody }
  | { action: "cancel" };
export type AgentActionName = AgentAction["action"];

const looksLikeRun = (v: unknown): v is AgentRunDto =>
  !!v && typeof v === "object" && typeof (v as AgentRunDto).id === "string" && typeof (v as AgentRunDto).status === "string" && Array.isArray((v as AgentRunDto).messages);

/**
 * Every write on a run. Each endpoint answers with the updated run (build answers 202 with status BUILDING);
 * whatever comes back, the run is refetched so the screen always ends up on the server's state.
 */
export function useAgentAction(ws: string, runId: string | null, opts: { onCreated?: (id: string) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: AgentAction) => {
      if (a.action === "start") return api<AgentRunDto>(`${base(ws)}/runs`, { method: "POST", body: a.body });
      if (!runId) throw new Error("Pehle Ashniva ko brief do.");
      const body = "body" in a ? a.body : undefined;
      return api<AgentRunDto | undefined>(`${base(ws)}/runs/${runId}/${a.action}`, { method: "POST", body: body ?? {} });
    },
    onSuccess: (res, a) => {
      const id = a.action === "start" ? (res as { id?: string } | undefined)?.id : runId;
      if (looksLikeRun(res)) qc.setQueryData(agentKeys.run(ws, res.id), res);
      if (id) void qc.invalidateQueries({ queryKey: agentKeys.run(ws, id) });
      void qc.invalidateQueries({ queryKey: agentKeys.runs(ws) });
      if (a.action === "start" && id) opts.onCreated?.(id);
    },
    onError: toastError,
  });
}

/* ───────── Live progress ───────── */

export type StepState = "pending" | "active" | "done" | "warn";
export type BuildSteps = Partial<Record<AgentPlatform, Partial<Record<AgentBuildStep, { state: StepState; detail?: string }>>>>;

/** Folds one SSE event into the per-platform build checklist. Other event types leave it unchanged. */
export function applyStepEvent(steps: BuildSteps, ev: AgentEvent): BuildSteps {
  if (ev.type !== "step") return steps;
  const state: StepState = ev.state === "start" ? "active" : ev.state === "done" ? "done" : "warn";
  const prev = steps[ev.platform]?.[ev.step];
  // A late "start" never undoes a finished step (events can be replayed after a reconnect).
  if (prev && prev.state !== "active" && state === "active") return steps;
  return { ...steps, [ev.platform]: { ...steps[ev.platform], [ev.step]: { state, detail: ev.detail ?? prev?.detail } } };
}

/** Share of a platform's build steps that are finished (done or warned), 0..1. */
export function stepProgress(steps: BuildSteps, platform: AgentPlatform): number {
  const s = steps[platform] ?? {};
  const finished = AGENT_BUILD_STEPS.filter((k) => s[k]?.state === "done" || s[k]?.state === "warn").length;
  return finished / AGENT_BUILD_STEPS.length;
}

function patchRun(qc: QueryClient, ws: string, id: string, fn: (r: AgentRunDto) => AgentRunDto) {
  qc.setQueryData<AgentRunDto>(agentKeys.run(ws, id), (r) => (r ? fn(r) : r));
}

const appendMessage = (r: AgentRunDto, m: AgentMessageDto): AgentRunDto =>
  r.messages.some((x) => x.id === m.id) ? r : { ...r, messages: [...r.messages, m] };

/**
 * Live progress for a run while the worker is busy: `GET …/events` over SSE (cookies sent), `event: progress`,
 * data = AgentEvent. Status and message events patch the cached run; step events feed the build checklist.
 * If the stream can't open or drops, `polling` turns true and the caller polls the run every 2 s instead.
 */
export function useAgentEvents(ws: string, runId: string | null, active: boolean) {
  const qc = useQueryClient();
  const [stream, setStream] = useState<{ runId: string | null; steps: BuildSteps; failed: boolean }>({ runId: null, steps: {}, failed: false });
  const supported = typeof window !== "undefined" && typeof window.EventSource === "function";
  const mine = stream.runId === runId;
  const failed = mine && stream.failed;

  useEffect(() => {
    if (!runId || !active || !supported) return;
    let finished = false;
    const url = `/api${base(ws)}/runs/${runId}/events`;
    const es = new EventSource(url, { withCredentials: true });
    const update = (fn: (s: { steps: BuildSteps; failed: boolean }) => { steps: BuildSteps; failed: boolean }) =>
      setStream((prev) => ({ runId, ...fn(prev.runId === runId ? prev : { steps: {}, failed: false }) }));
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: agentKeys.run(ws, runId) });
      void qc.invalidateQueries({ queryKey: agentKeys.runs(ws) });
    };

    es.addEventListener("progress", (e) => {
      let ev: AgentEvent;
      try {
        ev = JSON.parse((e as MessageEvent<string>).data) as AgentEvent;
      } catch {
        return;
      }
      if (ev.type === "step") update((s) => ({ ...s, steps: applyStepEvent(s.steps, ev) }));
      else if (ev.type === "message") patchRun(qc, ws, runId, (r) => appendMessage(r, ev.message));
      else if (ev.type === "error") refresh();
      else if (ev.type === "status") {
        patchRun(qc, ws, runId, (r) => ({ ...r, status: ev.status }));
        if (!isLive(ev.status)) {
          finished = true;
          es.close();
          refresh();
        }
      }
    });
    es.onerror = () => {
      if (finished) return;
      // The browser would retry on its own; one clean fallback is easier to reason about (and survives expired cookies).
      es.close();
      update((s) => ({ ...s, failed: true }));
      refresh();
    };
    return () => {
      finished = true;
      es.close();
    };
  }, [ws, runId, active, supported, qc]);

  return { steps: mine ? stream.steps : {}, polling: active && (!supported || failed) };
}

/* ───────── Pure helpers for the screens ───────── */

/** What typing in the chat box does for a run in this state. */
export type ComposerMode = "start" | "answer" | "plan" | "locked";
export function composerMode(status: AgentRunStatus | null | undefined): ComposerMode {
  if (!status || AGENT_FINAL_STATUSES.includes(status)) return "start";
  if (status === "ASKING") return "answer";
  if (status === "PLANNED") return "plan";
  return "locked";
}

export const AGENT_STEPS = ["Brief", "Questions", "Plan", "Build", "Review", "Launch"] as const;

/**
 * The stepper position: index of the current step (0 = Brief … 5 = Launch; 6 = all done) and whether the
 * run stopped there (failed or cancelled).
 */
export function stepIndex(run: Pick<AgentRunDto, "status" | "plan" | "review" | "launch"> | null | undefined): { current: number; stopped: boolean } {
  if (!run) return { current: 0, stopped: false };
  switch (run.status) {
    case "ASKING":
      return { current: 1, stopped: false };
    case "PLANNED":
      return { current: 2, stopped: false };
    case "BUILDING":
      return { current: 3, stopped: false };
    case "REVIEW":
      return { current: 4, stopped: false };
    case "LAUNCHING":
      return { current: 5, stopped: false };
    case "DONE":
      return { current: 6, stopped: false };
    default: {
      const current = run.launch?.length ? 5 : run.review ? 4 : run.plan ? 3 : 1;
      return { current, stopped: true };
    }
  }
}

/**
 * Everything a Ashniva screen needs for one run: the run (live via SSE, polled every 2 s if the stream fails),
 * the build checklist, and the actions. Shared by the agent page and the floating bubble.
 */
export function useAgentController(ws: string, runId: string | null, opts: { onCreated?: (id: string) => void } = {}) {
  const run = useAgentRun(ws, runId);
  const live = isLive(run.data?.status);
  const events = useAgentEvents(ws, runId, live);
  // A second observer on the same run that polls only when the live stream isn't available.
  useAgentRun(ws, runId, { poll: events.polling });
  const mutation = useAgentAction(ws, runId, opts);
  const v = mutation.isPending ? mutation.variables : undefined;
  const pendingAction: AgentActionName | null = v?.action ?? null;
  const pendingText = v && (v.action === "start" || v.action === "answer" || v.action === "plan") ? (v.body.text ?? null) : null;
  const regenerating = v?.action === "regenerate" ? `${v.body.draftId}/${v.body.adGroupKey ?? ""}/${v.body.adKey ?? ""}` : null;
  const data = run.data ?? null;

  const act = (a: AgentAction) => mutation.mutate(a);
  return {
    run: data,
    query: run,
    steps: events.steps,
    polling: events.polling,
    pendingAction,
    pendingText,
    regenerating,
    /** Why the last action failed, in Ashniva's words (shown in the chat, since a toast disappears); null when it worked. */
    error: mutation.error ? agentErrorText(mutation.error) : null,
    /** Typed text: starts a run, answers Ashniva's questions or asks for a plan change, depending on the step. */
    send: (text: string) => {
      const mode = composerMode(data?.status);
      if (mode === "start") return mutation.mutateAsync({ action: "start", body: { text } });
      if (mode === "answer") return mutation.mutateAsync({ action: "answer", body: { answers: {}, text } });
      if (mode === "plan") return mutation.mutateAsync({ action: "plan", body: { text } });
      return Promise.resolve();
    },
    answer: (body: AgentAnswerBody) => act({ action: "answer", body }),
    changePlan: (body: AgentPlanChangeBody) => mutation.mutateAsync({ action: "plan", body }),
    build: () => act({ action: "build" }),
    regenerate: (body: AgentRegenerateBody) => act({ action: "regenerate", body }),
    launch: (draftIds?: string[]) => act({ action: "launch", body: draftIds?.length ? { draftIds } : {} }),
    cancel: () => act({ action: "cancel" }),
    /** "Main theek kar deti hoon": retry the step that failed (launch the failed drafts, or build again). */
    retry: data?.status === "FAILED" && (data.review || data.plan)
      ? () => {
          if (data.review) {
            const failed = data.launch?.filter((r) => !r.ok).map((r) => r.draftId);
            act({ action: "launch", body: failed?.length ? { draftIds: failed } : {} });
          } else act({ action: "build" });
        }
      : undefined,
  };
}
export type AgentController = ReturnType<typeof useAgentController>;

/** A failed action in plain words, with what to do next. */
export function agentErrorText(err: unknown): string {
  const code = err instanceof ApiError ? err.code : "";
  if (code === "AI_NOT_CONFIGURED") return "Sorry, AI isn't switched on for this server yet. Ask the platform administrator to add an AI key, then send again.";
  if (code === "AI_TOKENS_EXHAUSTED") return "You're out of AI tokens. Add tokens in Settings → AI, then send again.";
  if (err instanceof ApiError && err.status === 429) return "You've reached today's limit for runs. Try again tomorrow.";
  const msg = err instanceof Error && err.message ? err.message : "Something went wrong.";
  return `Sorry, that didn't work: ${msg} Please try again in a moment.`;
}
