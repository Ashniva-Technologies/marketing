"use client";

import {
  ACCESS_HELP,
  MANUAL_ACCESS_GUIDES,
  ONBOARDING_FILE_KINDS,
  type ApiErrorBody,
  type OnboardingAccessEntry,
  type OnboardingFileKind,
  type OnboardingPublicDTO,
  type OnboardingStepDTO,
  type OnboardingStepKey,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, Circle, Clock3, Copy, ExternalLink, FileX, Loader2, Plus, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/states";
import { FormField } from "@/components/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { CURRENCY_LABELS, TIMEZONES } from "@/lib/timezones";
import { cn } from "@/lib/utils";

/** The onboarding API works on the app's host and on agency portal domains alike. */
async function call<T>(token: string, path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const res = await fetch(`/api/portal/onboarding/${token}${path}`, {
    method: opts.method ?? "GET",
    headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? "UNKNOWN", err?.message ?? "Something went wrong. Please try again.", err?.details);
  }
  return data as T;
}

const fieldErrors = (err: unknown) => (err instanceof ApiError ? (err.details ?? {}) : {});
const firstError = (details: Record<string, string[]>, key: string) => (details[key]?.[0] ? { message: details[key]![0] } : undefined);

const COUNTRIES = [
  ["IN", "India"], ["AE", "United Arab Emirates"], ["US", "United States"], ["GB", "United Kingdom"], ["SG", "Singapore"], ["AU", "Australia"], ["CA", "Canada"], ["SA", "Saudi Arabia"], ["NP", "Nepal"], ["BD", "Bangladesh"], ["LK", "Sri Lanka"], ["DE", "Germany"],
] as const;

function StatusIcon({ status }: { status: OnboardingStepDTO["status"] }) {
  if (status === "done") return <CheckCircle2 className="size-4 text-success" aria-label="Done" />;
  if (status === "skipped") return <CheckCircle2 className="size-4 text-muted-foreground" aria-label="Skipped" />;
  if (status === "waiting") return <Clock3 className="size-4 text-warning" aria-label="Waiting" />;
  return <Circle className="size-4 text-muted-foreground" aria-label="To do" />;
}

/** The client's onboarding, opened from the agency's link. No sign-in. */
export function OnboardingWizard({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const key = ["onboarding-public", token];
  const q = useQuery({ queryKey: key, queryFn: () => call<OnboardingPublicDTO>(token, ""), retry: false });
  const [active, setActive] = useState<OnboardingStepKey | null>(null);

  if (q.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background px-5">
        <EmptyState className="surface-card w-full max-w-md" icon={FileX} title="This link isn't valid any more" description={q.error.message} />
      </div>
    );
  }
  if (!q.data) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading" className="mx-auto max-w-5xl space-y-4 px-5 py-10">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }
  const d = q.data;
  const set = (next: OnboardingPublicDTO) => queryClient.setQueryData(key, next);
  const firstOpen = d.steps.find((s) => s.status === "todo" || s.status === "waiting")?.key ?? d.steps[0]!.key;
  const current = active ?? firstOpen;
  const goNext = (next: OnboardingPublicDTO) => {
    set(next);
    const idx = next.steps.findIndex((s) => s.key === current);
    const after = next.steps.slice(idx + 1).find((s) => s.status === "todo") ?? next.steps.find((s) => s.status === "todo");
    if (after) setActive(after.key);
  };
  const style = { "--primary": d.agency.color, "--ring": d.agency.color } as React.CSSProperties;
  const props = { token, data: d, onSaved: goNext, onChange: set };

  return (
    <div className="min-h-svh bg-background" style={style}>
      <header className="border-b border-border/60 bg-card/60">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
          {d.agency.hasLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/portal/onboarding/${token}/logo`} alt={d.agency.name} className="max-h-8 max-w-[180px] object-contain" />
          ) : (
            <span className="text-base font-extrabold tracking-[-0.01em]" style={{ color: d.agency.color }}>
              {d.agency.name}
            </span>
          )}
          {d.agency.supportEmail && (
            <a className="text-[0.8125rem] font-semibold text-muted-foreground hover:text-foreground" href={`mailto:${d.agency.supportEmail}`}>
              Need help? {d.agency.supportEmail}
            </a>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-5 py-8">
        <div className="space-y-2 animate-rise">
          <h1 className="type-page-title text-foreground">{d.contactName ? `Welcome, ${d.contactName.split(" ")[0]}` : "Welcome"}</h1>
          <p className="text-[0.9375rem] text-muted-foreground">
            Let&apos;s set up <strong className="text-foreground">{d.clientName}</strong> with {d.agency.name}. Everything saves as you go; you can close this page and come back with the same link until{" "}
            {new Date(d.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}.
          </p>
          <div className="flex items-center gap-3 pt-1">
            <Progress value={d.progress.pct} className="max-w-sm" aria-label="Progress" />
            <span className="text-[0.8125rem] font-semibold text-muted-foreground">
              {d.progress.done} of {d.progress.total} done
            </span>
          </div>
        </div>

        {d.completedAt ? (
          <SectionCard rise title="All done, thank you!" description={`${d.agency.name} has everything needed to start. You'll hear from them soon.`}>
            <p className="text-sm text-muted-foreground">To change anything now, contact {d.agency.supportEmail ?? "your agency"}.</p>
          </SectionCard>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start">
          <nav aria-label="Steps" className="surface-card flex gap-1 overflow-x-auto p-2 lg:sticky lg:top-6 lg:flex-col lg:overflow-visible">
            {d.steps.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setActive(s.key)}
                aria-current={current === s.key ? "step" : undefined}
                className={cn(
                  "flex h-10 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-sm whitespace-nowrap transition-colors",
                  current === s.key ? "bg-primary-soft font-bold text-primary-ink" : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <StatusIcon status={s.status} />
                <span className="flex-1">{s.label}</span>
                {!s.required && <span className="text-[0.6875rem] font-semibold text-muted-foreground">optional</span>}
              </button>
            ))}
          </nav>
          <div className="min-w-0" key={current}>
            {current === "business" && <BusinessStep {...props} />}
            {current === "goals" && <GoalsStep {...props} />}
            {current === "brand" && <BrandStep {...props} />}
            {current === "competitors" && <CompetitorsStep {...props} />}
            {current === "ad_access" && <AccessStep {...props} />}
            {current === "tracking" && <TrackingStep {...props} />}
            {current === "terms" && <TermsStep {...props} />}
          </div>
        </div>
      </main>
    </div>
  );
}

type StepProps = { token: string; data: OnboardingPublicDTO; onSaved: (d: OnboardingPublicDTO) => void; onChange: (d: OnboardingPublicDTO) => void };

function useSave(token: string, onDone: (d: OnboardingPublicDTO) => void) {
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const run = async (method: string, path: string, body?: unknown) => {
    setSaving(true);
    setErrors({});
    try {
      const next = await call<OnboardingPublicDTO>(token, path, { method, body });
      onDone(next);
      return next;
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(err instanceof Error ? err.message : "Couldn't save");
      return null;
    } finally {
      setSaving(false);
    }
  };
  return { saving, errors, run };
}

function Pick({ id, value, onChange, options, placeholder }: { id: string; value: string; onChange: (v: string) => void; options: readonly (readonly [string, string])[]; placeholder?: string }) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder={placeholder ?? "Choose"} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, label]) => (
          <SelectItem key={v} value={v}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function BusinessStep({ token, data, onSaved }: StepProps) {
  const b = data.business;
  const [f, setF] = useState({
    businessName: b?.businessName ?? data.clientName,
    legalName: b?.legalName ?? "",
    website: b?.website ?? "",
    industry: b?.industry ?? "",
    city: b?.city ?? "",
    country: b?.country ?? "IN",
    timezone: b?.timezone ?? "Asia/Kolkata",
    currency: b?.currency ?? "INR",
    gstin: b?.gstin ?? "",
    billingAddress: b?.billingAddress ?? "",
    billingEmail: b?.billingEmail ?? "",
  });
  const { saving, errors, run } = useSave(token, onSaved);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const text = (k: keyof typeof f, label: string, extra: Partial<React.ComponentProps<typeof Input>> = {}, hint?: string) => (
    <FormField id={`b-${k}`} label={label} error={firstError(errors, k)} hint={hint}>
      <Input id={`b-${k}`} value={f[k]} onChange={(e) => set(k)(e.target.value)} {...extra} />
    </FormField>
  );
  return (
    <SectionCard rise title="Business details" description="Who you are, where you sell, and how you're billed.">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run("PUT", "/business", f);
        }}
      >
        {text("businessName", "Business name", { required: true, autoComplete: "organization" })}
        {text("website", "Website", { placeholder: "https://example.com", inputMode: "url" })}
        {text("industry", "Industry", { placeholder: "e.g. Real estate, Education, D2C fashion" })}
        {text("city", "City", { autoComplete: "address-level2" })}
        <FormField id="b-country" label="Country" error={firstError(errors, "country")}>
          <Pick id="b-country" value={f.country} onChange={set("country")} options={COUNTRIES} />
        </FormField>
        <FormField id="b-timezone" label="Time zone" error={firstError(errors, "timezone")} hint="Reports and daily budgets follow this.">
          <Pick id="b-timezone" value={f.timezone} onChange={set("timezone")} options={TIMEZONES.map((t) => [t.id, t.label] as const)} />
        </FormField>
        <FormField id="b-currency" label="Currency" error={firstError(errors, "currency")}>
          <Pick id="b-currency" value={f.currency} onChange={set("currency")} options={data.currencies.map((c) => [c, CURRENCY_LABELS[c] ?? c] as const)} />
        </FormField>
        {text("gstin", "GSTIN (optional)", { placeholder: "27ABCDE1234F1Z5", maxLength: 15, className: "uppercase" }, "For GST invoices. Leave empty if you don't have one.")}
        {text("legalName", "Legal name for invoices (optional)")}
        {text("billingEmail", "Billing email (optional)", { type: "email", autoComplete: "email" })}
        <FormField id="b-billingAddress" label="Billing address (optional)" className="sm:col-span-2" error={firstError(errors, "billingAddress")}>
          <Textarea id="b-billingAddress" rows={2} value={f.billingAddress} onChange={(e) => set("billingAddress")(e.target.value)} />
        </FormField>
        <div className="sm:col-span-2">
          <Button type="submit" loading={saving}>
            Save and continue
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}

