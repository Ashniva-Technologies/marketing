/**
 * Where a tracked website sends what its visitors do. Public: the page's key says which
 * property an event belongs to, and the browser's Origin must match that property's site.
 */
import { sha256 } from "@ashniva/core";
import { prisma, type Prisma, type SiteProperty } from "@ashniva/db";
import { channelOf, EXPERIMENT_TAG, hostInDomains } from "@ashniva/shared";
import cors from "cors";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { gzipSync } from "node:zlib";
import express, { type Request, type RequestHandler, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { issueLinker, verifyLinker } from "../lib/site-linker"; // Cross-domain tracking
import { TRACKER_JS, trackerWithInlineConfig } from "../lib/site-tracker";
import { forwardBrowserConversions, identityHashes, screenCollect } from "../lib/site-server-side"; // Server-side tracking
import { activeExperiments } from "./site-experiments.routes"; // A/B tests
import { landingOriginAllowed } from "../lib/landing"; // Landing pages: events from our hosted pages and custom domains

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
  // Server-side tracking: automation hints, the pixel's event id, Meta's browser cookies
  bf: z.number().int().min(0).max(255).optional(),
  eid: z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/).optional().nullable(),
  fbp: text(120),
  fbc: text(300),
  // Cross-domain tracking: the linker this page was opened with, until the script knows whether it checked out
  lk: z.string().max(120).optional().nullable(),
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

/** Hosts a property accepts events from: its own site, its subdomains, its linked domains (cross-domain tracking) and localhost for testing. */
export function originAllowed(origin: string | undefined, domain: string, linked: readonly string[] = []): boolean {
  if (!origin) return true;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  const bare = domain.replace(/:\d+$/, "");
  return host === bare || host.endsWith(`.${bare}`) || host === "localhost" || host === "127.0.0.1" || hostInDomains(host, linked);
}

export function readAgent(ua: string, width?: number) {
  const device = /ipad|tablet|(android(?!.*mobile))/i.test(ua) ? "tablet" : /mobi|iphone|android/i.test(ua) ? "mobile" : width && width < 600 ? "mobile" : "desktop";
  const browser = /edg\//i.test(ua) ? "Edge" : /opr\/|opera/i.test(ua) ? "Opera" : /chrome|crios/i.test(ua) ? "Chrome" : /firefox|fxios/i.test(ua) ? "Firefox" : /safari/i.test(ua) ? "Safari" : "Other";
  const os = /windows/i.test(ua) ? "Windows" : /iphone|ipad|ios/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /mac os/i.test(ua) ? "macOS" : /linux/i.test(ua) ? "Linux" : "Other";
  return { device, browser, os };
}

// Cross-domain tracking: a visit from one of the site's linked domains is the same site, not a referral.
const hostOf = (url: string | null | undefined, own: string, linked: readonly string[] = []) => {
  if (!url) return null;
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return h === own || h.endsWith(`.${own}`) || hostInDomains(h, linked) ? null : h.slice(0, 100);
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
  // ── A/B tests: the script tags page views and goals with "<experimentId>:<variant>" ──
  if (p.exp != null && !(isStr(p.exp) && EXPERIMENT_TAG.test(p.exp))) return false;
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
    case "ab_view":
      // A/B tests: the page view went out before the script knew the page was under test; this carries its tag.
      return isStr(p.exp);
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
  // Landing pages: the site's hosted landing pages (our pages host or a verified custom domain) count as the site.
  if (!originAllowed(req.get("origin"), property.domain, property.linkedDomains) && !(await landingOriginAllowed(req.get("origin"), property))) return void res.status(204).end();
  // Server-side tracking: first-party visitor cookie; bots, spam and excluded visitors are counted and left out.
  const screen = await screenCollect(req, property, parsed.data.e);
  if (screen.drop) return void res.status(204).end();

  continueLinkedVisits(req, property, parsed.data.e); // Cross-domain tracking
  const own = property.domain.replace(/:\d+$/, "");
  const rows: Prisma.SiteEventCreateManyInput[] = [];
  const identities: ({ visitorId: string } & ReturnType<typeof identityHashes>)[] = [];
  for (const e of parsed.data.e) {
    if (e.t === "identify") {
      const hashes = identityHashes(e.em, e.ph, screen.zone); // Server-side tracking: also the phone in Meta's format
      if (hashes.emailHash || hashes.phoneHash) identities.push({ visitorId: e.v, ...hashes });
      continue;
    }
    if (!propsAreValid(e.t, e.n, e.pr as Props | undefined)) continue;
    const referrerHost = hostOf(e.r, own, property.linkedDomains);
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
    const seen = await prisma.siteIdentity.findFirst({ where: { propertyId: property.id, ...i }, select: { id: true } });
    if (!seen) await prisma.siteIdentity.create({ data: { propertyId: property.id, ...i } });
  }
  await forwardBrowserConversions(req, property, parsed.data.e, screen.ip); // Server-side tracking: website events to Meta
  if (!property.lastEventAt || Date.now() - property.lastEventAt.getTime() > 60_000) {
    property.lastEventAt = new Date();
    void prisma.siteProperty.update({ where: { id: property.id }, data: { lastEventAt: property.lastEventAt } }).catch(() => undefined);
  }
  res.status(204).end();
}

