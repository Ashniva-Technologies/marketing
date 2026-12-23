import { describe, expect, it } from "vitest";
import { PLATFORMS } from "./platforms";
import { catalogKeys, cleanLayout, defaultLayout, isLayoutScope, metricInfo, platformCatalog, OVERVIEW_METRIC_KEYS } from "./platform-metrics";

describe("platform metric catalogs", () => {
  it("gives every platform every stored metric exactly once (video only where it exists)", () => {
    for (const scope of ["ALL", ...PLATFORMS] as const) {
      const keys = catalogKeys(scope);
      expect(new Set(keys).size, scope).toBe(keys.length);
      for (const k of OVERVIEW_METRIC_KEYS.filter((k) => k !== "videoViews")) expect(keys, `${scope} ${k}`).toContain(k);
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

  it("says where our number differs from the platform's", () => {
    expect(metricInfo("GOOGLE", "conversionRate").note).toMatch(/interactions/);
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
