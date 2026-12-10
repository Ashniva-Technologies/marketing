/**
 * Conversions API: tells Meta when a lead moves through the team's follow-up stages.
 * The event row is written first (the outbox) and sent by the worker, so nothing a user
 * does ever waits on, or fails because of, the platform.
 */
import { ConnectorError, isConnectorError, type ConnectorAuth, type ConversionPayload } from "@ashniva/connectors";
import { prisma, Prisma, type ConversionDestination, type ConversionEvent, type Lead } from "@ashniva/db";
import { DEFAULT_CONVERSION_MAPPINGS, normalizeEmail, phoneKey, planHasFeature, type ConversionMappings, type PlanId } from "@ashniva/shared";
import { connectors } from "./connectors";
import { decryptSecret, sha256 } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { notify } from "./notifications";
import { enqueueConversion } from "./queue";
import { getConnectorAuth } from "./tokens";

/** Meta rejects events older than this. */
export const CONVERSION_MAX_AGE_MS = 7 * 86_400_000;
/** Failures in a row before sending pauses and the admins are told. */
export const CONVERSION_PAUSE_AFTER = 10;
const BACKFILL_LIMIT = 500;
const LEAD_EVENT_SOURCE = "Ashniva Ads";

export const mappingsOf = (d: Pick<ConversionDestination, "mappings">): ConversionMappings => ({
  ...DEFAULT_CONVERSION_MAPPINGS,
  ...(d.mappings as unknown as Partial<ConversionMappings>),
});

/** SHA-256 of the normalised value, as Meta asks. Null when there is nothing to hash. */
export function hashEmail(email: string | null | undefined) {
  const v = email?.trim().toLowerCase();
  return v && v.includes("@") ? sha256(v) : null;
}

export function hashPhone(phone: string | null | undefined) {
  // Digits only, without the leading zeros of local or "00" international dialling.
  const v = phone?.replace(/\D/g, "").replace(/^0+/, "");
  return v && v.length >= 7 ? sha256(v) : null;
}

/** The identifiers a lead can be matched with. Sample leads have made-up ids, which are fine to simulate. */
function matchData(lead: Pick<Lead, "externalId" | "email" | "phone">, simulated: boolean) {
  const user_data: ConversionPayload["user_data"] = {};
  const matchKeys: string[] = [];
  if (simulated || /^\d+$/.test(lead.externalId)) {
    user_data.lead_id = lead.externalId;
    matchKeys.push("lead_id");
  }
  const em = hashEmail(lead.email);
  const ph = hashPhone(lead.phone);
  if (em) {
    user_data.em = [em];
    matchKeys.push("email");
  }
  if (ph) {
    user_data.ph = [ph];
    matchKeys.push("phone");
  }
  return { user_data, matchKeys };
}

/**
 * A lead a CRM or the website sent in has no Meta lead id. If the same person visited the tracked site after
 * clicking a Meta ad, that click id lets Meta tie the lead's stage back to the ad (the "fbc" value).
 */
export async function metaClickOf(lead: Pick<Lead, "workspaceId" | "email" | "phone">): Promise<string | null> {
  const id = await clickOf(lead, "fbclid");
  return id ? `fb.1.${id.at}.${id.id}` : null;
}

/** The first ad click id of this type left by a visitor who later identified as this lead. */
export async function clickOf(lead: Pick<Lead, "workspaceId" | "email" | "phone">, type: "fbclid" | "gclid"): Promise<{ id: string; at: number } | null> {
  const hashes = [lead.email ? sha256(normalizeEmail(lead.email)) : null, lead.phone && phoneKey(lead.phone) ? sha256(phoneKey(lead.phone)!) : null].filter((h): h is string => !!h);
  if (!hashes.length) return null;
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId: lead.workspaceId }, select: { id: true } });
  if (!sites.length) return null;
  const idents = await prisma.siteIdentity.findMany({
    where: { propertyId: { in: sites.map((s) => s.id) }, OR: [{ emailHash: { in: hashes } }, { phoneHash: { in: hashes } }] },
    select: { propertyId: true, visitorId: true },
    take: 50,
  });
  if (!idents.length) return null;
  const click = await prisma.siteEvent.findFirst({
    where: { OR: idents.map((i) => ({ propertyId: i.propertyId, visitorId: i.visitorId })), type: "pageview", clickIdType: type, clickId: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { clickId: true, createdAt: true },
  });
  if (!click?.clickId) return null;
  return { id: click.clickId, at: click.createdAt.getTime() };
}

