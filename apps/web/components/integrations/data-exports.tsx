"use client";

import {
  EXPORT_DATASETS,
  EXPORT_DATASET_INFO,
  EXPORT_KIND_PURPOSE,
  planHasFeature,
  type DataConnectionDTO,
  type DataExportDTO,
  type DataExportKind,
  type DataExportRunDTO,
  type DataExportsOverviewDTO,
  type ExportDataset,
  type ExportPurpose,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, Database, ExternalLink, History, LogIn, Pause, Play, Plus, RefreshCw, Sheet, Trash2, Upload } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { UpgradeCard } from "@/components/settings/upgrade-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useCatalog } from "@/lib/catalog";
import { dateTime, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";

const key = (workspaceId: string) => ["data-exports", workspaceId] as const;

const KIND: Record<DataExportKind, { name: string; icon: typeof Sheet; blurb: string; tone: string }> = {
  GOOGLE_SHEETS: { name: "Google Sheets", icon: Sheet, blurb: "One tab per dataset, rewritten each morning with the last 90 days.", tone: "bg-success-soft text-success" },
  BIGQUERY: { name: "BigQuery", icon: Database, blurb: "One table per dataset, partitioned by day. Each run updates the last 3 days; the first run fills 90.", tone: "bg-sky-soft text-sky-ink" },
};
const PURPOSE_LABEL: Record<ExportPurpose, string> = { SHEETS: "Sheets", BIGQUERY: "BigQuery" };

/** Starts the Google export sign-in; the browser comes back to Integrations. */
async function signIn(workspaceId: string, purposes: ExportPurpose[], connectionId?: string) {
  try {
    const { url } = await api<{ url: string }>(`/workspaces/${workspaceId}/exports/google/authorize`, { method: "POST", body: { purposes, connectionId } });
    window.location.assign(url);
  } catch (err) {
    toastError(err);
  }
}

/** Reads ?export_connected= / ?export_error= from the sign-in callback and shows a toast once. */
function SignInNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const { workspace } = useWorkspace();
  useEffect(() => {
    const ok = params.get("export_connected");
    const error = params.get("export_error");
    if (!ok && !error) return;
    if (ok) toast.success("Google export sign-in added", { description: ok });
    if (error) toast.error("Google sign-in didn't finish", { description: error });
    router.replace(`/w/${workspace.id}/integrations`);
  }, [params, router, workspace.id]);
  return null;
}

function RunSummary({ run }: { run: DataExportRunDTO }) {
  const rows = run.rowCounts ? Object.entries(run.rowCounts).map(([d, n]) => `${EXPORT_DATASET_INFO[d as ExportDataset]?.label ?? d}: ${n.toLocaleString()}`) : [];
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-[0.8125rem]">
      <Badge variant={run.status === "SUCCESS" ? "success" : run.status === "FAILED" ? "destructive" : "info"} dot pulse={run.status === "RUNNING"}>
        {run.status === "SUCCESS" ? "Exported" : run.status === "FAILED" ? "Failed" : "Running"}
      </Badge>
      <span className="text-muted-foreground" title={dateTime(run.startedAt)}>
        {run.trigger === "manual" ? "By hand" : "Scheduled"} · {timeAgo(run.startedAt)}
      </span>
      {rows.length > 0 && <span className="text-muted-foreground [overflow-wrap:anywhere]">· {rows.join(" · ")}</span>}
      {run.error && <span className="basis-full text-destructive [overflow-wrap:anywhere]">{run.error}</span>}
    </div>
  );
}

function RunLog({ exportId }: { exportId: string }) {
  const { workspace } = useWorkspace();
  const log = useQuery({
    queryKey: [...key(workspace.id), exportId, "runs"],
    queryFn: () => api<DataExportRunDTO[]>(`/workspaces/${workspace.id}/exports/${exportId}/runs`),
  });
  if (log.isError) return <p className="text-sm text-destructive">Couldn&apos;t load the run log.</p>;
  if (!log.data) return <p className="text-sm text-muted-foreground" role="status">Loading run log…</p>;
  if (!log.data.length) return <p className="text-sm text-muted-foreground">No runs yet. Press Export now to send the first one.</p>;
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {log.data.map((r) => (
        <li key={r.id} className="px-3 py-2"><RunSummary run={r} /></li>
      ))}
    </ul>
  );
}

