"use client";

import {
  GEO_APPLY_MODES,
  LIFT_METRICS,
  LIFT_METRIC_LABELS,
  PLATFORMS,
  PLATFORM_INFO,
  REGION_LEVELS,
  money,
  type GeoApplyMode,
  type GeoTestDTO,
  type GeoTestResultDTO,
  type LiftMetric,
  type LiftStudyDTO,
  type Platform,
  type RegionLevel,
} from "@ashniva/shared";
import { ArrowLeft, FlaskConical, MapPin, Plus, Square, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { longDate } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { useGeoTest, useGeoTests, useLeadRegions, useLiftStudies, useOptimizationCampaigns, useRefreshIncrementality } from "@/lib/optimization-queries";
import { cn } from "@/lib/utils";

const STATUS: Record<GeoTestDTO["status"], { label: string; tone: "secondary" | "info" | "warning" | "success" }> = {
  DRAFT: { label: "Draft", tone: "secondary" },
  SCHEDULED: { label: "Starts soon", tone: "info" },
  RUNNING: { label: "Running", tone: "warning" },
  COMPLETED: { label: "Finished", tone: "success" },
  CANCELLED: { label: "Stopped", tone: "secondary" },
};
const LEVEL_LABEL: Record<RegionLevel, string> = { country: "Countries", state: "States", city: "Cities" };
const MODE_LABEL: Record<GeoApplyMode, { label: string; explain: string }> = {
  exclude: { label: "Exclude the regions", explain: "The app removes the test regions from the campaigns' targeting where the platform's API allows it, and gives you exact steps where it doesn't." },
  pause: { label: "Pause the campaigns", explain: "For campaigns that only run in the test regions: the app pauses them for the test and resumes them after." },
  manual: { label: "I'll do it myself", explain: "Nothing is changed by the app; you get exact steps for each campaign." },
};
const pctText = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`);
const isoToday = () => new Date().toISOString().slice(0, 10);
const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export function IncrementalityPage() {
  const { workspace, can } = useWorkspace();
  const tests = useGeoTests(workspace.id);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const canEdit = can("campaigns:edit");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Incrementality"
        description="Attribution says who touched a lead; incrementality asks whether the lead would have come anyway. Switch ads off in some regions, compare with regions where they keep running, and see what the ads truly add."
        actions={canEdit && <Button onClick={() => setCreating(true)}><Plus /> New geo test</Button>}
      >
        <Link href={`/w/${workspace.id}/reports`} className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden /> Reports
        </Link>
      </PageHeader>

      {tests.isError ? (
        <Card><ErrorState message={tests.error.message} onRetry={() => tests.refetch()} /></Card>
      ) : !tests.data ? (
        <LoadingState variant="cards" rows={2} label="Loading tests" />
      ) : tests.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={MapPin}
            title="No geo tests yet"
            description="Pick a few test regions where ads go off for 2–4 weeks and similar control regions where they keep running. Leads are counted by the city, state or country on the lead form."
            action={canEdit && <Button onClick={() => setCreating(true)}><Plus /> Plan a geo test</Button>}
          />
        </Card>
      ) : (
        <div className="stagger space-y-3">
          {tests.data.map((t) => (
            <GeoTestRow key={t.id} test={t} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)} />
          ))}
        </div>
      )}

      <LiftStudiesSection />
      {creating && <GeoTestDialog onClose={() => setCreating(false)} onCreated={(id) => setOpenId(id)} />}
    </div>
  );
}

function GeoTestRow({ test: t, open, onToggle }: { test: GeoTestDTO; open: boolean; onToggle: () => void }) {
  return (
    <Card className="gap-0 p-0">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full flex-col gap-2 p-5 text-left sm:flex-row sm:items-center">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink"><FlaskConical className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[0.9375rem] font-bold">{t.name}</h3>
            <Badge variant={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge>
          </div>
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            Ads off in {t.testRegions.join(", ")} · compared with {t.controlRegions.join(", ")} · {longDate(t.startDate)} – {longDate(t.endDate)}
          </p>
          {t.result?.verdict && <p className="mt-1 text-sm font-semibold">{t.result.verdict}</p>}
        </div>
        <span className="text-[0.8125rem] font-semibold text-primary">{open ? "Hide" : "Open"}</span>
      </button>
      {open && <GeoTestDetail id={t.id} />}
    </Card>
  );
}

function GeoTestDetail({ id }: { id: string }) {
  const { workspace, can } = useWorkspace();
  const q = useGeoTest(workspace.id, id);
  const refresh = useRefreshIncrementality(workspace.id);
  const [busy, setBusy] = useState<string | null>(null);
  const canEdit = can("campaigns:edit");
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => q.refetch()} />;
  if (!q.data) return <LoadingState variant="table" rows={2} label="Loading test" />;
  const t = q.data;
  const r = t.result;

  async function act(path: string, key: string, body: unknown, message: string, method: "POST" | "DELETE" = "POST") {
    setBusy(key);
    try {
      await api(path, { method, body });
      toast.success(message);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
      await refresh();
    }
  }
  const base = `/workspaces/${workspace.id}/geo-tests/${t.id}`;

  return (
    <div className="space-y-4 border-t p-5">
      {r && <ResultBlock result={r} />}
      {t.actions.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">What was done to each campaign</p>
          <ul className="space-y-2">
            {t.actions.map((a) => (
              <li key={a.campaignId} className="rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <PlatformIcon platform={a.platform as Platform} />
                  <span className="font-medium">{a.campaignName}</span>
                  <Badge variant={a.kind === "manual" ? "info" : a.ok ? "success" : "destructive"}>{a.kind === "paused" ? "Paused by the app" : a.kind === "excluded" ? "Regions excluded by the app" : "Do it yourself"}</Badge>
                  {a.restored && a.kind !== "manual" && <Badge variant="secondary">Switched back on</Badge>}
                </div>
                {a.error && <p className="mt-1 text-xs text-destructive">{a.error}</p>}
                {a.kind === "manual" && (
                  <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-[0.8125rem] text-muted-foreground">
                    {a.steps.map((s) => <li key={s}>{s}</li>)}
                  </ol>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          {(t.status === "DRAFT" || t.status === "SCHEDULED") && (
            <Button onClick={() => act(`${base}/start`, "start", undefined, "Test started")} loading={busy === "start"} disabled={!!busy}>
              Start test
            </Button>
          )}
          {t.status === "RUNNING" && (
            <>
              <Button variant="outline" onClick={() => act(`${base}/end`, "finish", { reason: "completed" }, "Test finished; ads are back on")} loading={busy === "finish"} disabled={!!busy}>
                <Square /> Finish now
              </Button>
              <Button variant="ghost" onClick={() => act(`${base}/end`, "cancel", { reason: "cancelled" }, "Test stopped; ads are back on")} disabled={!!busy}>Stop and discard</Button>
            </>
          )}
          {t.status === "SCHEDULED" && <Button variant="ghost" onClick={() => act(`${base}/end`, "cancel", { reason: "cancelled" }, "Test cancelled")} disabled={!!busy}>Cancel</Button>}
          {t.status !== "RUNNING" && (
            <Button variant="ghost" onClick={() => act(base, "delete", undefined, "Test deleted", "DELETE")} disabled={!!busy}><Trash2 /> Delete</Button>
          )}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Counting {LIFT_METRIC_LABELS[t.metric].word} by {t.regionLevel}, compared with the {t.preDays} days before the test. Leads are placed by the city, state or country on the lead form (and phone code for countries); website visits carry no location, so they aren&apos;t used.
      </p>
    </div>
  );
}

function ResultBlock({ result: r }: { result: GeoTestResultDTO }) {
  return (
    <div className="space-y-3">
      {r.ready ? (
        <div className="rounded-xl bg-primary-soft/60 p-4">
          <p className="text-base font-bold">{r.verdict}</p>
          <dl className="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-xs font-semibold text-muted-foreground">Lift from ads</dt><dd className="font-bold tabular-nums">{pctText(r.lift)}</dd></div>
            <div><dt className="text-xs font-semibold text-muted-foreground">Likely range (95%)</dt><dd className="font-bold tabular-nums">{pctText(r.low)} to {pctText(r.high)}</dd></div>
            <div><dt className="text-xs font-semibold text-muted-foreground">Extra {LIFT_METRIC_LABELS[r.metric].word} in test regions</dt><dd className="font-bold tabular-nums">{r.incremental == null ? "—" : r.metric === "wonValue" ? money(r.incremental) : Math.round(r.incremental)}</dd></div>
            <div><dt className="text-xs font-semibold text-muted-foreground">Test vs control, during ÷ before</dt><dd className="font-bold tabular-nums">{r.testIndex?.toFixed(2)} vs {r.controlIndex?.toFixed(2)}</dd></div>
          </dl>
        </div>
      ) : (
        <p className="rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">{r.message}</p>
      )}
      <DailyChart result={r} />
      <p className="text-xs text-muted-foreground">
        Before: test {r.totals.testPre}, control {r.totals.controlPre}. During: test {r.totals.testDuring}, control {r.totals.controlDuring}.
        {r.unknownRegion ? ` ${r.unknownRegion} leads had no location and weren't counted.` : ""} Difference in differences: each group&apos;s daily level during the test is compared with its own level before; the range comes from resampling days (bootstrap).
      </p>
    </div>
  );
}

