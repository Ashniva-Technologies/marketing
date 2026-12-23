/**
 * Conversions API: tells Meta when a lead moves through the team's follow-up stages.
 * The event row is written first (the outbox) and sent by the worker, so nothing a user
 * does ever waits on, or fails because of, the platform.
 */
import { ConnectorError, isConnectorError, type ConnectorAuth, type ConversionPayload } from "@ashniva/connectors";
import { prisma, Prisma, type ConversionDestination, type ConversionEvent, type Lead } from "@ashniva/db";
import { callingCodeOfZone, DEFAULT_CONVERSION_MAPPINGS, metaPhoneDigits, normalizeEmail, phoneKey, planHasFeature, type ConversionMappings, type PlanId } from "@ashniva/shared";
import { connectors } from "./connectors";
import { decryptSecret, sha256 } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { notify } from "./notifications";
import { enqueueConversion } from "./queue";
import { dataManagerRequestIds, firstRequestCheck, googleUploadOptions } from "./google-uploads";
import { getConnectorAuth } from "./tokens";
import { withoutClientIp } from "./website-conversions";
import { applyBusinessMessaging, ctwaConversion } from "./whatsapp-conversions";
import { GOOGLE_ADJUST_MAX_AGE_MS, GOOGLE_ADJUST_MIN_AGE_MS, RETRACT_EVENT_SUFFIX, retractPredictedConversions } from "./predicted-conversions";

/** Meta rejects events older than this. */
export const CONVERSION_MAX_AGE_MS = 7 * 86_400_000;
/** Offline sales (event id prefix below): Meta takes physical_store events up to 62 days after the sale. */
export const OFFLINE_EVENT_PREFIX = "offline:";
export const OFFLINE_CONVERSION_MAX_AGE_MS = 62 * 86_400_000;
/**
 * A website event the page gave no id for (an automatic form submit) waits this long before it goes, so the page's
 * own event with the pixel's id, arriving later in the same visit, can take its place instead of being a second one.
 */
export const WEBSITE_EVENT_HOLD_MS = 5 * 60_000;
/** Still waiting for the page's own event: a website event with the visit's default id, made in the hold window. */
export const isHeldWebsiteEvent = (r: Pick<ConversionEvent, "propertyId" | "sessionId" | "eventId" | "eventName" | "createdAt">, now = Date.now()) =>
  !!r.propertyId && !!r.sessionId && r.eventId === `${r.sessionId}-${r.eventName}` && now - r.createdAt.getTime() < WEBSITE_EVENT_HOLD_MS;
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

/**
 * SHA-256 of the phone number the way Meta matches it: digits with the country code, no "+" or leading zeros.
 * A number typed with "+" or "00" (or already starting with the code) keeps its own code; a local number gets the
 * workspace's calling code, from its time zone. Null when no full international number can be made.
 */
export function hashPhone(phone: string | null | undefined, timeZone?: string | null) {
  const d = metaPhoneDigits(phone, callingCodeOfZone(timeZone));
  return d ? sha256(d) : null;
}

