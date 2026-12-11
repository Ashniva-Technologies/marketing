/**
 * Google Data Manager API requests are processed asynchronously: events:ingest and audienceMembers:ingest/remove
 * answer 200 with a requestId, and Google can still reject the records afterwards. The worker checks each request
 * with requestStatus:retrieve, as Google's guidance says:
 *   https://developers.google.com/data-manager/api/devguides/diagnostics
 *   https://developers.google.com/data-manager/api/reference/rest/v1/requestStatus/retrieve
 *  - first check 30 minutes after the request, then back off by 1.3x, at most 60 minutes apart (plus a little jitter);
 *  - stop after 24 hours (Google gives no retention period; 24 hours is its maximum total polling time): EXPIRED;
 *  - a request id Google answers NOT_FOUND for (unknown, or no longer kept) is EXPIRED at once.
 * Audience syncs: each request is checked on its own (ad_audience_requests), whatever the sync's outcome, and the
 * recordIndices Google gives name the rejected members by their position in what was sent.
 * SUCCESS confirms the upload and clears the failure count; FAILED (every record rejected) and, for a conversion,
 * PARTIAL_SUCCESS count as a failure toward the existing pause, which alerts the admins once. Rows are claimed before
 * each check (googleStatusNextAt moved ahead), so two workers never check the same request.
 */
