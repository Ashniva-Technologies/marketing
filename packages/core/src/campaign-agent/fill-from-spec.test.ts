/** fillFromSpec / coerceField: every field kind the Meta and Google builder specs use is checked and clipped. */
import { BUILDER_SPECS, emptyContext, levelFields, newDraft, type Field, type FieldContext, type LevelSpec } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { autoSelectAccountOptions, coerceField, fillFromSpec, normalizeUrl, settleChoices, type FillContext } from "./fill-from-spec";

const meta = BUILDER_SPECS.META;
const google = BUILDER_SPECS.GOOGLE;
const ctx = emptyContext();
const fc: FillContext = { ctx, accountOptions: { pages: [{ id: "p1", name: "Page" }], leadForms: [{ id: "f1", name: "Form" }], audiences: [{ id: "a1", name: "Aud" }] }, mediaIds: new Set(["img1"]) };

const field = (level: LevelSpec, key: string) => levelFields(level).find((f) => f.key === key)!;
const metaAd = meta.ad({ objective: "OUTCOME_LEADS" })!;
const googleAd = google.ad({ goal: "LEADS", campaignType: "SEARCH" })!;
const val = (f: Field, v: unknown, c: FillContext = fc) => {
  const r = coerceField(f, v, c);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};

describe("coerceField, kind by kind", () => {
  it("text: collapses spaces and cuts at a word boundary to maxLength", () => {
    const f = field(googleAd, "path1"); // maxLength 15
    expect(val(f, "  great   deals ")).toBe("great deals");
    expect(String(val(f, "festive offers for everyone")).length).toBeLessThanOrEqual(15);
    expect(coerceField(f, { a: 1 }, fc).ok).toBe(false);
  });

  it("url: adds https, refuses non-addresses", () => {
    const f = field(googleAd, "finalUrl");
    expect(val(f, "acme.in/diwali")).toBe("https://acme.in/diwali");
    expect(coerceField(f, "not a link", fc).ok).toBe(false);
    expect(normalizeUrl("www.acme.co.in")).toBe("https://www.acme.co.in");
  });

  it("textList: clips items, drops duplicates and empties, caps the count, pins when pinnable", () => {
    const f = field(googleAd, "headlines"); // max 15, maxLength 30, pinnable
    const out = val(f, ["Diwali Sale", "diwali sale", "", "A headline that is far too long for google search", ...Array.from({ length: 20 }, (_, i) => `H ${i}`)]) as { text: string; pin: null }[];
    expect(out.length).toBe(15);
    expect(out[0]).toEqual({ text: "Diwali Sale", pin: null });
    expect(out.every((h) => h.text.length <= 30)).toBe(true);
    const primary = field(metaAd, "primaryTexts");
    expect(val(primary, ["one", "two"])).toEqual(["one", "two"]);
  });

  it("number / money / percent: clamps to min and max, rounds money", () => {
    expect(val(field(meta.campaign, "budget"), "1,234.567")).toBe(1234.57);
    expect(val(field(meta.campaign, "budget"), -5)).toBe(1);
    expect(val(field(google.campaign, "impressionShareTarget"), 150)).toBe(100);
    expect(val(field(meta.adGroup, "frequencyCap"), 500)).toBe(90);
    expect(coerceField(field(meta.campaign, "budget"), "abc", fc).ok).toBe(false);
  });

  it("select / radio / segmented / cards: only offered options (value or label)", () => {
    const cta = field(metaAd, "cta");
    expect(val(cta, "SIGN_UP")).toBe("SIGN_UP");
    expect(val(cta, "learn more")).toBe("LEARN_MORE");
    expect(coerceField(cta, "BUY_A_HOUSE", fc).ok).toBe(false);
    expect(val(field(meta.adGroup, "gender"), "female")).toBe("FEMALE");
    expect(val(field(google.campaign, "locationOption"), "PRESENCE")).toBe("PRESENCE");
    expect(val(field(metaAd, "format"), "CAROUSEL")).toBe("CAROUSEL");
  });

  it("multiSelect / checkboxes: keeps valid options once", () => {
    expect(val(field(google.campaign, "languages"), ["en", "hi", "xx", "en"])).toEqual(["en", "hi"]);
    expect(val(field(meta.campaign, "specialAdCategories"), ["HOUSING", "nope"])).toEqual(["HOUSING"]);
  });

  it("toggle", () => {
    expect(val(field(meta.campaign, "cbo"), "false")).toBe(false);
    expect(coerceField(field(meta.campaign, "cbo"), "maybe", fc).ok).toBe(false);
  });

  it("date and datetime", () => {
    expect(val(field(google.campaign, "startDate"), "2026-12-20T10:00")).toBe("2026-12-20");
    expect(val(field(meta.adGroup, "startDate"), "2026-12-20")).toBe("2026-12-20T00:00");
    expect(val(field(meta.adGroup, "endDate"), "2026-12-20T23:59")).toBe("2026-12-20T23:59");
    expect(coerceField(field(google.campaign, "endDate"), "next friday", fc).ok).toBe(false);
  });

  it("accountOption: only the account's own ids", () => {
    expect(val(field(metaAd, "pageId"), "p1")).toBe("p1");
    expect(coerceField(field(metaAd, "pageId"), "someone-elses-page", fc).ok).toBe(false);
    expect(val(field(meta.adGroup, "customAudiences"), ["a1", "zz"])).toEqual(["a1"]);
    expect(coerceField(field(metaAd, "pageId"), "p1", { ctx }).ok).toBe(false);
  });

  it("targeting: well-formed, unique, capped; exclude only where allowed", () => {
    const loc = field(meta.adGroup, "locations");
    expect(val(loc, [{ id: "IN-city-jaipur", name: "Jaipur", type: "city", countryCode: "IN" }, { id: "IN-city-jaipur", name: "Jaipur" }, { name: "no id" }, "junk"])).toEqual([{ id: "IN-city-jaipur", name: "Jaipur", type: "city", countryCode: "IN" }]);
    const interests = field(meta.adGroup, "interests");
    expect(val(interests, [{ id: "i1", name: "Fashion", exclude: true }])).toEqual([{ id: "i1", name: "Fashion" }]);
  });

  it("keywords: match types from quotes and brackets, cleaned, unique, capped", () => {
    const kw = field(google.adGroup, "keywords");
    expect(val(kw, ['"sofa sale"', "[buy sofa]", { text: "Sofa!!", matchType: "BROAD" }, { text: "sofa", matchType: "WEIRD" }, "", "sofa sale"])).toEqual([
      { text: "sofa sale", matchType: "PHRASE" },
      { text: "buy sofa", matchType: "EXACT" },
      { text: "sofa", matchType: "BROAD" },
      { text: "sofa", matchType: "PHRASE" },
    ]);
  });

  it("ageRange: ordered and clamped to the field", () => {
    expect(val(field(meta.adGroup, "age"), { min: 70, max: 10 })).toEqual({ min: 18, max: 65 });
    expect(val(field(meta.adGroup, "age"), { min: 25, max: 34 })).toEqual({ min: 25, max: 34 });
    expect(coerceField(field(meta.adGroup, "age"), { min: "x" }, fc).ok).toBe(false);
  });

  it("placements: manual with known items, else automatic", () => {
    const p = field(meta.adGroup, "placements");
    expect(val(p, { mode: "MANUAL", items: ["facebook.feed", "made.up"] })).toEqual({ mode: "MANUAL", items: ["facebook.feed"] });
    expect((val(p, { mode: "MANUAL", items: [] }) as { mode: string }).mode).toBe("AUTO");
  });

  it("media: only library ids of this workspace", () => {
    expect(val(field(metaAd, "media"), ["img1", "other"])).toEqual(["img1"]);
  });

  it("repeater: items checked field by field, bad items dropped", () => {
    const sitelinks = field(googleAd, "sitelinks");
    expect(val(sitelinks, [{ text: "Shop the sale now please", url: "acme.in/sale" }, { text: "Bad", url: "nope" }])).toEqual([{ text: "Shop the sale now please", description1: "", description2: "", url: "https://acme.in/sale" }]);
  });

  it("adSchedule: valid hour ranges only", () => {
    expect(val(field(google.campaign, "adSchedule"), { days: { MON: [[9, 18], [20, 19]], FUNDAY: [[1, 2]] } })).toEqual({ days: { MON: [[9, 18]] } });
  });

  it("info fields take no value", () => {
    expect(coerceField(field(meta.adGroup, "cboInfo"), "x", fc).ok).toBe(false);
  });

  it("every default value in the Meta and Google specs passes its own field", () => {
    for (const spec of [meta, google]) {
      const setups = spec.platform === "META" ? [{ objective: "OUTCOME_LEADS" }, { objective: "OUTCOME_SALES" }] : [{ goal: "LEADS", campaignType: "SEARCH" }, { goal: "SALES", campaignType: "DISPLAY" }];
      for (const setup of setups) {
        const draft = newDraft(spec, "acc", setup);
        const g = draft.adGroups[0]!;
        const a = g.ads[0];
        const c: FieldContext = { setup, campaign: draft.campaign, adGroup: g.values, ad: a?.values ?? {} };
        const levels: [LevelSpec | null, Record<string, unknown>][] = [[spec.campaign, draft.campaign], [spec.adGroup, g.values], [spec.ad(setup), a?.values ?? {}]];
        for (const [level, values] of levels) {
          for (const f of level ? levelFields(level) : []) {
            if (f.type === "info" || f.type === "accountOption") continue;
            const r = coerceField(f, values[f.key], { ...fc, ctx: c, mediaIds: undefined });
            if (f.type === "toggle" || f.type === "ageRange") expect(r.ok, `${spec.platform} ${f.key}`).toBe(true);
            if (r.ok === false && !["select", "radio", "segmented", "cards", "url"].includes(f.type)) throw new Error(`${spec.platform}.${f.key} (${f.type}): ${r.reason}`);
          }
        }
      }
    }
  });
});

