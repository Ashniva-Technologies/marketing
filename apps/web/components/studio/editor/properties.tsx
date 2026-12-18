"use client";

import { CONTROL_KINDS, GROUPING_PREFIX, PLATFORM_INFO, PRESET_TITLES, REPORT_PRESETS, STUDIO_SOURCES, STUDIO_SOURCE_KEYS, type DashboardDoc, type QuerySpec, type ReportPreset, type StudioSourceKey, type StudioWidget } from "@ashniva/shared";
import { Copy, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useStudioValues } from "@/lib/studio-queries";
import { cn } from "@/lib/utils";
import { CalcsEditor, GroupingsEditor } from "./data-panels";
import { WIDGET_INFO, withSource } from "./model";

type QWidget = Extract<StudioWidget, { query: unknown }>;
const hasQuery = (w: StudioWidget): w is QWidget => "query" in w;

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function Pick<T extends string>({ value, onChange, options, className, ariaLabel }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; className?: string; ariaLabel?: string }) {
  return (
    <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value as T)} className={cn("h-9 w-full rounded-lg border bg-card px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50", className)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

function FilterRow({ ws, source, groupings, f, onChange, onRemove }: { ws: string; source: StudioSourceKey; groupings: DashboardDoc["groupings"]; f: QuerySpec["filters"][number]; onChange: (f: QuerySpec["filters"][number]) => void; onRemove: () => void }) {
  const dims = [...Object.entries(STUDIO_SOURCES[source].dims).filter(([, d]) => d.type !== "date").map(([k, d]) => [k, d.label] as const), ...groupings.map((g) => [`${GROUPING_PREFIX}${g.id}`, `${g.name} (grouping)`] as const)];
  const [search, setSearch] = useState("");
  const values = useStudioValues(ws, source, f.field, search, !f.field.startsWith(GROUPING_PREFIX));
  const meta = STUDIO_SOURCES[source].dims[f.field];
  const label = (v: string) => (meta?.type === "platform" ? PLATFORM_INFO[v as keyof typeof PLATFORM_INFO]?.name ?? v : v);
  return (
    <div className="space-y-1.5 rounded-lg border p-2">
      <div className="flex gap-1.5">
        <Pick ariaLabel="Filter field" value={f.field} onChange={(field) => onChange({ field, op: "in", values: [] })} options={dims.map(([k, label]) => ({ value: k, label }))} />
        <Pick ariaLabel="Filter type" value={f.op} onChange={(op) => onChange({ ...f, op })} className="w-28" options={[{ value: "in", label: "is" }, { value: "not_in", label: "is not" }, { value: "contains", label: "contains" }]} />
        <Button variant="ghost" size="icon" aria-label="Remove filter" onClick={onRemove}><X /></Button>
      </div>
      <div className="flex flex-wrap gap-1">
        {f.values.map((v) => (
          <button key={v} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs" onClick={() => onChange({ ...f, values: f.values.filter((x) => x !== v) })} aria-label={`Remove ${label(v)}`}>{label(v)} <X className="size-3" /></button>
        ))}
      </div>
      <Input placeholder={f.op === "contains" ? "Text to match, then press Enter" : "Search values"} value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && search.trim()) { e.preventDefault(); onChange({ ...f, values: [...new Set([...f.values, search.trim()])] }); setSearch(""); } }} className="h-8 text-sm" />
      {f.op !== "contains" && (
        <ul className="max-h-28 overflow-auto text-sm">
          {(values.data?.values ?? []).filter((v) => !f.values.includes(v)).slice(0, 30).map((v) => (
            <li key={v}><button className="w-full truncate rounded px-2 py-1 text-left hover:bg-muted" onClick={() => onChange({ ...f, values: [...f.values, v] })}>{label(v)}</button></li>
          ))}
          {values.isPending && <li className="px-2 py-1 text-xs text-muted-foreground">Loading…</li>}
        </ul>
      )}
    </div>
  );
}

