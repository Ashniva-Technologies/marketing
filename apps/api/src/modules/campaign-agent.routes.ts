/**
 * AI campaign agent ("Ashniva"): brief → questions → plan → build → review → launch, plus a live progress stream
 * (Server-Sent Events). Mounted under the workspace router (after loadWorkspace), so every route is tenant-scoped.
 *
 * Web: `new EventSource("/api/workspaces/<ws>/agent/runs/<id>/events", { withCredentials: true })` through the Next
 * `/api` rewrite (same origin, so the session cookies go along). Events are `event: progress` with an AgentEvent;
 * `event: end` says the run is past building/launching and the stream closes.
 */
import {
  AGENT_STREAM_DONE,
  AgentError,
  AiError,
  agentEventsAfter,
  answerAgentRun,
  cancelAgentRun,
  changeAgentPlan,
  findRun,
  getAgentSettings,
  listRuns,
  regenerateAgentDraft,
  requestAgentBuild,
  requestAgentLaunch,
  runDto,
  saveAgentSettings,
  startAgentRun,
  subscribeAgentEvents,
  type AgentActor,
} from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { agentAnswerSchema, agentLaunchSchema, agentPlanChangeSchema, agentRegenerateSchema, agentSettingsSchema, agentStartSchema, type AgentEvent, type AgentRunStatus } from "@ashniva/shared";
import { Router, type Request } from "express";
import { HttpError, parse } from "../lib/errors";
import { requireFeature, requirePermission } from "../middleware/auth";
import { aiLimiter } from "./ai.routes";

export const campaignAgentRouter = Router({ mergeParams: true });

const actor = (req: Request): AgentActor => ({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId! });

/** Core refusals become the API's error shape. */
function mapped(err: unknown): unknown {
  if (err instanceof AgentError) return new HttpError(err.status, err.code, err.message);
  if (err instanceof AiError) return new HttpError(err.status, err.code, err.message);
  return err;
}
const guard =
  <T>(fn: (req: Request) => Promise<T>) =>
  async (req: Request) => {
    try {
      return await fn(req);
    } catch (err) {
      throw mapped(err);
    }
  };

const runId = (req: Request) => String(req.params.runId);

// ───────── Settings ─────────

campaignAgentRouter.get("/agent/settings", requirePermission("data:view"), async (req, res) => {
  res.json(await getAgentSettings(req.workspace!.id));
});

campaignAgentRouter.put("/agent/settings", requirePermission("workspaces:manage"), async (req, res) => {
  const input = parse(agentSettingsSchema, req.body ?? {});
  res.json(await saveAgentSettings(req.workspace!.id, input));
});

// ───────── Runs ─────────

campaignAgentRouter.get("/agent/runs", requirePermission("data:view"), async (req, res) => {
  res.json(await listRuns(req.workspace!.id));
});

campaignAgentRouter.post("/agent/runs", aiLimiter, requirePermission("campaigns:edit"), requireFeature("ai_assistant"), async (req, res) => {
  const input = parse(agentStartSchema, req.body ?? {});
  res.status(201).json(await guard((r) => startAgentRun(actor(r), input.text))(req));
});

campaignAgentRouter.get("/agent/runs/:runId", requirePermission("data:view"), async (req, res) => {
  res.json(await guard((r) => runDto(r.workspace!.id, runId(r), { refresh: true }))(req));
});

campaignAgentRouter.post("/agent/runs/:runId/answer", aiLimiter, requirePermission("campaigns:edit"), requireFeature("ai_assistant"), async (req, res) => {
  const input = parse(agentAnswerSchema, req.body ?? {});
  res.json(await guard((r) => answerAgentRun(actor(r), runId(r), input))(req));
});

campaignAgentRouter.post("/agent/runs/:runId/plan", aiLimiter, requirePermission("campaigns:edit"), requireFeature("ai_assistant"), async (req, res) => {
  const input = parse(agentPlanChangeSchema, req.body ?? {});
  res.json(await guard((r) => changeAgentPlan(actor(r), runId(r), input))(req));
});

campaignAgentRouter.post("/agent/runs/:runId/build", requirePermission("campaigns:edit"), requireFeature("ai_assistant"), requireFeature("campaign_builder"), async (req, res) => {
  res.status(202).json(await guard((r) => requestAgentBuild(actor(r), runId(r)))(req));
});

