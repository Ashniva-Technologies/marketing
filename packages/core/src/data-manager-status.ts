/**
 * Google Data Manager API requests are processed asynchronously: events:ingest and audienceMembers:ingest/remove
 * answer 200 with a requestId, and Google can still reject the records afterwards. The worker checks each request
 * with requestStatus:retrieve, as Google's guidance says:
 *   https://developers.google.com/data-manager/api/devguides/diagnostics
 *   https://developers.google.com/data-manager/api/reference/rest/v1/requestStatus/retrieve
 *  - first check 30 minutes after the request, then back off by 1.3x, at most 60 minutes apart (plus a little jitter);
 *  - stop after 24 hours (Google gives no retention period; 24 hours is its maximum total polling time): EXPIRED.
 * SUCCESS confirms the upload and clears the failure count; FAILED (every record rejected) and, for a conversion,
 * PARTIAL_SUCCESS count as a failure toward the existing pause, which alerts the admins once. Rows are claimed before
 * each check (googleStatusNextAt moved ahead), so two workers never check the same request.
 */
import { isConnectorError, type ConnectorAuth, type DataManagerRequestStatus } from "@ashniva/connectors";
import { prisma, Prisma } from "@ashniva/db";
import { pauseAudience, AUDIENCE_PAUSE_AFTER } from "./audiences";
import { connectors } from "./connectors";
import { destinationAuth, recordFailure } from "./conversions";
import { DATA_MANAGER_FIRST_CHECK_MS } from "./google-uploads";
import { getConnectorAuth } from "./tokens";

/** Google's maximum total polling time; a request still unknown after this is given up on (EXPIRED). */
export const DATA_MANAGER_GIVE_UP_MS = 24 * 3_600_000;
const BACKOFF = 1.3;
const MAX_BACKOFF_MS = 60 * 60_000;
const JITTER_MS = 2 * 60_000;
/** A claimed row a worker died with is checked again after this. */
const CLAIM_MS = 10 * 60_000;
const BATCH = 200;
/** States still waiting on Google. */
const OPEN = ["PENDING", "PROCESSING"];

/** When to check again: 1.3x the last wait, between the first wait (30 min) and 60 minutes, never past the 24 hours. */
export function nextCheckAt(sentAt: Date, lastCheckedAt: Date | null, now: Date, jitter = Math.random()) {
  const lastWait = now.getTime() - (lastCheckedAt ?? sentAt).getTime();
  const wait = Math.min(MAX_BACKOFF_MS, Math.max(DATA_MANAGER_FIRST_CHECK_MS, lastWait * BACKOFF)) + Math.floor(jitter * JITTER_MS);
  return new Date(Math.min(now.getTime() + wait, sentAt.getTime() + DATA_MANAGER_GIVE_UP_MS));
}

/** "PROCESSING_ERROR_REASON_INVALID_GCLID" → "invalid gclid" */
export const describeReason = (reason: string) =>
  reason.replace(/^PROCESSING_(ERROR|WARNING)_(REASON_)?/, "").replace(/_/g, " ").toLowerCase() || "unknown reason";

/** Google's reasons, most records first, in words. */
function reasonsOf(status: DataManagerRequestStatus) {
  if (!status.errors.length) return "no reason given";
  const [first, ...rest] = status.errors;
  return `${describeReason(first!.reason)}${rest.length ? ` (and ${rest.length} other reason${rest.length > 1 ? "s" : ""})` : ""}`;
}

type Check = { status: DataManagerRequestStatus } | { error: string };

async function check(auth: () => Promise<ConnectorAuth>, simulated: boolean, requestIds: string[]): Promise<Check[]> {
  const connector = connectors().get("GOOGLE", simulated ? "DEMO" : "LIVE");
  if (!connector.retrieveRequestStatus) return requestIds.map(() => ({ error: "This connector can't check Data Manager requests." }));
  let token: ConnectorAuth;
  try {
    token = simulated ? { accessToken: "sample" } : await auth();
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return requestIds.map(() => ({ error }));
  }
  const out: Check[] = [];
  for (const id of requestIds) {
    try {
      out.push({ status: await connector.retrieveRequestStatus(token, id) });
    } catch (err) {
      // Checking is best effort: a failed check is tried again later, until the 24 hours are up.
      out.push({ error: isConnectorError(err) || err instanceof Error ? err.message : String(err) });
    }
  }
  return out;
}

