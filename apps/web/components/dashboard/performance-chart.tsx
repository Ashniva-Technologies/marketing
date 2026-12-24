"use client";

import { cardLabel, defaultLayout, deriveMetrics, hasDailyLine, LOWER_IS_BETTER, metricFormatKey, metricKind, parseDynamicKey, percentChange, withExtras, type LayoutScope, type MetricKey, type OverviewCatalogExtras, type TimeseriesPoint } from "@ashniva/shared";
import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts";
import { METRICS } from "@/components/metrics";
import { SectionCard } from "@/components/ui/section-card";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { longDate, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const MAX_LINES = 4;

/** Metrics that share an axis when they are drawn together. */
const UNIT: Partial<Record<string, "money" | "count" | "percent" | "ratio">> = {
  spend: "money", cpc: "money", cpm: "money", cpa: "money", conversionValue: "money",
  impressions: "count", clicks: "count", conversions: "count", videoViews: "count",
  ctr: "percent", conversionRate: "percent", interactionRate: "percent", roas: "ratio",
  interactions: "count", allConversions: "count", phoneCalls: "count",
  searchImpressionShare: "percent", contentImpressionShare: "percent",
  linkClicks: "count", linkCtr: "percent", linkCpc: "money", landingPageViews: "count", costPerLandingPageView: "money",
  purchases: "count", costPerPurchase: "money", leads: "count", costPerLead: "money", postEngagement: "count",
  reach: "count", frequency: "ratio", costPerReach: "money",
};

export interface ChartCompare {
  /** Daily points of the compared dates, day 1 against day 1 */
  series: TimeseriesPoint[];
  /** "previous period" or "same dates last year" */
  label: string;
  range: { from: string; to: string };
}

type Row = TimeseriesPoint & { prevDate: string | null; [k: string]: number | string | null };

const shortRange = (r: { from: string; to: string }) => (r.from === r.to ? longDate(r.from) : `${longDate(r.from)} – ${longDate(r.to)}`);

/** The chart's legend and rows. `linesKey` is the drawn metrics as text: the same lines give the same rows, so the chart is not redrawn. */
function useChartRows({ series, compare, scope, catalog, linesKey }: { series: TimeseriesPoint[]; compare: ChartCompare | null; scope: LayoutScope; catalog: OverviewCatalogExtras | null; linesKey: string }) {
  const config = useMemo(
    () => Object.fromEntries((JSON.parse(linesKey) as string[]).map((k, i) => [k, { label: cardLabel(scope, k, catalog), color: `var(--chart-${(i % 5) + 1})` }])) as ChartConfig,
    [linesKey, scope, catalog],
  );
  const data = useMemo<Row[]>(
    () => {
      const lines = JSON.parse(linesKey) as string[];
      return series.map((p, i) => {
        const before = compare?.series[i];
        const now = withExtras(deriveMetrics(p), p.extra, scope);
        const row = { ...p, prevDate: before?.date ?? null } as Row;
        for (const k of lines) row[k] = now[k] as number;
        if (before) {
          const m = withExtras(deriveMetrics(before), before.extra, scope);
          for (const k of lines) row[`prev_${k}`] = m[k] as number | null;
        }
        return row;
      });
    },
    [series, compare, scope, linesKey],
  );
  return { config, data };
}

export function PerformanceChart({
  series,
  currency,
  compare,
  range,
  scope = "ALL",
  catalog = null,
  options = defaultLayout("ALL").cards,
  initial = defaultLayout("ALL").graph,
}: {
  series: TimeseriesPoint[];
  currency: string;
  compare?: ChartCompare | null;
  range?: { from: string; to: string };
  scope?: LayoutScope;
  catalog?: OverviewCatalogExtras | null;
  /** The metrics that can be drawn: the cards on the page. */
  options?: string[];
  /** The lines drawn to start with. */
  initial?: string[];
}) {
  const [picked, setPicked] = useState<string[]>(initial);
  // Another set of starting lines (another platform or layout) replaces the picked ones.
  const initialKey = JSON.stringify(initial);
  const [startedWith, setStartedWith] = useState(initialKey);
  if (startedWith !== initialKey) {
    setStartedWith(initialKey);
    setPicked(initial);
  }
  const drawable = options.filter(hasDailyLine);
  const keys = (picked.filter((k) => drawable.includes(k)).length ? picked.filter((k) => drawable.includes(k)) : drawable.slice(0, 1)).slice(0, MAX_LINES);
  const toggleLine = (k: string) =>
    setPicked((cur) => (cur.includes(k) ? (cur.length > 1 ? cur.filter((x) => x !== k) : cur) : cur.length >= MAX_LINES ? [...cur.slice(1), k] : [...cur, k]));
  const label = (k: string) => cardLabel(scope, k, catalog);
  const { config, data } = useChartRows({ series, compare: compare ?? null, scope, catalog, linesKey: JSON.stringify(keys) });
  // Lines in the same unit share the left axis; the first other unit gets the right one.
  const unitOf = (k: string) => metricKind(scope, k) ?? UNIT[k] ?? (parseDynamicKey(k)?.kind === "convValue" ? "money" : "count");
  const sideOf = (k: string) => (unitOf(k) === unitOf(keys[0]!) ? "left" : "right");
  const rightKey = keys.find((k) => sideOf(k) === "right");
  const yFormat = (v: number) => METRICS[metricFormatKey(keys[0]!, scope)]!.short(v, currency);
  const tickInterval = Math.max(0, Math.ceil(data.length / 8) - 1);
  const showPrev = !!compare && compare.series.length > 0;

  return (
    <SectionCard
      rise
      title="Performance"
      description={showPrev ? `Daily totals, with the ${compare!.label} dotted` : "Daily totals"}
      headerClassName="[&>div:last-child]:max-w-full [&>div:last-child]:min-w-0 [&>div:last-child]:shrink"
      bodyClassName="px-2 sm:px-4"
      action={
        <div className="flex flex-wrap justify-end gap-1.5" role="group" aria-label="Metrics on the graph">
          {drawable.map((k) => {
            const on = keys.includes(k);
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => toggleLine(k)}
                className={cn(
                  "h-7 rounded-full border px-3 text-[0.8125rem] font-semibold transition-colors focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none",
                  on ? "border-transparent bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {label(k)}
              </button>
            );
          })}
        </div>
      }
    >
      <ChartContainer key={keys.join(",")} config={config} className="aspect-auto h-[300px] w-full animate-soft-fade [animation-delay:0ms]">
        <ComposedChart data={data} margin={{ left: 4, right: 8, top: 8 }}>
          <defs>
            {keys.map((k) => (
              <linearGradient key={k} id={`fill-${k}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={`var(--color-${k})`} stopOpacity={0.24} />
                <stop offset="100%" stopColor={`var(--color-${k})`} stopOpacity={0.01} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={10} tickFormatter={shortDate} interval={tickInterval} />
          <YAxis yAxisId="left" tickLine={false} axisLine={false} width={56} tickFormatter={yFormat} />
          {rightKey && <YAxis yAxisId="right" orientation="right" tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => METRICS[metricFormatKey(rightKey, scope)]!.short(v, currency)} />}
          <Tooltip cursor={{ stroke: "var(--border)" }} content={<ChartTip keys={keys} currency={currency} compare={showPrev ? compare! : null} nameOf={label} scope={scope} />} />
          {keys.map((k, i) => {
            const axis = sideOf(k);
            return [
              showPrev && (
                <Line key={`prev-${k}`} yAxisId={axis} type="monotone" dataKey={`prev_${k}`} stroke={`var(--color-${k})`} strokeOpacity={0.55} strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" dot={false} activeDot={{ r: 3.5, strokeWidth: 2, stroke: "var(--card)" }} isAnimationActive={false} connectNulls />
              ),
              i === 0 ? (
                <Area key={k} yAxisId={axis} type="monotone" dataKey={k} stroke={`var(--color-${k})`} strokeWidth={2} fill={`url(#fill-${k})`} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} animationDuration={900} animationEasing="ease-out" connectNulls />
              ) : (
                <Line key={k} yAxisId={axis} type="monotone" dataKey={k} stroke={`var(--color-${k})`} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} animationDuration={900} animationEasing="ease-out" connectNulls />
              ),
            ];
          })}
        </ComposedChart>
      </ChartContainer>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 px-2 text-[0.8125rem] text-muted-foreground sm:px-1">
        {keys.map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-5 rounded-full" style={{ background: config[k].color }} />
            <span className="font-medium text-foreground">{config[k].label}</span>
            {range && <span>{shortRange(range)}</span>}
            {rightKey && <span className="text-muted-foreground/60">({sideOf(k) === "left" ? "left" : "right"} axis)</span>}
          </span>
        ))}
        {showPrev && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-dotted" style={{ borderColor: config[keys[0]!]?.color, opacity: 0.6 }} />
            <span className="font-medium text-foreground">Compared</span>
            <span>{shortRange(compare!.range)}</span>
          </span>
        )}
      </div>
    </SectionCard>
  );
}

