"use client";

import { resolveReportPreset, type DashboardDTO, type StudioSourceKey, type StudioWidget, type WidgetType } from "@ashniva/shared";
import ReactGridLayout, { useContainerWidth, verticalCompactor } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import { AlertTriangle, ArrowLeft, Eye, History, Plus, Redo2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { newId } from "../templates";

const GROUPS = ["Numbers", "Charts", "Tables", "Content"] as const;
const AUTOSAVE_MS = 1500;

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
        setSave(useEditor.getState().doc === snapshot ? "saved" : "dirty", r.revision);
      } catch (e) {
        setSave((e as { status?: number }).status === 409 ? "conflict" : "error");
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

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable)) return;
      const s = useEditor.getState();
      const page = s.doc.pages.find((p) => p.id === s.pageId)!;
      const sel = page.widgets.find((w) => w.id === s.selectedId);
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); s.redo(); return; }
      if (e.key === "Escape") { s.select(null); return; }
      if (!sel) {
        if (mod && e.key.toLowerCase() === "v" && s.clipboard) { e.preventDefault(); const c = cloneWidget(s.clipboard, nextFreeY(page)); s.commit(addWidget(s.doc, s.pageId, c)); s.select(c.id); }
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); s.commit(removeWidget(s.doc, s.pageId, sel.id)); s.select(null); s.say("Widget deleted. Press Control Z to undo."); return; }
      if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); const c = cloneWidget(sel, nextFreeY(page)); s.commit(addWidget(s.doc, s.pageId, c)); s.select(c.id); s.say("Widget duplicated"); return; }
      if (mod && e.key.toLowerCase() === "c") { s.copy(sel); s.say("Widget copied"); return; }
      const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const step = d[e.key];
      if (step && (t === document.body || t?.closest("[data-widget]") || t?.closest("[data-canvas]"))) {
        e.preventDefault();
        const layout = nudge(sel, step[0], step[1], e.shiftKey);
        s.commit(updateWidget(s.doc, s.pageId, sel.id, (w) => ({ ...w, layout }) as StudioWidget));
        s.say(`${e.shiftKey ? "Resized" : "Moved"} to column ${layout.x + 1}, row ${layout.y + 1}, ${layout.w} wide, ${layout.h} tall`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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
  const [meta, setMeta] = useState({ published: dash.publishedVersion, dirty: dash.hasUnpublishedChanges });

  useAutosave(ws, dash.id);
  useShortcuts();

  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]!;
  const selected = page.widgets.find((w) => w.id === selectedId) ?? null;
  const available = useMemo(() => new Set<StudioSourceKey>((catalog.data?.sources ?? []).filter((s) => s.available).map((s) => s.key)), [catalog.data]);
  const defaultSource: StudioSourceKey = available.has("ads") ? "ads" : "leads";
  const commit = useEditor.getState().commit;

  const range = resolveReportPreset(doc.controls.date.preset, localToday());
  // The editor shows what is on the screen right now, saved or not.
  const useData: DataHook = (widget) =>
    usePreviewData(ws, { query: widget.query, calcs: doc.calcs, groupings: doc.groupings, from: range.from, to: range.to, compare: widget.query.compare ? doc.controls.date.compare : null, controls: {} });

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
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="icon" aria-label="Undo" disabled={!canUndo} onClick={() => useEditor.getState().undo()}><Undo2 /></Button>
            <Button variant="ghost" size="icon" aria-label="Redo" disabled={!canRedo} onClick={() => useEditor.getState().redo()}><Redo2 /></Button>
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

        <div className="grid min-h-0 flex-1 grid-cols-[17rem_1fr_20rem]">
          <aside className="overflow-auto border-r bg-card p-3" aria-label="Add widgets">
            {GROUPS.map((g) => (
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
            {!available.has("ads") && <p className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">No ad account is connected here yet, so new widgets use your leads.</p>}
          </aside>

          <main className="min-w-0 overflow-auto bg-muted/40 p-4" data-canvas onClick={(e) => { if (e.target === e.currentTarget) useEditor.getState().select(null); }}>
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

      <HistoryDialog ws={ws} id={dash.id} open={history} onOpenChange={setHistory} />
    </DataContext.Provider>
  );
}

function PageTabs() {
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.pageId);
  const [editing, setEditing] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) ref.current?.select(); }, [editing]);
  const commit = useEditor.getState().commit;
  const rename = (id: string, title: string) => commit({ ...doc, pages: doc.pages.map((p) => (p.id === id ? { ...p, title: title.trim().slice(0, 40) || p.title } : p)) }, `page:${id}`);
  return (
    <div role="tablist" aria-label="Pages" className="flex items-center gap-1 border-b">
      {doc.pages.map((p) => (
        <div key={p.id} className={cn("group flex items-center border-b-2", p.id === pageId ? "border-primary" : "border-transparent")}>
          {editing === p.id ? (
            <Input ref={ref} defaultValue={p.title} className="h-7 w-32" onBlur={(e) => { rename(p.id, e.target.value); setEditing(null); }} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          ) : (
            <button role="tab" aria-selected={p.id === pageId} onClick={() => useEditor.getState().setPage(p.id)} onDoubleClick={() => setEditing(p.id)} className="px-3 py-2 text-sm font-medium" title="Double-click to rename">{p.title}</button>
          )}
          {doc.pages.length > 1 && p.id === pageId && (
            <button aria-label={`Delete page ${p.title}`} className="mr-1 rounded p-0.5 text-muted-foreground hover:bg-muted" onClick={() => { if (p.widgets.length === 0 || window.confirm(`Delete the page "${p.title}" and its ${p.widgets.length} widgets?`)) commit({ ...doc, pages: doc.pages.filter((x) => x.id !== p.id) }); }}><X className="size-3.5" /></button>
          )}
        </div>
      ))}
      {doc.pages.length < 10 && (
        <button aria-label="Add page" className="ml-1 rounded p-1.5 text-muted-foreground hover:bg-muted" onClick={() => { const id = newId("p"); commit({ ...doc, pages: [...doc.pages, { id, title: `Page ${doc.pages.length + 1}`, widgets: [] }] }); useEditor.getState().setPage(id); }}><Plus className="size-4" /></button>
      )}
    </div>
  );
}

function HistoryDialog({ ws, id, open, onOpenChange }: { ws: string; id: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const versions = useDashboardVersions(ws, id, open);
  const actions = useDashboardActions(ws);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Version history</DialogTitle>
          <DialogDescription>Restoring puts that version back as your draft. It goes live only when you publish.</DialogDescription>
        </DialogHeader>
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