function GoalsStep({ token, data, onSaved }: StepProps) {
  const g = data.goals;
  const currency = data.business?.currency ?? "INR";
  const [f, setF] = useState({ monthlyBudget: g?.monthlyBudget?.toString() ?? "", targetLeads: g?.targetLeads?.toString() ?? "", targetCpl: g?.targetCpl?.toString() ?? "", targetRoas: g?.targetRoas?.toString() ?? "", notes: g?.notes ?? "" });
  const { saving, errors, run } = useSave(token, onSaved);
  const n = (v: string) => (v.trim() === "" ? null : Number(v));
  const field = (k: "monthlyBudget" | "targetLeads" | "targetCpl" | "targetRoas", label: string, hint: string) => (
    <FormField id={`g-${k}`} label={label} hint={hint} error={firstError(errors, k)}>
      <Input id={`g-${k}`} type="number" min={0} step="any" inputMode="decimal" value={f[k]} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} />
    </FormField>
  );
  return (
    <SectionCard rise title="Goals" description="What a good month looks like. Fill in what you know; your agency tracks progress against these.">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run("PUT", "/goals", { monthlyBudget: n(f.monthlyBudget), targetLeads: n(f.targetLeads), targetCpl: n(f.targetCpl), targetRoas: n(f.targetRoas), notes: f.notes });
        }}
      >
        {field("monthlyBudget", `Monthly ad budget (${currency})`, "Total across all platforms.")}
        {field("targetLeads", "Leads per month", "Enquiries, sign-ups or calls.")}
        {field("targetCpl", `Target cost per lead (${currency})`, "The most you'd pay for one lead.")}
        {field("targetRoas", "Target ROAS (×)", "For online sales: 4 = ₹4 of sales for each ₹1 of ads.")}
        <FormField id="g-notes" label="Anything else? (optional)" className="sm:col-span-2">
          <Textarea id="g-notes" rows={3} value={f.notes} onChange={(e) => setF((p) => ({ ...p, notes: e.target.value }))} placeholder="Seasonal peaks, products to push, areas to target…" />
        </FormField>
        {errors._?.[0] && <p className="text-xs font-semibold text-destructive sm:col-span-2">{errors._[0]}</p>}
        <div className="sm:col-span-2">
          <Button type="submit" loading={saving}>
            Save and continue
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}

