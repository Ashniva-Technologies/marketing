"use client";

import {
  LEAD_MAP_LABELS,
  LEAD_MAP_TARGETS,
  LEAD_STATUSES,
  type LeadFieldMap,
  type LeadMapPreviewDTO,
  type LeadMapTarget,
  type LeadSourceDTO,
  type PullTestDTO,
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
  stages: { theirs: string; ours: (typeof LEAD_STATUSES)[number] }[];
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
                onChange={(e) => onDraft({ ...draft, stages: draft.stages.map((x, j) => (j === i ? { ...x, ours: e.target.value as Draft["stages"][number]["ours"] } : x)) })}
                className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {LEAD_STATUSES.map((st) => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}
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
}

const blankPull: PullForm = { name: "", url: "https://", authHeader: "Authorization", authValue: "", listPath: "", sinceParam: "", sinceFormat: "iso", pageParam: "", pageSizeParam: "", pageSize: "100", firstPage: "1", everyMinutes: "30" };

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
            <FormField id="pull-list" label="Where is the list of leads?" hint={'In the answer, e.g. "data.items" or "results". Leave empty if the answer is the list itself.'}>
              <Input id="pull-list" value={form.listPath} onChange={(e) => set("listPath", e.target.value)} placeholder="data.items" className="font-mono text-xs" autoComplete="off" spellCheck={false} />
            </FormField>
            <details className="rounded-lg border px-3 py-2.5 text-sm">
              <summary className="cursor-pointer font-semibold">More options: only new leads, pages, how often</summary>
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
                <FormField id="pull-every" label="Read every (minutes)" hint="15 to 1440.">
                  <Input id="pull-every" type="number" min={15} max={1440} value={form.everyMinutes} onChange={(e) => set("everyMinutes", e.target.value)} />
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
