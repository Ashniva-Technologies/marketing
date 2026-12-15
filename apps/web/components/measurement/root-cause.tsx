"use client";

import {
  RCA_METRICS,
  RCA_METRIC_INFO,
  money,
  multiple,
  number,
  type RcaBreakdownDTO,
  type RcaDriver,
  type RcaMetric,
  type RcaNarrativeDTO,
  type RcaResultDTO,
} from "@ashniva/shared";
import { AlertTriangle, ArrowLeft, CalendarRange, ChevronRight, Lightbulb, Search, Sparkles, TrendingDown, TrendingUp, Wrench } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/app/page-header";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DeltaPill, KpiTile } from "@/components/ui/kpi-tile";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDateRange } from "@/lib/date-range";
import { longDate } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { fetchRootCauseNarrative, useRootCause, type RcaParams } from "@/lib/measurement-queries";
import { cn } from "@/lib/utils";

/** A KPI value in words, the way the server formats it. */
export function rcaFmt(r: Pick<RcaResultDTO, "unit" | "currency">) {
  return (v: number | null | undefined) =>
    v == null ? "—" : r.unit === "money" ? money(v, r.currency) : r.unit === "multiple" ? multiple(v) : r.unit === "percent" ? `${(v * 100).toFixed(2)}%` : number(v, { decimals: 1 });
}
const signed = (v: number, f: (v: number) => string) => `${v >= 0 ? "+" : "−"}${f(Math.abs(v))}`;

const DRIVER_ICON: Record<RcaDriver["kind"], typeof TrendingUp> = {
  segment: TrendingUp,
  weekday: CalendarRange,
  unpaid: Search,
  fatigue: AlertTriangle,
  change: Wrench,
  tracking: AlertTriangle,
  seasonal: CalendarRange,
  breakdown: TrendingUp,
};

