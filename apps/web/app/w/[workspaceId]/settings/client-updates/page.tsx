"use client";

import {
  CLIENT_MILESTONES,
  CLIENT_UPDATE_LANGUAGES,
  CLIENT_UPDATE_TEMPLATE,
  CLIENT_UPDATE_TEMPLATE_PARAMS,
  MAX_CLIENT_CONTACTS,
  unknownNumbers,
  type ClientContact,
  type ClientUpdateDTO,
  type ClientUpdatePreviewDTO,
  type ClientUpdateSettingsDTO,
  type ClientUpdateSettingsInput,
  type WorkspaceGoalsDTO,
  type WorkspaceGoalsInput,
} from "@ashniva/shared";
import { AlertTriangle, Mail, MessageCircle, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { GoalProgressList } from "@/components/client-updates/goal-progress";
import { FormField } from "@/components/form-field";
import { NoAccess } from "@/components/settings/no-access";
import { SettingsCard } from "@/components/settings/settings-card";
import { UpgradeCard } from "@/components/settings/upgrade-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useClientUpdateSettings, useClientUpdates, useRefreshClientUpdates, useWorkspaceGoals } from "@/lib/client-updates-queries";
import { dateTime } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TIMES = Array.from({ length: 24 * 4 }, (_, i) => ({ hour: Math.floor(i / 4), minute: (i % 4) * 15 }));
const timeLabel = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

/** Settings → Client updates: what the client hears, when and how, the review queue and the history. */
export default function ClientUpdatesPage() {
  const { workspace, can } = useWorkspace();
  const allowed = can("campaigns:edit");
  const settings = useClientUpdateSettings(workspace.id, allowed);
  const history = useClientUpdates(workspace.id, allowed);
  const goals = useWorkspaceGoals(workspace.id);

  if (!allowed) return <NoAccess what="client updates" />;
  if (settings.isError) return <ErrorState message={settings.error.message} onRetry={() => settings.refetch()} />;
  if (!settings.data || !goals.data) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading" className="space-y-4">
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }
  if (!settings.data.planAllowed) {
    return (
      <div className="space-y-6">
        <UpgradeCard feature="scheduled_reports" workspaceId={workspace.id} description="Send your client a short weekly, fortnightly or monthly update by email and WhatsApp, written from the real numbers, plus alerts for big moments." />
        <GoalsCard workspaceId={workspace.id} data={goals.data} />
      </div>
    );
  }
  const pending = (history.data ?? []).filter((u) => u.status === "pending_review");
  return (
    <div className="space-y-6">
      {pending.map((u) => (
        <ReviewCard key={u.id} workspaceId={workspace.id} update={u} contacts={settings.data.contacts} />
      ))}
      <SettingsForm workspaceId={workspace.id} data={settings.data} />
      <GoalsCard workspaceId={workspace.id} data={goals.data} />
      <PreviewCard workspaceId={workspace.id} data={settings.data} />
      <HistoryCard updates={(history.data ?? []).filter((u) => u.status !== "pending_review")} loading={history.isLoading} />
    </div>
  );
}

// ───────── Review queue ─────────

