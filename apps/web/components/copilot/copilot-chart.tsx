"use client";

import { money, moneyCompact, number, type CopilotChartSpec } from "@ashniva/shared";
import { Bar, BarChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const dayLabel = (s: string) => (isDay(s) ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : s.length > 14 ? `${s.slice(0, 13)}…` : s);

/** The small chart that comes with a copilot answer; the server built it from the numbers it read. */
export function CopilotChart({ spec }: { spec: CopilotChartSpec }) {
  const currency = spec.currency ?? "INR";
  const fmt = (v: number | null | undefined, short = false) =>
    v == null ? "—" : spec.unit === "money" ? (short ? moneyCompact(v, currency) : money(v, currency)) : spec.unit === "percent" ? `${number(v, { decimals: 2 })}%` : number(v, { decimals: 2 });
  const config = Object.fromEntries(spec.series.map((s, i) => [s.key, { label: s.label, color: COLORS[i % COLORS.length]! }])) satisfies ChartConfig;
  const data = spec.x.map((x, i) => ({ x, ...Object.fromEntries(spec.series.map((s) => [s.key, s.values[i] ?? null])) }));

  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <XAxis dataKey="x" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={dayLabel} fontSize={11} minTickGap={12} />
      <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => fmt(v, true)} fontSize={11} />
      <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={<Tip fmt={fmt} labels={config} />} />
    </>
  );

  return (
    <figure className="rounded-xl border bg-card p-3">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-xs font-semibold tracking-wide text-foreground uppercase">{spec.title}</span>
        {spec.series.length > 1 && (
          <span className="flex flex-wrap gap-2.5 text-[11px] text-muted-foreground">
            {spec.series.map((s, i) => (
              <span key={s.key} className="inline-flex items-center gap-1">
                <span className="size-2 rounded-[2px]" style={{ background: COLORS[i % COLORS.length] }} aria-hidden />
                {s.label}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <ChartContainer config={config} className="aspect-auto h-[180px] w-full">
        {spec.type === "line" ? (
          <LineChart data={data} margin={{ left: 0, right: 6, top: 6 }}>
            {axes}
            {spec.series.map((s) => (
              <Line key={s.key} type="monotone" dataKey={s.key} stroke={`var(--color-${s.key})`} strokeWidth={2} dot={false} connectNulls animationDuration={600} />
            ))}
          </LineChart>
        ) : (
          <BarChart data={data} margin={{ left: 0, right: 6, top: 6 }}>
            {axes}
            {spec.series.map((s) => (
              <Bar key={s.key} dataKey={s.key} fill={`var(--color-${s.key})`} radius={[4, 4, 2, 2]} maxBarSize={26} animationDuration={600} />
            ))}
          </BarChart>
        )}
      </ChartContainer>
    </figure>
  );
}

function Tip({
  active,
  payload,
  label,
  fmt,
  labels,
}: {
  active?: boolean;
  payload?: { dataKey?: string | number; value?: number | null; color?: string }[];
  label?: string;
  fmt: (v: number | null | undefined) => string;
  labels: Record<string, { label: string }>;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-soft-2">
      <div className="mb-0.5 font-semibold">{dayLabel(String(label ?? ""))}</div>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className="flex items-center gap-1.5 tabular">
          <span className="size-2 rounded-[2px]" style={{ background: p.color }} aria-hidden />
          <span className="text-muted-foreground">{labels[String(p.dataKey)]?.label}</span>
          <span className="ml-auto pl-3 font-medium">{fmt(p.value)}</span>
        </div>
      ))}
    </div>
  );
}