/** "Why did this change?": opens the analysis in a side sheet. */
export function WhyChangedButton({ params, label = "Why did this change?", size = "sm", variant = "outline", className }: { params: RcaParams; label?: string; size?: "sm" | "xs" | "default"; variant?: "outline" | "ghost" | "secondary"; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size={size} variant={variant} className={className} onClick={() => setOpen(true)} data-testid="why-changed">
        <Lightbulb aria-hidden /> {label}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>Why did this change?</SheetTitle>
            <SheetDescription>
              {longDate(params.from)} – {longDate(params.to)} against the period before. Every number is computed from your synced data.
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">{open && <RootCausePanel initial={params} compact />}</div>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** The analysis for one KPI, with a metric picker. */
export function RootCausePanel({ initial, compact = false }: { initial: RcaParams; compact?: boolean }) {
  const { workspace } = useWorkspace();
  const [metric, setMetric] = useState<RcaMetric>(initial.metric);
  const params = { ...initial, metric };
  const q = useRootCause(workspace.id, params);
  const [narrative, setNarrative] = useState<RcaNarrativeDTO | null>(null);
  const [writing, setWriting] = useState(false);
  const [level, setLevel] = useState<RcaBreakdownDTO["key"]>("campaign");

  async function explain() {
    setWriting(true);
    try {
      const r = await fetchRootCauseNarrative(workspace.id, params);
      setNarrative(r.narrative);
    } catch (err) {
      toastError(err);
    } finally {
      setWriting(false);
    }
  }

  const picker = (
    <Select value={metric} onValueChange={(v) => { setMetric(v as RcaMetric); setNarrative(null); }}>
      <SelectTrigger className="w-[200px]" aria-label="KPI"><SelectValue /></SelectTrigger>
      <SelectContent>
        {RCA_METRICS.map((m) => <SelectItem key={m} value={m}>{RCA_METRIC_INFO[m].label}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  if (q.isError) return <div className="space-y-3">{picker}<ErrorState message={q.error.message} onRetry={() => q.refetch()} /></div>;
  if (!q.data) return <div className="space-y-3">{picker}<LoadingState variant="table" rows={4} label="Working out what moved" /></div>;
  const r = q.data;
  const fmt = rcaFmt(r);
  const up = (r.change ?? 0) > 0;
  const good = r.change == null || r.change === 0 ? "neutral" : up === r.higherIsBetter ? "good" : "bad";
  const breakdown = r.breakdowns.find((b) => b.key === level) ?? r.breakdowns[1] ?? r.breakdowns[0];
  const maxAbs = Math.max(1e-12, ...r.drivers.map((d) => Math.abs(d.contribution ?? 0)));

  return (
    <div className="space-y-5" data-testid="root-cause-panel">
      <div className="flex flex-wrap items-center gap-2">
        {picker}
        <Button size="sm" variant="secondary" onClick={() => void explain()} disabled={writing}>
          <Sparkles aria-hidden /> {writing ? "Writing…" : "Explain in words"}
        </Button>
      </div>

      <div className={cn("grid gap-3", compact ? "grid-cols-2" : "sm:grid-cols-3")}>
        <KpiTile label={`${r.metricLabel} before`} value={fmt(r.before)} footnote={`${longDate(r.compare.from)} – ${longDate(r.compare.to)}`} lift={false} />
        <KpiTile
          label={`${r.metricLabel} now`}
          value={fmt(r.after)}
          delta={r.changePct != null ? <DeltaPill direction={up ? "up" : r.change === 0 ? "flat" : "down"} tone={good}>{Math.abs(r.changePct)}%</DeltaPill> : null}
          footnote={`${longDate(r.range.from)} – ${longDate(r.range.to)}`}
          lift={false}
        />
        {!compact && <KpiTile label="Spend now" value={money(r.totals.after.spend, r.currency)} footnote={`was ${money(r.totals.before.spend, r.currency)}`} lift={false} />}
      </div>

      <p className="text-[0.9375rem] font-semibold" data-testid="rca-verdict">{r.verdict}</p>

      {narrative && narrative.source !== "AI" && narrative.text.trim() === r.verdict.trim() && (
        // The plain summary would only repeat the line above; say why there is no AI write-up instead.
        <p className="text-xs text-muted-foreground" data-testid="rca-narrative">{narrative.fallbackReason ?? "There is nothing more to add to the line above."}</p>
      )}
      {narrative && !(narrative.source !== "AI" && narrative.text.trim() === r.verdict.trim()) && (
        <div className="rounded-xl border bg-primary-soft/40 p-4 text-sm">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <Sparkles className="size-3.5" aria-hidden /> {narrative.source === "AI" ? "Written by AI from these numbers" : "Summary"}
          </div>
          <p data-testid="rca-narrative">{narrative.text}</p>
          {narrative.fallbackReason && <p className="mt-2 text-xs text-muted-foreground">{narrative.fallbackReason}</p>}
        </div>
      )}

      <SectionCard title="What moved it, biggest first" description="Each driver's effect in the KPI's own units. Campaign effects split into their own rate and the budget moving between campaigns; together they add up to the change." flush>
        {r.drivers.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">Nothing stands out: the KPI barely moved, or there&apos;s no spend in these periods.</p>
        ) : (
          <ul className="divide-y">
            {r.drivers.map((d, i) => {
              const Icon = d.direction === "better" ? TrendingDown : DRIVER_ICON[d.kind];
              return (
                <li key={`${d.kind}-${d.title}-${i}`} className="flex gap-3 px-5 py-3.5">
                  <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg", d.direction === "worse" ? "bg-destructive-soft text-destructive" : d.direction === "better" ? "bg-success-soft text-success" : "bg-neutral-soft text-muted-foreground")}>
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {d.link ? <Link href={d.link} className="text-sm font-semibold hover:underline [overflow-wrap:anywhere]">{d.title}</Link> : <span className="text-sm font-semibold [overflow-wrap:anywhere]">{d.title}</span>}
                      {d.kind === "tracking" && <Badge variant="warning">Check tracking</Badge>}
                      {d.contribution != null && <span className="ml-auto text-sm font-bold tabular">{signed(d.contribution, (v) => fmt(v))}</span>}
                    </div>
                    <p className="text-[0.8125rem] text-muted-foreground [overflow-wrap:anywhere]">{d.detail}</p>
                    {d.contribution != null && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className={cn("h-full rounded-full", d.direction === "worse" ? "bg-destructive" : "bg-success")} style={{ width: `${Math.max(2, (Math.abs(d.contribution) / maxAbs) * 100)}%` }} />
                        </div>
                        {d.shareOfChange != null && <span className="w-24 text-right text-xs text-muted-foreground tabular">{Math.round(d.shareOfChange * 100)}% of change</span>}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {r.drillPath.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[0.8125rem]">
          <span className="font-semibold text-muted-foreground">Biggest path:</span>
          {r.drillPath.map((p, i) => (
            <span key={`${p.level}-${p.key}`} className="inline-flex items-center gap-1.5">
              {i > 0 && <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />}
              <Badge variant="outline" title={p.level}>{p.label}</Badge>
            </span>
          ))}
        </div>
      )}

      {breakdown && (
        <SectionCard
          title="Breakdown"
          description={breakdown.note ?? (breakdown.metric === "sessions" ? "Website visits per device." : "How each part moved the KPI.")}
          action={
            <Select value={breakdown.key} onValueChange={(v) => setLevel(v as RcaBreakdownDTO["key"])}>
              <SelectTrigger className="w-[190px]" aria-label="Breakdown"><SelectValue /></SelectTrigger>
              <SelectContent>{r.breakdowns.map((b) => <SelectItem key={b.key} value={b.key}>{b.label}</SelectItem>)}</SelectContent>
            </Select>
          }
          flush
        >
          <BreakdownTable b={breakdown} r={r} />
        </SectionCard>
      )}

      {r.signals.length > 0 && (
        <SectionCard title="Also worth checking" description="Tired ads, changes from the activity log and tracking problems in these periods.">
          <ul className="space-y-2.5">
            {r.signals.map((s, i) => (
              <li key={`${s.title}-${i}`} className="flex gap-2.5 text-sm">
                <Badge variant={s.severity === "high" ? "destructive" : s.severity === "medium" ? "warning" : "secondary"} className="mt-0.5 shrink-0 capitalize">{s.kind === "change" ? "change" : s.kind === "fatigue" ? "tired ad" : "tracking"}</Badge>
                <span className="min-w-0"><span className="font-semibold [overflow-wrap:anywhere]">{s.title}</span> <span className="text-muted-foreground [overflow-wrap:anywhere]">{s.detail}</span></span>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {(r.seasonality.note || r.fxNote) && (
        <p className="text-xs text-muted-foreground">{[r.seasonality.note, r.fxNote].filter(Boolean).join(" ")}</p>
      )}
    </div>
  );
}

function BreakdownTable({ b, r }: { b: RcaBreakdownDTO; r: RcaResultDTO }) {
  const sessions = b.metric === "sessions" || b.metric === "leads";
  const fmt = sessions ? (v: number | null | undefined) => (v == null ? "—" : number(v, { decimals: 0 })) : rcaFmt(r);
  const kpi = sessions ? (b.metric === "sessions" ? "Visits" : "Leads") : r.metricLabel;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{b.label}</TableHead>
          <TableHead className="text-right">{kpi} before</TableHead>
          <TableHead className="text-right">{kpi} now</TableHead>
          <TableHead className="text-right">Effect</TableHead>
          {!sessions && RCA_METRIC_INFO[r.metric].kind !== "volume" && <TableHead className="text-right">Own rate / budget mix</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {b.decomposition.segments.map((s) => (
          <TableRow key={s.key}>
            <TableCell className="max-w-[220px] truncate font-medium" title={s.label}>{s.label}{s.state !== "both" && <Badge variant="secondary" className="ml-1.5 text-[10px]">{s.state}</Badge>}</TableCell>
            <TableCell className="text-right tabular">{fmt(s.before)}</TableCell>
            <TableCell className="text-right tabular">{fmt(s.after)}</TableCell>
            <TableCell className={cn("text-right font-semibold tabular", Math.abs(s.contribution) > 1e-9 && (s.contribution > 0) !== (sessions || RCA_METRIC_INFO[r.metric].higherIsBetter) ? "text-destructive" : "")}>{signed(s.contribution, (v) => fmt(v))}</TableCell>
            {!sessions && RCA_METRIC_INFO[r.metric].kind !== "volume" && <TableCell className="text-right text-xs text-muted-foreground tabular">{signed(s.rate, (v) => fmt(v))} / {signed(s.mix, (v) => fmt(v))}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** /reports/why: on demand for any range. */
export function RootCausePage() {
  const { workspace } = useWorkspace();
  const range = useDateRange();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Why did this change?"
        description="Pick a KPI and a date range: the change against the period before is split across platforms, campaigns, ad sets and ads, with tired ads, recent changes, tracking problems and seasonality alongside."
        actions={<DateRangePicker />}
      >
        <Link href={`/w/${workspace.id}/reports`} className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden /> Reports
        </Link>
      </PageHeader>
      {!range.ready ? (
        <Card><EmptyState icon={Lightbulb} title="Pick a date range" description="Choose the period to explain." /></Card>
      ) : (
        <RootCausePanel key={`${range.from}-${range.to}`} initial={{ metric: "cpl", from: range.from, to: range.to }} />
      )}
    </div>
  );
}

/** Alert type → the KPI and days worth explaining (spend spikes and lost conversions look at the last 3 days). */
export function rcaParamsForAlert(type: string, createdAt: string): RcaParams | null {
  const day = createdAt.slice(0, 10);
  const from = new Date(Date.parse(`${day}T00:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
  const to = new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  if (type === "anomaly.spend_spike") return { metric: "cpa", from, to };
  if (type === "anomaly.lost_conversions") return { metric: "conversions", from, to };
  if (type.startsWith("lead_sla") || type.startsWith("creative.fatigue")) return { metric: "cpl", from, to };
  if (type.startsWith("site.")) return { metric: "leads", from, to };
  if (type.startsWith("rule.") || type.startsWith("spend.") || type.startsWith("media_plan.")) return { metric: "cpl", from, to };
  return null;
}
