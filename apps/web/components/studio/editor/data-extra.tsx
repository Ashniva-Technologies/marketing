"use client";

import { STUDIO_SOURCES, STUDIO_SOURCE_KEYS, type DashboardDoc, type QuerySpec, type StudioSourceKey } from "@ashniva/shared";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const select = "h-9 w-full rounded-lg border bg-card px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** Numbers from a second source next to this chart's own, matched on its grouping. */
export function BlendEditor({ query, onChange }: { query: QuerySpec; onChange: (b: QuerySpec["blend"]) => void }) {
  const others = STUDIO_SOURCE_KEYS.filter((k) => k !== query.source && query.dims.every((d) => Object.hasOwn(STUDIO_SOURCES[k].dims, d.field)));
  const blend = query.blend;
  return (
    <div className="space-y-1.5">
      <span className="text-xs font-semibold text-muted-foreground">Add numbers from another source</span>
      <select aria-label="Second source" className={select} value={blend?.source ?? ""} onChange={(e) => onChange(e.target.value ? { source: e.target.value as StudioSourceKey, metrics: [Object.keys(STUDIO_SOURCES[e.target.value as StudioSourceKey].measures)[0]!] } : undefined)}>
        <option value="">None</option>
        {others.map((k) => <option key={k} value={k}>{STUDIO_SOURCES[k].label}</option>)}
      </select>
      {blend && (
        <div className="max-h-40 overflow-auto rounded-lg border p-1">
          {Object.entries(STUDIO_SOURCES[blend.source].measures).map(([k, m]) => {
            const on = blend.metrics.includes(k);
            return (
              <label key={k} className="flex items-center gap-2 px-1.5 py-0.5 text-sm">
                <input type="checkbox" checked={on} onChange={() => onChange({ ...blend, metrics: on ? (blend.metrics.length > 1 ? blend.metrics.filter((x) => x !== k) : blend.metrics) : [...blend.metrics, k].slice(0, 6) })} />
                {m.label}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ParamsEditor({ doc, onChange }: { doc: DashboardDoc; onChange: (d: DashboardDoc, group?: string) => void }) {
  const save = (params: DashboardDoc["params"], group?: string) => onChange({ ...doc, params }, group);
  const set = (i: number, patch: Partial<DashboardDoc["params"][number]>) => save(doc.params.map((p, j) => (j === i ? { ...p, ...patch } : p)), "param");
  const used = (key: string) => doc.calcs.some((c) => c.expr.includes(`{p_${key}}`));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-muted-foreground">Parameters</span>
        {doc.params.length < 10 && (
          <Button variant="ghost" size="sm" onClick={() => { let n = 1; while (doc.params.some((p) => p.key === `value${n}`)) n++; save([...doc.params, { key: `value${n}`, label: `Value ${n}`, value: 0, viewers: true }]); }}><Plus /> Add</Button>
        )}
      </div>
      {doc.params.map((p, i) => (
        <div key={p.key} className="space-y-1.5 rounded-lg border p-2">
          <div className="flex gap-1.5">
            <Input aria-label="Parameter label" maxLength={40} value={p.label} onChange={(e) => set(i, { label: e.target.value || p.key })} />
            <Input aria-label="Parameter value" type="number" className="w-24" value={p.value} onChange={(e) => set(i, { value: Number(e.target.value) || 0 })} />
            <Button variant="ghost" size="icon" aria-label={`Remove parameter ${p.label}`} disabled={used(p.key)} title={used(p.key) ? "A formula uses it" : undefined} onClick={() => save(doc.params.filter((_, j) => j !== i))}><X /></Button>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Use as <code>{`{p_${p.key}}`}</code> in formulas</span>
            <span className="flex items-center gap-1.5">Viewers can change <Switch checked={p.viewers} onCheckedChange={(viewers) => set(i, { viewers })} aria-label={`Viewers can change ${p.label}`} /></span>
          </div>
        </div>
      ))}
    </div>
  );
}