function ChartTip({
  active,
  payload,
  label,
  keys,
  currency,
  compare,
  nameOf,
  scope,
}: {
  active?: boolean;
  payload?: { dataKey?: string | number; value?: number | null; payload?: Row }[];
  label?: string;
  keys: readonly string[];
  currency: string;
  compare: ChartCompare | null;
  nameOf: (k: string) => string;
  scope: LayoutScope;
}) {
  if (!active || !payload?.length || !label) return null;
  const row = payload[0]?.payload;
  const value = (k: string) => (payload.find((p) => p.dataKey === k)?.value ?? (row?.[k as keyof Row] as number | null | undefined) ?? null) as number | null;
  return (
    <div className="min-w-60 max-w-80 rounded-xl border bg-popover px-3.5 py-3 text-xs shadow-soft-3">
      <div className="text-[0.8125rem] font-bold text-foreground">{longDate(label)}</div>
      {compare && row?.prevDate && <div className="mb-2.5 text-muted-foreground">compared with {longDate(row.prevDate)}</div>}
      {!compare && <div className="mb-2" />}
      <div className="space-y-3">
        {keys.map((k) => {
          const now = value(k);
          const then = compare ? value(`prev_${k}`) : null;
          const change = compare ? percentChange(now, then) : null;
          const known = change != null && Number.isFinite(change);
          const flat = known && Math.abs(change) < 0.0005;
          const up = known && change > 0;
          // More spend isn't good or bad by itself, so it stays neutral; every other metric is judged.
          const good = flat || !known || k === "spend" ? null : LOWER_IS_BETTER.has(k as MetricKey) ? !up : up;
          const m = METRICS[metricFormatKey(k, scope)]!;
          return (
            <div key={k} className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <span className="size-2 rounded-full" style={{ background: `var(--color-${k})` }} />
                {nameOf(k)}
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">{compare ? "This day" : "Value"}</span>
                <span className="text-sm font-bold tabular text-foreground">{m.format(now, currency)}</span>
              </div>
              {compare && (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">Compared day</span>
                    <span className="font-medium tabular text-foreground">{m.format(then, currency)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">Change</span>
                    <span className={cn("font-semibold tabular", good === null ? "text-muted-foreground" : good ? "text-success" : "text-destructive")}>
                      {!known ? "No data to compare" : flat ? "No change" : `${up ? "▲ Up" : "▼ Down"} ${Math.abs(change * 100).toFixed(1)}%${good === null ? "" : good ? " (better)" : " (worse)"}`}
                    </span>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
