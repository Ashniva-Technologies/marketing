"use client";

import {
  LEAD_MAP_LABELS,
  LEAD_MAP_TARGETS,
  statusTargetGroups,
  type LeadFieldMap,
  type LeadMapPreviewDTO,
  type LeadMapTarget,
  type LeadSourceDTO,
  type PullTestDTO,
  type WritePreviewDTO,
} from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Plus, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";

const sourcesKey = (workspaceId: string) => ["lead-sources", workspaceId] as const;
const STATUS_LABEL: Record<string, string> = { NEW: "New", CONTACTED: "Contacted", QUALIFIED: "Qualified", WON: "Won", LOST: "Lost" };

/** Their stage words are kept as rows while editing; an empty word is a row not filled in yet. */
interface Draft {
  fields: Partial<Record<LeadMapTarget, string>>;
  stages: { theirs: string; ours: string }[];
}

const toDraft = (m: LeadFieldMap | null | undefined): Draft => ({
  fields: { ...(m?.fields ?? {}) },
  stages: Object.entries(m?.statusMap ?? {}).map(([theirs, ours]) => ({ theirs, ours })),
});
const toMap = (d: Draft): LeadFieldMap => ({
  fields: Object.fromEntries(Object.entries(d.fields).filter(([, v]) => v?.trim()).map(([k, v]) => [k, v!.trim()])),
  statusMap: Object.fromEntries(d.stages.filter((s) => s.theirs.trim()).map((s) => [s.theirs.trim(), s.ours])),
});

function PreviewBox({ preview }: { preview: LeadMapPreviewDTO | null }) {
  if (!preview) return null;
  if (!preview.ok || !preview.read) {
    return (
      <p className="flex items-start gap-2 rounded-lg bg-destructive-soft px-3 py-2 text-[0.8125rem] text-destructive" role="status">
        <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>This would be refused: {preview.message}</span>
      </p>
    );
  }
  const rows = (Object.entries(preview.read) as [string, string | number | null][]).filter(([, v]) => v !== null && v !== "");
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5 text-[0.8125rem]" role="status">
      <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-success"><CheckCircle2 className="size-4" aria-hidden /> This is how the lead would be read</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k === "reference" ? "id" : k}</dt>
            <dd className="font-medium [overflow-wrap:anywhere]">{String(v)}</dd>
          </div>
        ))}
      </dl>
      {preview.extra.length > 0 && <p className="mt-1.5 text-xs text-muted-foreground">Kept as form answers: {preview.extra.slice(0, 12).join(", ")}</p>}
    </div>
  );
}

