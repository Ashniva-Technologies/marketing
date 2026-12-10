/**
 * Zapier / Make REST hooks, polling triggers and actions on the Developer API.
 *
 * Subscriptions are made with an organization's Developer API key. Events are picked up by the worker every minute
 * from the tables that already record them (leads, lead status changes, sent conversions, in-app alerts), so no
 * existing code path has to know about hooks: each subscription keeps a cursor and gets one HookDelivery per event
 * (unique per subscription, so an event is never delivered twice). Deliveries are POSTed as JSON, signed with
 * the subscription's secret (X-Ashniva-Signature: sha256=<hex HMAC of "<timestamp>.<body>">), and retried with
 * backoff (1, 5, 30 minutes, 2 and 6 hours). A receiver answering 410 Gone unsubscribes (Zapier's convention).
 */
import { randomBytes } from "node:crypto";
import { num, prisma, Prisma, type HookSubscription, type Lead } from "@ashniva/db";
import {
  HOOK_EVENTS,
  HOOK_RETRY_DELAYS_MIN,
  HOOK_SIGNATURE_HEADER,
  HOOK_SUBSCRIPTIONS_MAX,
  HOOK_TIMESTAMP_HEADER,
  planHasFeature,
  type ApiLeadStatusInput,
  type HookEvent,
  type HookSubscribeInput,
  type PlanId,
} from "@ashniva/shared";
import { audit } from "./audit";
import { queueLeadConversions, queueLeadValueUpdate } from "./conversions";
import { decryptSecret, encryptSecret, sha256 } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { ingestLeads } from "./lead-intake";
import { markFirstContact } from "./lead-routing";
import { signPayload, validateWebhookUrl, isPrivateAddress, WebhookUrlError } from "./webhooks";

const TIMEOUT_MS = 10_000;
/** Events newer than this are left for the next run, so rows committed slightly out of order are not skipped. */
const SETTLE_MS = 5_000;
const EVENTS_PER_RUN = 500;
const DELIVERIES_PER_RUN = 300;
/** A subscription whose receiver failed this many times in a row is switched off. */
const MAX_FAILURES_IN_ROW = 100;
/** A delivery being sent is claimed this long; after that another worker may try it again. */
const CLAIM_MS = 2 * 60_000;

export class HookError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const web = () => (process.env.WEB_URL || "http://localhost:3100").replace(/\/$/, "");

// ───────── Payloads ─────────

type LeadRow = Lead & { workspace: { currency: string } };

/** A lead as hooks, polling triggers and actions return it. Contact details are included: the receiver is the org's own. */
export function leadHookData(l: LeadRow) {
  return {
    id: l.id,
    workspace_id: l.workspaceId,
    status: l.status,
    name: l.name,
    email: l.email,
    phone: l.phone,
    platform: l.platform,
    source: l.source,
    campaign_id: l.campaignId,
    campaign_name: l.campaignName,
    ad_group_name: l.adGroupName,
    ad_name: l.adName,
    form_name: l.formName,
    note: l.note,
    value: l.value == null ? null : num(l.value),
    currency: l.workspace.currency,
    submitted_at: l.createdTime.toISOString(),
    received_at: l.createdAt.toISOString(),
    status_updated_at: l.statusUpdatedAt?.toISOString() ?? null,
    url: `${web()}/w/${l.workspaceId}/leads?lead=${l.id}`,
  };
}

interface HookEventRow {
  eventId: string;
  at: Date;
  workspaceId: string | null;
  data: Record<string, unknown>;
}

interface Scope {
  orgId: string;
  workspaceId: string | null;
  after: Date;
  until: Date;
  take: number;
  /** Newest first (polling) instead of oldest first (delivery) */
  newest?: boolean;
}

const leadInclude = { workspace: { select: { currency: true } } } as const;

async function orgWorkspaceIds(orgId: string, workspaceId: string | null) {
  if (workspaceId) return [workspaceId];
  return (await prisma.workspace.findMany({ where: { orgId }, select: { id: true } })).map((w) => w.id);
}

