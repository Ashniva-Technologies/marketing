import { STUDIO_SOURCES, type DashboardDoc, type QuerySpec, type StudioSourceKey, type StudioWidget } from "@ashniva/shared";
import { newId } from "../templates";
import { defaultWidget, type Page } from "./model";

const MAX_PAGES = 10;

/** Moves a page one place left (-1) or right (+1). */
export function movePage(doc: DashboardDoc, id: string, dir: -1 | 1): DashboardDoc {
  const i = doc.pages.findIndex((p) => p.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= doc.pages.length) return doc;
  const pages = [...doc.pages];
  [pages[i], pages[j]] = [pages[j]!, pages[i]!];
  return { ...doc, pages };
}

/** A copy of a page right after it, with fresh ids, or the same doc at the page limit. */
export function duplicatePage(doc: DashboardDoc, id: string): { doc: DashboardDoc; pageId: string | null } {
  const i = doc.pages.findIndex((p) => p.id === id);
  if (i < 0 || doc.pages.length >= MAX_PAGES) return { doc, pageId: null };
  const src = doc.pages[i]!;
  const copy: Page = { ...structuredClone(src), id: newId("p"), title: `${src.title} copy`.slice(0, 40), widgets: src.widgets.map((w) => ({ ...structuredClone(w), id: newId() }) as StudioWidget) };
  const pages = [...doc.pages];
  pages.splice(i + 1, 0, copy);
  return { doc: { ...doc, pages }, pageId: copy.id };
}

export function setPageHidePdf(doc: DashboardDoc, id: string, hide: boolean): DashboardDoc {
  return { ...doc, pages: doc.pages.map((p) => (p.id === id ? (hide ? { ...p, hidePdf: true } : { id: p.id, title: p.title, widgets: p.widgets }) : p)) };
}

export function deletePage(doc: DashboardDoc, id: string): DashboardDoc {
  return doc.pages.length <= 1 ? doc : { ...doc, pages: doc.pages.filter((p) => p.id !== id) };
}

/**
 * A widget made by clicking or dragging a field in the Data tab.
 * A measure becomes a scorecard; a date field with a measure a time series; any other field a bar by that field.
 * With `into` (the selected widget) the field is added to that widget's query instead, when it can take it.
 */
export function widgetFromField(source: StudioSourceKey, field: { kind: "measure" | "dim"; key: string }, y: number, into?: StudioWidget | null): { widget: StudioWidget; added: boolean } {
  const meta = STUDIO_SOURCES[source];
  if (into && "query" in into && into.query && into.query.source === source) {
    const q: QuerySpec = into.query;
    if (field.kind === "measure" && !q.metrics.includes(field.key) && q.metrics.length < 12 && into.type !== "scorecard") return { widget: { ...into, query: { ...q, metrics: [...q.metrics, field.key] } } as StudioWidget, added: true };
    if (field.kind === "dim" && q.dims.length < 2 && !q.dims.some((d) => d.field === field.key) && into.type !== "scorecard" && into.type !== "funnel") return { widget: { ...into, query: { ...q, dims: [...q.dims, { field: field.key }] } } as StudioWidget, added: true };
  }
  if (field.kind === "measure") {
    const w = defaultWidget("scorecard", source, y) as Extract<StudioWidget, { type: "scorecard" }>;
    return { widget: { ...w, title: meta.measures[field.key]?.label ?? field.key, query: { ...w.query, metrics: [field.key] } }, added: false };
  }
  const isDate = meta.dims[field.key]?.type === "date";
  const base = defaultWidget(isDate ? "timeseries" : "bar", source, y) as Extract<StudioWidget, { type: "timeseries" | "bar" }>;
  const metric = base.query.metrics[0]!;
  return { widget: { ...base, title: `${meta.measures[metric]?.label ?? metric} by ${meta.dims[field.key]?.label.toLowerCase() ?? field.key}`, query: { ...base.query, dims: [isDate ? { field: field.key, grain: "day" as const } : { field: field.key }], ...(isDate ? { sort: { by: field.key, dir: "asc" as const } } : {}) } }, added: false };
}
