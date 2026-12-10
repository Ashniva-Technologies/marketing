import type { Request } from "express";
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  BURST_PAGEVIEWS_PER_MIN,
  clientIp,
  dailyHash,
  ipIn,
  isBotAgent,
  isBurst,
  isSpamReferrer,
  localDay,
  memoryBurstStore,
  plainIp,
  redisBurstStore,
  resetBursts,
  screenBatch,
  setBurstStore,
} from "./site-filter";

// Unit tests have no Redis: count in memory (the Redis store itself is tested with a stand-in below and for real in
// test/integration/site-server-side.int.test.ts).
const memory = memoryBurstStore();
beforeAll(() => setBurstStore(memory));

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

function req(opts: { remote: string; xff?: string; site?: string; proxy?: string }): Request {
  const headers: Record<string, string | undefined> = { "x-forwarded-for": opts.xff, "sec-fetch-site": opts.site, "x-ashniva-proxy": opts.proxy };
  return { socket: { remoteAddress: opts.remote }, get: (h: string) => headers[h.toLowerCase()] } as unknown as Request;
}

describe("bot agents", () => {
  it("knows crawlers, tools and automated browsers, and leaves real browsers alone", () => {
    for (const ua of ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "curl/8.1", "python-requests/2.31", "Mozilla/5.0 HeadlessChrome/120.0", "", "  ", "Mozilla/5.0 (compatible; AhrefsBot/7.0)", "GPTBot/1.0"]) {
      expect(isBotAgent(ua), ua).toBe(true);
    }
    for (const ua of [CHROME, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1", "Mozilla/5.0 (Linux; Android 13; CUBOT X50) Chrome/120 Mobile Safari/537.36"]) {
      expect(isBotAgent(ua), ua).toBe(false);
    }
  });
});

describe("referrer spam", () => {
  it("matches the list, subdomains and the site's own additions", () => {
    expect(isSpamReferrer("https://semalt.com/page")).toBe(true);
    expect(isSpamReferrer("http://www.sub.darodar.com/")).toBe(true);
    expect(isSpamReferrer("https://google.com/")).toBe(false);
    expect(isSpamReferrer("https://notsemalt.com/")).toBe(false);
    expect(isSpamReferrer("https://junk.example/x", ["junk.example"])).toBe(true);
    expect(isSpamReferrer("")).toBe(false);
    expect(isSpamReferrer("not a url at all")).toBe(false);
  });
});