import { isConnectorError, type ConnectorAuth, type DataManagerRequestStatus } from "@ashniva/connectors";
import { prisma, Prisma } from "@ashniva/db";
import { beginSearch, sendAudienceVerifications, syncNote, verifyAnswered } from "./audience-verify";
import { hashesOfKey, notRejected, pauseAudience, AUDIENCE_PAUSE_AFTER, AUDIENCE_REMOVAL_TRIES } from "./audiences";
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
    } else if (expired || status?.state === "NOT_FOUND") {
      // NOT_FOUND: Google doesn't know the id (or no longer keeps it); asking again won't change that. Not a failure.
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

/** Rejected members of one request, by key, with Google's reason; null when Google gave a count only. */
function rejectedKeys(status: DataManagerRequestStatus, memberKeys: string[]): Map<string, string> | null {
  const out = new Map<string, string>();
  if (status.state === "FAILED") {
    // Every record failed: all of them, under the main reason.
    for (const key of memberKeys) out.set(key, describeReason(status.errors[0]?.reason ?? ""));
    return out;
  }
  if (!status.failedCount) return out;
  if (!status.rejectedRecords) return null;
  for (const { index, reason } of status.rejectedRecords) {
    const key = memberKeys[index];
    if (key) out.set(key, describeReason(reason));
  }
  return out;
}

const OPEN_REQUEST = { state: { in: OPEN } };

/**
 * Once every request of a sync has an answer, the sync's log line gets the total. A sync that itself succeeded counts
 * toward the failure count as before (all rejected: a failure; all confirmed: clears it); a failed sync already did.
 */
async function settleSync(syncId: string, now: Date) {
  const own = { syncId, op: { not: "VERIFY" } };
  if (await prisma.adAudienceRequest.count({ where: { ...own, ...OPEN_REQUEST } })) {
    await prisma.adAudienceSync.updateMany({ where: { id: syncId, googleRequestState: "PENDING" }, data: { googleRequestState: "PROCESSING", googleStatusCheckedAt: now } });
    return;
  }
  const requests = await prisma.adAudienceRequest.findMany({ where: own, orderBy: { rejected: { sort: "desc", nulls: "last" } } });
  const { rejected, records, googleError } = syncNote(requests);
  const state = requests.every((r) => r.state === "SUCCESS")
    ? "SUCCESS"
    : requests.every((r) => r.state === "FAILED")
      ? "FAILED"
      : rejected > 0
        ? "PARTIAL_SUCCESS"
        : requests.some((r) => r.state === "EXPIRED")
          ? "EXPIRED"
          : "SUCCESS";
  // Only one worker settles a sync (the one that moves it out of the open states).
  const settled = await prisma.adAudienceSync.updateMany({
    where: { id: syncId, googleRequestState: { in: OPEN } },
    data: {
      googleRequestState: state,
      googleConfirmed: state === "EXPIRED" ? null : Math.max(0, records - rejected),
      googleRejected: state === "EXPIRED" ? null : rejected,
      googleError,
      googleStatusCheckedAt: now,
      googleStatusNextAt: null,
    },
  });
  if (!settled.count) return;
  const sync = await prisma.adAudienceSync.findUniqueOrThrow({ where: { id: syncId }, include: { audience: true } });
  if (sync.status !== "SUCCESS") return;
  // A successful sync's log line shows Google's rejections as its error, as before.
  if (googleError) await prisma.adAudienceSync.update({ where: { id: syncId }, data: { error: googleError } });
  if (state === "SUCCESS") {
    // An older sync's confirmation doesn't clear the failure of a newer sync.
    const failedSince = await prisma.adAudienceSync.count({ where: { audienceId: sync.audienceId, status: "FAILED", startedAt: { gt: sync.startedAt } } });
    if (!failedSince) await prisma.adAudience.update({ where: { id: sync.audienceId }, data: { failuresInRow: 0 } });
  } else if (state === "FAILED") {
    // Everything sent was rejected: a failed sync, toward the pause (and its one alert).
    const updated = await prisma.adAudience.update({ where: { id: sync.audienceId }, data: { failuresInRow: { increment: 1 }, lastSyncError: googleError } });
    if (updated.failuresInRow >= AUDIENCE_PAUSE_AFTER) await pauseAudience(updated, googleError ?? "Google rejected everything sent.");
  }
}

/**
 * Every Data Manager request an audience sync sent, checked on its own (also those of a sync that failed later).
 * Rejected additions are marked on the member (left out of the size and not sent again unless their details change);
 * a rejected removal puts the member back, so the next sync removes it again (up to AUDIENCE_REMOVAL_TRIES).
 * When Google gives a count but not which records: an addition starts a search (audience-verify: halves sent again
 * until the rejected members are named), a removal is tried again whole (every member put back, under the same cap).
 */
export async function checkAudienceRequests(now = new Date()) {
  const rows = await prisma.adAudienceRequest.findMany({
    where: { ...OPEN_REQUEST, nextAt: { lte: now } },
    orderBy: { nextAt: "asc" },
    take: BATCH,
    include: { sync: { include: { audience: true } } },
  });
  const counts = { checked: 0, confirmed: 0, rejected: 0, processing: 0, expired: 0 };
  for (const row of rows) {
    const claimed = await prisma.adAudienceRequest.updateMany({
      where: { id: row.id, ...OPEN_REQUEST, nextAt: row.nextAt },
      data: { nextAt: new Date(now.getTime() + CLAIM_MS) },
    });
    if (claimed.count === 0) continue;
    counts.checked++;
    const { audience } = row.sync;
    const verify = row.op === "VERIFY";
    const auth = async () => {
      const account = await prisma.adAccount.findFirst({ where: { id: audience.adAccountId, workspaceId: audience.workspaceId }, include: { connection: true } });
      if (!account) throw new Error("The ad account was removed from this workspace.");
      return getConnectorAuth(account.connection);
    };
    const [result] = await check(auth, row.simulated, [row.requestId]);
    const status = result && "status" in result ? result.status : null;

    if (status?.state === "NOT_FOUND") {
      // Google doesn't know the id (or no longer keeps it): asking again for 24 hours won't change that.
      await prisma.adAudienceRequest.update({
        where: { id: row.id },
        data: { state: "EXPIRED", error: "Google doesn't know this request (it may be past Google's retention).", checkedAt: now, nextAt: null },
      });
      if (verify) await verifyAnswered(row, { kind: "unanswered", note: "Google didn't know a check's request" });
      counts.expired++;
    } else if (status && (status.state === "SUCCESS" || status.state === "FAILED" || status.state === "PARTIAL_SUCCESS")) {
      const sent = row.op === "UNKNOWN" ? 0 : row.memberKeys.length;
      const records = status.recordCount ?? row.memberKeys.length;
      const rejected = status.state === "FAILED" ? Math.max(status.failedCount, records) : status.failedCount;
      const mainReason = describeReason(status.errors[0]?.reason ?? "");
      // Members of an older upload (UNKNOWN) weren't recorded in order: Google's indices can't name them.
      let keys = row.op === "UNKNOWN" ? null : rejectedKeys(status, row.memberKeys);
      const countOnly = rejected > 0 && keys === null;
      // A count as large as what was sent names everyone; a removal with a count only is tried again whole.
      if (countOnly && row.op !== "UNKNOWN" && (row.op === "REMOVE" || rejected >= sent)) keys = new Map(row.memberKeys.map((k) => [k, mainReason]));
      let error: string | null = null;
      if (rejected) {
        error = reasonsOf(status);
        if (countOnly && row.op === "REMOVE") error = `${error} (Google gave the count only, so ${sent === 1 ? "the removal is" : `all ${sent} removals are`} sent again)`;
        error = error.slice(0, 500);
      }
      let marked = 0;
      if (keys?.size && (row.op === "ADD" || verify)) {
        const byReason = new Map<string, string[]>();
        for (const [key, reason] of keys) byReason.set(reason, [...(byReason.get(reason) ?? []), key]);
        for (const [reason, list] of byReason) {
          const done = await prisma.adAudienceMember.updateMany({
            where: { audienceId: audience.id, key: { in: list }, rejectedAt: null },
            data: { rejectedAt: now, rejectReason: reason.slice(0, 200) },
          });
          marked += done.count;
        }
      } else if (keys?.size && row.op === "REMOVE") {
        // Still in the list on Google's side: back in ad_audience_members, so the next sync removes them again, up to
        // AUDIENCE_REMOVAL_TRIES rejections; then given up on (kept apart, out of the size, not sent again).
        let givenUp = 0;
        const position = new Map(row.memberKeys.map((key, i) => [key, i]));
        for (const [key, reason] of keys) {
          const removalRejections = (row.priorRejections[position.get(key) ?? -1] ?? 0) + 1;
          const stop = removalRejections >= AUDIENCE_REMOVAL_TRIES;
          if (stop) givenUp++;
          const data = { removalRejections, rejectedAt: stop ? now : null, rejectReason: stop ? `removal given up: ${reason}`.slice(0, 200) : null };
          // A row already there (the person came back meanwhile) is left as it is.
          await prisma.adAudienceMember.createMany({ data: [{ audienceId: audience.id, key, ...hashesOfKey(key), ...data }], skipDuplicates: true });
        }
        if (givenUp) {
          const note = `${givenUp} removal${givenUp === 1 ? "" : "s"} given up after ${AUDIENCE_REMOVAL_TRIES} rejections`;
          error = (error ? `${error}; ${note}` : note).slice(0, 500);
        }
      }
      if (keys?.size) {
        const size = await prisma.adAudienceMember.count({ where: { audienceId: audience.id, ...notRejected } });
        await prisma.adAudience.update({ where: { id: audience.id }, data: { size } });
      }
      await prisma.adAudienceRequest.update({
        where: { id: row.id },
        data: { state: status.state, recordCount: records, rejected, error, checkedAt: now, nextAt: null },
      });
      if (verify) {
        // A check that gives no counts can't clear anyone: the search stops rather than guess.
        const noCounts = status.recordCount == null && status.state !== "FAILED";
        await verifyAnswered(row, { kind: "answered", rejected, marked, countOnly: countOnly && !keys?.size, noCounts });
      } else if ((row.op === "ADD" && countOnly && !keys?.size) || (row.op === "UNKNOWN" && rejected)) {
        await beginSearch(row, { rejected, recordCount: status.recordCount, reason: mainReason }, now);
      }
      counts[rejected ? "rejected" : "confirmed"]++;
    } else if (now.getTime() - row.sentAt.getTime() >= DATA_MANAGER_GIVE_UP_MS) {
      await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { state: "EXPIRED", checkedAt: now, nextAt: null } });
      if (verify) await verifyAnswered(row, { kind: "unanswered", note: "Google didn't answer a check within 24 hours" });
      counts.expired++;
    } else {
      // Still processing, or the check itself failed: again later, until the 24 hours are up.
      await prisma.adAudienceRequest.update({
        where: { id: row.id },
        data: {
          state: status ? "PROCESSING" : row.state,
          error: result && "error" in result ? result.error.slice(0, 500) : null,
          checkedAt: now,
          nextAt: nextCheckAt(row.sentAt, row.checkedAt, now),
        },
      });
      counts.processing++;
    }
    if (!verify) await settleSync(row.syncId, now);
  }
  return counts;
}

/** The worker's tick: both kinds of request, then the halves of searches for rejected members. */
export async function checkDataManagerRequests(now = new Date()) {
  const conversions = await checkConversionRequests(now);
  const audiences = await checkAudienceRequests(now);
  const verifications = await sendAudienceVerifications(now);
  return { conversions, audiences, verifications };
}

