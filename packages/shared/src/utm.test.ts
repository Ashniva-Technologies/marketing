import { describe, expect, it } from "vitest";
import { UTM_PRESETS, buildTaggedUrl, checkUtm, isDynamicValue, normalizeUtmValue, presetForPlatform } from "./utm";

const codes = (u: string) => checkUtm(u).map((i) => i.code);

describe("normalizeUtmValue", () => {
  it("lowercases, turns spaces into underscores and drops odd characters", () => {
    expect(normalizeUtmValue("  Spring Sale!! 2026 ")).toBe("spring_sale_2026");
    expect(normalizeUtmValue("A&B=C?d#e")).toBe("abcde");
    expect(normalizeUtmValue("a   b")).toBe("a_b");
  });
});

describe("isDynamicValue", () => {
  it("recognises each platform's placeholders", () => {
    for (const v of ["{{campaign.name}}", "{campaignid}", "__CAMPAIGN_NAME__", "{{CREATIVE_ID}}", "[CAMPAIGN_ID]"]) expect(isDynamicValue(v)).toBe(true);
    expect(isDynamicValue("spring_sale")).toBe(false);
  });
});

describe("buildTaggedUrl", () => {
  it("adds tags, keeps other parameters and the fragment, and cleans values", () => {
    expect(buildTaggedUrl("https://acme.com/p?ref=1#top", { source: "Facebook", medium: "Paid Social", campaign: "Spring Sale" })).toBe(
      "https://acme.com/p?ref=1&utm_source=facebook&utm_medium=paid_social&utm_campaign=spring_sale#top",
    );
  });
  it("replaces existing utm tags instead of repeating them, whatever their case", () => {
    const out = buildTaggedUrl("https://acme.com/?UTM_Source=old&utm_medium=x&utm_medium=y&keep=1", { source: "google", medium: "cpc" })!;
    expect(out).toBe("https://acme.com/?keep=1&utm_source=google&utm_medium=cpc");
  });
  it("leaves platform placeholders exactly as written", () => {
    const p = UTM_PRESETS.find((x) => x.id === "meta_facebook")!;
    expect(buildTaggedUrl("acme.com/offer", p.tags)).toBe("https://acme.com/offer?utm_source=facebook&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{ad.name}}");
    const g = UTM_PRESETS.find((x) => x.id === "google")!;
    expect(buildTaggedUrl("https://acme.com", g.tags)).toContain("utm_term={keyword}");
  });
  it("skips empty values and refuses non-web addresses", () => {
    expect(buildTaggedUrl("https://acme.com", { source: "a", medium: " ", campaign: "" })).toBe("https://acme.com?utm_source=a");
    expect(buildTaggedUrl("not a url", { source: "a" })).toBeNull();
    expect(buildTaggedUrl("mailto:a@b.com", { source: "a" })).toBeNull();
    expect(buildTaggedUrl("localhostish", { source: "a" })).toBeNull();
  });
  it("uses each platform's documented placeholders", () => {
    const tags = (id: string) => UTM_PRESETS.find((x) => x.id === id)!.tags;
    expect(tags("google")).toMatchObject({ campaign: "{campaignid}", content: "{creative}", term: "{keyword}" });
    expect(tags("microsoft")).toMatchObject({ campaign: "{Campaign}", content: "{AdId}", term: "{keyword}" });
    expect(tags("linkedin")).toMatchObject({ campaign: "{{CAMPAIGN_NAME}}", content: "{{AD_NAME}}" });
    expect(tags("tiktok")).toMatchObject({ campaign: "__CAMPAIGN_NAME__", content: "__CID_NAME__" });
    // Snapchat has no {{ad.name}}; the creative name is the ad-level one.
    expect(tags("snapchat")).toMatchObject({ campaign: "{{campaign.name}}", content: "{{creative.name}}" });
    expect(tags("meta_facebook")).toMatchObject({ campaign: "{{campaign.name}}", content: "{{ad.name}}" });
  });
  it("produces an address that checkUtm accepts, for every preset", () => {
    for (const p of UTM_PRESETS) expect(checkUtm(buildTaggedUrl("https://acme.com/x", p.tags)!), p.id).toEqual([]);
  });
});

describe("checkUtm", () => {
  it("passes a clean address", () => {
    expect(codes("https://acme.com/?utm_source=google&utm_medium=cpc&utm_campaign=winter")).toEqual([]);
  });
  it("reports missing tags", () => {
    expect(codes("https://acme.com/")).toEqual(["missing_source", "missing_medium", "missing_campaign"]);
    expect(codes("https://acme.com/?utm_source=google&utm_medium=cpc")).toEqual(["missing_campaign"]);
  });
  it("reports capital letters, spaces and duplicated tags", () => {
    expect(codes("https://acme.com/?utm_source=Google&utm_medium=cpc&utm_campaign=Spring%20Sale")).toEqual(expect.arrayContaining(["uppercase", "spaces"]));
    expect(codes("https://acme.com/?utm_source=google&utm_medium=cpc&utm_campaign=a+b")).toContain("spaces");
    expect(codes("https://acme.com/?utm_source=google&utm_source=bing&utm_medium=cpc&utm_campaign=a")).toContain("duplicate");
    expect(codes("https://acme.com/?UTM_SOURCE=google&utm_medium=cpc&utm_campaign=a")).toContain("uppercase");
  });
  it("reports cpc / paid mix-ups and mediums that will not count as paid", () => {
    expect(codes("https://acme.com/?utm_source=facebook&utm_medium=cpc&utm_campaign=a")).toContain("medium_conflict");
    expect(codes("https://acme.com/?utm_source=google&utm_medium=paid_social&utm_campaign=a")).toContain("medium_conflict");
    expect(codes("https://acme.com/?utm_source=x&utm_medium=paid&utm_campaign=a")).toContain("medium_ambiguous");
    expect(codes("https://acme.com/?utm_source=facebook&utm_medium=social&utm_campaign=a")).toContain("medium_not_paid");
    expect(codes("https://acme.com/?utm_source=fb&utm_medium=paid_social&utm_campaign=a")).toContain("source_alias");
  });
  it("does not flag placeholders", () => {
    expect(codes("https://acme.com/?utm_source=facebook&utm_medium=paid_social&utm_campaign={{Campaign.Name}}")).toEqual([]);
  });
  it("flags a bad address", () => {
    expect(codes("hello world")).toEqual(["invalid_url"]);
  });
});

describe("presetForPlatform", () => {
  it("maps platforms to a preset", () => {
    expect(presetForPlatform("GOOGLE")?.tags.medium).toBe("cpc");
    expect(presetForPlatform("PINTEREST")).toBeUndefined();
  });
});
