"use client";

import {
  MEDIA_OBJECTIVES,
  PACING_THRESHOLDS,
  PLATFORM_INFO,
  monthLabel,
  money,
  number,
  type LinePacing,
  type MediaObjective,
  type MediaPlanLine,
  type MediaPlanResponse,
  type Platform,
} from "@ashniva/shared";
import { format } from "date-fns";
import { CalendarRange, ChevronDown, Copy, History, Plus, Send, Share2, Target, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/landing/native-select";
import { PacingChart } from "@/components/media-plan/pacing-chart";
import { PaceBar, PacingBadge } from "@/components/media-plan/pacing-ui";
import { NoAccess } from "@/components/settings/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { KpiTile } from "@/components/ui/kpi-tile";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SectionCard } from "@/components/ui/section-card";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { fetchPlanVersion, useMediaPlan, useMediaPlanMutation, useMediaPlanPacing } from "@/lib/agency-ops-queries";
import { cn } from "@/lib/utils";

type View = "pacing" | "plan";
type Draft = { lines: MediaPlanLine[]; notes: string; alertsEnabled: boolean; alertThreshold: number };

const thisMonth = () => format(new Date(), "yyyy-MM");
const newId = () => `l${Math.random().toString(36).slice(2, 9)}`;
const blankLine = (platform: Platform | null): MediaPlanLine => ({
  id: newId(),
  platform,
  label: platform ? `${PLATFORM_INFO[platform].name} – Leads` : "",
  objective: "LEADS",
  campaignIds: [],
  budget: 0,
  plannedLeads: null,
  plannedCpl: null,
  plannedRevenue: null,
  plannedRoas: null,
  flightStart: null,
  flightEnd: null,
  notes: null,
});
const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

/** Media plan and pacing: the month's budget per platform / campaign with planned results, and how spend is pacing against it. */
export default function MediaPlanPage() {
  const { workspace, can } = useWorkspace();
  const ws = workspace.id;
  const [month, setMonth] = useState(thisMonth);
  const [view, setView] = useState<View>("pacing");
  const q = useMediaPlan(ws, month);
  const plan = q.data?.plan ?? null;
  const pacing = useMediaPlanPacing(ws, month, Boolean(plan) && view === "pacing" && can("data:view"));
  const canEdit = can("campaigns:edit");

  const header = (
    <PageHeader
      title="Media plan"
      description={`Where ${workspace.name}'s budget goes each month, what it should bring in, and how spend is pacing against it.`}
      actions={
        <>
          <Input aria-label="Month" type="month" className="w-44" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          {plan && (
            <Segmented className="w-fit" role="group" aria-label="Media plan view">
              {(["pacing", "plan"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={segmentedItemClass}>
                  {v === "pacing" ? "Pacing" : "Plan"}
                </button>
              ))}
            </Segmented>
          )}
        </>
      }
    />
  );

  if (!can("data:view")) {
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what="the media plan" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {header}
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message="Couldn't load the media plan." onRetry={() => void q.refetch()} />
      ) : view === "pacing" && plan ? ( // With no plan there is nothing to pace: the editor shows.
        <PacingView ws={ws} month={month} data={q.data} pacing={pacing} canEdit={canEdit} onEdit={() => setView("plan")} />
      ) : (
        <PlanEditor key={`${month}-${plan?.version ?? 0}`} ws={ws} month={month} data={q.data} canEdit={canEdit} canSend={can("approvals:send")} onSaved={() => setView("pacing")} />
      )}
    </div>
  );
}

// ───────── Pacing ─────────

