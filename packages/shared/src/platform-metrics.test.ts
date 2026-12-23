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

describe("platform counters", () => {
  const ex = {
    interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0,
    counters: { leads: 20, leadFormOpens: 80, engagements: 500, videoCompletions: 30 },
    cov: { imp: 10000, clicks: 400, conv: 0, videoViews: 100, spendCov: 600, spendAll: 1000 },
  };

  it("lists a platform's own counters in the picker under its own group names", () => {
    const keys = catalogKeys("LINKEDIN");
    expect(keys).toEqual(expect.arrayContaining(["plat:leads", "plat:leadFormOpens", "plat:costPerLead", "plat:engagementRate"]));
    expect(catalogKeys("PINTEREST")).toContain("plat:outboundClicks");
    expect(catalogKeys("META")).not.toContain("plat:leads");
    expect(metricInfo("LINKEDIN", "plat:leadFormCompletionRate").label).toBe("Lead form completion rate");
    expect(platformCatalog("LINKEDIN").groups.map((g) => g.title)).toEqual(expect.arrayContaining(["Lead generation", "Engagement"]));
  });

  it("works ratios from the days that have the counters", () => {
    const set = deriveMetrics({ ...emptyTotals(), spend: 1000, impressions: 30000 });
    const v = withExtras(set, ex, "LINKEDIN");
    expect(v["plat:leads"]).toBe(20);
    expect(v["plat:costPerLead"]).toBeCloseTo(30); // 600 of the 1,000 spent is on days with counters
    expect(v["plat:leadFormCompletionRate"]).toBeCloseTo(0.25);
    expect(v["plat:engagementRate"]).toBeCloseTo(0.05);
    expect(v["plat:videoCompletionRate"]).toBeCloseTo(0.3);
  });

  it("is unknown, not zero, before any day has them", () => {
    const set = deriveMetrics({ ...emptyTotals(), spend: 1000 });
    const v = withExtras(set, { interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0 }, "LINKEDIN");
    expect(v["plat:leads"]).toBeNull();
    expect(v["plat:costPerLead"]).toBeNull();
  });

  it("formats them by kind and keeps them to their platform's layouts", () => {
    expect(metricFormatKey("plat:costPerLead", "LINKEDIN")).toBe("cpc");
    expect(metricFormatKey("plat:engagementRate", "LINKEDIN")).toBe("ctr");
    expect(metricFormatKey("plat:leads", "LINKEDIN")).toBe("impressions");
    expect(cleanLayout("LINKEDIN", { cards: ["plat:leads", "plat:saves"], graph: [] }).cards).toEqual(["plat:leads"]);
    expect(cleanLayout("SNAPCHAT", { cards: ["plat:leads", "plat:saves"], graph: [] }).cards).toEqual(["plat:saves"]);
  });
});

describe("Phase 4 platforms' counters", () => {
  it("lists Apple, X, Taboola and Outbrain's own", () => {
    expect(catalogKeys("APPLE")).toEqual(expect.arrayContaining(["plat:newDownloads", "plat:redownloads", "plat:costPerNewDownload"]));
    expect(catalogKeys("X")).toEqual(expect.arrayContaining(["plat:engagements", "plat:reposts", "plat:costPerLinkClick"]));
    expect(catalogKeys("TABOOLA")).toContain("plat:visibleCtr");
    expect(catalogKeys("OUTBRAIN")).toContain("plat:totalConversionRate");
    expect(metricInfo("APPLE", "clicks").label).toBe("Taps");
  });

  it("works Taboola's visible CPM per 1,000 and Apple's install rate from taps", () => {
    const set = deriveMetrics({ ...emptyTotals(), spend: 500, impressions: 100000, clicks: 400 });
    const t = withExtras(set, { interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0, counters: { visibleImpressions: 50000 }, cov: { imp: 100000, clicks: 400, conv: 0, videoViews: 0, spendCov: 500, spendAll: 500 } }, "TABOOLA");
    expect(t["plat:visibleCtr"]).toBeCloseTo(0.008);
    expect(t["plat:visibleCpm"]).toBeCloseTo(10);
    const a = withExtras(set, { interactions: null, allConversions: null, phoneCalls: null, impCovered: 0, convCovered: 0, counters: { tapInstalls: 40, newDownloads: 25 }, cov: { imp: 100000, clicks: 400, conv: 0, videoViews: 0, spendCov: 500, spendAll: 500 } }, "APPLE");
    expect(a["plat:installRate"]).toBeCloseTo(0.1);
    expect(a["plat:costPerNewDownload"]).toBeCloseTo(20);
  });
});
