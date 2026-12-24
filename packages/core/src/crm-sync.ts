/**
 * Two-way CRM sync (HubSpot, Zoho CRM, Salesforce, LeadSquared).
 *
 *  - Push: leads that arrive after the CRM was connected are created in it (contact / lead), with source, campaign,
 *    UTM, click ids and our lead id. An existing record (our id, then email, then phone) is linked instead.
 *  - Pull: every 15 minutes (sooner when the CRM's webhook says something changed) the records changed since the last
 *    pull are read. Each one's stage is mapped (per connection) to NEW / CONTACTED / QUALIFIED / WON / LOST and the
 *    deal value is read; the change goes through changeLead, the same path as a change made in the app, so the
 *    audit log, conversions and late values to Meta / Google behave the same.
 *  - Bring in: a lead record created straight in the CRM (on or after importSince, by default since connecting) that
 *    matches none of our leads becomes a new lead here (platform none, "CRM & website"), linked to its record, so its
 *    stage and value keep coming back and app changes are written to it like any other linked lead.
 *  - Conflicts: the latest change wins. A change someone made in the app after the CRM's change is kept, and the
 *    skipped CRM change is written to the audit log ("lead.crm_conflict").
 *  - Write-back: a change made in the app (status, value, owner, note) is written to the linked CRM record (status via
 *    the reverse of the stage map, value to the value field, owner by the member's email, the note as a CRM note).
 *    Changes are marked on the link (crm-queue.ts) and written by the worker, after a pull, so a newer CRM change wins
 *    (latest change wins, both ways). What was written is kept on the link: the CRM's own "modified" echo of it is
 *    ignored by the next pull instead of being taken for a CRM change.
 *  - Send existing leads (backfill): leads that arrived in a chosen range before the connection, in batches, resumable
 *    (a cursor on the connection), linked or created as new leads are.
 *  - Failures: a sync that fails CRM_PAUSE_AFTER times in a row (or at once on lost access) pauses and alerts the admins.
 *    One run at a time per connection (a lock on the connection).
 */
import { randomBytes } from "node:crypto";
import { prisma, Prisma, num, type CrmConnection, type CrmLeadLink, type Lead } from "@ashniva/db";
import { CRM_INFO, PLATFORM_INFO, parseStageKey, phoneKey, planHasFeature, stageForStatus, statusFromStages, type CrmProvider, type CrmStageMap, type CrmStageOption, type PlanId } from "@ashniva/shared";
import { audit } from "./audit";
import { clickOf } from "./conversions";
import { decryptSecret, encryptSecret } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { changeLead, type LeadChangeInput } from "./lead-workflow";
import { onLeadsArrived } from "./lead-routing";
import { pushNewLeads } from "./push-notifications";
import { notify } from "./notifications";
import { enqueueCrmSync, type CrmWriteField } from "./crm-queue";
import { CrmError, isCrmError } from "./crm/http";
import { hubspot, hubspotConfigured } from "./crm/hubspot";
import { leadsquared } from "./crm/leadsquared";
import { salesforce, salesforceConfigured } from "./crm/salesforce";
import type { CrmAdapter, CrmContext, CrmLeadPayload, CrmRecord, CrmRecordUpdate, CrmWriteTarget } from "./crm/types";
import { zoho, zohoConfigured, zohoWatch } from "./crm/zoho";

export { CrmError, isCrmError } from "./crm/http";
export * from "./crm-queue";
export * from "./crm/hubspot";
export * from "./crm/zoho";
export * from "./crm/salesforce";
export * from "./crm/leadsquared";
export type { CrmAdapter, CrmContext, CrmLeadPayload, CrmRecord, CrmRecordUpdate, CrmWriteTarget, CrmWriteTargets } from "./crm/types";

export const CRM_ADAPTERS: Record<CrmProvider, CrmAdapter> = { HUBSPOT: hubspot, ZOHO: zoho, SALESFORCE: salesforce, LEADSQUARED: leadsquared };
/** Failed runs in a row before the sync pauses. */
export const CRM_PAUSE_AFTER = 5;
export const CRM_PULL_EVERY_MS = 15 * 60_000;
/** A lead that failed to push this many times is left alone (the log says why). */
const PUSH_MAX_TRIES = 3;
const PUSH_BATCH = 25;
/** Re-read a little before the cursor: CRMs index changes with a small delay. */
const OVERLAP_MS = 2 * 60_000;
const REFRESH_MARGIN_MS = 5 * 60_000;
/** Zoho notification channels last at most a week; renewed when less than a day is left. */
const ZOHO_WATCH_DAYS = 6;
/** Write-back: links written per run, tries before giving up on one, and the wait before each retry. */
const WRITE_BATCH = 50;
export const CRM_WRITE_MAX_TRIES = 5;
const WRITE_BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
/** A CRM record modified this close to our write, matching what we wrote, is our own echo. */
const ECHO_WINDOW_MS = 2 * 60_000;
/** Backfill: leads per batch, and how long one run keeps sending before it lets the next run carry on. */
const BACKFILL_BATCH = 25;
const BACKFILL_RUN_MS = 45_000;
/** A run holds the connection this long at most (a crashed worker's lock runs out). */
const LOCK_MS = 10 * 60_000;
/** The CRM sync is a Conversions feature: it feeds the stage events sent to Meta and Google. */
export const CRM_FEATURE = "conversions_api" as const;

export const crmConfigured = (): Record<CrmProvider, boolean> => ({ HUBSPOT: hubspotConfigured(), ZOHO: zohoConfigured(), SALESFORCE: salesforceConfigured(), LEADSQUARED: true });

/** Where CRMs reach us: the public web address (the web app proxies /api). */
export const publicBaseUrl = () => (process.env.OAUTH_REDIRECT_BASE || process.env.WEB_URL || "http://localhost:3100").replace(/\/$/, "");
export const crmWebhookUrl = (c: Pick<CrmConnection, "provider" | "webhookKey">) =>
  c.provider === "HUBSPOT" ? `${publicBaseUrl()}/api/inbound/crm/hubspot` : `${publicBaseUrl()}/api/inbound/crm/${c.provider.toLowerCase()}/${c.webhookKey}`;

export const newWebhookKey = () => randomBytes(18).toString("base64url");
/** Zoho takes a token of at most 50 characters. */
export const newWebhookSecret = () => randomBytes(24).toString("base64url");

// ───────── Auth ─────────

