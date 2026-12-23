/**
 * Ad audiences: customer lists built from lead stages and site visits, kept in step on Meta (Custom Audiences)
 * and Google Ads (Customer Match). Every sync works out who should be in the list now, compares it with what was
 * uploaded last time (ad_audience_members) and sends only the people to add and to remove.
 *
 * Only one-way hashes leave Ashniva, normalised the way each platform matches them:
 *  - Meta:   email trimmed and lowercased; phone as digits only, with the country code and no leading zeros.
 *  - Google: email trimmed and lowercased, dots and "+suffix" before @gmail.com / @googlemail.com removed; phone in E.164 ("+…").
 * Site visitors are known only by the hashes the tracker stored (SiteIdentity). The email hash matches both
 * platforms (except a Gmail address typed with dots, on Google). Meta lists also get the visitor's phone hash in
 * Meta's format (metaPhoneHash, with the country code); Google needs "+" in the hashed number, so site phones are
 * not sent there. Visitors who never typed an email or phone into a form on the tracked site can't be in a list.
 */
import { DATA_MANAGER_MEMBER_BATCH, isConnectorError, type AudienceMember } from "@ashniva/connectors";
import { prisma, type AdAudience, type LeadStatus } from "@ashniva/db";
import { AUDIENCE_PRESET_INFO, AUDIENCE_SYNC_HOURS, normalizeEmail, phoneKey, planHasFeature, type AudienceDefinition, type AudiencePreset, type PlanId, QUALIFIED_STAGES } from "@ashniva/shared";
import { connectors } from "./connectors";
import { sha256 } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { notify } from "./notifications";
import { DATA_MANAGER_FIRST_CHECK_MS, dataManagerRequestIds, googleUploadOptions } from "./google-uploads";
import { getConnectorAuth } from "./tokens";

/** Failed syncs in a row before syncing pauses and the admins are told (a dead login pauses at once). */
export const AUDIENCE_PAUSE_AFTER = 3;
/** Removals Google rejects before a member is given up on (no longer sent; kept apart, out of the size). */
export const AUDIENCE_REMOVAL_TRIES = 3;
/** Given up after AUDIENCE_REMOVAL_TRIES rejected removals: likely still on Google's list, not sent again. */
export const removalGivenUp = { rejectedAt: { not: null }, removalRejections: { gte: AUDIENCE_REMOVAL_TRIES } };
/** The most people one list holds; beyond this the newest are kept. */
export const AUDIENCE_MAX_MEMBERS = 100_000;
const CHUNK = 5_000;
/** A sync marked running for longer than this died with its worker. */
const RUNNING_STALE_MS = 30 * 60_000;
const SITE_DEFAULTS = { path: "/pricing", days: 30 };

const LEAD_STAGES: Record<Exclude<AudiencePreset, "site_pricing">, LeadStatus[]> = {
  won: ["WON"],
  qualified: [...QUALIFIED_STAGES],
  bad: ["LOST"],
};

// ───────── Hashing, per platform ─────────

const digitsOf = (phone: string) => phone.replace(/\D/g, "").replace(/^0+/, "");

export function metaAudienceHashes(email: string | null | undefined, phone: string | null | undefined): AudienceMember {
  const em = email?.trim().toLowerCase();
  const ph = phone ? digitsOf(phone) : "";
  return { email: em && em.includes("@") ? sha256(em) : null, phone: ph.length >= 7 ? sha256(ph) : null };
}

export function googleEmail(email: string): string | null {
  const v = email.trim().toLowerCase();
  const at = v.lastIndexOf("@");
  if (at < 1) return null;
  const [local, domain] = [v.slice(0, at), v.slice(at + 1)];
  // Google: for gmail.com / googlemail.com only, drop the dots and any "+suffix" from the name.
  return domain === "gmail.com" || domain === "googlemail.com" ? `${local.replace(/\+.*$/, "").replaceAll(".", "")}@${domain}` : v;
}

export function googleAudienceHashes(email: string | null | undefined, phone: string | null | undefined): AudienceMember {
  const em = email ? googleEmail(email) : null;
  const ph = phone ? digitsOf(phone) : "";
  return { email: em ? sha256(em) : null, phone: ph.length >= 8 && ph.length <= 15 ? sha256(`+${ph}`) : null };
}