/** Events of one kind between `after` (exclusive) and `until` (inclusive) for an organization (or one workspace). */
async function eventsOf(event: HookEvent, s: Scope): Promise<HookEventRow[]> {
  const order = s.newest ? "desc" : "asc";
  const ws = s.workspaceId ? { workspaceId: s.workspaceId } : {};
  switch (event) {
    case "lead.created": {
      const leads = await prisma.lead.findMany({ where: { orgId: s.orgId, ...ws, createdAt: { gt: s.after, lte: s.until } }, include: leadInclude, orderBy: [{ createdAt: order }, { id: order }], take: s.take });
      return leads.map((l) => ({ eventId: `lead.created:${l.id}`, at: l.createdAt, workspaceId: l.workspaceId, data: leadHookData(l) }));
    }
    case "lead.status_changed":
    case "lead.won": {
      const leads = await prisma.lead.findMany({
        where: { orgId: s.orgId, ...ws, statusUpdatedAt: { gt: s.after, lte: s.until }, ...(event === "lead.won" ? { status: "WON" } : {}) },
        include: leadInclude,
        orderBy: [{ statusUpdatedAt: order }, { id: order }],
        take: s.take,
      });
      return leads.map((l) => ({
        // Won once per lead; a status change per change.
        eventId: event === "lead.won" ? `lead.won:${l.id}` : `lead.status_changed:${l.id}:${l.statusUpdatedAt!.getTime()}`,
        at: l.statusUpdatedAt!,
        workspaceId: l.workspaceId,
        data: leadHookData(l),
      }));
    }
    case "conversion.sent": {
      const workspaceIds = await orgWorkspaceIds(s.orgId, s.workspaceId);
      const rows = await prisma.conversionEvent.findMany({
        where: { workspaceId: { in: workspaceIds }, status: "SENT", sentAt: { gt: s.after, lte: s.until } },
        include: { destination: { select: { platform: true, datasetName: true, datasetId: true } } },
        orderBy: [{ sentAt: order }, { id: order }],
        take: s.take,
      });
      return rows.map((c) => {
        const custom = ((c.payload ?? {}) as { custom_data?: { value?: number; currency?: string } }).custom_data ?? {};
        return {
          eventId: `conversion.sent:${c.id}`,
          at: c.sentAt!,
          workspaceId: c.workspaceId,
          data: {
            id: c.id,
            workspace_id: c.workspaceId,
            lead_id: c.leadId,
            platform: c.destination.platform,
            destination: c.destination.datasetName ?? c.destination.datasetId,
            event_name: c.eventName,
            event_id: c.eventId,
            stage: c.stage,
            value: typeof custom.value === "number" ? custom.value : null,
            currency: custom.currency ?? null,
            match_keys: c.matchKeys,
            simulated: c.simulated,
            event_time: c.eventTime.toISOString(),
            sent_at: c.sentAt!.toISOString(),
          },
        };
      });
    }
    case "alert.fired": {
      // In-app alerts are stored once per recipient: one event per alert (type, workspace, title, second).
      const rows = await prisma.notification.findMany({
        where: { orgId: s.orgId, ...ws, createdAt: { gt: s.after, lte: s.until } },
        orderBy: [{ createdAt: order }, { id: order }],
        take: s.take * 5,
      });
      const seen = new Map<string, HookEventRow>();
      for (const n of rows) {
        const key = `alert.fired:${sha256(`${n.type}|${n.workspaceId ?? ""}|${n.title}|${Math.floor(n.createdAt.getTime() / 1000)}`).slice(0, 40)}`;
        if (seen.has(key)) continue;
        seen.set(key, {
          eventId: key,
          at: n.createdAt,
          workspaceId: n.workspaceId,
          data: { id: key.slice("alert.fired:".length), type: n.type, title: n.title, body: n.body, workspace_id: n.workspaceId, url: n.link ? `${web()}${n.link}` : null, fired_at: n.createdAt.toISOString() },
        });
      }
      return [...seen.values()].slice(0, s.take);
    }
  }
}

// ───────── Subscriptions ─────────

export interface HookSubscriptionView {
  id: string;
  event: string;
  workspace_id: string | null;
  target: string;
  source: string;
  active: boolean;
  last_delivery_at: string | null;
  last_status: number | null;
  last_error: string | null;
  created_at: string;
}

const view = (h: HookSubscription): HookSubscriptionView => ({
  id: h.id,
  event: h.event,
  workspace_id: h.workspaceId,
  target: h.urlHint,
  source: h.source,
  active: h.active,
  last_delivery_at: h.lastDeliveryAt?.toISOString() ?? null,
  last_status: h.lastStatus,
  last_error: h.lastError,
  created_at: h.createdAt.toISOString(),
});

