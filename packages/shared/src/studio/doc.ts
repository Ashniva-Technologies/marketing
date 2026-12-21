import { z } from "zod";
import { REPORT_PRESETS } from "../reports";
import { STUDIO_SOURCES, STUDIO_SOURCE_KEYS, GRAINS, type StudioSourceKey } from "./catalog";
import { checkTextFormula, MAX_TEXT_FORMULA } from "./textfx";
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

export const WIDGET_TYPES = ["scorecard", "timeseries", "bar", "stacked_bar", "pie", "table", "funnel", "pivot", "combo", "scatter", "gauge", "bullet", "treemap", "sankey", "waterfall", "boxplot", "candlestick", "timeline", "geo", "custom", "text", "image", "divider", "shape", "button", "embed"] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];
/** Widget types that show data from a query */
export const QUERY_WIDGETS: readonly WidgetType[] = WIDGET_TYPES.filter((t) => !["text", "image", "divider", "shape", "button", "embed"].includes(t));

/** What a chart type needs from its query to draw anything: [fields to group by, numbers]. */
export const WIDGET_NEEDS: Partial<Record<WidgetType, { dims: number; metrics: number }>> = {
  pivot: { dims: 2, metrics: 1 },
  combo: { dims: 1, metrics: 2 },
  scatter: { dims: 1, metrics: 2 },
  treemap: { dims: 1, metrics: 1 },
  geo: { dims: 1, metrics: 1 },
  sankey: { dims: 2, metrics: 1 },
  waterfall: { dims: 1, metrics: 1 },
  boxplot: { dims: 2, metrics: 1 },
  candlestick: { dims: 1, metrics: 4 },
  timeline: { dims: 2, metrics: 1 },
};

export const RULE_OPS = ["gt", "gte", "lt", "lte", "between", "eq"] as const;
export const RULE_TONES = ["good", "bad", "warn"] as const;
/** Extras any chart may carry. Each chart uses the ones that make sense for it. */
export const widgetOptionsSchema = z.object({
  /** Conditional formatting: colour a number when it passes a test */
  rules: z.array(z.object({ metric: key, op: z.enum(RULE_OPS), value: z.number(), to: z.number().optional(), tone: z.enum(RULE_TONES) })).max(10).optional(),
  /** Target lines across a time series, bar or combo chart */
  refs: z.array(z.object({ value: z.number(), label: z.string().max(40).default("") })).max(3).optional(),
  /** Running total along a date axis (counts and money only) */
  cumulative: z.boolean().optional(),
  /** A brush under the chart to zoom into part of it */
  zoom: z.boolean().optional(),
  /** Write each value on the chart */
  labels: z.boolean().optional(),
  /** Viewers may hide and show the metrics */
  optionalMetrics: z.boolean().optional(),
  /** Fields to go down into, one click at a time, after the chart's own field */
  drill: z.array(key).max(4).optional(),
});
export type WidgetOptions = z.infer<typeof widgetOptionsSchema>;
export type WidgetRule = NonNullable<WidgetOptions["rules"]>[number];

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
  /** Numbers from a second source beside the first's, joined on the same fields (date, platform, campaign) */
  blend: z.object({ source: z.enum(STUDIO_SOURCE_KEYS), metrics: z.array(key).min(1).max(6) }).optional(),
});
/** The fields two sources can be joined on. */
export const BLEND_DIMS = ["date", "platform", "campaign"] as const;
export type QuerySpec = z.infer<typeof querySpecSchema>;

export const calcSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60),
  source: z.enum(STUDIO_SOURCE_KEYS),
  expr: z.string().max(200),
  format: z.enum(["number", "money", "percent", "ratio"]).default("number"),
});
export type StudioCalc = z.infer<typeof calcSchema>;

export const GROUP_MATCHES = ["contains", "equals", "starts_with", "ends_with", "in", "regex"] as const;
export const groupingSchema = z.object({
  id,
  name: z.string().trim().min(1).max(40),
  source: z.enum(STUDIO_SOURCE_KEYS),
  /** The text field being grouped, e.g. campaign */
  field: key,
  rules: z.array(z.object({ label: z.string().trim().min(1).max(40), match: z.enum(GROUP_MATCHES), values: z.array(z.string().trim().min(1).max(100)).min(1).max(50) })).max(20).default([]),
  /** A text or date formula in place of buckets */
  formula: z.string().max(MAX_TEXT_FORMULA).optional(),
  otherLabel: z.string().trim().min(1).max(40).default("Other"),
});
export type StudioGrouping = z.infer<typeof groupingSchema>;
/** A grouped field is asked for as a dimension named "grp:<id>". */
export const GROUPING_PREFIX = "grp:";

