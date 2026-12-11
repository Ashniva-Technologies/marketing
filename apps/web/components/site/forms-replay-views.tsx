"use client";

import "@rrweb/replay/dist/style.css";
import type { SiteFormsDTO, SiteReplayListItemDTO } from "@ashniva/shared";
import { CHANNEL_LABELS } from "@ashniva/shared";
import { AlertTriangle, CheckCircle2, ClipboardList, Pause, Play, Trash2, Video } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, LoadingState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toastError } from "@/lib/forms";
import { useDeleteReplay, useSiteReplay } from "@/lib/site-queries";
import { ReplaySummaryPanel } from "./replay-summary-panel";
import { cn } from "@/lib/utils";

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function FormsView({ data, onPick }: { data: SiteFormsDTO; onPick: (path: string, form: string) => void }) {
  if (!data.forms.length) {
    return <SectionCard rise><EmptyState icon={ClipboardList} title="No forms used yet" description="Forms show up here after a visitor clicks into one on a page with the script." /></SectionCard>;
  }
  const sel = data.selected;
  const worst = sel ? [...sel.fields].sort((a, b) => b.leftHereRate - a.leftHereRate)[0] : null;
  return (
    <div className="space-y-5">
      <SectionCard rise title="Forms" description="Visits that started a form, and how many sent it." bodyClassName="px-0 pb-1">
        <Table>
          <TableHeader><TableRow><TableHead>Form</TableHead><TableHead className="text-right">Started</TableHead><TableHead className="text-right">Sent</TableHead><TableHead className="text-right">Gave up</TableHead><TableHead className="text-right">Completed</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.forms.map((f) => {
              const on = sel?.path === f.path && sel.form === f.form;
              return (
                <TableRow key={f.path + f.form} className={cn("cursor-pointer", on && "bg-primary-soft/50")} onClick={() => onPick(f.path, f.form)}>
                  <TableCell><div className="font-medium">{f.form}</div><div className="font-mono text-xs text-muted-foreground">{f.path}</div></TableCell>
                  <TableCell className="text-right tabular">{f.starts}</TableCell>
                  <TableCell className="text-right tabular">{f.submits}</TableCell>
                  <TableCell className="text-right tabular">{f.abandons}</TableCell>
                  <TableCell className="text-right tabular font-semibold">{pct(f.completionRate)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </SectionCard>
      {sel && (
        <SectionCard rise title={`Field by field · ${sel.form}`} description={worst && worst.leftHere > 0 ? `Most people who gave up stopped at “${worst.field}” (${pct(worst.leftHereRate)}).` : "Which field slows people down, and where they leave."} bodyClassName="px-0 pb-1">
          {sel.fields.length === 0 ? (
            <p className="px-5 pb-4 text-sm text-muted-foreground">No field activity yet for this form.</p>
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Field</TableHead><TableHead className="text-right">Visits</TableHead><TableHead className="text-right">Avg time</TableHead><TableHead className="text-right">Re-visits</TableHead><TableHead className="text-right">Left empty</TableHead><TableHead className="text-right">Errors</TableHead><TableHead className="text-right">Gave up here</TableHead></TableRow></TableHeader>
              <TableBody>
                {sel.fields.map((f) => (
                  <TableRow key={f.field}>
                    <TableCell className="font-mono text-[0.8125rem]">{f.field}</TableCell>
                    <TableCell className="text-right tabular">{f.sessions}</TableCell>
                    <TableCell className="text-right tabular">{f.avgSec}s</TableCell>
                    <TableCell className="text-right tabular">{f.avgFixes}</TableCell>
                    <TableCell className="text-right tabular">{pct(f.blankRate)}</TableCell>
                    <TableCell className={cn("text-right tabular", f.errorRate >= 0.25 && "font-semibold text-destructive")}>{pct(f.errorRate)}</TableCell>
                    <TableCell className={cn("text-right tabular", f.leftHereRate >= 0.3 && "font-semibold text-destructive")}>{f.leftHere} · {pct(f.leftHereRate)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SectionCard>
      )}
    </div>
  );
}

const dur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

export function ReplaysView({ workspaceId, propertyId, list, enabled, canManage }: { workspaceId: string; propertyId: string; list: SiteReplayListItemDTO[]; enabled: boolean; canManage: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [only, setOnly] = useState<"all" | "frustrated" | "converted">("all");
  const del = useDeleteReplay(workspaceId, propertyId);
  const rows = list.filter((r) => only === "all" || (only === "frustrated" ? r.frustrated : r.converted));
  const current = open ?? rows[0]?.sessionId ?? null;
  if (!list.length) {
    return (
      <SectionCard rise>
        <EmptyState icon={Video} title={enabled ? "No recordings yet" : "Session replay is off"} description={enabled ? "Recordings appear after visitors use pages that have the script. Visits that decline consent are not recorded." : "Turn it on in Install & goals, then new visits are recorded."} />
      </SectionCard>
    );
  }
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
      <SectionCard rise bodyClassName="p-2">
        <div role="group" aria-label="Filter" className="mb-2 inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
          {([["all", "All"], ["frustrated", "Frustrated"], ["converted", "Converted"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={only === id} onClick={() => setOnly(id)} className={cn("h-8 rounded-md px-3 text-[0.8125rem] font-semibold", only === id ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground hover:text-foreground")}>{label}</button>
          ))}
        </div>
        <ul className="max-h-[560px] space-y-1 overflow-y-auto">
          {rows.length === 0 && <li className="px-3 py-4 text-sm text-muted-foreground">Nothing matches.</li>}
          {rows.map((r) => (
            <li key={r.sessionId}>
              <button type="button" onClick={() => setOpen(r.sessionId)} aria-current={current === r.sessionId} className={cn("w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted", current === r.sessionId && "bg-primary-soft")}>
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <span className="truncate">{r.firstPath ?? "/"}</span>
                  {r.frustrated && <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-label="Frustrated" />}
                  {r.converted && <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-label="Converted" />}
                </div>
                <div className="text-xs text-muted-foreground">{new Date(r.startedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · {dur(r.durationSec)} · {r.pages} page{r.pages === 1 ? "" : "s"}</div>
                <div className="text-xs text-muted-foreground">{[r.device, r.channel ? CHANNEL_LABELS[r.channel] : null, r.campaign].filter(Boolean).join(" · ")}</div>
              </button>
            </li>
          ))}
        </ul>
      </SectionCard>
      <div className="min-w-0 space-y-3">
        {current ? <Player key={current} workspaceId={workspaceId} propertyId={propertyId} sessionId={current} /> : null}
        {current ? <ReplaySummaryPanel key={`s-${current}`} workspaceId={workspaceId} propertyId={propertyId} sessionId={current} path={list.find((r) => r.sessionId === current)?.firstPath ?? null} /> : null}
        {current && canManage && (
          <Button variant="outline" size="sm" disabled={del.isPending} onClick={() => { if (window.confirm("Delete this recording? This cannot be undone.")) del.mutate(current, { onSuccess: () => { setOpen(null); toast.success("Recording deleted"); }, onError: toastError }); }}><Trash2 />Delete recording</Button>
        )}
      </div>
    </div>
  );
}

type Replayer = { play: (t?: number) => void; pause: (t?: number) => void; setConfig: (c: object) => void; getCurrentTime: () => number; getMetaData: () => { totalTime: number }; destroy: () => void; wrapper: HTMLElement; iframe: HTMLIFrameElement; on: (e: string, fn: () => void) => void };

export function Player({ workspaceId, propertyId, sessionId }: { workspaceId: string; propertyId: string; sessionId: string }) {
  const q = useSiteReplay(workspaceId, propertyId, sessionId);
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<Replayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const events = q.data?.events;
    const el = box.current;
    if (!events || events.length < 2 || !el) return;
    let gone = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let fit: (() => void) | undefined;
    (async () => {
      try {
        const { Replayer } = await import("@rrweb/replay");
        if (gone) return;
        el.innerHTML = "";
        const meta = (events as { type: number; data?: { width?: number; height?: number } }[]).find((e) => e.type === 4)?.data;
        const r = new Replayer(events as never, { root: el, skipInactive: true, mouseTail: false, UNSAFE_replayCanvas: false }) as unknown as Replayer;
        player.current = r;
        fit = () => {
          const w = meta?.width || 1280;
          const h = meta?.height || 800;
          const scale = Math.min(1, el.clientWidth / w);
          r.wrapper.style.transformOrigin = "top left";
          r.wrapper.style.transform = `scale(${scale})`;
          el.style.height = `${Math.round(h * scale)}px`;
        };
        fit();
        setTotal(r.getMetaData().totalTime);
        r.on("finish", () => setPlaying(false));
        timer = setInterval(() => setTime(r.getCurrentTime()), 250);
        window.addEventListener("resize", fit);
        r.play();
        setPlaying(true);
      } catch {
        setFailed(true);
      }
    })();
    return () => {
      gone = true;
      if (timer) clearInterval(timer);
      if (fit) window.removeEventListener("resize", fit);
      try { player.current?.destroy(); } catch { /* already gone */ }
      player.current = null;
    };
  }, [q.data]);

  if (q.isError) return <SectionCard><EmptyState icon={Video} title="Couldn't load this recording" description={q.error.message} /></SectionCard>;
  if (!q.data) return <LoadingState label="Loading recording" />;
  if (failed || q.data.events.length < 2) return <SectionCard><EmptyState icon={Video} title="This recording is too short to play" description="The visitor left before much happened." /></SectionCard>;
  const toggle = () => { const r = player.current; if (!r) return; if (playing) { r.pause(); setPlaying(false); } else { r.play(r.getCurrentTime()); setPlaying(true); } };
  const setRate = (s: number) => { setSpeed(s); player.current?.setConfig({ speed: s }); };
  return (
    <div className="space-y-2.5">
      <div className="surface-card overflow-hidden p-0"><div ref={box} className="relative w-full overflow-hidden bg-muted" /></div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" onClick={toggle}>{playing ? <Pause /> : <Play />}{playing ? "Pause" : "Play"}</Button>
        <div role="group" aria-label="Speed" className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
          {[1, 2, 4].map((s) => <button key={s} type="button" aria-pressed={speed === s} onClick={() => setRate(s)} className={cn("h-8 rounded-md px-2.5 text-[0.8125rem] font-semibold", speed === s ? "bg-card shadow-soft-1" : "text-muted-foreground")}>{s}x</button>)}
        </div>
        <span className="text-[0.8125rem] text-muted-foreground tabular">{dur(Math.round(time / 1000))} / {dur(Math.round(total / 1000))} · idle time is skipped</span>
      </div>
    </div>
  );
}
