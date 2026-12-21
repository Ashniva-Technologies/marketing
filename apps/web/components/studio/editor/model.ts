import { STUDIO_SOURCES, type DashboardDoc, type QuerySpec, type StudioSourceKey, type StudioWidget, type WidgetType } from "@ashniva/shared";
import { newId } from "../templates";

export type Page = DashboardDoc["pages"][number];

export const WIDGET_INFO: Record<WidgetType, { label: string; group: "Numbers" | "Charts" | "Tables" | "Content"; w: number; h: number; minW: number; minH: number; hint: string }> = {
  scorecard: { label: "Scorecard", group: "Numbers", w: 3, h: 3, minW: 2, minH: 2, hint: "One big number with its change" },
  timeseries: { label: "Time series", group: "Charts", w: 6, h: 6, minW: 3, minH: 4, hint: "Lines or area over time" },
  bar: { label: "Bar chart", group: "Charts", w: 6, h: 6, minW: 3, minH: 4, hint: "Compare groups" },
  stacked_bar: { label: "Stacked bars", group: "Charts", w: 6, h: 6, minW: 3, minH: 4, hint: "Parts of a total" },
  pie: { label: "Pie / donut", group: "Charts", w: 4, h: 6, minW: 3, minH: 4, hint: "Share of a total" },
  table: { label: "Table", group: "Tables", w: 12, h: 8, minW: 4, minH: 4, hint: "Rows with several numbers" },
  funnel: { label: "Funnel", group: "Charts", w: 4, h: 6, minW: 3, minH: 4, hint: "Stage by stage drop-off" },
  pivot: { label: "Pivot table", group: "Tables", w: 8, h: 8, minW: 4, minH: 4, hint: "Rows against columns" },
  combo: { label: "Combo chart", group: "Charts", w: 6, h: 6, minW: 4, minH: 4, hint: "Bars with a line, two axes" },
  scatter: { label: "Scatter / bubble", group: "Charts", w: 6, h: 6, minW: 3, minH: 4, hint: "Two numbers against each other" },
  gauge: { label: "Gauge", group: "Numbers", w: 3, h: 5, minW: 3, minH: 4, hint: "One number against a maximum" },
  bullet: { label: "Bullet", group: "Numbers", w: 4, h: 3, minW: 3, minH: 2, hint: "One number against a target" },
  treemap: { label: "Treemap", group: "Charts", w: 6, h: 6, minW: 3, minH: 4, hint: "Share as sized boxes" },
  sankey: { label: "Sankey", group: "Charts", w: 8, h: 7, minW: 4, minH: 5, hint: "Flow from one field to another" },
  waterfall: { label: "Waterfall", group: "Charts", w: 6, h: 6, minW: 3, minH: 4, hint: "How parts add up to a total" },
  boxplot: { label: "Box plot", group: "Charts", w: 6, h: 6, minW: 3, minH: 4, hint: "Spread of daily values" },
  candlestick: { label: "Candlestick", group: "Charts", w: 8, h: 6, minW: 4, minH: 4, hint: "Four numbers: open, high, low, close" },
  timeline: { label: "Timeline", group: "Charts", w: 8, h: 6, minW: 4, minH: 4, hint: "When each one was active" },
  geo: { label: "World map", group: "Charts", w: 8, h: 7, minW: 4, minH: 4, hint: "Countries shaded by a number" },
  custom: { label: "Custom visual", group: "Charts", w: 6, h: 6, minW: 3, minH: 3, hint: "Your own chart, from a web page" },
  text: { label: "Text", group: "Content", w: 6, h: 3, minW: 2, minH: 2, hint: "Notes for the reader" },
  image: { label: "Image", group: "Content", w: 4, h: 5, minW: 2, minH: 2, hint: "A logo or picture by link" },
  divider: { label: "Divider", group: "Content", w: 12, h: 1, minW: 2, minH: 1, hint: "A line between sections" },
  shape: { label: "Shape", group: "Content", w: 3, h: 3, minW: 1, minH: 1, hint: "A box, circle or line" },
  button: { label: "Button", group: "Content", w: 3, h: 2, minW: 2, minH: 1, hint: "Opens a page or a link" },
  embed: { label: "Embed", group: "Content", w: 6, h: 8, minW: 3, minH: 4, hint: "Another site in a frame" },
};

