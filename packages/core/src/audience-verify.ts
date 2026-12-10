/**
 * When Google's request status gives a rejected count for an audience upload but not which records (no
 * recordIndices), the members are found by sending halves of it again, each as its own Data Manager request
 * (op VERIFY), and halving whatever still reports rejections until single members (or indices) name them:
 *  - re-adding someone already on a Customer Match list only renews their membership, as Google's DV360 guide says
 *    for the same lists ("If a user is already in your audience, adding their data renews their membership":
 *    https://developers.google.com/display-video/api/guides/tasks/upload-customer-match-audience/update-members);
 *    the Data Manager guides themselves don't say either way;
 *  - halves with no rejections are cleared; a single member, a half Google rejected entirely, or indices: marked rejected;
 *  - bounded: at most VERIFY_MAX_DEPTH halvings (log2 of the batch + 1), VERIFY_DAILY_CAP requests per audience a day,
 *    nothing while the audience is paused or off, and never during a sync of the same audience (same claim);
 *  - a check that comes back without counts (or unanswered) stops the search: nothing is guessed.
 * Uploads from before the members were recorded (op UNKNOWN) get their members back from the sync's time: the people
 * added after the audience's previous sync was logged and up to this sync's log (syncs never overlap), when that
 * sync sent one request; otherwise the log says once that they can't be attributed.
 */
import { DATA_MANAGER_MEMBER_BATCH } from "@ashniva/connectors";
import { prisma, type AdAudienceRequest } from "@ashniva/db";
import { hashesOfKey, lockAudience, notRejected } from "./audiences";
import { connectors } from "./connectors";
import { DATA_MANAGER_FIRST_CHECK_MS, dataManagerRequestIds, googleUploadOptions } from "./google-uploads";
import { getConnectorAuth } from "./tokens";

/** Halvings at most: enough to reach a single member of a full batch, plus one. */
export const VERIFY_MAX_DEPTH = Math.ceil(Math.log2(DATA_MANAGER_MEMBER_BATCH)) + 1;
/** VERIFY requests one audience may send in 24 hours. */
export const VERIFY_DAILY_CAP = 20;
const DAY_MS = 24 * 3_600_000;
/** States of a search still going. */
const SEARCHING = ["WAITING", "SPLIT"];
const OPEN = ["PENDING", "PROCESSING"];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** How deep a search from a request of this many members may go. */
const depthCap = (members: number) => Math.min(VERIFY_MAX_DEPTH, Math.ceil(Math.log2(Math.max(2, members))) + 1);

/** The log's words for a request's search, after Google's reason (null when there is none). */
export function searchNote(r: Pick<AdAudienceRequest, "search" | "found" | "rejected" | "memberKeys" | "searchNote">): string | null {
  const rejected = r.rejected ?? 0;
  const found = r.found ?? 0;
  if (r.search === "WAITING" || r.search === "SPLIT") return `Finding which of ${r.memberKeys.length} Google rejected…`;
  if (r.search === "CANNOT_ATTRIBUTE") return `Cannot attribute: ${r.searchNote ?? "which members it carried wasn't kept"}`;
  if (r.search === "STOPPED") return `Found ${found} of the ${rejected} Google rejected, then stopped: ${r.searchNote ?? "no reason given"}`;
  if (r.search === "DONE") {
    if (!found) return `Sent again, Google accepted all of them`;
    if (found >= rejected) return `Found ${found === 1 ? "the one" : `all ${found}`} Google rejected by sending again; left out of the list`;
    return `Found ${found} of the ${rejected} Google rejected by sending again (left out of the list); the rest were accepted when sent again`;
  }
  return null;
}

async function markRejected(audienceId: string, keys: string[], reason: string, now: Date) {
  if (!keys.length) return 0;
  const marked = await prisma.adAudienceMember.updateMany({ where: { audienceId, key: { in: keys }, ...notRejected }, data: { rejectedAt: now, rejectReason: reason.slice(0, 200) } });
  return marked.count;
}

async function refreshSize(audienceId: string) {
  const size = await prisma.adAudienceMember.count({ where: { audienceId, ...notRejected } });
  await prisma.adAudience.update({ where: { id: audienceId }, data: { size } });
}

