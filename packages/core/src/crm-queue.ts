/**
 * Queueing for the CRM sync, kept apart from crm-sync.ts so the lead workflow can mark changes for write-back
 * without importing the sync (which itself changes leads).
 */
import { prisma } from "@ashniva/db";
import { getAutomationQueue } from "./queue";

/** What a change in the app can write back to a linked CRM record. */
export type CrmWriteField = "status" | "value" | "owner" | "note";
/** A follow-up run after a busy one, so a change made mid-run doesn't wait for the next 5-minute tick. */
const FOLLOW_UP_DELAY_MS = 30_000;

/**
 * Queues one sync of a connection. A sync already waiting for it is not queued twice; while one is running, a single
 * follow-up is queued (runs take a per-connection lock, so the two never overlap).
 */
export async function enqueueCrmSync(connectionId: string, forcePull = false) {
  const queue = getAutomationQueue();
  const jobId = `crm-sync-${connectionId}`;
  const existing = await queue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    if (state === "waiting" || state === "delayed") return;
    if (state === "active") {
      const nextId = `${jobId}-next`;
      const next = await queue.getJob(nextId);
      const nextState = next ? await next.getState() : null;
      if (nextState === "waiting" || nextState === "delayed") return;
      if (next) await next.remove().catch(() => undefined);
      await queue.add("crm-sync", { connectionId, forcePull }, { jobId: nextId, delay: FOLLOW_UP_DELAY_MS });
      return;
    }
    await existing.remove().catch(() => undefined);
  }
  await queue.add("crm-sync", { connectionId, forcePull }, { jobId });
}

/**
 * A lead changed in the app (or in another CRM): marks what changed on each of its CRM links whose connection writes
 * back, and queues a sync to write it. `exceptConnectionId` is the CRM the change came from (never written back to).
 * The write itself happens in the worker (crm-sync.ts, writeBackToCrm), with the lead's values as they are then.
 */
export async function queueCrmWriteBack(leadId: string, fields: CrmWriteField[], opts: { exceptConnectionId?: string } = {}) {
  if (!fields.length) return 0;
  const links = await prisma.crmLeadLink.findMany({
    where: { leadId, connection: { writeBackEnabled: true, ...(opts.exceptConnectionId ? { id: { not: opts.exceptConnectionId } } : {}) } },
    select: { id: true, connectionId: true },
  });
  for (const link of links) {
    await prisma.crmLeadLink.update({ where: { id: link.id }, data: { writeQueuedAt: new Date(), writePending: { push: fields }, writeAttempts: 0, writeError: null } });
  }
  for (const connectionId of new Set(links.map((l) => l.connectionId))) {
    await enqueueCrmSync(connectionId).catch((err) => console.error("[crm] write-back not queued", connectionId, err));
  }
  return links.length;
}
