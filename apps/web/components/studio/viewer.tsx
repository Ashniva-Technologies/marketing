"use client";

import { PLATFORM_INFO, PRESET_TITLES, REPORT_PRESETS, resolveReportPreset, type DashboardDoc, type DashboardDTO, type ReportPreset, type StudioWidget } from "@ashniva/shared";
import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { localToday } from "@/lib/date-range";
import { encodeControls, useStudioValues, useWidgetData, type Controls } from "@/lib/studio-queries";
import { cn } from "@/lib/utils";
import { readViewerState, writeViewerState } from "./viewer-url";
import { DataContext, WidgetFrame, type DataHook } from "./widgets/widget-frame";
import { MetaProvider, ViewerFooter, WidgetToolsContext, type WidgetTools } from "./widgets/widget-tools";

/** The 12-column grid on a tablet or desktop; on a phone, reading order with scorecards two across and charts 240px tall. Same markup in the editor's preview. */
export function StaticGrid({ widgets, flat }: { widgets: StudioWidget[]; flat?: boolean }) {
  const ordered = [...widgets].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  const phoneHeight = (w: StudioWidget) => (w.type === "scorecard" ? 96 : w.type === "table" ? Math.min(Math.max(w.layout.h * 40, 220), 360) : w.type === "text" || w.type === "image" || w.type === "divider" ? Math.max(w.layout.h * 40, 48) : 240);
  return (
    <div className="grid grid-cols-2 gap-4 md:auto-rows-[40px] md:grid-cols-12">
      {ordered.map((w) => (
        <div
          key={w.id}
          className={cn("min-h-[var(--mh)] min-w-0 md:min-h-0 md:[grid-column:var(--c)] md:[grid-row:var(--r)]", w.type === "scorecard" ? "col-span-1" : "col-span-2")}
          style={{ "--c": `${w.layout.x + 1} / span ${w.layout.w}`, "--r": `${w.layout.y + 1} / span ${w.layout.h}`, "--mh": `${phoneHeight(w)}px` } as React.CSSProperties}
        >
          <WidgetFrame widget={w} flat={flat} />
        </div>
      ))}
    </div>
  );
}

export interface ViewerState {
  preset: ReportPreset;
  controls: Controls;
}

export function PlatformControl({ value, onChange, label = "Platform" }: { value: string[]; onChange: (v: string[]) => void; label?: string }) {
  return (
    <Popover>
      <PopoverTrigger className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted", value.length > 0 && "border-primary/50")}>
        {label}
        {value.length > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">{value.length}</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-72 w-60 overflow-auto p-1.5">
        {Object.values(PLATFORM_INFO).map((p) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
            <Checkbox checked={value.includes(p.id)} onCheckedChange={(on) => onChange(on ? [...value, p.id] : value.filter((x) => x !== p.id))} />
            {p.name}
          </label>
        ))}
        {value.length > 0 && <button className="mt-1 w-full rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted" onClick={() => onChange([])}>Clear</button>}
      </PopoverContent>
    </Popover>
  );
}

const VALUE_SOURCE: Record<string, [string, string]> = { campaign: ["ads", "campaign"], leadSource: ["leads", "leadSource"], site: ["website", "site"] };