type OrgBilling = Parameters<typeof isOrgLocked>[0];
const orgSelect = { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } as const;
const mayUse = (org: OrgBilling) => !isOrgLocked(org) && planHasFeature(org.plan as PlanId, "conversions_api");

/** Hands a row to the worker without making the caller wait on Redis; the sweep picks up anything lost. */
function dispatch(eventRowId: string) {
  void enqueueConversion(eventRowId).catch((err) => console.error("[conversions] could not queue event", eventRowId, err));
}

/**
 * Records a conversion for each lead's current stage and queues it. A lead is sent once per stage:
 * moving back to a stage already sent does nothing, while a failed or skipped one is tried again.
 * Does nothing for workspaces that haven't turned sending on.
 */
export async function queueLeadConversions(leadIds: string[], eventTime = new Date()): Promise<number> {
  if (leadIds.length === 0) return 0;
  const leads = await prisma.lead.findMany({ where: { id: { in: leadIds } }, include: { connection: { select: { mode: true } } } });
  if (leads.length === 0) return 0;
  const destinations = await prisma.conversionDestination.findMany({
    where: { workspaceId: { in: [...new Set(leads.map((l) => l.workspaceId))] }, platform: { in: ["META", "GOOGLE"] }, enabled: true },
    include: { workspace: { select: { currency: true, org: { select: orgSelect } } }, connection: { select: { mode: true } } },
  });
  const byWorkspace = new Map<string, typeof destinations>();
  for (const d of destinations.filter((x) => mayUse(x.workspace.org))) byWorkspace.set(d.workspaceId, [...(byWorkspace.get(d.workspaceId) ?? []), d]);

  let queued = 0;
  for (const lead of leads) for (const destination of byWorkspace.get(lead.workspaceId) ?? []) {
    const google = destination.platform === "GOOGLE";
    // Google only learns of a lead through the click id (gclid): the one its lead form sent, or one the same person left on the tracked site.
    const gclid = google ? (lead.gclid ?? (await clickOf(lead, "gclid"))?.id ?? null) : null;
    if (google && !gclid) continue;
    // Website and CRM leads are sent to Meta only when they can be tied to a Meta ad click on the tracked site.
    const fbc = google || lead.platform === "META" ? null : lead.platform === null ? await metaClickOf(lead) : undefined;
    if (!google && lead.platform !== "META" && !fbc) continue;
    const mapping = mappingsOf(destination)[lead.status];
    if (!mapping.send) continue;

    const simulated = lead.connection?.mode === "DEMO" || (!destination.tokenEnc && destination.connection?.mode === "DEMO");
    const { user_data, matchKeys } = matchData(lead, simulated);
    if (fbc) {
      user_data.fbc = fbc;
      matchKeys.push("fbc");
    }
    if (gclid) {
      matchKeys.length = 0;
      matchKeys.push("gclid");
    }
    const eventId = `${lead.id}-${lead.status}`;
    // The mapping's fixed value wins; otherwise what the lead is worth, once someone has entered it.
    const conversionValue = mapping.value ?? (lead.value != null && Number(lead.value) > 0 ? Number(lead.value) : null);
    const payload: ConversionPayload = {
      event_name: mapping.event,
      event_time: Math.floor(eventTime.getTime() / 1000),
      event_id: eventId,
      action_source: "system_generated",
      user_data: gclid ? {} : user_data,
      ...(gclid ? { gclid } : {}),
      custom_data: {
        event_source: "crm",
        lead_event_source: LEAD_EVENT_SOURCE,
        ...(conversionValue != null ? { value: conversionValue, currency: destination.workspace.currency } : {}),
      },
    };
    const data = {
      eventName: mapping.event,
      eventTime,
      payload: payload as unknown as Prisma.InputJsonValue,
      matchKeys,
      simulated,
      status: matchKeys.length ? ("QUEUED" as const) : ("SKIPPED" as const),
      error: matchKeys.length ? null : "No Meta lead id, email or phone to match this lead with.",
      attempts: 0,
    };

    const existing = await prisma.conversionEvent.findUnique({ where: { destinationId_eventId: { destinationId: destination.id, eventId } } });
    if (existing && (existing.status === "SENT" || existing.status === "QUEUED")) continue;
    let row: ConversionEvent;
    try {
      row = existing
        ? await prisma.conversionEvent.update({ where: { id: existing.id }, data: { ...data, response: Prisma.DbNull, createdAt: new Date() } })
        : await prisma.conversionEvent.create({
            data: { ...data, destinationId: destination.id, workspaceId: lead.workspaceId, leadId: lead.id, stage: lead.status, eventId },
          });
    } catch (err) {
      // Two changes at once: the other one already recorded this event.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
    if (row.status === "QUEUED") {
      dispatch(row.id);
      queued++;
    }
  }
  return queued;
}

/** Event id suffix of the one late value for a stage. */
export const VALUE_EVENT_SUFFIX = "-v";

/**
 * A lead's value entered after its current stage was already sent without one. Each platform gets it at most once
 * per lead and stage, under the event id `${lead.id}-${stage}-v`:
 *  - Meta has no way to add a value to an event it already received: an event with the same event_id is dropped as
 *    a duplicate, value and all. So the value goes as one more event of the same name with its own id, at the
 *    stage's original time. It is sent only when the first event carried no value, so the value is never counted
 *    twice (the stage's event count does go up by one for this lead, which is the price of the value arriving).
 *  - Google's click conversion upload has no value restatement (that is the separate adjustment upload, which this
 *    app does not use), and a second upload for the same click would count the conversion twice. So nothing is sent:
 *    a SKIPPED row says why, with no match keys, so "retry" can never send it either.
 * Changing the value again later sends nothing: whatever reached the platform first stays.
 */
export async function queueLeadValueUpdate(leadId: string): Promise<number> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  const value = lead?.value != null ? Number(lead.value) : 0;
  if (!lead || !(value > 0)) return 0;
  const stageEventId = `${lead.id}-${lead.status}`;
  const prior = await prisma.conversionEvent.findMany({
    where: { leadId: lead.id, eventId: stageEventId, status: "SENT", eventTime: { gte: new Date(Date.now() - CONVERSION_MAX_AGE_MS) } },
    include: { destination: { include: { workspace: { select: { currency: true, org: { select: orgSelect } } } } } },
  });

  let queued = 0;
  for (const sent of prior) {
    const { destination } = sent;
    if (!destination.enabled || !mayUse(destination.workspace.org)) continue;
    const mapping = mappingsOf(destination)[lead.status];
    // A fixed value for the stage was already sent with it.
    if (!mapping.send || mapping.value != null) continue;
    const before = sent.payload as unknown as ConversionPayload | null;
    if (!before || before.custom_data?.value != null) continue;

    const google = destination.platform === "GOOGLE";
    const eventId = `${stageEventId}${VALUE_EVENT_SUFFIX}`;
    const payload: ConversionPayload = {
      ...before,
      event_id: eventId,
      custom_data: { ...before.custom_data, value, currency: destination.workspace.currency },
    };
    try {
      const row = await prisma.conversionEvent.create({
        data: {
          destinationId: destination.id,
          workspaceId: lead.workspaceId,
          leadId: lead.id,
          stage: lead.status,
          eventId,
          eventName: sent.eventName,
          eventTime: sent.eventTime,
          payload: payload as unknown as Prisma.InputJsonValue,
          matchKeys: google ? [] : sent.matchKeys,
          simulated: sent.simulated,
          status: google ? "SKIPPED" : "QUEUED",
          error: google ? "Google cannot take a value after the conversion was sent." : null,
        },
      });
      if (row.status === "QUEUED") {
        dispatch(row.id);
        queued++;
      }
    } catch (err) {
      // Already recorded once (or by a change at the same moment): never a second value.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  return queued;
}

/** The current stage of leads that arrived or changed in the last 7 days, for the first turn-on. */
export async function backfillConversions(workspaceId: string) {
  const since = new Date(Date.now() - CONVERSION_MAX_AGE_MS);
  const leads = await prisma.lead.findMany({
    where: { workspaceId, platform: "META", OR: [{ createdTime: { gte: since } }, { statusUpdatedAt: { gte: since } }] },
    orderBy: { createdTime: "desc" },
    take: BACKFILL_LIMIT,
    select: { id: true },
  });
  return queueLeadConversions(leads.map((l) => l.id));
}

/** The token that sends for a destination: the pasted dataset token, else the Meta login's. */
async function destinationAuth(destination: ConversionDestination & { connection: Parameters<typeof getConnectorAuth>[0] | null }): Promise<ConnectorAuth> {
  if (destination.tokenEnc) return { accessToken: decryptSecret(destination.tokenEnc) };
  if (!destination.connection) throw new ConnectorError("AUTH_EXPIRED", "The ad account login used for sending was disconnected. Reconnect it in the settings.");
  return getConnectorAuth(destination.connection);
}

/** Why sending stops at once instead of after several failures: retrying other events can't help. */
const stopsSending = (err: unknown) => isConnectorError(err) && (err.code === "AUTH_EXPIRED" || err.code === "PERMISSION_DENIED");

/**
 * Sends one queued event. Throws only when trying again could help and attempts remain,
 * so the queue retries it; otherwise the outcome is written on the row.
 */
export async function deliverConversion(eventRowId: string, opts: { finalAttempt?: boolean } = {}): Promise<ConversionEvent["status"] | null> {
  const row = await prisma.conversionEvent.findUnique({
    where: { id: eventRowId },
    include: { destination: { include: { connection: true, workspace: { select: { archivedAt: true, org: { select: orgSelect } } } } } },
  });
  if (!row || row.status !== "QUEUED") return row?.status ?? null;
  const { destination } = row;

  const skip = async (error: string) => {
    await prisma.conversionEvent.update({ where: { id: row.id }, data: { status: "SKIPPED", error } });
    return "SKIPPED" as const;
  };
  if (!destination.enabled) return skip("Sending was turned off.");
  if (destination.workspace.archivedAt || !mayUse(destination.workspace.org)) return skip("Sending isn't available on the current plan.");
  if (Date.now() - row.eventTime.getTime() > CONVERSION_MAX_AGE_MS) return skip(`Too old to send: ${destination.platform === "GOOGLE" ? "Google" : "Meta"} accepts events up to 7 days old.`);
  // Paused events wait; resuming queues them again.
  if (destination.pausedAt) return "QUEUED";

  const started = Date.now();
  await prisma.conversionEvent.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
  try {
    const connector = connectors().get(destination.platform, row.simulated ? "DEMO" : "LIVE");
    const auth = row.simulated ? { accessToken: "sample" } : await destinationAuth(destination);
    const result = await connector.sendConversions!(auth, destination.datasetId, [row.payload as unknown as ConversionPayload]);
    if (result.received < 1) throw new ConnectorError("INVALID_REQUEST", `${destination.platform === "GOOGLE" ? "Google" : "Meta"} did not accept the event.`, result.response);
    await prisma.$transaction([
      prisma.conversionEvent.update({
        where: { id: row.id },
        data: { status: "SENT", error: null, response: result.response as Prisma.InputJsonValue, sentAt: new Date(), durationMs: Date.now() - started },
      }),
      prisma.conversionDestination.update({ where: { id: destination.id }, data: { failuresInRow: 0 } }),
    ]);
    return "SENT";
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const retry = isConnectorError(err) && err.retryable && !opts.finalAttempt;
    if (retry) {
      await prisma.conversionEvent.update({ where: { id: row.id }, data: { error: message } });
      throw err;
    }
    await prisma.conversionEvent.update({
      where: { id: row.id },
      data: { status: "FAILED", error: message, durationMs: Date.now() - started, response: (isConnectorError(err) && err.details ? err.details : Prisma.DbNull) as Prisma.InputJsonValue },
    });
    await recordFailure(destination, message, stopsSending(err));
    return "FAILED";
  }
}

async function recordFailure(destination: ConversionDestination, message: string, stopNow: boolean) {
  const updated = await prisma.conversionDestination.update({ where: { id: destination.id }, data: { failuresInRow: { increment: 1 } } });
  if (!stopNow && updated.failuresInRow < CONVERSION_PAUSE_AFTER) return;
  // Only the call that actually pauses sends the alert.
  const paused = await prisma.conversionDestination.updateMany({ where: { id: destination.id, pausedAt: null }, data: { pausedAt: new Date(), pauseReason: message } });
  if (paused.count === 0) return;
  await notify({
    orgId: destination.orgId,
    workspaceId: destination.workspaceId,
    type: "conversions.paused",
    title: "Conversions API sending is paused",
    body: message,
    link: `/w/${destination.workspaceId}/conversions`,
    roles: ["OWNER", "ADMIN"],
    email: true,
    emailPref: "syncFailures",
  }).catch((err) => console.error("[conversions] alert failed", err));
}

/** Puts failed or skipped events back in the queue. Returns how many. */
export async function retryConversions(workspaceId: string, eventRowIds?: string[]) {
  const rows = await prisma.conversionEvent.findMany({
    where: {
      workspaceId,
      status: eventRowIds ? { in: ["FAILED", "SKIPPED"] } : "FAILED",
      // An event with nothing to match on can never be sent.
      matchKeys: { isEmpty: false },
      eventTime: { gte: new Date(Date.now() - CONVERSION_MAX_AGE_MS) },
      destination: { enabled: true },
      ...(eventRowIds ? { id: { in: eventRowIds } } : {}),
    },
    take: BACKFILL_LIMIT,
    select: { id: true },
  });
  if (rows.length === 0) return 0;
  await prisma.conversionEvent.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: "QUEUED", error: null, attempts: 0 } });
  for (const r of rows) dispatch(r.id);
  return rows.length;
}

