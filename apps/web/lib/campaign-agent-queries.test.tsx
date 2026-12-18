import type { AgentEvent } from "@ashniva/shared";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { makeRun } from "@/components/agent/test-fixtures";
import { api } from "@/lib/api";
import { makeQueryClient, routeApi } from "@/test-utils";
import { agentErrorText, agentKeys, applyStepEvent, composerMode, stepIndex, stepProgress, useAgentAction, useAgentController, useAgentEvents, type BuildSteps } from "./campaign-agent-queries";

const at = "2026-01-01T00:00:00.000Z";

class FakeEventSource {
  static last: FakeEventSource | null = null;
  listeners: Record<string, ((e: MessageEvent) => void)[]> = {};
  onerror: (() => void) | null = null;
  closed = false;
  constructor(
    public url: string,
    public init?: EventSourceInit,
  ) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, fn: (e: MessageEvent) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  close() {
    this.closed = true;
  }
  emit(ev: AgentEvent) {
    for (const fn of this.listeners.progress ?? []) fn(new MessageEvent("progress", { data: JSON.stringify(ev) }));
  }
}

function wrapper() {
  const qc = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, Wrapper };
}

beforeEach(() => {
  vi.mocked(api).mockReset();
  FakeEventSource.last = null;
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

describe("agentErrorText", () => {
  it("explains setup and limit errors in Ashniva's words", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    expect(agentErrorText(new ApiError(503, "AI_NOT_CONFIGURED", "x"))).toMatch(/AI isn.t switched on/);
    expect(agentErrorText(new ApiError(402, "AI_TOKENS_EXHAUSTED", "x"))).toMatch(/out of AI tokens/);
    expect(agentErrorText(new ApiError(429, "RATE_LIMITED", "x"))).toMatch(/limit/);
    expect(agentErrorText(new Error("Network down."))).toMatch(/Network down/);
  });
});

describe("pure helpers", () => {
  it("folds step events into the build checklist; a replayed start never undoes a finished step", () => {
    let s: BuildSteps = {};
    s = applyStepEvent(s, { type: "step", platform: "META", step: "locations", state: "start", at });
    expect(s.META?.locations?.state).toBe("active");
    s = applyStepEvent(s, { type: "step", platform: "META", step: "locations", state: "done", detail: "Jaipur mil gaya", at });
    s = applyStepEvent(s, { type: "step", platform: "META", step: "locations", state: "start", at });
    expect(s.META?.locations).toEqual({ state: "done", detail: "Jaipur mil gaya" });
    s = applyStepEvent(s, { type: "step", platform: "META", step: "copy", state: "warn", at });
    expect(stepProgress(s, "META")).toBeCloseTo(0.4);
    expect(stepProgress(s, "GOOGLE")).toBe(0);
    expect(applyStepEvent(s, { type: "error", message: "x", at })).toBe(s);
  });

  it("maps the run to a stepper position", () => {
    expect(stepIndex(null)).toEqual({ current: 0, stopped: false });
    expect(stepIndex(makeRun({ status: "ASKING" }))).toEqual({ current: 1, stopped: false });
    expect(stepIndex(makeRun({ status: "BUILDING" })).current).toBe(3);
    expect(stepIndex(makeRun({ status: "DONE" })).current).toBe(6);
    expect(stepIndex(makeRun({ status: "FAILED" }))).toEqual({ current: 1, stopped: true });
    expect(stepIndex(makeRun({ status: "FAILED", review: { drafts: [] } }))).toEqual({ current: 4, stopped: true });
  });

  it("decides what typing does", () => {
    expect(composerMode(null)).toBe("start");
    expect(composerMode("DONE")).toBe("start");
    expect(composerMode("ASKING")).toBe("answer");
    expect(composerMode("PLANNED")).toBe("plan");
    expect(composerMode("BUILDING")).toBe("locked");
    expect(composerMode("REVIEW")).toBe("locked");
  });
});

describe("useAgentEvents", () => {
  it("streams with cookies, patches the cached run and closes on a final status", async () => {
    const { qc, Wrapper } = wrapper();
    qc.setQueryData(agentKeys.run("ws_1", "run_1"), makeRun({ status: "BUILDING" }));
    routeApi(api, { "GET /workspaces/ws_1/agent/runs/run_1": makeRun({ status: "REVIEW" }), "GET /workspaces/ws_1/agent/runs": [] });
    const { result } = renderHook(() => useAgentEvents("ws_1", "run_1", true), { wrapper: Wrapper });
    const es = FakeEventSource.last!;
    expect(es.url).toBe("/api/workspaces/ws_1/agent/runs/run_1/events");
    expect(es.init).toEqual({ withCredentials: true });

    act(() => es.emit({ type: "step", platform: "GOOGLE", step: "copy", state: "done", at }));
    expect(result.current.steps.GOOGLE?.copy?.state).toBe("done");
    act(() => es.emit({ type: "message", message: { id: "m1", role: "tara", kind: "progress", text: "Copy likh di", data: null, createdAt: at }, at }));
    expect(qc.getQueryData<ReturnType<typeof makeRun>>(agentKeys.run("ws_1", "run_1"))?.messages).toHaveLength(1);
    act(() => es.emit({ type: "status", status: "REVIEW", at }));
    expect(es.closed).toBe(true);
    expect(result.current.polling).toBe(false);
  });

  it("falls back to polling when the stream errors", () => {
    const { Wrapper } = wrapper();
    routeApi(api, { "GET /workspaces/ws_1/agent/runs/run_1": makeRun({ status: "BUILDING" }), "GET /workspaces/ws_1/agent/runs": [] });
    const { result } = renderHook(() => useAgentEvents("ws_1", "run_1", true), { wrapper: Wrapper });
    act(() => FakeEventSource.last!.onerror?.());
    expect(FakeEventSource.last!.closed).toBe(true);
    expect(result.current.polling).toBe(true);
  });

  it("does nothing while the run is not live, and polls where EventSource is missing", () => {
    const { Wrapper } = wrapper();
    renderHook(() => useAgentEvents("ws_1", "run_1", false), { wrapper: Wrapper });
    expect(FakeEventSource.last).toBeNull();
    vi.stubGlobal("EventSource", undefined);
    const { result } = renderHook(() => useAgentEvents("ws_1", "run_1", true), { wrapper: Wrapper });
    expect(result.current.polling).toBe(true);
  });
});

describe("actions", () => {
  it("start posts the brief, caches the run and reports the new id", async () => {
    const { qc, Wrapper } = wrapper();
    const run = makeRun({ id: "run_9" });
    const calls = routeApi(api, { "POST /workspaces/ws_1/agent/runs": run, "GET /workspaces/ws_1/agent/runs/run_9": run, "GET /workspaces/ws_1/agent/runs": [] });
    const onCreated = vi.fn();
    const { result } = renderHook(() => useAgentAction("ws_1", null, { onCreated }), { wrapper: Wrapper });
    await act(() => result.current.mutateAsync({ action: "start", body: { text: "Jaipur mein leads, ₹50k" } }));
    expect(calls[0]).toMatchObject({ method: "POST", path: "/workspaces/ws_1/agent/runs", opts: { body: { text: "Jaipur mein leads, ₹50k" } } });
    expect(onCreated).toHaveBeenCalledWith("run_9");
    expect(qc.getQueryData(agentKeys.run("ws_1", "run_9"))).toMatchObject({ id: "run_9" });
  });

  it("controller routes typed text by step and posts each action to its endpoint", async () => {
    const { qc, Wrapper } = wrapper();
    qc.setQueryData(agentKeys.run("ws_1", "run_1"), makeRun({ status: "ASKING" }));
    let server = makeRun({ status: "ASKING" });
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/agent/runs/run_1": () => server,
      "POST /workspaces/ws_1/agent/runs/run_1/:action": () => (server = makeRun({ status: "PLANNED" })),
      "GET /workspaces/ws_1/agent/runs": [],
    });
    const { result } = renderHook(() => useAgentController("ws_1", "run_1"), { wrapper: Wrapper });
    await act(() => result.current.send("Website par") as Promise<unknown>);
    await waitFor(() => expect(result.current.run?.status).toBe("PLANNED"));
    act(() => result.current.build());
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/build"))).toBe(true));
    act(() => result.current.launch(["d_meta"]));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/launch"))).toBe(true));
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts[0]).toMatchObject({ path: "/workspaces/ws_1/agent/runs/run_1/answer", opts: { body: { answers: {}, text: "Website par" } } });
    expect(posts.find((c) => c.path.endsWith("/launch"))?.opts?.body).toEqual({ draftIds: ["d_meta"] });
  });
});
