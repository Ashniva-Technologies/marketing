"use client";

import { MMM_MIN_DAYS, money, number, type MmmAllocation, type MmmOutcome, type MmmResultDTO, type MmmRunDTO } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Calculator, Play, Plus, Trash2, Tv } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { CopilotChart } from "@/components/copilot/copilot-chart";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { KpiTile } from "@/components/ui/kpi-tile";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { longDate, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { useMmm } from "@/lib/measurement-queries";

const pct = (v: number | null | undefined, d = 0) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);

export function MmmPage() {
  const { workspace } = useWorkspace();
  const q = useMmm(workspace.id);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Marketing mix model"
        description="A statistical estimate of how much each channel (including TV, print or hoardings you enter) adds to your leads or revenue, with carry-over and diminishing returns. It is a model, not a measurement: use it next to incrementality tests and attribution."
      >
        <Link href={`/w/${workspace.id}/reports`} className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden /> Reports
        </Link>
      </PageHeader>
      {q.isError ? (
        <Card><ErrorState message={q.error.message} onRetry={() => q.refetch()} /></Card>
      ) : !q.data ? (
        <LoadingState variant="cards" rows={3} label="Loading the model" />
      ) : (
        <>
          <RunCard latest={q.data.latest} canEdit={q.data.canEdit} />
          {(() => {
            const run = q.data.latest?.status === "done" ? q.data.latest : q.data.lastDone;
            return run?.result ? <Results run={run} result={run.result} /> : null;
          })()}
          <OfflineSpend />
        </>
      )}
    </div>
  );
}

