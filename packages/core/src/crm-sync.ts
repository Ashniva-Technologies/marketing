/**
 * Two-way CRM sync (HubSpot, Zoho CRM, Salesforce, LeadSquared).
 *
 *  - Push: leads that arrive after the CRM was connected are created in it (contact / lead), with source, campaign,
 *    UTM, click ids and our lead id. An existing record (our id, then email, then phone) is linked instead.
 *  - Pull: every 15 minutes (sooner when the CRM's webhook says something changed) the records changed since the last
 *    pull are read. Each one's stage is mapped (per connection) to NEW / CONTACTED / QUALIFIED / WON / LOST and the
 *    deal value is read; the change goes through changeLead, the same path as a change made in the app, so the
 *    audit log, conversions and late values to Meta / Google behave the same.
 *  - Conflicts: the latest change wins. A change someone made in the app after the CRM's change is kept, and the
 *    skipped CRM change is written to the audit log ("lead.crm_conflict").
 *  - Failures: a sync that fails CRM_PAUSE_AFTER times in a row (or at once on lost access) pauses and alerts the admins.
 */
import { randomBytes } from "node:crypto";
import { prisma, Prisma, num, type CrmConnection, type Lead } from "@ashniva/db";
import { CRM_INFO, PLATFORM_INFO, phoneKey, planHasFeature, statusFromStages, type CrmProvider, type CrmStageMap, type CrmStageOption, type PlanId } from "@ashniva/shared";
import { audit } from "./audit";
import { clickOf } from "./conversions";
import { decryptSecret, encryptSecret } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { changeLead } from "./lead-workflow";
import { notify } from "./notifications";
import { getAutomationQueue } from "./queue";
import { CrmError, isCrmError } from "./crm/http";
import { hubspot, hubspotConfigured } from "./crm/hubspot";
import { leadsquared } from "./crm/leadsquared";
import { salesforce, salesforceConfigured } from "./crm/salesforce";
import type { CrmAdapter, CrmContext, CrmLeadPayload, CrmRecord } from "./crm/types";
import { zoho, zohoConfigured, zohoWatch } from "./crm/zoho";

export { CrmError, isCrmError } from "./crm/http";
export * from "./crm/hubspot";
export * from "./crm/zoho";
export * from "./crm/salesforce";
export * from "./crm/leadsquared";
export type { CrmAdapter, CrmContext, CrmLeadPayload, CrmRecord } from "./crm/types";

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

async function log(connectionId: string, entry: { direction: "push" | "pull" | "webhook"; outcome: string; leadId?: string | null; externalId?: string | null; message?: string | null }) {
  await prisma.crmSyncLog.create({ data: { connectionId, ...entry, message: entry.message?.slice(0, 500) ?? null } }).catch((err) => console.error("[crm] log failed", err));
}

/** Pushes leads that arrived since the CRM was connected and aren't in it yet. */
export async function pushLeadsToCrm(conn: CrmConnection) {
  const failed = await prisma.crmSyncLog.groupBy({ by: ["leadId"], where: { connectionId: conn.id, direction: "push", outcome: "FAILED", leadId: { not: null } }, _count: { _all: true } });
  const duplicates = await prisma.crmSyncLog.findMany({ where: { connectionId: conn.id, direction: "push", outcome: "DUPLICATE", leadId: { not: null } }, select: { leadId: true } });
  const giveUp = [...failed.filter((f) => f._count._all >= PUSH_MAX_TRIES).map((f) => f.leadId!), ...duplicates.map((d) => d.leadId!)];
  const leads = await prisma.lead.findMany({
    where: { workspaceId: conn.workspaceId, createdAt: { gte: conn.pushSince }, crmLinks: { none: { connectionId: conn.id } }, ...(giveUp.length ? { id: { notIn: giveUp } } : {}) },
    orderBy: { createdAt: "asc" },
    take: PUSH_BATCH,
  });
  const out = { created: 0, linked: 0, failed: 0 };
  for (const lead of leads) {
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
        await log(conn.id, { direction: "push", outcome: "DUPLICATE", leadId: lead.id, externalId: id, message: "The CRM record is already linked to another lead (same email or phone)." });
        continue;
      }
      await prisma.crmLeadLink.upsert({
        where: { connectionId_leadId: { connectionId: conn.id, leadId: lead.id } },
        create: { connectionId: conn.id, leadId: lead.id, externalId: id, pushedAt: new Date() },
        update: { externalId: id, pushedAt: new Date() },
      });
      if (linked) out.linked++;
      else out.created++;
      await log(conn.id, { direction: "push", outcome: linked ? "LINKED" : "CREATED", leadId: lead.id, externalId: id });
    } catch (err) {
      // Lost access or a rate limit stops the whole run; anything else is this lead's problem only.
      if (isCrmError(err) && (err.stopsSync || err.kind === "RATE_LIMITED" || err.kind === "UNAVAILABLE")) throw err;
      out.failed++;
      await log(conn.id, { direction: "push", outcome: "FAILED", leadId: lead.id, message: err instanceof Error ? err.message : String(err) });
    }
  }
  if (out.created || out.linked) await prisma.crmConnection.update({ where: { id: conn.id }, data: { lastPushedAt: new Date() } });
  if (out.failed && !out.created && !out.linked) throw new CrmError("INVALID", `${CRM_INFO[conn.provider].name} rejected ${out.failed} lead(s). See the sync log.`);
  return out;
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

