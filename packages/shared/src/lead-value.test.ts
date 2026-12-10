import { describe, expect, it } from "vitest";
import { parseLeadValue } from "./dto";

describe("parseLeadValue", () => {
  it("reads numbers and money-looking text", () => {
    expect(parseLeadValue(1200.456)).toBe(1200.46);
    expect(parseLeadValue("₹ 12,500")).toBe(12500);
    expect(parseLeadValue("0")).toBe(0);
  });
  it("refuses negatives, junk and absurd amounts", () => {
    for (const v of [-1, "-5", "abc", "", "1.2.3", NaN, 1e15, null, undefined, {}]) expect(parseLeadValue(v)).toBeNull();
  });
});
