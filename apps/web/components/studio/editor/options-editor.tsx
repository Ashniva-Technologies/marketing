"use client";

import type { StudioWidget, WidgetOptions, WidgetRule } from "@ashniva/shared";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const select = "h-9 rounded-lg border bg-card px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** Conditional formatting, target lines and the chart switches, shown where they mean something for the chart. */
export function OptionsEditor({ widget, metrics, onChange }: { widget: StudioWidget; metrics: { value: string; label: string }[]; onChange: (o: WidgetOptions | undefined) => void }) {
  const o = widget.options ?? {};
  const set = (patch: Partial<WidgetOptions>) => onChange({ ...o, ...patch });
  const t = widget.type;
  const lines = t === "timeseries" || t === "bar" || t === "combo";
  const rules = o.rules ?? [];
  const refs = o.refs ?? [];
  const setRule = (i: number, patch: Partial<WidgetRule>) => set({ rules: rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const toggle = (label: string, key: "cumulative" | "zoom" | "labels" | "optionalMetrics") => (
    <div className="flex items-center justify-between">
      <span className="text-sm">{label}</span>
      <Switch checked={!!o[key]} onCheckedChange={(on) => set({ [key]: on || undefined })} aria-label={label} />
    </div>
  );
  return (
    <div className="space-y-3">
      {(t === "timeseries" || t === "bar") && toggle("Running total", "cumulative")}
      {(t === "timeseries" || t === "bar" || t === "combo") && toggle("Zoom bar", "zoom")}
      {(t === "timeseries" || t === "bar" || t === "stacked_bar" || t === "combo") && toggle("Show values", "labels")}
      {(t === "timeseries" || t === "bar" || t === "table" || t === "combo") && metrics.length > 1 && toggle("Viewers can pick metrics", "optionalMetrics")}

      {(t === "table" || t === "pivot" || t === "scorecard") && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Conditional formatting</span>
            {rules.length < 10 && <Button variant="ghost" size="sm" onClick={() => set({ rules: [...rules, { metric: metrics[0]!.value, op: "gt", value: 0, tone: "good" }] })}><Plus /> Add rule</Button>}
          </div>
          {rules.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-1.5 rounded-lg border p-2">
              <select aria-label="Rule metric" className={select} value={r.metric} onChange={(e) => setRule(i, { metric: e.target.value })}>{metrics.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
              <select aria-label="Rule test" className={select} value={r.op} onChange={(e) => setRule(i, { op: e.target.value as WidgetRule["op"] })}>
                <option value="gt">is above</option><option value="gte">is at least</option><option value="lt">is below</option><option value="lte">is at most</option><option value="eq">equals</option><option value="between">is between</option>
              </select>
              <Input aria-label="Rule value" type="number" className="w-24" value={r.value} onChange={(e) => setRule(i, { value: Number(e.target.value) || 0 })} />
              {r.op === "between" && <Input aria-label="Rule upper value" type="number" className="w-24" value={r.to ?? r.value} onChange={(e) => setRule(i, { to: Number(e.target.value) || 0 })} />}
              <select aria-label="Rule colour" className={select} value={r.tone} onChange={(e) => setRule(i, { tone: e.target.value as WidgetRule["tone"] })}><option value="good">green</option><option value="warn">amber</option><option value="bad">red</option></select>
              <Button variant="ghost" size="icon" aria-label="Remove rule" onClick={() => set({ rules: rules.filter((_, j) => j !== i) })}><X /></Button>
            </div>
          ))}
          {rules.length > 0 && <p className="text-xs text-muted-foreground">For percentages, type the fraction: 0.25 means 25%.</p>}
        </div>
      )}

      {lines && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Target lines</span>
            {refs.length < 3 && <Button variant="ghost" size="sm" onClick={() => set({ refs: [...refs, { value: 0, label: "Target" }] })}><Plus /> Add line</Button>}
          </div>
          {refs.map((r, i) => (
            <div key={i} className="flex gap-1.5">
              <Input aria-label="Line value" type="number" className="w-28" value={r.value} onChange={(e) => set({ refs: refs.map((x, j) => (j === i ? { ...x, value: Number(e.target.value) || 0 } : x)) })} />
              <Input aria-label="Line label" maxLength={40} value={r.label} onChange={(e) => set({ refs: refs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <Button variant="ghost" size="icon" aria-label="Remove line" onClick={() => set({ refs: refs.filter((_, j) => j !== i) })}><X /></Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
