"use client";

import { money, moneyCompact, type PacingPoint } from "@ashniva/shared";
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { SectionCard } from "@/components/ui/section-card";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { longDate, shortDate } from "@/lib/format";

const config = {
  planned: { label: "Planned", color: "var(--chart-2)" },
  actual: { label: "Actual", color: "var(--chart-1)" },
} satisfies ChartConfig;

function Tip({ active, payload, label, currency }: { active?: boolean; payload?: { dataKey?: string; value?: number | null }[]; label?: string; currency: string }) {
  if (!active || !payload?.length) return null;
  const planned = payload.find((p) => p.dataKey === "planned")?.value;
  const actual = payload.find((p) => p.dataKey === "actual")?.value;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-soft-2">
      <div className="mb-1 font-semibold">{label ? longDate(label) : ""}</div>
      <div className="flex justify-between gap-6"><span className="text-muted-foreground">Planned so far</span><span className="font-medium tabular-nums">{money(planned ?? 0, currency)}</span></div>
      {actual != null && <div className="flex justify-between gap-6"><span className="text-muted-foreground">Actual so far</span><span className="font-medium tabular-nums">{money(actual, currency)}</span></div>}
    </div>
  );
}

/** Planned vs actual spend over the month, running totals: the line to watch is whether Actual stays near Planned. */
export function PacingChart({ series, currency, asOf }: { series: PacingPoint[]; currency: string; asOf: string }) {
  const hasPlan = series.some((p) => p.planned > 0);
  const tickInterval = Math.max(0, Math.ceil(series.length / 8) - 1);
  return (
    <SectionCard rise title="Pacing graph" description="Running total of planned and actual spend for the month. Actual covers full days up to the last synced day.">
      {!hasPlan ? (
        <p className="px-2 py-8 text-center text-sm text-muted-foreground">Add a budget to a line and the graph appears here.</p>
      ) : (
        <ChartContainer config={config} className="aspect-auto h-[280px] w-full" role="img" aria-label="Planned against actual spend over the month">
          <LineChart data={series} margin={{ left: 4, right: 12, top: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={10} tickFormatter={shortDate} interval={tickInterval} />
            <YAxis tickLine={false} axisLine={false} width={60} tickFormatter={(v: number) => moneyCompact(v, currency)} />
            <Tooltip cursor={{ stroke: "var(--border)" }} content={<Tip currency={currency} />} />
            <ReferenceLine x={asOf} stroke="var(--border)" strokeDasharray="3 3" />
            <Line type="monotone" dataKey="planned" stroke="var(--color-planned)" strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="actual" stroke="var(--color-actual)" strokeWidth={2.5} dot={false} connectNulls={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} animationDuration={700} />
          </LineChart>
        </ChartContainer>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-4 px-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 border-t-2 border-dashed" style={{ borderColor: "var(--chart-2)" }} />Planned</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5" style={{ background: "var(--chart-1)" }} />Actual</span>
      </div>
    </SectionCard>
  );
}