export const CONTROL_KINDS = ["platform", "campaign", "leadSource", "site", "field", "input", "range", "dimension"] as const;
/** The controls that are just an on/off switch; the others are set up with a field or a number. */
export const SIMPLE_CONTROLS = ["platform", "campaign", "leadSource", "site"] as const;
export const controlsSchema = z.object({
  date: z.object({ preset: z.enum(REPORT_PRESETS).default("30d"), compare: z.enum(["previous_period", "previous_year"]).nullable().default("previous_period") }).default({ preset: "30d", compare: "previous_period" }),
  items: z.array(z.object({ id, kind: z.enum(CONTROL_KINDS), label: z.string().max(40), default: z.array(z.string().max(200)).max(50).default([]), source: z.enum(STUDIO_SOURCE_KEYS).optional(), field: key.optional(), metric: key.optional(), max: z.number().positive().optional(), fields: z.array(key).max(12).optional() })).max(12).default([]),
});

const layout = z
  .object({ x: z.number().int().min(0).max(11), y: z.number().int().min(0).max(2000), w: z.number().int().min(1).max(12), h: z.number().int().min(1).max(40) })
  .refine((l) => l.x + l.w <= 12, "A widget can't reach past the 12th column.");

const base = { id, title: z.string().max(80).optional(), layout, ignoreControls: z.array(z.string()).max(8).optional(), options: widgetOptionsSchema.optional() };
const num = { format: z.enum(["number", "money", "percent", "ratio", "minutes"]).optional() };

const widgetSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("scorecard"), query: querySpecSchema, display: z.object({ ...num, sparkline: z.boolean().default(false) }).default({ sparkline: false }) }),
  z.object({ ...base, type: z.literal("timeseries"), query: querySpecSchema, display: z.object({ variant: z.enum(["line", "area"]).default("line"), legend: z.boolean().default(true) }).default({ variant: "line", legend: true }) }),
  z.object({ ...base, type: z.literal("bar"), query: querySpecSchema, display: z.object({ orientation: z.enum(["vertical", "horizontal"]).default("vertical"), legend: z.boolean().default(true) }).default({ orientation: "vertical", legend: true }) }),
  z.object({ ...base, type: z.literal("stacked_bar"), query: querySpecSchema, display: z.object({ orientation: z.enum(["vertical", "horizontal"]).default("vertical"), legend: z.boolean().default(true) }).default({ orientation: "vertical", legend: true }) }),
  z.object({ ...base, type: z.literal("pie"), query: querySpecSchema, display: z.object({ donut: z.boolean().default(true) }).default({ donut: true }) }),
  z.object({ ...base, type: z.literal("table"), query: querySpecSchema, display: z.object({ pageSize: z.union([z.literal(25), z.literal(50), z.literal(100)]).default(25), density: z.enum(["comfortable", "compact"]).default("comfortable") }).default({ pageSize: 25, density: "comfortable" }) }),
  z.object({ ...base, type: z.literal("funnel"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("pivot"), query: querySpecSchema, display: z.object({ heat: z.boolean().default(false) }).default({ heat: false }) }),
  z.object({ ...base, type: z.literal("combo"), query: querySpecSchema, display: z.object({ rightAxis: z.boolean().default(true), legend: z.boolean().default(true) }).default({ rightAxis: true, legend: true }) }),
  z.object({ ...base, type: z.literal("scatter"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("gauge"), query: querySpecSchema, display: z.object({ ...num, max: z.number().positive().default(100), target: z.number().optional() }).default({ max: 100 }) }),
  z.object({ ...base, type: z.literal("bullet"), query: querySpecSchema, display: z.object({ ...num, max: z.number().positive().default(100), target: z.number().optional() }).default({ max: 100 }) }),
  z.object({ ...base, type: z.literal("treemap"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("geo"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("sankey"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("waterfall"), query: querySpecSchema, display: z.object({ total: z.boolean().default(true) }).default({ total: true }) }),
  z.object({ ...base, type: z.literal("boxplot"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("candlestick"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("timeline"), query: querySpecSchema, display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("text"), display: z.object({ markdown: z.string().max(4000).default("") }).default({ markdown: "" }) }),
  z.object({ ...base, type: z.literal("image"), display: z.object({ url: z.string().max(500).default(""), alt: z.string().max(200).default("") }).default({ url: "", alt: "" }) }),
  z.object({ ...base, type: z.literal("custom"), query: querySpecSchema, display: z.object({ url: z.string().max(500).default("") }).default({ url: "" }) }),
  z.object({ ...base, type: z.literal("divider"), display: z.object({}).default({}) }),
  z.object({ ...base, type: z.literal("shape"), display: z.object({ shape: z.enum(["rectangle", "circle", "line"]).default("rectangle"), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#e8704e"), fill: z.boolean().default(true) }).default({ shape: "rectangle", color: "#e8704e", fill: true }) }),
  z.object({ ...base, type: z.literal("button"), display: z.object({ label: z.string().max(40).default("Open"), url: z.string().max(500).default(""), pageId: z.string().max(40).default("") }).default({ label: "Open", url: "", pageId: "" }) }),
  z.object({ ...base, type: z.literal("embed"), display: z.object({ url: z.string().max(500).default("") }).default({ url: "" }) }),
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
    /** Numbers formulas can use as {p_key}; "viewers" lets whoever reads the dashboard change them */
    params: z.array(z.object({ key: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,30}$/, "Parameter names use letters, digits and underscores."), label: z.string().trim().min(1).max(40), value: z.number(), viewers: z.boolean().default(true) })).max(10).default([]),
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
      const problem = checkExpr(c.expr, new Set([...measures, ...doc.params.map((p) => `p_${p.key}`)]));
      if (problem) ctx.addIssue({ code: "custom", path: ["calcs", i, "expr"], message: problem });
    });
    const groupIds = new Set<string>();
    doc.groupings.forEach((g, i) => {
      if (groupIds.has(g.id)) ctx.addIssue({ code: "custom", path: ["groupings", i, "id"], message: "Two groupings share an id." });
      groupIds.add(g.id);
      const d = STUDIO_SOURCES[g.source].dims[g.field];
      if (g.formula !== undefined) {
        const problem = checkTextFormula(g.formula, new Set(Object.keys(STUDIO_SOURCES[g.source].dims)));
        if (problem) ctx.addIssue({ code: "custom", path: ["groupings", i, "formula"], message: problem });
      } else if (!d || d.type === "date") ctx.addIssue({ code: "custom", path: ["groupings", i, "field"], message: `"${g.field}" can't be grouped into buckets.` });
      else if (!g.rules.length) ctx.addIssue({ code: "custom", path: ["groupings", i, "rules"], message: "Add at least one bucket." });
    });
    doc.controls.items.forEach((c, i) => {
      const bad = (message: string) => ctx.addIssue({ code: "custom", path: ["controls", "items", i], message });
      const src = c.source ? STUDIO_SOURCES[c.source] : null;
      const textField = (f: string | undefined) => !!f && !!src && Object.hasOwn(src.dims, f) && src.dims[f]!.type !== "date";
      if ((c.kind === "field" || c.kind === "input") && !textField(c.field)) bad("Pick the field this control filters.");
      if (c.kind === "range" && !(src && c.metric && Object.hasOwn(src.measures, c.metric) && c.max)) bad("Pick the number and the highest value for the slider.");
      if (c.kind === "dimension" && !(c.fields?.length && c.fields.every(textField))) bad("Pick the fields viewers can switch between.");
    });
    const widgetIds = new Set<string>();
    doc.pages.forEach((p, pi) =>
      p.widgets.forEach((w, wi) => {
        if (widgetIds.has(w.id)) ctx.addIssue({ code: "custom", path: ["pages", pi, "widgets", wi, "id"], message: "Two widgets share an id." });
        widgetIds.add(w.id);
        if ("query" in w && w.query) {
          for (const f of w.options?.drill ?? []) {
            const dim = STUDIO_SOURCES[w.query.source].dims[f];
            if (!dim || dim.type === "date") ctx.addIssue({ code: "custom", path: ["pages", pi, "widgets", wi, "options"], message: `Can't drill into "${f}".` });
          }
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
  const needs = widgetType ? WIDGET_NEEDS[widgetType] : undefined;
  if (q.blend) {
    const other = STUDIO_SOURCES[q.blend.source as StudioSourceKey];
    for (const d of q.dims) if (!(BLEND_DIMS as readonly string[]).includes(d.field) || !Object.hasOwn(other.dims, d.field)) out.push(`Two sources can only be joined by date, platform or campaign, when both have it.`);
    for (const m of q.blend.metrics) if (!Object.hasOwn(other.measures, m)) out.push(`"${m}" isn't a measure of ${other.label}.`);
  }
  if (needs && q.dims.length < needs.dims) out.push(needs.dims > 1 ? "This chart needs two fields to group by." : "This chart needs a field to group by.");
  if (needs && q.metrics.length < needs.metrics) out.push(`This chart needs ${needs.metrics} numbers.`);
  if (widgetType === "timeline" && src.dims[q.dims[1]?.field ?? ""]?.type !== "date") out.push("A timeline's second field is the date.");
  if (widgetType === "timeseries" && !q.dims.some((d) => src.dims[d.field]?.type === "date")) out.push("A time series needs the date as a field.");
  return out;
}

export type StudioControl = DashboardDoc["controls"]["items"][number];
/**
 * The name a control's value travels under: a field name filters to those values; "~field" matches part of the text;
 * ">metric" keeps rows at least that big; "@source" picks which field that source's charts group by.
 */
export const controlKey = (c: StudioControl): string =>
  c.kind === "field" ? (c.field ?? "") : c.kind === "input" ? `~${c.field ?? ""}` : c.kind === "range" ? `>${c.metric ?? ""}` : c.kind === "dimension" ? `@${c.source ?? ""}` : c.kind;

/** The parameter values to calculate with: the viewer's where they may change one, else the dashboard's. */
export function paramValues(params: DashboardDoc["params"], controls: Record<string, string[] | undefined> = {}): Record<string, number> {
  return Object.fromEntries(
    params.map((p) => {
      const raw = p.viewers ? controls[`=${p.key}`]?.[0] : undefined;
      const n = raw === undefined || raw === "" ? NaN : Number(raw);
      return [`p_${p.key}`, Number.isFinite(n) ? n : p.value];
    }),
  );
}

/** Only the values of controls the dashboard actually has: what an outsider holding a link may change. */
export function dashboardControls(doc: DashboardDoc, values: Record<string, string[] | undefined>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  // The four named filters are what a link with filters has always accepted.
  for (const k of SIMPLE_CONTROLS) if (Object.hasOwn(values, k) && values[k]) out[k] = values[k];
  for (const p of doc.params) if (p.viewers && Object.hasOwn(values, `=${p.key}`) && values[`=${p.key}`]) out[`=${p.key}`] = values[`=${p.key}`]!;
  for (const c of doc.controls.items) {
    const k = controlKey(c);
    const v = Object.hasOwn(values, k) ? values[k] : undefined;
    if (v && (c.kind !== "dimension" || c.fields?.includes(v[0] ?? ""))) out[k] = v;
  }
  return out;
}

export const dashboardNameSchema = z.object({ name: z.string().trim().min(1, "Give it a name.").max(80), description: z.string().trim().max(300).optional() });

/**
 * The query after going `path` levels down: the next field takes the first field's place, and what was clicked on the way
 * becomes filters. Only the chart's own drill fields can be reached.
 */
export function drillQuery(query: QuerySpec, drill: readonly string[] | undefined, path: readonly string[]): QuerySpec {
  const first = query.dims[0]?.field;
  if (!first || !drill?.length || !path.length) return query;
  const chain = [first, ...drill];
  const depth = Math.min(path.length, drill.length);
  const picked = path.slice(0, depth).map((v, i) => ({ field: chain[i]!, op: "eq" as const, values: [v] }));
  return {
    ...query,
    dims: [{ field: chain[depth]! }, ...query.dims.slice(1)],
    filters: [...query.filters, ...picked],
    sort: query.sort && query.sort.by !== first ? query.sort : undefined,
  };
}
