/**
 * Server-side tracking.
 *  - GET  /api/collect/id      first-party mode: the visitor id cookie on the site's own domain (through its proxy)
 *  - POST /api/collect/server  the site's own backend sends pageviews, leads and purchases with a per-site secret
 *  - workspace routes: the "Server-side tracking" settings, the secret, and how many visits were filtered
 */
import { audit, metaWebsiteEventOf, queueWebsiteConversion, randomToken, sha256 } from "@ashniva/core";
import { prisma, type Prisma, type SiteProperty } from "@ashniva/db";
import {
  channelOf,
  dateRangeQuery,
  siteServerBodySchema,
  updateSiteServerSideSchema,
  type SiteFilteredDTO,
  type SiteServerEvent,
  type SiteServerSideDTO,
} from "@ashniva/shared";
import cors from "cors";
import express, { Router, type Request, type RequestHandler, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { randomBytes } from "node:crypto";
import { badRequest, HttpError, notFound, parse } from "../lib/errors";
import { countFiltered, dailyHash, ipMatcher, plainIp, screenBatch } from "../lib/site-filter";
import { cookieVisitor, identityHashes, setVisitorCookie, workspaceZone } from "../lib/site-server-side";
import { requirePermission } from "../middleware/auth";
import { forgetSiteProperty, propsAreValid, readAgent } from "./site-collect.routes";

const anyOrigin = cors({ origin: "*", methods: ["GET", "OPTIONS"], maxAge: 86_400 });
const idRe = /^[A-Za-z0-9_-]{8,40}$/;

// ───────── First-party visitor cookie ─────────

const keys = new Map<string, { ok: boolean; expires: number }>();
async function keyIsLive(key: string) {
  const hit = keys.get(key);
  if (hit && hit.expires > Date.now()) return hit.ok;
  const p = await prisma.siteProperty.findUnique({ where: { publicKey: key }, select: { archivedAt: true } });
  const ok = !!p && !p.archivedAt;
  if (keys.size > 2000) keys.clear();
  keys.set(key, { ok, expires: Date.now() + 30_000 });
  return ok;
}

/**
 * Called by the script in first-party mode, through the site's proxy, so the Set-Cookie lands on the site's own
 * domain: an HttpOnly cookie set by a server lives its full 13 months, where Safari wipes script storage after 7 days.
 * Never sets anything on a cross-site request (that would be a third-party cookie on this app's domain).
 */
async function visitorId(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const site = req.get("sec-fetch-site");
  if ((site && site !== "same-origin") || !(await keyIsLive(String(req.query.k ?? "")))) return void res.json({ v: null });
  const given = String(req.query.v ?? "");
  const v = cookieVisitor(req) ?? (idRe.test(given) ? given : randomBytes(12).toString("hex"));
  setVisitorCookie(req, res, v);
  res.json({ v });
}

// ───────── Events from the site's own backend ─────────

const serverLimiter = rateLimit({
  windowMs: 60_000,
  limit: 600,
  keyGenerator: (req) => sha256(secretOf(req) ?? "none").slice(0, 32),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests." } },
});

function secretOf(req: Request): string | null {
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.get("authorization") ?? "")?.[1];
  const v = bearer ?? req.get("x-ashniva-secret") ?? null;
  return v && /^ss_live_[\w-]{16,80}$/.test(v) ? v : null;
}

const hostOf = (url: string | null | undefined, own: string) => {
  if (!url) return null;
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return h === own || h.endsWith(`.${own}`) ? null : h.slice(0, 100);
  } catch {
    return null;
  }
};
const clean = (v: string | null | undefined, max: number) => (v ? v.replace(/\0/g, "").slice(0, max) : null);
const CLICK_IDS = ["gclid", "fbclid", "msclkid", "ttclid", "li_fat_id"] as const;

function timeOf(t: SiteServerEvent["time"]): Date | null {
  if (t == null) return new Date();
  const d = typeof t === "number" ? new Date(t * 1000) : new Date(t);
  const age = Date.now() - d.getTime();
  return Number.isFinite(age) && age < 7 * 86_400_000 && age > -300_000 ? d : null;
}

