import { describe, expect, it } from "vitest";
import { checkExpr, evalExpr, exprRefs, MAX_EXPR_LENGTH, parseExpr } from "./expr";
import { dashboardDocSchema, queryProblems, type QuerySpec } from "./doc";
import { STUDIO_SOURCES } from "./catalog";

describe("calculated fields", () => {
  it("follows operator precedence and brackets", () => {
    expect(evalExpr("1 + 2 * 3", {})).toBe(7);
    expect(evalExpr("(1 + 2) * 3", {})).toBe(9);
    expect(evalExpr("-{a} + 10", { a: 4 })).toBe(6);
    expect(evalExpr("{revenue} / {spend}", { revenue: 300, spend: 100 })).toBe(3);
    expect(evalExpr("10 - 2 - 3", {})).toBe(5);
    expect(evalExpr("8 / 2 / 2", {})).toBe(2);
  });

  it("gives null for a missing field or a division by zero, never NaN or Infinity", () => {
    expect(evalExpr("{a} / {b}", { a: 1, b: 0 })).toBeNull();
    expect(evalExpr("{a} + {b}", { a: 1, b: null })).toBeNull();
    expect(evalExpr("{a} * 2", {})).toBeNull();
  });

  it("explains what is wrong in plain words", () => {
    const names = new Set(["revenue", "spend"]);
    expect(checkExpr("{revenue} / {spend}", names)).toBeNull();
    expect(checkExpr("{revnue} / {spend}", names)).toBe("Unknown field {revnue}.");
    expect(checkExpr("{revenue} /", names)).toMatch(/ends too early/);
    expect(checkExpr("{revenue} ) 2", names)).toMatch(/left over|Unexpected/);
    expect(checkExpr("({revenue}", names)).toMatch(/closing bracket/);
    expect(checkExpr("{revenue} ; drop", names)).toMatch(/Unexpected/);
    expect(checkExpr("", names)).toMatch(/Write a formula/);
    expect(checkExpr("1".repeat(MAX_EXPR_LENGTH + 1), names)).toMatch(/at most/);
    expect(checkExpr("(".repeat(30) + "1" + ")".repeat(30), names)).toMatch(/nested too deeply/);
  });

  it("lists the fields a formula uses once each", () => {
    expect(exprRefs("{a} + {a} * {b}").sort()).toEqual(["a", "b"]);
    expect(() => parseExpr("{a b}")).toThrow();
  });
});

const widget = { id: "w1", type: "scorecard", layout: { x: 0, y: 0, w: 3, h: 3 }, query: { source: "ads", dims: [], metrics: ["spend"], filters: [], compare: false }, display: {} };

describe("dashboard document", () => {
  it("fills in defaults for a minimal document", () => {
    const doc = dashboardDocSchema.parse({ pages: [{ id: "p1", title: "Overview", widgets: [widget] }] });
    expect(doc.schemaVersion).toBe(1);
    expect(doc.controls.date).toEqual({ preset: "30d", compare: "previous_period" });
    expect(doc.theme.palette).toBe("brand");
  });

  it("rejects limits, duplicate ids and bad layouts", () => {
    const page = (widgets: unknown[]) => ({ pages: [{ id: "p1", title: "A", widgets }] });
    expect(dashboardDocSchema.safeParse(page([widget, widget])).success).toBe(false);
    expect(dashboardDocSchema.safeParse(page([{ ...widget, layout: { x: 10, y: 0, w: 4, h: 2 } }])).success).toBe(false);
    expect(dashboardDocSchema.safeParse(page(Array.from({ length: 41 }, (_, i) => ({ ...widget, id: `w${i}` })))).success).toBe(false);
    expect(dashboardDocSchema.safeParse({ pages: Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, title: "x", widgets: [] })) }).success).toBe(false);
    expect(dashboardDocSchema.safeParse({ pages: [] }).success).toBe(false);
  });

  it("checks calculated fields against the source and queries against the catalog", () => {
    const calc = { id: "rev", name: "Revenue per spend", source: "ads", expr: "{conversionValue} / {spend}", format: "ratio" };
    const ok = dashboardDocSchema.safeParse({ calcs: [calc], pages: [{ id: "p", title: "A", widgets: [{ ...widget, query: { ...widget.query, metrics: ["calc:rev"] } }] }] });
    expect(ok.success).toBe(true);
    expect(dashboardDocSchema.safeParse({ calcs: [{ ...calc, expr: "{nope} / 2" }], pages: [{ id: "p", title: "A", widgets: [] }] }).success).toBe(false);
    expect(dashboardDocSchema.safeParse({ calcs: [], pages: [{ id: "p", title: "A", widgets: [{ ...widget, query: { ...widget.query, metrics: ["calc:missing"] } }] }] }).success).toBe(false);
  });

  it("finds every problem in a query", () => {
    const q = (over: Partial<QuerySpec>): QuerySpec => ({ source: "leads", dims: [], metrics: ["leads"], filters: [], compare: false, ...over });
    expect(queryProblems(q({}), [])).toEqual([]);
    expect(queryProblems(q({ dims: [{ field: "campaign", grain: "day" }] }), [])[0]).toMatch(/can't be grouped/);
    expect(queryProblems(q({ metrics: ["spend"] }), [])[0]).toMatch(/isn't a measure/);
    expect(queryProblems(q({ filters: [{ field: "date", op: "eq", values: ["x"] }] }), [])[0]).toMatch(/date range/);
    expect(queryProblems(q({}), [], "timeseries")[0]).toMatch(/needs the date/);
  });

  it("every catalog source has a date field and at least one measure", () => {
    for (const s of Object.values(STUDIO_SOURCES)) {
      expect(s.dims.date?.type, s.key).toBe("date");
      expect(Object.keys(s.measures).length, s.key).toBeGreaterThan(0);
    }
  });
});