function PacingView({ ws, month, data, pacing, canEdit, onEdit }: { ws: string; month: string; data: MediaPlanResponse; pacing: ReturnType<typeof useMediaPlanPacing>; canEdit: boolean; onEdit: () => void }) {
  const goals = useMediaPlanMutation(ws, month, () => api(`/workspaces/${ws}/media-plan/${month}/goals`, { method: "POST" }), { success: "This month's goals now match the plan." });
  if (pacing.isPending) return <LoadingState />;
  if (pacing.isError) return <ErrorState message="Couldn't work out the pacing." onRetry={() => void pacing.refetch()} />;
  const p = pacing.data;
  const c = p.currency;
  const t = p.total;
  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile lift={false} label="Budget" value={money(t.budget, c)} footnote={`${monthLabel(month)} · ${p.lines.length} line${p.lines.length === 1 ? "" : "s"}`} />
        <KpiTile lift={false} label="Spent so far" value={money(t.actual.spend, c)} footnote={`Full days to ${p.asOf}`} />
        <KpiTile lift={false} label="Pace" value={t.pacePct != null ? `${t.pacePct}%` : "—"} footnote={`${money(t.expectedSpend, c)} expected by now`} />
        <KpiTile lift={false} label="Month end at this rate" value={money(t.projectedSpend, c)} footnote={t.dailyNeeded != null ? `${money(t.dailyNeeded, c)}/day lands on plan` : "The month is over"} />
      </section>

      {(p.goalsMismatch.length > 0 || p.warnings.length > 0) && (
        <div className="space-y-2">
          {p.goalsMismatch.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warning-soft p-3.5 text-sm">
              <ul className="space-y-0.5">
                {p.goalsMismatch.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              {canEdit && (
                <Button size="sm" variant="outline" loading={goals.isPending} onClick={() => goals.mutate(undefined)}>
                  <Target /> Set goals from the plan
                </Button>
              )}
            </div>
          )}
          {p.warnings.map((w) => (
            <p key={w} className="rounded-xl bg-info-soft p-3.5 text-sm">
              {w}
            </p>
          ))}
        </div>
      )}

      <PacingChart series={p.series} currency={c} asOf={p.asOf} />

      <SectionCard
        rise
        flush
        title="Pacing by line"
        description="Spend against an even daily pace over each line's dates. The tick marks where spend should be by now."
        action={
          <>
            <PacingBadge status={t.status} />
            {canEdit && (
              <Button size="sm" variant="outline" onClick={onEdit}>
                Edit plan
              </Button>
            )}
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-5 py-2 font-semibold">Line</th>
                <th className="w-[220px] px-3 py-2 font-semibold">Spend vs budget</th>
                <th className="px-3 py-2 text-right font-semibold">Pace</th>
                <th className="px-3 py-2 text-right font-semibold">Month end</th>
                <th className="px-3 py-2 text-right font-semibold">Needed / day</th>
                <th className="px-3 py-2 text-right font-semibold">Leads</th>
                <th className="px-3 py-2 text-right font-semibold">Cost / lead</th>
                <th className="px-5 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {p.lines.map((l) => (
                <PacingRow key={l.id} l={l} c={c} />
              ))}
            </tbody>
            <tfoot className="border-t font-semibold">
              <PacingRow l={t} c={c} total />
            </tfoot>
          </table>
        </div>
        {(p.unplanned.spend > 0 || p.unplanned.leads > 0) && (
          <p className="border-t px-5 py-3 text-sm text-muted-foreground">
            Not in any line: {money(p.unplanned.spend, c)} spend and {number(p.unplanned.leads)} lead{p.unplanned.leads === 1 ? "" : "s"} (campaigns no line counts, and leads from forms or the website).
          </p>
        )}
      </SectionCard>
      <p className="text-xs text-muted-foreground">
        Pacing alerts go to owners, admins and managers once a day when a line is off by more than {data.plan?.alertThreshold ?? 15}% {data.plan?.alertsEnabled === false && "(switched off for this plan)"}. Change it under Plan.
      </p>
    </div>
  );
}

