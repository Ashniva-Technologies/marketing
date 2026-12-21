import { describe, expect, it } from "vitest";
import { dashboardDocSchema, type DashboardDoc } from "./doc";
import { mergeDocs } from "./merge";

const widget = (id: string, title: string, x = 0) => ({ id, type: "divider" as const, title, layout: { x, y: 0, w: 3, h: 1 }, display: {} });
const doc = (...widgets: ReturnType<typeof widget>[]): DashboardDoc => dashboardDocSchema.parse({ pages: [{ id: "p", title: "Page", widgets }] });
const widgets = (d: DashboardDoc) => d.pages[0]!.widgets.map((w) => `${w.id}:${w.title}:${w.layout.x}`);

describe("merging two people's edits", () => {
  const base = doc(widget("a", "A"), widget("b", "B"));

  it("keeps changes to different widgets, and additions from both", () => {
    const merged = mergeDocs(base, doc(widget("a", "Mine"), widget("b", "B"), widget("m", "M")), doc(widget("a", "A"), widget("b", "Theirs"), widget("t", "T")));
    expect(widgets(merged)).toEqual(["a:Mine:0", "b:Theirs:0", "t:T:0", "m:M:0"]);
  });

  it("keeps a move and a rename of the same widget, and lets mine win a true clash", () => {
    const merged = mergeDocs(base, doc(widget("a", "A", 6), widget("b", "Mine")), doc(widget("a", "Renamed"), widget("b", "Theirs")));
    expect(widgets(merged)).toEqual(["a:Renamed:6", "b:Mine:0"]);
  });

  it("removes what one removed, unless the other edited it", () => {
    expect(widgets(mergeDocs(base, doc(widget("a", "A")), base))).toEqual(["a:A:0"]);
    expect(widgets(mergeDocs(base, doc(widget("a", "A")), doc(widget("a", "A"), widget("b", "Edited"))))).toEqual(["a:A:0", "b:Edited:0"]);
    expect(dashboardDocSchema.safeParse(mergeDocs(base, base, base)).success).toBe(true);
  });
});
