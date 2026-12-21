"use client";

import type { StudioResult, StudioWidget } from "@ashniva/shared";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { Brush, LabelList, ReferenceLine, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Area, AreaChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { formatDim, formatValue, SERIES_COLORS } from "../format";
import { cumulate, toneOf, TONE_CLASS } from "./chart-data";
import { BoxplotView, CandlestickView, ComboView, GaugeView, PivotView, SankeyView, ScatterView, TimelineView, TreemapView, WaterfallView } from "./more-charts";
import { CustomVisual } from "./custom-visual";
import { GeoView } from "./geo-view";

interface Props {
  widget: StudioWidget;
  result: StudioResult;
  /** A value of the grouped field was clicked (cross-filter and drill-down) */
  onPick?: (value: string) => void;
  /** table paging */
  onPage?: (page: number) => void;
  page?: number;
}

const axis = { fontSize: 11, fill: "var(--muted-foreground)" } as const;

/** Rows as objects keyed by column, for recharts. __raw keeps the first field's own value for clicks. */
function toRecords(result: StudioResult) {
  return result.rows.map((r) => ({ __raw: String(r[0] ?? ""), ...Object.fromEntries(result.columns.map((c, i) => [c.key, c.kind === "dim" ? formatDim(String(r[i] ?? ""), c.format) : r[i]])) }) as Record<string, unknown> & { __raw: string });
}

/** [field, series, number] rows as one row per field value with a column per series (the 8 biggest). */
export function breakdown(r: StudioResult): StudioResult {
  const [dim, by, metric] = r.columns;
  const size = new Map<string, number>();
  for (const row of r.rows) size.set(String(row[1]), (size.get(String(row[1])) ?? 0) + (Number(row[2]) || 0));
  const series = [...size].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);
  const groups = new Map<string, Record<string, number>>();
  for (const row of r.rows) {
    const g = groups.get(String(row[0])) ?? {};
    g[String(row[1])] = Number(row[2]) || 0;
    groups.set(String(row[0]), g);
  }
  const keys = [...groups.keys()];
  if (dim!.format === "date") keys.sort();
  return {
    ...r,
    columns: [dim!, ...series.map((s, i) => ({ ...metric!, key: `s${i}`, label: formatDim(s, by!.format) }))],
    rows: keys.map((k) => [k, ...series.map((s) => groups.get(k)![s] ?? 0)]),
    totals: null,
    compare: null,
  };
}

function hideColumns(r: StudioResult, hidden: string[]): StudioResult {
  const keep = r.columns.map((c, i) => (hidden.includes(c.key) ? -1 : i)).filter((i) => i >= 0);
  if (keep.length === r.columns.length) return r;
  const dims = r.columns.filter((c) => c.kind === "dim").length;
  return { ...r, columns: keep.map((i) => r.columns[i]!), rows: r.rows.map((row) => keep.map((i) => row[i]!)), totals: r.totals ? keep.filter((i) => i >= dims).map((i) => r.totals![i - dims]!) : null };
}

export function WidgetView({ widget, result: given, onPage, page = 0, onPick }: Props) {
  const [hidden, setHidden] = useState<string[]>([]);
  // A second field on a bar or line chart becomes one series per value.
  const split = (widget.type === "bar" || widget.type === "stacked_bar" || widget.type === "timeseries") && given.columns.filter((c) => c.kind === "dim").length === 2 ? breakdown(given) : given;
  const chosen = widget.options?.optionalMetrics ? hideColumns(split, hidden) : split;
  const result = widget.options?.cumulative && "query" in widget ? cumulate(widget.query.source, chosen) : chosen;
  const picker = widget.options?.optionalMetrics ? split.columns.filter((c) => c.kind === "metric") : [];
  const body = <ChartBody widget={widget} result={result} page={page} onPage={onPage} onPick={onPick} />;
  if (picker.length < 2) return body;
  return (
    <div className="flex h-full min-h-0 flex-col gap-1">
      <div className="flex flex-wrap gap-1" data-no-export>
        {picker.map((m) => {
          const on = !hidden.includes(m.key);
          return (
            <button key={m.key} type="button" aria-pressed={on} onClick={() => setHidden(on ? (hidden.length + 1 < picker.length ? [...hidden, m.key] : hidden) : hidden.filter((k) => k !== m.key))} className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", on ? "bg-muted" : "text-muted-foreground opacity-60")}>
              {m.label}
            </button>
          );
        })}
      </div>
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  );
}