async function context(conn: CrmConnection): Promise<CrmContext> {
  const keys = conn.credentialsEnc ? (JSON.parse(decryptSecret(conn.credentialsEnc)) as { accessKey: string; secretKey: string }) : null;
  let accessToken = conn.accessTokenEnc ? decryptSecret(conn.accessTokenEnc) : "";
  let apiBase = conn.apiBase;
  if (conn.refreshTokenEnc && conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() - Date.now() < REFRESH_MARGIN_MS) {
    ({ accessToken, apiBase } = await refresh(conn));
  }
  if (!accessToken && !keys) throw new CrmError("AUTH", `Reconnect ${CRM_INFO[conn.provider].name}.`);
  return { accessToken, apiBase, keys, valueField: conn.valueField };
}

async function refresh(conn: CrmConnection) {
  const adapter = CRM_ADAPTERS[conn.provider];
  if (!adapter.refresh || !conn.refreshTokenEnc) throw new CrmError("AUTH", `${CRM_INFO[conn.provider].name} access expired. Reconnect it.`);
  const t = await adapter.refresh(decryptSecret(conn.refreshTokenEnc), conn.authBase);
  const apiBase = t.apiBase ?? conn.apiBase;
  await prisma.crmConnection.update({
    where: { id: conn.id },
    data: {
      accessTokenEnc: encryptSecret(t.accessToken),
      // Most CRMs keep the refresh token; Salesforce with rotation and HubSpot may send a new one.
      ...(t.refreshToken ? { refreshTokenEnc: encryptSecret(t.refreshToken) } : {}),
      tokenExpiresAt: t.expiresAt ?? null,
      apiBase,
    },
  });
  conn.accessTokenEnc = encryptSecret(t.accessToken);
  conn.tokenExpiresAt = t.expiresAt ?? null;
  conn.apiBase = apiBase;
  return { accessToken: t.accessToken, apiBase };
}

/** Runs a CRM call; a rejected token is refreshed once and the call tried again (Salesforce tokens carry no expiry). */
export async function withCrm<T>(conn: CrmConnection, fn: (ctx: CrmContext, adapter: CrmAdapter) => Promise<T>): Promise<T> {
  const adapter = CRM_ADAPTERS[conn.provider];
  const ctx = await context(conn);
  try {
    return await fn(ctx, adapter);
  } catch (err) {
    if (!(isCrmError(err) && err.kind === "AUTH" && conn.refreshTokenEnc && adapter.refresh)) throw err;
    const { accessToken, apiBase } = await refresh(conn);
    return fn({ ...ctx, accessToken, apiBase }, adapter);
  }
}

export async function listCrmStages(conn: CrmConnection): Promise<CrmStageOption[]> {
  return withCrm(conn, (ctx, adapter) => adapter.listStages(ctx));
}

// ───────── Push ─────────

const first = (fields: Record<string, string[]>, re: RegExp) => {
  for (const [k, v] of Object.entries(fields)) if (re.test(k.trim()) && v?.[0]?.trim()) return v[0].trim();
  return null;
};

/** What goes into the CRM for a lead. */
export async function crmLeadPayload(lead: Lead): Promise<CrmLeadPayload> {
  const fields = (lead.fields ?? {}) as Record<string, string[]>;
  const utm = {
    source: first(fields, /^utm_?source$/i),
    medium: first(fields, /^utm_?medium$/i),
    campaign: first(fields, /^utm_?campaign$/i),
    term: first(fields, /^utm_?term$/i),
    content: first(fields, /^utm_?content$/i),
  };
  const platformName = lead.platform ? PLATFORM_INFO[lead.platform]?.name ?? lead.platform : null;
  const source = [platformName ? `${platformName}${lead.isOrganic ? " (organic)" : ""}` : "CRM / website", lead.source].filter(Boolean).join(" · ");
  const gclid = lead.gclid ?? first(fields, /^gclid$/i) ?? (await clickOf(lead, "gclid").catch(() => null))?.id ?? null;
  const fbclid = first(fields, /^fbclid$/i) ?? (await clickOf(lead, "fbclid").catch(() => null))?.id ?? null;
  const lines = [
    `Ashniva lead ID: ${lead.id}`,
    `Source: ${source}`,
    lead.campaignName && `Campaign: ${lead.campaignName}`,
    lead.adName && `Ad: ${lead.adName}`,
    lead.formName && `Form: ${lead.formName}`,
    (utm.source || utm.medium || utm.campaign) && `UTM: ${[utm.source, utm.medium, utm.campaign, utm.term, utm.content].map((v) => v ?? "-").join(" / ")}`,
    gclid && `Google click ID (gclid): ${gclid}`,
    fbclid && `Meta click ID (fbclid): ${fbclid}`,
    `Arrived: ${lead.createdTime.toISOString()}`,
  ].filter(Boolean);
  return {
    leadId: lead.id,
    name: lead.name,
    firstName: first(fields, /^first_?name$/i),
    lastName: first(fields, /^last_?name$/i),
    email: lead.email,
    phone: lead.phone,
    company: first(fields, /^(company|company_name|organization|business_name)$/i),
    source,
    platform: lead.platform,
    campaign: lead.campaignName,
    adName: lead.adName,
    formName: lead.formName,
    utm,
    gclid,
    fbclid,
    createdTime: lead.createdTime,
    summary: lines.join("\n"),
  };
}

async function log(connectionId: string, entry: { direction: "push" | "pull" | "webhook" | "write" | "backfill"; outcome: string; leadId?: string | null; externalId?: string | null; message?: string | null }) {
  await prisma.crmSyncLog.create({ data: { connectionId, ...entry, message: entry.message?.slice(0, 500) ?? null } }).catch((err) => console.error("[crm] log failed", err));
}

/** Leads that failed PUSH_MAX_TRIES times, or whose CRM record already belongs to another lead: not sent again. */
async function pushGiveUps(conn: CrmConnection) {
  const failed = await prisma.crmSyncLog.groupBy({ by: ["leadId"], where: { connectionId: conn.id, direction: { in: ["push", "backfill"] }, outcome: "FAILED", leadId: { not: null } }, _count: { _all: true } });
  const duplicates = await prisma.crmSyncLog.findMany({ where: { connectionId: conn.id, direction: { in: ["push", "backfill"] }, outcome: "DUPLICATE", leadId: { not: null } }, select: { leadId: true } });
  return [...failed.filter((f) => f._count._all >= PUSH_MAX_TRIES).map((f) => f.leadId!), ...duplicates.map((d) => d.leadId!)];
}

/**
 * Sends one lead: links the CRM record that already has it (our id, email, phone), else creates one. Lost access or a
 * rate limit is thrown (it stops the run); anything else is logged as this lead's failure.
 */
