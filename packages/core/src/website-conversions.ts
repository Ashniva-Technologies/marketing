/**
 * Website events for Meta's Conversions API: a lead, purchase or contact seen on a tracked site, sent from the
 * server as action_source "website". They use the same outbox as lead stages (a ConversionEvent row the worker
 * sends), and the event id the browser pixel used, so Meta counts the pixel's copy and this one once.
 */
import type { ConversionPayload } from "@ashniva/connectors";
import { prisma, Prisma } from "@ashniva/db";
import { planHasFeature, type PlanId } from "@ashniva/shared";
import { CONVERSION_MAX_AGE_MS, hashPhone, WEBSITE_EVENT_HOLD_MS } from "./conversions";
import { sha256 } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { enqueueConversion, sendConversionNow } from "./queue";

/** Site event names (lower case) and the Meta standard event each one is sent as. */
const META_WEBSITE_EVENTS: Record<string, string> = {
  lead: "Lead",
  generate_lead: "Lead",
  form_submit: "Lead",
  purchase: "Purchase",
  sign_up: "CompleteRegistration",
  signup: "CompleteRegistration",
  complete_registration: "CompleteRegistration",
  completeregistration: "CompleteRegistration",
  contact: "Contact",
  call_click: "Contact",
  whatsapp_click: "Contact",
  schedule: "Schedule",
  subscribe: "Subscribe",
  start_trial: "StartTrial",
  starttrial: "StartTrial",
  submit_application: "SubmitApplication",
  submitapplication: "SubmitApplication",
};

/** The Meta event a site event is sent as, or null when it is not a conversion. */
export function metaWebsiteEventOf(name: string | null | undefined): string | null {
  return name ? (META_WEBSITE_EVENTS[name.trim().toLowerCase()] ?? null) : null;
}

/**
 * SHA-256 of the phone number in Meta's format (digits with the country code), using the workspace's country
 * (from its time zone) when the number was typed without one. Null when it can't be a full number.
 */
export function metaPhoneHash(phone: string | null | undefined, timeZone: string | null | undefined): string | null {
  return hashPhone(phone, timeZone);
}

export interface WebsiteConversionInput {
  propertyId: string;
  workspaceId: string;
  visitorId: string;
  /** The visit (session) it happened in. One visit sends at most one of each event except purchases. */
  sessionId?: string | null;
  /** Meta event name, from metaWebsiteEventOf */
  eventName: string;
  eventId: string;
  eventTime: Date;
  url?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  /** Typed in the same request: hashed here, never stored raw */
  email?: string | null;
  phone?: string | null;
  value?: number | null;
  currency?: string | null;
}

const fbcRe = /^fb\.\d\.\d{10,16}\.[\w-]{10,250}$/;
const fbpRe = /^fb\.\d\.\d{10,16}\.\d{5,25}$/;

/**
 * Queues one website event for the workspace's Meta destination. Returns the row's status, or null when nothing
 * was recorded: no Meta destination switched on, a plan without Conversions API, nothing to match the visitor
 * with, an event id already recorded (the pixel/server pair or a repeat), or the visit already has this event.
 *
 * One per visit (except purchases), whichever order things arrive in:
 *  - Without an id of its own (an automatic form submit, or a lead the page or server sent with no id) the event
 *    gets the visit's id "<session>-<event>" and waits WEBSITE_EVENT_HOLD_MS before it goes. A second one in the
 *    visit has the same id and is dropped.
 *  - With the page's own id (the pixel's eventID): if the visit's automatic event is still waiting (QUEUED), that
 *    row takes the page's id and details instead, in one conditional update, so Meta gets the pixel's twin and
 *    nothing else. If the automatic one already went, or the visit already sent this event under another id, this
 *    one is dropped: Meta has the visit's event already.
 * A lock per visit and event keeps two requests at the same moment from both getting through.
 */
