"use client";

import {
  PLAYBOOK_SECTIONS,
  allVariables,
  playbookSectionLabel,
  type PlaybookApplyResultDTO,
  type PlaybookConflictChoice,
  type PlaybookPlanItem,
  type PlaybookPreviewDTO,
  type PlaybookSection,
  type PlaybookSummaryDTO,
  type PlaybookVariable,
} from "@ashniva/shared";
import { ArrowRight, BookCopy, Check, CheckCircle2, Copy, History, Play, Plus, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/landing/native-select";
import { NoAccess } from "@/components/settings/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api, errorMessage } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { usePlaybook, usePlaybookMutation, usePlaybookSources, usePlaybooks } from "@/lib/agency-ops-queries";
import { cn } from "@/lib/utils";

const countLine = (counts: Partial<Record<PlaybookSection, number>>) =>
  PLAYBOOK_SECTIONS.filter((s) => counts[s.key])
    .map((s) => (counts[s.key]! > 1 ? `${counts[s.key]} ${s.label.toLowerCase()}` : s.label))
    .join(" · ");

/** Playbooks: the agency's reusable setups. Save one from a workspace, then apply it to a new client in a few clicks. */
export default function PlaybooksPage() {
  const { org, workspace, can } = useWorkspace();
  const allowed = can("workspaces:manage");
  const list = usePlaybooks(org.id, allowed, workspace.id);
  const [saving, setSaving] = useState<{ playbookId?: string } | null>(null);
  const [applying, setApplying] = useState<PlaybookSummaryDTO | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const copy = usePlaybookMutation(org.id, (id: string) => api<PlaybookSummaryDTO>(`/orgs/${org.id}/playbooks/${encodeURIComponent(id)}/copy`, { method: "POST", body: {} }), { success: "Copied to your library." });

  const header = (
    <PageHeader
      title="Playbooks"
      description="Your agency's way of setting up a client, saved once and applied to the next one: drafts, rules, routing, pages and settings, with the client's details filled in."
      actions={
        allowed && (
          <Button onClick={() => setSaving({})}>
            <Plus /> Save from {workspace.name}
          </Button>
        )
      }
    />
  );
  if (!allowed) {
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what="playbooks" />
      </div>
    );
  }
  const builtIns = list.data?.filter((p) => p.builtIn) ?? [];
  const mine = list.data?.filter((p) => !p.builtIn) ?? [];
  return (
    <div className="space-y-8">
      {header}
      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState message="Couldn't load your playbooks." onRetry={() => void list.refetch()} />
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="type-section-title">Your library</h2>
            {mine.length === 0 ? (
              <SectionCard>
                <EmptyState icon={BookCopy} title="No playbooks yet" description="Set up one client the way you like it, then save it here. Or start from a starter below." action={<Button onClick={() => setSaving({})}>Save from {workspace.name}</Button>} />
              </SectionCard>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {mine.map((p) => (
                  <PlaybookCard key={p.id} p={p} onApply={() => setApplying(p)} onOpen={() => setDetail(p.id)} />
                ))}
              </div>
            )}
          </section>
          <section className="space-y-3">
            <h2 className="type-section-title">Starters</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {builtIns.map((p) => (
                <PlaybookCard key={p.id} p={p} onApply={() => setApplying(p)} onOpen={() => setDetail(p.id)} extra={
                  <Button variant="ghost" size="sm" loading={copy.isPending && copy.variables === p.id} onClick={() => copy.mutate(p.id)}>
                    <Copy /> Copy to library
                  </Button>
                } />
              ))}
            </div>
          </section>
        </>
      )}
      {saving && <SaveDialog orgId={org.id} wsId={workspace.id} playbookId={saving.playbookId} existing={mine} onClose={() => setSaving(null)} />}
      {applying && <ApplyDialog orgId={org.id} playbook={applying} defaultWorkspace={workspace.id} workspaces={org.workspaces} onClose={() => setApplying(null)} />}
      {detail && (
        <DetailSheet
          orgId={org.id}
          id={detail}
          onClose={() => setDetail(null)}
          onNewVersion={(id) => {
            setDetail(null);
            setSaving({ playbookId: id });
          }}
        />
      )}
    </div>
  );
}