/** The identifiers a lead can be matched with. Sample leads have made-up ids, which are fine to simulate. */
export function matchData(lead: Pick<Lead, "externalId" | "email" | "phone">, simulated: boolean, timeZone: string) {
  const user_data: ConversionPayload["user_data"] = {};
  const matchKeys: string[] = [];
  // Meta's lead id is 15-17 digits, and Meta rejects an event whose lead_id isn't a real one.
  if (simulated || /^\d{15,17}$/.test(lead.externalId)) {
    user_data.lead_id = lead.externalId;
    matchKeys.push("lead_id");
  }
  const em = hashEmail(lead.email);
  const ph = hashPhone(lead.phone, timeZone);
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
export const orgSelect = { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } as const;
export const mayUse = (org: OrgBilling) => !isOrgLocked(org) && planHasFeature(org.plan as PlanId, "conversions_api");

/** Hands a row to the worker without making the caller wait on Redis; the sweep picks up anything lost. */
export function dispatch(eventRowId: string) {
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
    include: { workspace: { select: { currency: true, timezone: true, org: { select: orgSelect } } }, connection: { select: { mode: true } } },
  });
  const byWorkspace = new Map<string, typeof destinations>();
  for (const d of destinations.filter((x) => mayUse(x.workspace.org))) byWorkspace.set(d.workspaceId, [...(byWorkspace.get(d.workspaceId) ?? []), d]);
  // Spam leads (lead-quality.ts) are never sent; where the workspace opted in, they go once as the Lost stage (a bad-lead signal).
  const spamSignal = new Set(
    (await prisma.leadSettings.findMany({ where: { workspaceId: { in: [...byWorkspace.keys()] }, spamSignal: true }, select: { workspaceId: true } })).map((s) => s.workspaceId),
  );

  let queued = 0;
  // Google leads whose stage was already sent early with a predicted value: the real value restates it (below).
  const restate = new Set<string>();
  for (const lead of leads) for (const destination of byWorkspace.get(lead.workspaceId) ?? []) {
    // Landing pages: an "Abandoned form" lead is never sent to an ad platform until someone promotes it.
    if (lead.isPartial) continue;
    const google = destination.platform === "GOOGLE";
    if (lead.quality === "SPAM" && !spamSignal.has(lead.workspaceId)) continue;
    // A Duplicate Lead is silent: the original lead already carries the signal.
    if (lead.marketingClass === "Duplicate") continue;
    const stage = lead.quality === "SPAM" ? ("LOST" as const) : lead.status;
    // Google only learns of a lead through the click id (gclid): the one its lead form sent, or one the same person left on the tracked site.
    const gclid = google ? (lead.gclid ?? (await clickOf(lead, "gclid"))?.id ?? null) : null;
    if (google && !gclid) continue;
    // Website and CRM leads are sent to Meta only when they can be tied to a Meta ad click on the tracked site.
    const fbc = google || lead.platform === "META" ? null : lead.platform === null ? await metaClickOf(lead) : undefined;
    // Click-to-WhatsApp leads go to Meta as business messaging events, matched on the ad click id (whatsapp-conversions.ts).
    const ctwa = !google && lead.ctwaClid ? await ctwaConversion(lead) : null;
    if (!google && lead.ctwaClid && !ctwa) continue;
    if (!google && lead.platform !== "META" && !fbc && !ctwa) continue;
    const mapping = mappingsOf(destination)[stage];
    if (!mapping.send) continue;

    const simulated = lead.connection?.mode === "DEMO" || (!destination.tokenEnc && destination.connection?.mode === "DEMO");
    const { user_data, matchKeys } = matchData(lead, simulated, destination.workspace.timezone);
    if (fbc) {
      user_data.fbc = fbc;
      matchKeys.push("fbc");
    }
    if (gclid) {
      matchKeys.length = 0;
      matchKeys.push("gclid");
    }
    const eventId = `${lead.id}-${stage}`;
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
    if (ctwa && !applyBusinessMessaging(payload, ctwa, stage, mapping.event, matchKeys)) continue;
    const data = {
      eventName: payload.event_name,
      eventTime,
      payload: payload as unknown as Prisma.InputJsonValue,
      matchKeys,
      simulated,
      status: matchKeys.length ? ("QUEUED" as const) : ("SKIPPED" as const),
      error: matchKeys.length ? null : "No Meta lead id, email or phone to match this lead with.",
      attempts: 0,
    };

    const existing = await prisma.conversionEvent.findUnique({ where: { destinationId_eventId: { destinationId: destination.id, eventId } } });
    // Sent early with the predicted value (lead scoring, Google only): the same order id, so it is never counted twice.
    // Still waiting: it becomes the real event. Already sent: the real value restates it.
    if (existing?.predicted && existing.status === "QUEUED") {
      const took = await prisma.conversionEvent.updateMany({ where: { id: existing.id, status: "QUEUED" }, data: { ...data, predicted: false, response: Prisma.DbNull } });
      if (took.count && data.status === "QUEUED") {
        dispatch(existing.id);
        queued++;
      }
      continue;
    }
    if (existing?.predicted && (existing.status === "SENT" || existing.status === "SENDING")) {
      restate.add(lead.id);
      continue;
    }
    if (existing && (existing.status === "SENT" || existing.status === "QUEUED" || existing.status === "SENDING")) continue;
    let row: ConversionEvent;
    try {
      row = existing
        ? await prisma.conversionEvent.update({ where: { id: existing.id }, data: { ...data, response: Prisma.DbNull, createdAt: new Date() } })
        : await prisma.conversionEvent.create({
            data: { ...data, destinationId: destination.id, workspaceId: lead.workspaceId, leadId: lead.id, stage, eventId },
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
  for (const id of restate) queued += await queueLeadValueUpdate(id);
  // Lost or spam: a predicted conversion that already went out is taken back where the platform allows it.
  for (const lead of leads) {
    if (lead.status === "LOST" || lead.quality === "SPAM") queued += await retractPredictedConversions(lead.id).catch((err) => (console.error("[conversions] predicted value not retracted", lead.id, err), 0));
  }
  return queued;
}

/** Event id suffix of the one late value for a stage. */
export const VALUE_EVENT_SUFFIX = "-v";

/**
 * A lead's value was entered or changed. For each platform its current stage was recorded for:
 *  - Still QUEUED (not picked up by the worker yet): the value goes into that event's payload, so the one event carries
 *    it. The write is conditional on the row still being QUEUED: the worker moves a row to SENDING before it reads the
 *    payload it sends, so either this write lands first and is sent, or it fails and the value takes the late path.
 *  - Already sent (or on its way) without a value: the value goes once, under the event id `${lead.id}-${stage}-v`,
 *    which the worker holds until the stage's own event is SENT:
 *      Meta has no way to add a value to an event it already received (the same event_id is dropped as a duplicate),
 *      so it is one more event of the same name, at the stage's original time. The stage's event count goes up by
 *      one for this lead, the price of the value arriving.
 *      Google restates the value of the conversion uploaded under the stage's order id, so the conversion is never
 *      counted twice: on the Data Manager API the same transactionId again (an adjustment), on the legacy Google Ads
 *      API a RESTATEMENT conversion adjustment.
 * Changing the value again after that sends nothing: whatever reached the platform first stays.
 */
export async function queueLeadValueUpdate(leadId: string): Promise<number> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return 0;
  const value = lead.value != null && Number(lead.value) > 0 ? Number(lead.value) : null;
  const stageEventId = `${lead.id}-${lead.status}`;
  const include = { destination: { include: { workspace: { select: { currency: true, org: { select: orgSelect } } } } } } as const;

  // 1. The stage's event is still waiting: put the value (or its removal) in the event itself.
  const waiting = await prisma.conversionEvent.findMany({ where: { leadId: lead.id, eventId: stageEventId, status: "QUEUED" }, include });
  for (const row of waiting) {
    const { destination } = row;
    const mapping = mappingsOf(destination)[lead.status];
    // A fixed value for the stage is sent as it is.
    if (mapping.value != null) continue;
    // A late value already recorded for this stage would count it twice.
    if (await prisma.conversionEvent.findUnique({ where: { destinationId_eventId: { destinationId: destination.id, eventId: `${stageEventId}${VALUE_EVENT_SUFFIX}` } }, select: { id: true } })) continue;
    const before = row.payload as unknown as ConversionPayload | null;
    if (!before) continue;
    const custom_data = { ...before.custom_data };
    delete custom_data.value;
    delete custom_data.currency;
    if (value != null) Object.assign(custom_data, { value, currency: destination.workspace.currency });
    const payload: ConversionPayload = { ...before, custom_data };
    // Only while still QUEUED. If the worker took it first (SENDING), it goes as it was and step 2 sends the value.
    await prisma.$transaction((tx) =>
      tx.conversionEvent.updateMany({ where: { id: row.id, status: "QUEUED" }, data: { payload: payload as unknown as Prisma.InputJsonValue } }),
    );
  }
  if (value == null) return 0;

  // 2. Already sent, or on its way, without a value: one late value event per platform.
  const prior = await prisma.conversionEvent.findMany({
    where: { leadId: lead.id, eventId: stageEventId, status: { in: ["SENT", "SENDING"] }, eventTime: { gte: new Date(Date.now() - CONVERSION_MAX_AGE_MS) } },
    include,
  });
  let queued = 0;
  for (const sent of prior) {
    const { destination } = sent;
    if (!destination.enabled || !mayUse(destination.workspace.org)) continue;
    const mapping = mappingsOf(destination)[lead.status];
    // A fixed value for the stage was already sent with it.
    if (!mapping.send || mapping.value != null) continue;
    const before = sent.payload as unknown as ConversionPayload | null;
    // A predicted value sent early (lead scoring) is replaced by the real one; any other value already sent stays.
    if (!before || (before.custom_data?.value != null && !sent.predicted)) continue;
    if (sent.predicted && before.custom_data?.value === value) continue;

    const google = destination.platform === "GOOGLE";
    if (google && !before.gclid) continue;
    const eventId = `${stageEventId}${VALUE_EVENT_SUFFIX}`;
    const payload: ConversionPayload = {
      ...before,
      event_id: eventId,
      ...(google ? { adjust_order_id: before.event_id } : {}),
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
          matchKeys: sent.matchKeys,
          simulated: sent.simulated,
          status: "QUEUED",
        },
      });
      dispatch(row.id);
      queued++;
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
export async function destinationAuth(destination: ConversionDestination & { connection: Parameters<typeof getConnectorAuth>[0] | null }): Promise<ConnectorAuth> {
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
    include: { destination: { include: { connection: true, workspace: { select: { archivedAt: true, googleUploadApi: true, org: { select: orgSelect } } } } } },
  });
  if (!row || row.status !== "QUEUED") return row?.status ?? null;
  const { destination } = row;

  const skip = async (error: string) => {
    await prisma.conversionEvent.update({ where: { id: row.id }, data: { status: "SKIPPED", error } });
    return "SKIPPED" as const;
  };
  if (!destination.enabled) return skip("Sending was turned off.");
  if (destination.workspace.archivedAt || !mayUse(destination.workspace.org)) return skip("Sending isn't available on the current plan.");
  const retraction = row.eventId.endsWith(RETRACT_EVENT_SUFFIX);
  // A retraction changes a conversion Google already has: up to 54 days after it, not the 7 days of a new one.
  if (retraction && Date.now() - row.eventTime.getTime() > GOOGLE_ADJUST_MAX_AGE_MS) return skip("Google takes changes only to conversions up to 54 days old.");
  const offline = row.eventId.startsWith(OFFLINE_EVENT_PREFIX);
  if (!retraction && Date.now() - row.eventTime.getTime() > (offline ? OFFLINE_CONVERSION_MAX_AGE_MS : CONVERSION_MAX_AGE_MS)) {
    return skip(`Too old to send: ${destination.platform === "GOOGLE" ? "Google" : "Meta"} accepts ${offline ? "store sales up to 62" : "events up to 7"} days old.`);
  }
  // Paused events wait; resuming queues them again.
  if (destination.pausedAt) return "QUEUED";
  // An automatic website event waits out its hold; the sweep sends it afterwards.
  if (isHeldWebsiteEvent(row)) return "QUEUED";

  // A late value goes only after the stage's own event: it waits while that is queued or on its way.
  if (row.eventId.endsWith(VALUE_EVENT_SUFFIX)) {
    const stage = await prisma.conversionEvent.findUnique({
      where: { destinationId_eventId: { destinationId: destination.id, eventId: row.eventId.slice(0, -VALUE_EVENT_SUFFIX.length) } },
      select: { status: true },
    });
    if (stage?.status === "QUEUED" || stage?.status === "SENDING") return "QUEUED";
    if (stage?.status !== "SENT") return skip("The stage's own event was not sent, so there is nothing to add the value to.");
  }

  // A retraction goes after the conversion it takes back (and any late value of it) went out; the legacy Google Ads
  // API also takes adjustments only for conversions at least 24 hours old, so it waits for that (the sweep sends it).
  if (retraction) {
    const orderId = row.eventId.slice(0, -RETRACT_EVENT_SUFFIX.length);
    const related = await prisma.conversionEvent.findMany({ where: { destinationId: destination.id, eventId: { in: [orderId, `${orderId}${VALUE_EVENT_SUFFIX}`] } }, select: { eventId: true, status: true, sentAt: true } });
    const original = related.find((r) => r.eventId === orderId);
    if (related.some((r) => r.status === "QUEUED" || r.status === "SENDING")) return "QUEUED";
    if (original?.status !== "SENT") return skip("The predicted conversion was not sent, so there is nothing to take back.");
    if (destination.workspace.googleUploadApi === "GOOGLE_ADS" && original.sentAt && Date.now() - original.sentAt.getTime() < GOOGLE_ADJUST_MIN_AGE_MS) return "QUEUED";
  }

  // Claim the row: from here its payload is fixed (a value entered now takes the late path instead).
  const claimed = await prisma.conversionEvent.updateMany({
    where: { id: row.id, status: "QUEUED" },
    data: { status: "SENDING", claimedAt: new Date(), attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return (await prisma.conversionEvent.findUnique({ where: { id: row.id }, select: { status: true } }))?.status ?? null;
  const { payload } = await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id }, select: { payload: true } });

  const started = Date.now();
  try {
    const connector = connectors().get(destination.platform, row.simulated ? "DEMO" : "LIVE");
    const auth = row.simulated ? { accessToken: "sample" } : await destinationAuth(destination);
    // Google: the workspace's upload API (Data Manager unless it picked the legacy one) and the consent it confirmed.
    const options = destination.platform === "GOOGLE" ? googleUploadOptions(destination.workspace.googleUploadApi, destination.adConsentAt, row.simulated ? null : destination.connection) : undefined;
    const result = await connector.sendConversions!(auth, destination.datasetId, [payload as unknown as ConversionPayload], undefined, options);
    if (result.received < 1) throw new ConnectorError("INVALID_REQUEST", `${destination.platform === "GOOGLE" ? "Google" : "Meta"} did not accept the event.`, result.response);
    const scrubbed = withoutClientIp(payload);
    // Data Manager: Google can still reject the event after this 200; the worker checks the request later, and only
    // its confirmation clears the failure count (a rejection adds to it).
    const [requestId] = destination.platform === "GOOGLE" ? dataManagerRequestIds(result.response) : [];
    const sentAt = new Date();
    await prisma.$transaction([
      prisma.conversionEvent.update({
        where: { id: row.id },
        // Website events: the visitor's IP is dropped from the stored copy once Meta has it.
        data: {
          status: "SENT",
          error: null,
          response: result.response as Prisma.InputJsonValue,
          sentAt,
          durationMs: Date.now() - started,
          googleRequestId: requestId ?? null,
          ...firstRequestCheck(Boolean(requestId), sentAt),
          ...(scrubbed ? { payload: scrubbed } : {}),
        },
      }),
      ...(requestId ? [] : [prisma.conversionDestination.update({ where: { id: destination.id }, data: { failuresInRow: 0 } })]),
    ]);
    return "SENT";
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const retry = isConnectorError(err) && err.retryable && !opts.finalAttempt;
    if (retry) {
      // Back in the queue for the next attempt.
      await prisma.conversionEvent.update({ where: { id: row.id }, data: { status: "QUEUED", error: message } });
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

export async function recordFailure(destination: Pick<ConversionDestination, "id" | "orgId" | "workspaceId">, message: string, stopNow: boolean) {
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

/** A send still SENDING this long after the worker claimed it died with the worker: it goes again. */
const STUCK_SENDING_MS = 15 * 60_000;

/** Queues events that are waiting with no job: Redis was unreachable, sending was resumed, or a worker died mid-send. */
export async function sweepConversions(opts: { destinationId?: string; olderThanMs?: number } = {}) {
  // Meta drops a repeat of the same event_id and Google of the same order id, so sending one again is safe.
  await prisma.conversionEvent.updateMany({ where: { status: "SENDING", claimedAt: { lt: new Date(Date.now() - STUCK_SENDING_MS) } }, data: { status: "QUEUED" } });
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
