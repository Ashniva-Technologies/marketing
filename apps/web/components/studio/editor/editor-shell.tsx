"use client";

import { resolveReportPreset, type DashboardDTO, type StudioSourceKey, type StudioWidget, type WidgetType } from "@ashniva/shared";
import ReactGridLayout, { useContainerWidth, verticalCompactor } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import { AlertTriangle, ArrowLeft, BookmarkPlus, Eye, History, Keyboard, Plus, Redo2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { localToday } from "@/lib/date-range";
import { timeAgo } from "@/lib/format";
import { useDashboardActions, useDashboardVersions, usePreviewData, useStudioCatalog } from "@/lib/studio-queries";
import { cn } from "@/lib/utils";
import { DataContext, WidgetFrame, type DataHook } from "../widgets/widget-frame";
import { addWidget, applyLayout, cloneWidget, defaultWidget, nextFreeY, nudge, removeWidget, updateWidget, WIDGET_INFO } from "./model";
import { DashboardSettings, WidgetProperties } from "./properties";
import { useEditor } from "./store";
import { DataTab, placeField } from "./data-tab";
import { PageTabs } from "./page-tabs";
import { useShortcuts } from "./shortcuts";
import { SaveTemplateDialog } from "./save-template";
import { ShortcutsSheet } from "./shortcuts-sheet";

const GROUPS = ["Numbers", "Charts", "Tables", "Content"] as const;
const AUTOSAVE_MS = 1500;

/** Fetches the newest draft and merges it with what is on screen. */
async function pull(ws: string, id: string) {
  const latest = await api<DashboardDTO>(`/workspaces/${ws}/dashboards/${id}`);
  const s = useEditor.getState();
  if (s.loadedId === id && latest.revision > s.revision && !s.absorb(latest.doc, latest.revision)) s.setSave("conflict");
}

const LIVE_MS = 4000;

/** Who else is editing, and their changes as they save them. */
function useLive(ws: string, id: string) {
  const [others, setOthers] = useState<string[]>([]);
  useEffect(() => {
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const r = await api<{ revision: number; others: string[] }>(`/workspaces/${ws}/dashboards/${id}/presence`, { method: "POST" });
        setOthers(r.others ?? []);
        const s = useEditor.getState();
        // While a save is on its way, its own answer settles the revision.
        if (r.revision > s.revision && s.save !== "saving" && s.save !== "conflict") await pull(ws, id);
      } catch {
        // The next check will try again.
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), LIVE_MS);
    return () => clearInterval(timer);
  }, [ws, id]);
  return others;
}