function PlaybookCard({ p, onApply, onOpen, extra }: { p: PlaybookSummaryDTO; onApply: () => void; onOpen: () => void; extra?: React.ReactNode }) {
  return (
    <article className="surface-card lift flex flex-col gap-3 p-5 animate-rise">
      <div className="flex items-start justify-between gap-3">
        <button type="button" onClick={onOpen} className="min-w-0 text-left">
          <h3 className="truncate text-base font-bold tracking-[-0.01em] hover:underline">{p.name}</h3>
          <p className="text-xs text-muted-foreground">
            {p.builtIn ? "Starter" : `Version ${p.latestVersion}`}
            {p.timesApplied > 0 && ` · applied ${p.timesApplied}×`}
            {p.appliedHere && " · on this workspace"}
            {p.updatedAt && ` · ${dateTime(p.updatedAt)}`}
          </p>
        </button>
        {p.builtIn && (
          <Badge variant="violet">
            <Sparkles /> Starter
          </Badge>
        )}
      </div>
      {p.description && <p className="line-clamp-3 text-sm text-muted-foreground">{p.description}</p>}
      <p className="text-xs font-medium">{countLine(p.counts) || "Empty"}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <Button size="sm" variant={p.appliedHere ? "outline" : "default"} onClick={onApply}>
          {p.appliedHere ? <Check /> : <Play />} {p.appliedHere ? "Applied" : "Apply"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onOpen}>
          Details
        </Button>
        {extra}
      </div>
    </article>
  );
}

// ───────── Save from a workspace ─────────