/** Queues events that are waiting with no job: Redis was unreachable, or sending was resumed. */
export async function sweepConversions(opts: { destinationId?: string; olderThanMs?: number } = {}) {
  const rows = await prisma.conversionEvent.findMany({
    where: {
      status: "QUEUED",
      createdAt: { lte: new Date(Date.now() - (opts.olderThanMs ?? 120_000)) },
      destination: { pausedAt: null, ...(opts.destinationId ? { id: opts.destinationId } : {}) },
    },
    orderBy: { createdAt: "asc" },
    take: BACKFILL_LIMIT,
    select: { id: true },
  });
  for (const r of rows) dispatch(r.id);
  return { queued: rows.length };
}

/**
 * One made-up event, sent right away, to check the dataset and token. A real destination needs
 * Meta's test event code, so the event shows under "Test events" and is never counted.
 */
export async function sendTestConversion(destinationId: string) {
  const destination = await prisma.conversionDestination.findUniqueOrThrow({ where: { id: destinationId }, include: { connection: true } });
  const simulated = !destination.tokenEnc && destination.connection?.mode === "DEMO";
  if (!simulated && !destination.testEventCode) {
    return { ok: false, simulated, message: "Add the test event code from Meta Events Manager first, so this test isn't counted as a real lead." };
  }
  const now = Math.floor(Date.now() / 1000);
  const payload: ConversionPayload = {
    event_name: mappingsOf(destination).NEW.event,
    event_time: now,
    event_id: `test-${destination.id}-${now}`,
    action_source: "system_generated",
    user_data: { em: [sha256("test@example.com")] },
    custom_data: { event_source: "crm", lead_event_source: LEAD_EVENT_SOURCE },
  };
  try {
    const connector = connectors().get("META", simulated ? "DEMO" : "LIVE");
    const auth = simulated ? { accessToken: "sample" } : await destinationAuth(destination);
    const result = await connector.sendConversions!(auth, destination.datasetId, [payload], destination.testEventCode);
    if (result.received < 1) return { ok: false, simulated, message: "Meta did not accept the test event." };
  } catch (err) {
    return { ok: false, simulated, message: err instanceof Error ? err.message : "The test event could not be sent." };
  }
  await prisma.conversionDestination.update({ where: { id: destination.id }, data: { lastTestAt: new Date() } });
  return {
    ok: true,
    simulated,
    message: simulated ? "Sample account: the test was simulated, nothing left Ashniva." : "Meta received the test event. It appears under Test events within a minute.",
  };
}