export function WidgetProperties({ ws, widget, doc, dashboardCompare, onChange, onDuplicate, onDelete }: { ws: string; widget: StudioWidget; doc: DashboardDoc; dashboardCompare: boolean; onChange: (w: StudioWidget, group?: string) => void; onDuplicate: () => void; onDelete: () => void }) {
  const info = WIDGET_INFO[widget.type];
  const set = (patch: Partial<StudioWidget>, group?: string) => onChange({ ...widget, ...patch } as StudioWidget, group);
  const display = (patch: object) => onChange({ ...widget, display: { ...widget.display, ...patch } } as StudioWidget);
  const query = hasQuery(widget) ? widget.query : null;
  const setQuery = (patch: Partial<QuerySpec>) => hasQuery(widget) && onChange({ ...widget, query: { ...widget.query, ...patch } } as StudioWidget);
  const src = query ? STUDIO_SOURCES[query.source] : null;
  const dateDim = query?.dims.find((d) => src?.dims[d.field]?.type === "date");
  const groupDim = query?.dims.find((d) => src?.dims[d.field]?.type !== "date");
  const single = widget.type === "scorecard";
  const myGroupings = query ? doc.groupings.filter((g) => g.source === query.source) : [];
  const myCalcs = query ? doc.calcs.filter((c) => c.source === query.source) : [];
  const dimOptions = src ? [...Object.entries(src.dims).map(([k, d]) => ({ value: k, label: d.label })), ...myGroupings.map((g) => ({ value: `${GROUPING_PREFIX}${g.id}`, label: `${g.name} (grouping)` }))] : [];
  const measureEntries: [string, { label: string }][] = src ? [...Object.entries(src.measures), ...myCalcs.map((c): [string, { label: string }] => [`calc:${c.id}`, { label: `${c.name} (calculated)` }])] : [];
  const dimLabel = (f: string) => dimOptions.find((d) => d.value === f)?.label ?? f;
  const metricLabel = (m: string) => measureEntries.find(([k]) => k === m)?.[1].label ?? m;

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold">{info.label}</h2>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" aria-label="Duplicate widget" onClick={onDuplicate}><Copy /></Button>
          <Button variant="ghost" size="icon" aria-label="Delete widget" onClick={onDelete}><Trash2 /></Button>
        </div>
      </div>
      {widget.type !== "divider" && <Field label="Title"><Input value={widget.title ?? ""} maxLength={80} onChange={(e) => set({ title: e.target.value || undefined }, "title")} /></Field>}

      {query && src && (
        <>
          <Field label="Data source"><Pick value={query.source} onChange={(s) => onChange(withSource(widget as QWidget, s))} options={STUDIO_SOURCE_KEYS.map((k) => ({ value: k, label: STUDIO_SOURCES[k].label }))} /></Field>

          {widget.type === "timeseries" ? (
            <Field label="Group by date">
              <Pick value={dateDim?.grain ?? "day"} onChange={(grain) => setQuery({ dims: [{ field: "date", grain }] })} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} />
            </Field>
          ) : !single && widget.type !== "funnel" ? (
            <Field label="Group by">
              <Pick
                value={dateDim ? "date" : (groupDim?.field ?? "")}
                onChange={(f) => setQuery({ dims: f ? [{ field: f, ...(src.dims[f]?.type === "date" ? { grain: "day" as const } : {}) }] : [] })}
                options={[...(widget.type === "table" ? [] : [{ value: "", label: "Nothing (one total)" }]), ...dimOptions]}
              />
            </Field>
          ) : null}
          {dateDim && widget.type !== "timeseries" && <Field label="Date grain"><Pick value={dateDim.grain ?? "day"} onChange={(grain) => setQuery({ dims: [{ field: "date", grain }] })} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} /></Field>}

          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-muted-foreground">{single ? "Metric" : "Metrics"}</legend>
            <div className="max-h-52 space-y-0.5 overflow-auto rounded-lg border p-1">
              {measureEntries.map(([k, m]) => {
                const on = query.metrics.includes(k);
                return (
                  <label key={k} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted">
                    <input
                      type={single ? "radio" : "checkbox"}
                      name={`m-${widget.id}`}
                      checked={on}
                      onChange={() => setQuery({ metrics: single ? [k] : on ? (query.metrics.length > 1 ? query.metrics.filter((x) => x !== k) : query.metrics) : [...query.metrics, k].slice(0, 12) })}
                    />
                    {m.label}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {(widget.type === "table" || widget.type === "bar" || widget.type === "stacked_bar" || widget.type === "pie") && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Sort by"><Pick value={query.sort?.by ?? query.metrics[0]!} onChange={(by) => setQuery({ sort: { by, dir: query.sort?.dir ?? "desc" } })} options={[...query.dims.map((d) => ({ value: d.field, label: dimLabel(d.field) })), ...query.metrics.map((m) => ({ value: m, label: metricLabel(m) }))]} /></Field>
              <Field label="Order"><Pick value={query.sort?.dir ?? "desc"} onChange={(dir) => setQuery({ sort: { by: query.sort?.by ?? query.metrics[0]!, dir } })} options={[{ value: "desc", label: "High to low" }, { value: "asc", label: "Low to high" }]} /></Field>
            </div>
          )}
          {widget.type !== "table" && widget.type !== "scorecard" && widget.type !== "funnel" && widget.type !== "timeseries" && (
            <Field label="Show at most"><Input type="number" min={1} max={50} value={query.limit ?? 10} onChange={(e) => setQuery({ limit: Math.max(1, Math.min(50, Number(e.target.value) || 10)) })} /></Field>
          )}

          {(widget.type === "scorecard" || widget.type === "timeseries") && dashboardCompare && (
            <div className="flex items-center justify-between"><span className="text-sm">Compare with previous period</span><Switch checked={query.compare} onCheckedChange={(compare) => setQuery({ compare })} aria-label="Compare with previous period" /></div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between"><span className="text-xs font-semibold text-muted-foreground">Filters</span>
              {query.filters.length < 8 && <Button variant="ghost" size="sm" onClick={() => setQuery({ filters: [...query.filters, { field: dimOptions.find((d) => d.value !== "date" && src.dims[d.value]?.type !== "date")!.value, op: "in", values: [] }] })}><Plus /> Add</Button>}
            </div>
            {query.filters.map((f, i) => <FilterRow key={i} ws={ws} source={query.source} groupings={myGroupings} f={f} onChange={(nf) => setQuery({ filters: query.filters.map((x, j) => (j === i ? nf : x)) })} onRemove={() => setQuery({ filters: query.filters.filter((_, j) => j !== i) })} />)}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-sm">Ignore the dashboard&apos;s Platform filter</span>
            <Switch checked={!!widget.ignoreControls?.includes("platform")} onCheckedChange={(on) => set({ ignoreControls: on ? ["platform"] : undefined })} aria-label="Ignore the platform filter" />
          </div>
        </>
      )}

      {widget.type === "scorecard" && <Field label="Number format"><Pick value={widget.display.format ?? "auto"} onChange={(f) => display({ format: f === "auto" ? undefined : f })} options={[{ value: "auto", label: "Automatic" }, { value: "number", label: "Number" }, { value: "money", label: "Money" }, { value: "percent", label: "Percent" }, { value: "ratio", label: "Ratio (×)" }]} /></Field>}
      {widget.type === "timeseries" && <Field label="Style"><Pick value={widget.display.variant} onChange={(variant) => display({ variant })} options={[{ value: "line", label: "Line" }, { value: "area", label: "Area" }]} /></Field>}
      {(widget.type === "bar" || widget.type === "stacked_bar") && <Field label="Direction"><Pick value={widget.display.orientation} onChange={(orientation) => display({ orientation })} options={[{ value: "vertical", label: "Vertical" }, { value: "horizontal", label: "Horizontal" }]} /></Field>}
      {widget.type === "pie" && <div className="flex items-center justify-between"><span className="text-sm">Donut</span><Switch checked={widget.display.donut} onCheckedChange={(donut) => display({ donut })} aria-label="Donut" /></div>}
      {widget.type === "table" && <Field label="Rows per page"><Pick value={String(widget.display.pageSize) as "25" | "50" | "100"} onChange={(v) => display({ pageSize: Number(v) })} options={[{ value: "25", label: "25" }, { value: "50", label: "50" }, { value: "100", label: "100" }]} /></Field>}
      {widget.type === "text" && <Field label="Text" hint="**bold**, # heading, - list"><Textarea rows={7} value={widget.display.markdown} maxLength={4000} onChange={(e) => onChange({ ...widget, display: { markdown: e.target.value } }, "text")} /></Field>}
      {widget.type === "image" && (
        <>
          <Field label="Image link" hint="A link starting with https://"><Input value={widget.display.url} onChange={(e) => onChange({ ...widget, display: { ...widget.display, url: e.target.value } }, "url")} /></Field>
          <Field label="Describe it (for screen readers)"><Input value={widget.display.alt} onChange={(e) => onChange({ ...widget, display: { ...widget.display, alt: e.target.value } }, "alt")} /></Field>
        </>
      )}
    </div>
  );
}

const CONTROL_LABELS: Record<(typeof CONTROL_KINDS)[number], string> = { platform: "Platform", campaign: "Campaign", leadSource: "Lead source", site: "Site" };

export function DashboardSettings({ doc, onChange }: { doc: DashboardDoc; onChange: (d: DashboardDoc, group?: string) => void }) {
  const toggle = (kind: (typeof CONTROL_KINDS)[number], on: boolean) =>
    onChange({ ...doc, controls: { ...doc.controls, items: on ? [...doc.controls.items, { id: kind, kind, label: CONTROL_LABELS[kind], default: [] }] : doc.controls.items.filter((c) => c.kind !== kind) } });
  return (
    <div className="space-y-4 p-4">
      <h2 className="text-sm font-bold">Dashboard settings</h2>
      <Field label="Default date range"><Pick value={doc.controls.date.preset} onChange={(preset: ReportPreset) => onChange({ ...doc, controls: { ...doc.controls, date: { ...doc.controls.date, preset } } })} options={REPORT_PRESETS.map((p) => ({ value: p, label: PRESET_TITLES[p] }))} /></Field>
      <Field label="Compare with" hint="Used by widgets that have comparison turned on.">
        <Pick value={doc.controls.date.compare ?? "none"} onChange={(v) => onChange({ ...doc, controls: { ...doc.controls, date: { ...doc.controls.date, compare: v === "none" ? null : v } } })} options={[{ value: "previous_period", label: "Previous period" }, { value: "previous_year", label: "Same dates last year" }, { value: "none", label: "Nothing" }]} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold text-muted-foreground">Filters team members can use</legend>
        {CONTROL_KINDS.map((k) => (
          <div key={k} className="flex items-center justify-between">
            <span className="text-sm">{CONTROL_LABELS[k]}</span>
            <Switch checked={doc.controls.items.some((c) => c.kind === k)} aria-label={`${CONTROL_LABELS[k]} filter`} onCheckedChange={(on) => toggle(k, on)} />
          </div>
        ))}
        <p className="text-xs text-muted-foreground">A widget that has no such field ignores the filter.</p>
      </fieldset>
      <Field label="Chart colours"><Pick value={doc.theme.palette} onChange={(palette) => onChange({ ...doc, theme: { ...doc.theme, palette } })} options={[{ value: "brand", label: "Brand" }, { value: "categorical", label: "Distinct colours" }, { value: "mono", label: "One colour" }]} /></Field>
      <CalcsEditor doc={doc} onChange={onChange} />
      <GroupingsEditor doc={doc} onChange={onChange} />
      <p className="text-xs text-muted-foreground">Clients you share this with always see the dates and filters as you published them.</p>
    </div>
  );
}
