"use client";

import { CONVERSION_STATUSES, CONVERSION_STATUS_LABELS, GOOGLE_CHECK_LABELS, LEAD_STATUS_LABELS, type ConversionOverviewDTO, type ConversionStatsDTO, type ConversionStatus } from "@ashniva/shared";
import { AlertTriangle, ArrowRight, Eye, Pause, Play, RotateCw, Search, Send, Settings2 } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { AnimatedNumber } from "@/components/animated-number";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";
import { Sparkline } from "@/components/ui/sparkline";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useConversionActions, useConversionEvents } from "./api";
import { EventSheet } from "./event-sheet";
import { FlowStrip } from "./flow-strip";
import { ConversionStatusBadge } from "./status-badge";

const whole = (v: number) => Math.round(v).toLocaleString("en-IN");
const duration = (v: number) => (v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(1)} s`);
const short = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const vars = (v: Record<string, string | number>) => v as React.CSSProperties;

/** A round axis top (1, 2, 4, 6, 8 × 10ⁿ) so the half-way line is a whole number too. */
function niceMax(n: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(2, n)));
  return Math.max(2, ([1, 2, 4, 6, 8, 10].find((m) => m * p >= n) ?? 10) * p);
}

export const CONVERSIONS_EYEBROW = "Conversions API · Meta";

/** The page title row used by every Conversions view. */
export function ConversionsHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <PageHeader title={title} description={description} actions={actions}>
      <p className="text-[0.8125rem] font-semibold text-muted-foreground">{CONVERSIONS_EYEBROW}</p>
    </PageHeader>
  );
}

function Kpi({ label, value, format, hint, i, children }: { label: string; value: number | null; format: (v: number) => string; hint: string; i: number; children?: React.ReactNode }) {
  return (
    <article className="surface-card lift grid min-w-0 content-start gap-1 px-4 pt-4 pb-3.5 animate-rise" style={vars({ "--i": i + 2 })}>
      <div className="truncate text-[0.8125rem] font-semibold text-muted-foreground">{label}</div>
      <div className="type-kpi truncate">{value == null ? "–" : <AnimatedNumber value={value} format={format} />}</div>
      <div className="truncate text-[0.8125rem] text-muted-foreground">{hint}</div>
      {children ?? <div className="h-[34px]" aria-hidden />}
    </article>
  );
}

function OutcomeMix({ stats }: { stats: ConversionStatsDTO }) {
  const parts = [
    { label: "Sent", value: stats.sent, color: "var(--success)" },
    { label: "Failed", value: stats.failed, color: "var(--destructive)" },
    { label: "Skipped", value: stats.skipped, color: "var(--muted-foreground)" },
    { label: "Queued", value: stats.queued, color: "var(--info)" },
  ];
  const total = parts.reduce((a, p) => a + p.value, 0);
  const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  return (
    <SectionCard rise style={vars({ "--i": 6 })} title="Outcome mix" description={`${whole(total)} events`}>
      <div
        className="flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-sunken"
        role="img"
        aria-label={parts.map((p) => `${p.label} ${pct(p.value)}%`).join(", ")}
      >
        <div className="flex h-full w-full gap-0.5 animate-grow-x">
          {parts.filter((p) => p.value > 0).map((p) => (
            <div key={p.label} className="h-full transition-[width] duration-500 ease-soft-out" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
          ))}
        </div>
      </div>
      <dl className="mt-3 divide-y">
        {parts.map((p) => (
          <div key={p.label} className="grid grid-cols-[minmax(0,1fr)_auto_3.5rem] items-center gap-3.5 py-2 text-sm">
            <dt className="flex items-center gap-2">
              <span className="size-[9px] shrink-0 rounded-[3px]" style={{ background: p.color }} aria-hidden />
              {p.label}
            </dt>
            <dd className="font-semibold tabular">{whole(p.value)}</dd>
            <dd className="text-right text-muted-foreground tabular">{pct(p.value)}%</dd>
          </div>
        ))}
      </dl>
    </SectionCard>
  );
}

function DailyChart({ daily }: { daily: ConversionStatsDTO["daily"] }) {
  const [active, setActive] = useState<number | null>(null);
  const last = daily.length - 1;
  const shown = active ?? last;
  const day = daily[shown];
  const top = niceMax(Math.max(...daily.map((d) => d.sent + d.failed), 1));
  const sent = daily.reduce((a, d) => a + d.sent, 0);
  const failed = daily.reduce((a, d) => a + d.failed, 0);

  const onKey = (e: React.KeyboardEvent) => {
    const at = active ?? last;
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setActive(Math.min(last, Math.max(0, next)));
  };

  return (
    <SectionCard
      rise
      style={vars({ "--i": 7 })}
      className="h-full"
      aria-label="Events per day"
      title="Events per day"
      description={`Sent to Meta, last ${daily.length} days`}
      action={
        <div className="flex gap-3.5 text-[0.8125rem] text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[4px] bg-chart-1" aria-hidden />Sent</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[4px] bg-destructive" aria-hidden />Failed</span>
        </div>
      }
    >
      <p className="flex items-baseline gap-2" aria-live="polite">
        <span className="text-[1.375rem] font-extrabold tracking-[-0.02em] tabular">{day ? whole(day.sent) : 0}</span>
        <span className="text-sm text-muted-foreground">sent{day?.failed ? ` · ${whole(day.failed)} failed` : ""} · {!day ? "No days yet" : shown === last ? "Today" : short(day.date)}</span>
      </p>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
        <div
          tabIndex={0}
          role="group"
          aria-roledescription="chart"
          aria-label={`Events over ${daily.length} days: ${sent} sent, ${failed} failed. Use the arrow keys to read each day.`}
          className="relative h-[140px] rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/45"
          onKeyDown={onKey}
          onMouseLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
        >
          {[0, 50, 100].map((y) => (
            <div key={y} className="absolute inset-x-0 h-px bg-border" style={{ top: `${y}%` }} aria-hidden />
          ))}
          <div className="absolute inset-0 flex items-end gap-[3px] sm:gap-1.5">
            {daily.map((d, i) => {
              const total = d.sent + d.failed;
              return (
                <div
                  key={d.date}
                  className={cn(
                    "flex h-full flex-1 flex-col justify-end rounded-t-[6px] transition-[opacity,background-color] duration-200",
                    active !== null && (i === shown ? "bg-primary-soft/70" : "opacity-40"),
                  )}
                  onMouseEnter={() => setActive(i)}
                  title={`${short(d.date)}: ${d.sent} sent, ${d.failed} failed`}
                >
                  <div className="flex min-h-[3px] flex-col overflow-hidden rounded-t-[6px] rounded-b-[3px] animate-grow-y" style={vars({ height: `${(total / top) * 100}%`, "--i": i })}>
                    {d.failed > 0 && <div className="bg-destructive" style={{ flexGrow: d.failed }} />}
                    <div className={total ? "bg-chart-1" : "bg-sunken"} style={{ flexGrow: Math.max(d.sent, total ? 0 : 1) }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="relative w-8 text-right" aria-hidden>
          {[top, top / 2, 0].map((v, i) => (
            <span key={i} className="absolute right-0 -translate-y-1/2 text-xs text-muted-foreground tabular" style={{ top: `${i * 50}%` }}>
              {whole(v)}
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-muted-foreground" aria-hidden>
          <span>{daily[0] && short(daily[0].date)}</span>
          <span className="hidden sm:inline">{daily[Math.floor(last / 2)] && short(daily[Math.floor(last / 2)].date)}</span>
          <span>Today</span>
        </div>
      </div>
    </SectionCard>
  );
}

function MatchKeys({ stats }: { stats: ConversionStatsDTO }) {
  const rows = [
    ["Meta lead id", stats.matchLeadId],
    ["Email", stats.matchEmail],
    ["Phone", stats.matchPhone],
  ] as const;
  return (
    <SectionCard rise style={vars({ "--i": 8 })} className="h-full" aria-label="Match keys" title="Match keys" description="Share of sent events carrying each one">
      <ul className="space-y-4">
        {rows.map(([label, pct], i) => (
          <li key={label} className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span>{label}</span>
              <b className="font-bold tabular">{pct == null ? "–" : <AnimatedNumber value={pct} format={(v) => `${Math.round(v)}%`} />}</b>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-sunken">
              <div className="h-full rounded-full bg-[linear-gradient(90deg,var(--primary),color-mix(in_oklch,var(--primary)_60%,var(--chart-3)))] transition-[width] duration-500 ease-soft-out animate-grow-x" style={vars({ width: `${pct ?? 0}%`, "--i": i })} />
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

const AVATAR = ["bg-sky-soft text-sky-ink", "bg-lilac-soft text-lilac-ink", "bg-primary-soft text-primary-ink"];
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

export function ConversionsPanel({ overview, onSettings }: { overview: ConversionOverviewDTO; onSettings: () => void }) {
  const { workspace, can, org } = useWorkspace();
  const destination = overview.destination!;
  const { stats } = overview;
  const canConfigure = can("integrations:manage") && !org.locked;
  const canRetry = can("leads:manage") && !org.locked;
  const [status, setStatus] = useState<ConversionStatus | null>(null);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const events = useConversionEvents(workspace.id, status, useDeferredValue(search.trim()));
  const { toggle, retry, retryAll } = useConversionActions(workspace.id);

  const live = destination.enabled && !destination.pausedAt;
  const decided = stats.sent + stats.failed;
  const week = stats.daily.slice(-7);

  return (
    <div className="space-y-5 sm:space-y-6">
      <ConversionsHeader
        title="Conversions"
        description={`Lead stages sent to Meta · ${destination.datasetName ?? destination.datasetId}`}
        actions={
          <>
            {live ? (
              <Badge variant="success" dot pulse>Live</Badge>
            ) : destination.pausedAt ? (
              <Badge variant="warning" dot>Paused</Badge>
            ) : (
              <Badge variant="secondary" dot>Off</Badge>
            )}
            {!canConfigure && !canRetry && (
              <Badge variant="outline">
                <Eye aria-hidden /> View only
              </Badge>
            )}
            {canConfigure && (
              <>
                <Button variant="outline" onClick={onSettings}>
                  <Settings2 /> Settings
                </Button>
                <Button variant={destination.enabled ? "outline" : "default"} disabled={toggle.isPending} onClick={() => toggle.mutate({ enabled: !destination.enabled })}>
                  {destination.enabled ? <><Pause /> Turn off</> : <><Play /> Turn on</>}
                </Button>
              </>
            )}
          </>
        }
      />

      {destination.pausedAt && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/20 bg-destructive-soft px-4 py-3 text-sm animate-rise">
          <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
          <p className="min-w-0 flex-1">
            <span className="font-bold">Sending paused.</span> {destination.pauseReason}
          </p>
          {canConfigure && (
            <Button size="sm" onClick={() => toggle.mutate({ enabled: true })} disabled={toggle.isPending}>Resume</Button>
          )}
        </div>
      )}
      {overview.leadsError && (
        <div role="status" className="rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-sm animate-rise">
          {overview.leadsError}
        </div>
      )}

      <FlowStrip stats={stats} live={live} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-3.5">
        <Kpi label="Sent" value={stats.sent} format={whole} hint="Accepted by Meta" i={0}>
          <Sparkline data={week.map((d) => d.sent)} tone="good" className="mt-1" />
        </Kpi>
        <Kpi label="Delivery rate" value={decided ? (stats.sent / decided) * 100 : null} format={(v) => `${Math.round(v)}%`} hint={`${whole(stats.skipped)} skipped`} i={1}>
          <div className="flex h-[34px] items-center" aria-hidden>
            <div className="h-2 w-full overflow-hidden rounded-full bg-sunken">
              <div className="h-full rounded-full bg-success animate-grow-x" style={vars({ width: `${decided ? (stats.sent / decided) * 100 : 0}%`, "--i": 4 })} />
            </div>
          </div>
        </Kpi>
        <Kpi label="Failed" value={stats.failed} format={whole} hint={stats.failed ? "Retry them from the list below" : "Nothing failed"} i={2}>
          <Sparkline data={week.map((d) => d.failed)} tone="bad" className="mt-1" />
        </Kpi>
        <Kpi label="Send time" value={stats.medianMs} format={duration} hint="Median, per request" i={3} />
      </div>

      <OutcomeMix stats={stats} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,400px),1fr))] gap-5">
        <DailyChart daily={stats.daily} />
        <MatchKeys stats={stats} />
      </div>

      <SectionCard
        rise
        flush
        style={vars({ "--i": 9 })}
        title="Events"
        description="Updates every few seconds"
        headerClassName="[&>div:last-child]:max-w-full [&>div:last-child]:min-w-0 [&>div:last-child]:shrink"
        action={
          <Segmented role="group" aria-label="Filter by status">
            {[null, ...CONVERSION_STATUSES].map((s) => (
              <button key={s ?? "all"} type="button" aria-pressed={status === s} onClick={() => setStatus(s)} className={segmentedItemClass}>
                {s ? CONVERSION_STATUS_LABELS[s] : "All"}
              </button>
            ))}
          </Segmented>
        }
      >
        <div className="flex flex-wrap items-center gap-2.5 px-5 pb-3.5">
          <div className="relative min-w-0 flex-1 sm:max-w-[300px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search events" placeholder="Search lead or campaign" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {canRetry && stats.failed > 0 && (
            <Button variant="outline" className="sm:ml-auto" onClick={() => retryAll.mutate()} disabled={retryAll.isPending}>
              <RotateCw className={cn(retryAll.isPending && "animate-spin")} /> Retry failed
            </Button>
          )}
        </div>

        <div className="border-t">
          {events.isError ? (
            <ErrorState message={events.error.message} onRetry={() => events.refetch()} />
          ) : !events.data ? (
            <LoadingState variant="table" rows={4} label="Loading events" />
          ) : events.data.length === 0 ? (
            <EmptyState
              icon={Send}
              title={status || search ? "No events match" : "No events yet"}
              description={status || search ? "Try another filter." : "Change a lead's status on the Leads page and it shows up here within seconds."}
            />
          ) : (
            <ul className="stagger divide-y">
              {events.data.map((e, i) => (
                <li
                  key={e.id}
                  className="relative flex items-center gap-3 px-3.5 py-3 transition-colors duration-150 focus-within:bg-[color-mix(in_oklch,var(--primary-soft)_45%,var(--card))] hover:bg-[color-mix(in_oklch,var(--primary-soft)_45%,var(--card))] sm:px-5"
                >
                  <span className={cn("flex size-[34px] shrink-0 items-center justify-center rounded-[11px] text-xs font-extrabold", AVATAR[i % 3])} aria-hidden>
                    {initialsOf(e.leadName)}
                  </span>
                  <button type="button" className="min-w-0 flex-1 rounded-md text-left outline-none after:absolute after:inset-0 focus-visible:ring-3 focus-visible:ring-ring/45" onClick={() => setOpen(e.id)}>
                    <span className="block truncate text-sm font-semibold">{e.leadName}</span>
                    <span className="flex min-w-0 items-center gap-1 truncate text-[0.8125rem] text-muted-foreground">
                      <span className="shrink-0">{e.source === "website" ? "Website" : e.source === "offline" ? "Store sale" : e.predicted ? "Predicted value" : LEAD_STATUS_LABELS[e.stage]}</span>
                      <ArrowRight className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">{e.eventName} · {timeAgo(e.createdAt)}{e.campaignName ? ` · ${e.campaignName}` : ""}</span>
                    </span>
                    {e.status === "FAILED" && e.error && <span className="mt-0.5 block truncate text-[0.8125rem] text-destructive">{e.error}</span>}
                    {e.status === "SENT" && e.googleCheck && <span className="mt-0.5 block truncate text-[0.8125rem] text-muted-foreground">{GOOGLE_CHECK_LABELS[e.googleCheck]}</span>}
                  </button>
                  <ConversionStatusBadge status={e.status} />
                  {canRetry && e.status === "FAILED" && (
                    <Button size="icon-sm" variant="ghost" className="relative z-10" aria-label={`Retry ${e.leadName}`} onClick={() => retry.mutate(e.id)}>
                      <RotateCw />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>

      <EventSheet workspaceId={workspace.id} eventId={open} canRetry={canRetry} onClose={() => setOpen(null)} />
    </div>
  );
}