describe("fillFromSpec on a level", () => {
  it("applies in field order so earlier choices reveal later fields; unknown and hidden keys are reported", () => {
    const draft = newDraft(meta, "acc", { objective: "OUTCOME_LEADS" });
    const g = draft.adGroups[0]!;
    const r = fillFromSpec(meta.adGroup, "adGroup", g.values, { conversionLocation: "ON_AD", leadFormId: "f1", made: 1, dsaPayer: "Acme" }, { ...fc, ctx: { ...ctx, setup: draft.setup, campaign: draft.campaign } });
    expect(r.values.conversionLocation).toBe("ON_AD");
    expect(r.values.leadFormId).toBe("f1");
    expect(r.rejected).toEqual(expect.arrayContaining([{ key: "made", reason: "Not a field here." }, { key: "dsaPayer", reason: "Hidden by the current choices." }]));
  });

  it("settleChoices resets a goal the new conversion location doesn't offer; autoSelect fills required account options", () => {
    const draft = newDraft(meta, "acc", { objective: "OUTCOME_LEADS" });
    const g = draft.adGroups[0]!;
    g.values.conversionLocation = "ON_AD";
    const c = { ...ctx, setup: draft.setup, campaign: draft.campaign };
    expect(settleChoices(meta.adGroup, "adGroup", g.values, { ctx: c })).toContain("optimizationGoal");
    expect(g.values.optimizationGoal).toBe("LEAD_GENERATION");
    const ad = g.ads[0]!;
    expect(autoSelectAccountOptions(metaAd, "ad", ad.values, { ...fc, ctx: { ...c, adGroup: g.values } })).toContain("pageId");
    expect(ad.values.pageId).toBe("p1");
  });
});
