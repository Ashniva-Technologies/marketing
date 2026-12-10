import { describe, expect, it } from "vitest";
import { ATTRIBUTION_MODELS, hostInDomains, siteLinkedDomainsSchema, touchCredits, touchPath, touchSourceLabel } from "./multi-touch";

const DAY = 86_400_000;
const at = (daysBefore: number, direct = false) => ({ at: 100 * DAY - daysBefore * DAY, direct });
const lead = 100 * DAY;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("touchCredits", () => {
  const three = [at(10), at(5), at(0)];

  it("gives nothing when there are no touches, and every model adds up to one lead", () => {
    for (const m of ATTRIBUTION_MODELS) {
      expect(touchCredits([], m, lead)).toEqual([]);
      expect(sum(touchCredits(three, m, lead))).toBeCloseTo(1, 10);
      expect(touchCredits([at(3)], m, lead)).toEqual([1]);
    }
  });

  it("first and last touch give everything to one end", () => {
    expect(touchCredits(three, "first", lead)).toEqual([1, 0, 0]);
    expect(touchCredits(three, "last", lead)).toEqual([0, 0, 1]);
  });

  it("linear shares equally", () => {
    for (const c of touchCredits([...three, at(0)], "linear", lead)) expect(c).toBeCloseTo(0.25);
  });

  it("time decay halves the weight every 7 days", () => {
    const [old, recent] = touchCredits([at(7), at(0)], "time_decay", lead);
    expect(recent! / old!).toBeCloseTo(2);
    expect(old).toBeCloseTo(1 / 3);
    const [a, b] = touchCredits([at(14), at(0)], "time_decay", lead);
    expect(b! / a!).toBeCloseTo(4);
  });

  it("position based is 40/20/40, half and half for two, and splits the middle", () => {
    expect(touchCredits([at(2), at(1)], "position", lead)).toEqual([0.5, 0.5]);
    expect(touchCredits(three, "position", lead)).toEqual([0.4, 0.2, 0.4]);
    const five = touchCredits([at(4), at(3), at(2), at(1), at(0)], "position", lead);
    expect(five[0]).toBe(0.4);
    expect(five[4]).toBe(0.4);
    for (const c of five.slice(1, 4)) expect(c).toBeCloseTo(0.2 / 3);
  });

  it("last non-direct skips direct visits, unless every visit was direct", () => {
    expect(touchCredits([at(5), at(2), at(1, true), at(0, true)], "last_non_direct", lead)).toEqual([0, 1, 0, 0]);
    expect(touchCredits([at(1, true), at(0, true)], "last_non_direct", lead)).toEqual([0, 1]);
    expect(touchCredits([at(1, true), at(0)], "last_non_direct", lead)).toEqual([0, 1]);
  });
});

describe("touch labels and paths", () => {
  it("names a visit's source plainly", () => {
    expect(touchSourceLabel({ channel: "paid", clickIdType: "gclid", source: "x" })).toBe("Google ads");
    expect(touchSourceLabel({ channel: "paid", source: "facebook" })).toBe("Facebook ads");
    expect(touchSourceLabel({ channel: "paid" })).toBe("Paid ads");
    expect(touchSourceLabel({ channel: "social", referrerHost: "l.instagram.com" })).toBe("Instagram");
    expect(touchSourceLabel({ channel: "organic", referrerHost: "google.co.in" })).toBe("Google search");
    expect(touchSourceLabel({ channel: "referral", referrerHost: "blog.partner.co.uk" })).toBe("partner.co.uk");
    expect(touchSourceLabel({ channel: "direct" })).toBe("Direct");
    expect(touchSourceLabel({ channel: null })).toBe("Direct");
  });

  it("folds repeats in a row and shortens long paths", () => {
    expect(touchPath(["Google ads", "Google ads", "Instagram", "Direct", "Direct"])).toEqual(["Google ads", "Instagram", "Direct"]);
    expect(touchPath(["a", "b", "c", "d", "e", "f", "g", "h"], 5)).toEqual(["a", "b", "c", "…", "h"]);
  });
});

describe("linked domains", () => {
  it("matches hosts and subdomains of linked domains", () => {
    expect(hostInDomains("book.acme.in", ["acme.in"])).toBe(true);
    expect(hostInDomains("www.acme.com", ["acme.com"])).toBe(true);
    expect(hostInDomains("evilacme.com", ["acme.com"])).toBe(false);
  });

  it("validates linked domains", () => {
    expect(siteLinkedDomainsSchema.parse({ domains: ["https://www.Book.Acme.in/form"] }).domains).toEqual(["book.acme.in"]);
    expect(siteLinkedDomainsSchema.safeParse({ domains: ["not a host"] }).success).toBe(false);
    expect(siteLinkedDomainsSchema.safeParse({ domains: ["localhost:3000"] }).success).toBe(false);
    expect(siteLinkedDomainsSchema.safeParse({ domains: Array.from({ length: 11 }, (_, i) => `d${i}.com`) }).success).toBe(false);
  });
});