async function pushOne(conn: CrmConnection, lead: Lead, direction: "push" | "backfill"): Promise<"CREATED" | "LINKED" | "DUPLICATE" | "FAILED"> {
  try {
    const payload = await crmLeadPayload(lead);
    const { id, linked } = await withCrm(conn, async (ctx, adapter) => {
      const existing = await adapter.findExisting(ctx, payload);
      return existing ? { id: existing, linked: true } : adapter.createLead(ctx, payload);
    });
    // Another lead of ours may already be linked to that record (same person twice): keep the first link.
    const taken = await prisma.crmLeadLink.findUnique({ where: { connectionId_externalId: { connectionId: conn.id, externalId: id } }, select: { leadId: true } });
    if (taken && taken.leadId !== lead.id) {
      // Not pushed again: the CRM already has this person under the first lead.
      await log(conn.id, { direction, outcome: "DUPLICATE", leadId: lead.id, externalId: id, message: "The CRM record is already linked to another lead (same email or phone)." });
      return "DUPLICATE";
    }
    await prisma.crmLeadLink.upsert({
      where: { connectionId_leadId: { connectionId: conn.id, leadId: lead.id } },
      create: { connectionId: conn.id, leadId: lead.id, externalId: id, pushedAt: new Date() },
      update: { externalId: id, pushedAt: new Date() },
    });
    await log(conn.id, { direction, outcome: linked ? "LINKED" : "CREATED", leadId: lead.id, externalId: id });
    return linked ? "LINKED" : "CREATED";
  } catch (err) {
    if (stopsRun(err)) throw err;
    await log(conn.id, { direction, outcome: "FAILED", leadId: lead.id, message: err instanceof Error ? err.message : String(err) });
    return "FAILED";
  }
}

/** Lost access, a rate limit or an outage stops the whole run (and counts as its failure); anything else is one record's problem. */
const stopsRun = (err: unknown) => isCrmError(err) && (err.stopsSync || err.kind === "RATE_LIMITED" || err.kind === "UNAVAILABLE");

/** Pushes leads that arrived since the CRM was connected and aren't in it yet. */
export async function pushLeadsToCrm(conn: CrmConnection) {
  const giveUp = await pushGiveUps(conn);
  const leads = await prisma.lead.findMany({
    where: { workspaceId: conn.workspaceId, createdAt: { gte: conn.pushSince }, crmLinks: { none: { connectionId: conn.id } }, ...(giveUp.length ? { id: { notIn: giveUp } } : {}) },
    orderBy: { createdAt: "asc" },
    take: PUSH_BATCH,
  });
  const out = { created: 0, linked: 0, failed: 0 };
  for (const lead of leads) {
    const outcome = await pushOne(conn, lead, "push");
    if (outcome === "CREATED") out.created++;
    else if (outcome === "LINKED") out.linked++;
    else if (outcome === "FAILED") out.failed++;
  }
  if (out.created || out.linked) await prisma.crmConnection.update({ where: { id: conn.id }, data: { lastPushedAt: new Date() } });
  if (out.failed && !out.created && !out.linked) throw new CrmError("INVALID", `${CRM_INFO[conn.provider].name} rejected ${out.failed} lead(s). See the sync log.`);
  return out;
}

// ───────── Send existing leads (backfill) ─────────

/** Midnight of a calendar day in a time zone. */
export function dayStartIn(day: string, timeZone: string) {
  const guess = new Date(`${day}T00:00:00Z`);
  const offset = (at: Date) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(at)
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - at.getTime();
  };
  const first = new Date(guess.getTime() - offset(guess));
  // Across a DST change the offset at the result can differ from the guess's.
  return new Date(guess.getTime() - offset(first));
}

const backfillWhere = (conn: Pick<CrmConnection, "id" | "workspaceId">, from: Date, to: Date): Prisma.LeadWhereInput => ({
  workspaceId: conn.workspaceId,
  createdAt: { gte: from, lt: to },
  // Abandoned-form leads (landing pages) aren't leads yet.
  isPartial: false,
});

/** Starts (or restarts) "Send existing leads" for the leads that arrived in [from, to). Returns how many it will look at. */
export async function startCrmBackfill(conn: CrmConnection, range: { from: Date; to: Date }) {
  const total = await prisma.lead.count({ where: { ...backfillWhere(conn, range.from, range.to), crmLinks: { none: { connectionId: conn.id } } } });
  await prisma.crmConnection.update({
    where: { id: conn.id },
    data: { backfillStatus: "RUNNING", backfillFrom: range.from, backfillTo: range.to, backfillCursorAt: null, backfillCursorId: null, backfillTotal: total, backfillDone: 0, backfillStartedAt: new Date(), backfillFinishedAt: null },
  });
  await log(conn.id, { direction: "backfill", outcome: "STARTED", message: `Sending ${total} existing lead(s) that arrived ${range.from.toISOString().slice(0, 10)} to ${new Date(range.to.getTime() - 1).toISOString().slice(0, 10)}.` });
  await enqueueCrmSync(conn.id).catch((err) => console.error("[crm] backfill not queued", conn.id, err));
  return total;
}

export async function cancelCrmBackfill(conn: CrmConnection) {
  const { count } = await prisma.crmConnection.updateMany({ where: { id: conn.id, backfillStatus: "RUNNING" }, data: { backfillStatus: "CANCELLED", backfillFinishedAt: new Date() } });
  if (count) await log(conn.id, { direction: "backfill", outcome: "CANCELLED", message: `Stopped after ${conn.backfillDone} of ${conn.backfillTotal}.` });
  return count > 0;
}

/**
 * Sends the next existing leads, batch by batch, until the range is done or this run's time is up; the cursor
 * (arrival time, id) is saved after every lead, so a failed or stopped run carries on where it left off.
 */
