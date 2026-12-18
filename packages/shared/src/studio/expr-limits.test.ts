import { describe, expect, it } from "vitest";
import { STUDIO_SOURCES } from "./catalog";
import { calcSchema, dashboardDocSchema, queryProblems, querySpecSchema, STUDIO_LIMITS, type QuerySpec } from "./doc";
import { checkExpr, evalExpr, exprRefs, MAX_EXPR_LENGTH, parseExpr } from "./expr";

describe("formula edge cases", () => {
  it("handles precedence the way arithmetic does, including unary minus and nesting", () => {
    expect(evalExpr("2 + 3 * 4 - 6 / 2", {})).toBe(11);
    expect(evalExpr("-(2 + 3) * 2", {})).toBe(-10);
    expect(evalExpr("- -3", {})).toBe(3);
    expect(evalExpr("2 * -3", {})).toBe(-6);
    expect(evalExpr("1 - (2 - (3 - 4))", {})).toBe(-2);
    expect(evalExpr("((((1))))", {})).toBe(1);
    expect(evalExpr("0.5 + .25", {})).toBe(0.75);
  });

  it("gives null (never NaN or Infinity) for zero divisors, missing and non-finite inputs, at any depth", () => {
    expect(evalExpr("1 / 0", {})).toBeNull();
    expect(evalExpr("{a} / ({b} - {b})", { a: 5, b: 3 })).toBeNull();
    expect(evalExpr("1 + 1 / 0", {})).toBeNull();
    expect(evalExpr("-({a})", { a: null })).toBeNull();
    expect(evalExpr("{a} + 1", { a: NaN })).toBeNull();
    expect(evalExpr("{a} + 1", { a: Infinity })).toBeNull();
    expect(evalExpr("{a}", { a: undefined })).toBeNull();
    // 0 is a real value, not "missing".
    expect(evalExpr("{a} + 1", { a: 0 })).toBe(1);
    expect(evalExpr("0 / 5", {})).toBe(0);
  });

  it("refuses unknown fields, bad names and stray characters", () => {
    const names = new Set(["revenue", "spend"]);
    expect(checkExpr("{nope} + 1", names)).toBe("Unknown field {nope}.");
    expect(checkExpr("{rev enue}", names)).toMatch(/isn't a field name/);
    expect(checkExpr("{1abc}", names)).toMatch(/isn't a field name/);
    expect(checkExpr("{revenue", names)).toMatch(/closing }/);
    expect(checkExpr("1 2", names)).toMatch(/left over/);
    expect(checkExpr("1..2", names)).toMatch(/isn't a number/);
    expect(checkExpr("{revenue} ^ 2", names)).toMatch(/Unexpected/);
    expect(checkExpr("sum({revenue})", names)).toMatch(/Unexpected/);
    expect(checkExpr("{revenue}; DROP TABLE x", names)).toMatch(/Unexpected/);
  });

  it("can't form a cycle: a formula may only name measures, never another calculated field", () => {
    const names = new Set(Object.keys(STUDIO_SOURCES.ads.measures));
    expect(checkExpr("{calc:b} + 1", names)).toMatch(/isn't a field name/);
    expect(checkExpr("{b} + 1", names)).toBe("Unknown field {b}.");
    // Two calculated fields that "refer" to each other are refused by the document check.
    const doc = {
      pages: [{ id: "p", title: "P", widgets: [] }],
      calcs: [
        { id: "a", name: "A", source: "ads", expr: "{b} + 1", format: "number" },
        { id: "b", name: "B", source: "ads", expr: "{a} + 1", format: "number" },
      ],
    };
    expect(dashboardDocSchema.safeParse(doc).success).toBe(false);
  });

  it("limits length and depth, and a long flat formula is fine", () => {
    expect(() => parseExpr("1".repeat(MAX_EXPR_LENGTH + 1))).toThrow(/at most/);
    expect(() => parseExpr("1".repeat(MAX_EXPR_LENGTH))).not.toThrow();
    expect(() => parseExpr("(".repeat(40) + "1" + ")".repeat(40))).toThrow(/nested too deeply/);
    expect(() => parseExpr("-".repeat(40) + "1")).toThrow(/nested too deeply/);
    const flat = Array.from({ length: 60 }, () => "1").join("+");
    expect(flat.length).toBeLessThanOrEqual(MAX_EXPR_LENGTH);
    expect(evalExpr(flat, {})).toBe(60);
  });

  it("lists each field once, in any shape of formula", () => {
    expect(exprRefs("({a} + {b}) * -{a} / ({c} - {b})").sort()).toEqual(["a", "b", "c"]);
    expect(exprRefs("1 + 2")).toEqual([]);
  });

  it("a calculated field's name, id and format are bounded", () => {
    const ok = { id: "c1", name: "N", source: "ads", expr: "{spend} / {clicks}", format: "money" };
    expect(calcSchema.safeParse(ok).success).toBe(true);
    expect(calcSchema.safeParse({ ...ok, id: "bad id!" }).success).toBe(false);
    expect(calcSchema.safeParse({ ...ok, format: "bitcoin" }).success).toBe(false);
    expect(calcSchema.safeParse({ ...ok, name: "x".repeat(200) }).success).toBe(false);
  });
});

const q = (over: Partial<QuerySpec> = {}) => ({ source: "ads", dims: [], metrics: ["spend"], filters: [], compare: false, ...over });

describe("query limits", () => {
  it("caps dimensions, metrics, filters, filter values and the row limit", () => {
    const f = (n: number) => ({ field: "campaign", op: "in", values: Array.from({ length: n }, (_, i) => `v${i}`) });
    expect(querySpecSchema.safeParse(q({ dims: [{ field: "date" }, { field: "campaign" }, { field: "platform" }] as never })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ metrics: [] })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ metrics: Array.from({ length: 13 }, () => "spend") })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ metrics: Array.from({ length: 12 }, () => "spend") })).success).toBe(true);
    expect(querySpecSchema.safeParse(q({ filters: Array.from({ length: 9 }, () => f(1)) as never })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ filters: Array.from({ length: 8 }, () => f(1)) as never })).success).toBe(true);
    expect(querySpecSchema.safeParse(q({ filters: [f(51)] as never })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ filters: [f(0)] as never })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ filters: [{ field: "campaign", op: "in", values: ["x".repeat(201)] }] as never })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ limit: 5001 })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ limit: 0 })).success).toBe(false);
    expect(querySpecSchema.safeParse(q({ source: "mystery" as never })).success).toBe(false);
  });

  it("caps pages, widgets per page, calculated fields and groupings in a document", () => {
    const widget = (i: number) => ({ id: `w${i}`, type: "divider", layout: { x: 0, y: i, w: 12, h: 1 }, display: {} });
    const page = (i: number, widgets: unknown[] = []) => ({ id: `p${i}`, title: `P${i}`, widgets });
    expect(dashboardDocSchema.safeParse({ pages: Array.from({ length: STUDIO_LIMITS.pages + 1 }, (_, i) => page(i)) }).success).toBe(false);
    expect(dashboardDocSchema.safeParse({ pages: Array.from({ length: STUDIO_LIMITS.pages }, (_, i) => page(i)) }).success).toBe(true);
    expect(dashboardDocSchema.safeParse({ pages: [page(0, Array.from({ length: STUDIO_LIMITS.widgetsPerPage + 1 }, (_, i) => widget(i)))] }).success).toBe(false);
    expect(dashboardDocSchema.safeParse({ pages: [page(0, Array.from({ length: STUDIO_LIMITS.widgetsPerPage }, (_, i) => widget(i)))] }).success).toBe(true);
    expect(dashboardDocSchema.safeParse({ pages: [page(0)], calcs: Array.from({ length: 31 }, (_, i) => ({ id: `c${i}`, name: "C", source: "ads", expr: "1", format: "number" })) }).success).toBe(false);
  });

  it("queryProblems names the first thing that's wrong instead of failing silently", () => {
    expect(queryProblems(q() as QuerySpec, [])).toEqual([]);
    expect(queryProblems(q({ metrics: ["wat"] }) as QuerySpec, [])[0]).toMatch(/isn't a measure/);
    expect(queryProblems(q({ dims: [{ field: "wat" }] }) as QuerySpec, [])[0]).toMatch(/isn't a field/);
    expect(queryProblems(q({ filters: [{ field: "date", op: "in", values: ["x"] }] }) as QuerySpec, [])[0]).toMatch(/date range/);
    expect(queryProblems(q({ dims: [{ field: "campaign", grain: "week" }] }) as QuerySpec, [])[0]).toMatch(/can't be grouped by week/);
    expect(queryProblems(q({ metrics: ["calc:zzz"] }) as QuerySpec, [])[0]).toMatch(/doesn't exist/);
    expect(queryProblems(q({ metrics: ["calc:c"] }) as QuerySpec, [{ id: "c", name: "C", source: "leads", expr: "1", format: "number" }])[0]).toMatch(/different source/);
  });
});
