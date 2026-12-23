import { describe, expect, it } from "vitest";
import { deriveMetrics, emptyTotals } from "./metrics";
import { PLATFORMS } from "./platforms";
import { cardLabel, conversionCategoryLabel, isDynamicKey, metricFormatKey, parseDynamicKey, withExtras, catalogKeys, cleanLayout, defaultLayout, isLayoutScope, metricInfo, platformCatalog, OVERVIEW_METRIC_KEYS } from "./platform-metrics";

describe("platform metric catalogs", () => {
  it("gives every platform every stored metric exactly once (video only where it exists)", () => {
    for (const scope of ["ALL", ...PLATFORMS] as const) {
      const keys = catalogKeys(scope);
      expect(new Set(keys).size, scope).toBe(keys.length);
      for (const k of OVERVIEW_METRIC_KEYS.filter((k) => !["videoViews", "interactions", "interactionRate", "allConversions", "phoneCalls", "searchImpressionShare", "contentImpressionShare", "linkClicks", "linkCtr", "linkCpc", "landingPageViews", "costPerLandingPageView", "purchases", "costPerPurchase", "leads", "costPerLead", "postEngagement", "reach", "frequency", "costPerReach"].includes(k))) expect(keys, `${scope} ${k}`).toContain(k);
    }
  });

  it("uses each platform's own names", () => {
    expect(metricInfo("GOOGLE", "spend").label).toBe("Cost");
    expect(metricInfo("GOOGLE", "cpc").label).toBe("Avg. CPC");
    expect(metricInfo("GOOGLE", "roas").label).toBe("Conv. value / cost");
    expect(metricInfo("META", "spend").label).toBe("Amount spent");
    expect(metricInfo("SNAPCHAT", "clicks").label).toBe("Swipe ups");
    expect(metricInfo("AMAZON", "conversions").label).toBe("Orders");
    expect(metricInfo("ALL", "spend").label).toBe("Spend");
  });

  it("names Google's group titles and picker", () => {
    const g = platformCatalog("GOOGLE");
    expect(g.pickerTitle).toBe("Modify metrics");
    expect(g.groups.map((x) => x.title)).toEqual(expect.arrayContaining(["Performance", "Conversions", "Conversion value"]));
    expect(g.recommended).toEqual(["clicks", "impressions", "cpc", "spend"]);
  });

  it("offers Google's extra metrics on Google only", () => {
    expect(catalogKeys("GOOGLE")).toEqual(expect.arrayContaining(["interactions", "interactionRate", "allConversions", "phoneCalls"]));
    expect(catalogKeys("META")).not.toContain("interactions");
    expect(catalogKeys("ALL")).not.toContain("phoneCalls");
  });

  it("works Google's rates from interactions, ignoring days without them", () => {
    const set = deriveMetrics({ ...emptyTotals(), impressions: 2000, clicks: 100, conversions: 10 });
    const ex = { interactions: 120, allConversions: 14, phoneCalls: 3, impCovered: 1000, convCovered: 6 };
    const v = withExtras(set, ex, "GOOGLE");
    expect(v.interactionRate).toBeCloseTo(0.12);
    expect(v.conversionRate).toBeCloseTo(6 / 120);
    // Any other scope keeps conversions / clicks.
    expect(withExtras(set, ex, "ALL").conversionRate).toBeCloseTo(0.1);
    // Nothing synced yet: unknown, not zero.
    const none = withExtras(set, { interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0 }, "GOOGLE");
    expect(none.interactions).toBeNull();
    expect(none.interactionRate).toBeNull();
    expect(none.conversionRate).toBeCloseTo(0.1);
  });

  it("starts everyone on today's eight cards", () => {
    expect(defaultLayout("ALL").cards).toEqual(["spend", "conversionValue", "roas", "conversions", "cpa", "ctr", "cpc", "impressions"]);
    expect(defaultLayout("GOOGLE").custom).toBe(false);
  });

  it("cleans a saved layout: no repeats, nothing unknown, order kept", () => {
    const l = cleanLayout("GOOGLE", { cards: ["clicks", "clicks", "nope", "spend"], graph: ["spend", "clicks", "ctr", "cpc", "cpm"] });
    expect(l.cards).toEqual(["clicks", "spend"]);
    expect(l.graph).toEqual(["spend", "clicks", "ctr", "cpc"]);
  });

  it("only accepts known scopes", () => {
    expect(isLayoutScope("GOOGLE")).toBe(true);
    expect(isLayoutScope("ALL")).toBe(true);
    expect(isLayoutScope("google")).toBe(false);
  });
});

