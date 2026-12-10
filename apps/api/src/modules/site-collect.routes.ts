/**
 * Where a tracked website sends what its visitors do. Public: the page's key says which
 * property an event belongs to, and the browser's Origin must match that property's site.
 */
import { sha256 } from "@ashniva/core";
import { prisma, type Prisma, type SiteProperty } from "@ashniva/db";
import { channelOf, normalizeEmail, phoneKey } from "@ashniva/shared";
import cors from "cors";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { gzipSync } from "node:zlib";
import express, { type Request, type RequestHandler, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { TRACKER_JS } from "../lib/site-tracker";

const anyOrigin = cors({ origin: "*", methods: ["GET", "POST", "OPTIONS"], maxAge: 86_400 });

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|monitor|curl|wget|python-requests|facebookexternalhit|preview/i;

const id = z.string().regex(/^[A-Za-z0-9_-]{8,40}$/);
const text = (max: number) => z.string().max(max).optional().nullable();
const eventSchema = z.object({
  t: z.enum(["pageview", "event", "leave", "identify", "click"]),
  v: id,
  s: id,
  n: text(80),
  p: text(300),
  ti: text(200),
  r: text(500),
  us: text(100),
  um: text(100),
  uc: text(150),
  ut: text(150),
  ucn: text(150),
  ci: z.enum(["gclid", "fbclid", "msclkid", "ttclid", "li_fat_id"]).optional().nullable(),
  cv: text(200),
  w: z.number().int().min(0).max(20_000).optional(),
  /** How long ago it happened, in ms, so events sent together keep their real order */
  o: z.number().int().min(0).max(3_600_000).optional(),
  ms: z.number().int().min(0).max(3_600_000).optional(),
  sc: z.number().int().min(0).max(100).optional(),
  em: text(160),
  ph: text(40),
  pr: z.record(z.string().max(40), z.union([z.string().max(200), z.number(), z.boolean(), z.null()])).optional(),
});
const bodySchema = z.object({ k: z.string().min(10).max(80), e: z.array(eventSchema).min(1).max(20) });

const cache = new Map<string, { property: SiteProperty | null; expires: number }>();
async function propertyOf(key: string) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.property;
  const found = await prisma.siteProperty.findUnique({ where: { publicKey: key } });
  const property = found && !found.archivedAt ? found : null;
  if (cache.size > 2000) cache.clear();
  cache.set(key, { property, expires: Date.now() + 30_000 });
  return property;
}

/** Settings changes should reach the collector at once, not after the 30 second cache. */
export function forgetSiteProperty(key: string) {
  cache.delete(key);
}

/** Hosts a property accepts events from: its own site, its subdomains, and localhost for testing. */
export function originAllowed(origin: string | undefined, domain: string): boolean {
  if (!origin) return true;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  const bare = domain.replace(/:\d+$/, "");
  return host === bare || host.endsWith(`.${bare}`) || host === "localhost" || host === "127.0.0.1";
}

