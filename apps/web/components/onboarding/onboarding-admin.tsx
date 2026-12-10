"use client";

import {
  CURRENCIES,
  DEFAULT_REQUIRED_STEPS,
  ONBOARDING_PLATFORMS,
  ONBOARDING_STEPS,
  PLATFORM_INFO,
  onboardingStepLabel,
  whatsappShareUrl,
  type OnboardingAccessEntry,
  type OnboardingClientDTO,
  type OnboardingClientDetailDTO,
  type OnboardingCreatedDTO,
  type OnboardingPlatform,
  type OnboardingSettingsDTO,
  type OnboardingStepKey,
  type OnboardingTemplateDTO,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Clock3, Copy, ExternalLink, Link2, Mail, MessageCircle, Plus, RefreshCw, Trash2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { toastError } from "@/lib/forms";
import { qk } from "@/lib/queries";
import { CURRENCY_LABELS, TIMEZONES } from "@/lib/timezones";
import { cn } from "@/lib/utils";

interface ListResponse {
  clients: OnboardingClientDTO[];
  templates: OnboardingTemplateDTO[];
  settings: OnboardingSettingsDTO;
}

const platformName = (p: OnboardingPlatform) => PLATFORM_INFO[p]?.name ?? p;

async function copy(text: string, what = "Copied") {
  if (await copyText(text)) toast.success(what);
  else toast.error("Couldn't copy here. Select the text and copy it yourself.");
}

function blockingText(c: OnboardingClientDTO) {
  if (c.completedAt) return "Complete";
  const client = c.progress.blocking.filter((b) => b.waitingOn === "client").map((b) => onboardingStepLabel(b.step));
  const agency = c.progress.blocking.filter((b) => b.waitingOn === "agency").map((b) => onboardingStepLabel(b.step));
  return [agency.length ? `You: ${agency.join(", ")}` : null, client.length ? `Client: ${client.join(", ")}` : null].filter(Boolean).join(" · ");
}

/** Agency view: every client's onboarding, templates and the agency's access-request details. */
export function OnboardingAdmin() {
  const { org } = useWorkspace();
  const key = ["onboarding-admin", org.id];
  const q = useQuery({ queryKey: key, queryFn: () => api<ListResponse>(`/orgs/${org.id}/onboarding`) });
  const [tab, setTab] = useState<"clients" | "templates" | "settings">("clients");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => q.refetch()} />;
  if (!q.data) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading" className="space-y-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }
  const d = q.data;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-muted p-1" role="tablist">
          {(["clients", "templates", "settings"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)} className={cn("rounded-lg px-3.5 py-1.5 text-sm font-semibold capitalize transition-colors", tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {t === "settings" ? "Access & terms" : t}
            </button>
          ))}
        </div>
        <Button onClick={() => setAdding(true)}>
          <UserPlus /> Add client
        </Button>
      </div>

      {tab === "clients" &&
        (d.clients.length === 0 ? (
          <EmptyState className="surface-card" icon={UserPlus} title="No clients onboarding yet" description="Add a client: we create their workspace and a checklist, and give you one branded link to send them." />
        ) : (
          <SectionCard flush rise>
            <ul className="divide-y divide-border/60">
              {d.clients.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => setOpenId(c.id)} className="grid w-full gap-2 px-5 py-4 text-left transition-colors hover:bg-muted/50 sm:grid-cols-[1.3fr_1fr_1.6fr] sm:items-center">
                    <div className="min-w-0">
                      <p className="truncate font-bold">{c.workspaceName}</p>
                      <p className="truncate text-xs text-muted-foreground">{c.contactName ?? c.contactEmail ?? "No contact yet"}</p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <Progress value={c.progress.pct} className="max-w-[140px]" aria-label={`${c.workspaceName} progress`} />
                      <span className="text-xs font-semibold text-muted-foreground">
                        {c.progress.done}/{c.progress.total}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {c.completedAt ? <Badge variant="success">Complete</Badge> : c.link.revoked ? <Badge variant="destructive">Link revoked</Badge> : c.link.expired ? <Badge variant="warning">Link expired</Badge> : null}
                      <span className="text-muted-foreground">{c.completedAt ? `on ${new Date(c.completedAt).toLocaleDateString("en-IN")}` : blockingText(c)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </SectionCard>
        ))}
      {tab === "templates" && <TemplatesCard orgId={org.id} templates={d.templates} queryKey={key} />}
      {tab === "settings" && <SettingsForm orgId={org.id} settings={d.settings} queryKey={key} />}

      <AddClientDialog open={adding} onOpenChange={setAdding} orgId={org.id} templates={d.templates} queryKey={key} />
      <ClientSheet orgId={org.id} id={openId} onClose={() => setOpenId(null)} listKey={key} />
    </div>
  );
}

