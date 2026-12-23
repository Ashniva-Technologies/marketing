import { describe, expect, it } from "vitest";
import { deriveMetrics, emptyTotals } from "./metrics";
import { PLATFORMS } from "./platforms";
import { withExtras, catalogKeys, cleanLayout, defaultLayout, isLayoutScope, metricInfo, platformCatalog, OVERVIEW_METRIC_KEYS } from "./platform-metrics";

describe("platform metric catalogs", () => {
  it("gives every platform every stored metric exactly once (video only where it exists)", () => {
    for (const scope of ["ALL", ...PLATFORMS] as const) {
      const keys = catalogKeys(scope);
      expect(new Set(keys).size, scope).toBe(keys.length);
      for (const k of OVERVIEW_METRIC_KEYS.filter((k) => !["videoViews", "interactions", "interactionRate", "allConversions", "phoneCalls"].includes(k))) expect(keys, `${scope} ${k}`).toContain(k);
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