export async function queueWebsiteConversion(input: WebsiteConversionInput): Promise<"QUEUED" | null> {
  if (Date.now() - input.eventTime.getTime() > CONVERSION_MAX_AGE_MS) return null;
  const destination = await prisma.conversionDestination.findUnique({
    where: { workspaceId_platform: { workspaceId: input.workspaceId, platform: "META" } },
    include: {
      connection: { select: { mode: true } },
      workspace: { select: { currency: true, timezone: true, archivedAt: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } },
    },
  });
  if (!destination?.enabled || destination.workspace.archivedAt) return null;
  const org = destination.workspace.org;
  if (isOrgLocked(org) || !planHasFeature(org.plan as PlanId, "conversions_api")) return null;

  const user_data: ConversionPayload["user_data"] = {};
  const matchKeys: string[] = [];
  const identities = await prisma.siteIdentity.findMany({
    where: { propertyId: input.propertyId, visitorId: input.visitorId, OR: [{ emailHash: { not: null } }, { metaPhoneHash: { not: null } }] },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { emailHash: true, metaPhoneHash: true },
  });
  // SiteIdentity keeps sha256 of the trimmed, lower-case address: the same form Meta asks for.
  const em = input.email?.trim().toLowerCase().includes("@") ? sha256(input.email.trim().toLowerCase()) : (identities.find((i) => i.emailHash)?.emailHash ?? null);
  if (em) {
    user_data.em = [em];
    matchKeys.push("email");
  }
  // Meta matches phones with the country code; the identity's metaPhoneHash is already in that form.
  const ph = metaPhoneHash(input.phone, destination.workspace.timezone) ?? identities.find((i) => i.metaPhoneHash)?.metaPhoneHash ?? null;
  if (ph) {
    user_data.ph = [ph];
    matchKeys.push("phone");
  }
  let fbc = input.fbc && fbcRe.test(input.fbc) ? input.fbc : null;
  if (!fbc) {
    // The visitor's first Meta ad click on this site.
    const click = await prisma.siteEvent.findFirst({
      where: { propertyId: input.propertyId, visitorId: input.visitorId, type: "pageview", clickIdType: "fbclid", clickId: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { clickId: true, createdAt: true },
    });
    if (click?.clickId) fbc = `fb.1.${click.createdAt.getTime()}.${click.clickId}`;
  }
  if (fbc) {
    user_data.fbc = fbc;
    matchKeys.push("fbc");
  }
  if (input.fbp && fbpRe.test(input.fbp)) {
    user_data.fbp = input.fbp;
    matchKeys.push("fbp");
  }
  // Only visitors Meta can tie to a person or an ad click; a browser's IP and agent alone are not "identified".
  if (!matchKeys.length) return null;
  if (input.ip) user_data.client_ip_address = input.ip;
  if (input.userAgent) user_data.client_user_agent = input.userAgent.slice(0, 500);
  if (input.ip && input.userAgent) matchKeys.push("ip_ua");
  user_data.external_id = [sha256(input.visitorId)];

  const value = input.value != null && input.value > 0 ? input.value : null;
  const payload: ConversionPayload = {
    event_name: input.eventName,
    event_time: Math.floor(input.eventTime.getTime() / 1000),
    event_id: input.eventId,
    action_source: "website",
    ...(input.url ? { event_source_url: input.url.slice(0, 1000) } : {}),
    user_data,
    custom_data: value != null ? { value, currency: (input.currency || destination.workspace.currency).toUpperCase() } : {},
  };
  const data = {
    destinationId: destination.id,
    workspaceId: input.workspaceId,
    leadId: null,
    // Website events have no lead stage; NEW is the column's placeholder (the event log shows "Website").
    stage: "NEW" as const,
    eventId: input.eventId,
    eventName: input.eventName,
    eventTime: input.eventTime,
    payload: payload as unknown as Prisma.InputJsonValue,
    matchKeys,
    simulated: !destination.tokenEnc && destination.connection?.mode === "DEMO",
    status: "QUEUED" as const,
    propertyId: input.propertyId,
    sessionId: input.sessionId ?? null,
  };
  const visitId = input.sessionId ? `${input.sessionId}-${input.eventName}` : null;
  const onePerVisit = !!input.sessionId && input.eventName !== "Purchase";
  const ownId = input.eventId !== visitId;
  try {
    if (!onePerVisit) {
      const row = await prisma.conversionEvent.create({ data });
      void enqueueConversion(row.id).catch((err) => console.error("[conversions] could not queue website event", row.id, err));
      return "QUEUED";
    }
    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`website-event:${destination.id}:${input.propertyId}:${input.sessionId}:${input.eventName}`}))::text`;
      const earlier = await tx.conversionEvent.findMany({
        where: { destinationId: destination.id, propertyId: input.propertyId, sessionId: input.sessionId, eventName: input.eventName },
        select: { id: true, eventId: true, status: true },
      });
      if (earlier.some((r) => r.eventId === input.eventId)) return null;
      // Failed or skipped ones never reached Meta.
      const live = earlier.filter((r) => r.status !== "FAILED" && r.status !== "SKIPPED");
      if (ownId) {
        const auto = live.find((r) => r.eventId === visitId);
        if (auto) {
          const { stage: _s, status: _st, destinationId: _d, workspaceId: _w, leadId: _l, ...replace } = data;
          const took = await tx.conversionEvent.updateMany({ where: { id: auto.id, status: "QUEUED" }, data: replace });
          return took.count ? { id: auto.id, now: true } : null;
        }
      }
      if (live.length) return null;
      const row = await tx.conversionEvent.create({ data });
      return { id: row.id, now: ownId };
    });
    if (!outcome) return null;
    if (outcome.now) {
      // A row that took over a waiting automatic event already has a delayed job: it goes now instead.
      void enqueueConversion(outcome.id)
        .then(() => sendConversionNow(outcome.id))
        .catch((err) => console.error("[conversions] could not queue website event", outcome.id, err));
    } else {
      void enqueueConversion(outcome.id, { delayMs: WEBSITE_EVENT_HOLD_MS }).catch((err) => console.error("[conversions] could not queue website event", outcome.id, err));
    }
    return "QUEUED";
  } catch (err) {
    // The same event id again (the pixel's twin from another request, or a resend): Meta would drop it anyway.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
    throw err;
  }
}

/** Once Meta has a website event, the visitor's IP address is no longer needed in the stored copy. */
export function withoutClientIp(payload: unknown): Prisma.InputJsonValue | undefined {
  const p = payload as ConversionPayload | null;
  if (!p || p.action_source !== "website" || !p.user_data?.client_ip_address) return undefined;
  const { client_ip_address: _ip, ...rest } = p.user_data;
  return { ...p, user_data: rest } as unknown as Prisma.InputJsonValue;
}