function useAutosave(ws: string, id: string) {
  const actions = useDashboardActions(ws);
  const save = useEditor((s) => s.save);
  const doc = useEditor((s) => s.doc);
  useEffect(() => {
    if (save !== "dirty") return;
    const t = setTimeout(async () => {
      const { doc: snapshot, revision, setSave } = useEditor.getState();
      setSave("saving");
      try {
        const r = await actions.saveDraft(id, snapshot, revision);
        // Edits made while saving leave it dirty so the next round saves them.
        setSave(useEditor.getState().doc === snapshot ? "saved" : "dirty", r.revision, snapshot);
      } catch (e) {
        if ((e as { status?: number }).status !== 409) return setSave("error");
        // Someone else saved first: take their draft, put my changes on top, and save again.
        await pull(ws, id).catch(() => setSave("conflict"));
      }
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save, doc, id, ws]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (["dirty", "saving", "error"].includes(useEditor.getState().save)) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
}

function StatusPill({ dash }: { dash: DashboardDTO }) {
  const save = useEditor((s) => s.save);
  const text = save === "saving" ? "Saving…" : save === "dirty" ? "Unsaved changes" : save === "error" ? "Couldn't save" : save === "conflict" ? "Out of date" : dash.publishedVersion ? `Saved · v${dash.publishedVersion} live` : "Draft saved";
  return <span role="status" className={cn("text-xs", save === "error" || save === "conflict" ? "font-semibold text-destructive" : "text-muted-foreground")}>{text}</span>;
}

export function EditorShell({ ws, dash }: { ws: string; dash: DashboardDTO }) {
  const actions = useDashboardActions(ws);
  const catalog = useStudioCatalog(ws);
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.pageId);
  const selectedId = useEditor((s) => s.selectedId);
  const save = useEditor((s) => s.save);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const announce = useEditor((s) => s.announce);
  const [name, setName] = useState(dash.name);
  const [publishing, setPublishing] = useState(false);
  const [note, setNote] = useState("");
  const [history, setHistory] = useState(false);
  const [help, setHelp] = useState(false);
  const [saveTpl, setSaveTpl] = useState(false);
  const [leftTab, setLeftTab] = useState<"add" | "data">("add");
  const [meta, setMeta] = useState({ published: dash.publishedVersion, dirty: dash.hasUnpublishedChanges });

  useAutosave(ws, dash.id);
  const others = useLive(ws, dash.id);
  useShortcuts(() => setHelp(true));

  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]!;
  const selected = page.widgets.find((w) => w.id === selectedId) ?? null;
  const available = useMemo(() => new Set<StudioSourceKey>((catalog.data?.sources ?? []).filter((s) => s.available).map((s) => s.key)), [catalog.data]);
  const defaultSource: StudioSourceKey = available.has("ads") ? "ads" : "leads";
  const commit = useEditor.getState().commit;

  const range = resolveReportPreset(doc.controls.date.preset, localToday());
  // The editor shows what is on the screen right now, saved or not.
  const useData: DataHook = (widget) =>
    usePreviewData(ws, { query: widget.query, calcs: doc.calcs, groupings: doc.groupings, params: doc.params, from: range.from, to: range.to, compare: widget.query.compare ? doc.controls.date.compare : null, controls: {} });

  const add = useCallback((type: WidgetType) => {
    const s = useEditor.getState();
    const p = s.doc.pages.find((x) => x.id === s.pageId)!;
    const w = defaultWidget(type, defaultSource, nextFreeY(p));
    s.commit(addWidget(s.doc, s.pageId, w));
    s.select(w.id);
    s.say(`${WIDGET_INFO[type].label} added`);
  }, [defaultSource]);

  const { width, containerRef, mounted } = useContainerWidth();

  const onLayout = useCallback((layout: readonly { i: string; x: number; y: number; w: number; h: number }[]) => {
    const s = useEditor.getState();
    s.commit(applyLayout(s.doc, s.pageId, layout));
  }, []);

  const publish = async () => {
    // Make sure the draft being published is the one saved.
    if (useEditor.getState().save !== "saved") await new Promise<void>((resolve) => { const un = useEditor.subscribe((s) => { if (s.save === "saved") { un(); resolve(); } }); });
    actions.publish.mutate({ id: dash.id, note: note.trim() || undefined }, {
      onSuccess: (d) => { toast.success(`Published v${d.publishedVersion}`); setMeta({ published: d.publishedVersion, dirty: false }); setPublishing(false); setNote(""); },
      onError: (e) => toast.error(e.message),
    });
  };

  const keepMine = async () => {
    const latest = await api<DashboardDTO>(`/workspaces/${ws}/dashboards/${dash.id}`);
    useEditor.getState().setSave("dirty", latest.revision);
  };

  const rename = () => { if (name.trim() && name.trim() !== dash.name) actions.patch.mutate({ id: dash.id, name: name.trim() }, { onError: (e) => toast.error(e.message) }); };

  return (
    <DataContext.Provider value={useData}>
      <div className="lg:hidden">
        <div className="mx-auto max-w-sm space-y-3 py-20 text-center">
          <h1 className="text-lg font-bold">Editing dashboards needs a larger screen</h1>
          <p className="text-sm text-muted-foreground">Open this on a laptop or a tablet held sideways. You can still view it here.</p>
          <Button asChild><Link href={`/w/${ws}/dashboards/${dash.id}`}>View dashboard</Link></Button>
        </div>
      </div>

      <div className="-m-4 hidden h-[calc(100dvh-3.5rem)] flex-col lg:flex">
        <header className="flex items-center gap-3 border-b bg-card px-4 py-2">
          <Button asChild variant="ghost" size="icon" aria-label="Back to dashboards"><Link href={`/w/${ws}/dashboards`}><ArrowLeft /></Link></Button>
          <Input aria-label="Dashboard name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="h-8 w-64 border-transparent bg-transparent font-bold hover:border-input" />
          <StatusPill dash={{ ...dash, publishedVersion: meta.published }} />
          {others.length > 0 && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium" title="Editing now. Changes appear here as they are saved.">Also editing: {others.join(", ")}</span>}
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="icon" aria-label="Undo" disabled={!canUndo} onClick={() => useEditor.getState().undo()}><Undo2 /></Button>
            <Button variant="ghost" size="icon" aria-label="Redo" disabled={!canRedo} onClick={() => useEditor.getState().redo()}><Redo2 /></Button>
            <Button variant="ghost" size="icon" aria-label="Keyboard shortcuts" onClick={() => setHelp(true)}><Keyboard /></Button>
            <Button variant="ghost" size="sm" onClick={() => setSaveTpl(true)}><BookmarkPlus /> Save as template</Button>
            <Button variant="ghost" size="sm" onClick={() => setHistory(true)}><History /> History</Button>
            <Button asChild variant="outline" size="sm"><Link href={`/w/${ws}/dashboards/${dash.id}`}><Eye /> Preview</Link></Button>
            <Button size="sm" onClick={() => setPublishing(true)} disabled={save === "conflict" || save === "error"}>{meta.published ? "Publish changes" : "Publish"}</Button>
          </div>
        </header>

        {save === "conflict" && (
          <div role="alert" className="flex items-center gap-3 border-b bg-destructive/10 px-4 py-2 text-sm">
            <AlertTriangle className="size-4 text-destructive" />
            <span>This dashboard was changed in another tab or by someone else.</span>
            <Button size="sm" variant="outline" onClick={() => window.location.reload()}>Reload theirs</Button>
            <Button size="sm" onClick={keepMine}>Keep mine</Button>
          </div>
        )}
        {save === "error" && (
          <div role="alert" className="flex items-center gap-3 border-b bg-destructive/10 px-4 py-2 text-sm">
            <AlertTriangle className="size-4 text-destructive" /> Your last change could not be saved.
            <Button size="sm" onClick={() => useEditor.getState().setSave("dirty")}>Retry</Button>
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-[13rem_1fr_15rem] 2xl:grid-cols-[17rem_1fr_20rem]">
          <aside className="overflow-auto border-r bg-card p-3" aria-label="Add widgets">
            <div role="tablist" aria-label="Left panel" className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm font-semibold">
              {(["add", "data"] as const).map((t) => (
                <button key={t} role="tab" aria-selected={leftTab === t} onClick={() => setLeftTab(t)} className={cn("rounded-md px-2 py-1", leftTab === t ? "bg-card shadow-sm" : "text-muted-foreground")}>{t === "add" ? "Add" : "Data"}</button>
              ))}
            </div>
            {leftTab === "data" && <DataTab catalog={catalog.data} />}
            {leftTab === "add" && GROUPS.map((g) => (
              <section key={g} className="mb-4">
                <h2 className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</h2>
                <div className="space-y-1">
                  {(Object.keys(WIDGET_INFO) as WidgetType[]).filter((t) => WIDGET_INFO[t].group === g).map((t) => (
                    <button key={t} onClick={() => add(t)} className="flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm hover:border-primary/40 hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                      <Plus className="size-4 text-muted-foreground" aria-hidden />
                      <span><span className="block font-semibold">{WIDGET_INFO[t].label}</span><span className="block text-xs text-muted-foreground">{WIDGET_INFO[t].hint}</span></span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {leftTab === "add" && !available.has("ads") && <p className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">No ad account is connected here yet, so new widgets use your leads.</p>}
          </aside>

          <main className="min-w-0 overflow-auto bg-muted/40 p-4" data-canvas
            onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-studio-field")) e.preventDefault(); }}
            onDrop={(e) => { const raw = e.dataTransfer.getData("application/x-studio-field"); if (!raw) return; e.preventDefault(); try { const f = JSON.parse(raw) as { source: StudioSourceKey; kind: "measure" | "dim"; key: string }; placeField(f.source, { kind: f.kind, key: f.key }); } catch { /* not ours */ } }}
            onClick={(e) => { if (e.target === e.currentTarget) useEditor.getState().select(null); }}>
            <PageTabs />
            <div ref={containerRef} className="mt-3 min-h-[60vh]" onClick={(e) => { if (e.target === e.currentTarget) useEditor.getState().select(null); }}>
              {mounted && page.widgets.length === 0 && (
                <div className="rounded-xl border-2 border-dashed py-16 text-center text-sm text-muted-foreground">Add a widget from the left to get started.</div>
              )}
              {mounted && (
                <ReactGridLayout
                  width={width}
                  layout={page.widgets.map((w) => ({ i: w.id, ...w.layout, minW: WIDGET_INFO[w.type].minW, minH: WIDGET_INFO[w.type].minH }))}
                  gridConfig={{ cols: 12, rowHeight: 40, margin: [16, 16], containerPadding: [0, 0], maxRows: Infinity }}
                  dragConfig={{ enabled: true, bounded: false, cancel: "input,textarea,button,select", threshold: 3 }}
                  resizeConfig={{ enabled: true, handles: ["se"] }}
                  compactor={verticalCompactor}
                  onLayoutChange={onLayout}
                >
                  {page.widgets.map((w) => (
                    <div key={w.id} data-widget tabIndex={0} role="group" aria-label={`${WIDGET_INFO[w.type].label}: ${w.title ?? "untitled"}`}
                      onClick={(e) => { e.stopPropagation(); useEditor.getState().select(w.id); }}
                      onFocus={() => useEditor.getState().select(w.id)}
                      className={cn("rounded-xl outline-none", w.id === selectedId && "ring-2 ring-primary")}>
                      <WidgetFrame widget={w} />
                    </div>
                  ))}
                </ReactGridLayout>
              )}
            </div>
          </main>

          <aside className="overflow-auto border-l bg-card" aria-label="Properties">
            {selected ? (
              <WidgetProperties
                key={selected.id}
                ws={ws}
                widget={selected}
                doc={doc}
                dashboardCompare={doc.controls.date.compare !== null}
                onChange={(w, group) => commit(updateWidget(doc, pageId, w.id, () => w), group ? `${w.id}:${group}` : undefined)}
                onDuplicate={() => { const c = cloneWidget(selected, nextFreeY(page)); commit(addWidget(doc, pageId, c)); useEditor.getState().select(c.id); }}
                onDelete={() => { commit(removeWidget(doc, pageId, selected.id)); useEditor.getState().select(null); toast("Widget deleted", { action: { label: "Undo", onClick: () => useEditor.getState().undo() } }); }}
              />
            ) : (
              <DashboardSettings doc={doc} onChange={(d, g) => commit(d, g)} />
            )}
          </aside>
        </div>
      </div>

      <div aria-live="polite" className="sr-only">{announce}</div>

      <Dialog open={publishing} onOpenChange={setPublishing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{meta.published ? `Publish v${meta.published + 1}` : "Publish this dashboard"}</DialogTitle>
            <DialogDescription>Your team sees the published version. Anyone you share it with sees it too. Keep editing the draft without changing it.</DialogDescription>
          </DialogHeader>
          <label className="block space-y-1.5 text-sm font-medium">What changed? (optional)<Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishing(false)}>Cancel</Button>
            <Button onClick={publish} disabled={actions.publish.isPending}>{actions.publish.isPending ? "Publishing…" : "Publish"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <HistoryDialog ws={ws} id={dash.id} open={history} onOpenChange={setHistory} published={meta.published} />
      <ShortcutsSheet open={help} onOpenChange={setHelp} />
      <SaveTemplateDialog key={String(saveTpl)} ws={ws} open={saveTpl} onOpenChange={setSaveTpl} defaultName={name} />
    </DataContext.Provider>
  );
}

function HistoryDialog({ ws, id, open, onOpenChange, published }: { ws: string; id: string; open: boolean; onOpenChange: (o: boolean) => void; published: number | null }) {
  const versions = useDashboardVersions(ws, id, open);
  const actions = useDashboardActions(ws);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Version history</DialogTitle>
          <DialogDescription>Restoring puts that version back as your draft. It goes live only when you publish.</DialogDescription>
        </DialogHeader>
        {published != null && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-muted p-2.5 text-sm">
            <span>Throw away your draft changes and go back to v{published}.</span>
            <Button size="sm" variant="outline" disabled={actions.restore.isPending} onClick={() => { if (window.confirm(`Discard your draft changes and go back to v${published}?`)) actions.restore.mutate({ id, version: published }, { onSuccess: () => window.location.reload(), onError: (e) => toast.error(e.message) }); }}>Discard draft changes</Button>
          </div>
        )}
        {versions.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : versions.data?.length === 0 ? <p className="text-sm text-muted-foreground">Nothing published yet.</p> : (
          <ul className="max-h-80 divide-y overflow-auto">
            {versions.data?.map((v) => (
              <li key={v.version} className="flex items-center gap-3 py-2 text-sm">
                <span className="font-semibold">v{v.version}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{v.note ?? "No note"} · {timeAgo(v.createdAt)}{v.publishedByName ? ` · ${v.publishedByName}` : ""}</span>
                <Button size="sm" variant="outline" disabled={actions.restore.isPending} onClick={() => actions.restore.mutate({ id, version: v.version }, { onSuccess: () => window.location.reload(), onError: (e) => toast.error(e.message) })}>Restore</Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