/** Subscribes a target URL to an event. The signing secret is returned once. */
export async function createHookSubscription(orgId: string, apiKeyId: string | null, input: HookSubscribeInput) {
  let url: URL;
  try {
    url = validateWebhookUrl(input.target_url, "WEBHOOK");
  } catch (err) {
    throw new HookError(err instanceof WebhookUrlError ? err.message : "Send target_url as an https:// address.");
  }
  if (input.workspace_id) {
    const ws = await prisma.workspace.findFirst({ where: { id: input.workspace_id, orgId }, select: { id: true } });
    if (!ws) throw new HookError("Workspace not found.", 404);
  }
  if ((await prisma.hookSubscription.count({ where: { orgId, active: true } })) >= HOOK_SUBSCRIPTIONS_MAX) {
    throw new HookError(`An organization can have at most ${HOOK_SUBSCRIPTIONS_MAX} active subscriptions. Remove some first.`, 409);
  }
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  const sub = await prisma.hookSubscription.create({
    data: {
      orgId,
      workspaceId: input.workspace_id ?? null,
      apiKeyId,
      event: input.event,
      targetUrlEnc: encryptSecret(url.toString()),
      urlHint: url.hostname,
      secretEnc: encryptSecret(secret),
      source: input.source ?? "api",
      cursorAt: new Date(),
    },
  });
  await audit({ orgId, workspaceId: sub.workspaceId, userId: null, action: "hook.subscribed", entityType: "hook_subscription", entityId: sub.id, entityName: `${sub.event} → ${sub.urlHint}`, changes: { source: { from: null, to: sub.source } } });
  return { ...view(sub), secret };
}

export async function listHookSubscriptions(orgId: string) {
  return (await prisma.hookSubscription.findMany({ where: { orgId }, orderBy: { createdAt: "desc" } })).map(view);
}

/** Removes a subscription (Zapier calls this when a Zap is turned off). False when it isn't the org's. */
export async function deleteHookSubscription(orgId: string, id: string) {
  const sub = await prisma.hookSubscription.findFirst({ where: { id, orgId } });
  if (!sub) return false;
  await prisma.hookSubscription.delete({ where: { id: sub.id } });
  await audit({ orgId, workspaceId: sub.workspaceId, userId: null, action: "hook.unsubscribed", entityType: "hook_subscription", entityId: sub.id, entityName: `${sub.event} → ${sub.urlHint}` });
  return true;
}