async function serverCollect(req: Request, res: Response) {
  const secret = secretOf(req);
  const property = secret ? await prisma.siteProperty.findUnique({ where: { serverSecretHash: sha256(secret) } }) : null;
  if (!property || property.archivedAt) throw new HttpError(401, "UNAUTHORIZED", "This server secret is wrong or has been replaced.");
  const { events } = parse(siteServerBodySchema, req.body);
  const own = property.domain.replace(/:\d+$/, "");
  const zone = await workspaceZone(property.workspaceId);
  let accepted = 0;
  let filtered = 0;
  let rejected = 0;
  for (const e of events) {
    const ip = plainIp(e.ip);
    const ua = e.userAgent ?? "";
    const at = timeOf(e.time);
    const name = e.type === "lead" ? "lead" : e.type === "purchase" ? "purchase" : e.type === "event" ? clean(e.name, 80) : null;
    const props = { ...(e.props ?? {}), ...(e.value != null ? { value: e.value } : {}), ...(e.currency ? { currency: e.currency.toUpperCase() } : {}) };
    if (!at || (e.type === "event" && !name) || !propsAreValid(e.type === "pageview" ? "pageview" : "event", name, props)) {
      rejected++;
      continue;
    }
    const visitor = e.visitorId ?? `x${dailyHash(property.id, ip ?? "", ua).slice(0, 23)}`;
    const session = e.sessionId ?? `x${dailyHash(property.id, visitor, "session").slice(0, 23)}`;
    const reason = await screenBatch({
      propertyId: property.id,
      ua,
      ip,
      excludedIps: property.excludedIps,
      excludedReferrers: property.excludedReferrers,
      events: [{ t: e.type === "pageview" ? "pageview" : "event", s: session, r: e.referrer }],
    });
    if (reason) {
      filtered++;
      await countFiltered(property.id, reason, e.type === "pageview" ? 1 : 0, zone);
      continue;
    }
    const url = new URL(e.url);
    const q = url.searchParams;
    const clickIdType = e.type === "pageview" ? (CLICK_IDS.find((k) => q.get(k)) ?? null) : null;
    const referrerHost = e.type === "pageview" ? hostOf(e.referrer, own) : null;
    const utm = (k: string, max: number) => (e.type === "pageview" ? clean(q.get(k), max) : null);
    const agent = readAgent(ua);
    const row: Prisma.SiteEventCreateManyInput = {
      propertyId: property.id,
      createdAt: at,
      visitorId: visitor,
      sessionId: session,
      type: e.type === "pageview" ? "pageview" : "event",
      name: e.type === "pageview" ? null : name,
      path: clean(url.pathname, 300),
      title: clean(e.title, 200),
      referrerHost,
      ...(e.type === "pageview" ? { channel: channelOf({ utmMedium: utm("utm_medium", 100), utmSource: utm("utm_source", 100), clickIdType, referrerHost }) } : {}),
      utmSource: utm("utm_source", 100),
      utmMedium: utm("utm_medium", 100),
      utmCampaign: utm("utm_campaign", 150),
      utmTerm: utm("utm_term", 150),
      utmContent: utm("utm_content", 150),
      clickIdType,
      clickId: clickIdType ? clean(q.get(clickIdType), 200) : null,
      device: ua ? agent.device : null,
      browser: ua ? agent.browser : null,
      os: ua ? agent.os : null,
      props: Object.keys(props).length ? (props as Prisma.InputJsonValue) : undefined,
    };
    await prisma.siteEvent.create({ data: row });
    accepted++;

    const hashes = identityHashes(e.email, e.phone, zone);
    if (hashes.emailHash || hashes.phoneHash) {
      const identity = { propertyId: property.id, visitorId: visitor, ...hashes };
      if (!(await prisma.siteIdentity.findFirst({ where: identity, select: { id: true } }))) await prisma.siteIdentity.create({ data: identity });
    }

    const eventName = property.metaWebsiteEvents ? metaWebsiteEventOf(name) : null;
    if (eventName) {
      await queueWebsiteConversion({
        propertyId: property.id,
        workspaceId: property.workspaceId,
        visitorId: visitor,
        sessionId: session,
        eventName,
        eventId: e.eventId ?? `${session}-${eventName}${eventName === "Purchase" ? `-${at.getTime()}` : ""}`,
        eventTime: at,
        url: `${url.origin}${url.pathname}`,
        ip,
        userAgent: ua || null,
        fbp: e.fbp ?? null,
        fbc: e.fbc ?? null,
        email: e.email ?? null,
        phone: e.phone ?? null,
        value: e.value ?? null,
        currency: e.currency ?? null,
      }).catch((err) => console.error("[site] could not queue a server event for Meta", err));
    }
  }
  if (accepted) void prisma.siteProperty.update({ where: { id: property.id }, data: { lastEventAt: new Date() } }).catch(() => undefined);
  res.json({ accepted, filtered, rejected });
}

/** Mounted before the app-wide CORS rule and JSON parser, like the collector. */
export function mountServerSideTracking(app: express.Express) {
  app.options("/api/collect/id", anyOrigin as RequestHandler);
  app.get("/api/collect/id", anyOrigin, (req, res, next) => {
    visitorId(req, res).catch(next);
  });
  app.post("/api/collect/server", serverLimiter, express.json({ limit: "256kb" }), (req, res, next) => {
    serverCollect(req, res).catch(next);
  });
}