export async function runCrmBackfill(conn: CrmConnection, budgetMs = BACKFILL_RUN_MS) {
  const out = { created: 0, linked: 0, failed: 0, skipped: 0, done: false };
  if (conn.backfillStatus !== "RUNNING" || !conn.backfillFrom || !conn.backfillTo) return out;
  const started = Date.now();
  const giveUp = new Set(await pushGiveUps(conn));
  let cursor = conn.backfillCursorAt && conn.backfillCursorId ? { at: conn.backfillCursorAt, id: conn.backfillCursorId } : null;
  while (Date.now() - started < budgetMs) {
    const leads = await prisma.lead.findMany({
      where: { ...backfillWhere(conn, conn.backfillFrom, conn.backfillTo), ...(cursor ? { OR: [{ createdAt: { gt: cursor.at } }, { createdAt: cursor.at, id: { gt: cursor.id } }] } : {}) },
      include: { crmLinks: { where: { connectionId: conn.id }, select: { id: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: BACKFILL_BATCH,
    });
    if (!leads.length) {
      out.done = true;
      break;
    }
    for (const { crmLinks, ...lead } of leads) {
      // Someone may have cancelled it meanwhile.
      if (out.created + out.linked + out.failed + out.skipped > 0 && (out.created + out.linked + out.failed + out.skipped) % BACKFILL_BATCH === 0) {
        const now = await prisma.crmConnection.findUnique({ where: { id: conn.id }, select: { backfillStatus: true } });
        if (now?.backfillStatus !== "RUNNING") return out;
      }
      let counted = true;
      if (crmLinks.length || giveUp.has(lead.id)) {
        // Already in the CRM (pushed or matched since), or given up on earlier: nothing to send.
        out.skipped++;
        counted = !crmLinks.length;
      } else {
        const outcome = await pushOne(conn, lead, "backfill");
        if (outcome === "CREATED") out.created++;
        else if (outcome === "LINKED") out.linked++;
        else if (outcome === "FAILED") out.failed++;
        else out.skipped++;
      }
      cursor = { at: lead.createdAt, id: lead.id };
      await prisma.crmConnection.update({ where: { id: conn.id }, data: { backfillCursorAt: cursor.at, backfillCursorId: cursor.id, ...(counted ? { backfillDone: { increment: 1 } } : {}) } });
    }
    if (leads.length < BACKFILL_BATCH) {
      out.done = true;
      break;
    }
  }
  if (out.done) {
    const finished = await prisma.crmConnection.updateMany({ where: { id: conn.id, backfillStatus: "RUNNING" }, data: { backfillStatus: "DONE", backfillFinishedAt: new Date() } });
    if (finished.count) {
      const since = conn.backfillStartedAt ?? new Date(0);
      const counts = await prisma.crmSyncLog.groupBy({ by: ["outcome"], where: { connectionId: conn.id, direction: "backfill", createdAt: { gte: since }, leadId: { not: null } }, _count: { _all: true } });
      const n = (o: string) => counts.find((c) => c.outcome === o)?._count._all ?? 0;
      await log(conn.id, { direction: "backfill", outcome: "DONE", message: `Existing leads sent: ${n("CREATED")} created, ${n("LINKED")} linked, ${n("DUPLICATE")} duplicate, ${n("FAILED")} failed.` });
    }
  }
  if (out.created || out.linked) await prisma.crmConnection.update({ where: { id: conn.id }, data: { lastPushedAt: new Date() } });
  return out;
}

// ───────── Write-back ─────────

/** What one write set on one record, kept on the link to spot the CRM's echo of it. */
interface WrittenState {
  object: "lead" | "deal";
  id: string;
  stageKey?: string;
  value?: number | null;
}
interface Written {
  startedAt: string;
  records: WrittenState[];
}

const retryAt = (attempt: number) => new Date(Date.now() + WRITE_BACKOFF_MS[Math.min(attempt - 1, WRITE_BACKOFF_MS.length - 1)]!);

/**
 * Writes the app's changes to the linked CRM records that are due. Runs after a pull, so a CRM change newer than the
 * app's has already been applied (or recorded as a conflict) and is never overwritten.
 */
export async function writeBackToCrm(conn: CrmConnection) {
  const out = { written: 0, skipped: 0, conflicts: 0, failed: 0, retrying: 0 };
  if (!conn.writeBackEnabled) return out;
  const due = await prisma.crmLeadLink.findMany({
    where: { connectionId: conn.id, writeQueuedAt: { lte: new Date() } },
    include: { lead: true },
    orderBy: { writeQueuedAt: "asc" },
    take: WRITE_BATCH,
  });
  for (const link of due) {
    // Claim it: a change made from here on queues the link again (a newer writeQueuedAt) and is written next run.
    const claimed = await prisma.crmLeadLink.updateMany({ where: { id: link.id, writeQueuedAt: link.writeQueuedAt }, data: { writeQueuedAt: null, writePending: [] } });
    if (!claimed.count) continue;
    const fields = [...new Set(link.writePending)] as CrmWriteField[];
    try {
      const outcome = await writeLink(conn, link, link.lead, fields);
      out[outcome === "WRITTEN" ? "written" : outcome === "CONFLICT" ? "conflicts" : "skipped"]++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const attempts = link.writeAttempts + 1;
      if (stopsRun(err) && !(isCrmError(err) && err.kind === "PERMISSION")) {
        // Lost access or an outage: put it back as it was and fail the run (it pauses after repeated failures).
        await prisma.crmLeadLink.updateMany({ where: { id: link.id, writeQueuedAt: null }, data: { writeQueuedAt: retryAt(attempts), writePending: { push: fields }, writeError: message.slice(0, 500) } });
        throw err;
      }
      // A missing write permission (a connection made before write-back) won't fix itself: no retries.
      const final = attempts >= CRM_WRITE_MAX_TRIES || (isCrmError(err) && (err.kind === "PERMISSION" || err.kind === "NOT_FOUND"));
      const text = isCrmError(err) && err.kind === "PERMISSION" ? `${message} Reconnect ${CRM_INFO[conn.provider].name} so Ashniva may write changes back.` : message;
      await prisma.crmLeadLink.updateMany({
        where: { id: link.id, writeQueuedAt: null },
        data: final ? { writeAttempts: attempts, writeError: text.slice(0, 500) } : { writeAttempts: attempts, writeError: text.slice(0, 500), writeQueuedAt: retryAt(attempts), writePending: { push: fields } },
      });
      if (final) {
        out.failed++;
        await log(conn.id, { direction: "write", outcome: "FAILED", leadId: link.leadId, externalId: link.externalId, message: text });
      } else out.retrying++;
    }
  }
  return out;
}

type LinkWithLead = Prisma.CrmLeadLinkGetPayload<{ include: { lead: true } }>;

async function writeLink(conn: CrmConnection, link: LinkWithLead, lead: Lead, fields: CrmWriteField[]): Promise<"WRITTEN" | "SKIPPED" | "CONFLICT"> {
  const name = CRM_INFO[conn.provider].name;
  const adapter = CRM_ADAPTERS[conn.provider];
  const targets = adapter.writeTargets({ externalId: link.externalId, dealId: link.dealId, contactId: link.contactId }, { valueField: conn.valueField });
  const want = new Set(fields);
  const notes: string[] = [];
  // Latest change wins: the CRM changed this record after the app's change (already pulled, or recorded as a conflict).
  if ((want.has("status") || want.has("value")) && link.crmModifiedAt && lead.statusUpdatedAt && link.crmModifiedAt >= lead.statusUpdatedAt && !isOurEcho(link)) {
    want.delete("status");
    want.delete("value");
    await log(conn.id, { direction: "write", outcome: "CONFLICT", leadId: lead.id, externalId: link.externalId, message: `${name} changed this record at ${link.crmModifiedAt.toISOString()}, after the change made in Ashniva at ${lead.statusUpdatedAt.toISOString()}; kept ${name}'s.` });
    if (![...want].length) return "CONFLICT";
  }

  const updates = new Map<string, { target: CrmWriteTarget; update: CrmRecordUpdate }>();
  const add = (target: CrmWriteTarget, update: CrmRecordUpdate) => {
    const key = `${target.object}:${target.id}`;
    const u = updates.get(key) ?? { target, update: {} };
    Object.assign(u.update, update);
    updates.set(key, u);
  };
  if (want.has("status")) {
    const t = targets.status;
    const stageKey = t ? stageForStatus(lead.status, (conn.stageMap ?? {}) as CrmStageMap, { object: t.object, preferFields: t.fields, current: link.lastStage, fine: { salesStatus: lead.salesStatus, opsStatus: lead.opsStatus } }) : null;
    if (t && stageKey) add(t, { stageKey });
    else notes.push(t ? `no ${name} stage is mapped to ${lead.status}` : `${name} has no stage to set for this record`);
  }
  if (want.has("value")) {
    if (targets.value) add(targets.value, { value: lead.value == null ? null : num(lead.value) });
    else notes.push(`the value has nowhere to go in ${name} until there is a deal`);
  }
  let ownerEmail: string | null = null;
  if (want.has("owner")) {
    const user = lead.assignedToId ? await prisma.user.findUnique({ where: { id: lead.assignedToId }, select: { email: true } }) : null;
    ownerEmail = user?.email ?? null;
    if (!targets.owner || !ownerEmail) notes.push("no owner to set");
  }
  const noteText = want.has("note") && lead.note?.trim() ? `Note from Ashniva: ${lead.note.trim()}` : null;
  if (want.has("note") && noteText && !targets.note) notes.push("no record to add the note to");

  const startedAt = new Date();
  const written: string[] = [];
  await withCrm(conn, async (ctx, a) => {
    if (want.has("owner") && targets.owner && ownerEmail) {
      const ownerId = await a.ownerIdFor(ctx, ownerEmail);
      if (ownerId) add(targets.owner, { ownerId });
      else notes.push(`${ownerEmail} isn't a ${name} user`);
    }
    for (const { target, update } of updates.values()) {
      await a.updateRecord(ctx, target, update);
      if (update.stageKey) written.push(`Status → ${lead.status} (${parseStageKey(update.stageKey).value})`);
      if (update.value !== undefined) written.push(`Value → ${update.value ?? "cleared"}`);
      if (update.ownerId) written.push(`Owner → ${ownerEmail}`);
    }
    if (noteText && targets.note) {
      await a.addNote(ctx, targets.note, noteText);
      written.push("Note added");
    }
  });
  if (!written.length) {
    await prisma.crmLeadLink.update({ where: { id: link.id }, data: { writeAttempts: 0, writeError: null } });
    await log(conn.id, { direction: "write", outcome: "SKIPPED", leadId: lead.id, externalId: link.externalId, message: `Nothing written: ${notes.join("; ") || "nothing to change"}.` });
    return "SKIPPED";
  }
  const records: WrittenState[] = [...updates.values()]
    .filter((u) => u.update.stageKey || u.update.value !== undefined)
    .map((u) => ({ object: u.target.object, id: u.target.id, ...(u.update.stageKey ? { stageKey: u.update.stageKey } : {}), ...(u.update.value !== undefined ? { value: u.update.value } : {}) }));
  const leadStage = [...updates.values()].find((u) => u.update.stageKey)?.update.stageKey;
  await prisma.crmLeadLink.update({
    where: { id: link.id },
    data: {
      writtenAt: new Date(),
      writtenState: { startedAt: startedAt.toISOString(), records } satisfies Written as unknown as Prisma.InputJsonValue,
      writeAttempts: 0,
      writeError: null,
      // The stage now set is the record's stage: a later lead-only pull doesn't bring back an older deal stage.
      ...(leadStage ? { lastStage: leadStage } : {}),
    },
  });
  await log(conn.id, { direction: "write", outcome: "WRITTEN", leadId: lead.id, externalId: link.externalId, message: [...written, ...notes.map((n) => `skipped: ${n}`)].join(", ") });
  return "WRITTEN";
}

/** The link's last CRM change is the echo of our own last write (so it isn't a newer CRM change). */
const isOurEcho = (link: Pick<CrmLeadLink, "crmModifiedAt" | "writtenAt" | "writtenState">) => {
  if (!link.crmModifiedAt || !link.writtenAt) return false;
  const w = link.writtenState as Written | null;
  const from = w?.startedAt ? new Date(w.startedAt).getTime() - ECHO_WINDOW_MS : link.writtenAt.getTime() - ECHO_WINDOW_MS;
  return link.crmModifiedAt.getTime() >= from && link.crmModifiedAt.getTime() <= link.writtenAt.getTime() + ECHO_WINDOW_MS;
};

/**
 * A changed record is the CRM's echo of our own write: modified around the write, with the stage and value we set
 * still in place (anything else changed with it would show in those). Such a record is not a CRM change.
 */
function isEcho(link: Pick<CrmLeadLink, "writtenAt" | "writtenState">, r: CrmRecord) {
  if (!link.writtenAt || !link.writtenState) return false;
  const w = link.writtenState as unknown as Written;
  const startedAt = w.startedAt ? new Date(w.startedAt).getTime() : link.writtenAt.getTime();
  const at = r.modifiedAt.getTime();
  if (at < startedAt - ECHO_WINDOW_MS || at > link.writtenAt.getTime() + ECHO_WINDOW_MS) return false;
  const id = r.object === "deal" ? r.dealId : r.externalId;
  const mine = (w.records ?? []).find((x) => x.object === r.object && x.id === id);
  // Only an owner or a note was written: a record modified then (with no stage of ours to compare) is the echo.
  if (!mine) return !(w.records ?? []).some((x) => x.object === r.object);
  if (mine.stageKey && !r.stageKeys.includes(mine.stageKey)) return false;
  if (mine.value !== undefined && r.value != null && Math.round(r.value * 100) !== Math.round((mine.value ?? 0) * 100)) return false;
  return true;
}

// ───────── Pull ─────────

interface Grouped {
  externalId: string | null;
  contactId: string | null;
  dealId: string | null;
  dealKeys: string[];
  leadKeys: string[];
  value: number | null;
  valueAt: Date | null;
  modifiedAt: Date;
  email: string | null;
  phone: string | null;
  ourLeadId: string | null;
}

/** Finds (or makes) the link for a changed record: by record id, deal or contact; else our id, email or phone. */
async function linkFor(conn: CrmConnection, r: CrmRecord) {
  const or: Prisma.CrmLeadLinkWhereInput[] = [];
  if (r.externalId) or.push({ externalId: r.externalId });
  if (r.dealId) or.push({ dealId: r.dealId });
  if (r.contactId) or.push({ contactId: r.contactId });
  if (!or.length) return null;
  const found = await prisma.crmLeadLink.findFirst({ where: { connectionId: conn.id, OR: or }, orderBy: { createdAt: "asc" } });
  if (found || !r.externalId || r.object !== "lead") return found;

  // A record we never pushed (e.g. created in the CRM from the same enquiry): match one of this workspace's leads.
  const free = { workspaceId: conn.workspaceId, crmLinks: { none: { connectionId: conn.id } } };
  let lead = r.ourLeadId ? await prisma.lead.findFirst({ where: { ...free, id: r.ourLeadId }, select: { id: true } }) : null;
  if (!lead && r.email?.trim()) lead = await prisma.lead.findFirst({ where: { ...free, email: { equals: r.email.trim(), mode: "insensitive" } }, orderBy: { createdTime: "desc" }, select: { id: true } });
  const key = r.phone ? phoneKey(r.phone) : null;
  if (!lead && key) {
    const near = await prisma.lead.findMany({ where: { ...free, phone: { contains: key.slice(-4) } }, select: { id: true, phone: true }, orderBy: { createdTime: "desc" }, take: 50 });
    lead = near.find((l) => l.phone && phoneKey(l.phone) === key) ?? null;
  }
  if (!lead) return null;
  try {
    const link = await prisma.crmLeadLink.create({ data: { connectionId: conn.id, leadId: lead.id, externalId: r.externalId } });
    await log(conn.id, { direction: "pull", outcome: "LINKED", leadId: lead.id, externalId: r.externalId, message: "Matched an existing lead by id, email or phone." });
    return link;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return prisma.crmLeadLink.findFirst({ where: { connectionId: conn.id, externalId: r.externalId } });
    throw err;
  }
}

/** Longest name, company or source text kept from a CRM record. */
const IMPORT_TEXT_MAX = 200;
const clip = (v: string | null | undefined) => {
  const t = v?.trim();
  return t ? t.slice(0, IMPORT_TEXT_MAX) : null;
};

/**
 * Brings in a lead record created straight in the CRM that matches none of our leads: a new lead (shown with
 * "CRM & website" leads) linked to the record. Null when it doesn't qualify: switched off, not a lead record, created
 * before importSince, one of ours (our id is on it: that lead was deleted here), or with no name, email or phone.
 */
async function importRecord(conn: CrmConnection, r: CrmRecord, now = new Date()): Promise<CrmLeadLink | null> {
  if (!conn.importEnabled || r.object !== "lead" || !r.externalId || r.ourLeadId) return null;
  const createdAt = r.createdAt && !Number.isNaN(r.createdAt.getTime()) ? r.createdAt : null;
  if (!createdAt || createdAt < (conn.importSince ?? conn.pushSince)) return null;
  const name = clip(r.name) ?? clip([r.firstName, r.lastName].map((x) => x?.trim()).filter(Boolean).join(" "));
  const email = clip(r.email);
  const phone = r.phone?.trim() ? r.phone.trim().slice(0, 40) : null;
  if (!name && !email && !phone) return null;
  const crmName = CRM_INFO[conn.provider].name;
  const fields: Record<string, string[]> = {};
  const company = clip(r.company);
  const source = clip(r.source);
  if (company) fields.Company = [company];
  if (source) fields[`${crmName} lead source`] = [source];
  const externalId = r.externalId;
  try {
    const link = await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.create({
        data: {
          orgId: conn.orgId,
          workspaceId: conn.workspaceId,
          platform: null,
          externalId: `crm:${conn.id}:${externalId}`,
          source: conn.provider.toLowerCase(),
          formName: crmName,
          name,
          email,
          phone,
          fields,
          createdTime: createdAt > now ? now : createdAt,
        },
      });
      return tx.crmLeadLink.create({ data: { connectionId: conn.id, leadId: lead.id, externalId, imported: true } });
    });
    await log(conn.id, { direction: "pull", outcome: "IMPORTED", leadId: link.leadId, externalId, message: `New lead created in ${crmName}; brought in.` });
    return link;
  } catch (err) {
    // Another run brought it in at the same moment: use that one.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return prisma.crmLeadLink.findFirst({ where: { connectionId: conn.id, externalId } });
    throw err;
  }
}

/** Applies one CRM record's stage and value to its lead. */
async function applyRecord(conn: CrmConnection, g: Grouped, linkId: string) {
  const link = await prisma.crmLeadLink.findUniqueOrThrow({ where: { id: linkId }, include: { lead: true } });
  const lead = link.lead;
  const stageMap = (conn.stageMap ?? {}) as CrmStageMap;
  // A deal's stage counts over its lead's. A lead-only change keeps a deal stage seen earlier.
  const keys = [...g.dealKeys, ...(!g.dealKeys.length && link.lastStage?.startsWith("deal:") ? [link.lastStage] : []), ...g.leadKeys];
  const target = statusFromStages(keys, stageMap);
  const name = CRM_INFO[conn.provider].name;
  const input: LeadChangeInput = {};
  // A stage word, or a finer status (a CRM stage mapped to "sales:NOT_REACHABLE", "ops:PROFILE_SHARED", "service:ONGOING" ...)
  if (target) {
    const t = target.target;
    if (t.kind === "stage" && t.stage !== lead.status) input.status = t.stage;
    else if (t.kind === "sales" && t.key !== lead.salesStatus) input.salesStatus = t.key;
    else if (t.kind === "ops" && t.key !== lead.opsStatus) input.opsStatus = t.key;
    else if (t.kind === "service" && t.key !== lead.serviceStatus) input.serviceStatus = t.key;
    else if (t.kind === "payment" && t.key !== lead.paymentStatus) input.paymentStatus = t.key;
  }
  const changesStatus = Object.keys(input).length > 0;
  if (g.value != null && g.value >= 0 && (lead.value == null || num(lead.value) !== Math.round(g.value * 100) / 100)) input.value = g.value;

  const linkUpdate = {
    crmModifiedAt: g.modifiedAt,
    pulledAt: new Date(),
    ...(target ? { lastStage: target.key } : g.dealKeys[0] ? { lastStage: g.dealKeys[0] } : {}),
    ...(g.dealId ? { dealId: g.dealId } : {}),
    ...(g.contactId ? { contactId: g.contactId } : {}),
  };
  if (!changesStatus && input.value === undefined) {
    await prisma.crmLeadLink.update({ where: { id: link.id }, data: linkUpdate });
    return "UNCHANGED" as const;
  }
  // Latest change wins: someone changed this lead in the app after the CRM's change.
  if (lead.statusUpdatedById && lead.statusUpdatedAt && lead.statusUpdatedAt > g.modifiedAt) {
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (changesStatus) changes.status = { from: lead.status, to: input.status ?? input.salesStatus ?? input.opsStatus ?? input.serviceStatus ?? input.paymentStatus };
    if (input.value !== undefined) changes.value = { from: lead.value == null ? null : num(lead.value), to: input.value };
    await audit({
      orgId: conn.orgId,
      workspaceId: conn.workspaceId,
      action: "lead.crm_conflict",
      entityType: "lead",
      entityId: lead.id,
      entityName: lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || "Unnamed lead",
      changes: { ...changes, source: { from: null, to: name }, kept: { from: g.modifiedAt.toISOString(), to: lead.statusUpdatedAt.toISOString() } },
    });
    await prisma.crmLeadLink.update({ where: { id: link.id }, data: linkUpdate });
    await log(conn.id, { direction: "pull", outcome: "CONFLICT", leadId: lead.id, externalId: link.externalId, message: `Kept the change made in Ashniva at ${lead.statusUpdatedAt.toISOString()}; ${name} changed it at ${g.modifiedAt.toISOString()}.` });
    return "CONFLICT" as const;
  }
  await changeLead(lead, input, { orgId: conn.orgId, via: name, at: g.modifiedAt, crmConnectionId: conn.id });
  await prisma.crmLeadLink.update({ where: { id: link.id }, data: linkUpdate });
  await log(conn.id, {
    direction: "pull",
    outcome: "UPDATED",
    leadId: lead.id,
    externalId: link.externalId,
    message: [changesStatus && `Status ${lead.status} → ${input.status ?? input.salesStatus ?? input.opsStatus ?? input.serviceStatus ?? input.paymentStatus}`, input.value !== undefined && `Value → ${input.value}`].filter(Boolean).join(", "),
  });
  return "UPDATED" as const;
}

/** Reads what changed in the CRM since the last pull and applies it. */
export async function pullCrmChanges(conn: CrmConnection) {
  const since = new Date((conn.pullCursor ?? conn.pushSince).getTime() - OVERLAP_MS);
  const { records, cursor } = await withCrm(conn, (ctx, adapter) => adapter.changesSince(ctx, since));
  const out = { updated: 0, unchanged: 0, conflicts: 0, skipped: 0, echoes: 0, imported: 0 };
  const echoed = new Set<string>();
  const importedIds: string[] = [];

  // One entry per linked lead: its lead record and deals changed in this window, newest values.
  const byLink = new Map<string, Grouped>();
  for (const r of [...records].sort((a, b) => a.modifiedAt.getTime() - b.modifiedAt.getTime())) {
    let link = await linkFor(conn, r);
    if (!link) {
      link = await importRecord(conn, r);
      if (!link) {
        out.skipped++;
        continue;
      }
      out.imported++;
      importedIds.push(link.leadId);
    }
    // Our own write coming back as a "modified" record: not a CRM change.
    if (isEcho(link, r)) {
      out.echoes++;
      if (!echoed.has(link.id)) {
        echoed.add(link.id);
        await log(conn.id, { direction: "pull", outcome: "ECHO", leadId: link.leadId, externalId: link.externalId, message: "The change Ashniva wrote came back; ignored." });
      }
      continue;
    }
    const g = byLink.get(link.id) ?? { externalId: link.externalId, contactId: null, dealId: null, dealKeys: [], leadKeys: [], value: null, valueAt: null, modifiedAt: r.modifiedAt, email: null, phone: null, ourLeadId: null };
    if (r.object === "deal") {
      g.dealKeys = r.stageKeys;
      if (r.dealId) g.dealId = r.dealId;
    } else {
      g.leadKeys = r.stageKeys;
      if (r.dealId) g.dealId = r.dealId;
      if (r.contactId) g.contactId = r.contactId;
    }
    if (r.value != null && (!g.valueAt || r.modifiedAt >= g.valueAt)) {
      g.value = r.value;
      g.valueAt = r.modifiedAt;
    }
    if (r.modifiedAt > g.modifiedAt) g.modifiedAt = r.modifiedAt;
    byLink.set(link.id, g);
  }
  for (const [linkId, g] of byLink) {
    const outcome = await applyRecord(conn, g, linkId);
    if (outcome === "UPDATED") out.updated++;
    else if (outcome === "CONFLICT") out.conflicts++;
    else out.unchanged++;
  }
  // Never move the cursor backwards, never past now.
  const next = new Date(Math.min(Date.now(), Math.max(cursor.getTime(), (conn.pullCursor ?? since).getTime())));
  // Still far behind (a long "Bring in existing CRM leads" range, read a few pages at a time): carry on at the next tick.
  const behind = records.length > 0 && Date.now() - next.getTime() > CRM_PULL_EVERY_MS;
  const pulledAt = new Date();
  await prisma.crmConnection.update({ where: { id: conn.id }, data: { pullCursor: next, lastPulledAt: pulledAt, ...(behind ? { pullRequestedAt: new Date(pulledAt.getTime() + 1) } : {}) } });
  if (importedIds.length) {
    // After the save, like leads a CRM sends in: spam check, routing and (fresh leads only) instant replies, then the phone alert.
    await onLeadsArrived(importedIds).catch((err) => console.error("[crm] new-lead steps failed", conn.id, err));
    await pushNewLeads({ orgId: conn.orgId, workspaceId: conn.workspaceId }, importedIds.length).catch((err) => console.error("[crm] push alert failed", conn.id, err));
  }
  return out;
}

// ───────── Runs, pausing, scheduling ─────────

export interface CrmRunResult {
  ok: boolean;
  pushed?: Awaited<ReturnType<typeof pushLeadsToCrm>>;
  pulled?: Awaited<ReturnType<typeof pullCrmChanges>>;
  wrote?: Awaited<ReturnType<typeof writeBackToCrm>>;
  backfill?: Awaited<ReturnType<typeof runCrmBackfill>>;
  /** Another run holds the connection; this one did nothing */
  busy?: boolean;
  error?: string;
}

/**
 * One sync: push, pull when due (always before writing back, so a newer CRM change wins), write back, then a slice
 * of "Send existing leads". Records success, or counts the failure and pauses when it must. One run at a time.
 */
export async function runCrmSync(connectionId: string, opts: { forcePull?: boolean } = {}): Promise<CrmRunResult> {
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + LOCK_MS);
  const locked = await prisma.crmConnection.updateMany({
    where: { id: connectionId, status: "ACTIVE", pausedAt: null, OR: [{ syncLockedUntil: null }, { syncLockedUntil: { lt: now } }] },
    data: { syncLockedUntil: lockedUntil },
  });
  const conn = await prisma.crmConnection.findUnique({ where: { id: connectionId } });
  if (!conn || conn.pausedAt || conn.status !== "ACTIVE") return { ok: false, error: "Not active." };
  if (!locked.count) return { ok: false, busy: true, error: "A sync is already running." };
  const result: CrmRunResult = { ok: true };
  try {
    if (conn.pushEnabled) result.pushed = await pushLeadsToCrm(conn);
    const writesDue = conn.writeBackEnabled && (await prisma.crmLeadLink.count({ where: { connectionId: conn.id, writeQueuedAt: { lte: new Date() } } })) > 0;
    const due = !conn.lastPulledAt || Date.now() - conn.lastPulledAt.getTime() >= CRM_PULL_EVERY_MS - 60_000 || (conn.pullRequestedAt && conn.pullRequestedAt > conn.lastPulledAt);
    if (conn.pullEnabled && (due || opts.forcePull || writesDue)) result.pulled = await pullCrmChanges(conn);
    if (writesDue) result.wrote = await writeBackToCrm(conn);
    if (conn.backfillStatus === "RUNNING") result.backfill = await runCrmBackfill(conn);
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { failuresInRow: 0, lastError: null } });
    return result;
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    await recordCrmFailure(conn, message, isCrmError(err) ? err : null);
    return { ...result, ok: false, error: message };
  } finally {
    await prisma.crmConnection.updateMany({ where: { id: conn.id, syncLockedUntil: lockedUntil }, data: { syncLockedUntil: null } }).catch(() => undefined);
  }
}

