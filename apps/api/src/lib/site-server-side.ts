/**
 * The collector's server-side tracking steps, kept out of the route so the collector only calls them:
 * screening a batch (bots, spam, excluded visitors), the first-party visitor cookie, and forwarding
 * conversions seen on the site to Meta as website events.
 */
import { metaPhoneHash, metaWebsiteEventOf, queueWebsiteConversion, sha256 } from "@ashniva/core";
import { prisma, type SiteProperty } from "@ashniva/db";
import { normalizeEmail, phoneKey, SITE_VISITOR_COOKIE } from "@ashniva/shared";
import type { Request, Response } from "express";
import { clientIp, countFiltered, screenBatch, type ScreenEvent } from "./site-filter";

const idRe = /^[A-Za-z0-9_-]{8,40}$/;
const eidRe = /^[A-Za-z0-9._:-]{1,100}$/;
/** 13 months, in seconds */
export const VISITOR_COOKIE_MAX_AGE = 395 * 86_400;

export function readCookie(req: Request, name: string): string | null {
  for (const part of (req.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) {
      try {
        return decodeURIComponent(part.slice(at + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The visitor id from the first-party cookie, when the site proxies the collector through its own domain. */
export function cookieVisitor(req: Request): string | null {
  const v = readCookie(req, SITE_VISITOR_COOKIE);
  return v && idRe.test(v) ? v : null;
}

/** Sets the first-party visitor cookie. Through the site's proxy it lands on the site's own domain. */
export function setVisitorCookie(req: Request, res: Response, visitorId: string) {
  const secure = /^https:/i.test(req.get("origin") ?? req.get("referer") ?? "") || req.secure || req.get("x-forwarded-proto") === "https";
  res.append("Set-Cookie", `${SITE_VISITOR_COOKIE}=${visitorId}; Path=/; Max-Age=${VISITOR_COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
}

const zones = new Map<string, { zone: string; expires: number }>();
/** The workspace's time zone (cached a few minutes): filtered visits are counted per day in it. */
export async function workspaceZone(workspaceId: string): Promise<string> {
  const hit = zones.get(workspaceId);
  if (hit && hit.expires > Date.now()) return hit.zone;
  const w = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { timezone: true } });
  const zone = w?.timezone || "UTC";
  if (zones.size > 2000) zones.clear();
  zones.set(workspaceId, { zone, expires: Date.now() + 5 * 60_000 });
  return zone;
}

/**
 * The hashes kept for a typed email or phone: email as Meta and the reports match it, the phone's last 10 digits
 * (matches leads typed any way), and the phone with its country code for Meta. Never the number itself.
 */
export function identityHashes(email: string | null | undefined, phone: string | null | undefined, timeZone: string) {
  const emailHash = email && /^\S+@\S+\.\S+$/.test(email.trim()) ? sha256(normalizeEmail(email)) : null;
  const pk = phone ? phoneKey(phone) : null;
  return { emailHash, phoneHash: pk ? sha256(pk) : null, metaPhoneHash: pk ? metaPhoneHash(phone, timeZone) : null };
}

type CollectEvent = ScreenEvent & { v: string; t: string };

/**
 * Before the collector stores a batch: uses the first-party cookie's visitor id when there is one, and says
 * whether the batch is to be left out (it is then counted for the "bot visits filtered" note).
 */
export async function screenCollect(req: Request, property: SiteProperty, events: CollectEvent[]): Promise<{ drop: boolean; ip: string | null; zone: string }> {
  const fromCookie = cookieVisitor(req);
  if (fromCookie) for (const e of events) e.v = fromCookie;
  const ip = clientIp(req, property.trustedProxies, property.proxySecretHash);
  const zone = await workspaceZone(property.workspaceId);
  const reason = await screenBatch({
    propertyId: property.id,
    ua: req.get("user-agent") ?? "",
    ip,
    excludedIps: property.excludedIps,
    excludedReferrers: property.excludedReferrers,
    events,
  });
  if (!reason) return { drop: false, ip, zone };
  await countFiltered(property.id, reason, events.filter((e) => e.t === "pageview").length, zone);
  return { drop: true, ip, zone };
}

type Props = Record<string, string | number | boolean | null>;
interface BrowserEvent {
  t: string;
  v: string;
  s: string;
  n?: string | null;
  p?: string | null;
  o?: number;
  em?: string | null;
  ph?: string | null;
  eid?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  pr?: Props;
}

const numOf = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null);

/**
 * Leads, purchases and contacts in a batch from the browser, sent to Meta as website events when the site has
 * "Send website events to Meta" on. The pixel's event id (eid) is used when the page passed one, so Meta keeps
 * one copy; otherwise one event per visit and event name (a form sent twice is one lead). The automatic
 * form_submit and the page's own lead are the same Meta event (Lead) in the same visit, so queueWebsiteConversion
 * keeps one of them even when they come in different batches.
 */
export async function forwardBrowserConversions(req: Request, property: SiteProperty, events: BrowserEvent[], ip: string | null) {
  if (!property.metaWebsiteEvents) return;
  const ua = req.get("user-agent") ?? null;
  let origin = `https://${property.domain}`;
  try {
    const o = new URL(req.get("origin") ?? "");
    if (o.protocol === "https:" || o.protocol === "http:") origin = o.origin;
  } catch {
    /* keep the site's own address */
  }
  const typed = events.find((e) => e.t === "identify" && (e.em || e.ph));
  const eidOf = (e: BrowserEvent) => e.eid ?? (typeof e.pr?.eid === "string" ? e.pr.eid : null);
  // A page that sends its own lead event with the pixel's id: the automatic form_submit beside it is the same lead.
  const ownLead = events.some((e) => e.t === "event" && e.n !== "form_submit" && metaWebsiteEventOf(e.n) === "Lead" && eidOf(e));
  for (const e of events) {
    if (e.t !== "event") continue;
    const eventName = metaWebsiteEventOf(e.n);
    if (!eventName || (ownLead && e.n === "form_submit")) continue;
    const pr = e.pr ?? {};
    const given = eidOf(e);
    const order = typeof pr.order_id === "string" || typeof pr.order_id === "number" ? String(pr.order_id) : null;
    const eventTime = new Date(Date.now() - (e.o ?? 0));
    const eventId = given && eidRe.test(given) ? given : `${e.s}-${eventName}${eventName === "Purchase" ? `-${order ?? eventTime.getTime()}` : ""}`;
    const sameVisitor = typed && typed.v === e.v ? typed : null;
    await queueWebsiteConversion({
      propertyId: property.id,
      workspaceId: property.workspaceId,
      visitorId: e.v,
      sessionId: e.s,
      eventName,
      eventId,
      eventTime,
      url: e.p ? `${origin}${e.p.split("?")[0]!.split("#")[0]}` : origin,
      ip,
      userAgent: ua,
      fbp: e.fbp ?? null,
      fbc: e.fbc ?? null,
      email: sameVisitor?.em ?? null,
      phone: sameVisitor?.ph ?? null,
      value: numOf(pr.value),
      currency: typeof pr.currency === "string" && /^[A-Za-z]{3}$/.test(pr.currency) ? pr.currency : null,
    }).catch((err) => console.error("[site] could not queue a website event for Meta", err));
  }
}
