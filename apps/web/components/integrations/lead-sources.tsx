"use client";

import { GOOGLE_LEAD_PATH, LEAD_INTAKE_PATH, planHasFeature, type CreatedGoogleLeadSourceDTO, type CreatedLeadSourceDTO, type LeadSourceDTO, type LeadSourceRequestDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Copy, DownloadCloud, History, ListChecks, Pause, Send, Plus, RefreshCw, Settings2, Trash2, Webhook } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { UpgradeCard } from "@/components/settings/upgrade-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { api } from "@/lib/api";
import { useCatalog } from "@/lib/catalog";
import { timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";
import { CodeSamples, MappingDialog, PullDialog, WriteBackDialog } from "./lead-source-tools";

const key = (workspaceId: string) => ["lead-sources", workspaceId] as const;

/** A value with a copy button. The clipboard is not available on plain http, so the text stays selectable. */
function CopyField({ label, value, multiline = false }: { label: string; value: string; multiline?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!(await copyText(value))) return void toast.error("Couldn't copy here", { description: "Select the text and copy it yourself." });
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.8125rem] font-semibold">{label}</span>
        <Button type="button" size="sm" variant="ghost" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className={cn("select-all rounded-lg bg-sunken px-3 py-2.5 font-mono text-xs leading-relaxed", multiline ? "overflow-x-auto" : "break-all whitespace-pre-wrap")}>{value}</pre>
    </div>
  );
}