const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

// ───────── Conversions ─────────

export async function checkConversionRequests(now = new Date()) {
  const rows = await prisma.conversionEvent.findMany({
    where: { googleRequestState: { in: OPEN }, googleStatusNextAt: { lte: now }, googleRequestId: { not: null } },
    orderBy: { googleStatusNextAt: "asc" },
    take: BATCH,
    include: { destination: { include: { connection: true } } },
  });
  const counts = { checked: 0, confirmed: 0, rejected: 0, processing: 0, expired: 0 };
  for (const row of rows) {
    // Claim: whoever moves googleStatusNextAt first checks it.
    const claimed = await prisma.conversionEvent.updateMany({
      where: { id: row.id, googleRequestState: { in: OPEN }, googleStatusNextAt: row.googleStatusNextAt },
      data: { googleStatusNextAt: new Date(now.getTime() + CLAIM_MS) },
    });
    if (claimed.count === 0) continue;
    counts.checked++;
    const [result] = await check(() => destinationAuth(row.destination), row.simulated, [row.googleRequestId!]);
    const sentAt = row.sentAt ?? row.createdAt;
    const expired = now.getTime() - sentAt.getTime() >= DATA_MANAGER_GIVE_UP_MS;
    const status = result && "status" in result ? result.status : null;
    const response = { ...((row.response as Record<string, unknown> | null) ?? {}), requestStatus: status ?? { error: (result as { error: string }).error } };

    if (status?.state === "SUCCESS") {
      await prisma.conversionEvent.update({
        where: { id: row.id },
        data: { googleRequestState: "SUCCESS", googleStatusCheckedAt: now, googleStatusNextAt: null, response: json(response) },
      });
      await prisma.conversionDestination.update({ where: { id: row.destinationId }, data: { failuresInRow: 0 } });
      counts.confirmed++;
    } else if (status?.state === "FAILED" || status?.state === "PARTIAL_SUCCESS") {
      // One event per request: any rejected record means the event was rejected.
      const message = `Rejected by Google: ${reasonsOf(status)}`.slice(0, 500);
      const marked = await prisma.conversionEvent.updateMany({
        where: { id: row.id, status: "SENT" },
        data: { status: "FAILED", error: message, googleRequestState: status.state, googleStatusCheckedAt: now, googleStatusNextAt: null, response: json(response) },
      });
      if (marked.count) await recordFailure(row.destination, message, false);
      counts.rejected++;
    } else if (expired) {
      await prisma.conversionEvent.update({
        where: { id: row.id },
        data: { googleRequestState: "EXPIRED", googleStatusCheckedAt: now, googleStatusNextAt: null, response: json(response) },
      });
      counts.expired++;
    } else {
      await prisma.conversionEvent.update({
        where: { id: row.id },
        data: { googleRequestState: status ? "PROCESSING" : row.googleRequestState, googleStatusCheckedAt: now, googleStatusNextAt: nextCheckAt(sentAt, row.googleStatusCheckedAt, now) },
      });
      counts.processing++;
    }
  }
  return counts;
}

// ───────── Audience syncs ─────────

/** All requests of a sync folded into one outcome. Null while any is still processing or couldn't be checked. */
function combine(results: Check[], expected: number) {
  const statuses = results.flatMap((r) => ("status" in r ? [r.status] : []));
  if (statuses.length < results.length || statuses.some((s) => s.state === "PROCESSING" || s.state === "UNKNOWN")) return null;
  const rejected = statuses.reduce((n, s) => n + s.failedCount, 0);
  const records = statuses.every((s) => s.recordCount != null) ? statuses.reduce((n, s) => n + s.recordCount!, 0) : expected;
  const state = statuses.every((s) => s.state === "SUCCESS") ? "SUCCESS" : statuses.every((s) => s.state === "FAILED") ? "FAILED" : rejected > 0 ? "PARTIAL_SUCCESS" : "SUCCESS";
  const errors = statuses.flatMap((s) => s.errors).sort((a, b) => b.recordCount - a.recordCount);
  return { state, rejected, confirmed: Math.max(0, records - rejected), errors };
}

