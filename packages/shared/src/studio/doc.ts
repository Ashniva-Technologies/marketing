import { z } from "zod";
import { REPORT_PRESETS } from "../reports";
import { STUDIO_SOURCES, STUDIO_SOURCE_KEYS, GRAINS, type StudioSourceKey } from "./catalog";
import { checkExpr } from "./expr";

export const STUDIO_LIMITS = {
  pages: 10,
  widgetsPerPage: 40,
  /** Longest range a widget may ask for, in days */
  maxRangeDays: 1096,
  /** Website numbers come from raw visits, so they cover less at a time */
  websiteMaxRangeDays: 180,
  maxSeries: 20,
  maxChartPoints: 400,
  tableRows: [25, 50, 100] as const,
  /** Rows kept for a CSV download */
  csvRows: 5000,
  /** Groups the database hands back before we sort and cut */
  maxGroups: 5000,
  statementTimeoutMs: 8000,
  concurrentQueriesPerOrg: 6,
} as const;

/** Dashboards a workspace may keep, by plan. Starter has none (it sees the upgrade card). */
export const DASHBOARDS_PER_WORKSPACE = { TRIAL: 50, STARTER: 0, GROWTH: 10, AGENCY: 50 } as const;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "Ids use letters, digits, dashes and underscores.");
const key = z.string().min(1).max(60);

export const WIDGET_TYPES = ["scorecard", "timeseries", "bar", "stacked_bar", "pie", "table", "funnel", "text", "image", "divider"] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];
/** Widget types that show data from a query */
export const QUERY_WIDGETS: readonly WidgetType[] = ["scorecard", "timeseries", "bar", "stacked_bar", "pie", "table", "funnel"];

export const querySpecSchema = z.object({
  source: z.enum(STUDIO_SOURCE_KEYS),
  /** What to group by. Dates may be bucketed by day, week or month. */
  dims: z.array(z.object({ field: key, grain: z.enum(GRAINS).optional() })).max(2).default([]),
  /** Measure keys, or "calc:<id>" for a calculated field of the dashboard */
  metrics: z.array(key).min(1).max(12),
  filters: z
    .array(z.object({ field: key, op: z.enum(["in", "not_in", "contains", "eq"]), values: z.array(z.string().max(200)).min(1).max(50) }))
    .max(8)
    .default([]),
  sort: z.object({ by: key, dir: z.enum(["asc", "desc"]).default("desc") }).optional(),
  limit: z.number().int().min(1).max(5000).optional(),
  compare: z.boolean().default(false),
});
export type QuerySpec = z.infer<typeof querySpecSchema>;

export const calcSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60),
  source: z.enum(STUDIO_SOURCE_KEYS),
  expr: z.string().max(200),
  format: z.enum(["number", "money", "percent", "ratio"]).default("number"),
});
export type StudioCalc = z.infer<typeof calcSchema>;

export const GROUP_MATCHES = ["contains", "equals", "starts_with", "in"] as const;
export const groupingSchema = z.object({
  id,
  name: z.string().trim().min(1).max(40),
  source: z.enum(STUDIO_SOURCE_KEYS),
  /** The text field being grouped, e.g. campaign */
  field: key,
  rules: z.array(z.object({ label: z.string().trim().min(1).max(40), match: z.enum(GROUP_MATCHES), values: z.array(z.string().trim().min(1).max(100)).min(1).max(50) })).min(1).max(20),
  otherLabel: z.string().trim().min(1).max(40).default("Other"),
});
export type StudioGrouping = z.infer<typeof groupingSchema>;
/** A grouped field is asked for as a dimension named "grp:<id>". */
export const GROUPING_PREFIX = "grp:";