function RequestLog({ sourceId }: { sourceId: string }) {
  const { workspace } = useWorkspace();
  const log = useQuery({
    queryKey: [...key(workspace.id), sourceId, "requests"],
    queryFn: () => api<LeadSourceRequestDTO[]>(`/workspaces/${workspace.id}/lead-sources/${sourceId}/requests`),
    refetchInterval: 5_000,
  });
  if (log.isError) return <p className="text-sm text-destructive">Couldn&apos;t load the history.</p>;
  if (!log.data) return <p className="text-sm text-muted-foreground" role="status">Loading history…</p>;
  if (!log.data.length) return <p className="text-sm text-muted-foreground">Nothing received yet. Send the example request to test it.</p>;
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {log.data.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[0.8125rem]">
          <Badge variant={r.outcome === "REJECTED" ? "destructive" : r.outcome === "CREATED" ? "success" : "info"} dot>
            {r.outcome === "CREATED" ? "Added" : r.outcome === "UPDATED" ? "Updated" : "Rejected"}
          </Badge>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{r.message ?? (r.reference ? `Lead ${r.reference}` : "Lead")}</span>
          <span className="text-xs text-muted-foreground">{timeAgo(r.createdAt)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Google Ads lead form extensions post to one webhook per workspace; the address and Google's key are shown only when made. */
function GoogleLeadCard({ sources }: { sources: LeadSourceDTO[] }) {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const google = sources.find((s) => s.kind === "GOOGLE");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<CreatedGoogleLeadSourceDTO | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  async function run(path: string, body?: object) {
    setBusy(true);
    try {
      setShown(await api<CreatedGoogleLeadSourceDTO>(`/workspaces/${workspace.id}/lead-sources/${path}`, { method: "POST", body }));
      setConfirmRotate(false);
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      flush
      rise
      title="Google Ads lead forms"
      description={`Leads from a Google Ads lead form extension land in ${workspace.name}. Paste the webhook URL and key into the form's lead delivery settings.`}
      action={
        google ? (
          <Button size="sm" variant="outline" onClick={() => setConfirmRotate(true)}><RefreshCw /> Rotate</Button>
        ) : (
          <Button size="sm" loading={busy} onClick={() => run("google", { name: "Google Ads lead forms" })}><Plus /> Set up</Button>
        )
      }
    >
      <div className="space-y-3 px-5 py-4">
        {google ? (
          <p className="text-[0.8125rem] text-muted-foreground">
            <span className="rounded bg-sunken px-1 font-mono">{google.keyPrefix}…</span> · {google.leads} lead{google.leads === 1 ? "" : "s"} ·{" "}
            {google.lastReceivedAt ? `last received ${timeAgo(google.lastReceivedAt)}` : "nothing received yet"}. The address and key are shown only when created or rotated.
          </p>
        ) : (
          <p className="text-[0.8125rem] text-muted-foreground">Not set up yet.</p>
        )}
        {shown && (
          <div className="min-w-0 animate-rise space-y-4">
            <CopyField label="Webhook URL" value={`${origin}${GOOGLE_LEAD_PATH}/${shown.key}`} />
            <CopyField label="Key" value={shown.googleKey} />
            <p className="text-[0.8125rem] text-muted-foreground">Copy both now. In Google Ads, open the lead form extension, choose Webhook integration, paste them, and send a test lead.</p>
          </div>
        )}
        {confirmRotate && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-sunken px-3 py-2.5 text-[0.8125rem]">
            <span className="flex-1">The current URL and key stop working at once. Update Google right after.</span>
            <Button size="sm" variant="outline" onClick={() => setConfirmRotate(false)}>Cancel</Button>
            <Button size="sm" loading={busy} onClick={() => google && run(`${google.id}/rotate`)}>Rotate</Button>
          </div>
        )}
      </div>
    </SectionCard>
  );
}

/** Addresses a CRM or website can send this workspace's leads to. Owners and admins only. */
export function LeadSourcesSection() {
  const { org, workspace, can } = useWorkspace();
  useCatalog();
  const included = planHasFeature(org.plan, "public_api");
  const allowed = can("integrations:manage");
  const queryClient = useQueryClient();
  const sources = useQuery({
    queryKey: key(workspace.id),
    queryFn: () => api<LeadSourceDTO[]>(`/workspaces/${workspace.id}/lead-sources`),
    enabled: allowed && included,
    // So "last received" and the lead count stay true while someone is testing a CRM.
    refetchInterval: 10_000,
  });
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedLeadSourceDTO | null>(null);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const [removing, setRemoving] = useState<LeadSourceDTO | null>(null);
  const [mapping, setMapping] = useState<LeadSourceDTO | null>(null);
  const [pulling, setPulling] = useState<"new" | LeadSourceDTO | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [writing, setWriting] = useState<LeadSourceDTO | null>(null);

  if (!allowed) return null;
  const crmSources = (sources.data ?? []).filter((s) => s.kind !== "GOOGLE");

  const url = typeof window === "undefined" ? LEAD_INTAKE_PATH : `${window.location.origin}${LEAD_INTAKE_PATH}`;

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const source = await api<CreatedLeadSourceDTO>(`/workspaces/${workspace.id}/lead-sources`, { method: "POST", body: { name } });
      setCreated(source);
      setName("");
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function readNow(source: LeadSourceDTO) {
    setReading(source.id);
    try {
      const r = await api<{ ok: boolean; message?: string; received: number; created: number; updated: number }>(`/workspaces/${workspace.id}/lead-sources/${source.id}/pull/run`, { method: "POST" });
      if (r.ok) toast.success(`Read ${r.received} lead${r.received === 1 ? "" : "s"}`, { description: `${r.created} new, ${r.updated} updated.` });
      else toast.error("Couldn't read the CRM", { description: r.message });
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
    } catch (err) {
      toastError(err);
    } finally {
      setReading(null);
    }
  }

  async function remove(source: LeadSourceDTO) {
    setBusy(true);
    try {
      await api(`/workspaces/${workspace.id}/lead-sources/${source.id}`, { method: "DELETE" });
      toast.success(`${source.name} removed`);
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey: key(workspace.id) });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="CRM and website leads">
      {!included ? (
        <UpgradeCard feature="public_api" workspaceId={workspace.id} description="Let a CRM or website send its leads into this workspace with a webhook or API key." />
      ) : (
        <SectionCard
          flush
          rise
          title="CRM & website leads"
          description={`Give a CRM or website its own key, and its leads appear in ${workspace.name}.`}
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setPulling("new")}><DownloadCloud /> Read a CRM&apos;s API</Button>
              <Button size="sm" onClick={() => setCreating(true)}><Plus /> New connection</Button>
            </div>
          }
        >
          {sources.isError ? (
            <ErrorState message="Couldn't load CRM connections." onRetry={() => sources.refetch()} />
          ) : !sources.data ? (
            <LoadingState variant="table" rows={2} label="Loading CRM connections" />
          ) : !crmSources.length ? (
            <EmptyState icon={Webhook} title="No CRM connected" description="Two ways in: give a CRM a URL and key to send leads to, or give us the CRM's own API address and key and we read its leads for you. Any CRM works." />
          ) : (
            <ul className="stagger divide-y">
              {crmSources.map((s) => (
                <li key={s.id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sky-soft text-sky-ink">
                      <Webhook className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 basis-[calc(100%-3rem)] sm:basis-0">
                      <div className="truncate font-semibold">{s.name}</div>
                      <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        {s.pull ? (
                          <>
                            <span className="rounded bg-sunken px-1 font-mono">{s.pull.url}</span> · {s.leads} lead{s.leads === 1 ? "" : "s"} · {s.pull.lastRunAt ? `read ${timeAgo(s.pull.lastRunAt)}` : "not read yet"}
                          </>
                        ) : (
                          <>
                            <span className="rounded bg-sunken px-1 font-mono">{s.keyPrefix}…</span> · {s.leads} lead{s.leads === 1 ? "" : "s"} ·{" "}
                            {s.lastReceivedAt ? `last received ${timeAgo(s.lastReceivedAt)}` : "nothing received yet"}
                          </>
                        )}
                      </div>
                      {s.write?.lastError && (
                        <div className="mt-1 flex items-start gap-1.5 text-xs text-destructive">
                          <span>Last change couldn&apos;t be sent back: {s.write.lastError}</span>
                        </div>
                      )}
                      {s.pull?.lastError && (
                        <div className="mt-1 flex items-start gap-1.5 text-xs text-destructive">
                          {s.pull.paused && <Pause className="mt-0.5 size-3 shrink-0" aria-hidden />}
                          <span>{s.pull.paused ? "Paused: " : "Last read failed: "}{s.pull.lastError}</span>
                        </div>
                      )}
                    </div>
                    {s.pull && (
                      <>
                        <Button size="sm" variant="ghost" loading={reading === s.id} onClick={() => void readNow(s)}>
                          <DownloadCloud /> {s.pull.paused ? "Resume" : "Read now"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setPulling(s)}><Settings2 /> Settings</Button>
                      </>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setWriting(s)}>
                      <Send /> Send back{s.write ? " ✓" : ""}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setMapping(s)}>
                      <ListChecks /> Map fields{s.fieldMap ? " ✓" : ""}
                    </Button>
                    <Button size="sm" variant="ghost" aria-expanded={openLog === s.id} onClick={() => setOpenLog(openLog === s.id ? null : s.id)}>
                      <History /> History <ChevronDown className={cn("transition-transform", openLog === s.id && "rotate-180")} />
                    </Button>
                    <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => setRemoving(s)}>
                      <Trash2 /> Remove
                    </Button>
                  </div>
                  {openLog === s.id && <div className="mt-3 animate-rise"><RequestLog sourceId={s.id} /></div>}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}
      {included && sources.data && <div className="mt-4"><GoogleLeadCard sources={sources.data} /></div>}

      <Dialog open={creating} onOpenChange={(o) => { setCreating(o); if (!o) setCreated(null); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{created ? "Give these to the CRM" : "New CRM connection"}</DialogTitle>
            <DialogDescription>
              {created ? "The key is shown only now. Copy it before you close this." : "Name it after the CRM or website that will send leads."}
            </DialogDescription>
          </DialogHeader>
          {created ? (
            <>
              <div className="min-w-0 space-y-4">
                <CopyField label="Webhook URL (key included)" value={`${url}/${created.key}`} />
                <CopyField label="API URL" value={url} />
                <CopyField label="API key" value={created.key} />
                <CodeSamples url={url} secret={created.key} />
                <p className="text-[0.8125rem] text-muted-foreground">
                  Fields and statuses are listed in the{" "}
                  <Link href="/docs/api#send-leads" target="_blank" className="font-semibold text-primary underline-offset-4 hover:underline">developer guide</Link>.
                </p>
              </div>
              <DialogFooter>
                <Button onClick={() => { setCreating(false); setCreated(null); }}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={create} className="space-y-4">
              <FormField id="lead-source-name" label="Connection name">
                <Input id="lead-source-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Zoho CRM" maxLength={60} autoFocus />
              </FormField>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
                <Button type="submit" loading={busy} disabled={name.trim().length < 2}>Create connection</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {writing && <WriteBackDialog key={writing.id} source={writing} open onOpenChange={(o) => !o && setWriting(null)} />}
      {mapping && <MappingDialog key={mapping.id} source={mapping} open onOpenChange={(o) => !o && setMapping(null)} />}
      {pulling && <PullDialog key={pulling === "new" ? "new" : pulling.id} source={pulling === "new" ? undefined : pulling} open onOpenChange={(o) => !o && setPulling(null)} />}

      <Dialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>Its key and webhook URL stop working at once. Leads already received stay.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="destructive" loading={busy} onClick={() => removing && remove(removing)}>Remove connection</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
