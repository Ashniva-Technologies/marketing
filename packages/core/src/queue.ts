import { Queue, type ConnectionOptions } from "bullmq";
import { Redis } from "ioredis";

export const SYNC_QUEUE = "sync";

export type SyncTrigger = "connect" | "manual" | "schedule" | "sample";

export interface SyncJobData {
  connectionId: string;
  trigger: SyncTrigger;
}

export function redisConnection(): ConnectionOptions {
  const url = new URL(process.env.REDIS_URL || "redis://127.0.0.1:6379");
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    tls: url.protocol === "rediss:" ? {} : undefined,
    // redis://host:6379/15 selects database 15 (tests and side-by-side setups rely on it).
    db: Number(url.pathname.slice(1)) || 0,
    maxRetriesPerRequest: null,
  };
}

let syncQueue: Queue<SyncJobData> | undefined;

export function getSyncQueue() {
  syncQueue ??= new Queue<SyncJobData>(SYNC_QUEUE, {
    connection: redisConnection(),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  });
  return syncQueue;
}

/**
 * Queues a sync for a connection. The job id makes this idempotent: a
 * connection that is already queued or running is not queued twice.
 * BullMQ ignores an add whose id still exists, and failed jobs are kept for
 * inspection (removeOnFail), so a finished job with that id is removed first;
 * otherwise one failure would silently drop every later sync.
 */
export async function enqueueSync(connectionId: string, trigger: SyncTrigger) {
  const queue = getSyncQueue();
  const jobId = `sync-${connectionId}`;
  const existing = await queue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    // Active means a worker is already syncing this connection — don't stack another.
    // Waiting/delayed jobs are replaced so a stuck "Queued" row can be re-kicked.
    if (state === "active") return;
    if (state === "failed" || state === "completed" || state === "waiting" || state === "delayed") {
      await existing.remove().catch(() => undefined);
    }
  }
  await queue.add("connection", { connectionId, trigger }, { jobId });
}

export const AUTOMATION_QUEUE = "automation";

export type AutomationJob =
  | { name: "rules-tick" }
  | { name: "reports-tick" }
  | { name: "anomaly-tick" }
  | { name: "digest-tick" }
  | { name: "spend-tick" }
  | { name: "conversions-tick" }
  | { name: "pull-tick" }
  | { name: "audiences-tick" }
  | { name: "audience-sync"; audienceId: string }
  | { name: "fx-refresh" }
  | { name: "rule"; ruleId: string }
  | { name: "report"; reportId: string };

let automationQueue: Queue | undefined;

export function getAutomationQueue() {
  automationQueue ??= new Queue(AUTOMATION_QUEUE, {
    connection: redisConnection(),
    defaultJobOptions: { attempts: 2, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: true, removeOnFail: 200 },
  });
  return automationQueue;
}

export const CONVERSIONS_QUEUE = "conversions";

let conversionsQueue: Queue<{ eventRowId: string }> | undefined;

export function getConversionsQueue() {
  conversionsQueue ??= new Queue<{ eventRowId: string }>(CONVERSIONS_QUEUE, {
    connection: redisConnection(),
    // The event row in the database is the record, so finished jobs aren't kept.
    defaultJobOptions: { attempts: 5, backoff: { type: "exponential", delay: 30_000 }, removeOnComplete: true, removeOnFail: true },
  });
  return conversionsQueue;
}

/** Queues delivery of one conversion event. The job id keeps an event from being queued twice. */
export async function enqueueConversion(eventRowId: string, opts: { delayMs?: number } = {}) {
  await getConversionsQueue().add("send", { eventRowId }, { jobId: `conv-${eventRowId}`, ...(opts.delayMs ? { delay: opts.delayMs } : {}) });
}

/** Sends a conversion that was queued with a delay now (its job, if Redis still has it, stops waiting). */
export async function sendConversionNow(eventRowId: string) {
  const job = await getConversionsQueue().getJob(`conv-${eventRowId}`);
  if (job && (await job.getState()) === "delayed") await job.promote();
}

let redis: Redis | undefined;
/**
 * A plain Redis client for small shared counters (not BullMQ). Commands give up after 300 ms, and callers can
 * check `status` ("ready") to skip Redis altogether while it is reconnecting and fall back to something local.
 */
export function sharedRedis(): Redis {
  if (!redis) {
    const url = new URL(process.env.REDIS_URL || "redis://127.0.0.1:6379");
    redis = new Redis({
      host: url.hostname,
      port: Number(url.port || 6379),
      username: url.username || undefined,
      password: url.password || undefined,
      tls: url.protocol === "rediss:" ? {} : undefined,
      db: Number(url.pathname.slice(1)) || 0,
      maxRetriesPerRequest: 1,
      commandTimeout: 300,
      retryStrategy: (times) => Math.min(times * 500, 5_000),
    });
    // Connection errors surface on each command; logging every retry would only add noise.
    redis.on("error", () => undefined);
  }
  return redis;
}

/** Syncs one audience soon (e.g. just created or "Sync now"); the job id keeps it from being queued twice. */
export async function enqueueAudienceSync(audienceId: string) {
  await getAutomationQueue().add("audience-sync", { audienceId }, { jobId: `audience-${audienceId}-${Math.floor(Date.now() / 60_000)}`, attempts: 1 });
}
