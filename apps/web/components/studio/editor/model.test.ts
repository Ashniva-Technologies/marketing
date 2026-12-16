import { dashboardDocSchema, STUDIO_SOURCE_KEYS, type DashboardDoc, type WidgetType, WIDGET_TYPES } from "@ashniva/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { addWidget, applyLayout, cloneWidget, defaultWidget, nextFreeY, nudge, removeWidget, withSource } from "./model";
import { useEditor } from "./store";

const blank = (): DashboardDoc => dashboardDocSchema.parse({ pages: [{ id: "p1", title: "Overview", widgets: [] }] });

describe("default widgets", () => {
  it.each(WIDGET_TYPES.flatMap((t) => STUDIO_SOURCE_KEYS.map((s) => [t, s] as const)))("%s on %s passes the dashboard schema", (type, source) => {
    const doc = addWidget(blank(), "p1", defaultWidget(type as WidgetType, source, 0));
    const r = dashboardDocSchema.safeParse(doc);
    expect(r.success, r.success ? "" : JSON.stringify(r.error.issues)).toBe(true);
  });

  it("places new widgets below the existing ones", () => {
    let doc = addWidget(blank(), "p1", defaultWidget("scorecard", "ads", 0));
    expect(nextFreeY(doc.pages[0]!)).toBe(3);
    doc = addWidget(doc, "p1", defaultWidget("table", "ads", nextFreeY(doc.pages[0]!)));
    expect(nextFreeY(doc.pages[0]!)).toBe(11);
  });

  it("switching source starts the query over but keeps compare", () => {
    const w = defaultWidget("scorecard", "ads", 0);
    if (!("query" in w)) throw new Error();
    const next = withSource(w, "leads");
    expect("query" in next && next.query.source).toBe("leads");
    expect("query" in next && next.query.metrics).toEqual(["leads"]);
    expect("query" in next && next.query.compare).toBe(true);
  });
});

describe("layout", () => {
  it("returns the same document when the grid reports nothing new", () => {
    const doc = addWidget(blank(), "p1", defaultWidget("scorecard", "ads", 0));
    const w = doc.pages[0]!.widgets[0]!;
    expect(applyLayout(doc, "p1", [{ i: w.id, ...w.layout }])).toBe(doc);
    const moved = applyLayout(doc, "p1", [{ i: w.id, x: 4, y: 2, w: 3, h: 3 }]);
    expect(moved.pages[0]!.widgets[0]!.layout).toEqual({ x: 4, y: 2, w: 3, h: 3 });
  });

  it("keeps a widget inside the 12 columns when nudged or resized", () => {
    const w = defaultWidget("scorecard", "ads", 0);
    expect(nudge(w, -1, 0, false).x).toBe(0);
    expect(nudge({ ...w, layout: { x: 9, y: 0, w: 3, h: 3 } }, 1, 0, false).x).toBe(9);
    expect(nudge({ ...w, layout: { x: 9, y: 0, w: 3, h: 3 } }, 1, 0, true).w).toBe(3);
    expect(nudge(w, -5, -5, true)).toMatchObject({ w: 2, h: 2 });
  });

  it("clones with a new id under the content", () => {
    const w = defaultWidget("bar", "ads", 0);
    const c = cloneWidget(w, 9);
    expect(c.id).not.toBe(w.id);
    expect(c.layout).toMatchObject({ x: 0, y: 9 });
  });
});

describe("editor store history", () => {
  beforeEach(() => useEditor.getState().init("d1", blank(), 1));

  it("undoes and redoes, and a new edit clears redo", () => {
    const { commit } = useEditor.getState();
    const a = addWidget(useEditor.getState().doc, "p1", defaultWidget("scorecard", "ads", 0));
    commit(a);
    expect(useEditor.getState().save).toBe("dirty");
    useEditor.getState().undo();
    expect(useEditor.getState().doc.pages[0]!.widgets).toHaveLength(0);
    useEditor.getState().redo();
    expect(useEditor.getState().doc.pages[0]!.widgets).toHaveLength(1);
    useEditor.getState().undo();
    commit(addWidget(useEditor.getState().doc, "p1", defaultWidget("pie", "ads", 0)));
    expect(useEditor.getState().future).toHaveLength(0);
  });

  it("groups quick typing into one undo step", () => {
    const w = defaultWidget("text", "ads", 0);
    useEditor.getState().commit(addWidget(useEditor.getState().doc, "p1", w));
    const retitle = (t: string) => ({ ...useEditor.getState().doc, pages: [{ ...useEditor.getState().doc.pages[0]!, title: t }] });
    useEditor.getState().commit(retitle("A"), "title");
    useEditor.getState().commit(retitle("AB"), "title");
    useEditor.getState().commit(retitle("ABC"), "title");
    useEditor.getState().undo();
    expect(useEditor.getState().doc.pages[0]!.title).toBe("Overview");
  });

  it("ignores a commit that changes nothing and removes a widget cleanly", () => {
    const doc = useEditor.getState().doc;
    useEditor.getState().commit(doc);
    expect(useEditor.getState().save).toBe("saved");
    const w = defaultWidget("divider", "ads", 0);
    const withW = addWidget(doc, "p1", w);
    expect(removeWidget(withW, "p1", w.id).pages[0]!.widgets).toHaveLength(0);
  });
});

