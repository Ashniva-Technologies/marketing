"use client";

import {
  EXPERIMENT_EVENT_GOALS,
  EXPERIMENT_EVENT_GOAL_LABELS,
  EXPERIMENT_WIN_PROBABILITY,
  createExperimentSchema,
  type ExperimentChange,
  type SiteExperimentDTO,
  type SitePropertyDTO,
} from "@ashniva/shared";
import { FlaskConical, Pause, Play, Plus, Square, Trash2, Trophy, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toastError } from "@/lib/forms";
import { useSiteExperimentMutations, useSiteExperiments } from "@/lib/site-experiments-queries";
import { cn } from "@/lib/utils";

const num = (v: number) => v.toLocaleString("en-IN");
const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;
const LETTERS = ["A", "B", "C", "D"];
const STATUS: Record<SiteExperimentDTO["status"], { label: string; variant: "secondary" | "success" | "warning" | "outline" }> = {
  draft: { label: "Draft", variant: "secondary" },
  running: { label: "Running", variant: "success" },
  paused: { label: "Paused", variant: "warning" },
  stopped: { label: "Stopped", variant: "outline" },
};
const KINDS: { id: ExperimentChange["kind"]; label: string }[] = [
  { id: "text", label: "Replace text" },
  { id: "hide", label: "Hide it" },
  { id: "href", label: "Change link to" },
];

/** A/B tests for one site: make one, run it, read which variant wins. */
export function ExperimentsView({ workspaceId, property, canManage }: { workspaceId: string; property: SitePropertyDTO; canManage: boolean }) {
  const list = useSiteExperiments(workspaceId, property.id);
  const [creating, setCreating] = useState(false);
  if (list.isError) return <SectionCard><ErrorState message={list.error.message} onRetry={() => list.refetch()} /></SectionCard>;
  if (!list.data) return <LoadingState label="Loading tests" />;
  return (
    <div className="space-y-5">
      <SectionCard
        rise
        title="A/B tests"
        description="Show visitors different versions of a page and see which one brings more leads. Each visitor always sees the same version."
        action={canManage && !creating ? <Button size="sm" onClick={() => setCreating(true)}><Plus />New test</Button> : undefined}
      >
        {creating ? (
          <NewExperiment workspaceId={workspaceId} property={property} onDone={() => setCreating(false)} />
        ) : list.data.length === 0 ? (
          <EmptyState icon={FlaskConical} title="No tests yet" description={canManage ? "Change a headline, hide a section or send half the visitors to a new page, and let the numbers decide." : "A manager can set up a test here."} />
        ) : (
          <p className="text-[0.8125rem] text-muted-foreground">Results update every minute. A variant is called the winner once it is {pct(EXPERIMENT_WIN_PROBABILITY, 0)} likely to be the best.</p>
        )}
      </SectionCard>
      {list.data.map((x) => <ExperimentCard key={x.id} workspaceId={workspaceId} propertyId={property.id} x={x} canManage={canManage} />)}
    </div>
  );
}