export const CONTROL_KINDS = ["platform", "campaign", "leadSource", "site"] as const;
export const controlsSchema = z.object({
  date: z.object({ preset: z.enum(REPORT_PRESETS).default("30d"), compare: z.enum(["previous_period", "previous_year"]).nullable().default("previous_period") }).default({ preset: "30d", compare: "previous_period" }),
  items: z.array(z.object({ id, kind: z.enum(CONTROL_KINDS), label: z.string().max(40), default: z.array(z.string().max(200)).max(50).default([]) })).max(6).default([]),
});

const layout = z
  .object({ x: z.number().int().min(0).max(11), y: z.number().int().min(0).max(2000), w: z.number().int().min(1).max(12), h: z.number().int().min(1).max(40) })
  .refine((l) => l.x + l.w <= 12, "A widget can't reach past the 12th column.");

const base = { id, title: z.string().max(80).optional(), layout, ignoreControls: z.array(z.string()).max(8).optional() };
const num = { format: z.enum(["number", "money", "percent", "ratio", "minutes"]).optional() };

const widgetSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("scorecard"), query: querySpecSchema, display: z.object({ ...num, sparkline: z.boolean().default(false) }).default({ sparkline: false }) }),
  z.object({ ...base, type: z.literal("timeseries"), query: querySpecSchema, display: z.object({ variant: z.enum(["line", "area"]).default("line"), legend: z.boolean().default(true) }).default({ variant: "line", legend: true }) }),
  z.object({ ...base, type: z.literal("bar"), query: querySpecSchema, display: z.object({ orientation: z.enum(["vertical", "horizontal"]).default("vertical"), legend: z.boolean().default(true) }).default({ orientation: "vertical", legend: true }) }),
  z.object({ ...base, type: z.literal("stacked_bar"), query: querySpecSchema, display: z.object({ orientation: z.enum(["vertical", "horizontal"]).default("vertical"), legend: z.boolean().default(true) }).default({ orientation: "vertical", legend: true }) }),
  z.object({ ...base, type: z.literal("pie"), query: querySpecSchema, display: z.object({ donut: z.boolean().default(true) }).default({ donut: true }) }),
  z.object({ ...base, type: z.literal("table"), query: querySpecSchema, display: z.object({ pageSize: z.union([z.literal(25), z.literal(50), z.literal(100)]).default(25), density: z.enum(["comfortable", "compact"]).default("comfortable") }).default({ pageSize: 25, density: "comfortable" }) }),
  z.object({ ...base, type: z.literal("funnel"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("text"), display: z.object({ markdown: z.string().max(4000).default("") }).default({ markdown: "" }) }),
  z.object({ ...base, type: z.literal("image"), display: z.object({ url: z.string().max(500).default(""), alt: z.string().max(200).default("") }).default({ url: "", alt: "" }) }),
  z.object({ ...base, type: z.literal("divider"), display: z.object({}).default({}) }),
]);
export type StudioWidget = z.infer<typeof widgetSchema>;

const THEME = z
  .object({
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    palette: z.enum(["brand", "categorical", "mono"]).default("brand"),
    surface: z.enum(["cards", "flat"]).default("cards"),
    density: z.enum(["comfortable", "compact"]).default("comfortable"),
    showLogo: z.boolean().default(true),
  })
  .default({ palette: "brand", surface: "cards", density: "comfortable", showLogo: true });

