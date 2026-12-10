/**
 * Early conversions carrying a lead's predicted value (lead scoring), so value-based bidding on Meta and Google can
 * learn from a lead long before the team marks it Won. Opt-in per workspace ("Send predicted value to ad platforms").
 * They go through the same outbox as stage events (ConversionEvent, predicted = true), so they retry, pause and show
 * up in the Conversions log like the rest, labeled "Predicted".
 *
 * How each platform avoids counting a lead twice once the real outcome arrives:
 *  - Meta: a separate event name (default "QualifiedPredicted", event id `<lead>-PREDICTED`), never the stage events'
 *    names, so the real Qualified / Converted events are counted on their own. One per lead. If the lead reaches a
 *    real stage (or gets a real value) before it went out, it is skipped.
 *  - Google: the conversion is uploaded under the order id the chosen stage would use (`<lead>-WON` by default). When
 *    the lead really reaches that stage, that event is already recorded, so nothing new is counted; the real value
 *    then restates the predicted one (Data Manager: same transactionId; legacy API: RESTATEMENT), see conversions.ts.
 */
import type { ConversionPayload } from "@ashniva/connectors";
import { num, prisma, Prisma } from "@ashniva/db";
import { CONVERSION_MAX_AGE_MS, clickOf, dispatch, mappingsOf, matchData, mayUse, metaClickOf, orgSelect } from "./conversions";

export const PREDICTED_EVENT_SUFFIX = "-PREDICTED";

/** Statuses a lead can still be in for a predicted value to make sense. */
const OPEN = ["NEW", "CONTACTED"] as const;

/** Records and queues the predicted-value conversion of each lead, where the workspace turned it on. Returns how many were queued. */
export async function queuePredictedConversions(leadIds: string[]): Promise<number> {
  if (!leadIds.length) return 0;
  const leads = await prisma.lead.findMany({
    where: { id: { in: leadIds }, status: { in: [...OPEN] }, value: null, score: { not: null }, predictedValue: { gt: 0 }, createdTime: { gte: new Date(Date.now() - CONVERSION_MAX_AGE_MS) } },
    include: { connection: { select: { mode: true } } },
  });
  if (!leads.length) return 0;
  const workspaceIds = [...new Set(leads.map((l) => l.workspaceId))];
  const settings = await prisma.leadScoreModel.findMany({ where: { workspaceId: { in: workspaceIds }, sendPredicted: true } });
  const settingsOf = new Map(settings.map((s) => [s.workspaceId, s]));
  if (!settings.length) return 0;
  const destinations = await prisma.conversionDestination.findMany({
    where: { workspaceId: { in: [...settingsOf.keys()] }, platform: { in: ["META", "GOOGLE"] }, enabled: true },
    include: { workspace: { select: { currency: true, timezone: true, org: { select: orgSelect } } }, connection: { select: { mode: true } } },
  });

  let queued = 0;
  for (const lead of leads) {
    const s = settingsOf.get(lead.workspaceId);
    if (!s || (lead.score ?? 0) < s.minScore) continue;
    const value = num(lead.predictedValue);
    for (const destination of destinations.filter((d) => d.workspaceId === lead.workspaceId && mayUse(d.workspace.org))) {
      const google = destination.platform === "GOOGLE";
      const simulated = lead.connection?.mode === "DEMO" || (!destination.tokenEnc && destination.connection?.mode === "DEMO");
      const currency = destination.workspace.currency;
      const eventTime = new Date();
      let eventId: string;
      let eventName: string;
      let stage = lead.status;
      let payload: ConversionPayload;
      let matchKeys: string[];
      if (google) {
        const gclid = lead.gclid ?? (await clickOf(lead, "gclid"))?.id ?? null;
        const mapping = mappingsOf(destination)[s.googleStage];
        if (!gclid || !mapping.send || mapping.value != null) continue;
        eventId = `${lead.id}-${s.googleStage}`;
        eventName = `${mapping.event} (predicted)`;
        stage = s.googleStage;
        matchKeys = ["gclid"];
        payload = {
          event_name: mapping.event,
          event_time: Math.floor(eventTime.getTime() / 1000),
          event_id: eventId,
          action_source: "system_generated",
          user_data: {},
          gclid,
          custom_data: { event_source: "crm", lead_event_source: "Ashniva Ads", value, currency },
        };
      } else {
        // As for stage events: Meta leads, or CRM / website leads tied to a Meta ad click on the tracked site.
        const fbc = lead.platform === "META" ? null : lead.platform === null ? await metaClickOf(lead) : undefined;
        if (lead.platform !== "META" && !fbc) continue;
        const match = matchData(lead, simulated, destination.workspace.timezone);
        if (fbc) {
          match.user_data.fbc = fbc;
          match.matchKeys.push("fbc");
        }
        if (!match.matchKeys.length) continue;
        eventId = `${lead.id}${PREDICTED_EVENT_SUFFIX}`;
        eventName = s.predictedEventName;
        matchKeys = match.matchKeys;
        payload = {
          event_name: eventName,
          event_time: Math.floor(eventTime.getTime() / 1000),
          event_id: eventId,
          action_source: "system_generated",
          user_data: match.user_data,
          custom_data: { event_source: "crm", lead_event_source: "Ashniva Ads", value, currency },
        };
      }
      // One per lead and platform; a stage event already recorded under that id wins.
      if (await prisma.conversionEvent.findUnique({ where: { destinationId_eventId: { destinationId: destination.id, eventId } }, select: { id: true } })) continue;
      try {
        const row = await prisma.conversionEvent.create({
          data: {
            destinationId: destination.id,
            workspaceId: lead.workspaceId,
            leadId: lead.id,
            stage,
            eventId,
            eventName,
            eventTime,
            payload: payload as unknown as Prisma.InputJsonValue,
            matchKeys,
            simulated,
            predicted: true,
            status: "QUEUED",
          },
        });
        dispatch(row.id);
        queued++;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
    }
  }
  return queued;
}

/**
 * The lead moved on (a real stage or a real value) before its Meta predicted event went out: that event is skipped,
 * so Meta hears the real outcome instead of a guess. Google's predicted row is handled by the stage event itself.
 */
export async function settlePredictedConversions(leadId: string) {
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { status: true, value: true } });
  if (!lead) return 0;
  const open = (OPEN as readonly string[]).includes(lead.status) && lead.value == null;
  if (open) return 0;
  const { count } = await prisma.conversionEvent.updateMany({
    where: { leadId, predicted: true, status: "QUEUED", eventId: { endsWith: PREDICTED_EVENT_SUFFIX } },
    data: { status: "SKIPPED", error: "The lead's real outcome arrived before the predicted value went out." },
  });
  return count;
}
