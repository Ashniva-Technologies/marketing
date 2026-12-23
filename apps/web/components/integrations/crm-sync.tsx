"use client";

import {
  CRM_BACKFILL_DEFAULT_DAYS,
  CRM_IMPORT_DEFAULT_DAYS,
  CRM_IMPORT_MAX_DAYS,
  CRM_INFO,
  CRM_PROVIDERS,
  LEADSQUARED_HOSTS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  planHasFeature,
  type CrmConnectionDTO,
  type CrmOverviewDTO,
  type CrmProvider,
  type CrmStageMap,
  type CrmStageTarget,
  statusTargetGroups,
  type CrmStageOption,
  type CrmSyncLogDTO,
  type LeadStatus,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, ChevronDown, Copy, Download, History, KeyRound, ListChecks, LogIn, Play, RefreshCw, Send, Square, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { UpgradeCard } from "@/components/settings/upgrade-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useCatalog } from "@/lib/catalog";
import { dateTime, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";

const key = (workspaceId: string) => ["crm", workspaceId] as const;
const IGNORE = "__ignore";

/** Reads ?crm_connected= / ?crm_error= from the sign-in callback and shows a toast once. */
function SignInNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const { workspace } = useWorkspace();
  useEffect(() => {
    const ok = params.get("crm_connected");
    const error = params.get("crm_error");
    if (!ok && !error) return;
    if (ok) toast.success(`${ok} connected`, { description: "New leads go to the CRM, and its stages come back every 15 minutes. Check the stage mapping." });
    if (error) toast.error("The CRM sign-in didn't finish", { description: error });
    router.replace(`/w/${workspace.id}/integrations`);
  }, [params, router, workspace.id]);
  return null;
}

async function signIn(workspaceId: string, provider: CrmProvider) {
  try {
    const { url } = await api<{ url: string }>(`/workspaces/${workspaceId}/crm/${provider.toLowerCase()}/authorize`, { method: "POST" });
    window.location.assign(url);
  } catch (err) {
    toastError(err);
  }
}

function copy(text: string) {
  void navigator.clipboard?.writeText(text).then(() => toast.success("Copied"), () => undefined);
}

function LeadSquaredDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const [host, setHost] = useState<string>(LEADSQUARED_HOSTS[2].host);
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<{ value: string; url: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ connection: CrmConnectionDTO; webhookSecret: string | null }>(`/workspaces/${workspace.id}/crm/leadsquared`, { method: "POST", body: { host, accessKey, secretKey } });
      toast.success("LeadSquared connected");
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
      if (r.webhookSecret && r.connection.webhook) setSecret({ value: r.webhookSecret, url: r.connection.webhook.url });
      else onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Connect LeadSquared</DialogTitle>
          <DialogDescription>Find both keys and your region in LeadSquared under My Account → Settings → API and Webhooks.</DialogDescription>
        </DialogHeader>
        {secret ? (
          <WebhookSecret url={secret.url} secret={secret.value} onDone={() => onOpenChange(false)} />
        ) : (
          <form onSubmit={submit} className="min-w-0 space-y-4">
            <FormField id="lsq-host" label="Region">
              <select id="lsq-host" className="h-9 w-full rounded-md border bg-background px-2.5 text-sm" value={host} onChange={(e) => setHost(e.target.value)}>
                {LEADSQUARED_HOSTS.map((h) => <option key={h.host} value={h.host}>{h.region} ({h.host})</option>)}
              </select>
            </FormField>
            <FormField id="lsq-access" label="Access key">
              <Input id="lsq-access" value={accessKey} onChange={(e) => setAccessKey(e.target.value)} autoComplete="off" />
            </FormField>
            <FormField id="lsq-secret" label="Secret key" hint="Stored encrypted. Never shown again.">
              <Input id="lsq-secret" type="password" value={secretKey} onChange={(e) => setSecretKey(e.target.value)} autoComplete="off" />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" loading={busy} disabled={accessKey.trim().length < 8 || secretKey.trim().length < 8}>Check and connect</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The LeadSquared webhook address and header, shown once. */
function WebhookSecret({ url, secret, onDone }: { url: string; secret: string; onDone?: () => void }) {
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        Optional, for changes within seconds instead of 15 minutes: in LeadSquared add a webhook (events &ldquo;Lead Stage Change&rdquo; and &ldquo;Lead Update&rdquo;, content type application/json) with this address and custom header. The header value is shown only now.
      </p>
      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground">Webhook URL</div>
        <div className="flex gap-2"><code className="min-w-0 flex-1 truncate rounded-md bg-sunken px-2 py-1.5 text-xs">{url}</code><Button size="icon-sm" variant="outline" aria-label="Copy the webhook URL" onClick={() => copy(url)}><Copy /></Button></div>
      </div>
      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground">Custom header</div>
        <div className="flex gap-2"><code className="min-w-0 flex-1 truncate rounded-md bg-sunken px-2 py-1.5 text-xs">X-Ashniva-Token: {secret}</code><Button size="icon-sm" variant="outline" aria-label="Copy the header value" onClick={() => copy(secret)}><Copy /></Button></div>
      </div>
      {onDone && <DialogFooter><Button onClick={onDone}>Done</Button></DialogFooter>}
    </div>
  );
}

/** CRM stage → lead status, and which field holds the value. */
function MappingDialog({ conn, open, onOpenChange }: { conn: CrmConnectionDTO; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const stages = useQuery({
    queryKey: [...key(workspace.id), conn.id, "stages"],
    queryFn: () => api<{ options: CrmStageOption[]; suggested: CrmStageMap }>(`/workspaces/${workspace.id}/crm/${conn.id}/stages`),
    enabled: open,
  });
  const [map, setMap] = useState<CrmStageMap>(conn.stageMap);
  const [valueField, setValueField] = useState(conn.valueField ?? "");
  const [busy, setBusy] = useState(false);
  const groups = useMemo(() => {
    const by = new Map<string, CrmStageOption[]>();
    for (const o of stages.data?.options ?? []) by.set(o.group, [...(by.get(o.group) ?? []), o]);
    return [...by.entries()];
  }, [stages.data]);

  async function save() {
    setBusy(true);
    try {
      const known = new Set((stages.data?.options ?? []).map((o) => o.key));
      const stageMap = Object.fromEntries(Object.entries(map).filter(([k]) => known.size === 0 || known.has(k)));
      await api(`/workspaces/${workspace.id}/crm/${conn.id}`, { method: "PATCH", body: { stageMap, valueField: valueField.trim() || null } });
      toast.success("Stage mapping saved", { description: "It applies from the next pull." });
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
      onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  const info = CRM_INFO[conn.provider];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{info.name} stages → lead status</DialogTitle>
          <DialogDescription>When a record reaches a stage, the lead moves to that status (and conversions go out as if you changed it). A deal&apos;s stage counts over its lead&apos;s. Ignored stages change nothing.</DialogDescription>
        </DialogHeader>
        {stages.isError ? (
          <ErrorState message={stages.error.message} onRetry={() => stages.refetch()} />
        ) : !stages.data ? (
          <LoadingState variant="table" rows={4} label="Loading stages" />
        ) : (
          <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
            {groups.length === 0 && <p className="text-sm text-muted-foreground">{info.name} didn&apos;t return any stages.</p>}
            {groups.map(([group, options]) => (
              <fieldset key={group} className="space-y-1.5">
                <legend className="mb-1 text-[13px] font-semibold">{group}</legend>
                {options.map((o) => (
                  <div key={o.key} className="flex items-center gap-3 rounded-md px-2 py-1 hover:bg-muted">
                    <span className="min-w-0 flex-1 truncate text-sm" title={o.key}>{o.label}</span>
                    <select
                      aria-label={`Status for ${o.label}`}
                      className="h-8 w-40 rounded-md border bg-background px-2 text-sm"
                      value={map[o.key] ?? IGNORE}
                      onChange={(e) => {
                        const v = e.target.value;
                        setMap((m) => {
                          const next = { ...m };
                          if (v === IGNORE) delete next[o.key];
                          else next[o.key] = v as CrmStageTarget;
                          return next;
                        });
                      }}
                    >
                      <option value={IGNORE}>Ignore</option>
                      {statusTargetGroups().map((g) => (
                        <optgroup key={g.group} label={g.group}>
                          {g.options.map((t) => <option key={t.value} value={t.value}>{LEAD_STATUS_LABELS[t.value as LeadStatus] ?? t.label}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                ))}
              </fieldset>
            ))}
            <FormField id="crm-value" label="Value field" hint={conn.provider === "LEADSQUARED" ? "The lead field (schema name, e.g. mx_Deal_Value) whose number becomes the lead's value. Empty = no value." : `The ${conn.provider === "SALESFORCE" ? "opportunity" : "deal"} field (API name) whose number becomes the lead's value. Default: ${info.defaultValueField}.`}>
              <Input id="crm-value" value={valueField} onChange={(e) => setValueField(e.target.value)} placeholder={info.defaultValueField ?? "mx_Deal_Value"} />
            </FormField>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMap({ ...stages.data!.suggested, ...map })}><ListChecks /> Fill the gaps with suggestions</Button>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button loading={busy} disabled={!stages.data} onClick={save}>Save mapping</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A calendar day (YYYY-MM-DD) in the workspace's time zone. */
const dayIn = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** "Send existing leads": pick the days (default the last 90); the worker sends them in batches. */
function BackfillDialog({ conn, open, onOpenChange }: { conn: CrmConnectionDTO; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const info = CRM_INFO[conn.provider];
  const today = dayIn(new Date(), workspace.timezone);
  const [from, setFrom] = useState(() => dayIn(new Date(Date.now() - CRM_BACKFILL_DEFAULT_DAYS * 86_400_000), workspace.timezone));
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<CrmConnectionDTO>(`/workspaces/${workspace.id}/crm/${conn.id}/backfill`, { method: "POST", body: { from, to } });
      toast.success(`Sending existing leads to ${info.name}`, { description: `${r.backfill?.total ?? 0} lead(s) not in ${info.name} yet. Progress shows on the card and in the log.` });
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
      onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={start} className="contents">
          <DialogHeader>
            <DialogTitle>Send existing leads to {info.name}</DialogTitle>
            <DialogDescription>
              Leads that arrived on these days and aren&apos;t in {info.name} yet go in batches, the same way as new ones: a record {info.name} already has (same email, phone or Ashniva id) is linked, not copied.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="crm-backfill-from" label="From">
              <Input id="crm-backfill-from" type="date" required value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            </FormField>
            <FormField id="crm-backfill-to" label="To">
              <Input id="crm-backfill-to" type="date" required value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
            </FormField>
          </div>
          <p className="text-xs text-muted-foreground">Days are in the workspace time zone ({workspace.timezone}). You can stop it any time; it carries on where it left off if {info.name} is briefly unreachable.</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={busy}><Send /> Send leads</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Bring in existing CRM leads": lead records created in the CRM in the last N days come in with the next pulls. */
function ImportDialog({ conn, open, onOpenChange }: { conn: CrmConnectionDTO; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const info = CRM_INFO[conn.provider];
  const [days, setDays] = useState(String(CRM_IMPORT_DEFAULT_DAYS));
  const [busy, setBusy] = useState(false);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api<CrmConnectionDTO>(`/workspaces/${workspace.id}/crm/${conn.id}/import`, { method: "POST", body: { days: Number(days) } });
      toast.success(`Bringing in ${info.name} leads`, { description: `Leads created in ${info.name} in the last ${days} day(s) show up under Leads → CRM & website over the next few minutes.` });
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
      onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={start} className="contents">
          <DialogHeader>
            <DialogTitle>Bring in existing {info.name} leads</DialogTitle>
            <DialogDescription>
              Leads created in {info.name} in these days come in as leads here, with their stage and value. One that matches a lead you already have (same email, phone or Ashniva id) is linked, not copied.
            </DialogDescription>
          </DialogHeader>
          <FormField id="crm-import-days" label="Created in the last (days)">
            <Input id="crm-import-days" type="number" inputMode="numeric" required min={1} max={CRM_IMPORT_MAX_DAYS} value={days} onChange={(e) => setDays(e.target.value)} />
          </FormField>
          <p className="text-xs text-muted-foreground">Up to {CRM_IMPORT_MAX_DAYS} days. A long range comes in a few pages at a time, every few minutes. No instant replies go to leads older than a day.</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={busy}><Download /> Bring in leads</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const DIRECTION_LABEL: Record<string, string> = { push: "sent", pull: "from CRM", webhook: "webhook", write: "written back", backfill: "existing leads" };

function SyncLog({ connectionId }: { connectionId: string }) {
  const { workspace } = useWorkspace();
  const log = useQuery({ queryKey: [...key(workspace.id), connectionId, "logs"], queryFn: () => api<CrmSyncLogDTO[]>(`/workspaces/${workspace.id}/crm/${connectionId}/logs`) });
  if (log.isError) return <p className="text-sm text-destructive">Couldn&apos;t load the sync log.</p>;
  if (!log.data) return <p className="text-sm text-muted-foreground" role="status">Loading sync log…</p>;
  if (!log.data.length) return <p className="text-sm text-muted-foreground">Nothing synced yet. New leads go out within 5 minutes.</p>;
  return (
    <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border bg-card">
      {log.data.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[0.8125rem]">
          <Badge variant={r.outcome === "FAILED" ? "destructive" : r.outcome === "CONFLICT" ? "warning" : r.outcome === "UPDATED" || r.outcome === "CREATED" || r.outcome === "IMPORTED" || r.outcome === "WRITTEN" || r.outcome === "DONE" ? "success" : "secondary"}>{r.outcome.toLowerCase()}</Badge>
          <span className="text-muted-foreground">{DIRECTION_LABEL[r.direction] ?? r.direction}</span>
          <span className="text-muted-foreground" title={dateTime(r.createdAt)}>{timeAgo(r.createdAt)}</span>
          {r.message && <span className="basis-full text-muted-foreground [overflow-wrap:anywhere]">{r.message}</span>}
        </li>
      ))}
    </ul>
  );
}

function ProviderCard({ provider, conn, configured }: { provider: CrmProvider; conn: CrmConnectionDTO | undefined; configured: boolean }) {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const info = CRM_INFO[provider];
  const [busy, setBusy] = useState<string | null>(null);
  const [lsq, setLsq] = useState(false);
  const [mapping, setMapping] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [backfill, setBackfill] = useState(false);
  const [importing, setImporting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [secret, setSecret] = useState<{ value: string; url: string } | null>(null);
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
  const connect = () => (info.connect === "keys" ? setLsq(true) : signIn(workspace.id, provider));
  const syncNow = () =>
    act("sync", async () => {
      const r = await api<{ ok: boolean; error?: string; pushed?: { created: number; linked: number }; pulled?: { updated: number; conflicts: number; imported?: number } }>(`/workspaces/${workspace.id}/crm/${conn!.id}/sync`, { method: "POST" });
      if (r.ok) toast.success(`${info.name} synced`, { description: `${(r.pushed?.created ?? 0) + (r.pushed?.linked ?? 0)} lead(s) sent · ${r.pulled?.updated ?? 0} updated from ${info.name}${r.pulled?.imported ? ` · ${r.pulled.imported} new lead(s) brought in` : ""}${r.pulled?.conflicts ? ` · ${r.pulled.conflicts} kept your newer change` : ""}` });
      else toast.error(`${info.name} sync failed`, { description: r.error });
    });
  const toggle = (field: "pushEnabled" | "pullEnabled" | "writeBackEnabled" | "importEnabled", v: boolean) => act(field, () => api(`/workspaces/${workspace.id}/crm/${conn!.id}`, { method: "PATCH", body: { [field]: v } }));

  const status = !conn ? null : conn.status === "EXPIRED" ? (
    <Badge variant="destructive" dot>Reconnect needed</Badge>
  ) : conn.pausedAt ? (
    <Badge variant="warning" dot>Paused</Badge>
  ) : (
    <Badge variant="success" dot>Syncing</Badge>
  );

  return (
    <div className={cn("flex min-w-0 flex-col gap-3 rounded-xl border p-4", conn && "border-primary/25")}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sunken text-sm font-extrabold" aria-hidden>{info.name.slice(0, 1)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{info.name}</span>
            {status}
          </div>
          <p className="text-[0.8125rem] text-muted-foreground">{conn ? conn.accountName ?? info.name : info.blurb}</p>
        </div>
      </div>
      {!conn ? (
        <div className="mt-auto flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={connect} disabled={!configured}>{info.connect === "keys" ? <KeyRound /> : <LogIn />} Connect</Button>
          {!configured && <span className="text-xs text-muted-foreground">Not set up on this server yet. Ask your administrator.</span>}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 text-[0.8125rem]">
            <label className="flex items-center justify-between gap-2 rounded-lg bg-sunken px-2.5 py-2">
              <span>Send new leads</span>
              <Switch checked={conn.pushEnabled} disabled={busy === "pushEnabled"} onCheckedChange={(v) => toggle("pushEnabled", v)} aria-label={`Send new leads to ${info.name}`} />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-lg bg-sunken px-2.5 py-2">
              <span>Bring back stages</span>
              <Switch checked={conn.pullEnabled} disabled={busy === "pullEnabled"} onCheckedChange={(v) => toggle("pullEnabled", v)} aria-label={`Bring stages back from ${info.name}`} />
            </label>
            <label className="col-span-2 flex items-center justify-between gap-2 rounded-lg bg-sunken px-2.5 py-2">
              <span>
                Write changes back to {info.name}
                <span className="block text-xs text-muted-foreground">Status, value, owner and notes you change here</span>
              </span>
              <Switch checked={conn.writeBackEnabled} disabled={busy === "writeBackEnabled"} onCheckedChange={(v) => toggle("writeBackEnabled", v)} aria-label={`Write changes back to ${info.name}`} />
            </label>
            <label className="col-span-2 flex items-center justify-between gap-2 rounded-lg bg-sunken px-2.5 py-2">
              <span>
                Bring in new {info.name} leads
                <span className="block text-xs text-muted-foreground">{conn.pullEnabled ? `Leads created in ${info.name} show up here with their stage, and stay in sync` : `Needs "Bring back stages" on`}</span>
              </span>
              <Switch checked={conn.importEnabled} disabled={busy === "importEnabled" || !conn.pullEnabled} onCheckedChange={(v) => toggle("importEnabled", v)} aria-label={`Bring in new leads created in ${info.name}`} />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            {conn.linkedLeads} linked lead(s){conn.importedLeads > 0 && ` (${conn.importedLeads} brought in from ${info.name})`} · {Object.keys(conn.stageMap).length} stage(s) mapped · last pull {conn.lastPulledAt ? timeAgo(conn.lastPulledAt) : "not yet"} · last push {conn.lastPushedAt ? timeAgo(conn.lastPushedAt) : "not yet"}
          </p>
          {conn.writeBackEnabled && (conn.writeBack.pending > 0 || conn.writeBack.failed > 0) && (
            <p className="text-xs text-muted-foreground">
              {conn.writeBack.pending > 0 && `${conn.writeBack.pending} change(s) waiting to be written back`}
              {conn.writeBack.pending > 0 && conn.writeBack.failed > 0 && " · "}
              {conn.writeBack.failed > 0 && <span className="text-destructive">{conn.writeBack.failed} couldn&apos;t be written (see the log)</span>}
            </p>
          )}
          {conn.backfill && (
            <div className="space-y-1.5 rounded-lg border px-3 py-2.5 text-xs" role="status">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {conn.backfill.status === "RUNNING" ? "Sending existing leads" : conn.backfill.status === "DONE" ? "Existing leads sent" : "Sending existing leads stopped"}
                </span>
                <span className="text-muted-foreground">
                  {conn.backfill.done} of {conn.backfill.total}
                  {conn.backfill.finishedAt && ` · ${timeAgo(conn.backfill.finishedAt)}`} · {dayIn(new Date(conn.backfill.from), workspace.timezone)} to {dayIn(new Date(Date.parse(conn.backfill.to) - 1), workspace.timezone)}
                </span>
                {conn.backfill.status === "RUNNING" && (
                  <Button size="sm" variant="ghost" className="ml-auto h-7" loading={busy === "stop"} onClick={() => act("stop", () => api(`/workspaces/${workspace.id}/crm/${conn.id}/backfill`, { method: "DELETE" }))}><Square /> Stop</Button>
                )}
              </div>
              <Progress value={conn.backfill.total ? Math.min(100, (conn.backfill.done / conn.backfill.total) * 100) : 100} aria-label="Existing leads sent" />
            </div>
          )}
          {conn.pausedAt && <p className="rounded-md bg-warning-soft px-2.5 py-2 text-xs text-warning [overflow-wrap:anywhere]">Paused: {conn.pauseReason}</p>}
          {!conn.pausedAt && conn.lastError && <p className="text-xs text-destructive [overflow-wrap:anywhere]">{conn.lastError}</p>}
          {conn.webhook && provider === "HUBSPOT" && (
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">Instant updates: your administrator subscribes the HubSpot app&apos;s webhooks (contact and deal property changes) to <code>{conn.webhook.url}</code>.</p>
          )}
          {conn.webhook && provider === "ZOHO" && (
            <p className="text-xs text-muted-foreground">{conn.webhook.expiresAt ? `Instant updates on, renewed automatically (until ${dateTime(conn.webhook.expiresAt)}).` : "Instant updates are off; changes arrive every 15 minutes."}</p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {conn.status === "EXPIRED" ? (
              <Button size="sm" onClick={connect}><RefreshCw /> Reconnect</Button>
            ) : conn.pausedAt ? (
              <Button size="sm" loading={busy === "resume"} onClick={() => act("resume", () => api(`/workspaces/${workspace.id}/crm/${conn.id}/resume`, { method: "POST" }))}><Play /> Resume</Button>
            ) : (
              <Button size="sm" variant="outline" loading={busy === "sync"} onClick={syncNow}><ArrowLeftRight /> Sync now</Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setMapping(true)}><ListChecks /> Stage mapping</Button>
            {conn.status === "ACTIVE" && conn.backfill?.status !== "RUNNING" && (
              <Button size="sm" variant="ghost" onClick={() => setBackfill(true)}><Send /> Send existing leads</Button>
            )}
            {conn.status === "ACTIVE" && !conn.pausedAt && conn.pullEnabled && (
              <Button size="sm" variant="ghost" onClick={() => setImporting(true)}><Download /> Bring in existing leads</Button>
            )}
            {provider === "LEADSQUARED" && (
              <Button size="sm" variant="ghost" loading={busy === "secret"} onClick={() => act("secret", async () => { const r = await api<{ webhookSecret: string; url: string }>(`/workspaces/${workspace.id}/crm/${conn.id}/webhook-secret`, { method: "POST" }); setSecret({ value: r.webhookSecret, url: r.url }); })}><KeyRound /> Webhook</Button>
            )}
            <Button size="sm" variant="ghost" aria-expanded={showLog} onClick={() => setShowLog(!showLog)}><History /> Log <ChevronDown className={cn("transition-transform", showLog && "rotate-180")} /></Button>
            <Button size="sm" variant="ghost" className="ml-auto text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => setConfirmRemove(true)} aria-label={`Disconnect ${info.name}`}><Trash2 /></Button>
          </div>
          {secret && <div className="rounded-lg border p-3"><WebhookSecret url={secret.url} secret={secret.value} /></div>}
          {showLog && <div className="animate-rise"><SyncLog connectionId={conn.id} /></div>}
          {confirmRemove && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-sunken px-3 py-2.5 text-[0.8125rem]">
              <span className="flex-1">Disconnect {info.name}? Leads already sent stay in it; nothing comes back any more.</span>
              <Button size="sm" variant="outline" onClick={() => setConfirmRemove(false)}>Cancel</Button>
              <Button size="sm" variant="destructive" loading={busy === "remove"} onClick={() => act("remove", () => api(`/workspaces/${workspace.id}/crm/${conn.id}`, { method: "DELETE" }))}>Disconnect</Button>
            </div>
          )}
          {mapping && <MappingDialog conn={conn} open={mapping} onOpenChange={setMapping} />}
          {backfill && <BackfillDialog conn={conn} open={backfill} onOpenChange={setBackfill} />}
          {importing && <ImportDialog conn={conn} open={importing} onOpenChange={setImporting} />}
        </>
      )}
      {lsq && <LeadSquaredDialog open={lsq} onOpenChange={setLsq} />}
    </div>
  );
}

/** "CRM sync" under Integrations: HubSpot, Zoho CRM, Salesforce and LeadSquared, both ways. Owners and admins only. */
export function CrmSyncSection() {
  const { org, workspace, can } = useWorkspace();
  useCatalog();
  const included = planHasFeature(org.plan, "conversions_api");
  const allowed = can("integrations:manage");
  const overview = useQuery({
    queryKey: key(workspace.id),
    queryFn: () => api<CrmOverviewDTO>(`/workspaces/${workspace.id}/crm`),
    enabled: allowed && included,
    // While existing leads are being sent, the progress bar follows along.
    refetchInterval: (q) => (q.state.data?.connections.some((c) => c.backfill?.status === "RUNNING") ? 10_000 : false),
  });
  if (!allowed) return null;
  if (!included) return <UpgradeCard feature="conversions_api" workspaceId={workspace.id} description="Send new leads to HubSpot, Zoho CRM, Salesforce or LeadSquared, and bring their stages and deal values back." />;
  const data = overview.data;
  return (
    <section aria-label="CRM sync">
      <Suspense><SignInNotice /></Suspense>
      <SectionCard rise title="CRM sync" description={`New ${workspace.name} leads go to your CRM; stage changes and deal values come back and update the lead, the same as changing it here.`}>
        {overview.isError ? (
          <ErrorState message="Couldn't load CRM connections." onRetry={() => overview.refetch()} />
        ) : !data ? (
          <LoadingState variant="table" rows={2} label="Loading CRM connections" />
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 lg:grid-cols-2">
              {CRM_PROVIDERS.map((p) => <ProviderCard key={p} provider={p} conn={data.connections.find((c) => c.provider === p)} configured={data.configured[p]} />)}
            </div>
            <p className="text-xs text-muted-foreground">
              The latest change wins, both ways: a change made here after the CRM&apos;s is kept (the CRM&apos;s older one is noted in the Activity log), and a newer CRM change is never overwritten by write-back. New leads are sent from the moment you connect; use Send existing leads for older ones. Leads created straight in the CRM come in here too (Bring in new leads), with their stage; use Bring in existing leads for older ones.
            </p>
          </div>
        )}
      </SectionCard>
    </section>
  );
}
