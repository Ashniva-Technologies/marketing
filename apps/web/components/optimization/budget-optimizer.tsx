"use client";

import {
  BUDGET_GOALS,
  BUDGET_GOAL_INFO,
  PLATFORM_INFO,
  budgetOptimizerSettingsSchema,
  money,
  type BudgetGoal,
  type BudgetMoveDTO,
  type BudgetOptimizerDTO,
  type BudgetOptimizerSettings,
  type BudgetPairDTO,
  type BudgetProposalDTO,
  type CampaignVerdict,
  type Platform,
} from "@ashniva/shared";
import { ArrowLeft, ArrowRight, Check, Play, Plus, Scale, Settings2, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { longDate, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { useBudgetOptimizer, useBudgetOptimizers, useOptimizationCampaigns, useRefreshOptimization, type OptimizationCampaign } from "@/lib/optimization-queries";
import { cn } from "@/lib/utils";

const DEFAULTS: BudgetOptimizerSettings = budgetOptimizerSettingsSchema.parse({});

const VERDICT: Record<CampaignVerdict, { label: string; tone: "success" | "secondary" | "warning" | "info" | "violet" }> = {
  move: { label: "Moved", tone: "success" },
  keep: { label: "Kept", tone: "secondary" },
  excluded: { label: "Left out", tone: "secondary" },
  platform_excluded: { label: "Other platform", tone: "secondary" },
  learning: { label: "Learning", tone: "violet" },
  not_enough_data: { label: "Too little data", tone: "warning" },
  no_daily_budget: { label: "No daily budget", tone: "info" },
  paused: { label: "Paused", tone: "secondary" },
};

const MOVE_STATUS: Record<BudgetMoveDTO["status"], { label: string; tone: "success" | "secondary" | "warning" | "destructive" | "default" }> = {
  pending: { label: "Waiting", tone: "warning" },
  applied: { label: "Applied", tone: "success" },
  partial: { label: "Partly applied", tone: "warning" },
  dismissed: { label: "Dismissed", tone: "secondary" },
  failed: { label: "Failed", tone: "destructive" },
  expired: { label: "Expired", tone: "secondary" },
};

const PROPOSAL_STATUS: Record<BudgetProposalDTO["status"], string> = {
  PENDING: "Waiting for approval",
  APPLIED: "Applied",
  PARTIAL: "Partly applied",
  DISMISSED: "Dismissed",
  EXPIRED: "Replaced or expired",
  FAILED: "Failed",
  NO_CHANGE: "Nothing to change",
};

const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
const num1 = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 1 });

/** Cost per result for lead goals, money back per rupee for ROAS. */
function efficiencyText(goal: BudgetGoal, v: number | null, currency: string) {
  if (v == null) return "—";
  return goal === "roas" ? `${v.toFixed(2)}×` : money(v, currency, { decimals: 0 });
}

