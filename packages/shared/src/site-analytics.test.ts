import { describe, expect, it } from "vitest";
import { channelOf, createSitePropertySchema, normalizeEmail, phoneKey } from "./site-analytics";

describe("channelOf", () => {
  it("treats click ids and paid mediums as paid ads", () => {
    expect(channelOf({ clickIdType: "gclid" })).toBe("paid");
    expect(channelOf({ utmMedium: "CPC", utmSource: "google" })).toBe("paid");
    expect(channelOf({ utmMedium: "paid_social", referrerHost: "facebook.com" })).toBe("paid");
  });
  it("reads search engines, social sites and email from where the visit came from", () => {
    expect(channelOf({ referrerHost: "www.google.com" })).toBe("organic");
    expect(channelOf({ referrerHost: "l.facebook.com" })).toBe("social");
    expect(channelOf({ referrerHost: "t.co" })).toBe("social");
    expect(channelOf({ utmMedium: "email" })).toBe("email");
    expect(channelOf({ referrerHost: "some-blog.in" })).toBe("referral");
  });
  it("is direct when nothing says otherwise", () => {
    expect(channelOf({})).toBe("direct");
    expect(channelOf({ utmSource: "partner" })).toBe("referral");
  });
});

describe("matching a person", () => {
  it("lowercases emails and keeps the last ten digits of a phone", () => {
    expect(normalizeEmail("  Rahul@Example.COM ")).toBe("rahul@example.com");
    expect(phoneKey("+91 98765-43210")).toBe("9876543210");
    expect(phoneKey("098765 43210")).toBe("9876543210");
    expect(phoneKey("12")).toBeNull();
  });
});

describe("createSitePropertySchema", () => {
  it("reduces an address to its host", () => {
    expect(createSitePropertySchema.parse({ name: "Acme", domain: "HTTPS://www.Acme.com/pricing?x=1" }).domain).toBe("acme.com");
  });
  it("refuses things that are not websites", () => {
    expect(createSitePropertySchema.safeParse({ name: "Acme", domain: "hello world" }).success).toBe(false);
    expect(createSitePropertySchema.safeParse({ name: "A", domain: "acme.com" }).success).toBe(false);
  });
});

import { vitalRating } from "./site-analytics";

describe("vitalRating", () => {
  it("follows the web's good, needs work and poor limits", () => {
    expect(vitalRating("lcp", 2000)).toBe("good");
    expect(vitalRating("lcp", 3000)).toBe("improve");
    expect(vitalRating("lcp", 5000)).toBe("poor");
    expect(vitalRating("cls", 0.05)).toBe("good");
    expect(vitalRating("inp", 600)).toBe("poor");
    expect(vitalRating("ttfb", null)).toBe("none");
  });
});

import { scoreIntent } from "./site-analytics";

describe("scoreIntent", () => {
  const view = (path: string, sessionId: string) => ({ type: "pageview" as const, path, engagedSec: null, scrollPct: null, sessionId });
  const leave = (path: string, sessionId: string, engagedSec: number, scrollPct: number) => ({ type: "leave" as const, path, engagedSec, scrollPct, sessionId });

  it("calls a one-page, ten-second visit cold", () => {
    expect(scoreIntent([view("/", "a"), leave("/", "a", 10, 20)])).toMatchObject({ score: 0, level: "cold", reasons: [] });
  });
  it("calls a returning visitor who read the pricing page hot", () => {
    const r = scoreIntent([view("/", "a"), view("/pricing", "a"), leave("/pricing", "a", 200, 90), view("/", "b"), view("/contact", "b"), view("/about", "c"), leave("/about", "c", 120, 10)]);
    expect(r.level).toBe("hot");
    expect(r.reasons).toEqual(expect.arrayContaining(["Visited 3 times", "Viewed /pricing and /contact", "Read a page to the bottom"]));
  });
  it("never goes above 100", () => {
    const many = ["/a", "/pricing", "/c", "/d"].flatMap((p, i) => [view(p, `s${i}`), leave(p, `s${i}`, 400, 100)]);
    expect(scoreIntent(many).score).toBeLessThanOrEqual(100);
  });
});

describe("adPageMatch", () => {
  it("scores how much of the ad shows up in the page title", async () => {
    const { adPageMatch } = await import("./site-analytics");
    expect(adPageMatch("Free Diwali discount on gold rings", "Gold rings - Diwali discount")?.score).toBe(100);
    expect(adPageMatch("Diwali discount gold rings", "Gold rings")?.score).toBe(50);
    expect(adPageMatch("Cheap flights to Goa", "Wedding photography packages")?.score).toBe(0);
    expect(adPageMatch("", "Home")).toBeNull();
  });
});
