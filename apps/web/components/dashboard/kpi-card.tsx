"use client";

import { deriveMetrics, LOWER_IS_BETTER, percentChange, withExtras, type LayoutScope, type MetricKey, type OverviewMetricKey, type OverviewValues, type TimeseriesPoint } from "@ashniva/shared";
import { useMemo } from "react";
import { AnimatedNumber } from "@/components/animated-number";
import { METRICS, TrendBadge } from "@/components/metrics";
import { KpiTileSkeleton } from "@/components/ui/kpi-tile";
import { Sparkline } from "@/components/ui/sparkline";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** The sparkline takes the colour of the change: green when it moved the right way, red when not. */
function sparkTone(metric: OverviewMetricKey, current: number | null, previous: number | null) {
  const change = percentChange(current, previous);
  if (change == null || !Number.isFinite(change) || Math.abs(change) < 0.0005) return "default" as const;
  const good = LOWER_IS_BETTER.has(metric as MetricKey) ? change < 0 : change > 0;
  return good ? ("good" as const) : ("bad" as const);
}

export function KpiCard({
  metric,
  scope = "ALL",
  totals,
  previous,
  series,
  currency,
  hint,
  label,
  compareLabel = "previous period",
  className,
  style,
}: {
  metric: OverviewMetricKey;
  totals: OverviewValues;
  previous: OverviewValues;
  scope?: LayoutScope;
  series: TimeseriesPoint[];
  currency: string;
  hint?: string;
  /** The platform's own name for the metric; the shared one when left out. */
  label?: string;
  /** What the number is compared with ("previous period"); null hides the comparison. */
  compareLabel?: string | null;
  className?: string;
  style?: React.CSSProperties;
}) {
  const def = METRICS[metric]!;
  const name = label ?? def.label;
  const value = totals[metric] as number | null;
  const before = previous[metric] as number | null;
  const spark = useMemo(() => series.map((p) => (withExtras(deriveMetrics(p), p.extra, scope)[metric] as number | null) ?? 0), [series, metric, scope]);
  // One point draws a lone dot and all-zero data a flat line; neither says anything.
  const showSpark = spark.length >= 2 && spark.some((v) => v !== 0);

  return (
    <article
      data-slot="kpi-tile"
      className={cn("surface-card lift grid min-w-0 content-start gap-1 overflow-hidden px-4 pt-4 pb-2.5 animate-rise", className)}
      style={style}
    >
      <div className="flex items-center justify-between gap-2 text-[0.8125rem] font-semibold text-muted-foreground">
        {hint ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="min-w-0 cursor-help truncate underline decoration-muted-foreground/40 decoration-dotted underline-offset-4">
                {name}
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-56">{hint}</TooltipContent>
          </Tooltip>
        ) : (
          <span className="min-w-0 truncate">{name}</span>
        )}
        {compareLabel && <TrendBadge metric={metric as MetricKey} current={value} previous={before} />}
      </div>
      <div className="type-kpi truncate">
        {value == null ? "—" : <AnimatedNumber value={value} format={(v) => def.short(v, currency)} />}
      </div>
      <div className="truncate text-[0.8125rem] text-muted-foreground">{compareLabel ? `vs ${def.short(before, currency)} ${compareLabel}` : "\u00a0"}</div>
      {/* The strip keeps its height when there's no sparkline, so tiles in a row line up. */}
      <div className="mt-1 h-[34px]" data-testid="kpi-spark">
        {showSpark && <Sparkline data={spark} tone={compareLabel ? sparkTone(metric, value, before) : "default"} />}
      </div>
    </article>
  );
}

export function KpiCardSkeleton() {
  return <KpiTileSkeleton />;
}