function PacingRow({ l, c, total = false }: { l: LinePacing; c: string; total?: boolean }) {
  return (
    <tr className={cn(l.status === "under" && "bg-warning-soft/40", l.status === "over" && "bg-destructive-soft/40")}>
      <td className="max-w-[240px] px-5 py-3">
        <p className="truncate font-semibold">{total ? "Whole plan" : l.label}</p>
        {!total && (
          <p className="text-xs font-normal text-muted-foreground">
            {[l.platform ? PLATFORM_INFO[l.platform].name : "Any platform", `${l.flight.from.slice(5)} → ${l.flight.to.slice(5)}`].join(" · ")}
          </p>
        )}
      </td>
      <td className="px-3 py-3">
        <PaceBar spent={l.actual.spend} expected={l.expectedSpend} budget={l.budget} status={l.status} />
        <p className="mt-1 text-xs font-normal tabular-nums text-muted-foreground">
          {money(l.actual.spend, c)} of {money(l.budget, c)}
        </p>
      </td>
      <td className="px-3 py-3 text-right tabular-nums">{l.pacePct != null ? `${l.pacePct}%` : "—"}</td>
      <td className="px-3 py-3 text-right tabular-nums">{money(l.projectedSpend, c)}</td>
      <td className="px-3 py-3 text-right tabular-nums">{l.dailyNeeded != null ? money(l.dailyNeeded, c) : "—"}</td>
      <td className="px-3 py-3 text-right tabular-nums">
        {number(l.actual.leads)}
        {l.plannedLeads != null && <span className="font-normal text-muted-foreground"> / {number(l.plannedLeads)}</span>}
        {l.resultsBehind && (
          <Badge variant="warning" className="ml-1.5">
            Behind
          </Badge>
        )}
      </td>
      <td className="px-3 py-3 text-right tabular-nums">
        {money(l.cpl, c)}
        {l.plannedCpl != null && <span className="block text-xs font-normal text-muted-foreground">plan {money(l.plannedCpl, c)}</span>}
      </td>
      <td className="px-5 py-3">
        <PacingBadge status={l.status} />
      </td>
    </tr>
  );
}

// ───────── Plan editor ─────────