function DatasetPicker({ value, onChange }: { value: ExportDataset[]; onChange: (v: ExportDataset[]) => void }) {
  return (
    <fieldset className="grid gap-2 sm:grid-cols-2">
      <legend className="mb-1.5 text-[13px] font-semibold">Datasets</legend>
      {EXPORT_DATASETS.map((d) => {
        const on = value.includes(d);
        return (
          <label key={d} className={cn("flex cursor-pointer gap-2.5 rounded-lg border p-3 transition-colors", on ? "border-primary/40 bg-primary-soft/40" : "hover:bg-muted")}>
            <Checkbox checked={on} onCheckedChange={(c) => onChange(c === true ? [...value, d] : value.filter((x) => x !== d))} className="mt-0.5" />
            <span>
              <span className="block text-sm font-semibold">{EXPORT_DATASET_INFO[d].label}</span>
              <span className="block text-xs text-muted-foreground">{EXPORT_DATASET_INFO[d].description}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function ContactsToggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled: boolean }) {
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <label className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-sm font-semibold">Include lead names, emails and phone numbers</span>
          <span className="block text-xs text-muted-foreground">{disabled ? "Only an owner can turn this on." : "Off by default. Leads are exported without contact details."}</span>
        </span>
        <Switch checked={checked} onCheckedChange={onChange} disabled={disabled && !checked} aria-label="Include contact details" />
      </label>
      {checked && (
        <p className="flex gap-2 rounded-md bg-warning-soft px-2.5 py-2 text-xs text-warning">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
          Personal data will be copied to Google, where anyone with access to the sheet or dataset can see it. Make sure your privacy policy and your clients allow this.
        </p>
      )}
    </div>
  );
}

/** First-time setup for one destination. */
function SetupDialog({ kind, open, onOpenChange, connections }: { kind: DataExportKind; open: boolean; onOpenChange: (o: boolean) => void; connections: DataConnectionDTO[] }) {
  const { workspace, org } = useWorkspace();
  const queryClient = useQueryClient();
  const usable = connections.filter((c) => c.status === "ACTIVE" && c.purposes.includes(EXPORT_KIND_PURPOSE[kind]));
  const [connectionId, setConnectionId] = useState(usable[0]?.id ?? "");
  const [datasets, setDatasets] = useState<ExportDataset[]>([...EXPORT_DATASETS]);
  const [sheetMode, setSheetMode] = useState<"new" | "existing">("new");
  const [spreadsheet, setSpreadsheet] = useState("");
  const [projectId, setProjectId] = useState("");
  const [dataset, setDataset] = useState("ashniva");
  const [location, setLocation] = useState("");
  const [contacts, setContacts] = useState(false);
  const [busy, setBusy] = useState(false);
  const owner = org.role === "OWNER";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body =
        kind === "GOOGLE_SHEETS"
          ? { kind, connectionId, datasets, includeContacts: contacts, ...(sheetMode === "existing" ? { spreadsheet } : {}) }
          : { kind, connectionId, datasets, includeContacts: contacts, projectId, dataset, ...(location.trim() ? { location: location.trim() } : {}) };
      await api(`/workspaces/${workspace.id}/exports`, { method: "POST", body });
      toast.success(`${KIND[kind].name} export is set up`, { description: "Press Export now to send the first copy, or wait for 6:00." });
      onOpenChange(false);
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  const ready = connectionId && datasets.length > 0 && (kind === "GOOGLE_SHEETS" ? sheetMode === "new" || spreadsheet.trim() : projectId.trim() && dataset.trim());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Export to {KIND[kind].name}</DialogTitle>
          <DialogDescription>{KIND[kind].blurb}</DialogDescription>
        </DialogHeader>
        {usable.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Sign in with the Google account that should own the {kind === "BIGQUERY" ? "BigQuery dataset" : "spreadsheet"}. This sign-in is separate from Google Ads and only asks for {kind === "BIGQUERY" ? "BigQuery" : "Google Sheets"} access.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={() => signIn(workspace.id, [EXPORT_KIND_PURPOSE[kind]], connections.find((c) => c.status === "ACTIVE")?.id)}><LogIn /> Sign in with Google</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="min-w-0 space-y-4">
            <FormField id="export-connection" label="Google account">
              <Select value={connectionId} onValueChange={setConnectionId}>
                <SelectTrigger id="export-connection" className="w-full"><SelectValue placeholder="Choose a sign-in" /></SelectTrigger>
                <SelectContent>
                  {usable.map((c) => <SelectItem key={c.id} value={c.id}>{c.email ?? "Google account"}</SelectItem>)}
                </SelectContent>
              </Select>
            </FormField>
            {kind === "GOOGLE_SHEETS" ? (
              <div className="space-y-2">
                <div className="flex gap-2" role="radiogroup" aria-label="Spreadsheet">
                  {(["new", "existing"] as const).map((m) => (
                    <Button key={m} type="button" size="sm" variant={sheetMode === m ? "default" : "outline"} role="radio" aria-checked={sheetMode === m} onClick={() => setSheetMode(m)}>
                      {m === "new" ? "Create a new spreadsheet" : "Use an existing one"}
                    </Button>
                  ))}
                </div>
                {sheetMode === "existing" && (
                  <FormField id="export-sheet" label="Spreadsheet link or id" hint="Tabs named after each dataset are added or replaced; other tabs are left alone.">
                    <Input id="export-sheet" value={spreadsheet} onChange={(e) => setSpreadsheet(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
                  </FormField>
                )}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField id="export-project" label="Google Cloud project id">
                  <Input id="export-project" value={projectId} onChange={(e) => setProjectId(e.target.value)} placeholder="my-project-123" />
                </FormField>
                <FormField id="export-dataset" label="Dataset" hint="Created if it doesn't exist.">
                  <Input id="export-dataset" value={dataset} onChange={(e) => setDataset(e.target.value)} />
                </FormField>
                <FormField id="export-location" label="Location (new datasets)" hint="e.g. US, EU or asia-south1. Leave empty for US." className="sm:col-span-2">
                  <Input id="export-location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="US" />
                </FormField>
              </div>
            )}
            <DatasetPicker value={datasets} onChange={setDatasets} />
            <ContactsToggle checked={contacts} onChange={setContacts} disabled={!owner} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" loading={busy} disabled={!ready}>Set up export</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SettingsDialog({ exp, open, onOpenChange }: { exp: DataExportDTO; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspace, org } = useWorkspace();
  const queryClient = useQueryClient();
  const [datasets, setDatasets] = useState<ExportDataset[]>(exp.datasets);
  const [contacts, setContacts] = useState(exp.includeContacts);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/workspaces/${workspace.id}/exports/${exp.id}`, { method: "PATCH", body: { datasets, includeContacts: contacts } });
      toast.success("Export settings saved");
      onOpenChange(false);
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{KIND[exp.kind].name} export settings</DialogTitle>
          <DialogDescription>Changes apply from the next run.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="min-w-0 space-y-4">
          <DatasetPicker value={datasets} onChange={setDatasets} />
          <ContactsToggle checked={contacts} onChange={setContacts} disabled={org.role !== "OWNER"} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={busy} disabled={!datasets.length}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DestinationCard({ kind, exp, connections, timezone, hour }: { kind: DataExportKind; exp: DataExportDTO | undefined; connections: DataConnectionDTO[]; timezone: string; hour: number }) {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const [setup, setSetup] = useState(false);
  const [settings, setSettings] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const Icon = KIND[kind].icon;
  const refresh = () => queryClient.invalidateQueries({ queryKey: key(workspace.id) });

  async function act(name: string, run: () => Promise<unknown>) {
    setBusy(name);
    try {
      await run();
      await refresh();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  const exportNow = () =>
    act("run", async () => {
      const run = await api<DataExportRunDTO>(`/workspaces/${workspace.id}/exports/${exp!.id}/run`, { method: "POST" });
      if (run.status === "SUCCESS") toast.success(`Exported to ${KIND[kind].name}`);
      else toast.error("Export failed", { description: run.error ?? undefined });
    });

  const status = !exp ? null : exp.pausedAt ? (
    <Badge variant="warning" dot>Paused</Badge>
  ) : !exp.enabled ? (
    <Badge variant="secondary" dot>Off</Badge>
  ) : (
    <Badge variant="success" dot>Daily at {String(hour).padStart(2, "0")}:00</Badge>
  );

  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-[14px] border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-[10px]", KIND[kind].tone)}><Icon className="size-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{KIND[kind].name}</span>
            {status}
          </div>
          {exp ? (
            <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {kind === "GOOGLE_SHEETS" && exp.spreadsheetUrl ? (
                <a href={exp.spreadsheetUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                  {exp.spreadsheetName ?? "Open spreadsheet"} <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : (
                <span className="font-mono">{exp.bqProjectId}.{exp.bqDataset}</span>
              )}
              {" · "}{exp.datasets.map((d) => EXPORT_DATASET_INFO[d].label).join(", ")}
              {exp.includeContacts && " · with contact details"}
              {exp.connectionEmail ? ` · as ${exp.connectionEmail}` : " · no Google sign-in"}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{KIND[kind].blurb}</p>
          )}
        </div>
      </div>

      {exp?.pausedAt && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[0.8125rem] text-warning">
          <Pause className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">Paused after failures: {exp.pauseReason}</span>
          <Button size="sm" variant="outline" loading={busy === "resume"} onClick={() => act("resume", () => api(`/workspaces/${workspace.id}/exports/${exp.id}`, { method: "PATCH", body: { resume: true } }))}>
            <Play /> Resume
          </Button>
        </div>
      )}
      {exp?.lastRun && <RunSummary run={exp.lastRun} />}

      <div className="flex flex-wrap items-center gap-2">
        {!exp ? (
          <Button size="sm" onClick={() => setSetup(true)}><Plus /> Set up</Button>
        ) : (
          <>
            <Button size="sm" loading={busy === "run"} onClick={exportNow}><Upload /> Export now</Button>
            <Button size="sm" variant="outline" onClick={() => setSettings(true)}>Settings</Button>
            <label className="flex items-center gap-2 text-[0.8125rem]">
              <Switch size="sm" checked={exp.enabled} onCheckedChange={(v) => act("toggle", () => api(`/workspaces/${workspace.id}/exports/${exp.id}`, { method: "PATCH", body: { enabled: v } }))} aria-label="Daily export" />
              Daily
            </label>
            <Button size="sm" variant="ghost" aria-expanded={showLog} onClick={() => setShowLog(!showLog)}>
              <History /> Run log <ChevronDown className={cn("transition-transform", showLog && "rotate-180")} />
            </Button>
            <Button size="sm" variant="ghost" className="ml-auto text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => setConfirmRemove(true)}>
              <Trash2 /> Remove
            </Button>
          </>
        )}
      </div>
      {exp && <p className="text-xs text-muted-foreground">Runs every day at {String(hour).padStart(2, "0")}:00 {timezone} time.</p>}
      {showLog && exp && <div className="animate-rise"><RunLog exportId={exp.id} /></div>}
      {confirmRemove && exp && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-sunken px-3 py-2.5 text-[0.8125rem]">
          <span className="flex-1">Stop exporting? What was already copied to Google stays there.</span>
          <Button size="sm" variant="outline" onClick={() => setConfirmRemove(false)}>Cancel</Button>
          <Button size="sm" variant="destructive" loading={busy === "remove"} onClick={() => act("remove", () => api(`/workspaces/${workspace.id}/exports/${exp.id}`, { method: "DELETE" }))}>Remove</Button>
        </div>
      )}
      {setup && <SetupDialog kind={kind} open={setup} onOpenChange={setSetup} connections={connections} />}
      {settings && exp && <SettingsDialog exp={exp} open={settings} onOpenChange={setSettings} />}
    </div>
  );
}

/** "Exports" under Integrations: the Google export sign-in and where this workspace's data is copied. Owners and admins only. */
export function DataExportsSection() {
  const { org, workspace, can } = useWorkspace();
  useCatalog();
  const included = planHasFeature(org.plan, "scheduled_reports");
  const allowed = can("integrations:manage");
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: key(workspace.id),
    queryFn: () => api<DataExportsOverviewDTO>(`/workspaces/${workspace.id}/exports`),
    enabled: allowed && included,
  });
  const [removing, setRemoving] = useState<string | null>(null);

  if (!allowed) return null;
  if (!included) {
    return <UpgradeCard feature="scheduled_reports" workspaceId={workspace.id} description="Copy campaign, lead and website numbers to Google Sheets or BigQuery every morning." />;
  }

  async function removeConnection(id: string) {
    setRemoving(id);
    try {
      await api(`/workspaces/${workspace.id}/exports/connections/${id}`, { method: "DELETE" });
      toast.success("Google sign-in removed");
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
    } catch (err) {
      toastError(err);
    } finally {
      setRemoving(null);
    }
  }

  const data = overview.data;
  return (
    <section aria-label="Exports">
      <Suspense><SignInNotice /></Suspense>
      <SectionCard
        flush
        rise
        title="Exports"
        description={`Copy ${workspace.name}'s campaigns, leads, website and lead ROI numbers to Google Sheets or BigQuery every morning.`}
        action={
          data?.configured ? (
            <Button size="sm" variant="outline" onClick={() => signIn(workspace.id, ["SHEETS"])}><LogIn /> Add Google sign-in</Button>
          ) : undefined
        }
      >
        {overview.isError ? (
          <ErrorState message="Couldn't load exports." onRetry={() => overview.refetch()} />
        ) : !data ? (
          <LoadingState variant="table" rows={2} label="Loading exports" />
        ) : (
          <div className="space-y-4 px-5 py-4">
            {!data.configured && (
              <p className="rounded-lg bg-sunken px-3 py-2.5 text-[0.8125rem] text-muted-foreground">Google exports aren&apos;t set up on this server yet. Ask your administrator to add the Google export sign-in keys.</p>
            )}
            {data.connections.length > 0 && (
              <ul className="divide-y rounded-lg border">
                {data.connections.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[0.8125rem]">
                    <LogIn className="size-3.5 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 truncate font-semibold">{c.email ?? "Google account"}</span>
                    {c.purposes.map((p) => <Badge key={p} variant="secondary">{PURPOSE_LABEL[p]}</Badge>)}
                    {c.status !== "ACTIVE" && <Badge variant="destructive" dot>Signed out</Badge>}
                    {(c.status !== "ACTIVE" || c.purposes.length < 2) && (
                      <Button size="sm" variant="ghost" onClick={() => signIn(workspace.id, c.status !== "ACTIVE" ? (c.purposes.length ? c.purposes : ["SHEETS"]) : (["SHEETS", "BIGQUERY"] as ExportPurpose[]).filter((p) => !c.purposes.includes(p)), c.id)}>
                        <RefreshCw /> {c.status !== "ACTIVE" ? "Sign in again" : `Allow ${c.purposes.includes("SHEETS") ? "BigQuery" : "Sheets"}`}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" loading={removing === c.id} onClick={() => removeConnection(c.id)} aria-label={`Remove ${c.email ?? "Google sign-in"}`}>
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="grid gap-3 lg:grid-cols-2">
              {(["GOOGLE_SHEETS", "BIGQUERY"] as const).map((k) => (
                <DestinationCard key={k} kind={k} exp={data.exports.find((e) => e.kind === k)} connections={data.connections} timezone={data.timezone} hour={data.hour} />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Lead exports leave out names, emails and phone numbers unless an owner turns them on. The Google sign-in here is separate from your Google Ads connection and can only write exports.
            </p>
          </div>
        )}
      </SectionCard>
    </section>
  );
}
