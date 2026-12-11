/**
 * Campaign agent plumbing: the swappable model calls (tests), errors, the `campaign-agent` queue and the per-run
 * Redis channel that carries live progress to the API's event stream.
 */
import { Queue } from "bullmq";
import type { AiJsonCall } from "../ai-metered";
import type { AiImageCall } from "../ai-images";
import { redisConnection, sharedRedis } from "../queue";

let aiOverride: AiJsonCall | null = null;
let imageOverride: AiImageCall | null = null;

/** Swaps the model call used by every agent step (tests). */
export function setCampaignAgentAi(fn: AiJsonCall | null) {
  aiOverride = fn;
}
/** Swaps the image generator used when the creative library has no image (tests). */
export function setCampaignAgentImageAi(fn: AiImageCall | null) {
  imageOverride = fn;
}
export const agentAi = () => aiOverride;
export const agentImageAi = () => imageOverride;

/** A refusal with an HTTP-like status and a message people can read. */
export class AgentError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AgentError";
  }
}

// ───────── Queue ─────────

export const CAMPAIGN_AGENT_QUEUE = "campaign-agent";

export type CampaignAgentJob = { name: "build"; runId: string } | { name: "launch"; runId: string; userId: string; draftIds: string[] | null };

let queue: Queue | undefined;

export function getCampaignAgentQueue() {
  queue ??= new Queue(CAMPAIGN_AGENT_QUEUE, {
    connection: redisConnection(),
    defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 10_000 }, removeOnComplete: true, removeOnFail: 100 },
  });
  return queue;
}

/**
 * Hands a job to the worker. False when Redis can't take it within a few seconds; the caller then runs the job
 * itself so a run never waits forever.
 */
export async function enqueueAgentJob(job: CampaignAgentJob, jobId: string): Promise<boolean> {
  const { name, ...data } = job;
  const attempts = name === "launch" ? 2 : 3;
  const add = getCampaignAgentQueue()
    .add(name, data, { jobId, attempts })
    .then(() => true)
    .catch((err: unknown) => {
      console.warn("[agent] couldn't queue the job", name, err instanceof Error ? err.message : err);
      return false;
    });
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3_000).unref());
  return Promise.race([add, timeout]);
}

// ───────── Live progress ─────────

export const agentChannel = (runId: string) => `agent-run:${runId}`;

/** Publishes one stored event to listeners of a run; best effort (the stored row is the record). */
export async function publishAgentEvent(runId: string, payload: unknown) {
  const redis = sharedRedis();
  if (redis.status !== "ready" && redis.status !== "connecting" && redis.status !== "wait") return;
  await redis.publish(agentChannel(runId), JSON.stringify(payload)).catch(() => undefined);
}

/**
 * Listens to a run's channel on a connection of its own (a subscribed Redis connection can do nothing else).
 * Returns a function that stops listening.
 */
export async function subscribeAgentEvents(runId: string, onMessage: (payload: unknown) => void): Promise<() => Promise<void>> {
  const sub = sharedRedis().duplicate({ commandTimeout: 2_000, lazyConnect: true });
  sub.on("error", () => undefined);
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    sub.removeAllListeners("message");
    await sub.quit().catch(() => sub.disconnect());
  };
  try {
    await sub.connect();
    sub.on("message", (_channel: string, message: string) => {
      try {
        onMessage(JSON.parse(message));
      } catch {
        /* not ours */
      }
    });
    await sub.subscribe(agentChannel(runId));
  } catch {
    // No Redis: the stream falls back to reading the stored events.
    await close();
  }
  return close;
}
