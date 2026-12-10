/**
 * Website events for Meta's Conversions API: a lead, purchase or contact seen on a tracked site, sent from the
 * server as action_source "website". They use the same outbox as lead stages (a ConversionEvent row the worker
 * sends), and the event id the browser pixel used, so Meta counts the pixel's copy and this one once.
 */
import type { ConversionPayload } from "@ashniva/connectors";
import { prisma, Prisma } from "@ashniva/db";
import { planHasFeature, type PlanId } from "@ashniva/shared";
import { hashPhone, CONVERSION_MAX_AGE_MS } from "./conversions";
import { sha256 } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { enqueueConversion } from "./queue";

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

export interface WebsiteConversionInput {
  propertyId: string;
  workspaceId: string;
  visitorId: string;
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
 * with, or an event id already recorded (the pixel/server pair or a repeat).
 */
export async function queueWebsiteConversion(input: WebsiteConversionInput): Promise<"QUEUED" | null> {
  if (Date.now() - input.eventTime.getTime() > CONVERSION_MAX_AGE_MS) return null;
  const destination = await prisma.conversionDestination.findUnique({
    where: { workspaceId_platform: { workspaceId: input.workspaceId, platform: "META" } },
    include: {
      connection: { select: { mode: true } },
      workspace: { select: { currency: true, archivedAt: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } },
    },
  });
  if (!destination?.enabled || destination.workspace.archivedAt) return null;
  const org = destination.workspace.org;
  if (isOrgLocked(org) || !planHasFeature(org.plan as PlanId, "conversions_api")) return null;

  const user_data: ConversionPayload["user_data"] = {};
  const matchKeys: string[] = [];
  const identity = await prisma.siteIdentity.findFirst({
    where: { propertyId: input.propertyId, visitorId: input.visitorId, emailHash: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { emailHash: true },
  });
  // SiteIdentity keeps sha256 of the trimmed, lower-case address: the same form Meta asks for.
  const em = input.email?.trim().toLowerCase().includes("@") ? sha256(input.email.trim().toLowerCase()) : (identity?.emailHash ?? null);
  if (em) {
    user_data.em = [em];
    matchKeys.push("email");
  }
  const ph = hashPhone(input.phone);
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
  try {
    const row = await prisma.conversionEvent.create({
      data: {
        destinationId: destination.id,
        workspaceId: input.workspaceId,
        leadId: null,
        // Website events have no lead stage; NEW is the column's placeholder.
        stage: "NEW",
        eventId: input.eventId,
        eventName: input.eventName,
        eventTime: input.eventTime,
        payload: payload as unknown as Prisma.InputJsonValue,
        matchKeys,
        simulated: !destination.tokenEnc && destination.connection?.mode === "DEMO",
        status: "QUEUED",
      },
    });
    void enqueueConversion(row.id).catch((err) => console.error("[conversions] could not queue website event", row.id, err));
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
