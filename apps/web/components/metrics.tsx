import { LOWER_IS_BETTER, METRIC_FORMATS, percentChange, type EntityStatus, type MetricFormat, type MetricKey } from "@ashniva/shared";
import { Badge } from "@/components/ui/badge";
import { DeltaPill } from "@/components/ui/kpi-tile";

export interface MetricDef extends MetricFormat {
  key: MetricKey;
}

export const METRICS: Record<string, MetricDef> = Object.fromEntries(
  Object.entries(METRIC_FORMATS).map(([key, f]) => [key, { ...f, key: key as MetricKey }]),
);

/** "+12.4%" pill coloured by whether the change is good for this metric (a cost going down is good). */
export function TrendBadge({
  metric,
  current,
  previous,
  className,
}: {
  metric: MetricKey;
  current: number | null;
  previous: number | null;
  className?: string;
}) {
  const change = percentChange(current, previous);
  if (change == null || !Number.isFinite(change)) {
    return (
      <DeltaPill direction="flat" className={className}>
        n/a
      </DeltaPill>
    );
  }
  const flat = Math.abs(change) < 0.0005;
  const up = change > 0;
  const good = flat ? null : LOWER_IS_BETTER.has(metric) ? !up : up;
  return (
    <DeltaPill direction={flat ? "flat" : up ? "up" : "down"} tone={good === null ? "neutral" : good ? "good" : "bad"} className={className}>
      {Math.abs(change * 100).toFixed(1)}%
    </DeltaPill>
  );
}

const STATUS_STYLE: Record<EntityStatus, { label: string; variant: "success" | "warning" | "secondary" | "destructive" }> = {
  ACTIVE: { label: "Active", variant: "success" },
  PAUSED: { label: "Paused", variant: "warning" },
  ARCHIVED: { label: "Archived", variant: "secondary" },
  REMOVED: { label: "Removed", variant: "destructive" },
};

/** Status pill: tinted by state, with a dot so colour is never the only signal. */
export function StatusDot({ status, className }: { status: EntityStatus; className?: string }) {
  const s = STATUS_STYLE[status];
  return (
    <Badge variant={s.variant} dot className={className}>
      {s.label}
    </Badge>
  );
}
