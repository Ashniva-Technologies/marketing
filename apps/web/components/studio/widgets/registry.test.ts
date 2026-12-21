import { readFileSync } from "node:fs";
import path from "node:path";
import { QUERY_WIDGETS, WIDGET_TYPES } from "@ashniva/shared";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(path.join(__dirname, rel), "utf8");

describe("widget registry", () => {
  const view = read("widget-view.tsx");
  it("the on-screen view has a case for every chart type", () => {
    for (const t of QUERY_WIDGETS) expect(view, `widget-view.tsx handles "${t}"`).toContain(`case "${t}"`);
  });
  it("the PDF has a branch for every type", () => {
    const pdf = readFileSync(path.join(__dirname, "../../../../../packages/core/src/studio/export.ts"), "utf8");
    for (const t of ["divider", "text", "image", "scorecard", "timeseries", "table"]) expect(pdf, `export.ts draws "${t}"`).toContain(`w.type === "${t}"`);
    // bars, stacked bars, pies and funnels share the ranked-list drawing
    expect(pdf).toContain('isFunnel = w.type === "funnel"');
  });
  it("every widget type is listed once", () => {
    expect(new Set(WIDGET_TYPES).size).toBe(WIDGET_TYPES.length);
    expect(WIDGET_TYPES.length).toBe(26);
  });
});