/** Daily values of both groups, each scaled to its own average before the test, with the start marked. */
function DailyChart({ result: r }: { result: GeoTestResultDTO }) {
  if (r.days.length < 2) return null;
  const pre = r.days.filter((d) => d.period === "pre");
  const avg = (k: "test" | "control") => pre.reduce((s, d) => s + d[k], 0) / Math.max(1, pre.length) || 1;
  const at = avg("test");
  const ac = avg("control");
  const pts = r.days.map((d) => ({ t: d.test / at, c: d.control / ac }));
  const max = Math.max(2, ...pts.flatMap((p) => [p.t, p.c]));
  const W = 640;
  const H = 140;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => H - (v / max) * H;
  const line = (k: "t" | "c") => pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(" ");
  const startAt = r.days.findIndex((d) => d.period === "during");
  return (
    <figure className="space-y-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full" role="img" aria-label="Daily level of the test and control regions, each relative to its own average before the test">
        <line x1={0} x2={W} y1={y(1)} y2={y(1)} className="stroke-border" strokeDasharray="4 4" />
        {startAt > 0 && <line x1={x(startAt)} x2={x(startAt)} y1={0} y2={H} className="stroke-muted-foreground" strokeDasharray="2 3" />}
        <path d={line("c")} fill="none" className="stroke-muted-foreground" strokeWidth={1.5} />
        <path d={line("t")} fill="none" className="stroke-primary" strokeWidth={2} />
      </svg>
      <figcaption className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-primary" aria-hidden /> Test regions (ads off from the dotted line)</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-muted-foreground" aria-hidden /> Control regions</span>
        <span>1.0 = the group&apos;s usual day before the test</span>
      </figcaption>
    </figure>
  );
}