function PlatformPicker({ value, onChange }: { value: OnboardingPlatform[]; onChange: (v: OnboardingPlatform[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {ONBOARDING_PLATFORMS.map((p) => {
        const on = value.includes(p);
        return (
          <button key={p} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== p) : [...value, p])} className={cn("rounded-full border px-3 py-1 text-xs font-semibold transition-colors", on ? "border-primary bg-primary-soft text-primary-ink" : "border-border text-muted-foreground hover:text-foreground")}>
            {platformName(p)}
          </button>
        );
      })}
    </div>
  );
}

function StepPicker({ value, onChange }: { value: OnboardingStepKey[]; onChange: (v: OnboardingStepKey[]) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {ONBOARDING_STEPS.filter((s) => s.key !== "terms").map((s) => (
        <label key={s.key} className="flex items-start gap-2 text-sm">
          <Checkbox className="mt-0.5" checked={value.includes(s.key)} onCheckedChange={(v) => onChange(v === true ? [...value, s.key] : value.filter((x) => x !== s.key))} />
          <span>
            <span className="font-semibold">{s.label}</span>
            <span className="block text-xs text-muted-foreground">{s.description}</span>
          </span>
        </label>
      ))}
      <p className="text-xs text-muted-foreground sm:col-span-2">Terms are asked automatically when you add terms under Access &amp; terms.</p>
    </div>
  );
}

