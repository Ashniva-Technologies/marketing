/**
 * Call tracking: a provider's webhook becomes one Call row (merged across the several webhooks a call produces),
 * credited to a source (the tracking number's campaign / platform / UTM source, or for a website pool number the visit
 * that was shown it and its ad click), linked to a lead (one per phone number), with a missed-call alert. Answered,
 * recorded calls are transcribed and scored by AI in the worker; a qualified call moves its lead to Qualified, which
 * sends that stage on to Meta / Google like any other lead stage (conversions.ts, respecting each destination's settings).
 */
import { prisma, Prisma, type Call, type CallProvider, type CallTrackingNumber, type Lead, type Platform } from "@ashniva/db";
import {
  CALL_AI_MAX_ATTEMPTS,
  CALL_AI_MAX_MINUTES,
  CALL_AI_MIN_SECONDS,
  CALL_STATUS_LABELS,
  SITE_CALL_WINDOW_MS,
  callNumberKey,
  callScoreSchema,
  maskCallNumber,
  phoneKey,
  type CallProviderKind,
  type CallScore,
} from "@ashniva/shared";
import { AiError } from "./ai-client";
import { aiTranscribeAudio, audioLimitBytes, type AudioTranscriber } from "./ai-audio";
import { aiBlockedReason, clip, meteredAiCall, type AiJsonCall } from "./ai-metered";
import { assertAiTokens, chargeAiUsage } from "./ai-tokens";
import { CONVERSION_MAX_AGE_MS, queueLeadConversions } from "./conversions";
import { decryptSecret, sha256 } from "./crypto";
import { EntitlementError } from "./entitlements";
import { markFirstContact, onLeadsArrived } from "./lead-routing";
import { changeLead } from "./lead-workflow";
import { notify } from "./notifications";
import { getAutomationQueue } from "./queue";
import { fetchRecording, type CallEvent, type TelephonyCreds } from "./telephony";

export const credsOf = (p: Pick<CallProvider, "provider" | "accountSid" | "apiKey" | "secretEnc" | "apiHost">): TelephonyCreds => ({
  provider: p.provider as CallProviderKind,
  accountSid: p.accountSid,
  apiKey: p.apiKey,
  secret: decryptSecret(p.secretEnc),
  apiHost: p.apiHost,
});

const CLICK_PLATFORM: Record<string, Platform> = { gclid: "GOOGLE", fbclid: "META", msclkid: "MICROSOFT", ttclid: "TIKTOK", li_fat_id: "LINKEDIN" };
const SOURCE_PLATFORM: Record<string, Platform> = { google: "GOOGLE", adwords: "GOOGLE", facebook: "META", fb: "META", instagram: "META", ig: "META", meta: "META", bing: "MICROSOFT", microsoft: "MICROSOFT", linkedin: "LINKEDIN", tiktok: "TIKTOK" };

// ───────── Webhook → Call ─────────

interface Attribution {
  trackingNumberId: string | null;
  platform: Platform | null;
  campaignId: string | null;
  campaignName: string | null;
  sourceLabel: string | null;
  propertyId: string | null;
  sessionId: string | null;
  visitorId: string | null;
  clickId: string | null;
  clickIdType: string | null;
}

/** The tracking number a call was made to: matched on the last 10 digits of To (or Exotel's ExoPhone). */
export async function trackingNumberOf(workspaceId: string, ev: Pick<CallEvent, "to" | "exophone">): Promise<CallTrackingNumber | null> {
  const keys = [...new Set([callNumberKey(ev.to), callNumberKey(ev.exophone)].filter((k): k is string => !!k))];
  if (!keys.length) return null;
  const rows = await prisma.callTrackingNumber.findMany({ where: { workspaceId, numberKey: { in: keys } }, orderBy: [{ archivedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }] });
  // An active number first; an archived one still credits a call made to it shortly after.
  return rows.find((r) => !r.archivedAt) ?? rows[0] ?? null;
}