function RunCard({ latest, canEdit }: { latest: MmmRunDTO | null; canEdit: boolean }) {
  const { workspace } = useWorkspace();
  const qc = useQueryClient();
  const [outcome, setOutcome] = useState<MmmOutcome>(latest?.outcome ?? "leads");
  const [days, setDays] = useState(String(latest?.settings.days ?? 365));
  const [busy, setBusy] = useState(false);
  const working = latest?.status === "queued" || latest?.status === "running";

  async function run() {
    setBusy(true);
    try {
      await api(`/workspaces/${workspace.id}/mmm/run`, { method: "POST", body: { outcome, days: Number(days) } });
      toast.success("Model queued", { description: "It runs in the background and takes up to a minute." });
      await qc.invalidateQueries({ queryKey: ["mmm", workspace.id] });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      title="Run the model"
      description={`Needs at least ${MMM_MIN_DAYS} days of spend and results, with spend that goes up and down over time. The model refreshes itself weekly.`}
      action={latest && <Badge variant={latest.status === "done" ? "success" : latest.status === "failed" ? "destructive" : latest.status === "insufficient" ? "warning" : "info"} dot pulse={working}>{latest.status === "insufficient" ? "Not enough data" : latest.status === "done" ? `Fitted ${timeAgo(latest.finishedAt ?? latest.createdAt)}` : latest.status}</Badge>}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label>Explain</Label>
          <Select value={outcome} onValueChange={(v) => setOutcome(v as MmmOutcome)} disabled={!canEdit}>
            <SelectTrigger className="w-[220px]" aria-label="Outcome"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="leads">Leads (all sources)</SelectItem>
              <SelectItem value="revenue">Revenue (Shopify, offline sales, won leads)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>History</Label>
          <Select value={days} onValueChange={setDays} disabled={!canEdit}>
            <SelectTrigger className="w-[160px]" aria-label="History"><SelectValue /></SelectTrigger>
            <SelectContent>
              {[90, 180, 365, 545, 730].map((d) => <SelectItem key={d} value={String(d)}>Last {d} days</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {canEdit && <Button disabled={busy || working} onClick={() => void run()}><Play aria-hidden /> {working ? "Running…" : "Run model"}</Button>}
      </div>
      {latest?.status === "insufficient" && (
        <div className="mt-4 rounded-lg border border-warning/40 bg-warning-soft/60 p-3 text-sm" data-testid="mmm-insufficient">
          <p className="font-semibold text-warning">Not enough data yet</p>
          <p className="text-muted-foreground">{latest.error}</p>
        </div>
      )}
      {latest?.status === "failed" && <p className="mt-3 text-sm text-destructive">{latest.error}</p>}
    </SectionCard>
  );
}

function Results({ run, result }: { run: MmmRunDTO; result: MmmResultDTO }) {
  const m = result.model;
  const cur = result.currency;
  const leads = result.outcome === "leads";
  const fmtOut = (v: number) => (leads ? number(v, { decimals: 0 }) : money(v, cur));
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-dashed p-3 text-[0.8125rem] text-muted-foreground">
        <b className="text-foreground">Model estimate.</b> Fitted on {longDate(m.from)} – {longDate(m.to)} ({m.days} days). Ranges are 80% bootstrap intervals. Fit: {m.fit.quality} (R² {m.fit.r2.toFixed(2)}{m.fit.holdoutMape != null ? `, last 14 days predicted within ${pct(m.fit.holdoutMape)}` : ""}).
        {m.warnings.length > 0 && <span> {m.warnings.join(" ")}</span>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label={leads ? "Leads explained" : "Revenue explained"} value={fmtOut(m.totalOutcome)} footnote={`${m.channels.length} channel${m.channels.length === 1 ? "" : "s"} modelled`} lift={false} />
        <KpiTile label="Base (would come anyway)" value={pct(m.baseShare)} footnote={fmtOut(m.baseContribution)} lift={false} />
        <KpiTile label="From media" value={pct(1 - m.baseShare)} footnote={fmtOut(m.totalOutcome - m.baseContribution)} lift={false} />
        <KpiTile label="Fit quality" value={m.fit.quality} footnote={`R² ${m.fit.r2.toFixed(2)}`} lift={false} />
      </div>

      <SectionCard title="What each channel adds" description={leads ? "Leads the model credits to each channel, the cost per credited lead and the extra leads per extra rupee at today's level." : "Revenue the model credits to each channel, ROI (revenue per unit spent) and the marginal ROI at today's level."} flush>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Channel</TableHead>
              <TableHead className="text-right">Spend</TableHead>
              <TableHead className="text-right">Credited (range)</TableHead>
              <TableHead className="text-right">Share</TableHead>
              <TableHead className="text-right">{leads ? "Cost per lead (range)" : "ROI (range)"}</TableHead>
              <TableHead className="text-right">{leads ? "Leads per extra 1,000" : "Marginal ROI"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {m.channels.map((c) => (
              <TableRow key={c.key}>
                <TableCell className="font-medium">{c.label}{c.offline && <Badge variant="secondary" className="ml-1.5 text-[10px]">offline</Badge>}</TableCell>
                <TableCell className="text-right tabular">{money(c.spend, cur)}</TableCell>
                <TableCell className="text-right tabular">{fmtOut(c.contribution)} <span className="text-xs text-muted-foreground">({fmtOut(c.contributionLow)}–{fmtOut(c.contributionHigh)})</span></TableCell>
                <TableCell className="text-right tabular">{pct(c.share, 1)}</TableCell>
                <TableCell className="text-right tabular">
                  {leads
                    ? <>{c.costPerResult == null ? "—" : money(c.costPerResult, cur)} <span className="text-xs text-muted-foreground">({c.roiHigh ? money(1 / c.roiHigh, cur) : "—"}–{c.roiLow ? money(1 / c.roiLow, cur) : "∞"})</span></>
                    : <>{c.roi == null ? "—" : `${c.roi.toFixed(2)}×`} <span className="text-xs text-muted-foreground">({c.roiLow?.toFixed(2) ?? "—"}–{c.roiHigh?.toFixed(2) ?? "—"})</span></>}
                </TableCell>
                <TableCell className="text-right tabular">{c.marginalRoi == null ? "—" : leads ? number(c.marginalRoi * 1000, { decimals: 1 }) : `${c.marginalRoi.toFixed(2)}×`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {m.excluded.length > 0 && (
          <p className="border-t px-5 py-3 text-xs text-muted-foreground">Left out: {m.excluded.map((e) => `${e.label} (${e.reason})`).join("; ")}.</p>
        )}
      </SectionCard>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard title="Actual vs model" description="Weekly totals: what happened, what the model expected, and the base it expects without media.">
          <CopilotChart spec={{ type: "line", title: leads ? "Leads per week" : "Revenue per week", unit: leads ? "number" : "money", currency: leads ? null : cur, x: m.weekly.map((w) => w.week), series: [{ key: "actual", label: "Actual", values: m.weekly.map((w) => w.actual) }, { key: "fitted", label: "Model", values: m.weekly.map((w) => w.fitted) }, { key: "base", label: "Base", values: m.weekly.map((w) => w.base) }] }} />
        </SectionCard>
        <SectionCard title="Response curves" description="Daily results the model expects at each daily spend level, once carry-over settles. Flattening = diminishing returns.">
          {m.channels.length > 0 && (
            <CopilotChart
              spec={{
                type: "line",
                title: leads ? "Leads per day" : "Revenue per day",
                unit: leads ? "number" : "money",
                currency: leads ? null : cur,
                x: m.channels[0]!.curve.map((_, i) => `${i * 10}%`),
                series: m.channels.slice(0, 4).map((c) => ({ key: c.key.replace(/[^a-z0-9]/gi, "_"), label: c.label, values: c.curve.map((p) => p.outcome) })),
              }}
            />
          )}
          <p className="mt-2 text-xs text-muted-foreground">X axis: 0% to 100% of each channel&apos;s curve range (up to twice its average daily spend). {m.channels.map((c) => `${c.label}: up to ${money(c.curve.at(-1)?.spend ?? 0, cur)}/day`).join(" · ")}</p>
        </SectionCard>
      </div>

      <Allocation result={result} />

      {result.comparison.length > 0 && (
        <SectionCard title="Compared with attribution and incrementality" description="Where the three agree you can act with more confidence; where they disagree, run a geo test (Reports → Incrementality)." flush>
          <Table>
            <TableHeader><TableRow><TableHead>Channel</TableHead><TableHead className="text-right">Mix model share</TableHead><TableHead className="text-right">Attributed share</TableHead><TableHead className="text-right">Measured lift</TableHead></TableRow></TableHeader>
            <TableBody>
              {result.comparison.map((c) => (
                <TableRow key={c.key}>
                  <TableCell className="font-medium">{c.label}</TableCell>
                  <TableCell className="text-right tabular">{pct(c.mmmShare, 1)}</TableCell>
                  <TableCell className="text-right tabular">{pct(c.attributedShare, 1)}</TableCell>
                  <TableCell className="text-right tabular" title={c.liftSource ?? undefined}>{c.liftPct == null ? "—" : `${c.liftPct > 0 ? "+" : ""}${c.liftPct}%`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="border-t px-5 py-3 text-xs text-muted-foreground">Attributed share = {leads ? "leads each platform brought (last touch on the lead)" : "platform-reported conversion value plus won-lead value per platform"}, among the modelled paid channels. Data-driven attribution for the website is under Site → Ads & leads. Run {longDate(run.createdAt.slice(0, 10))}.</p>
        </SectionCard>
      )}
    </div>
  );
}

function Allocation({ result }: { result: MmmResultDTO }) {
  const { workspace } = useWorkspace();
  const m = result.model;
  const cur = result.currency;
  const current = m.channels.reduce((s, c) => s + c.avgDailySpend, 0);
  const [budget, setBudget] = useState(String(Math.round(current)));
  const [bounds, setBounds] = useState<Record<string, { min: string; max: string }>>(() => Object.fromEntries(m.channels.map((c) => [c.key, { min: String(Math.round(c.avgDailySpend * 0.5)), max: String(Math.round(c.avgDailySpend * 1.5)) }])));
  const [plan, setPlan] = useState<MmmAllocation | null>(null);
  const [busy, setBusy] = useState(false);
  const leads = result.outcome === "leads";

  async function suggest() {
    setBusy(true);
    try {
      setPlan(await api<MmmAllocation>(`/workspaces/${workspace.id}/mmm/allocate`, { method: "POST", body: { dailyBudget: Number(budget), bounds: m.channels.map((c) => ({ key: c.key, min: Number(bounds[c.key]?.min ?? 0), max: Number(bounds[c.key]?.max ?? 0) })) } }));
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard title="Budget split suggestion" description="Splits a daily budget along the response curves, inside each channel's min and max. A model estimate: change budgets step by step and watch the results.">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="mmm-budget">Daily budget ({cur})</Label>
            <Input id="mmm-budget" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} className="w-[160px]" />
          </div>
          <Button variant="secondary" disabled={busy || !(Number(budget) > 0)} onClick={() => void suggest()}><Calculator aria-hidden /> Suggest a split</Button>
          <span className="text-xs text-muted-foreground">Today: about {money(current, cur)} a day across these channels.</span>
        </div>
        <Table>
          <TableHeader><TableRow><TableHead>Channel</TableHead><TableHead className="text-right">Today</TableHead><TableHead className="text-right">Min</TableHead><TableHead className="text-right">Max</TableHead><TableHead className="text-right">Suggested</TableHead><TableHead className="text-right">{leads ? "Leads/day" : "Revenue/day"} (model)</TableHead></TableRow></TableHeader>
          <TableBody>
            {m.channels.map((c) => {
              const p = plan?.channels.find((x) => x.key === c.key);
              return (
                <TableRow key={c.key}>
                  <TableCell className="font-medium">{c.label}</TableCell>
                  <TableCell className="text-right tabular">{money(c.avgDailySpend, cur)}</TableCell>
                  <TableCell className="text-right"><Input aria-label={`${c.label} minimum`} className="ml-auto h-8 w-24 text-right" inputMode="decimal" value={bounds[c.key]?.min ?? ""} onChange={(e) => setBounds({ ...bounds, [c.key]: { ...bounds[c.key]!, min: e.target.value } })} /></TableCell>
                  <TableCell className="text-right"><Input aria-label={`${c.label} maximum`} className="ml-auto h-8 w-24 text-right" inputMode="decimal" value={bounds[c.key]?.max ?? ""} onChange={(e) => setBounds({ ...bounds, [c.key]: { ...bounds[c.key]!, max: e.target.value } })} /></TableCell>
                  <TableCell className="text-right font-semibold tabular">{p ? money(p.suggested, cur) : "—"}</TableCell>
                  <TableCell className="text-right tabular">{p ? `${leads ? number(p.currentOutcome, { decimals: 1 }) : money(p.currentOutcome, cur)} → ${leads ? number(p.suggestedOutcome, { decimals: 1 }) : money(p.suggestedOutcome, cur)}` : "—"}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {plan && (
          <p className="text-sm font-semibold">
            The model expects {leads ? number(plan.suggestedOutcome, { decimals: 1 }) : money(plan.suggestedOutcome, cur)} a day from these channels with this split, against {leads ? number(plan.currentOutcome, { decimals: 1 }) : money(plan.currentOutcome, cur)} at today&apos;s split{plan.liftPct != null ? ` (${plan.liftPct > 0 ? "+" : ""}${plan.liftPct}%)` : ""}.
          </p>
        )}
      </div>
    </SectionCard>
  );
}

function OfflineSpend() {
  const { workspace } = useWorkspace();
  const q = useMmm(workspace.id);
  const qc = useQueryClient();
  const canEdit = !!q.data?.canEdit;
  const [form, setForm] = useState({ channel: "", startDate: "", endDate: "", amount: "", note: "" });
  const [busy, setBusy] = useState(false);
  const cur = q.data?.currency ?? workspace.currency;

  async function add() {
    setBusy(true);
    try {
      await api(`/workspaces/${workspace.id}/mmm/offline-spend`, { method: "POST", body: { channel: form.channel, startDate: form.startDate, endDate: form.endDate, amount: Number(form.amount), note: form.note || null } });
      setForm({ channel: form.channel, startDate: "", endDate: "", amount: "", note: "" });
      toast.success("Offline spend added", { description: "Run the model again to include it." });
      await qc.invalidateQueries({ queryKey: ["mmm", workspace.id] });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    try {
      await api(`/workspaces/${workspace.id}/mmm/offline-spend/${id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["mmm", workspace.id] });
    } catch (err) {
      toastError(err);
    }
  }

  return (
    <SectionCard title="Offline channels" description={`TV, print, radio, hoardings and other spend the app can't sync. Enter each flight with its total in ${cur}; it is spread evenly over its days.`}>
      <div className="space-y-4">
        {canEdit && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="space-y-1.5 lg:col-span-1"><Label htmlFor="off-ch">Channel</Label><Input id="off-ch" value={form.channel} placeholder="TV" onChange={(e) => setForm({ ...form, channel: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="off-from">From</Label><Input id="off-from" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="off-to">To</Label><Input id="off-to" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="off-amt">Total ({cur})</Label><Input id="off-amt" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="off-note">Note</Label><Input id="off-note" value={form.note} placeholder="Optional" onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
            <div className="flex items-end"><Button className="w-full" disabled={busy || !form.channel || !form.startDate || !form.endDate || !(Number(form.amount) > 0)} onClick={() => void add()}><Plus aria-hidden /> Add</Button></div>
          </div>
        )}
        {!q.data?.offline.length ? (
          <EmptyState icon={Tv} title="No offline spend yet" description="Add TV, print or outdoor flights so the model can tell their effect apart from digital." />
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Channel</TableHead><TableHead>Dates</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Note</TableHead>{canEdit && <TableHead />}</TableRow></TableHeader>
            <TableBody>
              {q.data.offline.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium">{o.channel}</TableCell>
                  <TableCell>{longDate(o.startDate)} – {longDate(o.endDate)}</TableCell>
                  <TableCell className="text-right tabular">{money(o.amount, cur)}</TableCell>
                  <TableCell className="max-w-[200px] truncate text-muted-foreground">{o.note ?? ""}</TableCell>
                  {canEdit && <TableCell className="text-right"><Button size="icon-xs" variant="ghost" aria-label={`Remove ${o.channel} entry`} onClick={() => void remove(o.id)}><Trash2 aria-hidden /></Button></TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </SectionCard>
  );
}
