import { describe, expect, it } from "vitest";
import { checkTextFormula, textFormulaFields } from "./textfx";

const fields = new Set(["campaign", "platform", "date"]);

describe("text and date formulas", () => {
  it("reads nested calls and lists the fields used", () => {
    expect(checkTextFormula('concat(upper({platform}), " / ", split({campaign}, "_", 1))', fields)).toBeNull();
    expect(textFormulaFields("concat({platform}, monthname({date}))")).toEqual(["platform", "date"]);
  });

  it("refuses anything that isn't a listed function over real fields", () => {
    for (const bad of ["pg_sleep(1)", "{campaign}; drop table x", "upper({password})", "left({campaign}, {platform})", "year({campaign})", 'split({campaign}, "_", 0)', '"just text"', "constructor({campaign})"]) {
      expect(checkTextFormula(bad, fields), bad).not.toBeNull();
    }
  });
});