async function campaignOf(workspaceId: string, opts: { id?: string | null; name?: string | null; platform?: Platform | null }) {
  const accounts = { adAccount: { workspaceId } };
  if (opts.id) return prisma.campaign.findFirst({ where: { id: opts.id, ...accounts }, select: { id: true, name: true, platform: true } });
  const name = opts.name?.trim();
  if (!name) return null;
  return prisma.campaign.findFirst({
    where: { ...accounts, ...(opts.platform ? { platform: opts.platform } : {}), OR: [{ name: { equals: name, mode: "insensitive" } }, { externalId: name }] },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, platform: true },
  });
}

async function attribute(workspaceId: string, num: CallTrackingNumber | null, at: Date): Promise<Attribution> {
  const out: Attribution = { trackingNumberId: num?.id ?? null, platform: null, campaignId: null, campaignName: null, sourceLabel: num?.label ?? null, propertyId: null, sessionId: null, visitorId: null, clickId: null, clickIdType: null };
  if (!num) return out;
  if (num.kind === "pool" && num.siteNumberId && num.propertyId) {
    // The visit that was shown this number most recently before the call (dynamic number insertion).
    const seen = await prisma.siteCallAssignment.findFirst({
      where: { propertyId: num.propertyId, numberId: num.siteNumberId, createdAt: { gte: new Date(at.getTime() - SITE_CALL_WINDOW_MS), lte: new Date(at.getTime() + 300_000) } },
      orderBy: { createdAt: "desc" },
    });
    if (seen) {
      out.propertyId = num.propertyId;
      out.sessionId = seen.sessionId;
      out.visitorId = seen.visitorId;
      const landing = await prisma.siteEvent.findFirst({
        where: { propertyId: num.propertyId, sessionId: seen.sessionId, type: "pageview" },
        orderBy: { createdAt: "asc" },
        select: { utmSource: true, utmCampaign: true, channel: true, clickId: true, clickIdType: true },
      });
      // The click id may be on a later page of the visit (or an earlier visit of the same visitor).
      const click =
        landing?.clickId && landing.clickIdType
          ? landing
          : await prisma.siteEvent.findFirst({
              where: { propertyId: num.propertyId, visitorId: seen.visitorId, type: "pageview", clickId: { not: null }, createdAt: { gte: new Date(at.getTime() - 90 * 86_400_000) } },
              orderBy: { createdAt: "desc" },
              select: { clickId: true, clickIdType: true },
            });
      out.clickId = click?.clickId ?? null;
      out.clickIdType = click?.clickIdType ?? null;
      out.platform = (out.clickIdType ? CLICK_PLATFORM[out.clickIdType] : undefined) ?? SOURCE_PLATFORM[(landing?.utmSource ?? "").toLowerCase()] ?? null;
      out.sourceLabel = landing?.utmSource || landing?.channel || num.label || "Website";
      const c = await campaignOf(workspaceId, { name: landing?.utmCampaign, platform: out.platform });
      out.campaignId = c?.id ?? null;
      out.campaignName = c?.name ?? landing?.utmCampaign ?? null;
      out.platform ??= c?.platform ?? null;
    } else out.sourceLabel = num.label ?? "Website (visit not found)";
    return out;
  }
  const c = await campaignOf(workspaceId, { id: num.campaignId, name: num.campaignId ? null : num.utmCampaign, platform: num.platform });
  out.campaignId = c?.id ?? null;
  out.campaignName = c?.name ?? num.utmCampaign ?? null;
  out.platform = num.platform ?? c?.platform ?? SOURCE_PLATFORM[(num.utmSource ?? "").toLowerCase()] ?? null;
  out.sourceLabel = num.label ?? num.utmSource ?? null;
  return out;
}

