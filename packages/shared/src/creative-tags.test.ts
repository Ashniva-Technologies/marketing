import { describe, expect, it } from "vitest";
import {
  CREATIVE_TAG_DIMENSIONS,
  CREATIVE_TAXONOMY,
  adLibraryAdUrl,
  adLibrarySearchUrl,
  creativeTagsEditSchema,
  competitorInputSchema,
  isEuCountry,
  normalizeTags,
  parsePageId,
  tagKeys,
  tagValueLabel,
} from "./creative-tags";

describe("creative taxonomy", () => {
  it("covers every dimension once, with unique values", () => {
    expect(CREATIVE_TAXONOMY.map((d) => d.key)).toEqual([...CREATIVE_TAG_DIMENSIONS]);
    for (const d of CREATIVE_TAXONOMY) expect(new Set(d.values.map((v) => v.value)).size).toBe(d.values.length);
    // Visual single-value dimensions can say "unknown" (competitor ads are text only).
    for (const d of CREATIVE_TAXONOMY.filter((x) => x.visual && !x.multi)) expect(d.values.some((v) => v.value === "unknown")).toBe(true);
  });

  it("normalizes AI output: unknown values and dimensions dropped, one value for single dimensions, 3 colors max", () => {
    const t = normalizeTags({ hook: "Question", offer: ["discount", "free"], colors: ["red", "blue", "teal", "green", "black"], format: "hologram", mood: "happy", tone: 5 });
    expect(t).toEqual({ hook: ["question"], offer: ["discount"], colors: ["red", "blue", "green"] });
    expect(normalizeTags(null)).toEqual({});
    expect(normalizeTags(["hook"])).toEqual({});
  });

  it("turns tags into dimension:value keys, without 'unknown'", () => {
    expect(tagKeys({ offer: ["emi"], people: ["unknown"], colors: ["red", "gold"] })).toEqual(["offer:emi", "colors:red", "colors:gold"]);
    expect(tagValueLabel("offer", "emi")).toBe("EMI / pay later");
  });

  it("validates manual edits by dimension", () => {
    expect(creativeTagsEditSchema.safeParse({ tags: { offer: ["discount"] } }).success).toBe(true);
    expect(creativeTagsEditSchema.safeParse({ tags: { mood: ["x"] } }).success).toBe(false);
  });
});

describe("competitor helpers", () => {
  it("knows EU countries (API) from the rest (link only)", () => {
    expect(isEuCountry("de")).toBe(true);
    expect(isEuCountry("IN")).toBe(false);
    expect(isEuCountry("GB")).toBe(false);
  });

  it("reads Page IDs from numbers and links", () => {
    expect(parsePageId("1234567890")).toBe("1234567890");
    expect(parsePageId("https://www.facebook.com/profile.php?id=100064123456789")).toBe("100064123456789");
    expect(parsePageId("https://www.facebook.com/ads/library/?active_status=all&view_all_page_id=987654321&country=IN")).toBe("987654321");
    expect(parsePageId("acme-store")).toBeNull();
  });

  it("builds public Ad Library links (never the API snapshot URL)", () => {
    const byPage = new URL(adLibrarySearchUrl({ country: "in", pageId: "123456" }));
    expect(byPage.origin + byPage.pathname).toBe("https://www.facebook.com/ads/library/");
    expect(byPage.searchParams.get("country")).toBe("IN");
    expect(byPage.searchParams.get("view_all_page_id")).toBe("123456");
    const byName = new URL(adLibrarySearchUrl({ country: "GB", query: "Acme Sofas" }));
    expect(byName.searchParams.get("q")).toBe("Acme Sofas");
    expect(byName.searchParams.get("search_type")).toBe("keyword_unordered");
    expect(adLibraryAdUrl("42")).toBe("https://www.facebook.com/ads/library/?id=42");
  });

  it("needs a country and upper-cases codes", () => {
    expect(competitorInputSchema.safeParse({ name: "Acme", countries: [] }).success).toBe(false);
    expect(competitorInputSchema.parse({ name: "Acme", countries: ["de", "in"] }).countries).toEqual(["DE", "IN"]);
    expect(competitorInputSchema.safeParse({ name: "Acme", countries: ["Germany"] }).success).toBe(false);
  });
});