export function BudgetOptimizerPage() {
  const { workspace, can } = useWorkspace();
  const optimizers = useBudgetOptimizers(workspace.id);
  const canEdit = can("campaigns:edit");
  const [editing, setEditing] = useState<BudgetOptimizerDTO | "new" | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Budget optimizer"
        description="Every day it checks which campaigns turn money into good leads most cheaply and moves daily budget toward them, inside the limits you set."
        actions={canEdit && <Button onClick={() => setEditing("new")}><Plus /> New optimizer</Button>}
      >
        <Link href={`/w/${workspace.id}/automations`} className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden /> Automations
        </Link>
      </PageHeader>

      {optimizers.isError ? (
        <Card><ErrorState message={optimizers.error.message} onRetry={() => optimizers.refetch()} /></Card>
      ) : !optimizers.data ? (
        <LoadingState variant="cards" rows={2} label="Loading budget optimizers" />
      ) : optimizers.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={Scale}
            title="No budget optimizer yet"
            description="Pick a goal (cost per qualified lead, cost per won lead or won-value ROAS) and your limits. Each day you'll get suggested budget moves to approve; nothing changes on the platforms until you say yes."
            action={canEdit && <Button onClick={() => setEditing("new")}><Plus /> Set one up</Button>}
          />
          <HowItWorks />
        </Card>
      ) : (
        <div className="space-y-8">
          {optimizers.data.map((o) => <OptimizerSection key={o.id} optimizer={o} onEdit={() => setEditing(o)} />)}
          <HowItWorks />
        </div>
      )}

      {editing && <OptimizerDialog optimizer={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function HowItWorks() {
  return (
    <div className="grid gap-3 border-t bg-sunken/60 p-5 text-[0.8125rem] text-muted-foreground md:grid-cols-3">
      <p><span className="font-semibold text-foreground">What it looks at.</span> Each campaign&apos;s daily spend and the leads it brought (from Lead ROI), recent days counting more, over the lookback you pick.</p>
      <p><span className="font-semibold text-foreground">How it decides.</span> It fits how results grow with spend for each campaign (each extra rupee brings a little less) and shares the budget so the next rupee works equally hard everywhere.</p>
      <p><span className="font-semibold text-foreground">What it won&apos;t do.</span> Touch campaigns you left out, ones still learning, ones with too little data, or move any budget more than your daily limit.</p>
    </div>
  );
}

function OptimizerSection({ optimizer, onEdit }: { optimizer: BudgetOptimizerDTO; onEdit: () => void }) {
  const { workspace, can } = useWorkspace();
  const detail = useBudgetOptimizer(workspace.id, optimizer.id);
  const refresh = useRefreshOptimization(workspace.id);
  const [running, setRunning] = useState(false);
  const canEdit = can("campaigns:edit");
  const latest = detail.data?.proposals[0] ?? optimizer.latest;
  const history = detail.data?.proposals.slice(1) ?? [];
  const s = optimizer.settings;

  async function runNow() {
    setRunning(true);
    try {
      const p = await api<BudgetProposalDTO>(`/workspaces/${workspace.id}/budget-optimizers/${optimizer.id}/run`, { method: "POST" });
      toast.success(p.moves.length ? (p.mode === "auto" ? "Budgets changed" : "New moves to approve") : "Nothing to change today", { description: p.summary });
    } catch (err) {
      toastError(err);
    } finally {
      setRunning(false);
      await refresh();
    }
  }

  return (
    <section className="space-y-4" aria-labelledby={`opt-${optimizer.id}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", optimizer.isActive ? "bg-primary-soft text-primary-ink" : "bg-neutral-soft text-muted-foreground")}>
          <Scale className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`opt-${optimizer.id}`} className="type-section-title">{optimizer.name}</h2>
            <Badge variant={optimizer.isActive ? "success" : "secondary"}>{optimizer.isActive ? "Runs daily" : "Paused"}</Badge>
            <Badge variant={optimizer.autoApply ? "warning" : "violet"}>{optimizer.autoApply ? "Applies automatically" : "Asks first"}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {BUDGET_GOAL_INFO[s.goal].label} · last {s.lookbackDays} days · at most {s.maxChangePct}% a day per campaign ·{" "}
            {s.totalMode === "fixed" ? "total budget stays the same" : `total up to ${money(s.totalCap ?? 0, workspace.currency, { decimals: 0 })}/day`}
            {s.learningDays ? ` · skips campaigns edited in the last ${s.learningDays} days` : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {optimizer.lastRunAt ? `Last run ${timeAgo(optimizer.lastRunAt)}` : "Hasn't run yet"}
            {optimizer.nextRunAt && optimizer.isActive ? ` · next ${longDate(optimizer.nextRunAt)}` : ""}
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={onEdit}><Settings2 /> Settings</Button>
            <Button onClick={runNow} loading={running}>{!running && <Play />} Run now</Button>
          </div>
        )}
      </div>

      {!latest ? (
        <Card className="p-5 text-sm text-muted-foreground">No plan yet. It runs once a day; press <span className="font-semibold text-foreground">Run now</span> to see today&apos;s plan.</Card>
      ) : (
        <ProposalCard proposal={latest} onChanged={refresh} />
      )}

      {latest && <CampaignsCard proposal={latest} />}
      {history.length > 0 && <HistoryCard proposals={history} />}
    </section>
  );
}

function ProposalCard({ proposal: p, onChanged }: { proposal: BudgetProposalDTO; onChanged: () => Promise<unknown> }) {
  const { workspace, can } = useWorkspace();
  const [busy, setBusy] = useState<string | null>(null);
  const canEdit = can("campaigns:edit");
  const waiting = p.moves.filter((m) => m.status === "pending");
  const paired = p.pairs.length > 0;
  const unit = p.goal === "roas" ? "won value / day" : `${BUDGET_GOAL_INFO[p.goal].result} / day`;
  const expected = (v: number) => (p.goal === "roas" ? money(v, p.currency, { decimals: 0 }) : num1(v));

  async function act(path: string, key: string, success: string) {
    setBusy(key);
    try {
      const res = await api<{ errors?: { campaignName: string; error: string }[] }>(path, { method: "POST" });
      if (res?.errors?.length) toast.error(`${res.errors.length} couldn't be applied`, { description: res.errors.map((e) => `${e.campaignName}: ${e.error}`).join(" · ") });
      else toast.success(success);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
      await onChanged();
    }
  }

  return (
    <SectionCard
      rise
      title={<span className="flex flex-wrap items-center gap-2">Plan of {longDate(p.createdAt)} <Badge variant={p.status === "PENDING" ? "warning" : p.status === "APPLIED" ? "success" : "secondary"}>{PROPOSAL_STATUS[p.status]}</Badge></span>}
      // Without a move there is nothing to approve: say where the button will be.
      description={p.moves.length === 0 && p.status === "NO_CHANGE" ? `${p.summary} Approve buttons show here when there is a budget move.` : p.summary}
      action={
        canEdit && waiting.length > 0 && (
          <div className="flex gap-2">
            <Button size="sm" onClick={() => act(`/workspaces/${workspace.id}/budget-proposals/${p.id}/approve-all`, "all", "All moves applied")} loading={busy === "all"} disabled={!!busy}>
              {busy !== "all" && <Check />} Approve all
            </Button>
            <Button size="sm" variant="outline" onClick={() => act(`/workspaces/${workspace.id}/budget-proposals/${p.id}/dismiss-all`, "none", "Dismissed")} disabled={!!busy}>
              <X /> Dismiss all
            </Button>
          </div>
        )
      }
      bodyClassName="px-0 pb-1"
    >
      <dl className="grid grid-cols-2 gap-3 px-5 pb-4 sm:grid-cols-4">
        {([
          ["Daily budget", `${money(p.totalBefore, p.currency, { decimals: 0 })} → ${money(p.totalAfter, p.currency, { decimals: 0 })}`],
          ["Expected", `${expected(p.expectedBefore)} → ${expected(p.expectedAfter)} ${unit}`],
          ["Moves", String(p.moves.length)],
          ["Mode", p.mode === "auto" ? "Applied automatically" : paired ? "Each balanced pair needs a yes" : "Each move needs a yes"],
        ] as const).map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
            <dd className="text-[0.9375rem] font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {p.moves.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Campaign</TableHead>
              <TableHead className="text-right">Daily budget</TableHead>
              <TableHead className="text-right">Change</TableHead>
              <TableHead>Why</TableHead>
              <TableHead>Status</TableHead>
              {canEdit && waiting.length > 0 && !paired && <TableHead className="sr-only">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {p.moves.map((m) => (
              <TableRow key={m.campaignId}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <PlatformIcon platform={m.platform} />
                    <Link href={`/w/${workspace.id}/campaigns/${m.campaignId}`} className="font-medium underline-offset-4 hover:underline">{m.campaignName}</Link>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular whitespace-nowrap">
                  {money(m.from, m.currency, { decimals: 0 })} <ArrowRight className="inline size-3 text-muted-foreground" aria-label="to" /> <span className="font-semibold">{money(m.to, m.currency, { decimals: 0 })}</span>
                </TableCell>
                <TableCell className={cn("text-right tabular font-semibold", m.changePct > 0 ? "text-success" : "text-destructive")}>{pct(m.changePct)}</TableCell>
                <TableCell className="max-w-[28rem] text-[0.8125rem] text-muted-foreground [overflow-wrap:anywhere]">{m.why}{m.error ? <span className="block text-destructive">{m.error}</span> : null}</TableCell>
                <TableCell><Badge variant={MOVE_STATUS[m.status].tone}>{MOVE_STATUS[m.status].label}</Badge></TableCell>
                {canEdit && waiting.length > 0 && !paired && (
                  <TableCell className="text-right whitespace-nowrap">
                    {m.status === "pending" && m.suggestionId && (
                      <span className="inline-flex gap-1.5">
                        <Button size="sm" variant="outline" aria-label={`Approve ${m.campaignName}`} disabled={!!busy} loading={busy === m.suggestionId} onClick={() => act(`/workspaces/${workspace.id}/rule-suggestions/${m.suggestionId}/approve`, m.suggestionId!, `Applied: ${m.campaignName}`)}>
                          {busy !== m.suggestionId && <Check />}
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Dismiss ${m.campaignName}`} disabled={!!busy} onClick={() => act(`/workspaces/${workspace.id}/rule-suggestions/${m.suggestionId}/dismiss`, `d-${m.suggestionId}`, "Dismissed")}>
                          <X />
                        </Button>
                      </span>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {paired && <PairsBlock proposal={p} canEdit={canEdit} busy={busy} act={act} />}
      {p.report && <ReportBlock proposal={p} />}
      {!p.report && p.reportDueAt && <p className="px-5 py-3 text-xs text-muted-foreground">Before/after report on {longDate(p.reportDueAt)}.</p>}
    </SectionCard>
  );
}

const PAIR_STATUS: Record<BudgetPairDTO["status"], { label: string; tone: "success" | "secondary" | "warning" | "destructive" }> = {
  pending: { label: "Waiting", tone: "warning" },
  applied: { label: "Applied", tone: "success" },
  dismissed: { label: "Dismissed", tone: "secondary" },
  failed: { label: "Failed", tone: "destructive" },
  expired: { label: "Expired", tone: "secondary" },
};

/**
 * The moves as balanced pairs: each increase with the cut that funds it. A pair is approved or dismissed as
 * one, so approving only some of them never changes the total daily budget.
 */
function PairsBlock({ proposal: p, canEdit, busy, act }: { proposal: BudgetProposalDTO; canEdit: boolean; busy: string | null; act: (path: string, key: string, success: string) => Promise<void> }) {
  const { workspace } = useWorkspace();
  const side = (x: BudgetPairDTO["from"]) => (x ? <span className="font-medium">{x.campaignName}</span> : null);
  return (
    <div className="border-t px-5 py-4">
      <h3 className="text-sm font-semibold">Balanced pairs</h3>
      <p className="mb-3 text-xs text-muted-foreground">Each increase is linked to the cut that pays for it. Approving a pair changes both at once (the cut first), so approving only some pairs keeps the total daily budget the same.</p>
      <ul className="divide-y rounded-lg border">
        {p.pairs.map((x) => {
          const key = (x.from ?? x.to)!.suggestionId;
          const name = [x.from?.campaignName, x.to?.campaignName].filter(Boolean).join(" → ");
          return (
            <li key={x.key} className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1 text-[0.8125rem]">
                <p className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold tabular">{money(x.amount, p.currency, { decimals: 0 })}/day</span>
                  {x.from && x.to ? (
                    <>
                      from {side(x.from)} <ArrowRight className="size-3 text-muted-foreground" aria-label="to" /> {side(x.to)}
                    </>
                  ) : x.from ? (
                    <>less on {side(x.from)} (nothing needs it, so the total goes down)</>
                  ) : (
                    <>more on {side(x.to)} (within your total cap)</>
                  )}
                </p>
                {x.from && x.to && x.from.currency !== x.to.currency && (
                  <p className="text-xs text-muted-foreground">
                    −{money(x.from.amount, x.from.currency)} / +{money(x.to.amount, x.to.currency)} in each account&apos;s currency
                  </p>
                )}
                {x.error && <p className="text-xs text-destructive">{x.error}</p>}
              </div>
              <Badge variant={PAIR_STATUS[x.status].tone}>{PAIR_STATUS[x.status].label}</Badge>
              {canEdit && x.status === "pending" && (
                <span className="inline-flex gap-1.5">
                  <Button size="sm" variant="outline" aria-label={`Approve ${name}`} disabled={!!busy} loading={busy === key} onClick={() => act(`/workspaces/${workspace.id}/rule-suggestions/${key}/approve`, key, `Applied: ${name}`)}>
                    {busy !== key && <Check />} Approve pair
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Dismiss ${name}`} disabled={!!busy} onClick={() => act(`/workspaces/${workspace.id}/rule-suggestions/${key}/dismiss`, `d-${key}`, "Dismissed")}>
                    <X />
                  </Button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ReportBlock({ proposal: p }: { proposal: BudgetProposalDTO }) {
  const r = p.report!;
  return (
    <div className="mx-5 my-3 rounded-xl border bg-sunken/60 p-4">
      <p className="text-sm font-semibold">Before and after ({r.days} days each)</p>
      <p className={cn("text-sm", r.total.better ? "text-success" : r.total.better === false ? "text-destructive" : "text-muted-foreground")}>{r.verdict}</p>
      <ul className="mt-2 space-y-1 text-[0.8125rem] text-muted-foreground">
        {r.rows.map((row) => (
          <li key={row.campaignId}>
            <span className="font-medium text-foreground">{row.campaignName}</span> ({pct(row.changePct)}): {efficiencyText(r.goal, row.before.efficiency, r.currency)} → {efficiencyText(r.goal, row.after.efficiency, r.currency)}
            {" · "}spend {money(row.before.spend, r.currency, { decimals: 0 })} → {money(row.after.spend, r.currency, { decimals: 0 })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CampaignsCard({ proposal: p }: { proposal: BudgetProposalDTO }) {
  const [open, setOpen] = useState(false);
  const rows = open ? p.campaigns : p.campaigns.slice(0, 6);
  return (
    <SectionCard title="Every campaign it checked" description="Recent days count more. Next result = what one more result would cost at today's budget, and after the move." bodyClassName="px-0 pb-1">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Campaign</TableHead>
            <TableHead>Verdict</TableHead>
            <TableHead className="text-right">Spend</TableHead>
            <TableHead className="text-right">{p.goal === "roas" ? "Won value" : "Results"}</TableHead>
            <TableHead className="text-right">{p.goal === "roas" ? "ROAS" : "Cost per result"}</TableHead>
            <TableHead className="text-right">{p.goal === "roas" ? "Next rupee returns" : "Next result costs"}</TableHead>
            <TableHead className="text-right">Trend</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c) => (
            <TableRow key={c.id}>
              <TableCell>
                <div className="flex items-center gap-2"><PlatformIcon platform={c.platform as Platform} /><span className="font-medium">{c.name}</span></div>
                <div className="max-w-[26rem] text-xs text-muted-foreground [overflow-wrap:anywhere]">{c.why}</div>
              </TableCell>
              <TableCell><Badge variant={VERDICT[c.verdict].tone}>{VERDICT[c.verdict].label}</Badge></TableCell>
              <TableCell className="text-right tabular">{money(c.spend, p.currency, { decimals: 0 })}</TableCell>
              <TableCell className="text-right tabular">{p.goal === "roas" ? money(c.results, p.currency, { decimals: 0 }) : num1(c.results)}</TableCell>
              <TableCell className="text-right tabular">{efficiencyText(p.goal, c.efficiency, p.currency)}</TableCell>
              <TableCell className="text-right tabular whitespace-nowrap">
                {c.marginalNow == null ? "—" : efficiencyText(p.goal, c.marginalNow, p.currency)}
                {c.marginalAfter != null && c.verdict === "move" ? ` → ${efficiencyText(p.goal, c.marginalAfter, p.currency)}` : ""}
              </TableCell>
              <TableCell className={cn("text-right tabular", c.trend == null ? "" : c.trend > 0.1 ? "text-success" : c.trend < -0.1 ? "text-destructive" : "")}>{c.trend == null ? "—" : pct(c.trend * 100)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {p.campaigns.length > 6 && (
        <div className="px-5 py-2"><Button variant="link" size="sm" onClick={() => setOpen((v) => !v)}>{open ? "Show fewer" : `Show all ${p.campaigns.length}`}</Button></div>
      )}
    </SectionCard>
  );
}

function HistoryCard({ proposals }: { proposals: BudgetProposalDTO[] }) {
  return (
    <SectionCard title="Earlier plans" description="With the before/after report a week after a plan was applied.">
      <ul className="divide-y">
        {proposals.map((p) => (
          <li key={p.id} className="py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{longDate(p.createdAt)}</span>
              <Badge variant="secondary">{PROPOSAL_STATUS[p.status]}</Badge>
              <span className="text-muted-foreground">{p.moves.length} {p.moves.length === 1 ? "move" : "moves"}</span>
            </div>
            <p className="text-[0.8125rem] text-muted-foreground">{p.report?.verdict ?? p.summary}</p>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

// ───────── Settings dialog ─────────

function NumberField({ id, label, hint, value, onChange, min, max, step }: { id: string; label: string; hint?: string; value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" inputMode="decimal" min={min} max={max} step={step ?? 1} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function OptimizerDialog({ optimizer, onClose }: { optimizer: BudgetOptimizerDTO | null; onClose: () => void }) {
  const { workspace } = useWorkspace();
  const campaigns = useOptimizationCampaigns(workspace.id);
  const refresh = useRefreshOptimization(workspace.id);
  const [name, setName] = useState(optimizer?.name ?? "Daily budget rebalance");
  const [isActive, setActive] = useState(optimizer?.isActive ?? true);
  const [autoApply, setAutoApply] = useState(optimizer?.autoApply ?? false);
  const [s, setS] = useState<BudgetOptimizerSettings>(optimizer?.settings ?? DEFAULTS);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof BudgetOptimizerSettings>(k: K, v: BudgetOptimizerSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const platforms = useMemo(() => [...new Set((campaigns.data ?? []).map((c) => c.platform))], [campaigns.data]);

  async function save() {
    setSaving(true);
    try {
      const body = { name, isActive, autoApply, settings: s };
      if (optimizer) await api(`/workspaces/${workspace.id}/budget-optimizers/${optimizer.id}`, { method: "PUT", body });
      else await api(`/workspaces/${workspace.id}/budget-optimizers`, { method: "POST", body });
      toast.success(optimizer ? "Optimizer saved" : "Optimizer created", { description: optimizer ? "Waiting moves from before were withdrawn." : "It runs once a day; press Run now to see today's plan." });
      await refresh();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!optimizer) return;
    try {
      await api(`/workspaces/${workspace.id}/budget-optimizers/${optimizer.id}`, { method: "DELETE" });
      toast.success("Optimizer deleted");
      await refresh();
      onClose();
    } catch (err) {
      toastError(err);
    }
  }

  const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{optimizer ? "Optimizer settings" : "New budget optimizer"}</DialogTitle>
          <DialogDescription>Budgets are in {workspace.currency} per day; campaigns in other currencies are converted.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="bo-name">Name</Label>
              <Input id="bo-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="bo-goal">Optimize for</Label>
              <select id="bo-goal" value={s.goal} onChange={(e) => set("goal", e.target.value as BudgetGoal)} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                {BUDGET_GOALS.map((g) => <option key={g} value={g}>{BUDGET_GOAL_INFO[g].label}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">{BUDGET_GOAL_INFO[s.goal].explain}</p>
            </div>
          </div>

          <fieldset className="grid gap-3 rounded-xl border p-3 sm:grid-cols-3">
            <legend className="px-1 text-xs font-semibold text-muted-foreground">Limits</legend>
            <div className="space-y-1">
              <Label htmlFor="bo-total">Total daily budget</Label>
              <select id="bo-total" value={s.totalMode} onChange={(e) => set("totalMode", e.target.value as "fixed" | "capped")} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                <option value="fixed">Stays the same (only moves money)</option>
                <option value="capped">May change, up to a cap</option>
              </select>
            </div>
            {s.totalMode === "capped" && (
              <>
                <NumberField id="bo-cap" label="Most per day, all campaigns" value={s.totalCap} onChange={(v) => set("totalCap", v)} min={1} />
                <NumberField id="bo-target" label={s.goal === "roas" ? "Add money only while ROAS beats" : "Add money only while a result costs under"} hint="Leave empty to only move money under the cap." value={s.target} onChange={(v) => set("target", v)} min={0} step={s.goal === "roas" ? 0.1 : 1} />
              </>
            )}
            <NumberField id="bo-max" label="Max change per campaign per day (%)" value={s.maxChangePct} onChange={(v) => set("maxChangePct", v ?? 20)} min={1} max={50} />
            <NumberField id="bo-min" label="Never below (per campaign per day)" value={s.minBudget} onChange={(v) => set("minBudget", v ?? 0)} min={0} />
            <NumberField id="bo-learn" label="Skip campaigns edited in the last (days)" hint="Lets the platform finish learning. 0 = off." value={s.learningDays} onChange={(v) => set("learningDays", v ?? 0)} min={0} max={30} />
          </fieldset>

          <fieldset className="grid gap-3 rounded-xl border p-3 sm:grid-cols-3">
            <legend className="px-1 text-xs font-semibold text-muted-foreground">Data it needs</legend>
            <NumberField id="bo-lookback" label="Learn from the last (days)" value={s.lookbackDays} onChange={(v) => set("lookbackDays", v ?? 28)} min={14} max={90} />
            <NumberField id="bo-half" label="Recent-days weight: halves every (days)" value={s.halfLifeDays} onChange={(v) => set("halfLifeDays", v ?? 7)} min={3} max={60} />
            <NumberField id="bo-mindays" label="Days with spend, at least" value={s.minDays} onChange={(v) => set("minDays", v ?? 7)} min={3} max={60} />
            <NumberField id="bo-minspend" label="Spend in that time, at least" value={s.minSpend} onChange={(v) => set("minSpend", v ?? 0)} min={0} />
            <NumberField id="bo-minres" label={`${s.goal === "roas" ? "Won value" : "Results"} in that time, at least`} value={s.minResults} onChange={(v) => set("minResults", v ?? 1)} min={1} />
          </fieldset>

          {platforms.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Platforms it may change <span className="font-normal text-muted-foreground">(none ticked = all)</span></p>
              <div className="flex flex-wrap gap-3">
                {platforms.map((p) => (
                  <label key={p} className="flex items-center gap-1.5 text-sm">
                    <Checkbox checked={s.platforms.includes(p)} onCheckedChange={() => set("platforms", toggleIn(s.platforms, p) as Platform[])} /> {PLATFORM_INFO[p].name}
                  </label>
                ))}
              </div>
            </div>
          )}

          <ExcludePicker campaigns={campaigns.data ?? []} value={s.excludedCampaignIds} onChange={(v) => set("excludedCampaignIds", v)} />

          <div className="grid gap-2 rounded-xl border p-3">
            <label className="flex items-center justify-between gap-3 text-sm">
              <span><span className="font-semibold">Runs every day</span><span className="block text-xs text-muted-foreground">Off: it only plans when you press Run now.</span></span>
              <Switch checked={isActive} onCheckedChange={setActive} />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                <span className="font-semibold">Apply moves without asking</span>
                <span className="block text-xs text-muted-foreground">Off (recommended): every move waits in Automations for your approval. On: budgets change on the platforms right after each daily run.</span>
              </span>
              <Switch checked={autoApply} onCheckedChange={setAutoApply} />
            </label>
            {autoApply && <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">Budgets will change on your ad platforms every day without a person checking. Every change is still logged in Activity.</p>}
          </div>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {optimizer ? (
            confirmDelete ? (
              <Button variant="destructive" onClick={remove}>Delete for good</Button>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>Delete</Button>
            )
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={save} loading={saving}>{optimizer ? "Save" : "Create"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ExcludePicker({ campaigns, value, onChange }: { campaigns: OptimizationCampaign[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const shown = campaigns.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 50);
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Campaigns to leave alone <span className="font-normal text-muted-foreground">({value.length} picked)</span></p>
      <Input placeholder="Search campaigns" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search campaigns" />
      <ul className="max-h-44 overflow-y-auto rounded-lg border">
        {shown.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">No campaigns.</li>}
        {shown.map((c) => (
          <li key={c.id}>
            <label className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted">
              <Checkbox checked={value.includes(c.id)} onCheckedChange={() => onChange(value.includes(c.id) ? value.filter((x) => x !== c.id) : [...value, c.id])} />
              <PlatformIcon platform={c.platform} />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{c.dailyBudget == null ? "ad-set budgets" : `${money(c.dailyBudget, c.currency, { decimals: 0 })}/day`}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A small card on the Automations page that leads to the optimizer. */
export function BudgetOptimizerCard() {
  const { workspace } = useWorkspace();
  const optimizers = useBudgetOptimizers(workspace.id);
  const first = optimizers.data?.[0];
  const waiting = (optimizers.data ?? []).reduce((n, o) => n + (o.latest?.moves.filter((m) => m.status === "pending").length ?? 0), 0);
  return (
    <Link href={`/w/${workspace.id}/automations/budget-optimizer`} className="group block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" data-testid="budget-optimizer-card">
      <Card className="lift flex flex-row items-center gap-3 p-5 group-hover:border-primary/40">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink"><Scale className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[0.9375rem] font-bold">Budget optimizer</h3>
            {waiting > 0 && <Badge variant="warning">{waiting} waiting</Badge>}
            {first?.autoApply && <Badge variant="warning">Applies automatically</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">{first ? (first.latest?.summary ?? "Set up; runs once a day.") : "Move daily budget toward the campaigns that bring good leads cheapest, within your limits."}</p>
        </div>
        <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Card>
    </Link>
  );
}