describe("IP rules", () => {
  it("matches addresses, ranges and IPv4-mapped IPv6, and ignores the old cloudflare keyword", () => {
    expect(plainIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(plainIp("nope")).toBeNull();
    expect(ipIn("203.0.113.9", ["203.0.113.0/24"])).toBe(true);
    expect(ipIn("203.0.114.9", ["203.0.113.0/24"])).toBe(false);
    expect(ipIn("2001:db8::1", ["2001:db8::/32"])).toBe(true);
    // Any Cloudflare customer's Worker sends from Cloudflare's ranges, so they prove nothing.
    expect(ipIn("104.16.1.1", ["cloudflare"])).toBe(false);
    expect(ipIn("203.0.113.9", ["cloudflare", "203.0.113.9"])).toBe(true);
    expect(ipIn(null, ["0.0.0.0/0"])).toBe(false);
    expect(ipIn("1.2.3.4", ["garbage"])).toBe(false);
  });
});

describe("the visitor's IP address (TRUST_PROXY is 1 in tests)", () => {
  it("never believes X-Forwarded-For beyond the app's own proxy", () => {
    // Load balancer at 10.0.0.1 appended the caller 198.51.100.7; the caller claimed to be 1.1.1.1.
    expect(clientIp(req({ remote: "10.0.0.1", xff: "1.1.1.1, 198.51.100.7" }), [])).toBe("198.51.100.7");
  });

  it("follows the site's own trusted proxy one hop further", () => {
    const r = req({ remote: "10.0.0.1", xff: "203.0.113.50, 198.51.100.7", site: "same-origin" });
    expect(clientIp(r, ["198.51.100.0/24"])).toBe("203.0.113.50");
    // Same request through a proxy nobody listed: the address is the proxy's, so it is unknown.
    expect(clientIp(r, [])).toBeNull();
    expect(clientIp(r, ["192.0.2.1"])).toBeNull();
  });

  it("believes the site's proxy when it sends the proxy secret, from any address", () => {
    const hash = createHash("sha256").update("px_right-secret").digest("hex");
    const through = (proxy?: string) => req({ remote: "10.0.0.1", xff: "203.0.113.50, 104.16.1.1", site: "same-origin", proxy });
    expect(clientIp(through("px_right-secret"), [], hash)).toBe("203.0.113.50");
    // A wrong or missing secret (another Cloudflare Worker, or anyone): the address is unknown, not believed.
    expect(clientIp(through("px_wrong-secret"), [], hash)).toBeNull();
    expect(clientIp(through(), [], hash)).toBeNull();
    expect(clientIp(through("px_right-secret"), [], null)).toBeNull();
    // Only one hop: a visitor can't add forged addresses in front of the proxy's.
    expect(clientIp(req({ remote: "10.0.0.1", xff: "6.6.6.6, 203.0.113.50, 104.16.1.1", proxy: "px_right-secret" }), [], hash)).toBe("203.0.113.50");
    // Listed addresses still work alongside.
    expect(clientIp(through(), ["104.16.0.0/13"], hash)).toBe("203.0.113.50");
  });

  it("keeps a forged hop out even through a trusted proxy chain", () => {
    // visitor forged "6.6.6.6"; the trusted proxy appended the real 203.0.113.50
    expect(clientIp(req({ remote: "10.0.0.1", xff: "6.6.6.6, 203.0.113.50, 198.51.100.7" }), ["198.51.100.7"])).toBe("203.0.113.50");
  });
});

describe("screening a batch", () => {
  const base = { propertyId: "p1", ua: CHROME, ip: "203.0.113.5", excludedIps: [] as string[], excludedReferrers: [] as string[] };
  const pv = (s: string, extra: object = {}) => ({ t: "pageview", s, ...extra });

  it("keeps ordinary visits", async () => {
    expect(await screenBatch({ ...base, events: [pv("s1", { r: "https://google.com/" }), { t: "leave", s: "s1", ms: 5000 }] })).toBeNull();
  });

  it("names the reason", async () => {
    expect(await screenBatch({ ...base, excludedIps: ["203.0.113.0/24"], events: [pv("s1")] })).toBe("excluded");
    expect(await screenBatch({ ...base, ua: "curl/8", events: [pv("s1")] })).toBe("bots");
    expect(await screenBatch({ ...base, events: [pv("s1", { bf: 1 })] })).toBe("bots");
    expect(await screenBatch({ ...base, events: [pv("s1", { r: "https://buttons-for-website.com" })] })).toBe("spam");
    expect(await screenBatch({ ...base, excludedReferrers: ["rival.com"], events: [pv("s1", { r: "https://rival.com/x" })] })).toBe("spam");
    // Opened and left within 0.3 s with nothing in between.
    expect(await screenBatch({ ...base, events: [pv("s1"), { t: "leave", s: "s1", ms: 40 }] })).toBe("bots");
    expect(await screenBatch({ ...base, events: [pv("s1"), { t: "click", s: "s1" }, { t: "leave", s: "s1", ms: 40 }] })).toBeNull();
  });

  it("stops a burst from one address and browser, per site", async () => {
    resetBursts();
    memory.clear();
    const now = Date.now();
    expect(await isBurst("p2", "203.0.113.9", CHROME, BURST_PAGEVIEWS_PER_MIN, now)).toBe(false);
    expect(await isBurst("p2", "203.0.113.9", CHROME, 1, now + 1000)).toBe(true);
    expect(await isBurst("p2", "203.0.113.10", CHROME, 1, now + 1000)).toBe(false);
    expect(await isBurst("p3", "203.0.113.9", CHROME, 1, now + 1000)).toBe(false);
    // Still blocked after the minute, free again after ten.
    expect(await isBurst("p2", "203.0.113.9", CHROME, 1, now + 120_000)).toBe(true);
    expect(await isBurst("p2", "203.0.113.9", CHROME, 1, now + 11 * 60_000)).toBe(false);
  });

  it("counts in Redis, and in memory while Redis is down or failing", async () => {
    const calls: unknown[][] = [];
    const ok = { status: "ready", eval: async (...args: unknown[]) => (calls.push(args), 1) };
    const fallback = memoryBurstStore();
    const shared = redisBurstStore(ok as never, fallback);
    expect(await shared.hit("k".repeat(64), 5, Date.now())).toBe(true);
    // One atomic script with the count and block keys (a prefix of the keyed hash, never an address).
    expect(calls[0]!.slice(1)).toEqual([2, `site:burst:${"k".repeat(40)}:n`, `site:burst:${"k".repeat(40)}:b`, 5, BURST_PAGEVIEWS_PER_MIN, 60_000, 600_000]);

    const failing = redisBurstStore({ status: "ready", eval: async () => { throw new Error("timeout"); } } as never, fallback);
    expect(await failing.hit("k2", BURST_PAGEVIEWS_PER_MIN + 1, Date.now())).toBe(true);
    let called = false;
    const down = redisBurstStore({ status: "reconnecting", eval: async () => { called = true; return 0; } } as never, fallback);
    expect(await down.hit("k2", 1, Date.now())).toBe(true);
    expect(called).toBe(false);
  });

  it("counts filtered visits on the workspace's own day", () => {
    // 20:00 UTC on 1 March is already 2 March in India.
    const t = Date.parse("2026-03-01T20:00:00Z");
    expect(localDay("Asia/Kolkata", t)).toBe("2026-03-02");
    expect(localDay("America/New_York", t)).toBe("2026-03-01");
    expect(localDay("Not/AZone", t)).toBe("2026-03-01");
  });

  it("hashes addresses with a salt, never keeps them", () => {
    expect(dailyHash("p", "203.0.113.9")).toMatch(/^[0-9a-f]{64}$/);
    expect(dailyHash("p", "203.0.113.9")).not.toContain("203");
  });
});