/** Points our fields at the sender's own, and turns their stage words into ours. `sample` is any lead as the CRM sends it. */
export function MappingEditor({
  draft,
  onDraft,
  sample,
  onSample,
  sampleLocked = false,
}: {
  draft: Draft;
  onDraft: (d: Draft) => void;
  sample: string;
  onSample: (s: string) => void;
  /** The sample came from the CRM itself */
  sampleLocked?: boolean;
}) {
  const { workspace } = useWorkspace();
  const [preview, setPreview] = useState<LeadMapPreviewDTO | null>(null);
  const [trying, setTrying] = useState(false);
  const [bad, setBad] = useState<string | null>(null);

  async function tryIt() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(sample);
    } catch {
      setBad("That isn't valid JSON. Paste one lead exactly as the CRM sends it, starting with { and ending with }.");
      setPreview(null);
      return;
    }
    setBad(null);
    setTrying(true);
    try {
      setPreview(await api<LeadMapPreviewDTO>(`/workspaces/${workspace.id}/lead-sources/mapping/preview`, { method: "POST", body: { sample: parsed, fieldMap: toMap(draft) } }));
    } catch (err) {
      toastError(err);
    } finally {
      setTrying(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-bold">Where is each thing in the CRM&apos;s data?</h3>
        <p className="mb-2.5 text-[0.8125rem] text-muted-foreground">
          Type the CRM&apos;s own field name, or a path like <code className="rounded bg-sunken px-1">contact.mobile</code>. Leave a row empty and the usual names (email, phone, mobile, status…) are found by themselves.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {LEAD_MAP_TARGETS.map((t) => (
            <label key={t} className="grid gap-1 text-[0.8125rem]">
              <span className="font-semibold">{LEAD_MAP_LABELS[t]}</span>
              <Input
                value={draft.fields[t] ?? ""}
                onChange={(e) => onDraft({ ...draft, fields: { ...draft.fields, [t]: e.target.value } })}
                placeholder={`CRM field for ${LEAD_MAP_LABELS[t].toLowerCase()}`}
                className="h-9 font-mono text-xs"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-bold">Their stages → our stages</h3>
        <p className="mb-2.5 text-[0.8125rem] text-muted-foreground">
          For example &ldquo;Hot lead&rdquo; → Qualified. Stages you don&apos;t list still bring the lead in; only its stage is left out.
        </p>
        <ul className="space-y-2">
          {draft.stages.map((s, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Their stage"
                value={s.theirs}
                onChange={(e) => onDraft({ ...draft, stages: draft.stages.map((x, j) => (j === i ? { ...x, theirs: e.target.value } : x)) })}
                placeholder="Their stage, e.g. Hot lead"
                className="h-9 min-w-40 flex-1"
              />
              <span aria-hidden className="text-muted-foreground">→</span>
              <select
                aria-label="Our stage"
                value={s.ours}
                onChange={(e) => onDraft({ ...draft, stages: draft.stages.map((x, j) => (j === i ? { ...x, ours: e.target.value } : x)) })}
                className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {statusTargetGroups().map((g) => (
                  <optgroup key={g.group} label={g.group}>
                    {g.options.map((o) => <option key={o.value} value={o.value}>{STATUS_LABEL[o.value] ?? o.label}</option>)}
                  </optgroup>
                ))}
              </select>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove this stage" onClick={() => onDraft({ ...draft, stages: draft.stages.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => onDraft({ ...draft, stages: [...draft.stages, { theirs: "", ours: "QUALIFIED" }] })}>
          <Plus /> Add a stage
        </Button>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-bold">Try it</h3>
        <Textarea
          aria-label="Sample lead"
          value={sample}
          onChange={(e) => onSample(e.target.value)}
          readOnly={sampleLocked}
          rows={6}
          spellCheck={false}
          className="font-mono text-xs"
          placeholder={'{ "lead_id": 101, "contact": { "mobile": "98765 43210" }, "stage": "Hot lead" }'}
        />
        {bad && <p className="text-[0.8125rem] text-destructive" role="alert">{bad}</p>}
        <Button type="button" size="sm" variant="secondary" onClick={() => void tryIt()} disabled={trying || !sample.trim()}>
          {trying && <Loader2 className="animate-spin" />} Show how it is read
        </Button>
        <PreviewBox preview={preview} />
      </div>
    </div>
  );
}

/** "Map fields" for a source that already exists. */
export function MappingDialog({ source, open, onOpenChange }: { source: LeadSourceDTO; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspace } = useWorkspace();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => toDraft(source.fieldMap));
  const [sample, setSample] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      await api(`/workspaces/${workspace.id}/lead-sources/${source.id}/mapping`, { method: "PUT", body: toMap(draft) });
      toast.success("Field mapping saved", { description: "It applies to the next leads that arrive." });
      await qc.invalidateQueries({ queryKey: sourcesKey(workspace.id) });
      onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Map fields · {source.name}</DialogTitle>
          <DialogDescription>Tell us what this CRM calls things. Leads already in the app are not changed.</DialogDescription>
        </DialogHeader>
        <MappingEditor draft={draft} onDraft={setDraft} sample={sample} onSample={setSample} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button loading={saving} onClick={() => void save()}>Save mapping</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The CRM's login: a token got first, then sent in the header. Shared by reading and sending back. */
interface LoginForm {
  tokenUrl: string;
  tokenBody: string;
  tokenFormat: "form" | "json";
  tokenPath: string;
  authPrefix: string;
}
const blankLogin: LoginForm = { tokenUrl: "", tokenBody: "", tokenFormat: "form", tokenPath: "access_token", authPrefix: "Bearer " };
const loginBody = (f: LoginForm) =>
  f.tokenUrl.trim() ? { tokenUrl: f.tokenUrl.trim(), tokenBody: f.tokenBody, tokenFormat: f.tokenFormat, tokenPath: f.tokenPath.trim() || "access_token", authPrefix: f.authPrefix } : {};
const loginFrom = (c?: Partial<LoginForm> | null): LoginForm => ({ ...blankLogin, ...(c?.tokenUrl ? { tokenUrl: c.tokenUrl, tokenBody: c.tokenBody ?? "", tokenFormat: c.tokenFormat ?? "form", tokenPath: c.tokenPath ?? "access_token", authPrefix: c.authPrefix ?? "Bearer " } : {}) });

function LoginFields({ value, onChange, idPrefix }: { value: LoginForm; onChange: (v: LoginForm) => void; idPrefix: string }) {
  const set = <K extends keyof LoginForm>(k: K, v: LoginForm[K]) => onChange({ ...value, [k]: v });
  return (
    <details className="rounded-lg border px-3 py-2.5 text-sm" open={Boolean(value.tokenUrl)}>
      <summary className="cursor-pointer font-semibold">The CRM needs a login first (token / OAuth)</summary>
      <p className="mt-2 text-[0.8125rem] text-muted-foreground">
        We log in with the address and body below, take the token from the answer, and send it in the header above. Write <code className="rounded bg-sunken px-1">{"{{secret}}"}</code> where the client secret or password goes; the Key box holds that secret.
      </p>
      <div className="mt-3 grid gap-3">
        <FormField id={`${idPrefix}-token-url`} label="Login address">
          <Input id={`${idPrefix}-token-url`} value={value.tokenUrl} onChange={(e) => set("tokenUrl", e.target.value)} placeholder="https://api.theircrm.com/oauth/token" className="font-mono text-xs" autoComplete="off" spellCheck={false} />
        </FormField>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField id={`${idPrefix}-token-format`} label="Body is">
            <select id={`${idPrefix}-token-format`} value={value.tokenFormat} onChange={(e) => set("tokenFormat", e.target.value as LoginForm["tokenFormat"])} className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm">
              <option value="form">Form (client credentials)</option>
              <option value="json">JSON</option>
            </select>
          </FormField>
          <FormField id={`${idPrefix}-token-path`} label="Token is at">
            <Input id={`${idPrefix}-token-path`} value={value.tokenPath} onChange={(e) => set("tokenPath", e.target.value)} placeholder="access_token" className="font-mono text-xs" />
          </FormField>
          <FormField id={`${idPrefix}-token-prefix`} label="Sent as">
            <Input id={`${idPrefix}-token-prefix`} value={value.authPrefix} onChange={(e) => set("authPrefix", e.target.value)} placeholder="Bearer " className="font-mono text-xs" />
          </FormField>
        </div>
        <FormField id={`${idPrefix}-token-body`} label="Login body">
          <Textarea id={`${idPrefix}-token-body`} value={value.tokenBody} onChange={(e) => set("tokenBody", e.target.value)} rows={3} spellCheck={false} className="font-mono text-xs" placeholder="grant_type=client_credentials&client_id=YOUR_ID&client_secret={{secret}}" />
        </FormField>
      </div>
    </details>
  );
}

interface PullForm {
  name: string;
  url: string;
  authHeader: string;
  authValue: string;
  listPath: string;
  sinceParam: string;
  sinceFormat: "iso" | "unix" | "unix_ms";
  pageParam: string;
  pageSizeParam: string;
  pageSize: string;
  firstPage: "0" | "1";
  everyMinutes: string;
  method: "GET" | "POST";
  bodyTemplate: string;
  cursorParam: string;
  nextCursorPath: string;
  nextLinkPath: string;
  login: LoginForm;
}

const blankPull: PullForm = { name: "", url: "https://", authHeader: "Authorization", authValue: "", listPath: "", sinceParam: "", sinceFormat: "iso", pageParam: "", pageSizeParam: "", pageSize: "100", firstPage: "1", everyMinutes: "30", method: "GET", bodyTemplate: "", cursorParam: "", nextCursorPath: "", nextLinkPath: "", login: blankLogin };

const pullBody = (f: PullForm) => ({
  url: f.url.trim(),
  ...(f.authHeader.trim() ? { authHeader: f.authHeader.trim() } : {}),
  ...(f.authValue.trim() ? { authValue: f.authValue.trim() } : {}),
  listPath: f.listPath.trim(),
  ...(f.sinceParam.trim() ? { sinceParam: f.sinceParam.trim() } : {}),
  sinceFormat: f.sinceFormat,
  ...(f.pageParam.trim() ? { pageParam: f.pageParam.trim() } : {}),
  ...(f.pageSizeParam.trim() ? { pageSizeParam: f.pageSizeParam.trim() } : {}),
  pageSize: Number(f.pageSize) || 100,
  firstPage: Number(f.firstPage) as 0 | 1,
  everyMinutes: Number(f.everyMinutes) || 30,
  method: f.method,
  ...(f.method === "POST" && f.bodyTemplate.trim() ? { bodyTemplate: f.bodyTemplate } : {}),
  ...(f.cursorParam.trim() ? { cursorParam: f.cursorParam.trim() } : {}),
  ...(f.nextCursorPath.trim() ? { nextCursorPath: f.nextCursorPath.trim() } : {}),
  ...(f.nextLinkPath.trim() ? { nextLinkPath: f.nextLinkPath.trim() } : {}),
  ...loginBody(f.login),
});

/** Connect a CRM by its own API: the address, the key, where the list is, then how its fields map. */
export function PullDialog({ source, open, onOpenChange }: { source?: LeadSourceDTO; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspace } = useWorkspace();
  const qc = useQueryClient();
  const editing = Boolean(source);
  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState<PullForm>(() =>
    source?.pull
      ? {
          name: source.name,
          url: source.pull.url.startsWith("http") ? source.pull.url : `https://${source.pull.url}`,
          authHeader: source.pull.authHeader ?? "",
          authValue: "",
          listPath: source.pull.listPath,
          sinceParam: source.pull.sinceParam ?? "",
          sinceFormat: source.pull.sinceFormat,
          pageParam: source.pull.pageParam ?? "",
          pageSizeParam: source.pull.pageSizeParam ?? "",
          pageSize: String(source.pull.pageSize),
          firstPage: String(source.pull.firstPage) as "0" | "1",
          everyMinutes: String(source.pull.everyMinutes),
          method: source.pull.method ?? "GET",
          bodyTemplate: source.pull.bodyTemplate ?? "",
          cursorParam: source.pull.cursorParam ?? "",
          nextCursorPath: source.pull.nextCursorPath ?? "",
          nextLinkPath: source.pull.nextLinkPath ?? "",
          login: loginFrom(source.pull),
        }
      : blankPull,
  );
  const [draft, setDraft] = useState<Draft>(() => toDraft(source?.fieldMap));
  const [sample, setSample] = useState("");
  const [test, setTest] = useState<PullTestDTO | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof PullForm>(k: K, v: PullForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function runTest() {
    setTesting(true);
    setTest(null);
    try {
      const r = await api<PullTestDTO>(`/workspaces/${workspace.id}/lead-sources/pull/test`, {
        method: "POST",
        body: { pull: pullBody(form), fieldMap: toMap(draft), ...(source ? { sourceId: source.id } : {}) },
      });
      setTest(r);
      if (r.ok && r.sample) setSample(JSON.stringify(r.sample, null, 2));
    } catch (err) {
      toastError(err);
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      if (source) {
        await api(`/workspaces/${workspace.id}/lead-sources/${source.id}/pull`, { method: "PUT", body: pullBody(form) });
        await api(`/workspaces/${workspace.id}/lead-sources/${source.id}/mapping`, { method: "PUT", body: toMap(draft) });
        toast.success("Saved", { description: "The next read uses these settings." });
      } else {
        await api(`/workspaces/${workspace.id}/lead-sources/pull`, { method: "POST", body: { name: form.name.trim(), pull: pullBody(form), fieldMap: toMap(draft) } });
        toast.success("CRM connected", { description: "Reading its leads now. New ones show up under Leads → CRM & website." });
      }
      await qc.invalidateQueries({ queryKey: sourcesKey(workspace.id) });
      onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  const ready = form.url.trim().length > 8 && (editing || form.name.trim().length >= 2);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Settings · ${source?.name}` : "Connect a CRM by its API"}</DialogTitle>
          <DialogDescription>
            {step === 1 ? "We read the CRM's leads endpoint on a schedule. You need its API address and a key." : "Match the CRM's fields to ours, using the lead from the test."}
          </DialogDescription>
        </DialogHeader>

        {step === 1 ? (
          <div className="space-y-4">
            {!editing && (
              <FormField id="pull-name" label="Name">
                <Input id="pull-name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Client X's CRM" maxLength={60} autoFocus />
              </FormField>
            )}
            <FormField id="pull-url" label="Leads address (API URL)" hint="The address that returns the leads as JSON. It must start with https://.">
              <Input id="pull-url" value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://api.theircrm.com/v1/leads" className="font-mono text-xs" autoComplete="off" spellCheck={false} />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="pull-auth-header" label="Key goes in this header" hint="Usually Authorization or X-Api-Key.">
                <Input id="pull-auth-header" value={form.authHeader} onChange={(e) => set("authHeader", e.target.value)} placeholder="Authorization" autoComplete="off" />
              </FormField>
              <FormField id="pull-auth-value" label="Key" hint={source?.pull?.hasSecret ? "Saved. Leave empty to keep it." : "Include the word if there is one, e.g. Bearer abc123."}>
                <Input id="pull-auth-value" type="password" value={form.authValue} onChange={(e) => set("authValue", e.target.value)} placeholder={source?.pull?.hasSecret ? "••••••••" : "Bearer …"} autoComplete="off" />
              </FormField>
            </div>
            <LoginFields value={form.login} onChange={(login) => setForm((f) => ({ ...f, login }))} idPrefix="pull" />
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <FormField id="pull-method" label="Request type">
                <select id="pull-method" value={form.method} onChange={(e) => set("method", e.target.value as PullForm["method"])} className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm">
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                </select>
              </FormField>
              {form.method === "POST" && (
                <FormField id="pull-body" label="Body (JSON)" hint={'Use {{since}}, {{page}}, {{pageSize}} and {{cursor}}. Put quotes around text ones, e.g. "{{since}}".'}>
                  <Textarea id="pull-body" value={form.bodyTemplate} onChange={(e) => set("bodyTemplate", e.target.value)} rows={3} spellCheck={false} className="font-mono text-xs" placeholder={'{"filter": {"modified_after": "{{since}}"}, "page": {{page}}, "limit": {{pageSize}}}'} />
                </FormField>
              )}
            </div>
            <FormField id="pull-list" label="Where is the list of leads?" hint={'In the answer, e.g. "data.items" or "results". Leave empty if the answer is the list itself.'}>
              <Input id="pull-list" value={form.listPath} onChange={(e) => set("listPath", e.target.value)} placeholder="data.items" className="font-mono text-xs" autoComplete="off" spellCheck={false} />
            </FormField>
            <details className="rounded-lg border px-3 py-2.5 text-sm">
              <summary className="cursor-pointer font-semibold">More options: only new leads, paging, how often</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <FormField id="pull-since" label="Only changed since (parameter)" hint="e.g. updated_since. Saves reading everything each time.">
                  <Input id="pull-since" value={form.sinceParam} onChange={(e) => set("sinceParam", e.target.value)} placeholder="updated_since" autoComplete="off" />
                </FormField>
                <FormField id="pull-since-format" label="Date format">
                  <select id="pull-since-format" value={form.sinceFormat} onChange={(e) => set("sinceFormat", e.target.value as PullForm["sinceFormat"])} className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm">
                    <option value="iso">2026-12-01T10:30:00Z</option>
                    <option value="unix">Unix seconds</option>
                    <option value="unix_ms">Unix milliseconds</option>
                  </select>
                </FormField>
                <FormField id="pull-page" label="Page parameter" hint="e.g. page. Empty if there is one page.">
                  <Input id="pull-page" value={form.pageParam} onChange={(e) => set("pageParam", e.target.value)} placeholder="page" autoComplete="off" />
                </FormField>
                <FormField id="pull-size-param" label="Page size parameter">
                  <Input id="pull-size-param" value={form.pageSizeParam} onChange={(e) => set("pageSizeParam", e.target.value)} placeholder="limit" autoComplete="off" />
                </FormField>
                <FormField id="pull-size" label="Leads per page">
                  <Input id="pull-size" type="number" min={10} max={200} value={form.pageSize} onChange={(e) => set("pageSize", e.target.value)} />
                </FormField>
                <FormField id="pull-first" label="First page number">
                  <select id="pull-first" value={form.firstPage} onChange={(e) => set("firstPage", e.target.value as "0" | "1")} className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm">
                    <option value="1">1</option>
                    <option value="0">0</option>
                  </select>
                </FormField>
                <FormField id="pull-cursor" label="Cursor parameter" hint="For CRMs that give a 'next' marker instead of page numbers.">
                  <Input id="pull-cursor" value={form.cursorParam} onChange={(e) => set("cursorParam", e.target.value)} placeholder="cursor" autoComplete="off" />
                </FormField>
                <FormField id="pull-next-cursor" label="Next cursor is at" hint='In the answer, e.g. "meta.next_cursor".'>
                  <Input id="pull-next-cursor" value={form.nextCursorPath} onChange={(e) => set("nextCursorPath", e.target.value)} placeholder="meta.next_cursor" className="font-mono text-xs" autoComplete="off" spellCheck={false} />
                </FormField>
                <FormField id="pull-next-link" label="Or: next page link is at" hint="When the answer carries the full address of the next page.">
                  <Input id="pull-next-link" value={form.nextLinkPath} onChange={(e) => set("nextLinkPath", e.target.value)} placeholder="links.next" className="font-mono text-xs" autoComplete="off" spellCheck={false} />
                </FormField>
                <FormField id="pull-every" label="Read every (minutes)" hint="1 to 1440.">
                  <Input id="pull-every" type="number" min={1} max={1440} value={form.everyMinutes} onChange={(e) => set("everyMinutes", e.target.value)} />
                </FormField>
              </div>
            </details>

            <div className="space-y-2">
              <Button type="button" variant="secondary" onClick={() => void runTest()} disabled={testing || !ready}>
                {testing && <Loader2 className="animate-spin" />} Test the connection
              </Button>
              {test && (
                <p className={cn("flex items-start gap-2 rounded-lg px-3 py-2 text-[0.8125rem]", test.ok ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive")} role="status">
                  {test.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  <span className="text-foreground">{test.ok ? (test.message ?? `Connected. The first page has ${test.found} lead${test.found === 1 ? "" : "s"}.`) : test.message}</span>
                </p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={() => setStep(2)} disabled={!ready}>Next: map the fields</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <MappingEditor draft={draft} onDraft={setDraft} sample={sample} onSample={setSample} />
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
              <Button loading={saving} onClick={() => void save()}>{editing ? "Save" : "Connect and read leads"}</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface WriteForm {
  url: string;
  method: "PATCH" | "PUT" | "POST";
  bodyTemplate: string;
  statusOut: Record<string, string>;
  authHeader: string;
  authValue: string;
  login: LoginForm;
}

const STAGES = ["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"] as const;

/** Send a lead's stage, value and note back to the CRM record it came from, in the CRM's own words. */
export function WriteBackDialog({ source, open, onOpenChange }: { source: LeadSourceDTO; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspace } = useWorkspace();
  const qc = useQueryClient();
  const w = source.write;
  const reads = source.kind === "PULL";
  const [form, setForm] = useState<WriteForm>(() => {
    // Offer their own stage words from the mapping, so most people only check them.
    const fromMap: Record<string, string> = {};
    for (const [theirs, ours] of Object.entries(source.fieldMap?.statusMap ?? {})) if (!fromMap[ours]) fromMap[ours] = theirs;
    return {
      url: w?.url.startsWith("http") ? w.url : w ? `https://${w.url}` : source.pull ? `${source.pull.url.startsWith("http") ? source.pull.url : `https://${source.pull.url}`}/{{id}}` : "https://",
      method: w?.method ?? "PATCH",
      bodyTemplate: w?.bodyTemplate ?? '{\n  "stage": "{{status}}",\n  "deal_value": {{value}},\n  "notes": "{{note}}"\n}',
      statusOut: { ...fromMap, ...(w?.statusOut ?? {}) },
      authHeader: w?.authHeader ?? "Authorization",
      authValue: "",
      login: loginFrom(w),
    };
  });
  const [preview, setPreview] = useState<WritePreviewDTO | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof WriteForm>(k: K, v: WriteForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const body = () => ({
    url: form.url.trim(),
    method: form.method,
    bodyTemplate: form.bodyTemplate,
    statusOut: Object.fromEntries(Object.entries(form.statusOut).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])),
    sameAuth: reads,
    ...(reads ? {} : { ...(form.authHeader.trim() ? { authHeader: form.authHeader.trim() } : {}), ...(form.authValue.trim() ? { authValue: form.authValue.trim() } : {}), ...loginBody(form.login) }),
  });

  async function check() {
    setChecking(true);
    try {
      const { authValue: _v, ...safe } = body() as ReturnType<typeof body> & { authValue?: string };
      void _v;
      setPreview(await api<WritePreviewDTO>(`/workspaces/${workspace.id}/lead-sources/write/preview`, { method: "POST", body: { write: safe } }));
    } catch (err) {
      toastError(err);
    } finally {
      setChecking(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      await api(`/workspaces/${workspace.id}/lead-sources/${source.id}/write`, { method: "PUT", body: body() });
      toast.success("Changes will be sent back", { description: "When someone changes a lead's stage, value or note here, the CRM record is updated." });
      await qc.invalidateQueries({ queryKey: sourcesKey(workspace.id) });
      onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  async function turnOff() {
    setSaving(true);
    try {
      await api(`/workspaces/${workspace.id}/lead-sources/${source.id}/write`, { method: "DELETE" });
      toast.success("No longer sending changes back");
      await qc.invalidateQueries({ queryKey: sourcesKey(workspace.id) });
      onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Send changes back · {source.name}</DialogTitle>
          <DialogDescription>
            When someone here moves a lead to another stage or edits its value or note, we update that lead in the CRM. The CRM needs an API that updates a record.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <FormField id="write-method" label="Request type">
              <select id="write-method" value={form.method} onChange={(e) => set("method", e.target.value as WriteForm["method"])} className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm">
                <option value="PATCH">PATCH</option>
                <option value="PUT">PUT</option>
                <option value="POST">POST</option>
              </select>
            </FormField>
            <FormField id="write-url" label="Update address" hint="{{id}} becomes the CRM's own id for the lead.">
              <Input id="write-url" value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://api.theircrm.com/v1/leads/{{id}}" className="font-mono text-xs" autoComplete="off" spellCheck={false} />
            </FormField>
          </div>
          <FormField id="write-body" label="What to send (JSON)" hint={'Fill-ins: {{status}}, {{value}}, {{note}}, {{name}}, {{email}}, {{phone}}. Put quotes around text ones; {{value}} takes none.'}>
            <Textarea id="write-body" value={form.bodyTemplate} onChange={(e) => set("bodyTemplate", e.target.value)} rows={6} spellCheck={false} className="font-mono text-xs" />
          </FormField>
          <div>
            <h3 className="text-sm font-bold">What the CRM calls each stage</h3>
            <p className="mb-2 text-[0.8125rem] text-muted-foreground">Leave one empty to send our word.</p>
            <div className="grid gap-2 sm:grid-cols-5">
              {STAGES.map((st) => (
                <label key={st} className="grid gap-1 text-[0.8125rem]">
                  <span className="font-semibold">{STATUS_LABEL[st]}</span>
                  <Input value={form.statusOut[st] ?? ""} onChange={(e) => set("statusOut", { ...form.statusOut, [st]: e.target.value })} placeholder={STATUS_LABEL[st]} className="h-9" autoComplete="off" />
                </label>
              ))}
            </div>
          </div>
          {reads ? (
            <p className="rounded-lg bg-sunken px-3 py-2 text-[0.8125rem] text-muted-foreground">This uses the same key and login as reading the CRM.</p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField id="write-auth-header" label="Key goes in this header">
                  <Input id="write-auth-header" value={form.authHeader} onChange={(e) => set("authHeader", e.target.value)} placeholder="Authorization" autoComplete="off" />
                </FormField>
                <FormField id="write-auth-value" label="Key" hint={w?.hasSecret ? "Saved. Leave empty to keep it." : "Include the word if there is one, e.g. Bearer abc123."}>
                  <Input id="write-auth-value" type="password" value={form.authValue} onChange={(e) => set("authValue", e.target.value)} placeholder={w?.hasSecret ? "••••••••" : "Bearer …"} autoComplete="off" />
                </FormField>
              </div>
              <LoginFields value={form.login} onChange={(login) => set("login", login)} idPrefix="write" />
            </>
          )}
          <div className="space-y-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => void check()} disabled={checking || form.url.trim().length < 9}>
              {checking && <Loader2 className="animate-spin" />} Show what would be sent
            </Button>
            {preview && (
              <div className={cn("rounded-lg px-3 py-2.5 text-[0.8125rem]", preview.ok ? "border bg-card" : "bg-destructive-soft text-destructive")} role="status">
                {preview.ok ? (
                  <>
                    <p className="mb-1 font-semibold">For a sample lead (qualified, ₹25,000):</p>
                    <pre className="overflow-x-auto font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{`${preview.method} ${preview.url}\n${preview.body}`}</pre>
                  </>
                ) : (
                  preview.message
                )}
              </div>
            )}
          </div>
        </div>
        <DialogFooter className="sm:justify-between">
          {w ? (
            <Button variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => void turnOff()} disabled={saving}>Turn off</Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button loading={saving} onClick={() => void save()}>{w ? "Save" : "Turn on"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Ready-to-paste code for the CRM's developer, in the languages they are likely to use. */
export function CodeSamples({ url, secret }: { url: string; secret: string }) {
  const [tab, setTab] = useState<"curl" | "node" | "python" | "zapier">("curl");
  const body = `{
  "id": "CRM-1001",
  "name": "Asha Verma",
  "phone": "+919800000000",
  "email": "asha@example.com",
  "status": "qualified",
  "value": 25000
}`;
  const samples = {
    curl: `curl -X POST ${url} \\
  -H "Authorization: Bearer ${secret}" \\
  -H "Content-Type: application/json" \\
  -d '${body.replace(/\n\s*/g, " ")}'`,
    node: `await fetch("${url}", {
  method: "POST",
  headers: { Authorization: "Bearer ${secret}", "Content-Type": "application/json" },
  body: JSON.stringify(${body.replace(/\n/g, "\n  ")}),
});`,
    python: `import requests

requests.post(
    "${url}",
    headers={"Authorization": "Bearer ${secret}"},
    json={"id": "CRM-1001", "name": "Asha Verma", "phone": "+919800000000",
          "email": "asha@example.com", "status": "qualified", "value": 25000},
)`,
    zapier: `In Zapier, Make or n8n add a "Webhook / HTTP request" step:
  Method: POST
  URL: ${url}
  Header: Authorization = Bearer ${secret}
  Body: JSON, and map the CRM's fields into it.
If the tool only takes a URL, use the address with the key at the end.`,
  } as const;
  const labels = { curl: "curl", node: "Node.js", python: "Python", zapier: "Zapier / Make" } as const;
  return (
    <div className="space-y-2">
      <div role="tablist" aria-label="Code language" className="flex flex-wrap gap-1">
        {(Object.keys(samples) as (keyof typeof samples)[]).map((k) => (
          <Button key={k} role="tab" aria-selected={tab === k} type="button" size="sm" variant={tab === k ? "secondary" : "ghost"} onClick={() => setTab(k)}>{labels[k]}</Button>
        ))}
      </div>
      <pre className="select-all overflow-x-auto rounded-lg bg-sunken px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre" data-testid="code-sample">{samples[tab]}</pre>
      <p className="text-xs text-muted-foreground">
        If the CRM uses its own field names, send them as they are and use <strong>Map fields</strong> afterwards. No need to change the CRM.
      </p>
    </div>
  );
}