const keyOf = (m: AudienceMember) => `${m.email ?? ""}|${m.phone ?? ""}`;
/** The hashes a member key stands for (the key is emailHash|phoneHash). */
export const hashesOfKey = (key: string) => {
  const [email = "", phone = ""] = key.split("|");
  return { emailHash: email || null, phoneHash: phone || null };
};
/** Members Google accepted (or that weren't checked): what the list holds. Rejected ones stay recorded, apart. */
export const notRejected = { rejectedAt: null };

// ───────── Who belongs ─────────

export const definitionOf = (a: Pick<AdAudience, "definition" | "preset">) => {
  const d = (a.definition ?? {}) as AudienceDefinition;
  return a.preset === "site_pricing" ? { path: d.path ?? SITE_DEFAULTS.path, days: d.days ?? SITE_DEFAULTS.days } : d;
};

/** Everyone who should be in the list right now, keyed like ad_audience_members. */
export async function desiredMembers(audience: Pick<AdAudience, "workspaceId" | "preset" | "platform" | "definition">): Promise<Map<string, AudienceMember>> {
  const out = new Map<string, AudienceMember>();
  const add = (m: AudienceMember) => {
    if ((m.email || m.phone) && out.size < AUDIENCE_MAX_MEMBERS) out.set(keyOf(m), m);
  };
  const preset = audience.preset as AudiencePreset;

  if (preset !== "site_pricing") {
    const hash = audience.platform === "GOOGLE" ? googleAudienceHashes : metaAudienceHashes;
    const leads = await prisma.lead.findMany({
      where: { workspaceId: audience.workspaceId, status: { in: LEAD_STAGES[preset] }, OR: [{ email: { not: null } }, { phone: { not: null } }] },
      orderBy: { createdTime: "desc" },
      take: AUDIENCE_MAX_MEMBERS,
      select: { email: true, phone: true },
    });
    for (const l of leads) add(hash(l.email, l.phone));
    return out;
  }

  const { path, days } = definitionOf(audience) as { path: string; days: number };
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId: audience.workspaceId, archivedAt: null }, select: { id: true } });
  if (!sites.length) return out;
  const visits = await prisma.siteEvent.findMany({
    where: { propertyId: { in: sites.map((s) => s.id) }, type: "pageview", path: { contains: path, mode: "insensitive" }, createdAt: { gte: new Date(Date.now() - days * 86_400_000) } },
    distinct: ["propertyId", "visitorId"],
    select: { propertyId: true, visitorId: true },
    take: AUDIENCE_MAX_MEMBERS,
  });
  if (!visits.length) return out;

  // Anyone who is already a lead here is left out, matched the way the tracker hashed them.
  const leads = await prisma.lead.findMany({ where: { workspaceId: audience.workspaceId }, select: { email: true, phone: true } });
  const known = new Set<string>();
  for (const l of leads) {
    if (l.email) known.add(sha256(normalizeEmail(l.email)));
    const pk = l.phone ? phoneKey(l.phone) : null;
    if (pk) known.add(sha256(pk));
  }

  const byProperty = new Map<string, string[]>();
  for (const v of visits) byProperty.set(v.propertyId, [...(byProperty.get(v.propertyId) ?? []), v.visitorId]);
  const identities: { visitorKey: string; emailHash: string | null; phoneHash: string | null; metaPhoneHash: string | null }[] = [];
  for (const [propertyId, visitorIds] of byProperty) {
    for (let i = 0; i < visitorIds.length; i += CHUNK) {
      const rows = await prisma.siteIdentity.findMany({
        where: { propertyId, visitorId: { in: visitorIds.slice(i, i + CHUNK) } },
        select: { visitorId: true, emailHash: true, phoneHash: true, metaPhoneHash: true },
      });
      for (const r of rows) identities.push({ visitorKey: `${propertyId}:${r.visitorId}`, emailHash: r.emailHash, phoneHash: r.phoneHash, metaPhoneHash: r.metaPhoneHash });
    }
  }
  const leadVisitors = new Set(identities.filter((i) => (i.emailHash && known.has(i.emailHash)) || (i.phoneHash && known.has(i.phoneHash))).map((i) => i.visitorKey));
  const phoneOf = (i: (typeof identities)[number]) => (audience.platform === "GOOGLE" ? null : i.metaPhoneHash);
  for (const i of identities) if ((i.emailHash || phoneOf(i)) && !leadVisitors.has(i.visitorKey)) add({ email: i.emailHash, phone: phoneOf(i) });
  return out;
}

