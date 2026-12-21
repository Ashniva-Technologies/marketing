import { dashboardDocSchema, QUERY_WIDGETS, WIDGET_TYPES, type StudioResult, type WidgetType } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { renderDashboardPdf } from "./export";

const query = (metrics: string[], dims: { field: string; grain?: "day" }[] = []) => ({ source: "leads" as const, dims, metrics, filters: [], compare: false });
const widget = (type: WidgetType, i: number) => {
  const base = { id: `w${i}`, title: type === "text" ? undefined : `Widget ${type}`, layout: { x: (i % 2) * 6, y: Math.floor(i / 2) * 4, w: 6, h: 4 } };
  if (type === "text") return { ...base, type, display: { markdown: "# नमस्ते\nहिंदी में लिखा हुआ पाठ — **bold** and a long line ".repeat(3) } };
  if (type === "image") return { ...base, type, display: { url: "https://example.com/x.png", alt: "logo" } };
  if (type === "divider" || type === "shape" || type === "button" || type === "embed") return { ...base, type, display: {} };
  if (type === "scorecard") return { ...base, type, query: query(["leads"]), display: { sparkline: true } };
  if (type === "funnel") return { ...base, type, query: query(["leads", "contacted", "qualified", "won"]), display: {} };
  if (type === "timeseries") return { ...base, type, query: query(["leads"], [{ field: "date", grain: "day" }]), display: { variant: "line", legend: true } };
  if (type === "table") return { ...base, type, query: query(["leads", "won"], [{ field: "status" }]), display: { pageSize: 25, density: "comfortable" } };
  const two = [{ field: "platform" }, { field: "status" }];
  if (type === "pivot" || type === "sankey") return { ...base, type, query: query(["leads"], two), display: {} };
  if (type === "boxplot" || type === "timeline") return { ...base, type, query: query(["leads"], [{ field: "platform" }, { field: "date", grain: "day" }]), display: {} };
  if (type === "combo" || type === "scatter") return { ...base, type, query: query(["leads", "won"], [{ field: "platform" }]), display: {} };
  if (type === "candlestick") return { ...base, type, query: query(["leads", "won", "lost", "qualified"], [{ field: "date", grain: "day" }]), display: {} };
  if (type === "geo") return { ...base, type, query: query(["leads"], [{ field: "platform" }]), display: {} };
  if (type === "custom") return { ...base, type, query: query(["leads"], [{ field: "platform" }]), display: {} };
  if (type === "gauge" || type === "bullet") return { ...base, type, query: query(["leads"]), display: { max: 100, target: 50 } };
  if (type === "treemap" || type === "waterfall") return { ...base, type, query: query(["leads"], [{ field: "platform" }]), display: {} };
  return { ...base, type, query: query(["leads"], [{ field: "platform" }]), display: type === "pie" ? { donut: true } : { orientation: "vertical", legend: true } };
};

const col = (key: string, kind: "dim" | "metric", format: StudioResult["columns"][number]["format"]) => ({ key, label: key, kind, format });
const base: Omit<StudioResult, "columns" | "rows" | "totals"> = { compare: null, range: { from: "2026-10-01", to: "2026-10-31" }, compareRange: null, page: null, fx: null, currency: "INR", asOf: "2026-11-01T00:00:00Z", truncated: false, ignoredControls: [] };
const result = (w: ReturnType<typeof widget>): StudioResult | null => {
  if (!("query" in w)) return null;
  const metrics = w.query.metrics;
  const dims = w.query.dims.map((d) => col(d.field, "dim", d.field === "date" ? "date" : "text"));
  const cols = [...dims, ...metrics.map((m) => col(m, "metric", "number"))];
  const rows = dims.length ? [["2026-10-01", 5, 2], ["Meta — हिंदी अभियान", 9, 1], ["x".repeat(300), 1, 0]].map((r) => [r[0]!, ...metrics.map((_, i) => (r[i + 1] as number) ?? 1)]) : [metrics.map((_, i) => 10 - i)];
  return { ...base, columns: cols, rows, totals: metrics.map((_, i) => 10 - i) };
};

const input = (doc: ReturnType<typeof dashboardDocSchema.parse>, results: Map<string, StudioResult | null>) => ({
  name: "Monthly — मासिक रिपोर्ट",
  workspaceName: "Acme",
  range: { from: "2026-10-01", to: "2026-10-31" },
  branding: { name: "Acme Ads", color: "#b5482e", logoUrl: null, footer: "Prepared for Acme · अक्टूबर" },
  doc,
  results,
});

describe("PDF export covers every widget type", () => {
  const widgets = WIDGET_TYPES.map(widget);
  const doc = dashboardDocSchema.parse({ pages: [{ id: "p1", title: "Overview", widgets }, { id: "p2", title: "रिपोर्ट", widgets: [{ ...widget("text", 0), id: "w-p2" }] }] });

  it("the test covers every type the schema knows", () => {
    expect(new Set(doc.pages[0]!.widgets.map((w) => w.type))).toEqual(new Set(WIDGET_TYPES));
    expect(QUERY_WIDGETS.every((t) => WIDGET_TYPES.includes(t))).toBe(true);
  });

  it("renders a valid PDF with data, with no data, and with missing results", async () => {
    const withData = new Map(widgets.map((w) => [w.id, result(w)]));
    const pdf = await renderDashboardPdf(input(doc, withData));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2000);
    const empty = new Map(widgets.map((w) => [w.id, "query" in w ? ({ ...result(w)!, rows: [], totals: null } as StudioResult) : null]));
    expect((await renderDashboardPdf(input(doc, empty))).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await renderDashboardPdf(input(doc, new Map()))).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("leaves out pages marked hidePdf, and still prints something when every page is hidden", async () => {
    const visible = dashboardDocSchema.parse({ pages: [{ id: "a", title: "A", widgets: [widget("text", 0)] }, { id: "b", title: "B", hidePdf: true, widgets: [{ ...widget("text", 0), id: "w-b" }] }] });
    const all = dashboardDocSchema.parse({ pages: [{ id: "a", title: "A", hidePdf: true, widgets: [widget("divider", 0)] }] });
    const count = (b: Buffer) => (b.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
    expect(count(await renderDashboardPdf(input(visible, new Map())))).toBe(1);
    expect(count(await renderDashboardPdf(input(all, new Map())))).toBe(1);
  });
});