// ───────── Cross-domain tracking ─────────

/** A linker is only taken up on a page of the site itself or one of its linked domains (not localhost, not a missing Origin). */
function linkerOriginOk(origin: string | undefined, property: SiteProperty) {
  if (!origin) return false;
  try {
    const host = new URL(origin).hostname.toLowerCase().replace(/^www\./, "");
    return hostInDomains(host, [property.domain, ...property.linkedDomains]);
  } catch {
    return false;
  }
}

/**
 * Events from a page opened through a linked-domain link carry the linker (lk) until the script has heard back
 * from collect/config. When it checks out (signature, age, and the page is on the site or a linked domain) they
 * are moved to the visitor and visit it was issued for, and the page view is not a new visit (no source of its
 * own). Otherwise they stay with the fresh visitor the page started.
 */
function continueLinkedVisits(req: Request, property: SiteProperty, events: z.infer<typeof eventSchema>[]) {
  const checked = new Map<string, ReturnType<typeof verifyLinker>>();
  const originOk = linkerOriginOk(req.get("origin"), property);
  for (const e of events) {
    if (!e.lk) continue;
    if (!checked.has(e.lk)) checked.set(e.lk, originOk ? verifyLinker(property.id, e.lk) : null);
    const ids = checked.get(e.lk);
    if (ids) {
      e.v = ids.visitorId;
      e.s = ids.sessionId;
      if (e.t === "pageview") e.r = e.us = e.um = e.uc = e.ut = e.ucn = e.ci = e.cv = undefined;
    }
    delete e.lk;
  }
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
  if (!property.replayEnabled || !originAllowed(req.get("origin"), property.domain, property.linkedDomains) || BOT.test(req.get("user-agent") ?? "")) return void res.status(204).end();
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
      // ── Landing pages: a page we host for the site is the site too ──
      const own = !!property && (originAllowed(req.get("origin"), property.domain, property.linkedDomains) || (await landingOriginAllowed(req.get("origin"), property)));
      const on = !!property && property.replayEnabled && own;
      // Cross-domain tracking: the hosts the script carries the visitor to (the site's own domain and its linked domains).
      const ld = property && property.linkedDomains.length && originAllowed(req.get("origin"), property.domain, property.linkedDomains) ? [property.domain.replace(/:\d+$/, ""), ...property.linkedDomains] : [];
      // ── A/B tests: the running tests the script applies (content changes and same-site redirects only) ──
      const x = property && own ? await activeExperiments(property.id) : [];
      // Cross-domain tracking: lv says whether the linker this page was opened with checked out (sent only when asked);
      // lt is a signed linker for this visitor and visit (the linked one when lv is set), for links to linked domains.
      const q = (name: string) => (typeof req.query[name] === "string" ? (req.query[name] as string) : "");
      const asked = !!property && q("lk") !== "";
      const lv = asked && linkerOriginOk(req.get("origin"), property) ? verifyLinker(property.id, q("lk")) : null;
      const lt = property && ld.length ? issueLinker(property.id, lv?.visitorId ?? q("v"), lv?.sessionId ?? q("s")) : null;
      // Partial form capture (pc) and Google Consent Mode (cm) settings, for the site's own pages only.
      const privacy = property && own ? { pc: property.partialCapture, cm: property.consentMode } : { pc: "off", cm: "off" };
      res.set("Cache-Control", "no-store").json({ replay: on, pct: on ? property.replaySamplePct : 0, ld, x, ...privacy, ...(lt ? { lt } : {}), ...(asked ? { lv: lv ? { v: lv.visitorId, s: lv.sessionId } : null } : {}) });
    } catch (err) {
      next(err);
    }
  });
  app.post("/api/collect/replay", anyOrigin, limiter, express.text({ type: "*/*", limit: "2mb" }), (req, res, next) => {
    collectReplay(req, res).catch(next);
  });
  // a.js?k=<site key> carries the site's running A/B tests inline, so a first visit can apply its variant before the
  // page shows (cached for a minute, with an ETag). Plain a.js (older snippets) stays the same script for every site.
  app.get("/api/a.js", anyOrigin, async (req, res, next) => {
    try {
      const k = typeof req.query.k === "string" && req.query.k.length <= 80 ? req.query.k : "";
      const property = k ? await propertyOf(k) : null;
      if (!property) return void res.type("application/javascript").set("Cache-Control", `public, max-age=${k ? 60 : 600}`).send(TRACKER_JS);
      // Inline: A/B tests, and (partial form capture / Google Consent Mode) settings so the first page view knows them.
      const body = trackerWithInlineConfig({ k, x: await activeExperiments(property.id), pc: property.partialCapture, cm: property.consentMode });
      res.type("application/javascript").set("Cache-Control", "public, max-age=60").set("ETag", `"${sha256(body).slice(0, 32)}"`).send(body);
    } catch (err) {
      next(err);
    }
  });
  // The script posts as text/plain so the browser skips the preflight request.
  app.post("/api/collect", anyOrigin, limiter, express.text({ type: "*/*", limit: "64kb" }), (req, res, next) => {
    collect(req, res).catch(next);
  });
}
