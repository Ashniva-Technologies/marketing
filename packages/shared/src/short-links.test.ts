import { describe, expect, it } from "vitest";
import { channelOf } from "./site-analytics";
import { applyConvention, buildConventionUrl, checkConvention, finalUrlSuffix, googleTrackingTemplate, hostOfDomain, isAllowedRedirect, qrPixels, readUtm } from "./short-links";

const rules = { allowedValues: { medium: ["cpc", "paid_social", "qr"] }, lowercase: true, separator: "_" as const };

describe("naming rules", () => {
  it("cleans values the workspace's way but leaves platform placeholders alone", () => {
    expect(applyConvention("  Diwali Sale-2026 ", rules)).toBe("diwali_sale_2026");
    expect(applyConvention("Diwali Sale", { ...rules, separator: "-", lowercase: false })).toBe("Diwali-Sale");
    expect(applyConvention("{{campaign.name}}", rules)).toBe("{{campaign.name}}");
  });
  it("flags values outside the allowed list, capitals and the wrong separator", () => {
    const codes = checkConvention({ source: "Facebook", medium: "paid", campaign: "diwali-sale" }, rules).map((i) => `${i.field}:${i.code}`);
    expect(codes).toEqual(["source:uppercase", "medium:not_allowed", "campaign:separator"]);
    expect(checkConvention({ source: "google", medium: "cpc", campaign: "{campaignid}" }, rules)).toEqual([]);
    expect(checkConvention({ source: "google" }, rules).map((i) => i.code)).toEqual(["required", "required"]);
  });
});

describe("tagged addresses and templates", () => {
  it("replaces old tags, keeps other parameters and the hash", () => {
    expect(buildConventionUrl("acme.com/offer?ref=1&utm_source=old#top", { source: "Google", medium: "cpc", campaign: "Brand Search" }, rules)).toBe("https://acme.com/offer?ref=1&utm_source=google&utm_medium=cpc&utm_campaign=brand_search#top");
    expect(buildConventionUrl("not a url", { source: "x" }, rules)).toBeNull();
  });
  it("makes Google tracking templates and final URL suffixes with ValueTrack values", () => {
    const tags = { source: "google", medium: "cpc", campaign: "{campaignid}", term: "{keyword}" };
    expect(googleTrackingTemplate(tags, rules)).toBe("{lpurl}?utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_term={keyword}");
    expect(finalUrlSuffix(tags, rules)).toBe("utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_term={keyword}");
  });
  it("reads tags back", () => {
    expect(readUtm("https://a.com/?utm_source=fb&utm_campaign=x%20y")).toEqual({ source: "fb", campaign: "x y" });
  });
});

describe("redirect safety", () => {
  const hosts = ["acme.com", "https://www.offers.brand.in/path"];
  it("allows the workspace's hosts and their subdomains", () => {
    expect(isAllowedRedirect("https://acme.com/x", hosts)).toBe(true);
    expect(isAllowedRedirect("https://shop.acme.com/x", hosts)).toBe(true);
    expect(isAllowedRedirect("http://www.acme.com", hosts)).toBe(true);
    expect(isAllowedRedirect("https://offers.brand.in/", hosts)).toBe(true);
  });
  it("refuses everything else, however it is dressed up", () => {
    for (const bad of [
      "https://evil.com",
      "https://acme.com.evil.com/",
      "https://evilacme.com/",
      "https://acme.com@evil.com/",
      "https://user:pw@acme.com/",
      "javascript:alert(1)//acme.com",
      "//evil.com",
      "data:text/html,acme.com",
      "ftp://acme.com/",
      "brand.in",
    ]) {
      expect(isAllowedRedirect(bad, hosts), bad).toBe(false);
    }
  });
  it("reads domains from list entries", () => {
    expect(hostOfDomain("https://www.Acme.com/x?y")).toBe("acme.com");
    expect(hostOfDomain("not a domain")).toBeNull();
  });
});

describe("QR codes", () => {
  it("prints at 300 dpi, very large at 150", () => {
    expect(qrPixels("flyer")).toBe(472);
    expect(qrPixels("hoarding")).toBe(3543);
  });
  it("QR scans count as the Offline channel in site analytics", () => {
    expect(channelOf({ utmMedium: "qr", utmSource: "offline" })).toBe("offline");
    expect(channelOf({ utmMedium: "print" })).toBe("offline");
    expect(channelOf({ utmMedium: "qr", clickIdType: "gclid" })).toBe("paid");
  });
});