describe("templates", () => {
  it("every template builds a valid dashboard", async () => {
    const { TEMPLATES } = await import("../templates");
    for (const t of TEMPLATES) {
      const doc = { schemaVersion: 1, calcs: [], groupings: [], pages: t.build() };
      const r = dashboardDocSchema.safeParse(doc);
      expect(r.success, `${t.key}: ${r.success ? "" : JSON.stringify(r.error.issues[0])}`).toBe(true);
    }
  });
});

describe("control encoding", () => {
  it("round-trips names with dashes and accents the way the server reads them", async () => {
    const { encodeControls } = await import("@/lib/studio-queries");
    const c = { campaign: ["Festive Sale – Prospecting | Advantage+", "Café “Offer” 50%"], platform: ["META"] };
    const decoded = JSON.parse(Buffer.from(encodeControls(c)!, "base64url").toString("utf8"));
    expect(decoded).toEqual(c);
    expect(encodeControls({})).toBeUndefined();
  });
});

import { duplicatePage, deletePage, movePage, setPageHidePdf, widgetFromField } from "./pages";

describe("pages", () => {
  const doc = dashboardDocSchema.parse({ pages: [{ id: "a", title: "A", widgets: [] }, { id: "b", title: "B", widgets: [{ id: "w1", type: "divider", layout: { x: 0, y: 0, w: 12, h: 1 }, display: {} }] }, { id: "c", title: "C", widgets: [] }] });
  it("reorders, stopping at the ends", () => {
    expect(movePage(doc, "b", -1).pages.map((p) => p.id)).toEqual(["b", "a", "c"]);
    expect(movePage(doc, "a", -1)).toBe(doc);
    expect(movePage(doc, "c", 1)).toBe(doc);
  });
  it("duplicates with fresh widget ids and respects the page limit", () => {
    const r = duplicatePage(doc, "b");
    expect(r.doc.pages.map((p) => p.title)).toEqual(["A", "B", "B copy", "C"]);
    expect(r.doc.pages[2]!.widgets[0]!.id).not.toBe("w1");
    expect(dashboardDocSchema.safeParse(r.doc).success).toBe(true);
    const full = { ...doc, pages: Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, title: `P${i}`, widgets: [] })) };
    expect(duplicatePage(full, "p0").pageId).toBeNull();
  });
  it("hides a page from the PDF and shows it again, keeping the doc valid", () => {
    const hidden = setPageHidePdf(doc, "a", true);
    expect(hidden.pages[0]!.hidePdf).toBe(true);
    expect(dashboardDocSchema.safeParse(hidden).success).toBe(true);
    expect("hidePdf" in setPageHidePdf(hidden, "a", false).pages[0]!).toBe(false);
  });
  it("keeps at least one page", () => {
    expect(deletePage(doc, "b").pages).toHaveLength(2);
    expect(deletePage({ ...doc, pages: [doc.pages[0]!] }, "a").pages).toHaveLength(1);
  });
});

describe("widgetFromField", () => {
  it("makes a scorecard from a measure, a time series from a date and a bar from another field", () => {
    expect(widgetFromField("ads", { kind: "measure", key: "clicks" }, 0).widget).toMatchObject({ type: "scorecard", title: "Clicks", query: { metrics: ["clicks"] } });
    expect(widgetFromField("ads", { kind: "dim", key: "date" }, 0).widget).toMatchObject({ type: "timeseries", query: { dims: [{ field: "date", grain: "day" }] } });
    expect(widgetFromField("ads", { kind: "dim", key: "campaign" }, 0).widget).toMatchObject({ type: "bar", query: { dims: [{ field: "campaign" }] } });
  });
  it("adds to the selected widget's query when it can take the field", () => {
    const bar = widgetFromField("ads", { kind: "dim", key: "campaign" }, 0).widget;
    const withClicks = widgetFromField("ads", { kind: "measure", key: "clicks" }, 0, bar);
    expect(withClicks.added).toBe(true);
    expect("query" in withClicks.widget && withClicks.widget.query.metrics).toEqual(["spend", "clicks"]);
    const score = widgetFromField("ads", { kind: "measure", key: "spend" }, 0).widget;
    expect(widgetFromField("ads", { kind: "measure", key: "clicks" }, 0, score).added).toBe(false);
  });
});
