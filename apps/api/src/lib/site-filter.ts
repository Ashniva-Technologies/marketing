/**
 * Keeps bots, crawlers, referrer spam and a site's own excluded visitors out of site analytics, and works out the
 * visitor's real IP address when a site proxies the collector through its own domain. IP addresses are only ever
 * held in memory, as keyed hashes that change every day; the database only gets per-day counts of what was left out.
 */
import { prisma } from "@ashniva/db";
import { createHmac } from "node:crypto";
import { BlockList, isIP } from "node:net";
import type { Request } from "express";
import { config } from "../config";

/** Crawlers, monitors, HTTP libraries and automated browsers. */
export const BOT_UA =
  /bot[/;)-]|\bbot\b|crawl|spider|slurp|headless|lighthouse|pagespeed|pingdom|monitor|uptime|statuscake|site24x7|gtmetrix|curl|wget|python-|httpx|aiohttp|scrapy|java\/|okhttp|go-http-client|libwww|node-fetch|axios|undici|phantomjs|selenium|puppeteer|playwright|cypress|facebookexternalhit|preview|semrush|ahrefs|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|yandexbot|baiduspider|applebot|duckduckbot|ia_archiver|archive\.org|zgrab|masscan|nmap|nikto|datadog|newrelic/i;

export const isBotAgent = (ua: string) => !ua.trim() || BOT_UA.test(ua);

/** Well-known referrer spam. Matched against the host and its subdomains. */
export const SPAM_REFERRERS = [
  "semalt.com",
  "buttons-for-website.com",
  "buttons-for-your-website.com",
  "darodar.com",
  "best-seo-offer.com",
  "best-seo-solution.com",
  "ilovevitaly.com",
  "priceg.com",
  "hulfingtonpost.com",
  "econom.co",
  "7makemoneyonline.com",
  "trafficmonetize.com",
  "free-share-buttons.com",
  "social-buttons.com",
  "get-free-traffic-now.com",
  "floating-share-buttons.com",
  "simple-share-buttons.com",
  "success-seo.com",
  "video--production.com",
  "rank-checker.online",
  "seo-platform.com",
  "website-analyzer.info",
  "blackhatworth.com",
  "100dollars-seo.com",
  "event-tracking.com",
  "o-o-6-o-o.com",
  "humanorightswatch.org",
  "4webmasters.org",
  "traffic2money.com",
  "cenoval.ru",
];

const hostMatches = (host: string, list: readonly string[]) => list.some((d) => host === d || host.endsWith(`.${d}`));