function SaveDialog({ orgId, wsId, playbookId, existing, onClose }: { orgId: string; wsId: string; playbookId?: string; existing: PlaybookSummaryDTO[]; onClose: () => void }) {
  const src = usePlaybookSources(orgId, wsId);
  const [target, setTarget] = useState(playbookId ?? "");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [inc, setInc] = useState({ draftIds: [] as string[], ruleIds: [] as string[], landingPageIds: [] as string[], routing: false, conversions: false, alerts: false, onboardingTemplateId: "" as string, clientUpdates: false });
  const [ph, setPh] = useState<Record<string, string> | null>(null);
  const placeholders = ph ?? Object.fromEntries(Object.entries(src.data?.placeholders ?? {}).map(([k, v]) => [k, v == null ? "" : String(v)]));
  const toggle = (k: "draftIds" | "ruleIds" | "landingPageIds", id: string) => setInc((x) => ({ ...x, [k]: x[k].includes(id) ? x[k].filter((y) => y !== id) : [...x[k], id] }));
  const picked = inc.draftIds.length + inc.ruleIds.length + inc.landingPageIds.length + [inc.routing, inc.conversions, inc.alerts, Boolean(inc.onboardingTemplateId), inc.clientUpdates].filter(Boolean).length;

  const save = usePlaybookMutation(
    orgId,
    () => {
      const body = {
        workspaceId: wsId,
        name: target ? undefined : name,
        description: target ? undefined : description || null,
        note: note || null,
        include: { ...inc, onboardingTemplateId: inc.onboardingTemplateId || null },
        placeholders: {
          client_name: placeholders.client_name || null,
          city: placeholders.city || null,
          website_url: placeholders.website_url || null,
          landing_url: placeholders.landing_url || null,
          monthly_budget: placeholders.monthly_budget ? Number(placeholders.monthly_budget) : null,
        },
      };
      return target ? api(`/orgs/${orgId}/playbooks/${target}/versions`, { method: "POST", body }) : api(`/orgs/${orgId}/playbooks`, { method: "POST", body });
    },
    { success: target ? "Saved as a new version." : "Playbook saved.", onSuccess: onClose },
  );
  const d = src.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Save {d?.workspace.name ?? "this workspace"} as a playbook</DialogTitle>
          <DialogDescription>Pick what to take. The client&apos;s name, city, website and budget become placeholders you fill in when applying. Ad accounts, images, contacts and live campaigns stay behind.</DialogDescription>
        </DialogHeader>
        {src.isPending ? (
          <LoadingState />
        ) : !d ? (
          <ErrorState message="Couldn't load this workspace's setup." />
        ) : (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="pb-target" label="Save as">
                <NativeSelect id="pb-target" value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">A new playbook</option>
                  {existing.map((p) => (
                    <option key={p.id} value={p.id}>
                      New version of {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              {target ? (
                <FormField id="pb-note" label="What changed (optional)">
                  <Input id="pb-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                </FormField>
              ) : (
                <FormField id="pb-name" label="Name">
                  <Input id="pb-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Clinic lead gen – Meta" />
                </FormField>
              )}
              {!target && (
                <FormField id="pb-desc" label="Description (optional)" className="sm:col-span-2">
                  <Textarea id="pb-desc" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
                </FormField>
              )}
            </div>

            <Pick title="Campaign drafts" empty="No builder drafts in this workspace." items={d.drafts.map((x) => ({ id: x.id, label: x.name, hint: x.platform }))} selected={inc.draftIds} onToggle={(id) => toggle("draftIds", id)} />
            <Pick title="Automation rules" empty="No rules in this workspace." items={d.rules.map((x) => ({ id: x.id, label: x.name, hint: x.isActive ? "on" : "off" }))} selected={inc.ruleIds} onToggle={(id) => toggle("ruleIds", id)} />
            <Pick title="Landing pages and forms" empty="No landing pages in this workspace." items={d.landingPages.map((x) => ({ id: x.id, label: x.title, hint: `/${x.slug}` }))} selected={inc.landingPageIds} onToggle={(id) => toggle("landingPageIds", id)} />

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Settings</legend>
              <Toggle disabled={!d.routing.configured} checked={inc.routing} onChange={(v) => setInc({ ...inc, routing: v })} label="Lead routing and SLA" hint={d.routing.configured ? `${d.routing.rules} routing rule${d.routing.rules === 1 ? "" : "s"}, SLA steps and instant replies` : "Not set up here"} />
              <Toggle disabled={d.conversions.length === 0} checked={inc.conversions} onChange={(v) => setInc({ ...inc, conversions: v })} label="Conversion settings" hint={d.conversions.length ? `Stage mapping for ${d.conversions.join(", ")}` : "Not set up here"} />
              <Toggle checked={inc.alerts} onChange={(v) => setInc({ ...inc, alerts: v })} label="Alert settings" hint="Unusual-spend alerts and morning summaries" />
              <Toggle disabled={!d.clientUpdates} checked={inc.clientUpdates} onChange={(v) => setInc({ ...inc, clientUpdates: v })} label="Client update settings" hint={d.clientUpdates ? `${d.clientUpdates.frequency}, without contacts` : "Not set up here"} />
              <FormField id="pb-onb" label="Onboarding template">
                <NativeSelect id="pb-onb" value={inc.onboardingTemplateId} onChange={(e) => setInc({ ...inc, onboardingTemplateId: e.target.value })}>
                  <option value="">None</option>
                  {d.onboardingTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.isDefault ? " (default)" : ""}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Turn these into placeholders</legend>
              <p className="text-xs text-muted-foreground">Wherever these appear in names, ad text and pages they become {"{{placeholders}}"}. Budgets become a share of the monthly budget.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["client_name", "Client name"],
                  ["city", "City"],
                  ["website_url", "Website"],
                  ["landing_url", "Landing page address"],
                  ["monthly_budget", "Monthly budget"],
                ].map(([k, label]) => (
                  <FormField key={k} id={`ph-${k}`} label={label!}>
                    <Input id={`ph-${k}`} type={k === "monthly_budget" ? "number" : "text"} value={placeholders[k!] ?? ""} onChange={(e) => setPh({ ...placeholders, [k!]: e.target.value })} />
                  </FormField>
                ))}
              </div>
            </fieldset>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!d || picked === 0 || (!target && name.trim().length < 2)} onClick={() => save.mutate(undefined)}>
            Save {picked > 0 ? `${picked} item${picked === 1 ? "" : "s"}` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Pick({ title, empty, items, selected, onToggle }: { title: string; empty: string; items: { id: string; label: string; hint?: string }[]; selected: string[]; onToggle: (id: string) => void }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-semibold">{title}</legend>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{empty}</p>
      ) : (
        <div className="max-h-40 overflow-y-auto rounded-xl border">
          {items.map((i) => (
            <label key={i.id} className="flex cursor-pointer items-center gap-2.5 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-muted/50">
              <Checkbox checked={selected.includes(i.id)} onCheckedChange={() => onToggle(i.id)} />
              <span className="min-w-0 flex-1 truncate">{i.label}</span>
              {i.hint && <span className="text-xs text-muted-foreground">{i.hint}</span>}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string; disabled?: boolean }) {
  return (
    <label className={cn("flex items-start gap-2.5 text-sm", disabled ? "opacity-60" : "cursor-pointer")}>
      <Checkbox className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
      <span>
        {label}
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

// ───────── Apply ─────────

const ACTION_LABEL: Record<PlaybookPlanItem["action"], string> = { create: "Create", rename: "Create with a new name", replace: "Replace", skip: "Skip", unavailable: "Can't add" };
const ACTION_TONE: Record<PlaybookPlanItem["action"], "success" | "info" | "warning" | "secondary" | "destructive"> = { create: "success", rename: "info", replace: "warning", skip: "secondary", unavailable: "destructive" };

function ApplyDialog({ orgId, playbook, defaultWorkspace, workspaces, onClose }: { orgId: string; playbook: PlaybookSummaryDTO; defaultWorkspace: string; workspaces: { id: string; name: string }[]; onClose: () => void }) {
  const detail = usePlaybook(orgId, playbook.id);
  const [step, setStep] = useState<"setup" | "preview" | "done">("setup");
  const [workspaceId, setWorkspaceId] = useState(defaultWorkspace);
  const [version, setVersion] = useState<number | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [exclude, setExclude] = useState<string[]>([]);
  const [onConflict, setOnConflict] = useState<"skip" | "rename">("skip");
  const [conflicts, setConflicts] = useState<Record<string, PlaybookConflictChoice>>({});
  const [preview, setPreview] = useState<PlaybookPreviewDTO | null>(null);
  const [result, setResult] = useState<PlaybookApplyResultDTO | null>(null);
  const variables: PlaybookVariable[] = useMemo(() => allVariables(detail.data?.variables ?? playbook.variables), [detail.data, playbook.variables]);
  const body = () => ({ workspaceId, version: version ?? undefined, variables: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "")), exclude, conflicts, onConflict });
  const onFail = (e: unknown) => {
    if (e instanceof ApiError && e.status === 422 && e.details) {
      setErrors(Object.fromEntries(Object.entries(e.details).map(([k, v]) => [k.replace(/^variables\./, ""), v[0] ?? "Check this"])));
      setStep("setup");
    }
  };
  const runPreview = usePlaybookMutation(orgId, () => api<PlaybookPreviewDTO>(`/orgs/${orgId}/playbooks/${encodeURIComponent(playbook.id)}/preview`, { method: "POST", body: body() }), {
    onSuccess: (p) => {
      setPreview(p);
      setErrors(p.errors);
      // Fill in what the workspace already knows (client name, city…) without overwriting what was typed.
      setValues((v) => ({ ...Object.fromEntries(Object.entries(p.values).map(([k, x]) => [k, String(x)])), ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== "")) }));
      if (Object.keys(p.errors).length === 0) setStep("preview");
    },
  });
  const apply = usePlaybookMutation(orgId, () => api<PlaybookApplyResultDTO>(`/orgs/${orgId}/playbooks/${encodeURIComponent(playbook.id)}/apply`, { method: "POST", body: body() }), {
    quietErrors: true,
    onSuccess: (r) => {
      setResult(r);
      setStep("done");
    },
  });
  const target = workspaces.find((w) => w.id === workspaceId);
  const willCreate = preview?.items.filter((i) => !exclude.includes(i.key) && effective(i, conflicts, onConflict) !== "skip" && i.action !== "unavailable").length ?? 0;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Apply {playbook.name}</DialogTitle>
          <DialogDescription>
            {step === "setup" && "Pick the client and fill in their details. Nothing is created until you confirm."}
            {step === "preview" && `What will be added to ${target?.name ?? "the workspace"}. Everything arrives as a draft or switched off.`}
            {step === "done" && `Added to ${target?.name ?? "the workspace"}. Review each item, then switch it on or publish it.`}
          </DialogDescription>
        </DialogHeader>

        {step === "setup" && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="ap-ws" label="Client workspace">
                <NativeSelect id="ap-ws" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
                  {workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              {!playbook.builtIn && (
                <FormField id="ap-version" label="Version">
                  <NativeSelect id="ap-version" value={version ?? ""} onChange={(e) => setVersion(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Latest (v{playbook.latestVersion})</option>
                    {detail.data?.versions
                      .filter((v) => v.version !== playbook.latestVersion)
                      .map((v) => (
                        <option key={v.version} value={v.version}>
                          v{v.version}
                          {v.note ? ` · ${v.note}` : ""}
                        </option>
                      ))}
                  </NativeSelect>
                </FormField>
              )}
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Client details</legend>
              <p className="text-xs text-muted-foreground">Left empty, a detail comes from the workspace where it can (its name, city and this month&apos;s budget goal).</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {variables
                  .filter((v) => v.key !== "daily_budget")
                  .map((v) => (
                    <FormField key={v.key} id={`var-${v.key}`} label={`${v.label}${v.required ? "" : " (optional)"}`} error={errors[v.key] ? { message: errors[v.key] } : undefined}>
                      <Input
                        id={`var-${v.key}`}
                        type={v.type === "number" ? "number" : v.type === "url" ? "url" : "text"}
                        value={values[v.key] ?? ""}
                        placeholder={v.defaultValue ?? v.help ?? ""}
                        aria-invalid={Boolean(errors[v.key])}
                        onChange={(e) => setValues({ ...values, [v.key]: e.target.value })}
                      />
                    </FormField>
                  ))}
              </div>
            </fieldset>
          </div>
        )}

        {step === "preview" && preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                <b>{willCreate}</b> to add{preview.counts.unavailable ? ` · ${preview.counts.unavailable} can't be added` : ""}
              </span>
              <label className="flex items-center gap-2">
                Same name already there:
                <NativeSelect aria-label="When the name is taken" className="w-44" value={onConflict} onChange={(e) => setOnConflict(e.target.value as "skip" | "rename")}>
                  <option value="skip">Skip it</option>
                  <option value="rename">Add with a new name</option>
                </NativeSelect>
              </label>
            </div>
            {preview.missing.length > 0 && <p className="rounded-xl bg-warning-soft p-3 text-sm">No value for {preview.missing.map((m) => `{{${m}}}`).join(", ")}: left as is in the text.</p>}
            <ul className="divide-y rounded-xl border">
              {preview.items.map((i) => {
                const off = exclude.includes(i.key) || i.action === "unavailable";
                const act = effective(i, conflicts, onConflict);
                return (
                  <li key={i.key} className={cn("grid gap-2 px-3 py-2.5 sm:grid-cols-[auto_1fr_auto] sm:items-center", off && "opacity-60")}>
                    <Checkbox aria-label={`Include ${i.name}`} disabled={i.action === "unavailable"} checked={!off} onCheckedChange={(v) => setExclude((x) => (v === true ? x.filter((k) => k !== i.key) : [...x, i.key]))} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{act === "rename" && i.finalName ? i.finalName : i.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {playbookSectionLabel(i.section)}
                        {i.reason ? ` · ${i.reason}` : i.state ? ` · ${i.state}` : ""}
                      </p>
                    </div>
                    {i.conflict && i.choices.length > 0 && !exclude.includes(i.key) ? (
                      <NativeSelect aria-label={`What to do with ${i.name}`} className="w-48" value={conflicts[i.key] ?? (i.choices.includes(onConflict) ? onConflict : "skip")} onChange={(e) => setConflicts({ ...conflicts, [i.key]: e.target.value as PlaybookConflictChoice })}>
                        {i.choices.map((c) => (
                          <option key={c} value={c}>
                            {c === "skip" ? "Keep theirs (skip)" : c === "rename" ? "Add with a new name" : "Replace theirs"}
                          </option>
                        ))}
                      </NativeSelect>
                    ) : (
                      <Badge variant={exclude.includes(i.key) ? "secondary" : ACTION_TONE[act]}>{exclude.includes(i.key) ? "Left out" : ACTION_LABEL[act]}</Badge>
                    )}
                  </li>
                );
              })}
            </ul>
            {apply.isError && <p className="rounded-xl bg-destructive-soft p-3 text-sm text-destructive">{errorMessage(apply.error)}</p>}
          </div>
        )}

        {step === "done" && result && (
          <ul className="divide-y rounded-xl border">
            {result.created.map((c) => (
              <li key={c.key} className="flex items-center gap-2.5 px-3 py-2.5 text-sm">
                <CheckCircle2 className="size-4 shrink-0 text-success" />
                <span className="min-w-0 flex-1 truncate">
                  <b>{c.name}</b> <span className="text-muted-foreground">· {playbookSectionLabel(c.section)}</span>
                </span>
                {c.href && (
                  <Link href={c.href} className="text-xs font-semibold text-primary underline-offset-2 hover:underline">
                    Open
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}

        <DialogFooter>
          {step === "setup" && (
            <>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button loading={runPreview.isPending} onClick={() => runPreview.mutate(undefined, { onError: onFail })}>
                Preview <ArrowRight />
              </Button>
            </>
          )}
          {step === "preview" && (
            <>
              <Button variant="ghost" onClick={() => setStep("setup")}>
                Back
              </Button>
              <Button loading={apply.isPending} disabled={willCreate === 0} onClick={() => apply.mutate(undefined, { onError: onFail })}>
                Add {willCreate} item{willCreate === 1 ? "" : "s"}
              </Button>
            </>
          )}
          {step === "done" && <Button onClick={onClose}>Done</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function effective(i: PlaybookPlanItem, conflicts: Record<string, PlaybookConflictChoice>, onConflict: "skip" | "rename"): PlaybookPlanItem["action"] {
  if (i.action === "unavailable" || !i.conflict) return i.action;
  const c = conflicts[i.key] ?? (i.choices.includes(onConflict) ? onConflict : "skip");
  return c === "skip" ? "skip" : c;
}

// ───────── Details and versions ─────────

function DetailSheet({ orgId, id, onClose, onNewVersion }: { orgId: string; id: string; onClose: () => void; onNewVersion: (id: string) => void }) {
  const q = usePlaybook(orgId, id);
  const p = q.data;
  const [removing, setRemoving] = useState<string[]>([]);
  const update = usePlaybookMutation(orgId, (b: Record<string, unknown>) => api(`/orgs/${orgId}/playbooks/${id}`, { method: "PATCH", body: b }), {
    success: "Saved.",
    onSuccess: () => {
      setRemoving([]);
      void q.refetch();
    },
  });
  const remove = usePlaybookMutation(orgId, () => api(`/orgs/${orgId}/playbooks/${id}`, { method: "DELETE" }), { success: "Playbook deleted.", onSuccess: onClose });
  const latest = p?.versions[0];
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{p?.name ?? "Playbook"}</SheetTitle>
          {p?.description && <SheetDescription>{p.description}</SheetDescription>}
        </SheetHeader>
        {q.isPending ? (
          <LoadingState />
        ) : !p ? (
          <ErrorState message="Couldn't load this playbook." />
        ) : (
          <div className="space-y-6 px-4 pb-8">
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">What&apos;s in it {!p.builtIn && `(v${p.latestVersion})`}</h3>
              <ul className="divide-y rounded-xl border">
                {latest?.items.map((i) => (
                  <li key={i.key} className="flex items-center gap-2.5 px-3 py-2 text-sm">
                    {!p.builtIn && <Checkbox aria-label={`Remove ${i.name}`} checked={removing.includes(i.key)} onCheckedChange={(v) => setRemoving((x) => (v === true ? [...x, i.key] : x.filter((k) => k !== i.key)))} />}
                    <span className={cn("min-w-0 flex-1 truncate", removing.includes(i.key) && "line-through opacity-60")}>{i.name}</span>
                    <span className="text-xs text-muted-foreground">{playbookSectionLabel(i.section)}</span>
                  </li>
                ))}
              </ul>
              {latest && latest.placeholders.length > 0 && <p className="text-xs text-muted-foreground">Placeholders: {latest.placeholders.map((x) => `{{${x}}}`).join(", ")}</p>}
              {!p.builtIn && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={removing.length === 0} loading={update.isPending} onClick={() => update.mutate({ removeItems: removing, note: `Removed ${removing.length} item${removing.length === 1 ? "" : "s"}` })}>
                    <Trash2 /> Remove {removing.length || ""} as a new version
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => onNewVersion(p.id)}>
                    <Plus /> New version from a workspace
                  </Button>
                </div>
              )}
            </section>

            {!p.builtIn && (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Versions</h3>
                <ul className="divide-y rounded-xl border">
                  {p.versions.map((v) => (
                    <li key={v.version} className="flex items-start gap-2.5 px-3 py-2 text-sm">
                      <History className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <b>v{v.version}</b> · {v.items.length} item{v.items.length === 1 ? "" : "s"}
                        {v.note ? ` · ${v.note}` : ""}
                        <span className="block text-xs text-muted-foreground">
                          {v.createdAt ? dateTime(v.createdAt) : ""}
                          {v.createdBy ? ` · ${v.createdBy}` : ""}
                          {v.sourceWorkspace ? ` · from ${v.sourceWorkspace}` : ""}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Applied to</h3>
              {p.applications.length === 0 ? (
                <p className="text-sm text-muted-foreground">Not applied yet.</p>
              ) : (
                <ul className="divide-y rounded-xl border">
                  {p.applications.map((a, i) => (
                    <li key={i} className="flex justify-between gap-3 px-3 py-2 text-sm">
                      <span className="truncate">
                        <b>{a.workspace ?? "Deleted workspace"}</b>
                        {a.version ? ` · v${a.version}` : ""} · {a.created} added
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {dateTime(a.at)}
                        {a.by ? ` · ${a.by}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {!p.builtIn && (
              <Button variant="ghost" size="sm" className="text-destructive" loading={remove.isPending} onClick={() => window.confirm(`Delete ${p.name}? Workspaces it was applied to keep what was added.`) && remove.mutate(undefined)}>
                <Trash2 /> Delete playbook
              </Button>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