function BrandStep({ token, data, onSaved, onChange }: StepProps) {
  const queryClient = useQueryClient();
  const [colors, setColors] = useState<string[]>(data.brand?.colors ?? []);
  const [fonts, setFonts] = useState(data.brand?.fonts.join(", ") ?? "");
  const [guidelines, setGuidelines] = useState(data.brand?.guidelines ?? "");
  const [uploading, setUploading] = useState<OnboardingFileKind | null>(null);
  const { saving, run } = useSave(token, onSaved);
  const refresh = async () => onChange(await call<OnboardingPublicDTO>(token, ""));

  async function upload(kind: OnboardingFileKind, files: FileList | null) {
    if (!files?.length) return;
    const spec = ONBOARDING_FILE_KINDS[kind];
    for (const f of Array.from(files)) {
      if (f.size > spec.maxBytes) return void toast.error(`${f.name} is over ${Math.round(spec.maxBytes / 1024 / 1024)} MB.`);
    }
    const form = new FormData();
    form.append("kind", kind);
    for (const f of Array.from(files)) form.append("files", f);
    setUploading(kind);
    try {
      await call(token, "/files", { method: "POST", form });
      await refresh();
      toast.success("Uploaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(null);
      void queryClient.invalidateQueries({ queryKey: ["onboarding-public", token] });
    }
  }
  async function remove(id: string) {
    try {
      await call(token, `/files/${id}`, { method: "DELETE" });
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't remove");
    }
  }

  return (
    <SectionCard rise title="Brand kit" description="So ads look like you. Upload what you have; skip what you don't.">
      <div className="space-y-6">
        {(Object.keys(ONBOARDING_FILE_KINDS) as OnboardingFileKind[]).map((kind) => (
          <FileGroup key={kind} token={token} kind={kind} files={data.files.filter((f) => f.kind === kind)} busy={uploading === kind} onUpload={(fl) => upload(kind, fl)} onRemove={remove} />
        ))}
        <div className="space-y-2">
          <p className="text-[13px] font-semibold">Brand colours</p>
          <div className="flex flex-wrap items-center gap-2">
            {colors.map((c, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card py-1 pr-1.5 pl-1">
                <input type="color" aria-label={`Colour ${i + 1}`} value={c} onChange={(e) => setColors((p) => p.map((x, j) => (j === i ? e.target.value : x)))} className="size-6 cursor-pointer rounded-full border-0 bg-transparent p-0" />
                <code className="text-xs">{c}</code>
                <button type="button" aria-label="Remove colour" onClick={() => setColors((p) => p.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-foreground">
                  <X className="size-3.5" />
                </button>
              </span>
            ))}
            {colors.length < 8 && (
              <Button type="button" variant="outline" size="sm" onClick={() => setColors((p) => [...p, "#000000"])}>
                <Plus /> Add colour
              </Button>
            )}
          </div>
        </div>
        <FormField id="brand-fonts" label="Fonts" hint="Names, separated by commas, e.g. Poppins, Playfair Display.">
          <Input id="brand-fonts" value={fonts} onChange={(e) => setFonts(e.target.value)} />
        </FormField>
        <FormField id="brand-guidelines" label="Brand guidelines or notes">
          <Textarea id="brand-guidelines" rows={4} value={guidelines} onChange={(e) => setGuidelines(e.target.value)} placeholder="Tone of voice, words to avoid, how the logo should be used…" />
        </FormField>
        <Button
          loading={saving}
          onClick={() =>
            void run("PUT", "/brand", {
              colors: colors.map((c) => c.toLowerCase()),
              fonts: fonts.split(",").map((s) => s.trim()).filter(Boolean),
              guidelines,
            })
          }
        >
          Save and continue
        </Button>
      </div>
    </SectionCard>
  );
}

function FileGroup({ token, kind, files, busy, onUpload, onRemove }: { token: string; kind: OnboardingFileKind; files: OnboardingPublicDTO["files"]; busy: boolean; onUpload: (f: FileList | null) => void; onRemove: (id: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const spec = ONBOARDING_FILE_KINDS[kind];
  const accept = kind === "font" ? ".ttf,.otf,.woff,.woff2" : spec.types.join(",");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold">
          {spec.label} <span className="font-normal text-muted-foreground">· up to {spec.max}, {Math.round(spec.maxBytes / 1024 / 1024)} MB each</span>
        </p>
        <input ref={ref} type="file" hidden multiple={spec.max > 1} accept={accept} onChange={(e) => { onUpload(e.target.files); e.target.value = ""; }} />
        <Button type="button" variant="outline" size="sm" disabled={busy || files.length >= spec.max} onClick={() => ref.current?.click()}>
          {busy ? <Loader2 className="animate-spin" /> : <Upload />} Upload
        </Button>
      </div>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((f) => (
            <li key={f.id} className="surface-sunken flex items-center gap-2 rounded-lg py-1.5 pr-2 pl-1.5 text-xs">
              {f.mimeType.startsWith("image/") && f.mimeType !== "image/svg+xml" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/portal/onboarding/${token}/files/${f.id}`} alt="" className="size-8 rounded object-cover" />
              ) : null}
              <span className="max-w-[160px] truncate">{f.name}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onRemove(f.id)} className="text-muted-foreground hover:text-destructive">
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CompetitorsStep({ token, data, onSaved }: StepProps) {
  const [rows, setRows] = useState(data.competitors.length ? data.competitors.map((c) => ({ name: c.name, website: c.website ?? "", notes: c.notes ?? "" })) : [{ name: "", website: "", notes: "" }]);
  const { saving, errors, run } = useSave(token, onSaved);
  const filled = rows.filter((r) => r.name.trim());
  return (
    <SectionCard rise title="Competitors" description="Who else your customers look at. Helps with research and targeting.">
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto]">
            <Input aria-label="Competitor name" placeholder="Name" value={r.name} onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <Input aria-label="Website" placeholder="Website (optional)" value={r.website} onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, website: e.target.value } : x)))} />
            <Input aria-label="Notes" placeholder="What they do well (optional)" value={r.notes} onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, notes: e.target.value } : x)))} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => setRows((p) => p.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        {Object.keys(errors).length > 0 && <p className="text-xs font-semibold text-destructive">Check the websites: use addresses like https://example.com.</p>}
        <div className="flex flex-wrap gap-2.5">
          {rows.length < 20 && (
            <Button type="button" variant="outline" size="sm" onClick={() => setRows((p) => [...p, { name: "", website: "", notes: "" }])}>
              <Plus /> Add another
            </Button>
          )}
          <Button size="sm" loading={saving} onClick={() => void run("PUT", "/competitors", { competitors: filled })}>
            {filled.length ? "Save and continue" : "We'd rather skip this"}
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}

function AccessBadge({ entry }: { entry?: OnboardingAccessEntry }) {
  const s = entry?.status ?? "not_started";
  const map: Record<string, [string, React.ComponentProps<typeof Badge>["variant"]]> = {
    not_started: ["Not started", "secondary"],
    requested: ["Sending request…", "info"],
    pending: ["Waiting for you to accept", "warning"],
    granted: ["Access given", "success"],
    attached: ["Connected", "success"],
    refused: ["Declined", "destructive"],
    failed: ["Follow the steps below", "warning"],
    manual_done: ["You marked it done", "info"],
  };
  const [label, variant] = map[s] ?? ["", "secondary"];
  return <Badge variant={variant}>{label}</Badge>;
}

function CopyId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold"
      onClick={async () => {
        if (await copyText(value)) {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }
      }}
    >
      {value} {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
    </button>
  );
}

function AccessStep({ token, data, onChange }: StepProps) {
  const a = data.access;
  const ids = data.agencyIds;
  const [metaAccount, setMetaAccount] = useState(a.META?.accountId ?? "");
  const [metaPage, setMetaPage] = useState(a.META?.pageId ?? "");
  const [googleId, setGoogleId] = useState(a.GOOGLE?.accountId ? a.GOOGLE.accountId.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3") : "");
  const manualPlatforms = data.platforms.filter((p): p is keyof typeof MANUAL_ACCESS_GUIDES => p in MANUAL_ACCESS_GUIDES);
  const { saving, errors, run } = useSave(token, onChange);
  const [checking, setChecking] = useState(false);
  const email = ids.agencyEmail ?? "your agency's email";

  const submit = (extra: Record<string, unknown> = {}) =>
    run("PUT", "/access", {
      ...(data.platforms.includes("META") && metaAccount ? { meta: { adAccountId: metaAccount, pageId: metaPage } } : {}),
      ...(data.platforms.includes("GOOGLE") && googleId ? { google: { customerId: googleId } } : {}),
      ...extra,
    });

  return (
    <SectionCard
      rise
      title="Ad account access"
      description="Give your agency access to run ads. You stay the owner, and can remove access any time."
      action={
        <Button
          variant="outline"
          size="sm"
          loading={checking}
          onClick={async () => {
            setChecking(true);
            try {
              onChange(await call<OnboardingPublicDTO>(token, "/access/check", { method: "POST" }));
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Couldn't check");
            } finally {
              setChecking(false);
            }
          }}
        >
          <RefreshCw /> Check access
        </Button>
      }
    >
      <div className="space-y-5">
        {data.platforms.includes("META") && (
          <div className="surface-sunken space-y-3 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">Meta (Facebook &amp; Instagram)</p>
              <AccessBadge entry={a.META} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="meta-acct" label="Ad account ID" hint="In Ads Manager, the number after act= in the address." error={firstError(errors, "meta.adAccountId")}>
                <Input id="meta-acct" value={metaAccount} onChange={(e) => setMetaAccount(e.target.value)} placeholder="act_1234567890" />
              </FormField>
              <FormField id="meta-page" label="Facebook Page ID (optional)" hint="Page → About → Page transparency." error={firstError(errors, "meta.pageId")}>
                <Input id="meta-page" value={metaPage} onChange={(e) => setMetaPage(e.target.value)} inputMode="numeric" />
              </FormField>
            </div>
            {a.META?.status === "pending" && (
              <p className="text-sm">
                Request sent. Accept it in Meta Business settings →{" "}
                <a className="font-semibold text-primary underline-offset-2 hover:underline" href={ACCESS_HELP.metaRequests} target="_blank" rel="noreferrer">
                  Requests <ExternalLink className="inline size-3" />
                </a>
                .
              </p>
            )}
            {(!ids.metaApi || a.META?.manual) && ids.metaBusinessId && (
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                {a.META?.error && <li className="list-none text-warning">{a.META.error}</li>}
                <li>
                  Open{" "}
                  <a className="font-semibold text-primary underline-offset-2 hover:underline" href={ACCESS_HELP.metaPartners} target="_blank" rel="noreferrer">
                    Business settings → Partners <ExternalLink className="inline size-3" />
                  </a>
                  .
                </li>
                <li>Click Add → &quot;Give a partner access to your assets&quot;.</li>
                <li>
                  Enter your agency&apos;s Business ID <CopyId value={ids.metaBusinessId} />.
                </li>
                <li>Choose your ad account (Manage campaigns) and your Page, then save.</li>
              </ol>
            )}
          </div>
        )}

        {data.platforms.includes("GOOGLE") && (
          <div className="surface-sunken space-y-3 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">Google Ads</p>
              <AccessBadge entry={a.GOOGLE} />
            </div>
            <FormField id="g-cid" label="Google Ads customer ID" hint="Top right of Google Ads, like 123-456-7890." error={firstError(errors, "google.customerId")}>
              <Input id="g-cid" value={googleId} onChange={(e) => setGoogleId(e.target.value)} placeholder="123-456-7890" className="max-w-xs" />
            </FormField>
            {a.GOOGLE?.status === "pending" && (
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                <li>Sign in to Google Ads (or open the invitation email and click Accept request).</li>
                <li>Admin → Access and security → Managers tab.</li>
                <li>
                  Under Link requests, click <strong>Accept</strong> for {ids.googleManagerId ? <CopyId value={ids.googleManagerId.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3")} /> : "your agency"}.{" "}
                  <a className="text-primary underline-offset-2 hover:underline" href={ACCESS_HELP.googleAccept} target="_blank" rel="noreferrer">
                    Google&apos;s guide <ExternalLink className="inline size-3" />
                  </a>
                </li>
              </ol>
            )}
            {(!ids.googleApi || a.GOOGLE?.manual) && (
              <p className="text-sm text-muted-foreground">
                {a.GOOGLE?.error ? `${a.GOOGLE.error} ` : ""}Or add {email} as a user: Admin → Access and security → Users → +, with Standard access.
              </p>
            )}
          </div>
        )}

        {manualPlatforms.map((p) => {
          const g = MANUAL_ACCESS_GUIDES[p];
          const done = a[p]?.status === "manual_done" || a[p]?.status === "attached" || a[p]?.status === "granted";
          return (
            <div key={p} className="surface-sunken space-y-2 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">{g.name}</p>
                <AccessBadge entry={a[p]} />
              </div>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                {g.steps.map((s, i) => (
                  <li key={i}>{s.replaceAll("{email}", email)}</li>
                ))}
              </ol>
              <div className="flex flex-wrap items-center gap-3">
                <a className="text-sm font-semibold text-primary underline-offset-2 hover:underline" href={g.url} target="_blank" rel="noreferrer">
                  Open {g.name} <ExternalLink className="inline size-3" />
                </a>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={done} onCheckedChange={(v) => void submit({ manual: [{ platform: p, accountId: a[p]?.accountId ?? "", done: v === true }] })} />
                  I&apos;ve done this
                </label>
              </div>
            </div>
          );
        })}

        {(data.platforms.includes("META") || data.platforms.includes("GOOGLE")) && (
          <Button loading={saving} onClick={() => void submit()}>
            Send access request
          </Button>
        )}
      </div>
    </SectionCard>
  );
}

function TrackingStep({ token, data, onChange }: StepProps) {
  const t = data.tracking;
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const { run } = useSave(token, onChange);
  const step = data.steps.find((s) => s.key === "tracking");
  return (
    <SectionCard rise title="Website tracking" description="A small code on your website shows which ads bring visitors and enquiries.">
      {!t.snippet ? (
        <p className="text-sm text-muted-foreground">Add your website in Business details first; the tracking code appears here then.</p>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-[13px] font-semibold">Option 1 · Paste into the &lt;head&gt; of every page on {t.domain}</p>
            <pre className="surface-sunken overflow-x-auto p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{t.snippet}</pre>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                if (await copyText(t.snippet!)) {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } else toast.error("Select the code and copy it yourself.");
              }}
            >
              {copied ? <Check className="text-success" /> : <Copy />} {copied ? "Copied" : "Copy code"}
            </Button>
          </div>
          <div className="space-y-1">
            <p className="text-[13px] font-semibold">Option 2 · Google Tag Manager</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Tags → New → Tag configuration → Custom HTML.</li>
              <li>Paste the code above.</li>
              <li>Triggering → All Pages (Initialization works too). Save, then Submit → Publish.</li>
            </ol>
          </div>
          <p className="text-sm text-muted-foreground">WordPress, Shopify, Wix: paste it in the theme&apos;s header code (or a &quot;header scripts&quot; plugin), or send this page to your web developer.</p>
          <div className="surface-sunken flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
            <div className="text-sm">
              {t.lastEventAt ? (
                <span className="font-semibold text-success">Working · last visit {new Date(t.lastEventAt).toLocaleString("en-IN")}</span>
              ) : (
                <span className="text-muted-foreground">Not seen yet. After adding the code, open your website once, then check.</span>
              )}
              <div className="mt-1 text-xs text-muted-foreground">
                Conversion setup:{" "}
                {t.conversions.length
                  ? t.conversions.map((c) => `${c.platform === "META" ? "Meta" : c.platform === "GOOGLE" ? "Google" : c.platform} ${c.enabled ? "on" : "off"}`).join(" · ")
                  : "your agency sets this up after access is given."}
              </div>
            </div>
            <Button
              size="sm"
              loading={checking}
              onClick={async () => {
                setChecking(true);
                try {
                  const next = await call<OnboardingPublicDTO>(token, "/tracking/check", { method: "POST" });
                  onChange(next);
                  if (!next.tracking.lastEventAt) toast.info("No visits yet. Open your website in a new tab, wait a few seconds, then check again.");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Couldn't check");
                } finally {
                  setChecking(false);
                }
              }}
            >
              <RefreshCw /> Check install
            </Button>
          </div>
          {!t.lastEventAt && step?.status === "todo" && (
            <Button variant="ghost" size="sm" onClick={() => void run("POST", "/steps/tracking", { action: "done_by_me" })}>
              My developer added it; tell the agency
            </Button>
          )}
        </div>
      )}
    </SectionCard>
  );
}

function TermsStep({ token, data, onSaved }: StepProps) {
  const [name, setName] = useState(data.contactName ?? "");
  const [accept, setAccept] = useState(false);
  const { saving, errors, run } = useSave(token, onSaved);
  if (!data.terms) return null;
  if (data.terms.acceptedAt) {
    return (
      <SectionCard rise title="Terms" description={`Accepted by ${data.terms.acceptedBy} on ${new Date(data.terms.acceptedAt).toLocaleDateString("en-IN")}.`}>
        <CheckCircle2 className="size-6 text-success" />
      </SectionCard>
    );
  }
  return (
    <SectionCard rise title="Terms" description={`Please read and accept ${data.agency.name}'s terms.`}>
      <div className="space-y-4">
        {data.terms.text && <div className="surface-sunken max-h-72 overflow-y-auto rounded-xl p-4 text-sm whitespace-pre-wrap">{data.terms.text}</div>}
        {data.terms.url && (
          <a className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline-offset-2 hover:underline" href={data.terms.url} target="_blank" rel="noreferrer">
            Read the full terms <ExternalLink className="size-3.5" />
          </a>
        )}
        <FormField id="terms-name" label="Your full name" error={firstError(errors, "name")}>
          <Input id="terms-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="max-w-sm" />
        </FormField>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={accept} onCheckedChange={(v) => setAccept(v === true)} className="mt-0.5" />I have read and accept these terms on behalf of {data.clientName}.
        </label>
        <Button disabled={!accept || name.trim().length < 2} loading={saving} onClick={() => void run("POST", "/terms", { accept: true, name })}>
          Accept terms
        </Button>
      </div>
    </SectionCard>
  );
}
