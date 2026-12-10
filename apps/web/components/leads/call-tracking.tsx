"use client";

/** Call tracking screens: the call list and detail, setup (provider, numbers, DNI), a lead's calls and calls per campaign. */
import {
  CALL_OUTCOMES,
  CALL_OUTCOME_LABELS,
  CALL_STATUSES,
  CALL_STATUS_LABELS,
  EXOTEL_API_HOSTS,
  PLATFORM_INFO,
  type CallDTO,
  type CallProviderDTO,
  type CallProviderKind,
  type CallTrackingNumberDTO,
  type Platform,
} from "@ashniva/shared";
import { Bot, Copy, Phone, PhoneIncoming, PhoneMissed, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/api";
import { useCallCampaigns, useCallMutations, useCallNumbers, useCallProvider, useCalls, useLeadCalls, recordingSrc, type CallFilters } from "@/lib/call-tracking-queries";
import { copyText } from "@/lib/clipboard";
import { money } from "@/lib/format";
import { useCampaigns } from "@/lib/queries";
import { useSiteProperties } from "@/lib/site-queries";
import { cn } from "@/lib/utils";

const fieldCls = "h-9 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/25";
const dash = "—";

export const duration = (sec: number) => (sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, "0")}s`);
const when = (iso: string, tz: string) => new Date(iso).toLocaleString("en-IN", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const statusTone: Record<string, "success" | "destructive" | "warning" | "secondary" | "info"> = { answered: "success", missed: "destructive", busy: "warning", failed: "secondary", ringing: "info" };

export function CallStatusBadge({ call }: { call: Pick<CallDTO, "status"> }) {
  return <Badge variant={statusTone[call.status] ?? "secondary"} dot>{CALL_STATUS_LABELS[call.status]}</Badge>;
}

export function CallScoreBadge({ call }: { call: Pick<CallDTO, "aiStatus" | "qualified" | "outcome"> }) {
  if (call.aiStatus === "queued") return <Badge variant="info">Scoring…</Badge>;
  if (call.qualified === true) return <Badge variant="violet">Qualified{call.outcome ? ` · ${CALL_OUTCOME_LABELS[call.outcome]}` : ""}</Badge>;
  if (call.qualified === false) return <Badge variant="secondary">Not qualified{call.outcome ? ` · ${CALL_OUTCOME_LABELS[call.outcome]}` : ""}</Badge>;
  return <span className="text-muted-foreground">{dash}</span>;
}

const sourceOf = (c: CallDTO) => [c.platform ? PLATFORM_INFO[c.platform].name : null, c.campaignName ?? c.sourceLabel].filter(Boolean).join(" · ") || "Unknown source";

// ───────── Call list ─────────

export function CallList({ initialCallId }: { initialCallId?: string | null }) {
  const { workspace } = useWorkspace();
  const [filters, setFilters] = useState<CallFilters>({ page: 1 });
  const calls = useCalls(workspace.id, filters);
  const [openId, setOpenId] = useState<string | null>(initialCallId ?? null);
  const set = (patch: CallFilters) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  const data = calls.data;
  const open = data?.calls.find((c) => c.id === openId) ?? null;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3">
        {data ? (
          <>
            <Stat label="Calls" value={String(data.totals.calls)} />
            <Stat label="Answered" value={`${data.totals.answered}${data.totals.calls ? ` · ${Math.round((data.totals.answered / data.totals.calls) * 100)}%` : ""}`} />
            <Stat label="Missed" value={String(data.totals.missed)} tone={data.totals.missed ? "text-destructive" : undefined} />
            <Stat label="Qualified (AI)" value={String(data.totals.qualified)} />
            <Stat label="Avg. talk time" value={data.totals.answered ? duration(data.totals.avgDurationSec) : dash} />
          </>
        ) : (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[66px] rounded-xl" />)
        )}
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <Input value={filters.search ?? ""} onChange={(e) => set({ search: e.target.value || undefined })} placeholder="Search caller number…" aria-label="Search caller number" className="h-9 w-52" />
          <select aria-label="Status" className={fieldCls} value={filters.status ?? ""} onChange={(e) => set({ status: e.target.value || undefined })}>
            <option value="">All statuses</option>
            {CALL_STATUSES.map((s) => <option key={s} value={s}>{CALL_STATUS_LABELS[s]}</option>)}
          </select>
          <select aria-label="AI score" className={fieldCls} value={filters.qualified ?? ""} onChange={(e) => set({ qualified: e.target.value || undefined })}>
            <option value="">Any score</option>
            <option value="yes">Qualified</option>
            <option value="no">Not qualified</option>
            <option value="unscored">Not scored</option>
          </select>
          <select aria-label="Outcome" className={fieldCls} value={filters.outcome ?? ""} onChange={(e) => set({ outcome: e.target.value || undefined })}>
            <option value="">Any outcome</option>
            {CALL_OUTCOMES.map((o) => <option key={o} value={o}>{CALL_OUTCOME_LABELS[o]}</option>)}
          </select>
        </div>
        {calls.isError ? (
          <ErrorState message="Couldn't load calls." onRetry={() => calls.refetch()} />
        ) : !data ? (
          <LoadingState variant="table" rows={6} />
        ) : data.calls.length === 0 ? (
          <EmptyState icon={Phone} title="No calls in this range" description="Calls to your tracking numbers show up here as soon as the provider reports them." />
        ) : (
          <div className="overflow-x-auto">
            <table className="soft-table w-full text-sm" data-testid="calls-table">
              <thead>
                <tr>
                  <th className="pl-5!">When</th>
                  <th>Caller</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th className="text-right">Talk time</th>
                  <th className="pr-5!">AI score</th>
                </tr>
              </thead>
              <tbody>
                {data.calls.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-sunken/60" onClick={() => setOpenId(c.id)}>
                    <td className="pl-5! whitespace-nowrap">{when(c.startedAt, data.timezone)}</td>
                    <td className="max-w-48 truncate">
                      <button type="button" className="cursor-pointer font-semibold hover:underline" onClick={() => setOpenId(c.id)}>{c.leadName?.trim() || c.from || "Unknown"}</button>
                      {c.newLead && <Badge variant="info" className="ml-1.5">New lead</Badge>}
                    </td>
                    <td className="max-w-56 truncate text-muted-foreground">{sourceOf(c)}</td>
                    <td><CallStatusBadge call={c} /></td>
                    <td className="text-right tabular-nums">{c.answered ? duration(c.durationSec) : dash}</td>
                    <td className="pr-5!"><CallScoreBadge call={c} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-between border-t px-5 py-3 text-sm text-muted-foreground">
            <span>{(data.page - 1) * data.pageSize + 1}–{Math.min(data.total, data.page * data.pageSize)} of {data.total}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={data.page <= 1} onClick={() => set({ page: data.page - 1 })}>Previous</Button>
              <Button variant="outline" size="sm" disabled={data.page * data.pageSize >= data.total} onClick={() => set({ page: data.page + 1 })}>Next</Button>
            </div>
          </div>
        )}
      </Card>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent className="gap-0 data-[side=right]:sm:max-w-[480px]">
          {open && data && <CallDetail call={open} timezone={data.timezone} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="surface-sunken px-3.5 py-3">
      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
      <div className={cn("text-lg font-bold tabular-nums", tone)}>{value}</div>
    </div>
  );
}

export function CallDetail({ call, timezone }: { call: CallDTO; timezone: string }) {
  const { workspace, can } = useWorkspace();
  const m = useCallMutations(workspace.id);
  const canManage = can("leads:manage");
  return (
    <>
      <SheetHeader className="gap-1.5 px-[22px] pt-[22px] pb-4">
        <SheetTitle className="flex items-center gap-2">{call.answered ? <PhoneIncoming className="size-4 text-success" aria-hidden /> : <PhoneMissed className="size-4 text-destructive" aria-hidden />}{call.leadName?.trim() || call.from || "Unknown caller"}</SheetTitle>
        <SheetDescription>{when(call.startedAt, timezone)} · {sourceOf(call)}</SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-5 overflow-y-auto px-[22px] pb-6 text-sm">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5">
          <dt className="text-muted-foreground">Status</dt>
          <dd className="text-right"><CallStatusBadge call={call} /></dd>
          <dt className="text-muted-foreground">Talk time</dt>
          <dd className="text-right font-medium tabular-nums">{call.answered ? duration(call.durationSec) : dash}</dd>
          <dt className="text-muted-foreground">Caller</dt>
          <dd className="text-right font-medium">{call.from ?? dash}</dd>
          <dt className="text-muted-foreground">Tracking number</dt>
          <dd className="text-right font-medium">{call.numberLabel ?? call.to ?? dash}</dd>
          {call.clickIdType && (
            <>
              <dt className="text-muted-foreground">Ad click</dt>
              <dd className="text-right font-medium">{call.clickIdType}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Lead</dt>
          <dd className="text-right font-medium">{call.leadId ? <Link className="hover:underline" href={`/w/${workspace.id}/leads?platform=${call.platform ?? "CRM"}&lead=${call.leadId}`}>{call.leadName?.trim() || "Open lead"}</Link> : dash}</dd>
        </dl>
        {!call.verified && <p className="text-xs text-muted-foreground">Not confirmed with the provider&apos;s API yet.</p>}

        {call.hasRecording && canManage && (
          <div className="space-y-2">
            <div className="text-[0.8125rem] font-semibold text-muted-foreground">Recording</div>
            {/* Played through our proxy: the provider's address and credentials never reach the browser. */}
            <audio controls preload="none" className="w-full" src={recordingSrc(workspace.id, call.id)} data-testid="call-recording" />
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-muted-foreground"><Sparkles className="size-3.5" aria-hidden />AI score</div>
            {canManage && call.hasRecording && call.aiStatus !== "queued" && (
              <Button size="sm" variant="ghost" disabled={m.score.isPending} onClick={() => m.score.mutate(call.id, { onSuccess: () => toast.success("Scoring the call"), onError: (err) => toast.error("Couldn't score the call", { description: errorMessage(err) }) })}>
                <RefreshCw /> {call.aiStatus === "done" ? "Score again" : "Score now"}
              </Button>
            )}
          </div>
          {call.aiStatus === "done" ? (
            <div className="surface-sunken space-y-2.5 px-3.5 py-3">
              <div className="flex flex-wrap items-center gap-2"><CallScoreBadge call={call} />{call.sentiment && <Badge variant="outline">{call.sentiment}</Badge>}</div>
              {call.intent && <p><span className="text-muted-foreground">Intent: </span>{call.intent}</p>}
              {call.summary && <p>{call.summary}</p>}
              {call.nextStep && <p className="font-semibold">Next: {call.nextStep}</p>}
            </div>
          ) : call.aiStatus === "queued" ? (
            <p className="text-muted-foreground">Transcribing and scoring…</p>
          ) : (
            <p className="text-muted-foreground">{call.aiError ?? (call.hasRecording ? "Not scored." : "No recording, so the call can't be scored.")}</p>
          )}
        </div>

        {call.transcript && (
          <details className="space-y-2">
            <summary className="cursor-pointer text-[0.8125rem] font-semibold text-muted-foreground">Transcript</summary>
            <p className="surface-sunken mt-2 max-h-80 overflow-y-auto px-3.5 py-3 whitespace-pre-wrap">{call.transcript}</p>
          </details>
        )}
      </div>
    </>
  );
}

// ───────── A lead's calls (lead detail) ─────────

export function LeadCalls({ leadId }: { leadId: string }) {
  const { workspace } = useWorkspace();
  const calls = useLeadCalls(workspace.id, leadId);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = calls.data?.calls ?? [];
  if (!calls.data || list.length === 0) return null;
  const open = list.find((c) => c.id === openId);
  return (
    <div className="space-y-2" data-testid="lead-calls">
      <div className="text-[0.8125rem] font-semibold text-muted-foreground">Calls</div>
      <ul className="surface-sunken divide-y overflow-hidden">
        {list.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => setOpenId(openId === c.id ? null : c.id)} className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-1 px-3.5 py-2.5 text-left hover:bg-sunken">
              <span className="font-medium">{when(c.startedAt, calls.data!.timezone)} · {c.answered ? duration(c.durationSec) : CALL_STATUS_LABELS[c.status]}</span>
              <CallScoreBadge call={c} />
              {c.summary && <span className="col-span-2 line-clamp-2 text-xs text-muted-foreground">{c.summary}</span>}
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <div className="rounded-xl border">
          <CallDetail call={open} timezone={calls.data.timezone} />
        </div>
      )}
    </div>
  );
}

// ───────── Calls per campaign ─────────

/** With `platform`, only calls credited to that platform ("CRM": calls with no ad platform). Hidden when there are none. */
export function CallCampaigns({ workspaceId, platform }: { workspaceId: string; platform?: string }) {
  const report = useCallCampaigns(workspaceId, platform);
  // A side section: shown only once there are calls to show (most workspaces without call tracking never see it).
  const data = report.data;
  if (report.isError || !data || data.totals.calls === 0) return null;
  const cur = data.currency;
  return (
    <SectionCard rise flush data-testid="call-campaigns" title="Calls by campaign" description="Phone calls to your tracking numbers, how many were answered and how many the AI scored as qualified, against the campaign's spend.">
      <div className="overflow-x-auto">
        <table className="soft-table w-full text-sm">
          <thead>
            <tr>
              <th className="pl-5!">Campaign</th>
              <th className="text-right">Spend</th>
              <th className="text-right">Calls</th>
              <th className="text-right">Answered</th>
              <th className="text-right">Qualified</th>
              <th className="pr-5! text-right">Cost per qualified call</th>
            </tr>
          </thead>
          <tbody>
            {[...data.rows, data.totals].map((r, i) => (
              <tr key={r.campaignId ?? `${r.name}-${i}`} className={cn(i === data.rows.length && "font-semibold")}>
                <td className="max-w-64 truncate pl-5!">{r.platform ? `${PLATFORM_INFO[r.platform].name} · ` : ""}{r.name}</td>
                <td className="text-right tabular-nums">{r.spend ? money(r.spend, cur) : dash}</td>
                <td className="text-right tabular-nums">{r.calls}</td>
                <td className="text-right tabular-nums">{r.answered}</td>
                <td className="text-right tabular-nums">{r.qualified}</td>
                <td className="pr-5! text-right tabular-nums">{r.costPerQualifiedCall == null ? dash : money(r.costPerQualifiedCall, cur)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

// ───────── Setup ─────────

export function CallSetup() {
  const { workspace, can } = useWorkspace();
  const provider = useCallProvider(workspace.id);
  const canEdit = can("integrations:manage");
  if (provider.isError) return <Card><ErrorState message="Couldn't load call tracking." onRetry={() => provider.refetch()} /></Card>;
  if (!provider.data) return <Card><LoadingState variant="table" rows={4} /></Card>;
  const p = provider.data;
  return (
    <div className="space-y-5">
      <ProviderCard p={p} canEdit={canEdit} />
      {p.connected && <SettingsCard p={p} canEdit={canEdit} />}
      {p.connected && <NumbersCard canEdit={canEdit} />}
    </div>
  );
}

function CopyRow({ label, path }: { label: string; path: string }) {
  const url = typeof window === "undefined" ? path : `${window.location.origin}${path}`;
  return (
    <div className="grid gap-1">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <div className="flex gap-2">
        <code className="surface-sunken flex-1 truncate px-3 py-2 text-xs">{url}</code>
        <Button size="sm" variant="outline" onClick={() => copyText(url).then((ok) => (ok ? toast.success("Copied") : toast.error("Couldn't copy")))}><Copy /> Copy</Button>
      </div>
    </div>
  );
}

function ProviderCard({ p, canEdit }: { p: CallProviderDTO; canEdit: boolean }) {
  const { workspace } = useWorkspace();
  const m = useCallMutations(workspace.id);
  const [kind, setKind] = useState<CallProviderKind>(p.provider ?? "exotel");
  const [form, setForm] = useState({ accountSid: "", apiKey: "", secret: "", apiHost: "api.in.exotel.com" as (typeof EXOTEL_API_HOSTS)[number] });
  const [paths, setPaths] = useState<CallProviderDTO["webhookPaths"]>();
  const [editing, setEditing] = useState(!p.connected);
  const save = () =>
    m.connect.mutate(kind === "exotel" ? { provider: "exotel", ...form } : { provider: "twilio", accountSid: form.accountSid, secret: form.secret }, {
      onSuccess: (r) => {
        toast.success(`${kind === "exotel" ? "Exotel" : "Twilio"} connected`);
        if (r.webhookPaths) setPaths(r.webhookPaths);
        setEditing(false);
        setForm((f) => ({ ...f, secret: "" }));
      },
      onError: (err) => toast.error("Couldn't connect", { description: errorMessage(err) }),
    });
  return (
    <SectionCard rise title="Telephony provider" description="Exotel (India) or Twilio. Calls to your tracking numbers are reported to us by the provider's webhook.">
      <div className="space-y-4">
        {p.connected && !editing && (
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="success" dot>{p.provider === "twilio" ? "Twilio" : "Exotel"} connected</Badge>
            <span className="text-muted-foreground">Account {p.accountSid}{p.apiHost ? ` · ${p.apiHost}` : ""}</span>
            <span className="text-muted-foreground">{p.lastWebhookAt ? `Last call event ${new Date(p.lastWebhookAt).toLocaleString("en-IN")}` : "No call events yet"}</span>
            {canEdit && (
              <div className="ml-auto flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Change credentials</Button>
                <Button size="sm" variant="outline" onClick={() => m.rotate.mutate(undefined, { onSuccess: (r) => { setPaths(r.webhookPaths); toast.success("New webhook address made. Update it at the provider."); } })}>New webhook address</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => confirm("Disconnect call tracking? Calls already logged are kept.") && m.disconnect.mutate(undefined, { onSuccess: () => toast.success("Disconnected") })}>Disconnect</Button>
              </div>
            )}
          </div>
        )}
        {p.lastError && <p className="text-sm text-warning">{p.lastError}</p>}
        {editing && canEdit && (
          <form className="grid gap-3 sm:max-w-lg" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <div className="flex gap-2" role="group" aria-label="Provider">
              {(["exotel", "twilio"] as const).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cn("h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold", kind === k ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
                  {k === "exotel" ? "Exotel" : "Twilio"}
                </button>
              ))}
            </div>
            <Input required placeholder={kind === "twilio" ? "Account SID (AC…)" : "Account SID"} aria-label="Account SID" value={form.accountSid} onChange={(e) => setForm({ ...form, accountSid: e.target.value })} />
            {kind === "exotel" && <Input required placeholder="API key" aria-label="API key" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />}
            <Input required type="password" autoComplete="off" placeholder={kind === "twilio" ? "Auth token" : "API token"} aria-label={kind === "twilio" ? "Auth token" : "API token"} value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} />
            {kind === "exotel" && (
              <select aria-label="Exotel region" className={fieldCls} value={form.apiHost} onChange={(e) => setForm({ ...form, apiHost: e.target.value as (typeof EXOTEL_API_HOSTS)[number] })}>
                <option value="api.in.exotel.com">India (api.in.exotel.com)</option>
                <option value="api.exotel.com">Singapore (api.exotel.com)</option>
              </select>
            )}
            <p className="text-xs text-muted-foreground">The {kind === "twilio" ? "auth token" : "API token"} is checked with the provider, then stored encrypted. It is never shown again.</p>
            <div className="flex gap-2">
              <Button type="submit" disabled={m.connect.isPending}>{m.connect.isPending ? "Checking…" : "Connect"}</Button>
              {p.connected && <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
          </form>
        )}
        {paths && (
          <div className="surface-sunken space-y-3 p-4" data-testid="call-webhook-paths">
            <p className="font-semibold">Paste these into {kind === "twilio" ? "Twilio" : "Exotel"}. They are shown once.</p>
            <CopyRow label={kind === "twilio" ? "Voice URL (A call comes in · HTTP POST)" : "Connect applet → Dynamic URL (puts calls through)"} path={paths.voice} />
            <CopyRow label={kind === "twilio" ? "Status callback URL (HTTP POST)" : "StatusCallback / Passthru applet URL (end of the flow)"} path={paths.events} />
          </div>
        )}
      </div>
    </SectionCard>
  );
}

function SettingsCard({ p, canEdit }: { p: CallProviderDTO; canEdit: boolean }) {
  const { workspace } = useWorkspace();
  const m = useCallMutations(workspace.id);
  const [forwardTo, setForwardTo] = useState(p.forwardTo ?? "");
  const [ips, setIps] = useState(p.allowedIps ?? "");
  const save = (body: Parameters<typeof m.settings.mutate>[0], msg = "Saved") => m.settings.mutate(body, { onSuccess: () => toast.success(msg), onError: (err) => toast.error("Couldn't save", { description: errorMessage(err) }) });
  const toggles = [
    { key: "missedCallAlert", label: "Missed-call alerts", text: "Tell the lead's owner (or the team) about a missed or busy call, so someone calls back.", on: p.missedCallAlert },
    { key: "recordCalls", label: "Record calls we put through", text: "Twilio: record the conversation when the call is forwarded. In Exotel, turn recording on in the Connect applet.", on: p.recordCalls },
    { key: "aiEnabled", label: "AI call scoring", text: p.aiAudioSupported ? "Transcribe answered, recorded calls and score them: intent, qualified, summary, outcome and next step. Uses AI tokens (about 2,000 a minute)." : "Needs Gemini or OpenAI as the platform's AI provider (the current one can't hear audio).", on: p.aiEnabled, disabled: !p.aiAudioSupported && !p.aiEnabled },
    { key: "qualifyLeads", label: "Qualified calls qualify the lead", text: "A call the AI scores as qualified moves a New or Contacted lead to Qualified, which sends that stage to Meta / Google like any lead stage (your Conversions settings decide what is sent).", on: p.qualifyLeads },
  ] as const;
  return (
    <SectionCard rise title="Call handling" description="Where calls go, alerts and AI.">
      <div className="space-y-5">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save({ forwardTo }); }}>
          <label className="grid gap-1">
            <span className="text-xs font-semibold text-muted-foreground">Forward calls to</span>
            <Input disabled={!canEdit} value={forwardTo} onChange={(e) => setForwardTo(e.target.value)} placeholder="+91 98100 00000" className="w-60" />
          </label>
          {canEdit && <Button type="submit" variant="outline" disabled={m.settings.isPending}>Save</Button>}
          <p className="basis-full text-xs text-muted-foreground">Your business phone. The provider asks us where to put each call through (Twilio voice URL, Exotel Connect dynamic URL).</p>
        </form>
        <ul className="divide-y">
          {toggles.map((t) => (
            <li key={t.key} className="flex items-start justify-between gap-4 py-3">
              <div>
                <div className="font-semibold">{t.label}</div>
                <p className="text-[0.8125rem] text-muted-foreground">{t.text}</p>
              </div>
              <Switch aria-label={t.label} checked={t.on} disabled={!canEdit || ("disabled" in t && t.disabled) || m.settings.isPending} onCheckedChange={(v) => save({ [t.key]: v })} />
            </li>
          ))}
        </ul>
        {p.provider === "exotel" && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save({ allowedIps: ips }); }}>
            <label className="grid flex-1 gap-1">
              <span className="text-xs font-semibold text-muted-foreground">Only accept Exotel webhooks from these IPs (optional)</span>
              <Input disabled={!canEdit} value={ips} onChange={(e) => setIps(e.target.value)} placeholder="e.g. 203.0.113.0/24, 198.51.100.7" />
            </label>
            {canEdit && <Button type="submit" variant="outline">Save</Button>}
            <p className="basis-full text-xs text-muted-foreground">Exotel doesn&apos;t sign its webhooks, so every call is also confirmed with Exotel&apos;s Call Details API before it is believed.</p>
          </form>
        )}
      </div>
    </SectionCard>
  );
}

function NumbersCard({ canEdit }: { canEdit: boolean }) {
  const { workspace } = useWorkspace();
  const numbers = useCallNumbers(workspace.id);
  const sites = useSiteProperties(workspace.id);
  const campaigns = useCampaigns(workspace.id, {});
  const m = useCallMutations(workspace.id);
  const blank = { number: "", label: "", kind: "source" as "source" | "pool", platform: "" as Platform | "", campaignId: "", utmSource: "", utmCampaign: "", propertyId: "" };
  const [form, setForm] = useState(blank);
  const add = () =>
    m.addNumber.mutate(
      { number: form.number, label: form.label, kind: form.kind, platform: form.platform || null, campaignId: form.campaignId || null, utmSource: form.utmSource, utmCampaign: form.utmCampaign, propertyId: form.propertyId || null },
      { onSuccess: () => { toast.success("Tracking number added"); setForm(blank); }, onError: (err) => toast.error("Couldn't add the number", { description: errorMessage(err) }) },
    );
  const site = sites.data?.find((s) => s.id === form.propertyId);
  return (
    <SectionCard rise flush title="Tracking numbers" description="Virtual numbers from your provider. Give each one a source, or put it in a website pool for dynamic number insertion (DNI).">
      {numbers.isError ? (
        <ErrorState message="Couldn't load numbers." onRetry={() => numbers.refetch()} />
      ) : !numbers.data ? (
        <LoadingState variant="table" rows={3} />
      ) : numbers.data.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-muted-foreground">No tracking numbers yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="soft-table w-full text-sm">
            <thead><tr><th className="pl-5!">Number</th><th>Source</th><th className="text-right">Calls (30 days)</th><th className="pr-5!" /></tr></thead>
            <tbody>
              {numbers.data.map((n: CallTrackingNumberDTO) => (
                <tr key={n.id}>
                  <td className="pl-5!"><div className="font-semibold">{n.number}</div>{n.label && <div className="text-xs text-muted-foreground">{n.label}</div>}</td>
                  <td className="text-muted-foreground">
                    {n.kind === "pool"
                      ? `DNI pool · ${n.propertyName ?? "website"}${n.utmSource ? ` · ${n.utmSource}` : ""}`
                      : [n.platform ? PLATFORM_INFO[n.platform].name : null, n.campaignName, n.utmSource, n.utmCampaign].filter(Boolean).join(" · ") || "Any"}
                  </td>
                  <td className="text-right tabular-nums">{n.calls30d}</td>
                  <td className="pr-5! text-right">{canEdit && <Button size="icon-sm" variant="ghost" aria-label={`Remove ${n.number}`} onClick={() => m.removeNumber.mutate(n.id, { onSuccess: () => toast.success("Number removed") })}><Trash2 /></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && (
        <form className="grid gap-3 border-t px-5 py-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Input required placeholder="Tracking number, e.g. +91 80 4000 2222" aria-label="Tracking number" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} />
          <Input placeholder="Label (e.g. Google search ads)" aria-label="Label" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
          <select aria-label="Use" className={fieldCls} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "source" | "pool" })}>
            <option value="source">One source (static number in an ad, listing or offline)</option>
            <option value="pool">Website pool (DNI: swapped per visitor)</option>
          </select>
          {form.kind === "source" ? (
            <>
              <select aria-label="Ad platform" className={fieldCls} value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value as Platform | "" })}>
                <option value="">Any platform</option>
                {(["GOOGLE", "META", "MICROSOFT", "LINKEDIN"] as const).map((pl) => <option key={pl} value={pl}>{PLATFORM_INFO[pl].name}</option>)}
              </select>
              <select aria-label="Campaign" className={fieldCls} value={form.campaignId} onChange={(e) => setForm({ ...form, campaignId: e.target.value })}>
                <option value="">No campaign</option>
                {campaigns.data?.campaigns.filter((c) => !form.platform || c.platform === form.platform).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <Input placeholder="UTM source (optional)" aria-label="UTM source" value={form.utmSource} onChange={(e) => setForm({ ...form, utmSource: e.target.value })} />
            </>
          ) : (
            <>
              <select required aria-label="Website" className={fieldCls} value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value })}>
                <option value="">Pick a website</option>
                {sites.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <Input placeholder="Only for this utm_source / channel (optional)" aria-label="Pool source" value={form.utmSource} onChange={(e) => setForm({ ...form, utmSource: e.target.value })} />
              <Input placeholder="Only when utm_campaign contains (optional)" aria-label="Pool campaign" value={form.utmCampaign} onChange={(e) => setForm({ ...form, utmCampaign: e.target.value })} />
            </>
          )}
          {form.kind === "pool" && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              The site tracker swaps the site&apos;s main number for a pool number on each visit (kept for that visit), and a call within an hour goes back to the visit and its ad click (gclid / fbclid).
              Set the main number to replace under{" "}
              <Link className="underline" href={`/w/${workspace.id}/site`}>Site analytics</Link> → {site?.name ?? "your site"} → Calls. Add as many pool numbers as visitors on the site at the same time.
            </p>
          )}
          <div className="sm:col-span-2"><Button type="submit" disabled={m.addNumber.isPending}>Add number</Button></div>
        </form>
      )}
    </SectionCard>
  );
}

export function CallsIntro() {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Bot className="size-3.5" aria-hidden />AI scores are suggestions. Check the summary before acting on them.</p>
  );
}