/** Merges what one webhook says into what is known of the call. */
export function mergeCall(prev: Pick<Call, "status" | "durationSec" | "recordingUrl" | "fromNumber" | "toNumber"> | null, ev: CallEvent) {
  let status = prev?.status ?? "ringing";
  // The leg to the business ("dial") says whether anyone answered; the caller's own leg only fills in a call still ringing.
  if (ev.status && (ev.statusFrom === "dial" || status === "ringing")) status = ev.status;
  let durationSec = prev?.durationSec ?? 0;
  if (ev.durationSec !== undefined && (ev.statusFrom === "dial" || durationSec === 0)) durationSec = ev.durationSec;
  return {
    status,
    answered: status === "answered",
    durationSec,
    recordingUrl: ev.recordingUrl ?? prev?.recordingUrl ?? null,
    fromNumber: prev?.fromNumber ?? ev.from ?? null,
    toNumber: prev?.toNumber ?? ev.to ?? null,
  };
}

async function linkLead(provider: CallProvider, call: Call, attribution: Attribution | null): Promise<{ leadId: string | null; created: boolean }> {
  const key = call.fromNumber ? phoneKey(call.fromNumber) : null;
  if (!key || !call.fromNumber) return { leadId: null, created: false };
  const near = await prisma.lead.findMany({ where: { workspaceId: call.workspaceId, phone: { contains: key.slice(-4) } }, select: { id: true, phone: true }, orderBy: { createdTime: "desc" }, take: 200 });
  const found = near.find((l) => l.phone && phoneKey(l.phone) === key);
  if (found) return { leadId: found.id, created: false };
  try {
    const lead = await prisma.lead.create({
      data: {
        orgId: provider.orgId,
        workspaceId: call.workspaceId,
        externalId: `call:${call.id}`,
        source: "Phone call",
        formName: "Phone call",
        platform: attribution?.platform ?? null,
        campaignId: attribution?.campaignId ?? null,
        campaignName: attribution?.campaignName ?? null,
        gclid: attribution?.clickIdType === "gclid" ? attribution.clickId : null,
        phone: call.fromNumber.slice(0, 40),
        fields: {
          "Number called": [call.toNumber ?? ""],
          "Call source": [attribution?.sourceLabel ?? "Unknown"],
          "Call status": [CALL_STATUS_LABELS[call.status as keyof typeof CALL_STATUS_LABELS] ?? call.status],
        },
        createdTime: call.startedAt,
      },
    });
    return { leadId: lead.id, created: true };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { leadId: null, created: false };
    throw err;
  }
}

export interface RecordedCall {
  call: Call;
  created: boolean;
}

/**
 * Stores one webhook's news about a call. Outgoing calls are ignored (null). The first webhook of a call credits it
 * to its source and links (or creates) the lead; later ones fill in the outcome, talk time and recording.
 */
