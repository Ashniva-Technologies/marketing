"use client";

import { PLATFORM_INFO, PRESET_TITLES, REPORT_PRESETS, resolveReportPreset, type DashboardDoc, type DashboardDTO, type ReportPreset, type StudioWidget } from "@ashniva/shared";
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { localToday } from "@/lib/date-range";
import { useWidgetData, type Controls } from "@/lib/studio-queries";
import { cn } from "@/lib/utils";
import { DataContext, WidgetFrame, type DataHook } from "./widgets/widget-frame";

/** The 12-column grid on a tablet or desktop, one column in reading order on a phone. Same markup in the editor's preview. */
export function StaticGrid({ widgets, flat }: { widgets: StudioWidget[]; flat?: boolean }) {
  const ordered = [...widgets].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  return (
    <div className="grid grid-cols-1 gap-4 md:auto-rows-[40px] md:grid-cols-12">
      {ordered.map((w) => (
        <div
          key={w.id}
          className="min-h-[var(--mh)] min-w-0 md:min-h-0 md:[grid-column:var(--c)] md:[grid-row:var(--r)]"
          style={{ "--c": `${w.layout.x + 1} / span ${w.layout.w}`, "--r": `${w.layout.y + 1} / span ${w.layout.h}`, "--mh": `${Math.max(w.layout.h * 40, w.type === "scorecard" ? 96 : 220)}px` } as React.CSSProperties}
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

export function FilterBar({ doc, state, onChange, locked }: { doc: DashboardDoc; state: ViewerState; onChange: (s: ViewerState) => void; locked: boolean }) {
  const range = resolveReportPreset(state.preset, localToday());
  if (locked) return <p className="text-sm text-muted-foreground">Showing {PRESET_TITLES[state.preset].toLowerCase()} · {range.from} to {range.to}</p>;
  const hasPlatform = doc.controls.items.some((c) => c.kind === "platform");
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dashboard filters">
      <Select value={state.preset} onValueChange={(v) => onChange({ ...state, preset: v as ReportPreset })}>
        <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
        <SelectContent>{REPORT_PRESETS.map((p) => <SelectItem key={p} value={p}>{PRESET_TITLES[p]}</SelectItem>)}</SelectContent>
      </Select>
      <span className="text-sm text-muted-foreground">{range.from} to {range.to}</span>
      {hasPlatform && <PlatformControl value={state.controls.platform ?? []} onChange={(v) => onChange({ ...state, controls: { ...state.controls, platform: v } })} />}
      {(state.controls.platform?.length ?? 0) > 0 && <button className="text-sm text-muted-foreground underline-offset-2 hover:underline" onClick={() => onChange({ ...state, controls: {} })}>Reset</button>}
    </div>
  );
}

/** Pages, filters and the grid of a dashboard, for anyone who may view it. */
export function DashboardViewer({ ws, dash, isClient }: { ws: string; dash: DashboardDTO; isClient: boolean }) {
  const [state, setState] = useState<ViewerState>({ preset: dash.doc.controls.date.preset, controls: {} });
  const [pageId, setPageId] = useState(dash.doc.pages[0]!.id);
  const page = dash.doc.pages.find((p) => p.id === pageId) ?? dash.doc.pages[0]!;
  const range = resolveReportPreset(state.preset, localToday());
  const published = dash.viewing === "published";

  // A client sees the dashboard exactly as it was shared: no range of their own, no filters.
  const useData: DataHook = (widget, pageNo) =>
    useWidgetData(ws, dash.id, widget.id, { published, from: isClient ? "" : range.from, to: isClient ? "" : range.to, controls: isClient ? {} : state.controls, page: pageNo });

  return (
    <DataContext.Provider value={useData}>
      <div className="space-y-4">
        <FilterBar doc={dash.doc} state={state} onChange={setState} locked={isClient} />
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
      </div>
    </DataContext.Provider>
  );
}