function ExperimentCard({ workspaceId, propertyId, x, canManage }: { workspaceId: string; propertyId: string; x: SiteExperimentDTO; canManage: boolean }) {
  const { move, winner, remove } = useSiteExperimentMutations(workspaceId, propertyId);
  const busy = move.isPending || winner.isPending || remove.isPending;
  const st = STATUS[x.status];
  const go = (m: "start" | "pause" | "stop") => move.mutate({ id: x.id, move: m }, { onSuccess: () => toast.success(m === "start" ? "Test running" : m === "pause" ? "Test paused" : "Test stopped"), onError: toastError });
  const best = x.verdict.bestKey;
  return (
    <SectionCard
      rise
      title={<span className="flex flex-wrap items-center gap-2">{x.name}<Badge variant={st.variant}>{st.label}</Badge></span>}
      description={`${x.path} · goal: ${x.goalLabel}${x.startedAt ? ` · since ${new Date(x.startedAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}` : ""}`}
      action={
        canManage ? (
          <div className="flex flex-wrap gap-1.5">
            {(x.status === "draft" || x.status === "paused") && <Button size="sm" disabled={busy} onClick={() => go("start")}><Play />Start</Button>}
            {x.status === "running" && <Button size="sm" variant="outline" disabled={busy} onClick={() => go("pause")}><Pause />Pause</Button>}
            {x.status !== "stopped" && <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (window.confirm("Stop this test? Every visitor sees the original page again, and the numbers are kept.")) go("stop"); }}><Square />Stop</Button>}
            {(x.status === "draft" || x.status === "stopped") && <Button size="icon" variant="ghost" aria-label={`Delete ${x.name}`} disabled={busy} onClick={() => { if (window.confirm(`Delete “${x.name}” and its results?`)) remove.mutate(x.id, { onError: toastError }); }}><Trash2 /></Button>}
          </div>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {x.startedAt && (
          <p className={cn("rounded-lg px-3 py-2 text-sm font-medium", x.verdict.level === "winner" ? "bg-success-soft text-success" : x.verdict.level === "leaning" ? "bg-info-soft text-info" : "bg-muted text-muted-foreground")}>
            {x.winnerKey ? `Winner picked: ${x.variants.find((v) => v.key === x.winnerKey)?.name ?? x.winnerKey.toUpperCase()}. Put that version on the site for good — the test no longer changes the page.` : x.verdict.text}
          </p>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Variant</TableHead>
              <TableHead className="text-right">Visitors</TableHead>
              <TableHead className="text-right">Conversions</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="text-right">vs original</TableHead>
              <TableHead className="min-w-36">Chance to be best</TableHead>
              {canManage && x.startedAt && !x.winnerKey && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {x.results.map((r, i) => {
              const v = x.variants[i];
              return (
                <TableRow key={r.key}>
                  <TableCell>
                    <div className="font-medium">{LETTERS[i]} · {r.name}{x.winnerKey === r.key && <Trophy className="ml-1.5 inline size-3.5 text-success" aria-label="Winner" />}</div>
                    <div className="max-w-72 truncate text-xs text-muted-foreground">{i === 0 ? "The page as it is" : v?.redirect ? `Sends to ${v.redirect}` : `${v?.changes.length ?? 0} change${v?.changes.length === 1 ? "" : "s"}`} · {v?.weight}% of visitors</div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.visitors)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.conversions)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.visitors ? pct(r.rate) : "—"}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.uplift != null && (r.uplift > 0 ? "text-success" : r.uplift < 0 ? "text-destructive" : ""))}>{r.uplift == null ? "—" : `${r.uplift > 0 ? "+" : ""}${pct(r.uplift)}`}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", best === r.key ? "bg-success" : "bg-primary/60")} style={{ width: `${Math.round(r.probBest * 100)}%` }} /></div>
                      <span className="w-10 text-right text-xs tabular-nums">{Math.round(r.probBest * 100)}%</span>
                    </div>
                  </TableCell>
                  {canManage && x.startedAt && !x.winnerKey && (
                    <TableCell className="text-right">
                      <Button size="xs" variant="ghost" disabled={busy} onClick={() => { if (window.confirm(`Pick “${r.name}” as the winner? The test stops and every visitor sees the original page until you change the site.`)) winner.mutate({ id: x.id, key: r.key }, { onSuccess: () => toast.success("Winner picked"), onError: toastError }); }}>Pick</Button>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </SectionCard>
  );
}

type Draft = { name: string; weight: number; mode: "changes" | "redirect"; redirect: string; changes: ExperimentChange[] };
const blankChange = (): ExperimentChange => ({ selector: "", kind: "text", value: "" });
const evenSplit = (vs: Draft[]) => vs.map((v, i) => ({ ...v, weight: Math.floor(100 / vs.length) + (i < 100 % vs.length ? 1 : 0) }));

function NewExperiment({ workspaceId, property, onDone }: { workspaceId: string; property: SitePropertyDTO; onDone: () => void }) {
  const { create } = useSiteExperimentMutations(workspaceId, property.id);
  const [name, setName] = useState("");
  const [path, setPath] = useState("/");
  const [goal, setGoal] = useState<string>("form_submit");
  const [variants, setVariants] = useState<Draft[]>([
    { name: "Original", weight: 50, mode: "changes", redirect: "", changes: [] },
    { name: "Variant B", weight: 50, mode: "changes", redirect: "", changes: [blankChange()] },
  ]);
  const [tried, setTried] = useState(false);
  const input = {
    name,
    path: path.trim(),
    goal,
    variants: variants.map((v, i) => ({ name: v.name, weight: v.weight, redirect: i > 0 && v.mode === "redirect" ? v.redirect.trim() || null : null, changes: i > 0 && v.mode === "changes" ? v.changes : [] })),
  };
  const check = createExperimentSchema.safeParse(input);
  const problem = check.success ? null : check.error.issues[0]?.message;
  const patch = (i: number, p: Partial<Draft>) => setVariants(variants.map((v, j) => (j === i ? { ...v, ...p } : v)));
  const patchChange = (i: number, c: number, p: Partial<ExperimentChange>) => patch(i, { changes: variants[i]!.changes.map((x, k) => (k === c ? { ...x, ...p } : x)) });
  const total = variants.reduce((a, v) => a + v.weight, 0);
  const select = "h-10 rounded-lg border border-input bg-card px-3 text-sm";
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (check.success) create.mutate(check.data, { onSuccess: () => { toast.success("Test saved as a draft. Start it when you are ready."); onDone(); }, onError: toastError });
      }}
    >
      <div className="grid gap-2.5 sm:grid-cols-3">
        <label className="grid gap-1 text-sm font-medium">Name<Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pricing headline" /></label>
        <label className="grid gap-1 text-sm font-medium">Page<Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/pricing" /></label>
        <label className="grid gap-1 text-sm font-medium">
          Goal
          <select className={select} value={goal} onChange={(e) => setGoal(e.target.value)}>
            {EXPERIMENT_EVENT_GOALS.map((g) => <option key={g} value={g}>{EXPERIMENT_EVENT_GOAL_LABELS[g]}</option>)}
            {property.goals.map((g) => <option key={g.id} value={`goal:${g.id}`}>Goal: {g.name}</option>)}
          </select>
        </label>
      </div>

      <div className="space-y-3">
        {variants.map((v, i) => (
          <div key={i} className="space-y-2.5 rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-md bg-muted text-xs font-bold">{LETTERS[i]}</span>
              <Input aria-label={`Variant ${LETTERS[i]} name`} className="min-w-40 flex-1" value={v.name} onChange={(e) => patch(i, { name: e.target.value })} />
              <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Input aria-label={`Variant ${LETTERS[i]} share of visitors`} type="number" min={0} max={100} className="w-20" value={v.weight} onChange={(e) => patch(i, { weight: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) })} />%
              </label>
              {i > 1 && <Button type="button" size="icon" variant="ghost" aria-label={`Remove variant ${LETTERS[i]}`} onClick={() => setVariants(evenSplit(variants.filter((_, j) => j !== i)))}><X /></Button>}
            </div>
            {i === 0 ? (
              <p className="text-[0.8125rem] text-muted-foreground">The page as it is now. Everyone else is compared with it.</p>
            ) : (
              <>
                <div role="group" aria-label={`Variant ${LETTERS[i]} type`} className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
                  {(["changes", "redirect"] as const).map((m) => (
                    <button key={m} type="button" aria-pressed={v.mode === m} onClick={() => patch(i, { mode: m })} className={cn("h-8 rounded-md px-3 text-[0.8125rem] font-semibold", v.mode === m ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground hover:text-foreground")}>
                      {m === "changes" ? "Change this page" : "Send to another page"}
                    </button>
                  ))}
                </div>
                {v.mode === "redirect" ? (
                  <Input aria-label={`Variant ${LETTERS[i]} page`} value={v.redirect} onChange={(e) => patch(i, { redirect: e.target.value })} placeholder={`/pricing-new or https://${property.domain}/pricing-new`} />
                ) : (
                  <div className="space-y-2">
                    {v.changes.map((c, k) => (
                      <div key={k} className="grid gap-2 sm:grid-cols-[1fr_auto_1.4fr_auto]">
                        <Input aria-label="Element (CSS selector)" value={c.selector} onChange={(e) => patchChange(i, k, { selector: e.target.value })} placeholder="h1, #hero .title, button.cta" />
                        <select aria-label="Change" className={select} value={c.kind} onChange={(e) => patchChange(i, k, { kind: e.target.value as ExperimentChange["kind"] })}>
                          {KINDS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                        </select>
                        {c.kind === "hide" ? <span className="self-center text-[0.8125rem] text-muted-foreground">Hidden for this variant</span> : <Input aria-label={c.kind === "href" ? "New link" : "New text"} value={c.value} onChange={(e) => patchChange(i, k, { value: e.target.value })} placeholder={c.kind === "href" ? "/book-a-call" : "New text"} />}
                        <Button type="button" size="icon" variant="ghost" aria-label="Remove change" onClick={() => patch(i, { changes: v.changes.filter((_, j) => j !== k) })}><Trash2 /></Button>
                      </div>
                    ))}
                    {v.changes.length < 10 && <Button type="button" size="sm" variant="outline" onClick={() => patch(i, { changes: [...v.changes, blankChange()] })}><Plus />Add a change</Button>}
                  </div>
                )}
              </>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          {variants.length < 4 && <Button type="button" size="sm" variant="outline" onClick={() => setVariants(evenSplit([...variants, { name: `Variant ${LETTERS[variants.length]}`, weight: 0, mode: "changes", redirect: "", changes: [blankChange()] }]))}><Plus />Add a variant</Button>}
          <span className={cn("text-[0.8125rem]", total === 100 ? "text-muted-foreground" : "text-destructive")}>Split adds up to {total}%</span>
        </div>
      </div>

      <ul className="list-disc space-y-1 pl-5 text-[0.8125rem] text-muted-foreground">
        <li>Changes only swap text, hide elements or change where a link goes. They never add code to your page.</li>
        <li>Another page must be on {property.domain}. The visitor&apos;s ad tags travel with them.</li>
        <li>The page is hidden for at most 0.3 seconds while the variant is applied, only on pages with a test.</li>
        <li>On sites that ask visitors for consent, the variant is shown straight away but nothing is recorded until the visitor agrees.</li>
      </ul>
      {tried && problem && <p className="text-sm text-destructive">{problem}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={create.isPending}>Save test</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}
