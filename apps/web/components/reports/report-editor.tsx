"use client";

import {
  DIMENSION_LABELS,
  METRIC_FORMATS,
  PLATFORM_INFO,
  PRESET_TITLES,
  isPlatformShown,
  REPORT_DIMENSIONS,
  REPORT_METRICS,
  REPORT_PRESETS,
  type Platform,
  type ReportConfig,
  type ReportDTO,
  type ReportResult, planHasFeature, type PlanId } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, Download, LayoutPanelTop, FileSpreadsheet, FileText, Link2, Loader2, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/app/states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { qk2, useWorkspaceAdAccounts } from "@/lib/queries";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { cn } from "@/lib/utils";
import { ScheduleDialog, ShareDialog } from "./report-dialogs";
import { ReportView } from "./report-view";
import { WhyChangedButton } from "@/components/measurement/root-cause";

const DEFAULT_CONFIG: ReportConfig = {
  metrics: ["spend", "clicks", "ctr", "conversions", "cpa", "roas"],
  dimension: "campaign",
  datePreset: "30d",
  platforms: [],
  compare: true,
  chartMetric: "spend",
};

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function ReportEditor({ report: initial }: { report: ReportDTO | null }) {
  const { workspace, me, org, can } = useWorkspace();
  const router = useRouter();
  const [converting, setConverting] = useState(false);
  const queryClient = useQueryClient();
  const accounts = useWorkspaceAdAccounts(workspace.id);
  const isClient = me.orgs.find((o) => o.id === workspace.orgId)?.role === "CLIENT";

  const [report, setReport] = useState<ReportDTO | null>(initial);
  const [name, setName] = useState(initial?.name ?? "Untitled report");
  const [config, setConfig] = useState<ReportConfig>(initial?.config ?? DEFAULT_CONFIG);
  const [saving, setSaving] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const debounced = useDebounced(config, 350);

  const preview = useQuery({
    queryKey: ["report-preview", workspace.id, debounced],
    queryFn: () => api<ReportResult>(`/workspaces/${workspace.id}/reports/preview`, { method: "POST", body: { config: debounced, name } }),
    placeholderData: (prev) => prev,
  });

  const platforms = useMemo(() => [...new Set((accounts.data ?? []).map((a) => a.platform))].filter(isPlatformShown), [accounts.data]);
  const canConvert = planHasFeature(org.plan as PlanId, "dashboards") && can("dashboards:edit");
  const dirty = !report || report.name !== name || JSON.stringify(report.config) !== JSON.stringify(config);
  // A new report only needs a warning once something was actually changed.
  const edited = report ? dirty : name !== "Untitled report" || JSON.stringify(config) !== JSON.stringify(DEFAULT_CONFIG);
  useUnsavedChanges(!isClient && edited && !deleting);

  async function save() {
    setSaving(true);
    try {
      const body = { name, description: report?.description ?? null, config };
      const saved = report
        ? await api<ReportDTO>(`/workspaces/${workspace.id}/reports/${report.id}`, { method: "PATCH", body })
        : await api<ReportDTO>(`/workspaces/${workspace.id}/reports`, { method: "POST", body });
      setReport(saved);
      toast.success("Report saved");
      void queryClient.invalidateQueries({ queryKey: qk2.reports(workspace.id) });
      if (!report) router.replace(`/w/${workspace.id}/reports/${saved.id}`);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!report) return;
    setDeleting(true);
    try {
      await api(`/workspaces/${workspace.id}/reports/${report.id}`, { method: "DELETE" });
      toast.success("Report deleted");
      setConfirmDelete(false);
      void queryClient.invalidateQueries({ queryKey: qk2.reports(workspace.id) });
      router.push(`/w/${workspace.id}/reports`);
    } catch (err) {
      setDeleting(false);
      toastError(err);
    }
  }

  const toggleMetric = (m: (typeof REPORT_METRICS)[number]) =>
    setConfig((c) => {
      const on = c.metrics.includes(m);
      if (on && c.metrics.length === 1) return c;
      const metrics = on ? c.metrics.filter((x) => x !== m) : [...c.metrics, m].slice(0, 10);
      // Keep the chart on a selected metric.
      const chartMetric = c.chartMetric && metrics.includes(c.chartMetric) ? c.chartMetric : (metrics[0] ?? null);
      return { ...c, metrics, chartMetric };
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 animate-rise lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <Link href={`/w/${workspace.id}/reports`} className="group inline-flex items-center gap-1.5 rounded-md text-[0.8125rem] font-semibold text-muted-foreground transition-colors hover:text-foreground">
              <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" /> Reports
            </Link>
          </div>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={isClient}
            aria-label="Report name"
            className="h-auto max-w-xl border-transparent bg-transparent px-0 py-1 text-[1.625rem] leading-tight font-extrabold tracking-[-0.02em] shadow-none transition-[padding,border-color,box-shadow] hover:border-input focus-visible:border-input focus-visible:bg-card focus-visible:px-2.5 sm:text-[2rem] dark:bg-transparent"
          />
          {report && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {report.schedule.frequency && (
                <Badge variant="info" className="gap-1"><CalendarClock className="size-3" /> {report.schedule.frequency.toLowerCase()} email</Badge>
              )}
              {report.shareToken && <Badge variant="violet" className="gap-1"><Link2 className="size-3" /> Shared link on</Badge>}
              {report.schedule.nextRunAt && <span>Next send {dateTime(report.schedule.nextRunAt)}</span>}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {report && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline"><Download /> Export</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <a href={`/api/workspaces/${workspace.id}/reports/${report.id}/export.pdf`}><FileText /> PDF</a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href={`/api/workspaces/${workspace.id}/reports/${report.id}/export.csv`}><FileSpreadsheet /> CSV (Excel)</a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {report && !isClient && (
            <>
              <Button variant="outline" onClick={() => setShareOpen(true)}><Link2 /> Share</Button>
              <Button variant="outline" onClick={() => setScheduleOpen(true)}><CalendarClock /> Schedule</Button>
              {canConvert && (
                <Button
                  variant="outline"
                  disabled={converting || dirty}
                  title={dirty ? "Save your changes first" : "Make a dashboard from this report. The report stays as it is."}
                  onClick={async () => {
                    setConverting(true);
                    try {
                      const d = await api<{ id: string }>(`/workspaces/${workspace.id}/dashboards/from-report`, { method: "POST", body: { reportId: report.id } });
                      router.push(`/w/${workspace.id}/dashboards/${d.id}/edit`);
                    } catch (e) {
                      toast.error((e as Error).message);
                      setConverting(false);
                    }
                  }}
                >
                  <LayoutPanelTop /> Convert to dashboard
                </Button>
              )}
            </>
          )}
          {!isClient && (
            <Button onClick={save} disabled={saving || !dirty || name.trim().length < 2}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} {report ? "Save changes" : "Save report"}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        {!isClient && (
          <Card className="h-fit gap-5 p-5 animate-rise [--i:1] xl:sticky xl:top-20">
            <div className="space-y-2">
              <Label className="text-[13px] font-semibold">Metrics</Label>
              <div className="flex flex-wrap gap-1.5">
                {REPORT_METRICS.map((m) => {
                  const on = config.metrics.includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => toggleMetric(m)}
                      aria-pressed={on}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs font-semibold outline-none transition-[background-color,color,border-color,transform] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95",
                        on ? "border-primary/40 bg-primary-soft text-primary-ink" : "bg-card text-muted-foreground hover:border-input hover:text-foreground",
                      )}
                    >
                      {METRIC_FORMATS[m]!.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <FormField id="dim" label="Break down by">
              <Select value={config.dimension} onValueChange={(v) => setConfig((c) => ({ ...c, dimension: v as ReportConfig["dimension"] }))}>
                <SelectTrigger id="dim" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{REPORT_DIMENSIONS.map((d) => <SelectItem key={d} value={d}>{DIMENSION_LABELS[d]}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            <FormField id="period" label="Period">
              <Select value={config.datePreset} onValueChange={(v) => setConfig((c) => ({ ...c, datePreset: v as ReportConfig["datePreset"] }))}>
                <SelectTrigger id="period" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{REPORT_PRESETS.map((p) => <SelectItem key={p} value={p}>{PRESET_TITLES[p]}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            <FormField id="chart" label="Trend chart">
              <Select value={config.chartMetric ?? "none"} onValueChange={(v) => setConfig((c) => ({ ...c, chartMetric: v === "none" ? null : (v as ReportConfig["chartMetric"]) }))}>
                <SelectTrigger id="chart" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No chart</SelectItem>
                  {config.metrics.map((m) => <SelectItem key={m} value={m}>{METRIC_FORMATS[m]!.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </FormField>
            {platforms.length > 1 && (
              <div className="space-y-2">
                <Label className="text-[13px] font-semibold">Platforms</Label>
                <div className="flex flex-wrap gap-1.5">
                  {platforms.map((p: Platform) => {
                    const on = config.platforms.length === 0 || config.platforms.includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() =>
                          setConfig((c) => {
                            const current = c.platforms.length ? c.platforms : platforms;
                            const next = current.includes(p) ? current.filter((x) => x !== p) : [...current, p];
                            return { ...c, platforms: next.length === platforms.length || next.length === 0 ? [] : next };
                          })
                        }
                        aria-pressed={on}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 text-xs font-semibold outline-none transition-[opacity,background-color,border-color] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50",
                          on ? "border-primary/40 bg-primary-soft text-primary-ink" : "bg-card text-muted-foreground opacity-60 hover:opacity-100",
                        )}
                      >
                        <PlatformIcon platform={p} size="xs" /> {PLATFORM_INFO[p].name.replace(" Ads", "")}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <label className="flex items-center justify-between gap-3 border-t pt-4 text-sm font-medium">
              Compare with previous period
              <Switch checked={config.compare} onCheckedChange={(v) => setConfig((c) => ({ ...c, compare: v }))} />
            </label>
            {report && (
              <Button variant="ghost" size="sm" className="justify-start text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 /> Delete report
              </Button>
            )}
          </Card>
        )}

        <div className="min-w-0">
          {preview.isError ? (
            <Card><ErrorState message={preview.error.message} onRetry={() => preview.refetch()} /></Card>
          ) : !preview.data ? (
            <div role="status" aria-busy="true" aria-label="Loading preview" className="space-y-4">
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[92px] rounded-xl" />)}
              </div>
              <Skeleton className="h-64 rounded-xl" />
              <Skeleton className="h-80 rounded-xl" />
            </div>
          ) : (
            <div className={cn("transition-opacity duration-200", preview.isFetching && "opacity-60")} aria-busy={preview.isFetching || undefined}>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <p className="inline-flex flex-wrap items-center gap-x-1 rounded-full bg-sunken px-3 py-1 text-xs font-medium text-muted-foreground tabular">
                  {preview.data.range.from} → {preview.data.range.to}
                  {preview.data.compareRange && ` · compared with ${preview.data.compareRange.from} → ${preview.data.compareRange.to}`}
                </p>
                <WhyChangedButton
                  size="xs"
                  variant="ghost"
                  className="ml-auto"
                  params={{ metric: "cpl", from: preview.data.range.from, to: preview.data.range.to, ...(preview.data.compareRange ? { compareFrom: preview.data.compareRange.from, compareTo: preview.data.compareRange.to } : {}) }}
                />
              </div>
              <ReportView result={preview.data} />
            </div>
          )}
        </div>
      </div>

      {report && (
        <>
          <ScheduleDialog key={`s-${scheduleOpen}`} report={report} workspaceId={workspace.id} timezone={workspace.timezone} open={scheduleOpen} onOpenChange={setScheduleOpen} onSaved={setReport} />
          <ShareDialog report={report} workspaceId={workspace.id} open={shareOpen} onOpenChange={setShareOpen} onSaved={setReport} />
          <AlertDialog open={confirmDelete} onOpenChange={(o) => !deleting && setConfirmDelete(o)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete “{report.name}”?</AlertDialogTitle>
                <AlertDialogDescription>
                  Its email schedule and shared link stop working too. This can’t be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={deleting}
                  onClick={(e) => {
                    // Keep the dialog open until the delete finishes.
                    e.preventDefault();
                    void remove();
                  }}
                >
                  {deleting && <Loader2 className="animate-spin" />} Delete report
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}