export async function recordCallEvent(provider: CallProvider, ev: CallEvent, opts: { verified: boolean; now?: Date }): Promise<RecordedCall | null> {
  if (ev.outbound) return null;
  const now = opts.now ?? new Date();
  const where = { workspaceId_provider_externalId: { workspaceId: provider.workspaceId, provider: provider.provider, externalId: ev.externalId } };
  let prev = await prisma.call.findUnique({ where });
  let created = false;
  let attribution: Attribution | null = null;
  if (!prev) {
    const startedAt = ev.startedAt ?? now;
    const num = await trackingNumberOf(provider.workspaceId, ev);
    attribution = await attribute(provider.workspaceId, num, startedAt);
    try {
      prev = await prisma.call.create({
        data: { orgId: provider.orgId, workspaceId: provider.workspaceId, provider: provider.provider, externalId: ev.externalId, startedAt, verified: opts.verified, ...mergeCall(null, ev), ...attribution },
      });
      created = true;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      prev = await prisma.call.findUniqueOrThrow({ where });
    }
  }
  let call = created
    ? prev
    : await prisma.call.update({
        where: { id: prev.id },
        data: {
          ...mergeCall(prev, ev),
          verified: prev.verified || opts.verified,
          // The provider's own start time beats the time its first webhook arrived (Exotel's Connect request has none).
          ...(ev.startedAt && ev.startedAt < prev.startedAt ? { startedAt: ev.startedAt } : {}),
        },
      });

  // The lead: one per phone number in the workspace.
  if (!call.leadId && call.fromNumber) {
    const link = await linkLead(provider, call, attribution ?? (await attribute(provider.workspaceId, call.trackingNumberId ? await prisma.callTrackingNumber.findUnique({ where: { id: call.trackingNumberId } }) : null, call.startedAt)));
    if (link.leadId) {
      call = await prisma.call.update({ where: { id: call.id }, data: { leadId: link.leadId, newLead: link.created } });
      // The visit's identity: how this lead finds its ad click (gclid for Google, fbclid for Meta) in conversions.ts.
      if (call.propertyId && call.visitorId) {
        const phoneHash = sha256(phoneKey(call.fromNumber ?? "") ?? "");
        const have = await prisma.siteIdentity.findFirst({ where: { propertyId: call.propertyId, visitorId: call.visitorId, phoneHash }, select: { id: true } });
        if (!have) await prisma.siteIdentity.create({ data: { propertyId: call.propertyId, visitorId: call.visitorId, phoneHash } });
      }
      if (link.created) {
        // Speed to lead (spam check, routing, SLA) and the lead's first stage to the ad platforms.
        await onLeadsArrived([link.leadId]).catch((err) => console.error("[calls] lead routing failed", link.leadId, err));
        if (now.getTime() - call.startedAt.getTime() < CONVERSION_MAX_AGE_MS) {
          await queueLeadConversions([link.leadId], call.startedAt).catch((err) => console.error("[conversions] call lead not queued", link.leadId, err));
        }
      }
    }
  }
  if (call.propertyId && call.sessionId && call.visitorId && created) {
    await prisma.siteEvent
      .create({ data: { propertyId: call.propertyId, createdAt: call.startedAt, visitorId: call.visitorId, sessionId: call.sessionId, type: "event", name: "call", props: { answered: call.answered, sec: call.durationSec } } })
      .catch(() => undefined);
  }

  if (call.answered && call.leadId) await markFirstContact(call.leadId, "call", call.startedAt).catch(() => undefined);
  if ((call.status === "missed" || call.status === "busy") && provider.missedCallAlert && !call.missedAlertAt) {
    const took = await prisma.call.updateMany({ where: { id: call.id, missedAlertAt: null }, data: { missedAlertAt: now } });
    if (took.count) await missedCallAlert(provider, call).catch((err) => console.error("[calls] missed-call alert failed", call.id, err));
  }
  if (call.answered && call.recordingUrl && provider.aiEnabled && call.aiStatus === "none" && call.durationSec >= CALL_AI_MIN_SECONDS) {
    const took = await prisma.call.updateMany({ where: { id: call.id, aiStatus: "none" }, data: { aiStatus: "queued" } });
    if (took.count) await enqueueCallAi(call.id).catch((err) => console.error("[calls] AI job not queued (the sweep retries)", call.id, err));
  }
  await prisma.callProvider.update({ where: { id: provider.id }, data: { lastWebhookAt: now } }).catch(() => undefined);
  return { call: await prisma.call.findUniqueOrThrow({ where: { id: call.id } }), created };
}

async function missedCallAlert(provider: CallProvider, call: Call) {
  const lead = call.leadId ? await prisma.lead.findUnique({ where: { id: call.leadId }, select: { name: true, assignedToId: true } }) : null;
  const who = lead?.name?.trim() || maskCallNumber(call.fromNumber) || "an unknown number";
  await notify({
    orgId: provider.orgId,
    workspaceId: call.workspaceId,
    type: "lead_sla.missed_call",
    title: `Missed call from ${who}`,
    body: `${call.status === "busy" ? "The line was busy" : "Nobody answered"}${call.sourceLabel ? ` · ${call.sourceLabel}` : ""}${call.campaignName ? ` · ${call.campaignName}` : ""}. Call them back soon.`,
    link: `/w/${call.workspaceId}/leads/calls?call=${call.id}`,
    ctaLabel: "Open the call",
    ...(lead?.assignedToId ? { userIds: [lead.assignedToId] } : { roles: ["OWNER", "ADMIN", "MANAGER"] }),
  });
}