export const dashboardDocSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    theme: THEME,
    controls: controlsSchema.default({ date: { preset: "30d", compare: "previous_period" }, items: [] }),
    calcs: z.array(calcSchema).max(30).default([]),
    groupings: z.array(groupingSchema).max(10).default([]),
    pages: z
      .array(z.object({ id, title: z.string().trim().min(1).max(40), /** Left out of PDFs and scheduled emails */ hidePdf: z.boolean().optional(), widgets: z.array(widgetSchema).max(STUDIO_LIMITS.widgetsPerPage) }))
      .min(1)
      .max(STUDIO_LIMITS.pages),
  })
  .superRefine((doc, ctx) => {
    const calcIds = new Set<string>();
    doc.calcs.forEach((c, i) => {
      if (calcIds.has(c.id)) ctx.addIssue({ code: "custom", path: ["calcs", i, "id"], message: "Two calculated fields share an id." });
      calcIds.add(c.id);
      const measures = new Set(Object.keys(STUDIO_SOURCES[c.source].measures).filter((m) => !STUDIO_SOURCES[c.source].measures[m]!.derived || true));
      const problem = checkExpr(c.expr, measures);
      if (problem) ctx.addIssue({ code: "custom", path: ["calcs", i, "expr"], message: problem });
    });
    const groupIds = new Set<string>();
    doc.groupings.forEach((g, i) => {
      if (groupIds.has(g.id)) ctx.addIssue({ code: "custom", path: ["groupings", i, "id"], message: "Two groupings share an id." });
      groupIds.add(g.id);
      const d = STUDIO_SOURCES[g.source].dims[g.field];
      if (!d || d.type === "date") ctx.addIssue({ code: "custom", path: ["groupings", i, "field"], message: `"${g.field}" can't be grouped into buckets.` });
    });
    const widgetIds = new Set<string>();
    doc.pages.forEach((p, pi) =>
      p.widgets.forEach((w, wi) => {
        if (widgetIds.has(w.id)) ctx.addIssue({ code: "custom", path: ["pages", pi, "widgets", wi, "id"], message: "Two widgets share an id." });
        widgetIds.add(w.id);
        if ("query" in w && w.query) {
          for (const msg of queryProblems(w.query, doc.calcs, w.type, doc.groupings)) ctx.addIssue({ code: "custom", path: ["pages", pi, "widgets", wi, "query"], message: msg });
        }
      }),
    );
  });
export type DashboardDoc = z.infer<typeof dashboardDocSchema>;

/** Everything wrong with a query, in plain words. Empty when it is fine. */
export function queryProblems(q: QuerySpec, calcs: readonly StudioCalc[], widgetType?: WidgetType, groupings: readonly StudioGrouping[] = []): string[] {
  const base = STUDIO_SOURCES[q.source as StudioSourceKey];
  // A grouping of this source is one more text field.
  const src = {
    ...base,
    dims: { ...base.dims, ...Object.fromEntries(groupings.filter((g) => g.source === q.source).map((g) => [`${GROUPING_PREFIX}${g.id}`, { label: g.name, type: "string" as const }])) },
  };
  const out: string[] = [];
  for (const d of q.dims) {
    const meta = src.dims[d.field];
    if (!meta) out.push(`"${d.field}" isn't a field of ${src.label}.`);
    else if (d.grain && meta.type !== "date") out.push(`"${meta.label}" can't be grouped by ${d.grain}.`);
  }
  for (const m of q.metrics) {
    if (m.startsWith("calc:")) {
      const c = calcs.find((x) => x.id === m.slice(5));
      if (!c) out.push(`Calculated field "${m.slice(5)}" doesn't exist.`);
      else if (c.source !== q.source) out.push(`"${c.name}" belongs to a different source.`);
    } else if (!src.measures[m]) out.push(`"${m}" isn't a measure of ${src.label}.`);
  }
  for (const f of q.filters) {
    const meta = src.dims[f.field];
    if (!meta) out.push(`Can't filter by "${f.field}".`);
    else if (meta.type === "date") out.push("Filter dates with the date range, not a filter.");
  }
  if (q.dims.filter((d) => src.dims[d.field]?.type === "date").length > 1) out.push("Only one date field can be used.");
  if (widgetType === "timeseries" && !q.dims.some((d) => src.dims[d.field]?.type === "date")) out.push("A time series needs the date as a field.");
  return out;
}

/** What a viewer's controls mean for a source: the dimension each control filters. */
export const CONTROL_DIM: Record<(typeof CONTROL_KINDS)[number], string> = { platform: "platform", campaign: "campaign", leadSource: "leadSource", site: "site" };

export const dashboardNameSchema = z.object({ name: z.string().trim().min(1, "Give it a name.").max(80), description: z.string().trim().max(300).optional() });