/** The first measure and dimension a fresh widget of this source should use. */
const START: Record<StudioSourceKey, { metric: string; metrics: string[]; dim: string; funnel: string[] }> = {
  ads: { metric: "spend", metrics: ["spend", "clicks", "conversions"], dim: "platform", funnel: ["impressions", "clicks", "conversions"] },
  leads: { metric: "leads", metrics: ["leads", "qualified", "won"], dim: "platform", funnel: ["leads", "contacted", "qualified", "won"] },
  lead_roi: { metric: "spend", metrics: ["spend", "leads", "won"], dim: "campaign", funnel: ["leads", "won"] },
  website: { metric: "visitors", metrics: ["visitors", "sessions", "formSubmits"], dim: "channel", funnel: ["visitors", "sessions", "formSubmits"] },
  calls: { metric: "calls", metrics: ["calls", "answered", "missed"], dim: "outcome", funnel: ["calls", "answered", "qualified"] },
  offline_sales: { metric: "revenue", metrics: ["orders", "revenue", "customers"], dim: "channel", funnel: ["orders", "customers", "newCustomers"] },
  analytics: { metric: "sessions", metrics: ["sessions", "engagedSessions", "keyEvents"], dim: "channelGroup", funnel: ["sessions", "engagedSessions", "keyEvents"] },
  search: { metric: "clicks", metrics: ["clicks", "impressions", "position"], dim: "query", funnel: ["impressions", "clicks"] },
  shopify: { metric: "revenue", metrics: ["orders", "revenue", "newCustomers"], dim: "channel", funnel: ["orders", "newCustomers"] },
  imports: { metric: "value1", metrics: ["value1", "value2", "value3"], dim: "category", funnel: ["value1", "value2"] },
};

/** A second text field, for charts that go from one field to another. */
const SECOND: Record<StudioSourceKey, string> = { ads: "campaignStatus", leads: "status", lead_roi: "campaign", website: "device", calls: "intent", offline_sales: "location", analytics: "medium", search: "page", shopify: "utmSource", imports: "subcategory" };

export const isQueryType = (t: WidgetType) => !["text", "image", "divider", "shape", "button", "embed"].includes(t);

export function defaultWidget(type: WidgetType, source: StudioSourceKey, y: number): StudioWidget {
  const info = WIDGET_INFO[type];
  const s = START[source];
  const base = { id: newId(), layout: { x: 0, y, w: info.w, h: info.h } };
  const query = (over: Partial<QuerySpec>): QuerySpec => ({ source, dims: [], metrics: [s.metric], filters: [], compare: false, ...over });
  switch (type) {
    case "scorecard": return { ...base, type, title: STUDIO_SOURCES[source].measures[s.metric]!.label, query: query({ compare: true }), display: { sparkline: false } };
    case "timeseries": return { ...base, type, title: "Over time", query: query({ dims: [{ field: "date" }], sort: { by: "date", dir: "asc" } }), display: { variant: "line", legend: true } };
    case "bar": return { ...base, type, title: "By group", query: query({ dims: [{ field: s.dim }], limit: 10 }), display: { orientation: "vertical", legend: true } };
    case "stacked_bar": return { ...base, type, title: "By group", query: query({ dims: [{ field: s.dim }], metrics: s.metrics.slice(0, 2), limit: 10 }), display: { orientation: "vertical", legend: true } };
    case "pie": return { ...base, type, title: "Share", query: query({ dims: [{ field: s.dim }], limit: 8 }), display: { donut: true } };
    case "table": return { ...base, type, title: "Details", query: query({ dims: [{ field: ["ads", "lead_roi", "calls", "offline_sales"].includes(source) ? "campaign" : s.dim }], metrics: s.metrics, sort: { by: s.metric, dir: "desc" } }), display: { pageSize: 25, density: "comfortable" } };
    case "funnel": return { ...base, type, title: "Funnel", query: query({ metrics: s.funnel }), display: {} };
    case "pivot": return { ...base, type, title: "Pivot", query: query({ dims: [{ field: s.dim }, { field: "date", grain: "month" }] }), display: { heat: false } };
    case "combo": return { ...base, type, title: "Volume and rate", query: query({ dims: [{ field: "date", grain: "week" }], metrics: s.metrics.slice(0, 2), sort: { by: "date", dir: "asc" } }), display: { rightAxis: true, legend: true } };
    case "scatter": return { ...base, type, title: "Compare two numbers", query: query({ dims: [{ field: s.dim }], metrics: s.metrics.slice(0, 2), limit: 50 }), display: {} };
    case "gauge": return { ...base, type, title: STUDIO_SOURCES[source].measures[s.metric]!.label, query: query({}), display: { max: 100 } };
    case "bullet": return { ...base, type, title: STUDIO_SOURCES[source].measures[s.metric]!.label, query: query({}), display: { max: 100 } };
    case "treemap": return { ...base, type, title: "Share", query: query({ dims: [{ field: s.dim }], limit: 20 }), display: {} };
    case "sankey": return { ...base, type, title: "Flow", query: query({ dims: [{ field: s.dim }, { field: SECOND[source] }] }), display: {} };
    case "waterfall": return { ...base, type, title: "Build-up", query: query({ dims: [{ field: s.dim }], limit: 10 }), display: { total: true } };
    case "boxplot": return { ...base, type, title: "Daily spread", query: query({ dims: [{ field: s.dim }, { field: "date", grain: "day" }] }), display: {} };
    case "candlestick": {
      const four = Object.keys(STUDIO_SOURCES[source].measures).slice(0, 4);
      return { ...base, type, title: "Open, high, low, close", query: query({ dims: [{ field: "date", grain: "week" }], metrics: four.length === 4 ? four : [...four, ...Array<string>(4 - four.length).fill(s.metric)], sort: { by: "date", dir: "asc" } }), display: {} };
    }
    case "timeline": return { ...base, type, title: "Active periods", query: query({ dims: [{ field: s.dim }, { field: "date", grain: "day" }] }), display: {} };
    case "geo": return { ...base, type, title: "By country", query: query({ dims: [{ field: s.dim }], limit: 200 }), display: {} };
    case "custom": return { ...base, type, title: "Custom visual", query: query({ dims: [{ field: s.dim }], limit: 20 }), display: { url: "/visuals/example.html" } };
    case "text": return { ...base, type, display: { markdown: "# Heading\nWrite a note for the reader." } };
    case "image": return { ...base, type, display: { url: "", alt: "" } };
    case "divider": return { ...base, type, display: {} };
    case "shape": return { ...base, type, display: { shape: "rectangle", color: "#e8704e", fill: true } };
    case "button": return { ...base, type, display: { label: "Open", url: "", pageId: "" } };
    case "embed": return { ...base, type, display: { url: "" } };
  }
}