// ───────── AI: transcript and score ─────────

let aiOverride: { transcribe?: AudioTranscriber | null; score?: AiJsonCall | null } = {};
/** Swaps the model calls (tests). */
export function setCallAi(fns: { transcribe?: AudioTranscriber | null; score?: AiJsonCall | null }) {
  aiOverride = fns;
}

export async function enqueueCallAi(callId: string, attempt = 0) {
  await getAutomationQueue().add("call-ai", { callId }, { jobId: `call-ai-${callId}-${attempt}`, attempts: CALL_AI_MAX_ATTEMPTS, backoff: { type: "exponential", delay: 60_000 } });
}

const SCORE_SYSTEM = `You review phone calls a business received from its ads. Read the transcript (it may be in Hindi, English or a mix, and speaker labels may be missing or wrong).
Decide what the caller wanted, whether they are a real prospect who could buy ("qualified": not spam, a wrong number, a job seeker, a vendor or an existing customer's complaint), the outcome, the caller's sentiment and the one next step for the team.
Outcomes: booked (an appointment, visit, order or booking was agreed), price_asked (asked the price or a quote), info (wanted information), complaint, spam (robocall, sales pitch, silent), wrong_number, other.
Write in short, plain English. Never repeat phone numbers, emails or payment details.`;

const TRANSCRIBE_PROMPT = "Transcribe this phone call word for word, in the language spoken (Hindi in Roman script is fine). Label turns as Caller: and Business:. Return only the transcript.";

export type CallAiResult = "done" | "skipped" | "retry" | "failed";

async function stop(callId: string, aiStatus: "skipped" | "failed", aiError: string): Promise<CallAiResult> {
  await prisma.call.update({ where: { id: callId }, data: { aiStatus, aiError: aiError.slice(0, 300) } });
  return aiStatus;
}

/**
 * Transcribes (if needed) and scores one call. A passing problem (provider busy, network) throws, so the worker's job
 * retries; a lasting one (AI off, no tokens, no recording) stops with a reason the Calls page shows.
 */