function ChartBody({ widget, result, onPage, page = 0, onPick }: Props) {
  const dims = result.columns.filter((c) => c.kind === "dim");
  const metrics = result.columns.filter((c) => c.kind === "metric");
  const cur = result.currency;
  const fmt = (v: unknown, i = 0) => formatValue(v as number, metrics[i]?.format ?? "number", cur, { short: true });

  switch (widget.type) {
    case "scorecard": {
      const m = metrics[0];
      // Totals hold the metrics only; a row holds the dimensions first.
      const value = result.totals?.[0] ?? result.rows[0]?.[dims.length] ?? null;
      const prev = result.compare?.totals?.[0] ?? null;
      const change = typeof value === "number" && typeof prev === "number" && prev !== 0 ? (value - prev) / Math.abs(prev) : null;
      const good = change == null ? null : m?.lowerIsBetter ? change < 0 : change > 0;
      return (
        <div className="flex h-full flex-col justify-center gap-1">
          <div className={cn("tabular w-fit rounded-md text-[1.75rem] font-bold leading-none tracking-tight", m && toneOf(widget.options?.rules, m.key, value) && `${TONE_CLASS[toneOf(widget.options?.rules, m.key, value)!]} px-1.5 py-1`)}>{formatValue(value, widget.display.format ?? m?.format ?? "number", cur, { short: true })}</div>
          {change != null && (
            <div className={cn("inline-flex w-fit items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-semibold", good ? "bg-success-soft text-success" : "bg-destructive/10 text-destructive")}>
              {change >= 0 ? <ArrowUpRight className="size-3" aria-hidden /> : <ArrowDownRight className="size-3" aria-hidden />}
              {Math.abs(change * 100).toFixed(1)}%<span className="sr-only"> {good ? "better" : "worse"} than the previous period</span>
            </div>
          )}
        </div>
      );
    }
    case "timeseries": {
      const data = toRecords(result);
      const Chart = widget.display.variant === "area" ? AreaChart : LineChart;
      return (
        <ResponsiveContainer width="100%" height="100%">
          <Chart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey={dims[0]?.key} tick={axis} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis tick={axis} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => fmt(v)} />
            <Tooltip formatter={(v, n) => [fmt(v, metrics.findIndex((m) => m.key === n)), metrics.find((m) => m.key === n)?.label ?? n]} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
            {widget.options?.refs?.map((r, i) => <ReferenceLine key={i} y={r.value} stroke="var(--foreground)" strokeDasharray="4 4" label={{ value: r.label, fontSize: 10, position: "insideTopRight" }} />)}
            {widget.options?.zoom && <Brush dataKey={dims[0]?.key} height={18} stroke="var(--chart-1)" />}
            {metrics.map((m, i) =>
              widget.display.variant === "area" ? (
                <Area key={m.key} dataKey={m.key} name={m.label} stroke={SERIES_COLORS[i % SERIES_COLORS.length]} fill={SERIES_COLORS[i % SERIES_COLORS.length]} fillOpacity={0.12} strokeWidth={2} dot={false} />
              ) : (
                <Line key={m.key} dataKey={m.key} name={m.label} stroke={SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={2} dot={false}>{widget.options?.labels && <LabelList position="top" fontSize={10} formatter={(v: unknown) => fmt(v, i)} />}</Line>
              ),
            )}
          </Chart>
        </ResponsiveContainer>
      );
    }
    case "bar":
    case "stacked_bar": {
      const horizontal = widget.display.orientation === "horizontal";
      const data = toRecords(result);
      return (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={horizontal} horizontal={!horizontal} stroke="var(--border)" />
            {horizontal ? (
              <>
                <XAxis type="number" tick={axis} tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v)} />
                <YAxis type="category" dataKey={dims[0]?.key} tick={axis} tickLine={false} axisLine={false} width={96} interval={0} />
              </>
            ) : (
              <>
                <XAxis dataKey={dims[0]?.key} tick={axis} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                <YAxis tick={axis} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => fmt(v)} />
              </>
            )}
            <Tooltip cursor={{ fill: "var(--muted)" }} formatter={(v, n) => [fmt(v, metrics.findIndex((m) => m.key === n)), metrics.find((m) => m.key === n)?.label ?? n]} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
            {widget.options?.refs?.map((r, i) => <ReferenceLine key={i} {...(horizontal ? { x: r.value } : { y: r.value })} stroke="var(--foreground)" strokeDasharray="4 4" label={{ value: r.label, fontSize: 10, position: "insideTopRight" }} />)}
            {widget.options?.zoom && <Brush dataKey={dims[0]?.key} height={18} stroke="var(--chart-1)" />}
            {metrics.map((m, i) => (
              <Bar key={m.key} dataKey={m.key} name={m.label} fill={SERIES_COLORS[i % SERIES_COLORS.length]} radius={widget.type === "stacked_bar" ? 0 : [4, 4, 0, 0]} stackId={widget.type === "stacked_bar" ? "s" : undefined} cursor={onPick ? "pointer" : undefined} onClick={(d: unknown) => onPick?.((d as { payload: { __raw: string } }).payload.__raw)}>
                {widget.options?.labels && <LabelList position={widget.type === "stacked_bar" ? "center" : "top"} fontSize={10} formatter={(v: unknown) => fmt(v, i)} />}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      );
    }
    case "pie": {
      const data = toRecords(result).filter((r) => Number(r[metrics[0]!.key]) > 0);
      return (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey={metrics[0]?.key} nameKey={dims[0]?.key} innerRadius={widget.display.donut ? "55%" : 0} outerRadius="85%" paddingAngle={1} stroke="var(--card)" cursor={onPick ? "pointer" : undefined} onClick={(d: unknown) => onPick?.((d as { payload: { __raw: string } }).payload.__raw)}>
              {data.map((_, i) => <Cell key={i} fill={SERIES_COLORS[i % SERIES_COLORS.length]} />)}
            </Pie>
            <Tooltip formatter={(v) => fmt(v)} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
      );
    }
    case "table": {
      const size = widget.display.pageSize;
      const total = result.page?.total ?? result.rows.length;
      const pages = Math.max(1, Math.ceil(total / size));
      return (
        <div className="flex h-full min-h-0 flex-col">
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full min-w-max text-sm md:min-w-full">
              <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
                <tr>{result.columns.map((c) => <th key={c.key} scope="col" className={cn("whitespace-nowrap border-b px-2 py-1.5 font-semibold", c.kind === "metric" && "text-right", c.key === result.columns[0]?.key && "sticky left-0 z-10 bg-card")}>{c.label}</th>)}</tr>
              </thead>
              <tbody>
                {result.rows.map((r, ri) => (
                  <tr key={ri} className="border-b last:border-0">
                    {r.map((v, ci) => {
                      const c = result.columns[ci]!;
                      const tone = c.kind === "metric" ? toneOf(widget.options?.rules, c.key, v) : null;
                      return (
                        <td key={c.key} className={cn("max-w-[16rem] truncate px-2 py-1.5", c.kind === "metric" ? "tabular text-right" : "font-medium", ci === 0 && "sticky left-0 bg-card", tone && TONE_CLASS[tone])}>
                          {ci === 0 && onPick && c.kind === "dim" ? <button type="button" className="underline-offset-2 hover:underline" onClick={() => onPick(String(v ?? ""))}>{formatValue(v, c.format, cur)}</button> : formatValue(v, c.format, cur)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && onPage && (
            <div className="flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
              <span>{page * size + 1}–{Math.min(total, (page + 1) * size)} of {total}</span>
              <span className="flex gap-1">
                <button className="rounded-md border px-2 py-0.5 hover:bg-muted disabled:opacity-40" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button>
                <button className="rounded-md border px-2 py-0.5 hover:bg-muted disabled:opacity-40" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</button>
              </span>
            </div>
          )}
        </div>
      );
    }
    case "funnel": {
      const row = result.totals ?? (result.rows[0] ?? []).slice(dims.length);
      const top = Math.max(1, ...row.map((v) => Number(v) || 0));
      // Label and number above the bar, so nothing is cut off or pushed outside a narrow card.
      return (
        <div className="flex h-full flex-col overflow-y-auto">
          <ul className="my-auto flex flex-col gap-2">
            {metrics.map((m, i) => {
              const v = Number(row[i]) || 0;
              // A share of the stage above means something only for the same kind of number.
              const prev = i > 0 && metrics[i - 1]?.format === m.format ? Number(row[i - 1]) || 0 : 0;
              return (
                <li key={m.key} className="flex flex-col gap-1 text-sm">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span className="min-w-0 truncate text-muted-foreground" title={m.label}>{m.label}</span>
                    <span className="flex shrink-0 items-baseline gap-1.5">
                      <span className="tabular font-semibold">{formatValue(v, m.format, cur, { short: true })}</span>
                      {prev > 0 && <span className="tabular text-xs text-muted-foreground">{Math.round((v / prev) * 100)}%</span>}
                    </span>
                  </span>
                  <span className="h-2 shrink-0 rounded bg-primary/80" style={{ width: `${Math.max(2, (v / top) * 100)}%`, opacity: 1 - i * 0.12 }} />
                </li>
              );
            })}
          </ul>
        </div>
      );
    }
    case "pivot":
      return <PivotView widget={widget} result={result} />;
    case "combo":
      return <ComboView widget={widget} result={result} />;
    case "scatter":
      return <ScatterView result={result} />;
    case "gauge":
      return <GaugeView widget={widget} result={result} />;
    case "bullet":
      return <GaugeView widget={widget} result={result} />;
    case "treemap":
      return <TreemapView result={result} onPick={onPick} />;
    case "geo":
      return <GeoView result={result} onPick={onPick} />;
    case "sankey":
      return <SankeyView result={result} />;
    case "waterfall":
      return <WaterfallView widget={widget} result={result} />;
    case "boxplot":
      return <BoxplotView result={result} />;
    case "candlestick":
      return <CandlestickView result={result} />;
    case "custom":
      return <CustomVisual url={widget.display.url} title={widget.title ?? "Custom visual"} result={result} />;
    case "timeline":
      return <TimelineView result={result} />;
    default:
      return null;
  }
}

/** A plain-text rendering of a widget for screen readers: the same numbers, as a sentence. */
export function summaryOf(widget: StudioWidget, result: StudioResult | undefined): string {
  if (!result) return widget.title ?? widget.type;
  if (widget.type === "scorecard") return `${result.columns.at(-1)?.label}: ${formatValue(result.totals?.at(-1) ?? result.rows[0]?.at(-1), result.columns.at(-1)?.format ?? "number", result.currency)}`;
  return `${result.rows.length} rows`;
}