/** A picker for a text field (campaign, lead source, site): search, tick values. */
export function ValuesControl({ ws, kind, label, value, onChange }: { ws: string; kind: string; label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [source, dim] = VALUE_SOURCE[kind] ?? ["ads", "campaign"];
  const values = useStudioValues(ws, source, dim, search, open);
  const shown = [...new Set([...value, ...(values.data?.values ?? [])])];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted", value.length > 0 && "border-primary/50")}>
        {label}
        {value.length > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">{value.length}</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <input autoFocus placeholder={`Search ${label.toLowerCase()}`} value={search} onChange={(e) => setSearch(e.target.value)} className="mb-1.5 h-8 w-full rounded-md border bg-card px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
        <div className="max-h-60 overflow-auto">
          {shown.map((v) => (
            <label key={v} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
              <Checkbox checked={value.includes(v)} onCheckedChange={(on) => onChange(on ? [...value, v] : value.filter((x) => x !== v))} />
              <span className="truncate">{v}</span>
            </label>
          ))}
          {values.isPending && <p className="px-2 py-1.5 text-xs text-muted-foreground">Loading…</p>}
          {!values.isPending && shown.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">Nothing found</p>}
        </div>
        {value.length > 0 && <button className="mt-1 w-full rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted" onClick={() => onChange([])}>Clear</button>}
      </PopoverContent>
    </Popover>
  );
}

export function FilterBar({ ws, doc, state, onChange, locked }: { ws: string; doc: DashboardDoc; state: ViewerState; onChange: (s: ViewerState) => void; locked: boolean }) {
  const isMobile = useIsMobile();
  const range = resolveReportPreset(state.preset, localToday());
  if (locked) return <p className="text-sm text-muted-foreground">Showing {PRESET_TITLES[state.preset].toLowerCase()} · {range.from} to {range.to}</p>;
  const pickedCount = Object.values(state.controls).filter((v) => v.length > 0).length;
  const active = pickedCount + (state.preset !== doc.controls.date.preset ? 1 : 0);
  const controls = (
    <>
      <Select value={state.preset} onValueChange={(v) => onChange({ ...state, preset: v as ReportPreset })}>
        <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
        <SelectContent>{REPORT_PRESETS.map((p) => <SelectItem key={p} value={p}>{PRESET_TITLES[p]}</SelectItem>)}</SelectContent>
      </Select>
      <span className="text-sm text-muted-foreground">{range.from} to {range.to}</span>
      {doc.controls.items.map((c) =>
        c.kind === "platform" ? (
          <PlatformControl key={c.id} label={c.label} value={state.controls.platform ?? []} onChange={(v) => onChange({ ...state, controls: { ...state.controls, platform: v } })} />
        ) : (
          <ValuesControl key={c.id} ws={ws} kind={c.kind} label={c.label} value={state.controls[c.kind] ?? []} onChange={(v) => onChange({ ...state, controls: { ...state.controls, [c.kind]: v } })} />
        ),
      )}
      {pickedCount > 0 && <button className="text-sm text-muted-foreground underline-offset-2 hover:underline" onClick={() => onChange({ ...state, controls: {} })}>Reset</button>}
    </>
  );
  if (isMobile) {
    return (
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="outline" className="w-full justify-between"><span className="flex items-center gap-2"><SlidersHorizontal className="size-4" /> Filters{active > 0 ? ` · ${active}` : ""}</span><span className="text-xs text-muted-foreground">{PRESET_TITLES[state.preset]}</span></Button>
        </SheetTrigger>
        <SheetContent side="bottom" className="max-h-[85svh] overflow-y-auto">
          <SheetHeader><SheetTitle>Filters</SheetTitle></SheetHeader>
          <div className="flex flex-col items-start gap-3 p-4" role="group" aria-label="Dashboard filters">{controls}</div>
        </SheetContent>
      </Sheet>
    );
  }
  return <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dashboard filters">{controls}</div>;
}

/** Pages, filters and the grid of a dashboard, for anyone who may view it. */
export function DashboardViewer({ ws, dash, isClient }: { ws: string; dash: DashboardDTO; isClient: boolean }) {
  const defaultPreset = dash.doc.controls.date.preset;
  const [state, setState] = useState<ViewerState>(() => (isClient ? { preset: defaultPreset, controls: {} } : readViewerState(typeof window === "undefined" ? "" : window.location.search, defaultPreset)));
  const [pageId, setPageId] = useState(dash.doc.pages[0]!.id);
  const page = dash.doc.pages.find((p) => p.id === pageId) ?? dash.doc.pages[0]!;
  const range = resolveReportPreset(state.preset, localToday());
  const published = dash.viewing === "published";
  const view = (next: ViewerState) => {
    setState(next);
    if (!isClient) window.history.replaceState(null, "", `${window.location.pathname}${writeViewerState(window.location.search, next, defaultPreset)}`);
  };

  // A client sees the dashboard exactly as it was shared: no range of their own, no filters.
  const useData: DataHook = (widget, pageNo) =>
    useWidgetData(ws, dash.id, widget.id, { published, from: isClient ? "" : range.from, to: isClient ? "" : range.to, controls: isClient ? {} : state.controls, page: pageNo });

  const base = `/api/workspaces/${ws}/dashboards/${dash.id}/widgets`;
  const qs = (w: string) => {
    const p = new URLSearchParams({ v: published ? "published" : "draft", ...(isClient ? {} : { from: range.from, to: range.to }) });
    const c = isClient ? undefined : encodeControls(state.controls);
    if (c) p.set("c", c);
    return `${base}/${w}/csv?${p}`;
  };
  const tools: WidgetTools = { menu: true, csvUrl: qs, editHref: dash.canEdit ? (w) => `/w/${ws}/dashboards/${dash.id}/edit?widget=${encodeURIComponent(w)}` : undefined };

  return (
    <DataContext.Provider value={useData}>
      <WidgetToolsContext.Provider value={tools}>
        <MetaProvider>
          <div className="space-y-4">
            <FilterBar ws={ws} doc={dash.doc} state={state} onChange={view} locked={isClient} />
            {dash.doc.pages.length > 1 && (
              <div role="tablist" className="flex gap-1 overflow-x-auto border-b">
                {dash.doc.pages.map((p) => (
                  <button key={p.id} role="tab" aria-selected={p.id === page.id} onClick={() => setPageId(p.id)} className={cn("whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", p.id === page.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                    {p.title}
                  </button>
                ))}
              </div>
            )}
            {page.widgets.length === 0 ? <p className="py-16 text-center text-sm text-muted-foreground">This page is empty.</p> : <StaticGrid widgets={page.widgets} />}
            <ViewerFooter />
          </div>
        </MetaProvider>
      </WidgetToolsContext.Provider>
    </DataContext.Provider>
  );
}