/** The most recent events of a kind, newest first: Zapier / Make polling triggers and sample data for a new Zap. */
export async function pollHookEvents(orgId: string, event: HookEvent, opts: { workspaceId?: string | null; limit?: number; since?: Date | null; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const rows = await eventsOf(event, {
    orgId,
    workspaceId: opts.workspaceId ?? null,
    after: opts.since ?? new Date(now.getTime() - 30 * 86_400_000),
    until: now,
    take: Math.min(Math.max(opts.limit ?? 50, 1), 100),
    newest: true,
  });
  return rows.map((r) => ({ ...r.data, id: r.eventId, event, occurred_at: r.at.toISOString() }));
}

// ───────── Worker: pick up events, deliver ─────────

const orgSelect = { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } as const;
const allowed = (org: { plan: string; trialEndsAt: Date | null; subscriptionStatus: string | null; currentPeriodEnd: Date | null }) =>
  !isOrgLocked(org as never) && planHasFeature(org.plan as PlanId, "public_api");

/** Turns new events into deliveries for every active subscription. Run every minute. */
export async function collectHookEvents(now = new Date()) {
  const until = new Date(now.getTime() - SETTLE_MS);
  const subs = await prisma.hookSubscription.findMany({ where: { active: true, cursorAt: { lt: until } }, include: { org: { select: orgSelect } } });
  // A key that was revoked takes its subscriptions with it.
  const keyIds = [...new Set(subs.map((s) => s.apiKeyId).filter((k): k is string => !!k))];
  const revoked = new Set((await prisma.apiKey.findMany({ where: { id: { in: keyIds }, revokedAt: { not: null } }, select: { id: true } })).map((k) => k.id));
  let created = 0;
  for (const sub of subs) {
    if (sub.apiKeyId && revoked.has(sub.apiKeyId)) {
      await prisma.hookSubscription.update({ where: { id: sub.id }, data: { active: false, lastError: "The API key that made this subscription was revoked." } });
      continue;
    }
    // Locked or downgraded organizations keep their subscriptions but nothing is collected (or sent) meanwhile.
    if (!allowed(sub.org) || !(HOOK_EVENTS as readonly string[]).includes(sub.event)) continue;
    const rows = await eventsOf(sub.event as HookEvent, { orgId: sub.orgId, workspaceId: sub.workspaceId, after: sub.cursorAt, until, take: EVENTS_PER_RUN });
    if (rows.length) {
      const res = await prisma.hookDelivery.createMany({
        data: rows.map((r) => ({
          subscriptionId: sub.id,
          eventId: r.eventId,
          event: sub.event,
          payload: { id: r.eventId, event: sub.event, occurred_at: r.at.toISOString(), workspace_id: r.workspaceId, data: r.data } as Prisma.InputJsonValue,
          nextAttemptAt: now,
        })),
        skipDuplicates: true,
      });
      created += res.count;
    }
    // A full page means more may wait at the same moment: continue from the last one; otherwise everything up to `until` is done.
    const cursorAt = rows.length >= EVENTS_PER_RUN ? rows.at(-1)!.at : until;
    await prisma.hookSubscription.update({ where: { id: sub.id }, data: { cursorAt } });
  }
  return { subscriptions: subs.length, created };
}

/** Delivers one event to one receiver. Never throws. */
async function post(url: string, secret: string, body: string, headers: Record<string, string>) {
  try {
    const target = validateWebhookUrl(url, "WEBHOOK");
    const { lookup } = await import("node:dns/promises");
    const host = target.hostname.replace(/^\[|\]$/g, "");
    const addresses = await lookup(host, { all: true }).catch(() => []);
    if (!addresses.length) return { status: null, error: "Couldn't find that host." };
    if (addresses.some((a) => isPrivateAddress(a.address))) return { status: null, error: "That address is private." };
    const ts = String(Math.floor(Date.now() / 1000));
    const res = await fetch(target, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "AshnivaAds-Hooks/1", [HOOK_TIMESTAMP_HEADER]: ts, [HOOK_SIGNATURE_HEADER]: signPayload(secret, ts, body), ...headers },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.body?.cancel().catch(() => undefined);
    return res.status >= 200 && res.status < 300 ? { status: res.status, error: null } : { status: res.status, error: `The receiver answered ${res.status}.` };
  } catch (err) {
    const message = err instanceof Error ? (err.name === "TimeoutError" ? "The receiver didn't answer in time." : err.message) : String(err);
    return { status: null, error: message.slice(0, 300) };
  }
}

/** Sends due deliveries, retrying failures with backoff. Run every minute (after collecting). */
export async function deliverDueHooks(now = new Date()) {
  const due = await prisma.hookDelivery.findMany({
    where: { status: { in: ["PENDING", "SENDING"] }, nextAttemptAt: { lte: now }, subscription: { active: true } },
    include: { subscription: true },
    orderBy: { nextAttemptAt: "asc" },
    take: DELIVERIES_PER_RUN,
  });
  let sent = 0;
  let failed = 0;
  for (const d of due) {
    // Claim it, so two workers never send the same delivery at once.
    const claim = await prisma.hookDelivery.updateMany({ where: { id: d.id, nextAttemptAt: d.nextAttemptAt, status: d.status }, data: { status: "SENDING", nextAttemptAt: new Date(now.getTime() + CLAIM_MS) } });
    if (!claim.count) continue;
    const sub = d.subscription;
    const body = JSON.stringify(d.payload);
    const result = await post(decryptSecret(sub.targetUrlEnc), decryptSecret(sub.secretEnc), body, { "X-Ashniva-Event": d.event, "X-Ashniva-Delivery": d.id });
    const attempts = d.attempts + 1;
    if (!result.error) {
      sent++;
      await prisma.$transaction([
        prisma.hookDelivery.update({ where: { id: d.id }, data: { status: "SENT", attempts, sentAt: new Date(), lastStatus: result.status, lastError: null } }),
        prisma.hookSubscription.update({ where: { id: sub.id }, data: { lastDeliveryAt: new Date(), lastStatus: result.status, lastError: null, failuresInRow: 0 } }),
      ]);
      continue;
    }
    failed++;
    const gone = result.status === 410;
    const delay = HOOK_RETRY_DELAYS_MIN[attempts - 1];
    const giveUp = gone || delay === undefined;
    const failuresInRow = sub.failuresInRow + 1;
    await prisma.$transaction([
      prisma.hookDelivery.update({
        where: { id: d.id },
        data: { status: giveUp ? "FAILED" : "PENDING", attempts, lastStatus: result.status, lastError: result.error, nextAttemptAt: giveUp ? now : new Date(now.getTime() + delay! * 60_000) },
      }),
      prisma.hookSubscription.update({
        where: { id: sub.id },
        data: {
          lastDeliveryAt: new Date(),
          lastStatus: result.status,
          lastError: gone ? "The receiver answered 410 Gone, so the subscription was removed." : result.error,
          failuresInRow,
          ...(gone || failuresInRow >= MAX_FAILURES_IN_ROW ? { active: false } : {}),
        },
      }),
    ]);
  }
  return { due: due.length, sent, failed };
}

/** Collect then deliver: the worker's per-minute tick. */
export async function runHooksTick(now = new Date()) {
  const collected = await collectHookEvents(now);
  const delivered = await deliverDueHooks(now);
  return { ...collected, ...delivered };
}

// ───────── Actions ─────────

const API_SOURCE_NAME = "Zapier / Make (Developer API)";

/** The workspace's lead source for leads created through the Developer API (made on first use). */
async function apiLeadSource(orgId: string, workspaceId: string) {
  const found = await prisma.leadSource.findFirst({ where: { workspaceId, kind: "API", revokedAt: null } });
  if (found) return found;
  // The key is never used to authenticate (the API key does that); it only fills the unique column.
  const key = randomBytes(24).toString("hex");
  return prisma.leadSource.create({ data: { orgId, workspaceId, name: API_SOURCE_NAME, kind: "API", keyPrefix: "api", keyHash: sha256(`api-source:${key}`) } });
}

/** "Create lead" action. Same fields as the CRM webhook; re-sending the same id or contact updates the lead. */
export async function createLeadViaApi(orgId: string, workspaceId: string, body: Record<string, unknown>) {
  const ws = await prisma.workspace.findFirst({ where: { id: workspaceId, orgId }, select: { id: true } });
  if (!ws) throw new HookError("Workspace not found.", 404);
  const source = await apiLeadSource(orgId, workspaceId);
  const result = await ingestLeads(source, [body]);
  const r = result.results[0]!;
  if (r.outcome === "REJECTED" || !r.leadId) throw new HookError(r.message ?? "That lead couldn't be saved.", 422);
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: r.leadId }, include: leadInclude });
  return { outcome: r.outcome === "CREATED" ? ("created" as const) : ("updated" as const), lead: leadHookData(lead) };
}

