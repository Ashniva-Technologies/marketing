"use client";

import { deriveMetrics, LOWER_IS_BETTER, percentChange, type MetricKey, type TimeseriesPoint } from "@ashniva/shared";
import { useMemo, useState } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts";
import { METRICS } from "@/components/metrics";
import { SectionCard } from "@/components/ui/section-card";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { longDate, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";

type View = "spend_revenue" | "conversions" | "clicks" | "cpa";

const VIEWS: { id: View; label: string }[] = [
  { id: "spend_revenue", label: "Spend & revenue" },
  { id: "conversions", label: "Conversions" },
  { id: "clicks", label: "Clicks" },
  { id: "cpa", label: "Cost / conv." },
];

const config = {
  spend: { label: "Spend", color: "var(--chart-1)" },
  conversionValue: { label: "Revenue", color: "var(--chart-2)" },
  conversions: { label: "Conversions", color: "var(--chart-1)" },
  clicks: { label: "Clicks", color: "var(--chart-1)" },
  cpa: { label: "Cost / conv.", color: "var(--chart-1)" },
} satisfies ChartConfig;

export interface ChartCompare {
  /** Daily points of the compared dates, day 1 against day 1 */
  series: TimeseriesPoint[];
  /** "previous period" or "same dates last year" */
  label: string;
  range: { from: string; to: string };
}

type Row = TimeseriesPoint & { cpa: number | null; prevDate: string | null; [k: `prev_${string}`]: number | string | null };

const shortRange = (r: { from: string; to: string }) => (r.from === r.to ? longDate(r.from) : `${longDate(r.from)} – ${longDate(r.to)}`);

export function PerformanceChart({ series, currency, compare, range }: { series: TimeseriesPoint[]; currency: string; compare?: ChartCompare | null; range?: { from: string; to: string } }) {
  const [view, setView] = useState<View>("spend_revenue");
  const data = useMemo<Row[]>(
    () =>
      series.map((p, i) => {
        const before = compare?.series[i];
        const row: Row = { ...p, cpa: deriveMetrics(p).cpa, prevDate: before?.date ?? null };
        if (before) {
          const m = deriveMetrics(before);
          row.prev_spend = before.spend;
          row.prev_conversionValue = before.conversionValue;
          row.prev_conversions = before.conversions;
          row.prev_clicks = before.clicks;
          row.prev_cpa = m.cpa;
        }
        return row;
      }),
    [series, compare],
  );
  const keys = view === "spend_revenue" ? (["spend", "conversionValue"] as const) : ([view] as const);
  const yFormat = (v: number) => METRICS[keys[0]]!.short(v, currency);
  const tickInterval = Math.max(0, Math.ceil(data.length / 8) - 1);
  const showPrev = !!compare && compare.series.length > 0;
  const bars = view === "conversions" || view === "clicks";

  return (
    <SectionCard
      rise
      title="Performance"
      description={showPrev ? `Daily totals across all connected platforms, with the ${compare!.label} dotted` : "Daily totals across all connected platforms"}
      headerClassName="[&>div:last-child]:max-w-full [&>div:last-child]:min-w-0 [&>div:last-child]:shrink"
      bodyClassName="px-2 sm:px-4"
      action={
        <Segmented>
          <ToggleGroup type="single" value={view} onValueChange={(v) => v && setView(v as View)} spacing={0.5} className="gap-0.5">
            {VIEWS.map((v) => (
              <ToggleGroupItem key={v.id} value={v.id} className={segmentedItemClass}>
                {v.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Segmented>
      }
    >
      <ChartContainer key={view} config={config} className="aspect-auto h-[300px] w-full animate-soft-fade [animation-delay:0ms]">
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
          {!bars && keys.length > 1 && (
            <YAxis yAxisId="right" orientation="right" tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => METRICS[keys[1]!]!.short(v, currency)} />
          )}
          <Tooltip cursor={bars ? { fill: "var(--muted)", opacity: 0.6 } : { stroke: "var(--border)" }} content={<ChartTip keys={keys} currency={currency} compare={showPrev ? compare! : null} />} />
          {bars ? (
            <>
              {showPrev && <Bar yAxisId="left" dataKey={`prev_${view}`} fill={`var(--color-${view})`} fillOpacity={0.3} radius={[6, 6, 3, 3]} maxBarSize={14} isAnimationActive={false} />}
              <Bar yAxisId="left" dataKey={view} fill={`var(--color-${view})`} radius={[6, 6, 3, 3]} maxBarSize={14} animationDuration={600} animationEasing="ease-out" />
            </>
          ) : (
            keys.map((k, i) => {
              const axis = i === 0 ? "left" : "right";
              return [
                showPrev && (
                  <Line key={`prev-${k}`} yAxisId={axis} type="monotone" dataKey={`prev_${k}`} stroke={`var(--color-${k})`} strokeOpacity={0.55} strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" dot={false} activeDot={{ r: 3.5, strokeWidth: 2, stroke: "var(--card)" }} isAnimationActive={false} connectNulls />
                ),
                <Area key={k} yAxisId={axis} type="monotone" dataKey={k} stroke={`var(--color-${k})`} strokeWidth={2} fill={`url(#fill-${k})`} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} animationDuration={900} animationEasing="ease-out" connectNulls />,
              ];
            })
          )}
        </ComposedChart>
      </ChartContainer>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 px-2 text-[0.8125rem] text-muted-foreground sm:px-1">
        {keys.map((k, i) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-5 rounded-full" style={{ background: config[k].color }} />
            <span className="font-medium text-foreground">{config[k].label}</span>
            {range && <span>{shortRange(range)}</span>}
            {view === "spend_revenue" && <span className="text-muted-foreground/60">({i === 0 ? "left" : "right"} axis)</span>}
          </span>
        ))}
        {showPrev && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-dotted" style={{ borderColor: config[keys[0]].color, opacity: 0.6 }} />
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
}: {
  active?: boolean;
  payload?: { dataKey?: string | number; value?: number | null; payload?: Row }[];
  label?: string;
  keys: readonly string[];
  currency: string;
  compare: ChartCompare | null;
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
          const m = METRICS[k]!;
          return (
            <div key={k} className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <span className="size-2 rounded-full" style={{ background: `var(--color-${k})` }} />
                {m.label}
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