/** An older upload's members (op UNKNOWN), from the sync's time; a string when they can't be told. */
async function rebuildOldUpload(row: AdAudienceRequest & { sync: { id: string; audienceId: string; startedAt: Date; finishedAt: Date | null } }, recordCount: number | null): Promise<string[] | string> {
  const { sync } = row;
  if (!sync.finishedAt) return "that sync's time wasn't recorded";
  const requests = await prisma.adAudienceRequest.count({ where: { syncId: sync.id, op: { not: "VERIFY" } } });
  if (requests > 1) return `that sync sent ${requests} requests, and which members each carried wasn't kept`;
  // The sync's log is written when it ends, so its people were added after the previous sync's log.
  const previous = await prisma.adAudienceSync.findFirst({ where: { audienceId: sync.audienceId, startedAt: { lt: sync.startedAt } }, orderBy: { startedAt: "desc" }, select: { startedAt: true, finishedAt: true } });
  const audience = await prisma.adAudience.findUniqueOrThrow({ where: { id: sync.audienceId }, select: { createdAt: true } });
  const from = previous ? (previous.finishedAt ?? previous.startedAt) : new Date(audience.createdAt.getTime() - 1);
  // Members put back after a rejected removal were never part of an addition.
  const members = await prisma.adAudienceMember.findMany({
    where: { audienceId: sync.audienceId, addedAt: { gt: from, lte: sync.finishedAt }, removalRejections: 0 },
    orderBy: { addedAt: "asc" },
    select: { key: true, rejectedAt: true },
  });
  if (!members.length) return "none of the people that sync added are in the list now";
  if (recordCount != null && members.length > recordCount) return `more people were added in that sync's time (${members.length}) than Google counted (${recordCount})`;
  if (members.length > DATA_MANAGER_MEMBER_BATCH) return "more people were added in that sync's time than one request holds";
  return members.filter((m) => !m.rejectedAt).map((m) => m.key);
}

/**
 * Google rejected some records of an addition (ADD, or an older UNKNOWN upload) without saying which: marks them all
 * when it rejected as many as were sent, else starts the search (halves are sent by the next worker tick).
 */
export async function beginSearch(
  row: AdAudienceRequest & { sync: { id: string; audienceId: string; startedAt: Date; finishedAt: Date | null } },
  answer: { rejected: number; recordCount: number | null; reason: string },
  now: Date,
) {
  let keys = row.memberKeys;
  if (row.op === "UNKNOWN") {
    const rebuilt = await rebuildOldUpload(row, answer.recordCount);
    if (typeof rebuilt === "string") {
      await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: "CANNOT_ATTRIBUTE", searchNote: rebuilt.slice(0, 300) } });
      return;
    }
    keys = rebuilt;
  }
  // Everyone sent was rejected (an older upload: as many as Google counted, not just those still here).
  const sent = row.op === "UNKNOWN" ? (answer.recordCount ?? keys.length) : keys.length;
  if (keys.length && answer.rejected >= sent) {
    const found = await markRejected(row.sync.audienceId, keys, answer.reason, now);
    await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { memberKeys: keys, rootId: row.id, search: "DONE", found } });
    await refreshSize(row.sync.audienceId);
    return;
  }
  await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { memberKeys: keys, rootId: row.id, depth: 0, search: "WAITING", found: null, searchNote: null } });
}

/**
 * A VERIFY request answered: what it found, and whether its half is halved again. `marked` is how many members the
 * answer named (and were marked); `countOnly` a rejection without names.
 */
export async function verifyAnswered(
  row: AdAudienceRequest,
  answer: { kind: "answered"; rejected: number; marked: number; countOnly: boolean; noCounts: boolean } | { kind: "unanswered"; note: string },
) {
  const rootId = row.rootId ?? row.id;
  if (answer.kind === "unanswered" || answer.noCounts) {
    const note = answer.kind === "unanswered" ? answer.note : "Google gave no counts for a check";
    await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: "STOPPED", searchNote: note } });
    // Nothing is guessed: the rest of the search stops too (checks already sent are still read).
    await prisma.adAudienceRequest.updateMany({ where: { rootId, search: "WAITING" }, data: { search: "STOPPED", searchNote: note } });
    await prisma.adAudienceRequest.updateMany({ where: { id: rootId, searchNote: null }, data: { searchNote: note } });
  } else if (!answer.rejected) {
    await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: "CLEAR", found: 0 } });
  } else if (!answer.countOnly) {
    await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: "FOUND", found: answer.marked } });
  } else {
    const root = await prisma.adAudienceRequest.findUnique({ where: { id: rootId }, select: { memberKeys: true } });
    const cap = depthCap(root?.memberKeys.length ?? row.memberKeys.length);
    if (row.depth + 1 > cap) {
      const note = `reached ${plural(cap, "halving")}`;
      await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: "STOPPED", searchNote: note } });
      await prisma.adAudienceRequest.updateMany({ where: { id: rootId, searchNote: null }, data: { searchNote: note } });
    } else {
      await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: "WAITING" } });
    }
  }
  await settleSearch(rootId);
}

