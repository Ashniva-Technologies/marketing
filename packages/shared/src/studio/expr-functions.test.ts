import { describe, expect, it } from "vitest";
import { checkExpr, evalExpr, exprRefs } from "./expr";

describe("formula functions", () => {
  it("compares, branches and only looks at the branch it takes", () => {
    expect(evalExpr("if({a} > 2, 10, 20)", { a: 3 })).toBe(10);
    expect(evalExpr("if({a} >= 3, {b}, 1 / 0)", { a: 3, b: 7 })).toBe(7);
    expect(evalExpr("and(1 < 2, 2 != 3, not(0))", {})).toBe(1);
    expect(evalExpr("or(1 = 2, 3 <= 2)", {})).toBe(0);
  });

  it("does the maths, and gives nothing when an input is missing", () => {
    expect(evalExpr("round(10 / 3, 2)", {})).toBe(3.33);
    expect(evalExpr("max(1, min(9, 4), pow(2, 3))", {})).toBe(8);
    expect(evalExpr("coalesce({a}, {b}, 5)", { a: null, b: null })).toBe(5);
    expect(evalExpr("abs({a})", { a: null })).toBeNull();
    expect(evalExpr("sqrt(-1)", {})).toBeNull();
    expect(exprRefs("if({a} > 0, {b}, {c})").sort()).toEqual(["a", "b", "c"]);
  });

  it("refuses unknown words and the wrong number of values", () => {
    const names = new Set(["a"]);
    expect(checkExpr("eval({a})", names)).toMatch(/Unexpected "eval"/);
    expect(checkExpr("constructor({a})", names)).toMatch(/Unexpected/);
    expect(checkExpr("if({a}, 1)", names)).toMatch(/takes 3/);
    expect(checkExpr("round {a}", names)).toMatch(/bracket/);
  });
});