export async function recordCrmFailure(conn: CrmConnection, message: string, err: CrmError | null) {
  const updated = await prisma.crmConnection.update({
    where: { id: conn.id },
    data: { failuresInRow: { increment: 1 }, lastError: message, ...(err?.kind === "AUTH" ? { status: "EXPIRED" as const } : {}) },
  });
  if (!err?.stopsSync && updated.failuresInRow < CRM_PAUSE_AFTER) return;
  const paused = await prisma.crmConnection.updateMany({ where: { id: conn.id, pausedAt: null }, data: { pausedAt: new Date(), pauseReason: message } });
  if (!paused.count) return;
  const name = CRM_INFO[conn.provider].name;
  await notify({
    orgId: conn.orgId,
    workspaceId: conn.workspaceId,
    type: "crm.paused",
    title: `${name} sync is paused`,
    body: err?.kind === "AUTH" ? `Access to ${name} expired. Reconnect it under Integrations. ${message}` : message,
    link: `/w/${conn.workspaceId}/integrations`,
    roles: ["OWNER", "ADMIN"],
    email: true,
    emailPref: "syncFailures",
  }).catch((e) => console.error("[crm] alert failed", e));
}

/** "Bring in existing CRM leads": lead records created in the last `days` days are read again and brought in. */
export async function startCrmImport(connectionId: string, days: number, now = new Date()) {
  const from = new Date(now.getTime() - days * 86_400_000);
  const conn = await prisma.crmConnection.update({ where: { id: connectionId }, data: { importEnabled: true, importSince: from, pullCursor: from, pullRequestedAt: now } });
  await enqueueCrmSync(conn.id, true).catch((err) => console.error("[crm] could not queue import", conn.id, err));
  return conn;
}