// ───────── Settings (workspace) ─────────

export const siteServerRouter = Router({ mergeParams: true });
const base = "/site/properties/:propertyId";

async function propertyOf(req: Request) {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw notFound("Site");
  return p;
}

async function settingsOf(p: SiteProperty): Promise<SiteServerSideDTO> {
  const [destination, sent] = await Promise.all([
    prisma.conversionDestination.findUnique({ where: { workspaceId_platform: { workspaceId: p.workspaceId, platform: "META" } }, select: { enabled: true } }),
    prisma.conversionEvent.count({
      where: { workspaceId: p.workspaceId, propertyId: p.id, status: { in: ["QUEUED", "SENDING", "SENT"] }, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
    }),
  ]);
  return {
    secretReady: !!p.serverSecretHash,
    proxySecretReady: !!p.proxySecretHash,
    metaWebsiteEvents: p.metaWebsiteEvents,
    metaDestinationEnabled: !!destination?.enabled,
    firstPartyPath: p.firstPartyPath,
    trustedProxies: p.trustedProxies,
    excludedReferrers: p.excludedReferrers,
    excludedIps: p.excludedIps,
    metaEvents7d: sent,
  };
}

siteServerRouter.get(`${base}/server-side`, requirePermission("data:view"), async (req, res) => {
  res.json(await settingsOf(await propertyOf(req)));
});

siteServerRouter.patch(`${base}/server-side`, requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(updateSiteServerSideSchema, req.body);
  const p = await propertyOf(req);
  for (const list of [input.trustedProxies, input.excludedIps]) {
    try {
      if (list) ipMatcher(list);
    } catch {
      throw badRequest("One of the IP addresses or ranges could not be read.");
    }
  }
  const uniq = (v: string[] | undefined) => (v ? [...new Set(v)] : undefined);
  const updated = await prisma.siteProperty.update({
    where: { id: p.id },
    data: {
      ...(input.metaWebsiteEvents !== undefined ? { metaWebsiteEvents: input.metaWebsiteEvents } : {}),
      ...(input.firstPartyPath !== undefined ? { firstPartyPath: input.firstPartyPath } : {}),
      ...(input.trustedProxies ? { trustedProxies: uniq(input.trustedProxies) } : {}),
      ...(input.excludedReferrers ? { excludedReferrers: uniq(input.excludedReferrers) } : {}),
      ...(input.excludedIps ? { excludedIps: uniq(input.excludedIps) } : {}),
    },
  });
  forgetSiteProperty(p.publicKey);
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.server_side_updated", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.json(await settingsOf(updated));
});

/** Makes a new server secret, replacing any earlier one. Only its hash is kept, so it is shown once. */
siteServerRouter.post(`${base}/server-side/secret`, requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  const secret = `ss_live_${randomToken(32)}`;
  await prisma.siteProperty.update({ where: { id: p.id }, data: { serverSecretHash: sha256(secret) } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.server_secret_created", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(201).json({ secret });
});

siteServerRouter.delete(`${base}/server-side/secret`, requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  await prisma.siteProperty.update({ where: { id: p.id }, data: { serverSecretHash: null } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.server_secret_revoked", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(204).end();
});

/** The site's own proxy sends this secret in X-Ashniva-Proxy; replacing it stops the old one at once. Shown once. */
siteServerRouter.post(`${base}/server-side/proxy-secret`, requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  const secret = `px_${randomToken(24)}`;
  await prisma.siteProperty.update({ where: { id: p.id }, data: { proxySecretHash: sha256(secret) } });
  forgetSiteProperty(p.publicKey);
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.proxy_secret_created", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(201).json({ secret });
});

siteServerRouter.delete(`${base}/server-side/proxy-secret`, requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  await prisma.siteProperty.update({ where: { id: p.id }, data: { proxySecretHash: null } });
  forgetSiteProperty(p.publicKey);
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.proxy_secret_revoked", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(204).end();
});

/** Visits left out in a date range. Counted per day in the workspace's time zone, the days the Overview shows. */
siteServerRouter.get(`${base}/filtered`, requirePermission("data:view"), async (req, res) => {
  const q = parse(dateRangeQuery, req.query);
  const p = await propertyOf(req);
  const sum = await prisma.siteFilteredDay.aggregate({
    where: { propertyId: p.id, day: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) } },
    _sum: { bots: true, spam: true, excluded: true },
  });
  const dto: SiteFilteredDTO = { bots: sum._sum.bots ?? 0, spam: sum._sum.spam ?? 0, excluded: sum._sum.excluded ?? 0, total: 0 };
  dto.total = dto.bots + dto.spam + dto.excluded;
  res.json(dto);
});