function ReviewCard({ workspaceId, update, contacts }: { workspaceId: string; update: ClientUpdateDTO; contacts: ClientContact[] }) {
  const refresh = useRefreshClientUpdates(workspaceId);
  const [subject, setSubject] = useState(update.subject);
  const [text, setText] = useState(update.text);
  const [busy, setBusy] = useState<"send" | "discard" | null>(null);
  // Numbers the edited text has that the fact sheet doesn't: a warning, not a block.
  const unknown = update.facts ? unknownNumbers(text, update.facts) : [];

  async function run(kind: "send" | "discard") {
    setBusy(kind);
    try {
      if (kind === "send") {
        const done = await api<ClientUpdateDTO>(`/workspaces/${workspaceId}/client-updates/${update.id}/approve`, { method: "POST", body: { text, subject } });
        if (done.status === "sent") toast.success("Update sent to your client");
        else toast.error(done.error ?? "Some messages couldn't be sent. See the history below.");
      } else {
        await api(`/workspaces/${workspaceId}/client-updates/${update.id}/discard`, { method: "POST", body: {} });
        toast.success("Update discarded");
      }
      await refresh();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsCard
      title="Waiting for your review"
      description={
        <>
          Summary of {update.periodStart} to {update.periodEnd}, written {update.source === "AI" ? "by AI from the numbers below" : "from the template"}. Edit it if you like, then send it to {contacts.length} {contacts.length === 1 ? "contact" : "contacts"}.
        </>
      }
      className="border-primary/40"
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={() => run("discard")} loading={busy === "discard"} disabled={!!busy}>
            Discard
          </Button>
          <Button size="sm" onClick={() => run("send")} loading={busy === "send"} disabled={!!busy || text.trim().length < 10}>
            <Send /> Send to client
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField id={`subject-${update.id}`} label="Email subject">
          <Input id={`subject-${update.id}`} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
        </FormField>
        <FormField id={`text-${update.id}`} label="Update" hint="Three paragraphs: what happened, why, and what you'll do next. A blank line separates them.">
          <Textarea id={`text-${update.id}`} value={text} rows={9} maxLength={4000} onChange={(e) => setText(e.target.value)} />
        </FormField>
        {unknown.length > 0 && (
          <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[0.8125rem] text-warning" role="status">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            These numbers aren&apos;t in this period&apos;s data: {unknown.join(", ")}. Check them before sending.
          </p>
        )}
        <div className="rounded-lg bg-sunken px-3 py-2 text-[0.8125rem]">
          <span className="font-semibold">WhatsApp line: </span>
          <span className="text-muted-foreground">{update.shortText}</span>
        </div>
        {update.facts && <FactsStrip facts={update.facts} />}
      </div>
    </SettingsCard>
  );
}

function FactsStrip({ facts }: { facts: NonNullable<ClientUpdateDTO["facts"]> }) {
  const m = facts.metrics;
  const cells: [string, { display: string; changePct: number | null }][] = [
    ["Spend", m.spend],
    ["Leads", m.leads],
    ["Cost per lead", m.costPerLead],
    ["ROAS", m.roas],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4">
      {cells.map(([label, v]) => (
        <div key={label} className="bg-card px-3 py-2">
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 text-sm font-bold tabular-nums">
            {v.display}
            {v.changePct != null && <span className="ml-1.5 text-xs font-medium text-muted-foreground">{v.changePct > 0 ? "▲" : v.changePct < 0 ? "▼" : ""} {Math.abs(v.changePct)}%</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// ───────── Settings ─────────

const toInput = (d: ClientUpdateSettingsDTO): ClientUpdateSettingsInput => ({
  enabled: d.enabled,
  frequency: d.frequency,
  dayOfWeek: d.dayOfWeek,
  dayOfMonth: d.dayOfMonth,
  hour: d.hour,
  minute: d.minute,
  language: d.language,
  reviewMode: d.reviewMode,
  channels: d.channels,
  contacts: d.contacts,
  whatsappAccountId: d.whatsappAccountId,
  whatsappTemplate: d.whatsappTemplate,
  whatsappLanguage: d.whatsappLanguage,
  attachReportId: d.attachReportId,
  milestones: d.milestones,
});

function SettingsForm({ workspaceId, data }: { workspaceId: string; data: ClientUpdateSettingsDTO }) {
  const refresh = useRefreshClientUpdates(workspaceId);
  const [s, setS] = useState<ClientUpdateSettingsInput>(() => toInput(data));
  const [base, setBase] = useState(data);
  const [saving, setSaving] = useState(false);
  if (base !== data) {
    setBase(data);
    setS(toInput(data));
  }
  const set = <K extends keyof ClientUpdateSettingsInput>(k: K, v: ClientUpdateSettingsInput[K]) => setS((p) => ({ ...p, [k]: v }));
  const toggle = <T extends string>(list: T[], v: T, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));
  const setContact = (i: number, patch: Partial<ClientContact>) => set("contacts", s.contacts.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const wantsWhatsApp = s.channels.includes("whatsapp");

  async function save() {
    setSaving(true);
    try {
      const contacts = s.contacts.map((c) => ({ name: c.name.trim(), email: c.email?.trim() || null, whatsapp: c.whatsapp?.trim() || null }));
      await api(`/workspaces/${workspaceId}/client-updates/settings`, { method: "PUT", body: { ...s, contacts } });
      await refresh();
      toast.success("Client updates saved");
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsCard
      title="Client updates"
      description="A short update for your client: what happened, why, and what you'll do next. Numbers are worked out by the app; AI only writes the words, and any number it makes up is caught and replaced by a plain template."
      footer={
        <Button size="sm" onClick={save} loading={saving}>
          Save client updates
        </Button>
      }
    >
      <div className="space-y-7">
        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-sm font-semibold">Send updates on a schedule</span>
            <span className="block text-[0.8125rem] text-muted-foreground">
              {data.enabled && data.nextRunAt ? `Next one: ${dateTime(data.nextRunAt)} (${data.timezone})` : `Times are in the workspace time zone, ${data.timezone}.`}
            </span>
          </span>
          <Switch checked={s.enabled} onCheckedChange={(v) => set("enabled", v)} aria-label="Send updates on a schedule" />
        </label>

        <Section title="Contacts" hint={`Up to ${MAX_CLIENT_CONTACTS}. Each needs an email, a WhatsApp number or both.`}>
          <div className="space-y-2.5">
            {s.contacts.map((c, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.3fr_1fr_auto]">
                <Input aria-label={`Contact ${i + 1} name`} placeholder="Name" value={c.name} maxLength={80} onChange={(e) => setContact(i, { name: e.target.value })} />
                <Input aria-label={`Contact ${i + 1} email`} type="email" placeholder="Email" value={c.email ?? ""} onChange={(e) => setContact(i, { email: e.target.value || null })} />
                <Input aria-label={`Contact ${i + 1} WhatsApp`} placeholder="WhatsApp, e.g. +91 98765 43210" value={c.whatsapp ? (/^\d+$/.test(c.whatsapp) ? `+${c.whatsapp}` : c.whatsapp) : ""} onChange={(e) => setContact(i, { whatsapp: e.target.value || null })} />
                <Button size="icon" variant="ghost" aria-label={`Remove contact ${i + 1}`} onClick={() => set("contacts", s.contacts.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={s.contacts.length >= MAX_CLIENT_CONTACTS} onClick={() => set("contacts", [...s.contacts, { name: "", email: null, whatsapp: null }])}>
                <Plus /> Add a contact
              </Button>
              {s.contacts.length === 0 && data.suggestedEmails.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => set("contacts", data.suggestedEmails.slice(0, MAX_CLIENT_CONTACTS).map((email) => ({ name: email.split("@")[0]!, email, whatsapp: null })))}>
                  Use the website weekly email list ({data.suggestedEmails.length})
                </Button>
              )}
            </div>
          </div>
        </Section>

        <Section title="Channels">
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2.5 text-sm">
              <Checkbox checked={s.channels.includes("email")} onCheckedChange={(v) => set("channels", toggle(s.channels, "email", v === true))} />
              <Mail className="size-4 text-muted-foreground" aria-hidden /> Email
            </label>
            <label className="flex items-center gap-2.5 text-sm">
              <Checkbox checked={wantsWhatsApp} onCheckedChange={(v) => set("channels", toggle(s.channels, "whatsapp", v === true))} />
              <MessageCircle className="size-4 text-muted-foreground" aria-hidden /> WhatsApp
            </label>
          </div>
          {s.channels.includes("email") && (
            <FormField id="cu-report" label="Attach a PDF report (optional)" hint="The report's PDF for the same period goes with the email." className="mt-4 max-w-sm">
              <Select value={s.attachReportId ?? "none"} onValueChange={(v) => set("attachReportId", v === "none" ? null : v)}>
                <SelectTrigger id="cu-report" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No attachment</SelectItem>
                  {data.reports.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}
          {wantsWhatsApp && <WhatsAppSetup data={data} s={s} set={set} />}
          <p className="mt-3 text-xs text-muted-foreground">
            Link in every update:{" "}
            {data.link ? (
              <span className="font-medium text-foreground">
                {data.link} ({data.linkSource === "portal" ? "your client portal" : data.linkSource === "report" ? "a shared report" : "a website share link"})
              </span>
            ) : (
              <span className="text-warning">none yet. Turn on the client portal, share a report or share a website; WhatsApp updates need a link.</span>
            )}
          </p>
        </Section>

        <Section title="Schedule and language">
          <div className="space-y-4">
            <Segmented role="group" aria-label="How often">
              {(["weekly", "fortnightly", "monthly"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={s.frequency === f} onClick={() => set("frequency", f)} className={segmentedItemClass}>
                  {f === "weekly" ? "Weekly" : f === "fortnightly" ? "Every 2 weeks" : "Monthly"}
                </button>
              ))}
            </Segmented>
            <div className="grid gap-4 sm:grid-cols-3">
              {s.frequency === "monthly" ? (
                <FormField id="cu-dom" label="Day of the month" hint="Covers the previous calendar month.">
                  <Select value={String(s.dayOfMonth)} onValueChange={(v) => set("dayOfMonth", Number(v))}>
                    <SelectTrigger id="cu-dom" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                        <SelectItem key={d} value={String(d)}>
                          {d}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              ) : (
                <FormField id="cu-dow" label="Day" hint={s.frequency === "weekly" ? "Covers the last 7 days." : "Covers the last 14 days."}>
                  <Select value={String(s.dayOfWeek)} onValueChange={(v) => set("dayOfWeek", Number(v))}>
                    <SelectTrigger id="cu-dow" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DAYS.map((d, i) => (
                        <SelectItem key={d} value={String(i)}>
                          {d}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              )}
              <FormField id="cu-time" label="Time">
                <Select value={timeLabel(s.hour, s.minute)} onValueChange={(v) => setS((p) => ({ ...p, hour: Number(v.slice(0, 2)), minute: Number(v.slice(3)) as 0 | 15 | 30 | 45 }))}>
                  <SelectTrigger id="cu-time" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMES.map((t) => (
                      <SelectItem key={timeLabel(t.hour, t.minute)} value={timeLabel(t.hour, t.minute)}>
                        {timeLabel(t.hour, t.minute)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="cu-lang" label="Language">
                <Select value={s.language} onValueChange={(v) => set("language", v as ClientUpdateSettingsInput["language"])}>
                  <SelectTrigger id="cu-lang" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CLIENT_UPDATE_LANGUAGES.map((l) => (
                      <SelectItem key={l.key} value={l.key}>
                        {l.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Before it goes out">
              {(
                [
                  ["review", "Review first", "It waits here for you to edit and send. Your team gets a notification."],
                  ["auto", "Send automatically", "It goes to the client as soon as it is written."],
                ] as const
              ).map(([key, title, hint]) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={s.reviewMode === key}
                  onClick={() => set("reviewMode", key)}
                  className={cn("rounded-xl border px-4 py-3 text-left transition-colors", s.reviewMode === key ? "border-primary bg-primary-soft/50" : "border-border hover:bg-muted")}
                >
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </button>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Milestone alerts" hint="Sent right away (no review), each event once, at most 3 a day and 2 hours apart, between 9:00 and 21:00.">
          <div className="grid gap-3 sm:grid-cols-2">
            {CLIENT_MILESTONES.map((m) => (
              <label key={m.key} className="flex items-start gap-2.5 text-sm">
                <Checkbox className="mt-0.5" checked={s.milestones.includes(m.key)} onCheckedChange={(v) => set("milestones", toggle(s.milestones, m.key, v === true))} />
                <span>
                  <span className="block font-medium">{m.label}</span>
                  <span className="block text-xs text-muted-foreground">{m.description}</span>
                </span>
              </label>
            ))}
          </div>
        </Section>
      </div>
    </SettingsCard>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border pt-5 first:border-t-0 first:pt-0">
      <h3 className="text-[13px] font-bold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function WhatsAppSetup({ data, s, set }: { data: ClientUpdateSettingsDTO; s: ClientUpdateSettingsInput; set: <K extends keyof ClientUpdateSettingsInput>(k: K, v: ClientUpdateSettingsInput[K]) => void }) {
  return (
    <div className="mt-4 space-y-4 rounded-xl border border-border p-4">
      {data.whatsappNumbers.length === 0 ? (
        <p className="text-[0.8125rem] text-warning">No WhatsApp number is connected. Add one under Leads → Routing → WhatsApp Business numbers.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id="cu-wa-number" label="Send from">
            <Select value={s.whatsappAccountId ?? "default"} onValueChange={(v) => set("whatsappAccountId", v === "default" ? null : v)}>
              <SelectTrigger id="cu-wa-number" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">Default number</SelectItem>
                {data.whatsappNumbers.map((n) => (
                  <SelectItem key={n.id} value={n.id}>
                    {n.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="cu-wa-template" label="Template name">
            <Input id="cu-wa-template" className="font-mono" placeholder={CLIENT_UPDATE_TEMPLATE.name} value={s.whatsappTemplate ?? ""} onChange={(e) => set("whatsappTemplate", e.target.value.trim() || null)} />
          </FormField>
          <FormField id="cu-wa-lang" label="Template language">
            <Input id="cu-wa-lang" className="font-mono" placeholder={s.language === "hi" ? "hi" : "en"} value={s.whatsappLanguage ?? ""} onChange={(e) => set("whatsappLanguage", e.target.value.trim() || null)} />
          </FormField>
        </div>
      )}
      <details className="text-[0.8125rem]">
        <summary className="cursor-pointer font-semibold">The template to create in WhatsApp Manager</summary>
        <div className="mt-2 space-y-2 text-muted-foreground">
          <p>
            Category <b>Utility</b>, name <code className="font-mono">{CLIENT_UPDATE_TEMPLATE.name}</code>. Body (English, <code>en</code>):
          </p>
          <pre className="whitespace-pre-wrap rounded-lg bg-sunken p-3 font-mono text-xs text-foreground">{CLIENT_UPDATE_TEMPLATE.bodies.en}</pre>
          <p>
            Hindi (<code>hi</code>), optional:
          </p>
          <pre className="whitespace-pre-wrap rounded-lg bg-sunken p-3 font-mono text-xs text-foreground">{CLIENT_UPDATE_TEMPLATE.bodies.hi}</pre>
          <p>{CLIENT_UPDATE_TEMPLATE_PARAMS.map((p, i) => `{{${i + 1}}} ${p}`).join(" · ")}</p>
        </div>
      </details>
    </div>
  );
}

// ───────── Goals ─────────

const GOAL_FIELDS: { key: keyof WorkspaceGoalsInput; label: string; hint: string; money?: boolean }[] = [
  { key: "leads", label: "Leads", hint: "Leads to get this month" },
  { key: "cpl", label: "Cost per lead", hint: "Highest that still counts as on goal", money: true },
  { key: "roas", label: "ROAS", hint: "Lowest return on ad spend, e.g. 3" },
  { key: "revenue", label: "Revenue", hint: "Sales value from ads", money: true },
  { key: "spend", label: "Spend budget", hint: "Pacing and the 80% alert", money: true },
];

function GoalsCard({ workspaceId, data }: { workspaceId: string; data: WorkspaceGoalsDTO }) {
  const { workspace, can } = useWorkspace();
  const refresh = useRefreshClientUpdates(workspaceId);
  const fromGoals = (g: WorkspaceGoalsInput) => Object.fromEntries(GOAL_FIELDS.map((f) => [f.key, g[f.key] == null ? "" : String(g[f.key])])) as Record<keyof WorkspaceGoalsInput, string>;
  const [values, setValues] = useState(() => fromGoals(data.goals));
  const [base, setBase] = useState(data);
  const [saving, setSaving] = useState(false);
  if (base !== data) {
    setBase(data);
    setValues(fromGoals(data.goals));
  }
  const editable = can("campaigns:edit");

  async function save() {
    setSaving(true);
    try {
      const body = Object.fromEntries(GOAL_FIELDS.map((f) => [f.key, values[f.key].trim() === "" ? null : Number(values[f.key])]));
      await api(`/workspaces/${workspaceId}/goals`, { method: "PUT", body });
      await refresh();
      toast.success("Goals saved");
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsCard
      title="Monthly goals"
      description={`Shown as progress in client updates and the client portal. Money in ${workspace.currency}.${data.setFor && data.setFor !== data.month ? ` Carried over from ${data.setFor}.` : ""} Leave a goal empty to skip it.`}
      footer={
        editable ? (
          <Button size="sm" onClick={save} loading={saving}>
            Save goals
          </Button>
        ) : undefined
      }
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {GOAL_FIELDS.map((f) => (
            <FormField key={f.key} id={`goal-${f.key}`} label={f.label} hint={f.hint}>
              <Input id={`goal-${f.key}`} inputMode="decimal" type="number" min={0} step={f.key === "leads" ? 1 : "any"} disabled={!editable} value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
            </FormField>
          ))}
        </div>
        <div>{data.progress ? <GoalProgressList progress={data.progress} /> : <p className="text-sm text-muted-foreground">Set a goal to see how this month is going.</p>}</div>
      </div>
    </SettingsCard>
  );
}

// ───────── Preview and test ─────────

function PreviewCard({ workspaceId, data }: { workspaceId: string; data: ClientUpdateSettingsDTO }) {
  const refresh = useRefreshClientUpdates(workspaceId);
  const [preview, setPreview] = useState<ClientUpdatePreviewDTO | null>(null);
  const [busy, setBusy] = useState<"preview" | "test" | "generate" | null>(null);
  const [testPhone, setTestPhone] = useState("");

  async function run(kind: "preview" | "test" | "generate") {
    setBusy(kind);
    try {
      if (kind === "preview") setPreview(await api<ClientUpdatePreviewDTO>(`/workspaces/${workspaceId}/client-updates/preview`, { method: "POST", body: {} }));
      else if (kind === "test") {
        const done = await api<ClientUpdateDTO>(`/workspaces/${workspaceId}/client-updates/test`, { method: "POST", body: { whatsapp: testPhone.trim() || null } });
        if (done.status === "sent") toast.success("Test sent to you");
        else toast.error(done.error ?? "The test couldn't be sent");
        await refresh();
      } else {
        await api(`/workspaces/${workspaceId}/client-updates/generate`, { method: "POST", body: {} });
        await refresh();
        toast.success("Written. Review it at the top of this page.");
      }
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsCard
      title="Preview and test"
      description={`See the update for the last ${data.frequency === "monthly" ? "calendar month" : data.frequency === "fortnightly" ? "14 days" : "7 days"} with the saved settings. ${data.aiAvailable ? "AI writes it (uses AI tokens)." : "AI isn't available, so the template text is used."}`}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={() => run("generate")} loading={busy === "generate"} disabled={!!busy}>
            Write one now for review
          </Button>
          <Button size="sm" variant="outline" onClick={() => run("test")} loading={busy === "test"} disabled={!!busy}>
            <Send /> Send a test to me
          </Button>
          <Button size="sm" onClick={() => run("preview")} loading={busy === "preview"} disabled={!!busy}>
            <Sparkles /> Preview
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {data.channels.includes("whatsapp") && (
          <FormField id="cu-test-phone" label="Test WhatsApp number (optional)" hint="The email test goes to your own address." className="max-w-xs">
            <Input id="cu-test-phone" placeholder="+91 98765 43210" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} />
          </FormField>
        )}
        {preview && (
          <div className="space-y-3 rounded-xl border border-border p-4 animate-rise">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={preview.source === "AI" ? "violet" : "secondary"}>{preview.source === "AI" ? "Written by AI" : "Template"}</Badge>
              <span className="text-sm font-semibold">{preview.subject}</span>
            </div>
            {preview.fallbackReason && <p className="text-xs text-muted-foreground">{preview.fallbackReason}</p>}
            <div className="space-y-2 whitespace-pre-line text-sm leading-relaxed">{preview.text}</div>
            <div className="rounded-lg bg-sunken px-3 py-2 text-[0.8125rem]">
              <span className="font-semibold">WhatsApp line: </span>
              <span className="text-muted-foreground">{preview.shortText}</span>
            </div>
            <FactsStrip facts={preview.facts} />
          </div>
        )}
      </div>
    </SettingsCard>
  );
}

// ───────── History ─────────

const STATUS: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "secondary" | "info" }> = {
  sent: { label: "Sent", variant: "success" },
  partial: { label: "Partly sent", variant: "warning" },
  failed: { label: "Failed", variant: "destructive" },
  discarded: { label: "Discarded", variant: "secondary" },
  sending: { label: "Sending", variant: "info" },
};
const DELIVERY: Record<string, string> = { sent: "Sent", delivered: "Delivered", read: "Read", failed: "Failed" };

function HistoryCard({ updates, loading }: { updates: ClientUpdateDTO[]; loading: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <SettingsCard title="History" description="Every update, alert and test, with what happened to each message. WhatsApp ticks update as Meta reports them.">
      {loading ? (
        <Skeleton className="h-24 rounded-lg" />
      ) : updates.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing sent yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {updates.map((u) => (
            <li key={u.id} className="py-3 first:pt-0 last:pb-0">
              <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left" aria-expanded={open === u.id} onClick={() => setOpen(open === u.id ? null : u.id)}>
                <Badge variant={STATUS[u.status]?.variant ?? "secondary"}>{STATUS[u.status]?.label ?? u.status}</Badge>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{u.subject}</span>
                <span className="text-xs text-muted-foreground">
                  {u.kind === "milestone" ? "Alert" : u.kind === "test" ? "Test" : "Summary"} · {dateTime(u.sentAt ?? u.createdAt)}
                </span>
              </button>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {u.deliveries.map((d) => (
                  <span key={d.id} title={d.error ?? undefined} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", d.status === "failed" ? "border-destructive/40 text-destructive" : "border-border text-muted-foreground")}>
                    {d.channel === "email" ? <Mail className="size-3" aria-hidden /> : <MessageCircle className="size-3" aria-hidden />}
                    {d.contactName ?? d.recipient} · {DELIVERY[d.status] ?? d.status}
                  </span>
                ))}
              </div>
              {open === u.id && (
                <div className="mt-3 space-y-2 rounded-lg bg-sunken p-3 text-sm animate-rise">
                  <p className="whitespace-pre-line leading-relaxed">{u.text}</p>
                  {u.reviewedBy && <p className="text-xs text-muted-foreground">Reviewed by {u.reviewedBy}{u.source === "EDITED" ? " (edited)" : ""}</p>}
                  {u.error && <p className="text-xs text-muted-foreground">{u.error}</p>}
                  {u.deliveries.filter((d) => d.error).map((d) => (
                    <p key={d.id} className="text-xs text-destructive">
                      {d.recipient}: {d.error}
                    </p>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