export async function processCallAi(callId: string, opts: { finalAttempt?: boolean } = {}): Promise<CallAiResult> {
  const call = await prisma.call.findUnique({ where: { id: callId } });
  if (!call || call.aiStatus === "done") return "done";
  const provider = await prisma.callProvider.findUnique({ where: { workspaceId: call.workspaceId } });
  if (!provider || !provider.aiEnabled) return stop(call.id, "skipped", "AI call scoring is turned off.");
  if (!call.recordingUrl) return stop(call.id, "skipped", "The call has no recording.");
  if (call.durationSec > CALL_AI_MAX_MINUTES * 60) return stop(call.id, "skipped", `Calls longer than ${CALL_AI_MAX_MINUTES} minutes are not transcribed.`);
  const hasOverride = !!(aiOverride.transcribe && aiOverride.score);
  const blocked = await aiBlockedReason(call.orgId, hasOverride);
  if (blocked) return stop(call.id, "skipped", blocked);
  const caller = { orgId: call.orgId, workspaceId: call.workspaceId, userId: null };
  await prisma.call.update({ where: { id: call.id }, data: { aiAttempts: { increment: 1 }, aiStatus: "queued", aiError: null } });

  try {
    let transcript = call.transcript;
    if (!transcript) {
      await assertAiTokens(call.orgId);
      const res = await fetchRecording(credsOf(provider), call.recordingUrl);
      if (res.status === 404) return stop(call.id, "skipped", "The provider has no recording for this call (yet).");
      if (!res.ok) throw new AiError(502, "RECORDING_UNAVAILABLE", `The provider answered ${res.status} for the recording.`);
      const limit = aiOverride.transcribe ? 25 * 1024 * 1024 : audioLimitBytes();
      if (Number(res.headers.get("content-length") ?? 0) > limit) return stop(call.id, "skipped", "The recording is too large to transcribe.");
      const audio = Buffer.from(await res.arrayBuffer());
      if (audio.length > limit) return stop(call.id, "skipped", "The recording is too large to transcribe.");
      const mimeType = (res.headers.get("content-type") ?? "audio/mpeg").split(";")[0]!.trim() || "audio/mpeg";
      const t = await (aiOverride.transcribe ?? aiTranscribeAudio)({ audio, mimeType: mimeType.startsWith("audio/") ? mimeType : "audio/mpeg", seconds: call.durationSec, prompt: TRANSCRIBE_PROMPT });
      await chargeAiUsage({ orgId: call.orgId, feature: "calls.transcribe", model: t.model, inputTokens: t.inputTokens, outputTokens: t.outputTokens, workspaceId: call.workspaceId });
      transcript = t.text.slice(0, 60_000);
      await prisma.call.update({ where: { id: call.id }, data: { transcript } });
    }
    if (!transcript.trim()) return stop(call.id, "skipped", "Nobody spoke on the recording.");

    const num = call.trackingNumberId ? await prisma.callTrackingNumber.findUnique({ where: { id: call.trackingNumberId }, select: { label: true } }) : null;
    const prompt = [
      `Call length: ${call.durationSec} seconds.`,
      num?.label ? `Tracking number: ${clip(num.label, 60)}.` : null,
      call.campaignName ? `Ad campaign: ${clip(call.campaignName, 100)}.` : null,
      `Transcript:\n${clip(transcript, 14_000)}`,
    ]
      .filter(Boolean)
      .join("\n");
    const r = await meteredAiCall(caller, "calls.score", aiOverride.score ?? null, { schema: callScoreSchema, system: SCORE_SYSTEM, prompt, maxTokens: 1500 });
    const score: CallScore = r.data;
    await prisma.call.update({
      where: { id: call.id },
      data: { aiStatus: "done", aiError: null, intent: score.intent, qualified: score.qualified, summary: score.summary, sentiment: score.sentiment, outcome: score.outcome, nextStep: score.nextStep, scoredAt: new Date() },
    });
    if (score.qualified && provider.qualifyLeads && call.leadId) await qualifyLead(call.leadId, provider.orgId);
    return "done";
  } catch (err) {
    if (err instanceof EntitlementError) return stop(call.id, "skipped", err.message);
    if (err instanceof AiError && [413, 422, 501, 503].includes(err.status)) return stop(call.id, "skipped", err.message);
    const message = err instanceof Error ? err.message : String(err);
    const attempts = (await prisma.call.findUnique({ where: { id: call.id }, select: { aiAttempts: true } }))?.aiAttempts ?? CALL_AI_MAX_ATTEMPTS;
    if (opts.finalAttempt || attempts >= CALL_AI_MAX_ATTEMPTS) return stop(call.id, "failed", message);
    await prisma.call.update({ where: { id: call.id }, data: { aiError: message.slice(0, 300) } });
    throw err;
  }
}

/** A qualified call moves a New or Contacted lead to Qualified: the stage goes to the ad platforms like a person's change. */
async function qualifyLead(leadId: string, orgId: string) {
  const lead: Lead | null = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead || lead.quality === "SPAM" || (lead.status !== "NEW" && lead.status !== "CONTACTED")) return;
  await changeLead(lead, { status: "QUALIFIED" }, { orgId, via: "AI call scoring" }).catch((err) => console.error("[calls] lead not qualified", leadId, err));
}

/** Calls left queued (Redis was down, or the worker restarted): queued again. */
export async function sweepCallAi(now = new Date()) {
  const stuck = await prisma.call.findMany({
    where: { aiStatus: "queued", aiAttempts: { lt: CALL_AI_MAX_ATTEMPTS }, updatedAt: { lt: new Date(now.getTime() - 15 * 60_000) } },
    select: { id: true, aiAttempts: true },
    take: 200,
  });
  for (const c of stuck) {
    await prisma.call.update({ where: { id: c.id }, data: { updatedAt: now } });
    await enqueueCallAi(c.id, c.aiAttempts + 1).catch(() => undefined);
  }
  return { requeued: stuck.length };
}