export function isSpamReferrer(referrer: string | null | undefined, custom: readonly string[] = []): boolean {
  if (!referrer) return false;
  let host: string;
  try {
    host = new URL(referrer.includes("://") ? referrer : `https://${referrer}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  return hostMatches(host, SPAM_REFERRERS) || hostMatches(host, custom);
}

/** Cloudflare's published ranges (cloudflare.com/ips), for sites that proxy through a Cloudflare Worker. */
const CLOUDFLARE = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
  "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];

/** "::ffff:1.2.3.4" → "1.2.3.4"; anything that is not an IP address → null. */
export function plainIp(v: string | null | undefined): string | null {
  const s = (v ?? "").trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, "");
  return isIP(s) ? s : null;
}

const lists = new Map<string, BlockList>();
/** A matcher for IP addresses and CIDR ranges (and "cloudflare"). Throws on a malformed rule. */
export function ipMatcher(rules: readonly string[]): BlockList {
  const key = rules.join(",");
  const hit = lists.get(key);
  if (hit) return hit;
  const list = new BlockList();
  for (const raw of rules.flatMap((r) => (r === "cloudflare" ? CLOUDFLARE : [r]))) {
    const [addr, prefix] = raw.split("/");
    const ip = plainIp(addr);
    if (!ip) throw new Error(`Not an IP address: ${raw}`);
    const type = isIP(ip) === 6 ? "ipv6" : "ipv4";
    if (prefix === undefined) list.addAddress(ip, type);
    else list.addSubnet(ip, Number(prefix), type);
  }
  if (lists.size > 500) lists.clear();
  lists.set(key, list);
  return list;
}

export function ipIn(ip: string | null, rules: readonly string[]): boolean {
  if (!ip || !rules.length) return false;
  try {
    return ipMatcher(rules).check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
  } catch {
    return false;
  }
}

/** The browser asked from the same origin: the request came through the site's own proxy (first-party mode). */
export const isFirstParty = (req: Request) => req.get("sec-fetch-site") === "same-origin";

/**
 * The visitor's IP address. The app trusts TRUST_PROXY hops (its own load balancer) for req.ip. When that address
 * is one of the site's own trusted proxies, the next address in X-Forwarded-For (the one that proxy saw) is used,
 * hop by hop. A forwarded address from anyone else is never believed. In first-party mode with no trusted proxy
 * the address is the proxy's, not the visitor's, so it is reported as unknown (null).
 */
export function clientIp(req: Request, trustedProxies: readonly string[]): string | null {
  const forwarded = (req.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  // Nearest first: the socket's peer, then X-Forwarded-For from right to left.
  const chain = [req.socket.remoteAddress ?? "", ...forwarded.reverse()];
  let i = Math.min(Math.max(config().TRUST_PROXY, 0), chain.length - 1);
  let ip = plainIp(chain[i]);
  let viaSiteProxy = false;
  while (ip && i + 1 < chain.length && ipIn(ip, trustedProxies)) {
    viaSiteProxy = true;
    i++;
    ip = plainIp(chain[i]);
  }
  if (!viaSiteProxy && isFirstParty(req)) return null;
  return ip;
}

const dayOf = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
/** A salt that changes every UTC day, so a keyed hash of an IP address cannot be followed from one day to the next. */
export function dailyHash(...parts: string[]) {
  const salt = createHmac("sha256", config().JWT_ACCESS_SECRET).update(`site-daily-salt:${dayOf()}`).digest();
  return createHmac("sha256", salt).update(parts.join("|")).digest("hex");
}

// ───────── Burst heuristic ─────────

/** More pageviews than this in a minute, from one IP address and browser on one site, is a script, not a person. */
export const BURST_PAGEVIEWS_PER_MIN = 120;
const BURST_BLOCK_MS = 10 * 60_000;
const bursts = new Map<string, { start: number; count: number; blockedUntil: number }>();

/** Counts the pageviews and says whether this IP and browser is sending too many. Nothing is stored. */
export function isBurst(propertyId: string, ip: string, ua: string, pageviews: number, now = Date.now()): boolean {
  const key = dailyHash(propertyId, ip, ua);
  let b = bursts.get(key);
  if (!b) {
    if (bursts.size > 50_000) bursts.clear();
    b = { start: now, count: 0, blockedUntil: 0 };
    bursts.set(key, b);
  } else if (now - b.start > 60_000) {
    b.start = now;
    b.count = 0;
  }
  b.count += pageviews;
  if (b.count > BURST_PAGEVIEWS_PER_MIN) b.blockedUntil = now + BURST_BLOCK_MS;
  return b.blockedUntil > now;
}

/** For tests. */
export function resetBursts() {
  bursts.clear();
}

// ───────── Screening a batch ─────────

export type FilterReason = "bots" | "spam" | "excluded";

export interface ScreenEvent {
  t: string;
  s: string;
  r?: string | null;
  ms?: number;
  /** Automation hints the script reports: 1 navigator.webdriver, 2 PhantomJS/Nightmare/automation globals */
  bf?: number;
}

/**
 * Why a batch should be left out, or null to keep it. In order: the team's own excluded IPs, a known bot or
 * automated browser, referrer spam, a burst from one IP and browser, and a visit that both opened and left a page
 * in under 0.3 seconds with nothing in between.
 */
export function screenBatch(opts: {
  propertyId: string;
  ua: string;
  ip: string | null;
  excludedIps: readonly string[];
  excludedReferrers: readonly string[];
  events: readonly ScreenEvent[];
}): FilterReason | null {
  const { events } = opts;
  if (ipIn(opts.ip, opts.excludedIps)) return "excluded";
  if (isBotAgent(opts.ua) || events.some((e) => (e.bf ?? 0) > 0)) return "bots";
  if (events.some((e) => isSpamReferrer(e.r, opts.excludedReferrers))) return "spam";
  const pageviews = events.filter((e) => e.t === "pageview").length;
  if (opts.ip && pageviews && isBurst(opts.propertyId, opts.ip, opts.ua, pageviews)) return "bots";
  for (const e of events) {
    if (e.t !== "pageview") continue;
    const same = events.filter((x) => x.s === e.s);
    const leave = same.find((x) => x.t === "leave");
    if (leave && (leave.ms ?? 0) < 300 && same.length === 2) return "bots";
  }
  return null;
}

/** Adds to the site's count of filtered visits for today (UTC). One visit is one pageview left out. */
export async function countFiltered(propertyId: string, reason: FilterReason, visits: number) {
  if (visits <= 0) return;
  const day = new Date(`${dayOf()}T00:00:00Z`);
  await prisma.siteFilteredDay.upsert({
    where: { propertyId_day: { propertyId, day } },
    create: { propertyId, day, [reason]: visits },
    update: { [reason]: { increment: visits } },
  });
}
