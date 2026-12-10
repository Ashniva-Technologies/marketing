"use client";

import { DEFAULT_CONVERSION_MAPPINGS, LEAD_STATUSES, LEAD_STATUS_LABELS, type ConversionMappings, type ConversionOverviewDTO, type ConversionTestResultDTO } from "@ashniva/shared";
import { Check, ChevronLeft, ChevronRight, FlaskConical, Loader2, Rocket, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useConversionActions, useDatasets } from "./api";
import { ConversionsHeader } from "./panel";

const STEPS = ["Connect", "Dataset", "Stages", "Privacy", "Test", "Go live"] as const;
/** Marks "send with a pasted dataset token" instead of a connected Meta login. */
const TOKEN = "token";

function Choice({ checked, onSelect, title, hint }: { checked: boolean; onSelect: () => void; title: string; hint: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn(
        "flex w-full cursor-pointer items-center gap-3.5 rounded-xl border bg-card p-4 text-left shadow-soft-1 transition-[border-color,background-color,box-shadow,transform] duration-200 ease-soft outline-none hover:border-[color-mix(in_oklch,var(--primary)_45%,var(--border))] hover:shadow-soft-2 focus-visible:ring-3 focus-visible:ring-ring/45 active:scale-[0.99]",
        checked && "border-primary bg-primary-soft/60",
      )}
    >
      <span className={cn("flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-input bg-card transition-colors", checked && "border-primary")}>
        {checked && <span className="size-2.5 rounded-full bg-primary animate-in zoom-in-0 duration-300 ease-spring" />}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

/** A labelled switch row: the whole row is the click target. */
function SwitchRow({ checked, onChange, label, children }: { checked: boolean; onChange: (v: boolean) => void; label: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3.5 rounded-xl border bg-card p-4 text-sm shadow-soft-1 transition-[border-color,background-color] duration-200 hover:border-[color-mix(in_oklch,var(--primary)_45%,var(--border))]", checked && "border-primary bg-primary-soft/60")}>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} className="mt-0.5" />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

export function ConversionsWizard({ overview, onDone }: { overview: ConversionOverviewDTO; onDone: () => void }) {
  const { workspace } = useWorkspace();
  const saved = overview.destination;
  const { save, test, toggle } = useConversionActions(workspace.id);

  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false);
  const [source, setSource] = useState<string | null>(
    saved ? (saved.connectionId ?? TOKEN) : (overview.connections.find((c) => c.active)?.id ?? null),
  );
  const [token, setToken] = useState("");
  const [dataset, setDataset] = useState({ id: saved?.datasetId ?? "", name: saved?.datasetName ?? "" });
  const [mappings, setMappings] = useState<ConversionMappings>(saved?.mappings ?? DEFAULT_CONVERSION_MAPPINGS);
  const [privacy, setPrivacy] = useState(saved?.privacyAccepted ?? false);
  const [testCode, setTestCode] = useState(saved?.testEventCode ?? "");
  const [backfill, setBackfill] = useState(false);
  const [result, setResult] = useState<ConversionTestResultDTO | null>(null);

  const connectionId = source && source !== TOKEN ? source : null;
  const datasets = useDatasets(workspace.id, connectionId);
  const sample = overview.connections.find((c) => c.id === connectionId)?.sample ?? false;

  const ready = [
    Boolean(connectionId) || (source === TOKEN && (token.trim().length >= 20 || Boolean(saved?.hasOwnToken))),
    /^\d{5,25}$/.test(dataset.id.trim()),
    LEAD_STATUSES.some((s) => mappings[s].send) && LEAD_STATUSES.every((s) => mappings[s].event.trim()),
    privacy,
    true,
    true,
  ][step];

  const go = (next: number) => {
    setBack(next < step);
    setStep(next);
  };

  const persist = () =>
    save.mutateAsync({
      connectionId,
      datasetId: dataset.id.trim(),
      datasetName: dataset.name.trim() || null,
      ...(source === TOKEN ? (token.trim() ? { accessToken: token.trim() } : {}) : { accessToken: null }),
      testEventCode: testCode.trim() || null,
      mappings,
      privacyAccepted: privacy,
    });

  // The setup is saved on leaving Privacy, so the test runs against what was chosen.
  const next = async () => {
    if (step === 3 && !(await persist().catch(() => null))) return;
    go(step + 1);
  };

  const runTest = async () => {
    setResult(null);
    if (!(await persist().catch(() => null))) return;
    setResult(await test.mutateAsync().catch(() => null));
  };

  const turnOn = async () => {
    if (await toggle.mutateAsync({ enabled: true, backfill }).catch(() => null)) onDone();
  };

  const setMapping = (stage: (typeof LEAD_STATUSES)[number], patch: Partial<ConversionMappings["NEW"]>) =>
    setMappings((m) => ({ ...m, [stage]: { ...m[stage], ...patch } }));

  const sourceName = source === TOKEN ? "Dataset token" : overview.connections.find((c) => c.id === source)?.name ?? "None";
  const sending = LEAD_STATUSES.filter((s) => mappings[s].send).length;

  return (
    <div className="space-y-5 sm:space-y-6">
      <ConversionsHeader
        title="Set up Conversions API"
        description="Tell Meta which leads turn into customers, so it finds more like them."
        actions={saved?.enabled ? <Button variant="outline" onClick={onDone}><ChevronLeft /> Back to panel</Button> : undefined}
      />

      <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav className="animate-rise lg:surface-card lg:p-2" style={{ "--i": 1 } as React.CSSProperties} aria-label="Setup progress">
          <ol className="flex gap-1.5 lg:flex-col lg:gap-0.5" aria-label="Setup steps">
            {STEPS.map((name, i) => {
              const done = i < step;
              const current = i === step;
              return (
                <li key={name} className="flex-1" aria-current={current ? "step" : undefined}>
                  <div className="h-1.5 overflow-hidden rounded-full bg-sunken lg:hidden" aria-hidden>
                    <div className={cn("h-full rounded-full bg-primary transition-[width] duration-500 ease-soft-out", i <= step ? "w-full" : "w-0")} />
                  </div>
                  <button
                    type="button"
                    disabled={!done}
                    onClick={() => go(i)}
                    className={cn(
                      "hidden w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/45 disabled:cursor-default lg:flex",
                      current ? "bg-primary-soft font-semibold text-primary-ink" : done ? "text-foreground hover:bg-sunken" : "text-muted-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-[26px] shrink-0 items-center justify-center rounded-full text-xs font-bold tabular transition-colors duration-300",
                        done ? "bg-primary text-primary-foreground" : current ? "bg-card text-primary-ink shadow-soft-1" : "border-[1.5px] border-input",
                      )}
                    >
                      {done ? <Check className="size-3.5" strokeWidth={3} aria-label="done" /> : i + 1}
                    </span>
                    <span className="flex-1">{name}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-[0.8125rem] text-muted-foreground lg:hidden">
            Step {step + 1} of {STEPS.length}: <span className="font-medium text-foreground">{STEPS[step]}</span>
          </p>
        </nav>

        <section
          key={step}
          className={cn(
            "surface-card flex min-w-0 flex-col p-5 animate-in fade-in-0 duration-300 ease-soft-out sm:p-7",
            back ? "slide-in-from-left-4" : "slide-in-from-right-4",
          )}
        >
          <p className="hidden text-[0.8125rem] font-semibold text-muted-foreground lg:block">
            Step <span className="text-primary-ink tabular">{step + 1}</span> of {STEPS.length} · {STEPS[step]}
          </p>

          <div className="space-y-5 lg:mt-3">
            {step === 0 && (
              <>
                <h2 className="text-[1.375rem] leading-tight font-extrabold tracking-[-0.02em]">Which Meta account sends the events?</h2>
                <div role="radiogroup" aria-label="Meta account" className="space-y-2">
                  {overview.connections.map((c) => (
                    <Choice
                      key={c.id}
                      checked={source === c.id}
                      onSelect={() => { setSource(c.id); setDataset({ id: "", name: "" }); }}
                      title={c.name}
                      hint={c.sample ? "Sample account: sending is simulated" : c.active ? "Connected" : "Access expired: reconnect it first"}
                    />
                  ))}
                  <Choice checked={source === TOKEN} onSelect={() => setSource(TOKEN)} title="Advanced: paste a dataset token" hint="From Meta Events Manager → Settings → Generate access token" />
                </div>
                {overview.connections.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    No Meta account in this workspace yet. <Link href={`/w/${workspace.id}/integrations`} className="rounded-sm font-semibold text-primary-ink underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none">Connect one</Link>, or paste a token.
                  </p>
                )}
                {source === TOKEN && (
                  <div className="space-y-1.5 animate-rise">
                    <Label htmlFor="capi-token">Dataset access token</Label>
                    <Input id="capi-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={saved?.hasOwnToken ? "Saved. Leave empty to keep it" : "Paste the token"} />
                  </div>
                )}
              </>
            )}

            {step === 1 && (
              <>
                <h2 className="text-[1.375rem] leading-tight font-extrabold tracking-[-0.02em]">Where should events go?</h2>
                {connectionId &&
                  (datasets.isPending ? (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Reading datasets from Meta…</p>
                  ) : datasets.isError ? (
                    <p className="text-sm text-destructive">{datasets.error.message}</p>
                  ) : (
                    <div role="radiogroup" aria-label="Dataset" className="space-y-2">
                      {datasets.data.map((d) => (
                        <Choice key={d.id} checked={dataset.id === d.id} onSelect={() => setDataset(d)} title={d.name} hint={`ID ${d.id}`} />
                      ))}
                    </div>
                  ))}
                <div className="space-y-1.5">
                  <Label htmlFor="capi-dataset">Dataset ID</Label>
                  <Input id="capi-dataset" inputMode="numeric" className="tabular" value={dataset.id} onChange={(e) => setDataset({ id: e.target.value, name: "" })} placeholder="The number shown in Events Manager" />
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div className="space-y-2">
                  <h2 className="text-[1.375rem] leading-tight font-extrabold tracking-[-0.02em]">What should Meta hear at each stage?</h2>
                  <p className="text-sm text-muted-foreground">Meta learns best when every stage is sent, including Lost. Value is optional, in {overview.currency}.</p>
                </div>
                <div className="overflow-hidden rounded-xl border">
                  <div className="hidden grid-cols-[2.75rem_6.5rem_1fr_7rem] gap-3 border-b bg-sunken px-3.5 py-2.5 text-[0.8125rem] font-semibold text-muted-foreground sm:grid" aria-hidden>
                    <span>Send</span>
                    <span>Stage</span>
                    <span>Event name</span>
                    <span>Value</span>
                  </div>
                  <ul className="divide-y">
                    {LEAD_STATUSES.map((s, i) => (
                      <li key={s} className="grid grid-cols-[2.75rem_minmax(0,1fr)_6rem] items-center gap-x-3 gap-y-2 px-3.5 py-3 animate-rise sm:grid-cols-[2.75rem_6.5rem_1fr_7rem]" style={{ "--i": i } as React.CSSProperties}>
                        <Switch aria-label={`Send ${LEAD_STATUS_LABELS[s]}`} checked={mappings[s].send} onCheckedChange={(send) => setMapping(s, { send })} />
                        <span className={cn("col-span-2 text-sm font-semibold transition-colors sm:col-span-1", !mappings[s].send && "text-muted-foreground")}>{LEAD_STATUS_LABELS[s]}</span>
                        <Input aria-label={`Event name for ${LEAD_STATUS_LABELS[s]}`} className="col-span-2 sm:col-span-1" value={mappings[s].event} disabled={!mappings[s].send} onChange={(e) => setMapping(s, { event: e.target.value })} />
                        <Input
                          aria-label={`Value for ${LEAD_STATUS_LABELS[s]}`}
                          className="tabular"
                          type="number"
                          min={0}
                          placeholder="Value"
                          disabled={!mappings[s].send}
                          value={mappings[s].value ?? ""}
                          onChange={(e) => setMapping(s, { value: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <h2 className="text-[1.375rem] leading-tight font-extrabold tracking-[-0.02em]">Keep lead data safe</h2>
                <div className="flex gap-3.5 rounded-xl bg-sky-soft/70 p-4 text-sm leading-6">
                  <ShieldCheck className="mt-0.5 size-5 shrink-0 text-sky-ink" aria-hidden />
                  <p className="text-muted-foreground">
                    Meta receives its own lead id, the stage, and the email and phone as one-way SHA-256 hashes. Names, answers and notes are never sent.
                  </p>
                </div>
                <SwitchRow checked={privacy} onChange={setPrivacy} label="My privacy policy covers sharing lead data">
                  My privacy policy and lead forms say lead data is shared with ad platforms.
                  <span className="mt-0.5 block text-xs text-muted-foreground">Required to send.</span>
                </SwitchRow>
              </>
            )}

            {step === 4 && (
              <>
                <h2 className="text-[1.375rem] leading-tight font-extrabold tracking-[-0.02em]">Send a test</h2>
                <p className="text-sm text-muted-foreground">
                  {sample ? "This is a sample account, so the test is simulated." : "Copy the test event code from Meta Events Manager → Test events. The test is not counted as a real lead."}
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 space-y-1.5 sm:max-w-64">
                    <Label htmlFor="capi-test-code">Test event code</Label>
                    <Input id="capi-test-code" value={testCode} onChange={(e) => setTestCode(e.target.value)} placeholder="TEST12345" />
                  </div>
                  <Button variant="outline" onClick={() => void runTest()} disabled={save.isPending || test.isPending}>
                    {test.isPending || save.isPending ? <Loader2 className="animate-spin" /> : <FlaskConical />} Send test
                  </Button>
                </div>
                {result && (
                  <p
                    role="status"
                    className={cn(
                      "rounded-xl border px-4 py-3 text-sm animate-in fade-in-0 zoom-in-95 duration-300 ease-spring",
                      result.ok ? "border-success/25 bg-success-soft" : "border-destructive/20 bg-destructive-soft",
                    )}
                  >
                    {result.message}
                  </p>
                )}
              </>
            )}

            {step === 5 && (
              <>
                <h2 className="text-[1.375rem] leading-tight font-extrabold tracking-[-0.02em]">Ready to go live</h2>
                <p className="text-sm leading-6 text-muted-foreground">
                  From now on, new leads and status changes are sent to <span className="font-semibold text-foreground">{dataset.name || dataset.id}</span>. Meta usually needs a month or more of events before ad delivery improves.
                </p>
                <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {[
                    ["Account", sourceName],
                    ["Dataset", dataset.name || dataset.id],
                    ["Stages sent", `${sending} of ${LEAD_STATUSES.length}`],
                  ].map(([label, value]) => (
                    <div key={label} className="surface-sunken min-w-0 px-3.5 py-3">
                      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
                      <dd className="mt-0.5 truncate text-sm font-bold tabular">{value}</dd>
                    </div>
                  ))}
                </dl>
                <SwitchRow checked={backfill} onChange={setBackfill} label="Also send the last 7 days">
                  Also send the current stage of leads from the last 7 days
                </SwitchRow>
                <Button size="lg" className="w-full sm:w-fit" onClick={() => void turnOn()} disabled={toggle.isPending}>
                  {toggle.isPending ? <Loader2 className="animate-spin" /> : <Rocket />} Turn on sending
                </Button>
              </>
            )}
          </div>

          <div className="-mx-5 mt-7 -mb-5 flex justify-between rounded-b-xl border-t bg-sunken/60 px-5 py-3.5 sm:-mx-7 sm:-mb-7 sm:px-7">
            <Button variant="ghost" onClick={() => go(step - 1)} disabled={step === 0}>
              <ChevronLeft /> Back
            </Button>
            {step < STEPS.length - 1 && (
              <Button onClick={() => void next()} disabled={!ready || save.isPending}>
                Continue <ChevronRight className="transition-transform group-hover/button:translate-x-0.5" />
              </Button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