/** Where a new widget goes: below everything on the page. */
export const nextFreeY = (page: Page) => page.widgets.reduce((m, w) => Math.max(m, w.layout.y + w.layout.h), 0);

const mapPage = (doc: DashboardDoc, pageId: string, f: (p: Page) => Page): DashboardDoc => ({ ...doc, pages: doc.pages.map((p) => (p.id === pageId ? f(p) : p)) });

export const addWidget = (doc: DashboardDoc, pageId: string, w: StudioWidget) => mapPage(doc, pageId, (p) => ({ ...p, widgets: [...p.widgets, w] }));
export const removeWidget = (doc: DashboardDoc, pageId: string, id: string) => mapPage(doc, pageId, (p) => ({ ...p, widgets: p.widgets.filter((w) => w.id !== id) }));
export const updateWidget = (doc: DashboardDoc, pageId: string, id: string, f: (w: StudioWidget) => StudioWidget) => mapPage(doc, pageId, (p) => ({ ...p, widgets: p.widgets.map((w) => (w.id === id ? f(w) : w)) }));

/** A copy placed under the page's content, with a fresh id. */
export const cloneWidget = (w: StudioWidget, y: number): StudioWidget => ({ ...structuredClone(w), id: newId(), layout: { ...w.layout, x: 0, y } });

export interface GridItem { i: string; x: number; y: number; w: number; h: number }

/** Applies a layout the grid reports; returns the same doc when nothing moved so no history entry is made. */
export function applyLayout(doc: DashboardDoc, pageId: string, items: readonly GridItem[]): DashboardDoc {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return doc;
  const by = new Map(items.map((l) => [l.i, l]));
  let changed = false;
  const widgets = page.widgets.map((w) => {
    const l = by.get(w.id);
    if (!l) return w;
    const next = { x: Math.max(0, Math.min(11, l.x)), y: Math.max(0, l.y), w: Math.max(1, Math.min(12, l.w)), h: Math.max(1, l.h) };
    next.w = Math.min(next.w, 12 - next.x);
    if (next.x === w.layout.x && next.y === w.layout.y && next.w === w.layout.w && next.h === w.layout.h) return w;
    changed = true;
    return { ...w, layout: next } as StudioWidget;
  });
  return changed ? mapPage(doc, pageId, (p) => ({ ...p, widgets })) : doc;
}

/** Arrow-key nudge: move by one grid unit, or resize with `resize`. */
export function nudge(w: StudioWidget, dx: number, dy: number, resize: boolean): StudioWidget["layout"] {
  const { x, y, w: width, h } = w.layout;
  if (resize) {
    const info = WIDGET_INFO[w.type];
    return { x, y, w: Math.max(info.minW, Math.min(12 - x, width + dx)), h: Math.max(info.minH, h + dy) };
  }
  return { x: Math.max(0, Math.min(12 - width, x + dx)), y: Math.max(0, y + dy), w: width, h };
}

/** Changing source starts the widget's query over, since fields differ between sources. */
export function withSource(w: Extract<StudioWidget, { query: unknown }>, source: StudioSourceKey): StudioWidget {
  const fresh = defaultWidget(w.type, source, 0) as typeof w;
  return { ...w, query: { ...fresh.query, compare: w.query.compare } } as StudioWidget;
}