function PlanEditor({ ws, month, data, canEdit, canSend, onSaved }: { ws: string; month: string; data: MediaPlanResponse; canEdit: boolean; canSend: boolean; onSaved: () => void }) {
  const plan = data.plan;
  const c = data.currency;
  const platforms = useMemo(() => [...new Set(data.campaigns.map((x) => x.platform))], [data.campaigns]);
  const [d, setD] = useState<Draft>(() => ({
    lines: plan?.lines ?? platforms.map((p) => blankLine(p)),
    notes: plan?.notes ?? "",
    alertsEnabled: plan?.alertsEnabled ?? true,
    alertThreshold: plan?.alertThreshold ?? 15,
  }));
  const [syncGoals, setSyncGoals] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const setLine = (id: string, patch: Partial<MediaPlanLine>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const total = d.lines.reduce((s, l) => s + (l.budget || 0), 0);
  const leads = d.lines.reduce((s, l) => s + (l.plannedLeads ?? (l.plannedCpl ? Math.round(l.budget / l.plannedCpl) : 0)), 0);

  const save = useMediaPlanMutation(ws, month, () => api(`/workspaces/${ws}/media-plan/${month}`, { method: "PUT", body: { ...d, notes: d.notes.trim() || null, syncGoals } }), {
    success: plan ? "Plan saved as a new version." : "Plan saved.",
    onSuccess: onSaved,
  });
  const copy = useMediaPlanMutation(ws, month, () => api(`/workspaces/${ws}/media-plan/${month}/copy-previous`, { method: "POST" }), { success: "Copied last month's plan." });
  const share = useMediaPlanMutation(ws, month, (shared: boolean) => api(`/workspaces/${ws}/media-plan/${month}/share`, { method: "POST", body: { shared } }), {
    success: plan?.sharedAt ? "Hidden from the client portal." : "Shown on the client portal.",
  });
  const restore = useMediaPlanMutation(ws, month, (v: number) => api(`/workspaces/${ws}/media-plan/${month}/restore/${v}`, { method: "POST" }), { success: "Restored as a new version." });
  const remove = useMediaPlanMutation(ws, month, () => api(`/workspaces/${ws}/media-plan/${month}`, { method: "DELETE" }), { success: "Plan deleted." });

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
      <div className="min-w-0 space-y-6">
        <SectionCard
          rise
          flush
          title={`${monthLabel(month)} plan`}
          description={plan ? `Version ${plan.version}, saved ${dateTime(plan.updatedAt)}${plan.updatedBy ? ` by ${plan.updatedBy}` : ""}.` : "Add a line per platform, campaign group or objective."}
          action={
            !plan && canEdit ? (
              <Button size="sm" variant="outline" loading={copy.isPending} onClick={() => copy.mutate(undefined)}>
                <Copy /> Copy last month
              </Button>
            ) : undefined
          }
        >
          {d.lines.length === 0 ? (
            <EmptyState icon={CalendarRange} title="No lines yet" description="Connect an ad account to pick campaigns, or add a line for any budget." />
          ) : (
            <ul className="divide-y border-t">
              {d.lines.map((l, i) => (
                <LineEditor key={l.id} n={i + 1} l={l} c={c} campaigns={data.campaigns} disabled={!canEdit} onChange={(patch) => setLine(l.id, patch)} onRemove={() => setD((x) => ({ ...x, lines: x.lines.filter((y) => y.id !== l.id) }))} />
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
            {canEdit ? (
              <Button variant="ghost" size="sm" onClick={() => setD((x) => ({ ...x, lines: [...x.lines, blankLine(platforms[0] ?? null)] }))}>
                <Plus /> Add line
              </Button>
            ) : (
              <span />
            )}
            <p className="text-sm font-semibold tabular-nums">
              {money(total, c)} · {number(leads)} leads planned{leads > 0 ? ` · ${money(total / leads, c)} a lead` : ""}
            </p>
          </div>
        </SectionCard>

        <SectionCard rise title="Notes and alerts">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="mp-notes" label="Notes for the client (optional)" className="sm:col-span-2">
              <Textarea id="mp-notes" rows={3} maxLength={3000} disabled={!canEdit} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder="e.g. Diwali push in the second half; Google gets more once the new landing page is live." />
            </FormField>
            <label className="flex items-center gap-2.5 text-sm">
              <Switch checked={d.alertsEnabled} disabled={!canEdit} onCheckedChange={(v) => setD({ ...d, alertsEnabled: v })} />
              Pacing alerts
            </label>
            <FormField id="mp-threshold" label="Alert when a line is off by more than">
              <NativeSelect id="mp-threshold" disabled={!canEdit || !d.alertsEnabled} value={d.alertThreshold} onChange={(e) => setD({ ...d, alertThreshold: Number(e.target.value) })}>
                {PACING_THRESHOLDS.map((t) => (
                  <option key={t} value={t}>
                    {t}%
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <label className="flex items-center gap-2.5 text-sm sm:col-span-2">
              <Checkbox checked={syncGoals} disabled={!canEdit} onCheckedChange={(v) => setSyncGoals(v === true)} />
              Also set this month&apos;s goals (spend, leads, cost per lead, ROAS) from the plan
            </label>
          </div>
        </SectionCard>

        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2.5">
            <Button loading={save.isPending} disabled={d.lines.some((l) => !l.label.trim())} onClick={() => save.mutate(undefined)}>
              Save {plan ? `version ${plan.version + 1}` : "plan"}
            </Button>
          </div>
        )}
      </div>

      {plan && (
        <aside className="space-y-6">
          <SectionCard rise title="Client">
            <div className="space-y-3 text-sm">
              <label className="flex items-start gap-2.5">
                <Switch checked={Boolean(plan.sharedAt)} disabled={!canEdit || !data.portalReady || share.isPending} onCheckedChange={(v) => share.mutate(v)} />
                <span>
                  Show on the client portal
                  <span className="block text-xs text-muted-foreground">{data.portalReady ? "Budget per line and spend so far. Campaign names stay hidden." : "Turn on the client portal for this workspace first."}</span>
                </span>
              </label>
              {plan.approval ? (
                <p className="flex flex-wrap items-center gap-2">
                  Approval: <Badge variant={plan.approval.status === "APPROVED" ? "success" : plan.approval.status === "CHANGES_REQUESTED" ? "warning" : "secondary"}>{plan.approval.status.replaceAll("_", " ").toLowerCase()}</Badge>
                  <Link className="text-primary underline-offset-2 hover:underline" href={`/w/${ws}/approvals?approval=${plan.approval.id}`}>
                    Open
                  </Link>
                </p>
              ) : (
                canSend && (
                  <Button size="sm" variant="outline" disabled={!data.portalReady} onClick={() => setSendOpen(true)}>
                    <Send /> Send for approval
                  </Button>
                )
              )}
              {plan.sharedAt && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Share2 className="size-3.5" /> Shared {dateTime(plan.sharedAt)}</p>}
            </div>
          </SectionCard>
          <Versions ws={ws} month={month} plan={plan} c={c} canEdit={canEdit} onRestore={(v) => restore.mutate(v)} />
          {canEdit && (
            <Button variant="ghost" size="sm" className="text-destructive" loading={remove.isPending} onClick={() => window.confirm(`Delete the ${monthLabel(month)} plan and its versions?`) && remove.mutate(undefined)}>
              <Trash2 /> Delete this month&apos;s plan
            </Button>
          )}
        </aside>
      )}
      {sendOpen && plan && <SendDialog ws={ws} month={month} onClose={() => setSendOpen(false)} />}
    </div>
  );
}

function LineEditor({ n, l, c, campaigns, disabled, onChange, onRemove }: { n: number; l: MediaPlanLine; c: string; campaigns: MediaPlanResponse["campaigns"]; disabled: boolean; onChange: (p: Partial<MediaPlanLine>) => void; onRemove: () => void }) {
  const options = campaigns.filter((x) => !l.platform || x.platform === l.platform);
  const picked = l.campaignIds.length;
  const id = (k: string) => `ln-${l.id}-${k}`;
  return (
    <li className="grid gap-3 px-5 py-4">
      <div className="flex items-center gap-3">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary-ink tabular-nums">{n}</span>
        <Input aria-label={`Line ${n} name`} className="font-semibold" maxLength={120} disabled={disabled} value={l.label} onChange={(e) => onChange({ label: e.target.value })} placeholder="e.g. Meta – Leads" />
        {!disabled && (
          <Button variant="ghost" size="icon-sm" aria-label={`Remove line ${n}`} onClick={onRemove}>
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <FormField id={id("platform")} label="Platform">
          <NativeSelect id={id("platform")} disabled={disabled} value={l.platform ?? ""} onChange={(e) => onChange({ platform: (e.target.value || null) as Platform | null, campaignIds: [] })}>
            <option value="">Any</option>
            {[...new Set(campaigns.map((x) => x.platform))].concat(l.platform && !campaigns.some((x) => x.platform === l.platform) ? [l.platform] : []).map((p) => (
              <option key={p} value={p}>
                {PLATFORM_INFO[p].name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id={id("objective")} label="Objective">
          <NativeSelect id={id("objective")} disabled={disabled} value={l.objective} onChange={(e) => onChange({ objective: e.target.value as MediaObjective })}>
            {MEDIA_OBJECTIVES.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id={id("budget")} label={`Budget (${c})`}>
          <Input id={id("budget")} type="number" min={0} step="any" disabled={disabled} value={l.budget || ""} onChange={(e) => onChange({ budget: Number(e.target.value) || 0 })} />
        </FormField>
        <FormField id={id("leads")} label="Planned leads">
          <Input id={id("leads")} type="number" min={0} step={1} disabled={disabled} value={l.plannedLeads ?? ""} onChange={(e) => onChange({ plannedLeads: numOrNull(e.target.value) })} placeholder={l.plannedCpl && l.budget ? String(Math.round(l.budget / l.plannedCpl)) : ""} />
        </FormField>
        <FormField id={id("cpl")} label="Cost per lead">
          <Input id={id("cpl")} type="number" min={0} step="any" disabled={disabled} value={l.plannedCpl ?? ""} onChange={(e) => onChange({ plannedCpl: numOrNull(e.target.value) })} placeholder={l.plannedLeads && l.budget ? String(Math.round(l.budget / l.plannedLeads)) : ""} />
        </FormField>
        <FormField id={id("roas")} label="ROAS (×)">
          <Input id={id("roas")} type="number" min={0} step="0.1" disabled={disabled} value={l.plannedRoas ?? ""} onChange={(e) => onChange({ plannedRoas: numOrNull(e.target.value), plannedRevenue: null })} />
        </FormField>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr] sm:items-end">
        <FormField id={id("from")} label="Starts (optional)">
          <Input id={id("from")} type="date" disabled={disabled} value={l.flightStart ?? ""} onChange={(e) => onChange({ flightStart: e.target.value || null })} />
        </FormField>
        <FormField id={id("to")} label="Ends (optional)">
          <Input id={id("to")} type="date" disabled={disabled} value={l.flightEnd ?? ""} onChange={(e) => onChange({ flightEnd: e.target.value || null })} />
        </FormField>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="justify-between" disabled={disabled || options.length === 0}>
              <span className="truncate">{picked ? `${picked} campaign${picked === 1 ? "" : "s"}` : l.platform ? `All other ${PLATFORM_INFO[l.platform].name} campaigns` : "Pick campaigns"}</span>
              <ChevronDown />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="max-h-80 w-80 overflow-y-auto p-2">
            <p className="px-2 pb-2 text-xs text-muted-foreground">With none picked, a line counts its platform&apos;s campaigns that no other line picked.</p>
            {options.map((x) => (
              <label key={x.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
                <Checkbox checked={l.campaignIds.includes(x.id)} onCheckedChange={(v) => onChange({ campaignIds: v === true ? [...l.campaignIds, x.id] : l.campaignIds.filter((y) => y !== x.id) })} />
                <span className="min-w-0 flex-1 truncate">{x.name}</span>
                {x.status !== "ACTIVE" && <span className="text-xs text-muted-foreground">{x.status.toLowerCase()}</span>}
              </label>
            ))}
          </PopoverContent>
        </Popover>
      </div>
    </li>
  );
}

function Versions({ ws, month, plan, c, canEdit, onRestore }: { ws: string; month: string; plan: NonNullable<MediaPlanResponse["plan"]>; c: string; canEdit: boolean; onRestore: (v: number) => void }) {
  const [open, setOpen] = useState<{ version: number; lines: MediaPlanLine[]; notes: string | null } | null>(null);
  return (
    <SectionCard rise flush title="Versions" description="Each save keeps the previous version.">
      <ul className="divide-y border-t">
        {plan.versions.map((v) => (
          <li key={v.version} className="flex items-center gap-2 px-5 py-2.5 text-sm">
            <History className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <b>v{v.version}</b> · {money(v.budget, c)}
              <span className="block truncate text-xs text-muted-foreground">
                {dateTime(v.createdAt)}
                {v.createdBy ? ` · ${v.createdBy}` : ""}
              </span>
            </span>
            {v.version !== plan.version && (
              <Button variant="ghost" size="sm" onClick={async () => setOpen(await fetchPlanVersion(ws, month, v.version))}>
                View
              </Button>
            )}
          </li>
        ))}
      </ul>
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Version {open.version}</DialogTitle>
              {open.notes && <DialogDescription className="whitespace-pre-line">{open.notes}</DialogDescription>}
            </DialogHeader>
            <ul className="divide-y rounded-xl border text-sm">
              {open.lines.map((l) => (
                <li key={l.id} className="flex justify-between gap-3 px-4 py-2">
                  <span className="truncate">{l.label}</span>
                  <span className="tabular-nums">{money(l.budget, c)}</span>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(null)}>
                Close
              </Button>
              {canEdit && (
                <Button
                  onClick={() => {
                    onRestore(open.version);
                    setOpen(null);
                  }}
                >
                  Restore as a new version
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </SectionCard>
  );
}

function SendDialog({ ws, month, onClose }: { ws: string; month: string; onClose: () => void }) {
  const [note, setNote] = useState("");
  const send = useMediaPlanMutation(ws, month, () => api(`/workspaces/${ws}/media-plan/${month}/approval`, { method: "POST", body: { note: note.trim() || undefined } }), {
    success: "Sent to the client for approval.",
    onSuccess: onClose,
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send the {monthLabel(month)} plan for approval</DialogTitle>
          <DialogDescription>Your client sees each line&apos;s budget and planned results in their portal, gets an email, and approves or asks for changes. Saving a new version later lets you send them the update.</DialogDescription>
        </DialogHeader>
        <FormField id="mp-note" label="Note (optional)">
          <Textarea id="mp-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={send.isPending} onClick={() => send.mutate(undefined)}>
            <Send /> Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
