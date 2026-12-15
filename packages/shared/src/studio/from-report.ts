/** Turns a saved report's settings into the pages of an equivalent dashboard. Same numbers, laid out as widgets. */
import { METRIC_FORMATS } from "../format";
import { DIMENSION_LABELS, type ReportConfig } from "../reports";
import { dashboardDocSchema, type DashboardDoc, type QuerySpec } from "./doc";

const SCORECARDS = 4;

export function reportToDashboardDoc(config: ReportConfig, newId: () => string): DashboardDoc {
  const filters: QuerySpec["filters"] = config.platforms.length ? [{ field: "platform", op: "in", values: [...config.platforms] }] : [];
  const q = (dims: QuerySpec["dims"], metrics: string[], extra: Partial<QuerySpec> = {}): QuerySpec => ({ source: "ads", dims, metrics, filters, compare: false, ...extra });
  const label = (m: string) => METRIC_FORMATS[m]?.label ?? m;

  const widgets: DashboardDoc["pages"][number]["widgets"] = config.metrics.slice(0, SCORECARDS).map((m, i) => ({
    id: newId(),
    type: "scorecard" as const,
    title: label(m),
    layout: { x: i * 3, y: 0, w: 3, h: 3 },
    query: q([], [m], { compare: config.compare }),
    display: { sparkline: false },
  }));
  if (config.chartMetric) {
    widgets.push({
      id: newId(),
      type: "timeseries",
      title: `${label(config.chartMetric)} by day`,
      layout: { x: 0, y: 3, w: 12, h: 6 },
      query: q([{ field: "date", grain: "day" }], [config.chartMetric], { compare: config.compare }),
      display: { variant: "line", legend: false },
    } as DashboardDoc["pages"][number]["widgets"][number]);
  }
  const byDate = config.dimension === "date";
  widgets.push({
    id: newId(),
    type: "table",
    title: `By ${DIMENSION_LABELS[config.dimension].toLowerCase()}`,
    layout: { x: 0, y: config.chartMetric ? 9 : 3, w: 12, h: 9 },
    query: q([byDate ? { field: "date", grain: "day" } : { field: config.dimension }], config.metrics, { sort: byDate ? { by: "date", dir: "asc" } : { by: config.metrics[0]!, dir: "desc" }, compare: config.compare }),
    display: { pageSize: 50 },
  } as DashboardDoc["pages"][number]["widgets"][number]);

  return dashboardDocSchema.parse({
    schemaVersion: 1,
    controls: { date: { preset: config.datePreset, compare: config.compare ? "previous_period" : null }, items: config.platforms.length === 0 ? [{ id: "platform", kind: "platform", label: "Platform" }] : [] },
    pages: [{ id: "overview", title: "Overview", widgets }],
  });
}