// ───────── Sync ─────────

type OrgBilling = Parameters<typeof isOrgLocked>[0];
const orgSelect = { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } as const;
export const mayUseAudiences = (org: OrgBilling) => !isOrgLocked(org) && planHasFeature(org.plan as PlanId, "conversions_api");

export interface AudienceSyncOutcome {
  status: "SUCCESS" | "FAILED" | "SKIPPED" | "BUSY" | "PAUSED" | "OFF";
  added: number;
  removed: number;
  size: number;
  error?: string;
}

const stopsSyncing = (err: unknown) => isConnectorError(err) && (err.code === "AUTH_EXPIRED" || err.code === "PERMISSION_DENIED");

/**
 * Brings one audience up to date. Never throws for a platform problem: the outcome is written on the audience and
 * in its sync log. Two syncs of the same audience never run at once.
 */
export async function syncAudience(audienceId: string): Promise<AudienceSyncOutcome> {
  const audience = await prisma.adAudience.findUnique({ where: { id: audienceId }, include: { workspace: { select: { archivedAt: true, googleUploadApi: true, org: { select: orgSelect } } } } });
  const none = { added: 0, removed: 0, size: audience?.size ?? 0 };
  if (!audience || !audience.enabled || audience.workspace.archivedAt) return { status: "OFF", ...none };
  if (audience.pausedAt) return { status: "PAUSED", ...none };

  // Claim: one sync at a time (a claim older than RUNNING_STALE_MS belonged to a worker that died).
  const claimed = await prisma.adAudience.updateMany({
    where: { id: audience.id, OR: [{ lastSyncStatus: null }, { lastSyncStatus: { not: "RUNNING" } }, { updatedAt: { lt: new Date(Date.now() - RUNNING_STALE_MS) } }] },
    data: { lastSyncStatus: "RUNNING" },
  });
  if (claimed.count === 0) return { status: "BUSY", ...none };

  // Data Manager requests sent by this sync, with the members in the order sent: each is checked later (as Google can
  // still reject records), whatever happens to the rest of the sync.
  const requests: { requestId: string; op: "ADD" | "REMOVE"; memberKeys: string[]; priorRejections: number[] }[] = [];
  const track = (op: "ADD" | "REMOVE", response: unknown, keys: string[], prior: number[] = []) => {
    if (audience.platform !== "GOOGLE") return;
    // One request per DATA_MANAGER_MEMBER_BATCH members, in order (a part here is at most one batch).
    const slice = <T>(list: T[], i: number) => list.slice(i * DATA_MANAGER_MEMBER_BATCH, (i + 1) * DATA_MANAGER_MEMBER_BATCH);
    dataManagerRequestIds(response).forEach((requestId, i) => requests.push({ requestId, op, memberKeys: slice(keys, i), priorRejections: slice(prior, i) }));
  };
  const log = async (status: "SUCCESS" | "FAILED" | "SKIPPED", r: { added?: number; removed?: number; size: number; error?: string | null; simulated?: boolean }) => {
    const finishedAt = new Date();
    await prisma.adAudienceSync.create({
      data: {
        audienceId: audience.id,
        status,
        added: r.added ?? 0,
        removed: r.removed ?? 0,
        size: r.size,
        error: r.error ?? null,
        simulated: r.simulated ?? audience.simulated,
        finishedAt,
        googleRequestIds: requests.map((r) => r.requestId),
        googleRequestState: requests.length ? "PENDING" : null,
        requests: {
          create: requests.map((q) => ({ ...q, simulated: r.simulated ?? audience.simulated, sentAt: finishedAt, nextAt: new Date(finishedAt.getTime() + DATA_MANAGER_FIRST_CHECK_MS) })),
        },
      },
    });
  };
  const skip = async (error: string): Promise<AudienceSyncOutcome> => {
    await prisma.adAudience.update({ where: { id: audience.id }, data: { lastSyncAt: new Date(), lastSyncStatus: "SKIPPED", lastSyncError: error } });
    await log("SKIPPED", { size: audience.size, error });
    return { status: "SKIPPED", ...none, error };
  };
  if (!mayUseAudiences(audience.workspace.org)) return skip("Audiences aren't available on the current plan.");
  if (!audience.privacyAckAt) return skip("Confirm that your privacy policy covers sharing customer data first.");

  let added = 0;
  let removed = 0;
  let simulated = audience.simulated;
  try {
    const account = await prisma.adAccount.findFirst({ where: { id: audience.adAccountId, workspaceId: audience.workspaceId, platform: audience.platform }, include: { connection: true } });
    if (!account) throw new Error("The ad account was removed from this workspace. Delete this audience or pick another account.");
    simulated = account.connection.mode === "DEMO";
    const connector = connectors().get(audience.platform, account.connection.mode);
    if (!connector.createCustomerAudience || !connector.addAudienceMembers || !connector.removeAudienceMembers) throw new Error("This platform can't take customer lists.");
    const auth = await getConnectorAuth(account.connection);
    // Google: the workspace's upload API (Data Manager unless it picked the legacy one) and the consent confirmed for this list.
    const options = audience.platform === "GOOGLE" ? googleUploadOptions(audience.workspace.googleUploadApi, audience.adConsentAt, account.connection) : undefined;
    const ref = { externalId: account.externalId, currency: account.currency, meta: account.meta as Record<string, unknown> | null };

    const desired = await desiredMembers(audience);
    const stored = await prisma.adAudienceMember.findMany({ where: { audienceId: audience.id }, select: { key: true, emailHash: true, phoneHash: true, rejectedAt: true, removalRejections: true } });
    // Members Google rejected count as stored: they aren't sent again unless their details (so their key) change.
    const storedKeys = new Set(stored.map((m) => m.key));
    const toAdd = [...desired].filter(([k]) => !storedKeys.has(k));
    const gone = stored.filter((m) => !desired.has(m.key));
    const toRemove = gone.filter((m) => !m.rejectedAt && (m.emailHash || m.phoneHash));
    const givenUp = (m: (typeof stored)[number]) => m.rejectedAt && m.removalRejections >= AUDIENCE_REMOVAL_TRIES;
    // Rejected additions that left the list were never in it on Google's side: forgotten here, nothing to send.
    // Removals given up on stay recorded (shown apart) while the person stays out of the list.
    const droppedRejected = gone.filter((m) => m.rejectedAt && !givenUp(m)).map((m) => m.key);
    // A given-up removal whose person belongs in the list again: they are on Google's list, so they count again.
    const back = stored.filter((m) => givenUp(m) && desired.has(m.key)).map((m) => m.key);
    if (back.length) await prisma.adAudienceMember.updateMany({ where: { audienceId: audience.id, key: { in: back } }, data: { rejectedAt: null, rejectReason: null, removalRejections: 0 } });
    if (droppedRejected.length) await prisma.adAudienceMember.deleteMany({ where: { audienceId: audience.id, key: { in: droppedRejected }, rejectedAt: { not: null }, removalRejections: { lt: AUDIENCE_REMOVAL_TRIES } } });

    let externalId = audience.externalId;
    if (!externalId) {
      const info = AUDIENCE_PRESET_INFO[audience.preset as AudiencePreset];
      externalId = (await connector.createCustomerAudience(auth, ref, { name: audience.name, description: `${info?.description ?? ""} Kept up to date by Ashniva Ads.`.trim() })).id;
      await prisma.adAudience.update({ where: { id: audience.id }, data: { externalId, simulated } });
    }

    // Each step is saved as soon as the platform has it, so a later failure never re-sends or loses track of it.
    for (let i = 0; i < toAdd.length; i += CHUNK * 2) {
      const part = toAdd.slice(i, i + CHUNK * 2);
      const sent = await connector.addAudienceMembers(auth, ref, externalId, part.map(([, m]) => m), options);
      track("ADD", sent.response, part.map(([key]) => key));
      await prisma.adAudienceMember.createMany({ data: part.map(([key, m]) => ({ audienceId: audience.id, key, emailHash: m.email ?? null, phoneHash: m.phone ?? null })), skipDuplicates: true });
      added += part.length;
    }
    for (let i = 0; i < toRemove.length; i += CHUNK * 2) {
      const part = toRemove.slice(i, i + CHUNK * 2);
      const sent = await connector.removeAudienceMembers(auth, ref, externalId, part.map((m) => ({ email: m.emailHash, phone: m.phoneHash })), options);
      track("REMOVE", sent.response, part.map((m) => m.key), part.map((m) => m.removalRejections));
      await prisma.adAudienceMember.deleteMany({ where: { audienceId: audience.id, key: { in: part.map((m) => m.key) } } });
      removed += part.length;
    }

    const size = await prisma.adAudienceMember.count({ where: { audienceId: audience.id, ...notRejected } });
    // Requests still to be confirmed by Google leave the failure count alone: the check clears it, or a rejection adds to it.
    await prisma.adAudience.update({
      where: { id: audience.id },
      data: { size, simulated, lastSyncAt: new Date(), lastSyncStatus: "SUCCESS", lastSyncError: null, ...(requests.length ? {} : { failuresInRow: 0 }) },
    });
    await log("SUCCESS", { added, removed, size, simulated });
    return { status: "SUCCESS", added, removed, size };
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const size = await prisma.adAudienceMember.count({ where: { audienceId: audience.id, ...notRejected } });
    const updated = await prisma.adAudience.update({
      where: { id: audience.id },
      data: { size, lastSyncAt: new Date(), lastSyncStatus: "FAILED", lastSyncError: message, failuresInRow: { increment: 1 } },
    });
    await log("FAILED", { added, removed, size, error: message, simulated });
    if (stopsSyncing(err) || updated.failuresInRow >= AUDIENCE_PAUSE_AFTER) await pauseAudience(updated, message);
    return { status: "FAILED", added, removed, size, error: message };
  }
}