/** Applies one CRM record's stage and value to its lead. */
async function applyRecord(conn: CrmConnection, g: Grouped, linkId: string) {
  const link = await prisma.crmLeadLink.findUniqueOrThrow({ where: { id: linkId }, include: { lead: true } });
  const lead = link.lead;
  const stageMap = (conn.stageMap ?? {}) as CrmStageMap;
  // A deal's stage counts over its lead's. A lead-only change keeps a deal stage seen earlier.
  const keys = [...g.dealKeys, ...(!g.dealKeys.length && link.lastStage?.startsWith("deal:") ? [link.lastStage] : []), ...g.leadKeys];
  const target = statusFromStages(keys, stageMap);
  const name = CRM_INFO[conn.provider].name;
  const input: { status?: Lead["status"]; value?: number } = {};
  if (target && target.status !== lead.status) input.status = target.status;
  if (g.value != null && g.value >= 0 && (lead.value == null || num(lead.value) !== Math.round(g.value * 100) / 100)) input.value = g.value;

  const linkUpdate = {
    crmModifiedAt: g.modifiedAt,
    pulledAt: new Date(),
    ...(target ? { lastStage: target.key } : g.dealKeys[0] ? { lastStage: g.dealKeys[0] } : {}),
    ...(g.dealId ? { dealId: g.dealId } : {}),
    ...(g.contactId ? { contactId: g.contactId } : {}),
  };
  if (!input.status && input.value === undefined) {
    await prisma.crmLeadLink.update({ where: { id: link.id }, data: linkUpdate });
    return "UNCHANGED" as const;
  }
  // Latest change wins: someone changed this lead in the app after the CRM's change.
  if (lead.statusUpdatedById && lead.statusUpdatedAt && lead.statusUpdatedAt > g.modifiedAt) {
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (input.status) changes.status = { from: lead.status, to: input.status };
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
  await changeLead(lead, input, { orgId: conn.orgId, via: name, at: g.modifiedAt });
  await prisma.crmLeadLink.update({ where: { id: link.id }, data: linkUpdate });
  await log(conn.id, {
    direction: "pull",
    outcome: "UPDATED",
    leadId: lead.id,
    externalId: link.externalId,
    message: [input.status && `Status ${lead.status} → ${input.status}`, input.value !== undefined && `Value → ${input.value}`].filter(Boolean).join(", "),
  });
  return "UPDATED" as const;
}

/** Reads what changed in the CRM since the last pull and applies it. */
export async function pullCrmChanges(conn: CrmConnection) {
  const since = new Date((conn.pullCursor ?? conn.pushSince).getTime() - OVERLAP_MS);
  const { records, cursor } = await withCrm(conn, (ctx, adapter) => adapter.changesSince(ctx, since));
  const out = { updated: 0, unchanged: 0, conflicts: 0, skipped: 0 };

  // One entry per linked lead: its lead record and deals changed in this window, newest values.
  const byLink = new Map<string, Grouped>();
  for (const r of [...records].sort((a, b) => a.modifiedAt.getTime() - b.modifiedAt.getTime())) {
    const link = await linkFor(conn, r);
    if (!link) {
      out.skipped++;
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
  await prisma.crmConnection.update({ where: { id: conn.id }, data: { pullCursor: next, lastPulledAt: new Date() } });
  return out;
}

// ───────── Runs, pausing, scheduling ─────────

export interface CrmRunResult {
  ok: boolean;
  pushed?: Awaited<ReturnType<typeof pushLeadsToCrm>>;
  pulled?: Awaited<ReturnType<typeof pullCrmChanges>>;
  error?: string;
}

/** One sync: push, then pull when due (or forced). Records success, or counts the failure and pauses when it must. */
export async function runCrmSync(connectionId: string, opts: { forcePull?: boolean } = {}): Promise<CrmRunResult> {
  const conn = await prisma.crmConnection.findUnique({ where: { id: connectionId } });
  if (!conn || conn.pausedAt || conn.status !== "ACTIVE") return { ok: false, error: "Not active." };
  const result: CrmRunResult = { ok: true };
  try {
    if (conn.pushEnabled) result.pushed = await pushLeadsToCrm(conn);
    const due = !conn.lastPulledAt || Date.now() - conn.lastPulledAt.getTime() >= CRM_PULL_EVERY_MS - 60_000 || (conn.pullRequestedAt && conn.pullRequestedAt > conn.lastPulledAt);
    if (conn.pullEnabled && (due || opts.forcePull)) result.pulled = await pullCrmChanges(conn);
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { failuresInRow: 0, lastError: null } });
    return result;
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    await recordCrmFailure(conn, message, isCrmError(err) ? err : null);
    return { ...result, ok: false, error: message };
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

/** Queues one sync of a connection. A sync already waiting or running for it is not queued twice. */
export async function enqueueCrmSync(connectionId: string, forcePull = false) {
  const queue = getAutomationQueue();
  const jobId = `crm-sync-${connectionId}`;
  const existing = await queue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    if (state === "active" || state === "waiting" || state === "delayed") return;
    await existing.remove().catch(() => undefined);
  }
  await queue.add("crm-sync", { connectionId, forcePull }, { jobId });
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