/**
 * Once nothing of a search is waiting or being checked, the first request gets the total and the sync's log line its
 * result. Only one worker settles it (found is set once).
 */
export async function settleSearch(rootId: string): Promise<boolean> {
  const going = await prisma.adAudienceRequest.count({
    where: { rootId, OR: [{ search: "WAITING" }, { op: "VERIFY", state: { in: OPEN } }] },
  });
  if (going) return false;
  const parts = await prisma.adAudienceRequest.findMany({ where: { rootId, op: "VERIFY" }, select: { found: true, search: true } });
  const found = parts.reduce((n, p) => n + (p.search === "FOUND" ? (p.found ?? 0) : 0), 0);
  const stopped = parts.some((p) => p.search === "STOPPED");
  const root = await prisma.adAudienceRequest.findUnique({ where: { id: rootId }, include: { sync: { select: { audienceId: true } } } });
  if (!root) return false;
  const settled = await prisma.adAudienceRequest.updateMany({
    where: { id: rootId, found: null, search: { in: [...SEARCHING, "STOPPED"] } },
    data: { search: stopped || root.search === "STOPPED" ? "STOPPED" : "DONE", found },
  });
  if (!settled.count) return false;
  await refreshSize(root.sync.audienceId);
  await refreshSyncNote(root.syncId);
  return true;
}

/** The log line of a sync, from its own requests (never the VERIFY ones): totals and Google's reasons. */
export function syncNote(requests: AdAudienceRequest[]) {
  const answered = requests.filter((r) => r.state !== "EXPIRED");
  const rejected = answered.reduce((n, r) => n + (r.rejected ?? 0), 0);
  const records = answered.reduce((n, r) => n + (r.recordCount ?? r.memberKeys.length), 0);
  const notes = [
    ...new Set(
      requests
        .filter((r) => r.rejected && r.error)
        .map((r) => {
          const extra = searchNote(r);
          return extra ? `${r.error}. ${extra}` : r.error!;
        }),
    ),
  ];
  const googleError = rejected ? `Google rejected ${rejected} of ${records}${notes.length ? `: ${notes.join("; ")}` : ""}`.slice(0, 500) : null;
  return { rejected, records, googleError };
}

/** A settled sync's log line again, once a search moved on. */
export async function refreshSyncNote(syncId: string) {
  const sync = await prisma.adAudienceSync.findUnique({ where: { id: syncId }, select: { status: true, googleRequestState: true } });
  if (!sync || !sync.googleRequestState || OPEN.includes(sync.googleRequestState)) return;
  const requests = await prisma.adAudienceRequest.findMany({ where: { syncId, op: { not: "VERIFY" } }, orderBy: { rejected: { sort: "desc", nulls: "last" } } });
  const { googleError } = syncNote(requests);
  await prisma.adAudienceSync.update({ where: { id: syncId }, data: { googleError, ...(sync.status === "SUCCESS" && googleError ? { error: googleError } : {}) } });
}

/**
 * The worker's part: halves every request waiting in a search and sends them (VERIFY), per audience under the sync's
 * claim, within the daily cap. A request that can't be sent stops its branch.
 */