/**
 * Holds the same claim a sync takes (lastSyncStatus RUNNING), for other work that sends to the list, so it never runs
 * during a sync of the same audience (nor a sync during it). Null when a sync (or other holder) has it. release()
 * puts back the status it found. A RUNNING claim, even a stale one, is left for the sync to take over.
 */
export async function lockAudience(audienceId: string): Promise<{ release: () => Promise<void> } | null> {
  const found = await prisma.adAudience.findUnique({ where: { id: audienceId }, select: { lastSyncStatus: true } });
  if (!found || found.lastSyncStatus === "RUNNING") return null;
  const previous = found.lastSyncStatus;
  const claimed = await prisma.adAudience.updateMany({ where: { id: audienceId, lastSyncStatus: previous }, data: { lastSyncStatus: "RUNNING" } });
  if (claimed.count === 0) return null;
  return {
    release: async () => {
      await prisma.adAudience.updateMany({ where: { id: audienceId, lastSyncStatus: "RUNNING" }, data: { lastSyncStatus: previous } });
    },
  };
}

export async function pauseAudience(audience: Pick<AdAudience, "id" | "orgId" | "workspaceId" | "name">, message: string) {
  // Only the call that actually pauses sends the alert.
  const paused = await prisma.adAudience.updateMany({ where: { id: audience.id, pausedAt: null }, data: { pausedAt: new Date(), pauseReason: message } });
  if (paused.count === 0) return;
  await notify({
    orgId: audience.orgId,
    workspaceId: audience.workspaceId,
    type: "conversions.audience_paused",
    title: `Audience sync is paused: ${audience.name}`,
    body: message,
    link: `/w/${audience.workspaceId}/conversions`,
    roles: ["OWNER", "ADMIN"],
    email: true,
    emailPref: "syncFailures",
  }).catch((err) => console.error("[audiences] alert failed", err));
}

/** Every audience whose last sync is AUDIENCE_SYNC_HOURS old (or that never synced). Runs from the worker. */
export async function syncDueAudiences(now = new Date()) {
  const due = await prisma.adAudience.findMany({
    where: {
      enabled: true,
      pausedAt: null,
      workspace: { archivedAt: null },
      // A few minutes' slack so a tick just before the mark doesn't wait a whole extra round.
      OR: [{ lastSyncAt: null }, { lastSyncAt: { lte: new Date(now.getTime() - AUDIENCE_SYNC_HOURS * 3_600_000 + 10 * 60_000) } }],
    },
    orderBy: { lastSyncAt: { sort: "asc", nulls: "first" } },
    take: 200,
    select: { id: true },
  });
  const counts = { checked: due.length, synced: 0, failed: 0 };
  for (const a of due) {
    const r = await syncAudience(a.id);
    if (r.status === "SUCCESS") counts.synced++;
    if (r.status === "FAILED") counts.failed++;
  }
  return counts;
}