export function readAgent(ua: string, width?: number) {
  const device = /ipad|tablet|(android(?!.*mobile))/i.test(ua) ? "tablet" : /mobi|iphone|android/i.test(ua) ? "mobile" : width && width < 600 ? "mobile" : "desktop";
  const browser = /edg\//i.test(ua) ? "Edge" : /opr\/|opera/i.test(ua) ? "Opera" : /chrome|crios/i.test(ua) ? "Chrome" : /firefox|fxios/i.test(ua) ? "Firefox" : /safari/i.test(ua) ? "Safari" : "Other";
  const os = /windows/i.test(ua) ? "Windows" : /iphone|ipad|ios/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /mac os/i.test(ua) ? "macOS" : /linux/i.test(ua) ? "Linux" : "Other";
  return { device, browser, os };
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

type Props = Record<string, string | number | boolean | null>;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const numOrNull = (v: unknown) => v == null || isNum(v);

/**
 * The reports cast these values to numbers in SQL, so anything that is not the right type would
 * break a whole report for the site. Events the script itself sends are always well formed;
 * anything else carrying a system event name is dropped here.
 */
export function propsAreValid(type: string, name: string | null | undefined, pr: Props | undefined): boolean {
  const p = pr ?? {};
  if (type === "click") return isNum(p.x) && isNum(p.y) && isStr(p.sel) && (p.vw == null || isNum(p.vw)) && (p.txt == null || isStr(p.txt));
  if (type !== "event") return true;
  switch (name) {
    case "rage_click":
    case "dead_click":
      return isNum(p.x) && isNum(p.y) && isStr(p.sel);
    case "js_error":
      return isStr(p.msg) && (p.line == null || isNum(p.line));
    case "web_vitals":
      return ["lcp", "cls", "fcp", "inp", "ttfb"].every((k) => numOrNull(p[k]));
    case "form_start":
    case "form_submit":
    case "form_error":
      return (p.form == null || isStr(p.form)) && (p.field == null || isStr(p.field));
    case "form_field":
      return isStr(p.form) && isStr(p.field) && isNum(p.i) && isNum(p.ms) && isNum(p.fix) && isBool(p.blank) && isBool(p.err);
    case "call_click":
    case "whatsapp_click":
      return (p.num == null || (isStr(p.num) && p.num.length <= 20)) && (p.host == null || isStr(p.host));
    case "call":
      // Phone calls are recorded by the call-log webhook only, so a visitor's browser cannot make one up.
      return false;
    default:
      return true;
  }
}

const clean = (v: string | null | undefined, max: number) => (v ? v.replace(/\0/g, "").slice(0, max) : null);

async function collect(req: Request, res: Response) {
  const parsed = bodySchema.safeParse(typeof req.body === "string" ? safeJson(req.body) : req.body);
  if (!parsed.success) return void res.status(400).json({ error: { code: "BAD_EVENTS", message: "Those events could not be read." } });
  const property = await propertyOf(parsed.data.k);
  if (!property) return void res.status(404).json({ error: { code: "UNKNOWN_KEY", message: "This site key is not recognised." } });
  const ua = req.get("user-agent") ?? "";
  // Wrong site or a crawler: accepted quietly, so nobody can probe which keys exist.
  if (!originAllowed(req.get("origin"), property.domain) || BOT.test(ua)) return void res.status(204).end();

  const own = property.domain.replace(/:\d+$/, "");
  const rows: Prisma.SiteEventCreateManyInput[] = [];
  const identities: { visitorId: string; emailHash: string | null; phoneHash: string | null }[] = [];
  for (const e of parsed.data.e) {
    if (e.t === "identify") {
      const email = e.em && /^\S+@\S+\.\S+$/.test(e.em.trim()) ? sha256(normalizeEmail(e.em)) : null;
      const phone = e.ph ? phoneKey(e.ph) : null;
      if (email || phone) identities.push({ visitorId: e.v, emailHash: email, phoneHash: phone ? sha256(phone) : null });
      continue;
    }
    if (!propsAreValid(e.t, e.n, e.pr as Props | undefined)) continue;
    const referrerHost = hostOf(e.r, own);
    const clickIdType = e.ci ?? null;
    const agent = readAgent(ua, e.w);
    rows.push({
      propertyId: property.id,
      createdAt: new Date(Date.now() - (e.o ?? 0)),
      visitorId: e.v,
      sessionId: e.s,
      type: e.t,
      name: e.t === "event" ? clean(e.n, 80) : null,
      // Query strings are dropped: they often carry personal details.
      path: clean(e.p?.split("?")[0]?.split("#")[0], 300),
      title: clean(e.ti, 200),
      referrerHost,
      ...(e.t === "pageview" && (e.us || e.um || clickIdType || referrerHost !== null || e.r !== undefined)
        ? { channel: channelOf({ utmMedium: e.um, utmSource: e.us, clickIdType, referrerHost }) }
        : {}),
      utmSource: clean(e.us, 100),
      utmMedium: clean(e.um, 100),
      utmCampaign: clean(e.uc, 150),
      utmTerm: clean(e.ut, 150),
      utmContent: clean(e.ucn, 150),
      clickIdType,
      clickId: clean(e.cv, 200),
      device: agent.device,
      browser: agent.browser,
      os: agent.os,
      engagedMs: e.t === "leave" ? (e.ms ?? 0) : null,
      scrollPct: e.t === "leave" ? (e.sc ?? 0) : null,
      props: e.pr ? JSON.parse(JSON.stringify(e.pr).replace(/\\u0000/g, "")) : undefined,
    });
  }
  if (rows.length) await prisma.siteEvent.createMany({ data: rows });
  for (const i of identities) {
    const seen = await prisma.siteIdentity.findFirst({ where: { propertyId: property.id, visitorId: i.visitorId, emailHash: i.emailHash, phoneHash: i.phoneHash }, select: { id: true } });
    if (!seen) await prisma.siteIdentity.create({ data: { propertyId: property.id, ...i } });
  }
  if (!property.lastEventAt || Date.now() - property.lastEventAt.getTime() > 60_000) {
    property.lastEventAt = new Date();
    void prisma.siteProperty.update({ where: { id: property.id }, data: { lastEventAt: property.lastEventAt } }).catch(() => undefined);
  }
  res.status(204).end();
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const limiter = rateLimit({
  windowMs: 60_000,
  limit: 1500,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many events." } },
});

// ───────── Session replay ─────────

let recorderJs: string | null = null;
function recorderScript() {
  if (!recorderJs) {
    const main = createRequire(import.meta.url).resolve("@rrweb/record");
    recorderJs = readFileSync(path.join(path.dirname(main), "record.umd.min.cjs"), "utf8");
  }
  return recorderJs;
}

const replaySchema = z.object({
  k: z.string().min(10).max(80),
  s: id,
  v: id,
  e: z.array(z.object({ type: z.number().int().min(0).max(10), timestamp: z.number().int().positive() }).passthrough()).min(1).max(5000),
});
const MAX_CHUNKS_PER_VISIT = 400;
const MAX_CHUNKS_PER_SITE_DAY = 30_000;

async function collectReplay(req: Request, res: Response) {
  const parsed = replaySchema.safeParse(typeof req.body === "string" ? safeJson(req.body) : req.body);
  if (!parsed.success) return void res.status(400).json({ error: { code: "BAD_REPLAY", message: "That recording could not be read." } });
  const property = await propertyOf(parsed.data.k);
  if (!property) return void res.status(404).json({ error: { code: "UNKNOWN_KEY", message: "This site key is not recognised." } });
  if (!property.replayEnabled || !originAllowed(req.get("origin"), property.domain) || BOT.test(req.get("user-agent") ?? "")) return void res.status(204).end();
  const { s: sessionId, e: events } = parsed.data;
  const times = events.map((e) => e.timestamp);
  const firstAt = Math.min(...times);
  const lastAt = Math.max(...times);
  // A visit's clock should be about now; refuse recordings from the far past or future.
  if (Math.abs(Date.now() - lastAt) > 3_600_000 || lastAt - firstAt > 3_600_000) return void res.status(204).end();
  const have = await prisma.siteReplayChunk.count({ where: { propertyId: property.id, sessionId } });
  if (have >= MAX_CHUNKS_PER_VISIT) return void res.status(204).end();
  // The site key is public, so one site can only store so much a day, whoever is sending.
  if ((await prisma.siteReplayChunk.count({ where: { propertyId: property.id, createdAt: { gt: new Date(Date.now() - 86_400_000) } } })) >= MAX_CHUNKS_PER_SITE_DAY) return void res.status(204).end();
  await prisma.siteReplayChunk.create({
    data: { propertyId: property.id, sessionId, firstAt: BigInt(firstAt), lastAt: BigInt(lastAt), events: events.length, data: gzipSync(Buffer.from(JSON.stringify(events))) },
  });
  res.status(204).end();
}

/** Mounted before the app-wide CORS rule, since any website may call these. */
export function mountSiteCollector(app: express.Express) {
  app.options(["/api/collect", "/api/collect/config", "/api/collect/replay", "/api/collect/calls", "/api/a.js", "/api/r.js"], anyOrigin as RequestHandler);
  app.get("/api/r.js", anyOrigin, (_req, res) => {
    res.type("application/javascript").set("Cache-Control", "public, max-age=86400").send(recorderScript());
  });
  app.get("/api/collect/config", anyOrigin, limiter, async (req, res, next) => {
    try {
      const property = await propertyOf(String(req.query.k ?? ""));
      const on = !!property && property.replayEnabled && originAllowed(req.get("origin"), property.domain);
      res.set("Cache-Control", "no-store").json({ replay: on, pct: on ? property.replaySamplePct : 0 });
    } catch (err) {
      next(err);
    }
  });
  app.post("/api/collect/replay", anyOrigin, limiter, express.text({ type: "*/*", limit: "2mb" }), (req, res, next) => {
    collectReplay(req, res).catch(next);
  });
  app.get("/api/a.js", anyOrigin, (_req, res) => {
    res.type("application/javascript").set("Cache-Control", "public, max-age=600").send(TRACKER_JS);
  });
  // The script posts as text/plain so the browser skips the preflight request.
  app.post("/api/collect", anyOrigin, limiter, express.text({ type: "*/*", limit: "64kb" }), (req, res, next) => {
    collect(req, res).catch(next);
  });
}