describe("per-action and per-category cards", () => {
  it("recognises the keys and nothing else", () => {
    expect(isDynamicKey("conv:action:123")).toBe(true);
    expect(isDynamicKey("convValue:category:PURCHASE")).toBe(true);
    expect(isDynamicKey("conv:action:1;drop")).toBe(false);
    expect(isDynamicKey("spend")).toBe(false);
    expect(parseDynamicKey("convValue:action:9")).toEqual({ kind: "convValue", by: "action", id: "9" });
  });

  it("names them from the account and formats them like conversions / their value", () => {
    const extras = { actions: [{ id: "123", name: "Phone Call Click", category: "PHONE_CALL_LEAD" }], categories: [] };
    expect(cardLabel("GOOGLE", "conv:action:123", extras)).toBe("Phone Call Click");
    expect(cardLabel("GOOGLE", "convValue:action:123", extras)).toBe("Phone Call Click (value)");
    expect(cardLabel("GOOGLE", "conv:category:PURCHASE")).toBe("Purchases/Sales");
    expect(metricFormatKey("conv:action:1")).toBe("conversions");
    expect(metricFormatKey("convValue:category:LEAD")).toBe("conversionValue");
    expect(conversionCategoryLabel("SUBMIT_LEAD_FORM")).toBe("Submit lead forms");
  });

  it("keeps them on Google layouts only, and carries their values and impression share into the card values", () => {
    expect(cleanLayout("GOOGLE", { cards: ["conv:action:1", "spend"], graph: [] }).cards).toEqual(["conv:action:1", "spend"]);
    expect(cleanLayout("META", { cards: ["conv:action:1", "spend"], graph: [] }).cards).toEqual(["spend"]);
    const set = deriveMetrics(emptyTotals());
    const v = withExtras(set, { interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0, dyn: { "conv:action:1": 4 }, live: { searchImpressionShare: 0.62 } }, "GOOGLE");
    expect(v["conv:action:1"]).toBe(4);
    expect(v.searchImpressionShare).toBe(0.62);
    expect(v.contentImpressionShare).toBeNull();
  });
});

describe("Meta's own metrics", () => {
  it("offers them on Meta only, in Meta's groups", () => {
    const keys = catalogKeys("META");
    expect(keys).toEqual(expect.arrayContaining(["linkClicks", "linkCpc", "landingPageViews", "purchases", "costPerLead", "postEngagement", "reach", "frequency"]));
    expect(catalogKeys("GOOGLE")).not.toContain("linkClicks");
    expect(platformCatalog("META").groups.map((g) => g.title)).toEqual(["Performance", "Clicks", "Engagement", "Conversions", "Video"]);
  });

  it("works costs from the spend of days that have the counters, and frequency from reach", () => {
    // 1,000 spent in all, 600 of it on days that have link clicks.
    const set = deriveMetrics({ ...emptyTotals(), spend: 1000, impressions: 20000 });
    const ex = { interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0, linkClicks: 300, purchases: 6, metaImpCovered: 10000, metaSpendCovered: 600, metaSpendAll: 1000, live: { reach: 8000 } };
    const v = withExtras(set, ex, "META");
    expect(v.linkCtr).toBeCloseTo(0.03);
    expect(v.linkCpc).toBeCloseTo(2);
    expect(v.costPerPurchase).toBeCloseTo(100);
    expect(v.frequency).toBeCloseTo(2.5);
    expect(v.costPerReach).toBeCloseTo(125);
    // Not synced yet: unknown.
    const none = withExtras(set, { interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0 }, "META");
    expect(none.linkClicks).toBeNull();
    expect(none.linkCpc).toBeNull();
    expect(none.frequency).toBeNull();
  });
});