export async function checkAudienceRequests(now = new Date()) {
  const rows = await prisma.adAudienceSync.findMany({
    where: { googleRequestState: { in: OPEN }, googleStatusNextAt: { lte: now } },
    orderBy: { googleStatusNextAt: "asc" },
    take: BATCH,
    include: { audience: true },
  });
  const counts = { checked: 0, confirmed: 0, rejected: 0, processing: 0, expired: 0 };
  for (const row of rows) {
    const claimed = await prisma.adAudienceSync.updateMany({
      where: { id: row.id, googleRequestState: { in: OPEN }, googleStatusNextAt: row.googleStatusNextAt },
      data: { googleStatusNextAt: new Date(now.getTime() + CLAIM_MS) },
    });
    if (claimed.count === 0 || !row.googleRequestIds.length) continue;
    counts.checked++;
    const { audience } = row;
    const auth = async () => {
      const account = await prisma.adAccount.findFirst({ where: { id: audience.adAccountId, workspaceId: audience.workspaceId }, include: { connection: true } });
      if (!account) throw new Error("The ad account was removed from this workspace.");
      return getConnectorAuth(account.connection);
    };
    const outcome = combine(await check(auth, row.simulated, row.googleRequestIds), row.added + row.removed);
    const sentAt = row.finishedAt ?? row.startedAt;

    if (!outcome) {
      const expired = now.getTime() - sentAt.getTime() >= DATA_MANAGER_GIVE_UP_MS;
      await prisma.adAudienceSync.update({
        where: { id: row.id },
        data: expired
          ? { googleRequestState: "EXPIRED", googleStatusCheckedAt: now, googleStatusNextAt: null }
          : { googleRequestState: "PROCESSING", googleStatusCheckedAt: now, googleStatusNextAt: nextCheckAt(sentAt, row.googleStatusCheckedAt, now) },
      });
      counts[expired ? "expired" : "processing"]++;
      continue;
    }

    const reason = outcome.errors.length ? reasonsOf({ state: "FAILED", recordCount: null, failedCount: 0, errors: outcome.errors, warnings: [] }) : null;
    const error = outcome.rejected ? `Google rejected ${outcome.rejected} of ${outcome.rejected + outcome.confirmed}${reason ? `: ${reason}` : ""}`.slice(0, 500) : row.error;
    await prisma.adAudienceSync.update({
      where: { id: row.id },
      data: { googleRequestState: outcome.state, googleConfirmed: outcome.confirmed, googleRejected: outcome.rejected, error, googleStatusCheckedAt: now, googleStatusNextAt: null },
    });
    if (outcome.state === "SUCCESS") {
      await prisma.adAudience.update({ where: { id: audience.id }, data: { failuresInRow: 0 } });
      counts.confirmed++;
    } else if (outcome.state === "FAILED") {
      // Everything sent was rejected: a failed sync, toward the pause (and its one alert).
      const updated = await prisma.adAudience.update({ where: { id: audience.id }, data: { failuresInRow: { increment: 1 }, lastSyncError: error } });
      if (updated.failuresInRow >= AUDIENCE_PAUSE_AFTER) await pauseAudience(updated, error!);
      counts.rejected++;
    } else {
      // Some records rejected (typically a few bad hashes): shown in the log, not a failed sync.
      counts.rejected++;
    }
  }
  return counts;
}

/** The worker's tick: both kinds of request. */
export async function checkDataManagerRequests(now = new Date()) {
  const conversions = await checkConversionRequests(now);
  const audiences = await checkAudienceRequests(now);
  return { conversions, audiences };
}