export async function sendAudienceVerifications(now = new Date()) {
  const waiting = await prisma.adAudienceRequest.findMany({ where: { search: "WAITING" }, select: { sync: { select: { audienceId: true } } }, take: 500 });
  const audienceIds = [...new Set(waiting.map((w) => w.sync.audienceId))];
  const counts = { audiences: 0, sent: 0, skipped: 0 };
  for (const audienceId of audienceIds) {
    const audience = await prisma.adAudience.findUnique({ where: { id: audienceId }, include: { workspace: { select: { archivedAt: true, googleUploadApi: true } } } });
    // Paused, off or gone: left waiting until it is back.
    if (!audience || !audience.enabled || audience.pausedAt || audience.workspace.archivedAt || audience.platform !== "GOOGLE" || !audience.externalId) {
      counts.skipped++;
      continue;
    }
    const lock = await lockAudience(audienceId);
    if (!lock) {
      counts.skipped++;
      continue;
    }
    counts.audiences++;
    const touched = new Set<string>();
    try {
      let used = await prisma.adAudienceRequest.count({ where: { op: "VERIFY", sync: { audienceId }, sentAt: { gt: new Date(now.getTime() - DAY_MS) } } });
      const rows = await prisma.adAudienceRequest.findMany({ where: { search: "WAITING", sync: { audienceId } }, orderBy: [{ depth: "asc" }, { sentAt: "asc" }] });
      let send: ((keys: string[]) => Promise<{ requestId: string | null; simulated: boolean }>) | null = null;
      for (const row of rows) {
        const rootId = row.rootId ?? row.id;
        // Only people still in the list (and not marked since) are sent again: anyone removed meanwhile stays removed.
        const current = await prisma.adAudienceMember.findMany({ where: { audienceId, key: { in: row.memberKeys }, ...notRejected }, select: { key: true } });
        const present = new Set(current.map((m) => m.key));
        const keys = row.memberKeys.filter((k) => present.has(k));
        if (!keys.length) {
          await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: row.op === "VERIFY" ? "CLEAR" : "SPLIT", found: row.op === "VERIFY" ? 0 : null } });
          touched.add(rootId);
          continue;
        }
        const mid = Math.ceil(keys.length / 2);
        const halves = keys.length === 1 ? [keys] : [keys.slice(0, mid), keys.slice(mid)];
        if (used + halves.length > VERIFY_DAILY_CAP) break;
        try {
          send ??= await sender(audience);
          for (const half of halves) {
            const sent = await send(half);
            used++;
            if (!sent.requestId) throw new Error("the upload gave no Data Manager request id to check (is the workspace on the Google Ads API?)");
            await prisma.adAudienceRequest.create({
              data: {
                syncId: row.syncId,
                requestId: sent.requestId,
                op: "VERIFY",
                memberKeys: half,
                priorRejections: [],
                simulated: sent.simulated,
                sentAt: now,
                nextAt: new Date(now.getTime() + DATA_MANAGER_FIRST_CHECK_MS),
                parentId: row.id,
                rootId,
                depth: row.depth + 1,
              },
            });
            counts.sent++;
          }
          await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: "SPLIT" } });
        } catch (err) {
          const note = (err instanceof Error ? err.message : String(err)).slice(0, 300);
          await prisma.adAudienceRequest.update({ where: { id: row.id }, data: { search: "STOPPED", searchNote: note } });
          await prisma.adAudienceRequest.updateMany({ where: { id: rootId, searchNote: null }, data: { searchNote: note } });
          touched.add(rootId);
        }
      }
    } finally {
      await lock.release();
    }
    for (const rootId of touched) await settleSearch(rootId);
  }
  return counts;
}

/** Sends members of an audience again, the way its syncs do (same account, API and consent). */
async function sender(audience: { id: string; workspaceId: string; adAccountId: string; externalId: string | null; adConsentAt: Date | null; workspace: { googleUploadApi: string } }) {
  const account = await prisma.adAccount.findFirst({ where: { id: audience.adAccountId, workspaceId: audience.workspaceId, platform: "GOOGLE" }, include: { connection: true } });
  if (!account) throw new Error("The ad account was removed from this workspace.");
  const connector = connectors().get("GOOGLE", account.connection.mode);
  if (!connector.addAudienceMembers) throw new Error("This platform can't take customer lists.");
  const auth = await getConnectorAuth(account.connection);
  const options = googleUploadOptions(audience.workspace.googleUploadApi as Parameters<typeof googleUploadOptions>[0], audience.adConsentAt, account.connection);
  const ref = { externalId: account.externalId, currency: account.currency, meta: account.meta as Record<string, unknown> | null };
  const simulated = account.connection.mode === "DEMO";
  return async (keys: string[]) => {
    const members = keys.map((k) => {
      const h = hashesOfKey(k);
      return { email: h.emailHash, phone: h.phoneHash };
    });
    const sent = await connector.addAudienceMembers!(auth, ref, audience.externalId!, members, options);
    return { requestId: dataManagerRequestIds(sent.response)[0] ?? null, simulated };
  };
}
