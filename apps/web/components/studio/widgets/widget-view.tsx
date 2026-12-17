"use client";

import type { StudioResult, StudioWidget } from "@ashniva/shared";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Area, AreaChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { formatDim, formatValue, SERIES_COLORS } from "../format";

interface Props {
  widget: StudioWidget;
  result: StudioResult;
  /** table paging */
  onPage?: (page: number) => void;
  page?: number;
}

const axis = { fontSize: 11, fill: "var(--muted-foreground)" } as const;

/** Rows as objects keyed by column, for recharts. */
function toRecords(result: StudioResult) {
  return result.rows.map((r) => Object.fromEntries(result.columns.map((c, i) => [c.key, c.kind === "dim" ? formatDim(String(r[i] ?? ""), c.format) : r[i]])));
}

export function WidgetView({ widget, result, onPage, page = 0 }: Props) {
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
          <div className="tabular text-[1.75rem] font-bold leading-none tracking-tight">{formatValue(value, widget.display.format ?? m?.format ?? "number", cur, { short: true })}</div>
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
            {metrics.map((m, i) =>
              widget.display.variant === "area" ? (
                <Area key={m.key} dataKey={m.key} name={m.label} stroke={SERIES_COLORS[i % SERIES_COLORS.length]} fill={SERIES_COLORS[i % SERIES_COLORS.length]} fillOpacity={0.12} strokeWidth={2} dot={false} />
              ) : (
                <Line key={m.key} dataKey={m.key} name={m.label} stroke={SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={2} dot={false} />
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
            {metrics.map((m, i) => (
              <Bar key={m.key} dataKey={m.key} name={m.label} fill={SERIES_COLORS[i % SERIES_COLORS.length]} radius={widget.type === "stacked_bar" ? 0 : [4, 4, 0, 0]} stackId={widget.type === "stacked_bar" ? "s" : undefined} />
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
            <Pie data={data} dataKey={metrics[0]?.key} nameKey={dims[0]?.key} innerRadius={widget.display.donut ? "55%" : 0} outerRadius="85%" paddingAngle={1} stroke="var(--card)">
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
                      return <td key={c.key} className={cn("max-w-[16rem] truncate px-2 py-1.5", c.kind === "metric" ? "tabular text-right" : "font-medium", ci === 0 && "sticky left-0 bg-card")}>{formatValue(v, c.format, cur)}</td>;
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
