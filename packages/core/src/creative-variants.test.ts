import { BUILDER_SPECS, newDraft, type Platform } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { copyFields, fitText, pickSetup } from "./creative-variants";

function limits(platform: Platform, objective: string | null) {
  const spec = BUILDER_SPECS[platform];
  const setup = pickSetup(spec, objective);
  if (!setup) return null;
  const d = newDraft(spec, "acct", setup);
  const g = d.adGroups[0]!;
  return { setup, fields: copyFields(spec.ad(setup)!, { setup, campaign: d.campaign, adGroup: g.values, ad: g.ads[0]?.values ?? {} }).map((f) => ({ role: f.role, key: f.field.key, max: f.field.maxLength })) };
}

describe("builder limits for variants", () => {
  it("keeps the campaign's objective and finds Meta's three text fields", () => {
    const meta = limits("META", "OUTCOME_LEADS")!;
    expect(meta.setup).toEqual({ objective: "OUTCOME_LEADS" });
    expect(meta.fields).toEqual([
      { role: "primaryText", key: "primaryTexts", max: 1024 },
      { role: "headline", key: "headlines", max: 255 },
      { role: "description", key: "descriptions", max: 255 },
    ]);
  });

  it("picks a Google setup with text ads and the 30 / 90 character limits", () => {
    const google = limits("GOOGLE", "SEARCH")!;
    expect(google.setup.campaignType).toBe("SEARCH");
    expect(google.fields).toEqual([
      { role: "headline", key: "headlines", max: 30 },
      { role: "description", key: "descriptions", max: 90 },
    ]);
  });

  it("returns null for platforms whose ads have no text the builder writes", () => {
    expect(limits("SHOPIFY", null)).toBeNull();
  });
});

describe("fitText", () => {
  it("cuts at a word boundary under the limit", () => {
    expect(fitText("Book a free demo of the new CRM today", 30)).toBe("Book a free demo of the new");
    expect(fitText("  Short   text ", 30)).toBe("Short text");
    expect(fitText("Supercalifragilisticexpialidocious", 10)).toHaveLength(10);
  });
});
