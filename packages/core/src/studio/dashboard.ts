/**
 * Running a saved dashboard's widgets: which range, which controls, which compare period. One place, so the member
 * viewer, the client portal, public links and PDF export all work out the numbers the same way.
 */
import { QUERY_WIDGETS, drillQuery, previousPeriod, previousYear, resolveReportPreset, type DashboardDoc, type StudioResult, type StudioWidget } from "@ashniva/shared";
import { todayIn } from "../reports";
import { runStudioQuery } from "./engine";

export interface ViewOptions {
  /** A range chosen by the viewer. Ignored (the dashboard's own range is used) when absent or invalid. */
  from?: string;
  to?: string;
  /** Control values by kind. Ignored for widgets that opted out of that control. */
  controls?: Record<string, string[]>;
  /** Table page, 0-based */
  page?: number;
  refresh?: boolean;
  /** Values clicked to drill into the chart */
  path?: string[];
}

type QueryWidget = Extract<StudioWidget, { query: unknown }>;
export const queryWidgets = (doc: DashboardDoc) => doc.pages.flatMap((p) => p.widgets).filter((w): w is QueryWidget => "query" in w && !!w.query && QUERY_WIDGETS.includes(w.type));

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

/** The range a dashboard shows: the viewer's if it is valid, else the dashboard's own preset. */
export function dashboardRange(doc: DashboardDoc, timezone: string, o: Pick<ViewOptions, "from" | "to"> = {}) {
  const today = todayIn(timezone);
  return o.from && o.to && isoDay.test(o.from) && isoDay.test(o.to) && o.from <= o.to ? { from: o.from, to: o.to } : resolveReportPreset(doc.controls.date.preset, today);
}

export async function runWidget(workspace: { id: string; timezone: string }, doc: DashboardDoc, widget: QueryWidget, o: ViewOptions = {}): Promise<StudioResult> {
  const range = dashboardRange(doc, workspace.timezone, o);
  const mode = doc.controls.date.compare;
  const compareRange = widget.query.compare && mode ? (mode === "previous_year" ? previousYear(range.from, range.to) : previousPeriod(range.from, range.to)) : null;
  const ignored = new Set(widget.ignoreControls ?? []);
  const controls = Object.fromEntries(Object.entries(o.controls ?? {}).filter(([k]) => !ignored.has(k)));
  const size = widget.type === "table" ? widget.display.pageSize : undefined;
  return runStudioQuery(
    workspace.id,
    { query: drillQuery(widget.query, widget.options?.drill, o.path ?? []), range, compareRange, controls, ...(size ? { pageSize: size, offset: (o.page ?? 0) * size } : {}) },
    { calcs: doc.calcs, groupings: doc.groupings, params: doc.params, refresh: o.refresh },
  );
}