// ───────── New geo test ─────────

function RegionPicker({ label, level, value, onChange, taken }: { label: string; level: RegionLevel; value: string[]; onChange: (v: string[]) => void; taken: string[] }) {
  const { workspace } = useWorkspace();
  const regions = useLeadRegions(workspace.id, level);
  const [typed, setTyped] = useState("");
  const add = () => {
    const v = typed.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setTyped("");
  };
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {value.map((r) => (
          <button key={r} type="button" onClick={() => onChange(value.filter((x) => x !== r))} className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary-ink" aria-label={`Remove ${r}`}>
            {r} ×
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} placeholder={`Type a ${level} and press Enter`} aria-label={`${label}: add a ${level}`} />
        <Button type="button" variant="outline" onClick={add}>Add</Button>
      </div>
      {regions.data && regions.data.regions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {regions.data.regions.filter((r) => !value.includes(r.name) && !taken.includes(r.name)).slice(0, 12).map((r) => (
            <button key={r.name} type="button" onClick={() => onChange([...value, r.name])} className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted">
              + {r.name} <span className="tabular-nums">({r.leads})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function GeoTestDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { workspace } = useWorkspace();
  const campaigns = useOptimizationCampaigns(workspace.id);
  const refresh = useRefreshIncrementality(workspace.id);
  const [name, setName] = useState("Geo holdout");
  const [level, setLevel] = useState<RegionLevel>("state");
  const [testRegions, setTest] = useState<string[]>([]);
  const [controlRegions, setControl] = useState<string[]>([]);
  const [metric, setMetric] = useState<LiftMetric>("leads");
  const [startDate, setStart] = useState(isoToday());
  const [endDate, setEnd] = useState(isoIn(20));
  const [preDays, setPreDays] = useState(28);
  const [applyMode, setMode] = useState<GeoApplyMode>("exclude");
  const [campaignIds, setCampaigns] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const t = await api<GeoTestDTO>(`/workspaces/${workspace.id}/geo-tests`, { method: "POST", body: { name, regionLevel: level, testRegions, controlRegions, metric, startDate, endDate, preDays, applyMode, campaignIds } });
      toast.success("Test saved", { description: "Open it and press Start test when you're ready." });
      await refresh();
      onCreated(t.id);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New geo holdout test</DialogTitle>
          <DialogDescription>Ads go off in the test regions and keep running in the control regions. Pick regions that usually behave alike, and run it for 2–4 weeks.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="gt-name">Name</Label>
              <Input id="gt-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gt-level">Regions are</Label>
              <select id="gt-level" value={level} onChange={(e) => { setLevel(e.target.value as RegionLevel); setTest([]); setControl([]); }} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                {REGION_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
              </select>
            </div>
          </div>
          <RegionPicker label="Test regions (ads off)" level={level} value={testRegions} onChange={setTest} taken={controlRegions} />
          <RegionPicker label="Control regions (ads keep running)" level={level} value={controlRegions} onChange={setControl} taken={testRegions} />
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="gt-start">First day</Label>
              <Input id="gt-start" type="date" value={startDate} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gt-end">Last day</Label>
              <Input id="gt-end" type="date" value={endDate} onChange={(e) => setEnd(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gt-pre">Compare with days before</Label>
              <Input id="gt-pre" type="number" min={7} max={120} value={preDays} onChange={(e) => setPreDays(Number(e.target.value))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gt-metric">Measure</Label>
              <select id="gt-metric" value={metric} onChange={(e) => setMetric(e.target.value as LiftMetric)} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                {LIFT_METRICS.map((m) => <option key={m} value={m}>{LIFT_METRIC_LABELS[m].label}</option>)}
              </select>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">How the ads go off</legend>
            {GEO_APPLY_MODES.map((m) => (
              <label key={m} className={cn("flex gap-2 rounded-lg border p-2.5 text-sm", applyMode === m && "border-primary/50 bg-primary-soft/40")}>
                <input type="radio" name="gt-mode" value={m} checked={applyMode === m} onChange={() => setMode(m)} className="mt-1" />
                <span><span className="font-semibold">{MODE_LABEL[m].label}</span><span className="block text-xs text-muted-foreground">{MODE_LABEL[m].explain}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Campaigns <span className="font-normal text-muted-foreground">({campaignIds.length} picked)</span></p>
            <ul className="max-h-40 overflow-y-auto rounded-lg border">
              {(campaigns.data ?? []).map((c) => (
                <li key={c.id}>
                  <label className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted">
                    <Checkbox checked={campaignIds.includes(c.id)} onCheckedChange={() => setCampaigns(campaignIds.includes(c.id) ? campaignIds.filter((x) => x !== c.id) : [...campaignIds, c.id])} />
                    <PlatformIcon platform={c.platform} />
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <span className="text-xs text-muted-foreground">{c.status === "ACTIVE" ? "Running" : "Paused"}</span>
                  </label>
                </li>
              ))}
              {campaigns.data?.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">No campaigns.</li>}
            </ul>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!testRegions.length || !controlRegions.length}>Save test</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────── Conversion lift studies ─────────

function LiftStudiesSection() {
  const { workspace, can } = useWorkspace();
  const studies = useLiftStudies(workspace.id);
  const refresh = useRefreshIncrementality(workspace.id);
  const [dialog, setDialog] = useState<"add" | "import" | null>(null);
  const canEdit = can("campaigns:edit");

  async function remove(s: LiftStudyDTO) {
    try {
      await api(`/workspaces/${workspace.id}/lift-studies/${s.id}`, { method: "DELETE" });
      toast.success("Study removed");
    } catch (err) {
      toastError(err);
    } finally {
      await refresh();
    }
  }

  return (
    <SectionCard
      title="Conversion lift studies"
      description="Results of lift studies run by the platform (Meta Conversion Lift), next to what the platform and your leads attributed in the same dates."
      action={canEdit && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setDialog("import")}><Upload /> Import CSV</Button>
          <Button size="sm" onClick={() => setDialog("add")}><Plus /> Add study</Button>
        </div>
      )}
      bodyClassName="px-0 pb-1"
    >
      {studies.isError ? (
        <ErrorState message={studies.error.message} onRetry={() => studies.refetch()} />
      ) : !studies.data ? (
        <LoadingState variant="table" rows={2} label="Loading studies" />
      ) : studies.data.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-muted-foreground">No studies yet. In Meta Ads Manager → Experiments, open a finished Conversion Lift test and copy its numbers here, or export the results as CSV and import them.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Study</TableHead>
              <TableHead className="text-right">Lift</TableHead>
              <TableHead className="text-right">Extra conversions</TableHead>
              <TableHead className="text-right">Platform attributed</TableHead>
              <TableHead className="text-right">Leads in Leads</TableHead>
              <TableHead>What it means</TableHead>
              {canEdit && <TableHead className="sr-only">Remove</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {studies.data.map((s) => (
              <TableRow key={s.id}>
                <TableCell>
                  <div className="flex items-center gap-2"><PlatformIcon platform={s.platform} /><span className="font-medium">{s.name}</span></div>
                  <div className="text-xs text-muted-foreground">{longDate(s.startDate)} – {longDate(s.endDate)}{s.confidencePct != null ? ` · ${s.confidencePct}% confidence` : ""}{s.source === "csv" ? " · imported" : ""}</div>
                </TableCell>
                <TableCell className="text-right tabular whitespace-nowrap">{pctText(s.result.lift)}{s.result.low != null && s.result.high != null ? <span className="block text-xs text-muted-foreground">{pctText(s.result.low)} to {pctText(s.result.high)}</span> : null}</TableCell>
                <TableCell className="text-right tabular">{s.result.incremental == null ? "—" : Math.round(s.result.incremental).toLocaleString("en-IN")}</TableCell>
                <TableCell className="text-right tabular">{(s.attributedConversions ?? s.platformConversions).toLocaleString("en-IN")}</TableCell>
                <TableCell className="text-right tabular">{s.attributedLeads.toLocaleString("en-IN")}</TableCell>
                <TableCell className="max-w-[22rem] text-[0.8125rem] text-muted-foreground">
                  {s.result.verdict}
                  {s.incrementalShare != null && (
                    <span className="block font-semibold text-foreground">
                      {s.incrementalShare <= 1 ? `About ${Math.round(s.incrementalShare * 10)} in 10 conversions the platform claimed were truly extra.` : "The study found more extra conversions than the platform attributed."}
                    </span>
                  )}
                </TableCell>
                {canEdit && <TableCell><Button size="icon-sm" variant="ghost" aria-label={`Remove ${s.name}`} onClick={() => remove(s)}><Trash2 /></Button></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {dialog === "add" && <StudyDialog onClose={() => setDialog(null)} />}
      {dialog === "import" && <ImportDialog onClose={() => setDialog(null)} />}
    </SectionCard>
  );
}

function StudyDialog({ onClose }: { onClose: () => void }) {
  const { workspace } = useWorkspace();
  const refresh = useRefreshIncrementality(workspace.id);
  const [f, setF] = useState<Record<string, string>>({ name: "", platform: "META", startDate: isoIn(-28), endDate: isoIn(-1) });
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const n = (k: string) => (f[k]?.trim() ? Number(f[k]) : null);

  async function save() {
    setSaving(true);
    try {
      await api(`/workspaces/${workspace.id}/lift-studies`, {
        method: "POST",
        body: {
          name: f.name,
          platform: f.platform,
          startDate: f.startDate,
          endDate: f.endDate,
          campaigns: f.campaigns || null,
          testConversions: n("testConversions"),
          controlConversions: n("controlConversions"),
          testSize: n("testSize"),
          controlSize: n("controlSize"),
          incrementalConversions: n("incrementalConversions"),
          liftPct: n("liftPct"),
          lowPct: n("lowPct"),
          highPct: n("highPct"),
          confidencePct: n("confidencePct"),
          attributedConversions: n("attributedConversions"),
        },
      });
      toast.success("Study added");
      await refresh();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  const field = (k: string, label: string, type = "number") => (
    <div className="space-y-1">
      <Label htmlFor={`ls-${k}`}>{label}</Label>
      <Input id={`ls-${k}`} type={type} value={f[k] ?? ""} onChange={set(k)} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add a lift study</DialogTitle>
          <DialogDescription>Enter the lift % (with its range if shown), the extra conversions, or both groups&apos; conversions and sizes; the rest is worked out.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-2">{field("name", "Study name", "text")}</div>
          <div className="space-y-1">
            <Label htmlFor="ls-platform">Platform</Label>
            <select id="ls-platform" value={f.platform} onChange={set("platform")} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
              {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_INFO[p].name}</option>)}
            </select>
          </div>
          {field("startDate", "Start", "date")}
          {field("endDate", "End", "date")}
          {field("campaigns", "Campaigns (optional)", "text")}
          {field("liftPct", "Lift %")}
          {field("lowPct", "Range low %")}
          {field("highPct", "Range high %")}
          {field("incrementalConversions", "Extra (incremental) conversions")}
          {field("confidencePct", "Confidence %")}
          {field("attributedConversions", "Conversions the platform attributed")}
          {field("testConversions", "Test group conversions")}
          {field("controlConversions", "Holdout group conversions")}
          <div />
          {field("testSize", "Test group size (people)")}
          {field("controlSize", "Holdout group size (people)")}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>Add study</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const { workspace } = useWorkspace();
  const refresh = useRefreshIncrementality(workspace.id);
  const [csv, setCsv] = useState("");
  const [platform, setPlatform] = useState<Platform>("META");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const res = await api<{ imported: number; errors: string[] }>(`/workspaces/${workspace.id}/lift-studies/import`, { method: "POST", body: { csv, platform } });
      toast.success(`${res.imported} ${res.imported === 1 ? "study" : "studies"} imported`, res.errors.length ? { description: `${res.errors.length} rows skipped: ${res.errors.slice(0, 3).join(" · ")}` } : undefined);
      await refresh();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import lift studies from CSV</DialogTitle>
          <DialogDescription>First row = column names, e.g. Study name, Reporting starts, Reporting ends, Conversion lift %, Lower bound, Upper bound, Confidence, Incremental conversions, Test group conversions, Holdout group conversions.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Input type="file" accept=".csv,text/csv,text/plain" aria-label="CSV file" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setCsv(await file.text()); }} />
          <Textarea rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="…or paste the CSV here" aria-label="CSV text" />
          <div className="space-y-1">
            <Label htmlFor="li-platform">Platform</Label>
            <select id="li-platform" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
              {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_INFO[p].name}</option>)}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!csv.trim()}>Import</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A small card on the Reports page that leads to Incrementality. */
export function IncrementalityCard() {
  const { workspace } = useWorkspace();
  return (
    <Link href={`/w/${workspace.id}/reports/incrementality`} className="group block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" data-testid="incrementality-card">
      <Card className="lift flex flex-row items-center gap-3 p-5 group-hover:border-primary/40">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink"><FlaskConical className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[0.9375rem] font-bold">Incrementality</h3>
          <p className="text-sm text-muted-foreground">Would these leads have come anyway? Geo holdout tests and platform lift studies.</p>
        </div>
      </Card>
    </Link>
  );
}