/** A CRM webhook said something changed: pull soon. */
export async function requestCrmPull(connectionId: string) {
  await prisma.crmConnection.update({ where: { id: connectionId }, data: { pullRequestedAt: new Date() } });
  await enqueueCrmSync(connectionId, true).catch((err) => console.error("[crm] could not queue pull", connectionId, err));
}

/** Turns on Zoho's change notifications (or renews them). Failure only means changes arrive with the 15-minute poll. */
export async function ensureZohoWatch(conn: CrmConnection, now = new Date()) {
  if (conn.provider !== "ZOHO" || !conn.webhookSecretEnc) return false;
  if (conn.webhookExpiresAt && conn.webhookExpiresAt.getTime() - now.getTime() > 86_400_000) return false;
  const channelId = conn.webhookChannelId ?? String(1_000_000_000_000 + Math.floor(Math.random() * 8_000_000_000_000));
  const expiresAt = new Date(now.getTime() + ZOHO_WATCH_DAYS * 86_400_000);
  await withCrm(conn, (ctx) => zohoWatch(ctx, { channelId, token: decryptSecret(conn.webhookSecretEnc!), notifyUrl: crmWebhookUrl(conn), expiresAt, renew: Boolean(conn.webhookChannelId && conn.webhookExpiresAt && conn.webhookExpiresAt > now) }));
  await prisma.crmConnection.update({ where: { id: conn.id }, data: { webhookChannelId: channelId, webhookExpiresAt: expiresAt } });
  return true;
}

/** Worker tick (every 5 minutes): queues a sync for every active connection; pulls run every 15 minutes inside it. */
export async function crmTick(now = new Date()) {
  const conns = await prisma.crmConnection.findMany({
    where: { status: "ACTIVE", pausedAt: null, workspace: { archivedAt: null } },
    include: { workspace: { select: { org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
  });
  let queued = 0;
  for (const c of conns) {
    if (isOrgLocked(c.workspace.org) || !planHasFeature(c.workspace.org.plan as PlanId, CRM_FEATURE)) continue;
    await ensureZohoWatch(c, now).catch((err) => console.warn("[crm] Zoho notifications not renewed", c.id, err instanceof Error ? err.message : err));
    await enqueueCrmSync(c.id);
    queued++;
  }
  return { queued };
}