campaignAgentRouter.post("/agent/runs/:runId/regenerate", aiLimiter, requirePermission("campaigns:edit"), requireFeature("ai_assistant"), async (req, res) => {
  const input = parse(agentRegenerateSchema, req.body ?? {});
  res.json(await guard((r) => regenerateAgentDraft(actor(r), runId(r), input))(req));
});

/** Same permission and plan feature as the builder's own launch (POST /drafts/:id/launch). */
campaignAgentRouter.post("/agent/runs/:runId/launch", requirePermission("campaigns:edit"), requireFeature("campaign_builder"), async (req, res) => {
  const input = parse(agentLaunchSchema, req.body ?? {});
  res.status(202).json(await guard((r) => requestAgentLaunch(actor(r), runId(r), input.draftIds))(req));
});

campaignAgentRouter.post("/agent/runs/:runId/cancel", requirePermission("campaigns:edit"), async (req, res) => {
  res.json(await guard((r) => cancelAgentRun(actor(r), runId(r)))(req));
});

// ───────── Live progress (SSE) ─────────

const HEARTBEAT_MS = 15_000;
const POLL_MS = 3_000;
/** A stream is closed after this long; EventSource reconnects with Last-Event-ID and resumes. */
const MAX_STREAM_MS = 10 * 60_000;

campaignAgentRouter.get("/agent/runs/:runId/events", requirePermission("data:view"), async (req, res) => {
  const run = await guard((r) => findRun(r.workspace!.id, runId(r)))(req);
  const after = typeof req.query.after === "string" && req.query.after ? req.query.after : (req.get("last-event-id") ?? null);

  res.status(200);
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    // no-transform: proxies and compression middleware (Next's included) must not buffer or gzip the stream.
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    "Content-Encoding": "identity",
  });
  res.flushHeaders();
  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);
  res.write("retry: 3000\n\n");

  let cursor = after;
  let closed = false;
  let replaying = true;
  const pending: { cursor: string; event: AgentEvent }[] = [];
  const timers: NodeJS.Timeout[] = [];
  let stopRedis: () => Promise<void> = async () => undefined;

  const close = () => {
    if (closed) return;
    closed = true;
    timers.forEach((t) => clearInterval(t));
    void stopRedis();
    res.end();
  };
  const send = (item: { cursor: string; event: AgentEvent }) => {
    if (closed || (cursor && item.cursor <= cursor)) return;
    cursor = item.cursor;
    res.write(`id: ${item.cursor}\nevent: progress\ndata: ${JSON.stringify({ ...item.event, id: item.cursor })}\n\n`);
    // Old status changes in the replay don't end it; only a live one (or the run's status after the replay) does.
    if (!replaying && item.event.type === "status" && AGENT_STREAM_DONE.includes(item.event.status)) end(item.event.status);
  };
  const end = (status: AgentRunStatus) => {
    if (closed) return;
    res.write(`event: end\ndata: ${JSON.stringify({ status })}\n\n`);
    close();
  };
  req.on("close", close);

  // Live first (buffered while the stored events replay), so nothing falls between the two.
  stopRedis = await subscribeAgentEvents(run.id, (payload) => {
    const item = payload as { cursor?: string; event?: AgentEvent };
    if (!item?.cursor || !item.event) return;
    if (replaying) pending.push(item as { cursor: string; event: AgentEvent });
    else send(item as { cursor: string; event: AgentEvent });
  });
  if (closed) return void stopRedis();

  const catchUp = async () => {
    for (const item of await agentEventsAfter(run.id, cursor)) send(item);
  };
  await catchUp();
  pending.sort((a, b) => (a.cursor < b.cursor ? -1 : 1)).forEach(send);
  replaying = false;
  if (closed) return;

  // Nothing more will happen on a run that isn't building or launching.
  const now = await prisma.agentRun.findUnique({ where: { id: run.id }, select: { status: true } });
  if (!now || AGENT_STREAM_DONE.includes(now.status)) return end(now?.status ?? "FAILED");

  timers.push(setInterval(() => !closed && res.write(": ping\n\n"), HEARTBEAT_MS));
  // Without Redis (or a missed message) the stored events still arrive.
  timers.push(setInterval(() => void catchUp().catch(() => undefined), POLL_MS));
  timers.push(setInterval(close, MAX_STREAM_MS));
});
