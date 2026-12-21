"use client";

import { STUDIO_SOURCES, STUDIO_SOURCE_KEYS, type DashboardDoc, type StudioControl, type StudioSourceKey } from "@ashniva/shared";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { newId } from "../templates";

const select = "h-9 w-full rounded-lg border bg-card px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
const KINDS = [
  { value: "field", label: "List of values" },
  { value: "input", label: "Search box" },
  { value: "range", label: "Slider" },
  { value: "dimension", label: "Change the grouping" },
] as const;
type Extra = (typeof KINDS)[number]["value"];

const textFields = (s: StudioSourceKey) => Object.entries(STUDIO_SOURCES[s].dims).filter(([, d]) => d.type !== "date");

/** A working control of this kind, so the dashboard stays valid while it is being set up. */
function fresh(kind: Extra, source: StudioSourceKey, id: string): StudioControl {
  const [field, dim] = textFields(source)[0]!;
  const [metric, m] = Object.entries(STUDIO_SOURCES[source].measures)[0]!;
  const base = { id, source, default: [] };
  if (kind === "range") return { ...base, kind, metric, max: 1000, label: `Minimum ${m.label.toLowerCase()}` };
  if (kind === "dimension") return { ...base, kind, fields: textFields(source).slice(0, 3).map(([k]) => k), label: "Group by" };
  return { ...base, kind, field, label: dim.label };
}

/** Filters beyond the four on/off ones: a field's values, a search box, a slider, or a switch of grouping. */
export function ControlsEditor({ doc, onChange }: { doc: DashboardDoc; onChange: (d: DashboardDoc, group?: string) => void }) {
  const items = doc.controls.items;
  const save = (next: StudioControl[], group?: string) => onChange({ ...doc, controls: { ...doc.controls, items: next } }, group);
  const extra = items.filter((c) => KINDS.some((k) => k.value === c.kind));
  const replace = (id: string, c: StudioControl, group?: string) => save(items.map((x) => (x.id === id ? c : x)), group);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-muted-foreground">More controls</span>
        {items.length < 12 && <Button variant="ghost" size="sm" onClick={() => save([...items, fresh("field", "ads", newId())])}><Plus /> Add</Button>}
      </div>
      {extra.map((c) => (
        <div key={c.id} className="space-y-1.5 rounded-lg border p-2">
          <div className="flex gap-1.5">
            <select aria-label="Control type" className={select} value={c.kind} onChange={(e) => replace(c.id, fresh(e.target.value as Extra, c.source!, c.id))}>{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
            <Button variant="ghost" size="icon" aria-label={`Remove control ${c.label}`} onClick={() => save(items.filter((x) => x.id !== c.id))}><X /></Button>
          </div>
          <select aria-label="Control source" className={select} value={c.source} onChange={(e) => replace(c.id, fresh(c.kind as Extra, e.target.value as StudioSourceKey, c.id))}>{STUDIO_SOURCE_KEYS.map((s) => <option key={s} value={s}>{STUDIO_SOURCES[s].label}</option>)}</select>
          {(c.kind === "field" || c.kind === "input") && (
            <select aria-label="Control field" className={select} value={c.field} onChange={(e) => replace(c.id, { ...c, field: e.target.value, label: STUDIO_SOURCES[c.source!].dims[e.target.value]!.label })}>{textFields(c.source!).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}</select>
          )}
          {c.kind === "range" && (
            <>
              <select aria-label="Slider number" className={select} value={c.metric} onChange={(e) => replace(c.id, { ...c, metric: e.target.value })}>{Object.entries(STUDIO_SOURCES[c.source!].measures).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}</select>
              <Input aria-label="Highest value" type="number" min={1} value={c.max} onChange={(e) => replace(c.id, { ...c, max: Math.max(1, Number(e.target.value) || 1) }, "control")} />
            </>
          )}
          {c.kind === "dimension" && (
            <div className="max-h-32 overflow-auto rounded-lg border p-1">
              {textFields(c.source!).map(([k, d]) => {
                const on = c.fields!.includes(k);
                return (
                  <label key={k} className="flex items-center gap-2 px-1.5 py-0.5 text-sm">
                    <input type="checkbox" checked={on} onChange={() => replace(c.id, { ...c, fields: on ? (c.fields!.length > 1 ? c.fields!.filter((f) => f !== k) : c.fields) : [...c.fields!, k] })} />
                    {d.label}
                  </label>
                );
              })}
            </div>
          )}
          <Input aria-label="Control label" maxLength={40} value={c.label} onChange={(e) => replace(c.id, { ...c, label: e.target.value }, "control-label")} />
        </div>
      ))}
    </div>
  );
}