function AddClientDialog({ open, onOpenChange, orgId, templates, queryKey }: { open: boolean; onOpenChange: (v: boolean) => void; orgId: string; templates: OnboardingTemplateDTO[]; queryKey: unknown[] }) {
  const queryClient = useQueryClient();
  const def = templates.find((t) => t.isDefault);
  const blank = { name: "", website: "", contactName: "", contactEmail: "", contactPhone: "", currency: "INR", timezone: "Asia/Kolkata", templateId: def?.id ?? "", sendEmail: true };
  const [f, setF] = useState(blank);
  const [steps, setSteps] = useState<OnboardingStepKey[]>(def?.requiredSteps ?? DEFAULT_REQUIRED_STEPS);
  const [platforms, setPlatforms] = useState<OnboardingPlatform[]>(def?.platforms ?? ["META", "GOOGLE"]);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<OnboardingCreatedDTO | null>(null);
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  const pickTemplate = (id: string) => {
    set("templateId")(id);
    const t = templates.find((x) => x.id === id);
    if (t) {
      setSteps(t.requiredSteps);
      setPlatforms(t.platforms);
    }
  };
  const close = (v: boolean) => {
    onOpenChange(v);
    if (!v) {
      setCreated(null);
      setF(blank);
    }
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api<OnboardingCreatedDTO>(`/orgs/${orgId}/onboarding/clients`, {
        method: "POST",
        body: { ...f, templateId: f.templateId || null, sendEmail: f.sendEmail && Boolean(f.contactEmail), requiredSteps: steps, platforms },
      });
      setCreated(res);
      await Promise.all([queryClient.invalidateQueries({ queryKey }), queryClient.invalidateQueries({ queryKey: qk.me })]);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>{created.client.workspaceName} is ready</DialogTitle>
              <DialogDescription>{created.emailed ? `We emailed the link to ${created.client.contactEmail}. ` : ""}Send this link to your client; it works for 30 days and you can renew or revoke it any time.</DialogDescription>
            </DialogHeader>
            <ShareBox url={created.url} shareText={created.shareText} whatsappUrl={created.whatsappUrl} />
            <DialogFooter>
              <Button asChild variant="outline">
                <Link href={`/w/${created.client.workspaceId}/overview`}>Open workspace</Link>
              </Button>
              <Button onClick={() => close(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <DialogHeader>
              <DialogTitle>Add a client</DialogTitle>
              <DialogDescription>Creates the client&apos;s workspace and onboarding checklist, and a branded link for them.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="c-name" label="Client / brand name">
                <Input id="c-name" required minLength={2} value={f.name} onChange={(e) => set("name")(e.target.value)} />
              </FormField>
              <FormField id="c-web" label="Website (optional)">
                <Input id="c-web" value={f.website} onChange={(e) => set("website")(e.target.value)} placeholder="example.com" />
              </FormField>
              <FormField id="c-contact" label="Contact name">
                <Input id="c-contact" value={f.contactName} onChange={(e) => set("contactName")(e.target.value)} />
              </FormField>
              <FormField id="c-email" label="Contact email">
                <Input id="c-email" type="email" value={f.contactEmail} onChange={(e) => set("contactEmail")(e.target.value)} />
              </FormField>
              <FormField id="c-phone" label="WhatsApp number (optional)" hint="With country code, for the WhatsApp share link.">
                <Input id="c-phone" value={f.contactPhone} onChange={(e) => set("contactPhone")(e.target.value)} placeholder="+91 98765 43210" />
              </FormField>
              <FormField id="c-template" label="Template">
                <Select value={f.templateId || "none"} onValueChange={(v) => pickTemplate(v === "none" ? "" : v)}>
                  <SelectTrigger id="c-template" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No template (pick below)</SelectItem>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                        {t.isDefault ? " (default)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="c-currency" label="Currency">
                <Select value={f.currency} onValueChange={set("currency")}>
                  <SelectTrigger id="c-currency" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {CURRENCY_LABELS[c] ?? c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="c-tz" label="Time zone">
                <Select value={f.timezone} onValueChange={set("timezone")}>
                  <SelectTrigger id="c-tz" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEZONES.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>
            <div className="space-y-2">
              <p className="text-[13px] font-semibold">Required steps</p>
              <StepPicker value={steps} onChange={setSteps} />
            </div>
            <div className="space-y-2">
              <p className="text-[13px] font-semibold">Ad platforms to get access to</p>
              <PlatformPicker value={platforms} onChange={setPlatforms} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={f.sendEmail} onCheckedChange={(v) => set("sendEmail")(v === true)} disabled={!f.contactEmail} />
              Email the link to the contact now
            </label>
            <DialogFooter>
              <Button type="submit" loading={saving} disabled={steps.length === 0}>
                Create client
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ShareBox({ url, shareText, whatsappUrl }: { url: string; shareText: string; whatsappUrl?: string }) {
  return (
    <div className="space-y-3">
      <div className="surface-sunken flex items-center gap-2 rounded-xl p-2.5">
        <Link2 className="size-4 shrink-0 text-muted-foreground" />
        <code className="min-w-0 flex-1 truncate text-xs">{url}</code>
        <Button size="sm" variant="outline" onClick={() => void copy(url, "Link copied")}>
          <Copy /> Copy
        </Button>
      </div>
      <Textarea readOnly rows={3} value={shareText} aria-label="Message to send" className="text-sm" />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => void copy(shareText, "Message copied")}>
          <Copy /> Copy message
        </Button>
        {whatsappUrl && (
          <Button size="sm" variant="outline" asChild>
            <a href={whatsappUrl} target="_blank" rel="noreferrer">
              <MessageCircle /> Share on WhatsApp
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}

function accessLabel(e?: OnboardingAccessEntry) {
  const s = e?.status ?? "not_started";
  return (
    {
      not_started: "Not started",
      requested: "Request not sent",
      pending: "Request sent, waiting for the client",
      granted: "Access granted",
      attached: "Connected to this workspace",
      refused: "Declined",
      failed: "API request failed: client follows manual steps",
      manual_done: "Client says it's done: confirm",
    } as Record<string, string>
  )[s];
}

function ClientSheet({ orgId, id, onClose, listKey }: { orgId: string; id: string | null; onClose: () => void; listKey: unknown[] }) {
  const queryClient = useQueryClient();
  const key = ["onboarding-client", id];
  const q = useQuery({ queryKey: key, queryFn: () => api<OnboardingClientDetailDTO>(`/orgs/${orgId}/onboarding/clients/${id}`), enabled: Boolean(id) });
  const [busy, setBusy] = useState<string | null>(null);
  const base = `/orgs/${orgId}/onboarding/clients/${id}`;

  async function act(label: string, path: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown, done?: string) {
    setBusy(label);
    try {
      const next = await api<OnboardingClientDetailDTO>(`${base}${path}`, { method, body });
      queryClient.setQueryData(key, next);
      await queryClient.invalidateQueries({ queryKey: listKey });
      if (done) toast.success(done);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  const c = q.data;
  return (
    <Sheet open={Boolean(id)} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{c?.workspaceName ?? "Client"}</SheetTitle>
          <SheetDescription>{c ? `${c.progress.done} of ${c.progress.total} required steps done${c.lastClientSeenAt ? ` · client last opened the link ${new Date(c.lastClientSeenAt).toLocaleString("en-IN")}` : " · client hasn't opened the link yet"}` : "Loading…"}</SheetDescription>
        </SheetHeader>
        {!c ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
        ) : (
          <div className="space-y-6 px-4 pb-8">
            <section className="space-y-2.5">
              <h3 className="text-sm font-bold">Onboarding link</h3>
              {c.link.url ? (
                <ShareBox url={c.link.url} shareText={c.shareText} whatsappUrl={whatsappShareUrl(c.shareText, c.contactPhone)} />
              ) : (
                <p className="text-sm text-muted-foreground">{c.link.revoked ? "The link is revoked." : "The link expired."} Create a new one to share.</p>
              )}
              <div className="flex flex-wrap gap-2">
                {c.link.url && c.contactEmail && (
                  <Button size="sm" variant="outline" loading={busy === "send"} onClick={() => void act("send", "/send", "POST", { reminder: c.progress.done > 0 }, `Emailed ${c.contactEmail}`)}>
                    <Mail /> {c.progress.done > 0 ? "Send reminder" : "Email link"}
                  </Button>
                )}
                <Button size="sm" variant="outline" loading={busy === "renew"} onClick={() => void act("renew", "/link", "POST", undefined, "New link created; the old one no longer works")}>
                  <RefreshCw /> New link
                </Button>
                {c.link.url && (
                  <Button size="sm" variant="ghost" className="text-destructive" loading={busy === "revoke"} onClick={() => void act("revoke", "/link", "DELETE", undefined, "Link revoked")}>
                    Revoke link
                  </Button>
                )}
              </div>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  Automatic email reminders
                  <span className="block text-xs text-muted-foreground">
                    {c.remindersSent} sent{c.lastReminderAt ? `, last ${new Date(c.lastReminderAt).toLocaleDateString("en-IN")}` : ""}. Needs the contact&apos;s email.
                  </span>
                </span>
                <Switch checked={c.remindersEnabled} onCheckedChange={(v) => void act("rem", "", "PATCH", { remindersEnabled: v })} />
              </label>
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-bold">Steps</h3>
              <ul className="space-y-1.5">
                {c.steps.map((s) => (
                  <li key={s.key} className="surface-sunken flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      {s.status === "done" ? <CheckCircle2 className="size-4 text-success" /> : s.status === "waiting" ? <Clock3 className="size-4 text-warning" /> : <Circle className="size-4 text-muted-foreground" />}
                      <span className="font-semibold">{s.label}</span>
                      {!s.required && <span className="text-xs text-muted-foreground">optional</span>}
                      {s.note && <span className="truncate text-xs text-muted-foreground">· {s.note}</span>}
                    </span>
                    <span className="flex gap-1">
                      {s.status !== "done" && (
                        <Button size="sm" variant="ghost" onClick={() => void act(`s-${s.key}`, `/steps/${s.key}`, "PUT", { status: "done" }, `${s.label} marked done`)}>
                          Mark done
                        </Button>
                      )}
                      {s.status !== "todo" && (
                        <Button size="sm" variant="ghost" onClick={() => void act(`s-${s.key}`, `/steps/${s.key}`, "PUT", { status: "todo" })}>
                          Reopen
                        </Button>
                      )}
                      {s.status === "todo" && !s.required && (
                        <Button size="sm" variant="ghost" onClick={() => void act(`s-${s.key}`, `/steps/${s.key}`, "PUT", { status: "skipped" })}>
                          Skip
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            {c.platforms.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">Ad account access</h3>
                  <Button size="sm" variant="outline" loading={busy === "check"} onClick={() => void act("check", "/access/check", "POST", undefined, "Checked")}>
                    <RefreshCw /> Check now
                  </Button>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {c.platforms.map((p) => (
                    <li key={p} className="surface-sunken rounded-lg px-3 py-2">
                      <span className="font-semibold">{platformName(p)}</span>
                      {c.access[p]?.accountId && <code className="ml-2 text-xs">{c.access[p]!.accountId}</code>}
                      <span className="block text-xs text-muted-foreground">
                        {accessLabel(c.access[p])}
                        {c.access[p]?.error ? ` · ${c.access[p]!.error}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="space-y-1.5 text-sm">
              <h3 className="text-sm font-bold">What the client gave</h3>
              {c.business ? (
                <p>
                  {c.business.businessName}
                  {c.business.website ? ` · ${c.business.website}` : ""}
                  {c.business.city ? ` · ${c.business.city}` : ""}
                  {c.business.gstin ? ` · GSTIN ${c.business.gstin}` : ""}
                </p>
              ) : (
                <p className="text-muted-foreground">No business details yet.</p>
              )}
              {c.goals && (
                <p className="text-muted-foreground">
                  Goals: {[c.goals.monthlyBudget != null && `budget ${c.goals.monthlyBudget}`, c.goals.targetLeads != null && `${c.goals.targetLeads} leads`, c.goals.targetCpl != null && `CPL ${c.goals.targetCpl}`, c.goals.targetRoas != null && `ROAS ${c.goals.targetRoas}×`].filter(Boolean).join(" · ")}
                </p>
              )}
              {c.brand?.colors.length ? (
                <div className="flex items-center gap-1.5">
                  {c.brand.colors.map((col) => (
                    <span key={col} title={col} className="size-5 rounded-full border border-border" style={{ background: col }} />
                  ))}
                  {c.brand.fonts.length ? <span className="ml-2 text-xs text-muted-foreground">{c.brand.fonts.join(", ")}</span> : null}
                </div>
              ) : null}
              {c.files.length > 0 && (
                <ul className="flex flex-wrap gap-2 pt-1">
                  {c.files.map((f) => (
                    <li key={f.id}>
                      <a className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs font-semibold hover:text-primary" href={`/api/orgs/${orgId}/onboarding/clients/${c.id}/files/${f.id}`} target="_blank" rel="noreferrer">
                        {f.name} <ExternalLink className="size-3" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              {c.competitors.length > 0 && <p className="text-muted-foreground">Competitors: {c.competitors.map((x) => x.name).join(", ")}</p>}
              <p className="text-muted-foreground">Tracking: {c.tracking.lastEventAt ? `live on ${c.tracking.domain}` : c.tracking.domain ? `waiting for the first visit on ${c.tracking.domain}` : "no website yet"}</p>
              {c.terms.acceptedAt && (
                <p className="text-muted-foreground">
                  Terms accepted by {c.terms.acceptedBy} on {new Date(c.terms.acceptedAt).toLocaleDateString("en-IN")}
                </p>
              )}
            </section>

            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href={`/w/${c.workspaceId}/overview`}>Open workspace</Link>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                onClick={async () => {
                  if (!window.confirm("Remove this onboarding checklist? The workspace and everything the client gave stay; the link stops working.")) return;
                  try {
                    await api(base, { method: "DELETE" });
                    await queryClient.invalidateQueries({ queryKey: listKey });
                    onClose();
                  } catch (err) {
                    toastError(err);
                  }
                }}
              >
                <Trash2 /> Remove checklist
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function TemplatesCard({ orgId, templates, queryKey }: { orgId: string; templates: OnboardingTemplateDTO[]; queryKey: unknown[] }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<OnboardingTemplateDTO | "new" | null>(null);
  const [name, setName] = useState("");
  const [steps, setSteps] = useState<OnboardingStepKey[]>(DEFAULT_REQUIRED_STEPS);
  const [platforms, setPlatforms] = useState<OnboardingPlatform[]>(["META", "GOOGLE"]);
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const start = (t: OnboardingTemplateDTO | "new") => {
    setEditing(t);
    setName(t === "new" ? "" : t.name);
    setSteps(t === "new" ? DEFAULT_REQUIRED_STEPS : t.requiredSteps);
    setPlatforms(t === "new" ? ["META", "GOOGLE"] : t.platforms);
    setIsDefault(t === "new" ? templates.length === 0 : t.isDefault);
  };
  async function save() {
    setSaving(true);
    try {
      const body = { name, requiredSteps: steps, platforms, isDefault };
      if (editing === "new") await api(`/orgs/${orgId}/onboarding/templates`, { method: "POST", body });
      else if (editing) await api(`/orgs/${orgId}/onboarding/templates/${editing.id}`, { method: "PUT", body });
      await queryClient.invalidateQueries({ queryKey });
      setEditing(null);
      toast.success("Template saved");
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }
  async function remove(t: OnboardingTemplateDTO) {
    try {
      await api(`/orgs/${orgId}/onboarding/templates/${t.id}`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey });
    } catch (err) {
      toastError(err);
    }
  }

  return (
    <SectionCard rise title="Onboarding templates" description="Which steps each kind of client must finish, and which ad platforms to ask for. Clients already started keep their own steps." action={<Button size="sm" variant="outline" onClick={() => start("new")}><Plus /> New template</Button>}>
      {editing ? (
        <div className="space-y-4">
          <FormField id="t-name" label="Name">
            <Input id="t-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lead generation (real estate)" />
          </FormField>
          <StepPicker value={steps} onChange={setSteps} />
          <div className="space-y-2">
            <p className="text-[13px] font-semibold">Ad platforms</p>
            <PlatformPicker value={platforms} onChange={setPlatforms} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={isDefault} onCheckedChange={(v) => setIsDefault(v === true)} /> Use for new clients by default
          </label>
          <div className="flex gap-2">
            <Button size="sm" loading={saving} disabled={name.trim().length < 2 || steps.length === 0} onClick={save}>
              Save template
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">No templates yet. New clients get: {DEFAULT_REQUIRED_STEPS.map(onboardingStepLabel).join(", ")}.</p>
      ) : (
        <ul className="divide-y divide-border/60">
          {templates.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="font-semibold">
                  {t.name} {t.isDefault && <Badge variant="info">Default</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t.requiredSteps.map(onboardingStepLabel).join(", ")} · {t.platforms.map(platformName).join(", ") || "no platforms"}
                </p>
              </div>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => start(t)}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive" aria-label={`Delete ${t.name}`} onClick={() => void remove(t)}>
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

function SettingsForm({ orgId, settings, queryKey }: { orgId: string; settings: OnboardingSettingsDTO; queryKey: unknown[] }) {
  const queryClient = useQueryClient();
  const conns = useQuery({ queryKey: ["onboarding-connections", orgId], queryFn: () => api<{ id: string; platform: "META" | "GOOGLE"; name: string; sample: boolean }[]>(`/orgs/${orgId}/onboarding/connections`) });
  const [s, setS] = useState({ ...settings, metaBusinessId: settings.metaBusinessId ?? "", googleManagerId: settings.googleManagerId ?? "", agencyEmail: settings.agencyEmail ?? "", termsText: settings.termsText ?? "", termsUrl: settings.termsUrl ?? "", metaConnectionId: settings.metaConnectionId ?? "", googleConnectionId: settings.googleConnectionId ?? "" });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof s) => (v: string | number) => setS((p) => ({ ...p, [k]: v }));
  const loginPick = (platform: "META" | "GOOGLE", k: "metaConnectionId" | "googleConnectionId") => (
    <Select value={(s[k] as string) || "none"} onValueChange={(v) => set(k)(v === "none" ? "" : v)}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">Not set (clients follow manual steps)</SelectItem>
        {(conns.data ?? [])
          .filter((c) => c.platform === platform)
          .map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
              {c.sample ? " (sample)" : ""}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
  async function save() {
    setSaving(true);
    try {
      await api(`/orgs/${orgId}/onboarding/settings`, { method: "PUT", body: { ...s, reminderDays: Number(s.reminderDays) } });
      await queryClient.invalidateQueries({ queryKey });
      toast.success("Saved");
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }
  return (
    <SectionCard rise title="Access requests and terms" description="Your agency's own ids. With a login picked, access requests go out from here and accepted accounts join the client's workspace automatically.">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="s-bm" label="Meta Business ID" hint="Business settings → Business info. Clients see it in the manual steps.">
          <Input id="s-bm" value={s.metaBusinessId} onChange={(e) => set("metaBusinessId")(e.target.value)} inputMode="numeric" />
        </FormField>
        <FormField id="s-bm-login" label="Meta login that sends partner requests" hint="Needs business_management on that Business.">
          {loginPick("META", "metaConnectionId")}
        </FormField>
        <FormField id="s-mcc" label="Google Ads manager account (MCC) ID" hint="Like 123-456-7890.">
          <Input id="s-mcc" value={s.googleManagerId} onChange={(e) => set("googleManagerId")(e.target.value)} />
        </FormField>
        <FormField id="s-mcc-login" label="Google login with access to the MCC">
          {loginPick("GOOGLE", "googleConnectionId")}
        </FormField>
        <FormField id="s-email" label="Agency email for manual access" hint="Clients add this email as a user on LinkedIn, Microsoft, TikTok and others.">
          <Input id="s-email" type="email" value={s.agencyEmail} onChange={(e) => set("agencyEmail")(e.target.value)} />
        </FormField>
        <FormField id="s-rem" label="Remind clients every (days)">
          <Input id="s-rem" type="number" min={1} max={30} value={s.reminderDays} onChange={(e) => set("reminderDays")(e.target.value)} className="max-w-[120px]" />
        </FormField>
        <FormField id="s-terms" label="Terms (optional)" className="sm:col-span-2" hint="When set, every client must accept them (name + tick box; time and IP are recorded).">
          <Textarea id="s-terms" rows={5} value={s.termsText} onChange={(e) => set("termsText")(e.target.value)} />
        </FormField>
        <FormField id="s-terms-url" label="Or a link to your terms (https)" className="sm:col-span-2">
          <Input id="s-terms-url" value={s.termsUrl} onChange={(e) => set("termsUrl")(e.target.value)} placeholder="https://agency.com/terms" />
        </FormField>
        <div className="sm:col-span-2">
          <Button loading={saving} onClick={save}>
            Save
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}