/** "Update lead status" action: same effects as a teammate moving the lead (audit, first contact, conversions). */
export async function updateLeadStatusViaApi(orgId: string, leadId: string, input: ApiLeadStatusInput, apiKeyName: string | null) {
  const lead = await prisma.lead.findFirst({ where: { id: leadId, orgId } });
  if (!lead) throw new HookError("Lead not found.", 404);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (input.status !== lead.status) changes.status = { from: lead.status, to: input.status };
  const note = input.note === undefined ? lead.note : input.note || null;
  if (note !== lead.note) changes.note = { from: lead.note, to: note };
  const was = lead.value == null ? null : num(lead.value);
  const value = input.value === undefined ? was : input.value == null ? null : Math.round(input.value * 100) / 100;
  if (value !== was) changes.value = { from: was, to: value };
  if (Object.keys(changes).length) {
    await prisma.$transaction(async (tx) => {
      await tx.lead.update({ where: { id: lead.id }, data: { status: input.status, note, value, statusUpdatedAt: new Date(), statusUpdatedById: null } });
      await audit(
        {
          orgId,
          workspaceId: lead.workspaceId,
          userId: null,
          action: changes.status ? "lead.status_changed" : changes.note ? "lead.note_changed" : "lead.value_changed",
          entityType: "lead",
          entityId: lead.id,
          entityName: lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || "Unnamed lead",
          changes: { ...changes, via: { from: null, to: apiKeyName ? `API key ${apiKeyName}` : "API" } },
        },
        tx,
      );
    });
    // After the save, as in the app: a problem here never undoes the change.
    if (changes.status && input.status !== "NEW") await markFirstContact(lead.id, "crm").catch((err) => console.error("[hooks] first contact not saved", lead.id, err));
    if (changes.status) await queueLeadConversions([lead.id]).catch((err) => console.error("[hooks] conversions not queued", lead.id, err));
    if (changes.value) await queueLeadValueUpdate(lead.id).catch((err) => console.error("[hooks] value not queued", lead.id, err));
  }
  const saved = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id }, include: leadInclude });
  return { changed: Object.keys(changes), lead: leadHookData(saved) };
}
