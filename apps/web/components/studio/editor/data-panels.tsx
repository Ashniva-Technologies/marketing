"use client";

import { checkExpr, checkTextFormula, textFormulaFields, TEXT_FUNCTIONS, GROUP_MATCHES, GROUPING_PREFIX, STUDIO_SOURCES, STUDIO_SOURCE_KEYS, type DashboardDoc, type StudioCalc, type StudioGrouping, type StudioSourceKey } from "@ashniva/shared";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { newId } from "../templates";
import { Field, Pick } from "./properties";

const FORMATS = [{ value: "number", label: "Number" }, { value: "money", label: "Money" }, { value: "percent", label: "Percent" }, { value: "ratio", label: "Ratio (×)" }] as const;
const MATCH_LABELS: Record<(typeof GROUP_MATCHES)[number], string> = { contains: "contains", equals: "is exactly", starts_with: "starts with", ends_with: "ends with", in: "is one of", regex: "matches pattern" };

/** How many widgets use a calculated field or a grouping, so deleting one doesn't silently break them. */
export function usageOf(doc: DashboardDoc, ref: string) {
  let n = 0;
  for (const p of doc.pages) for (const w of p.widgets) if ("query" in w && w.query && (w.query.metrics.includes(ref) || w.query.dims.some((d) => d.field === ref) || w.query.filters.some((f) => f.field === ref))) n++;
  return n;
}

function CalcForm({ initial, onSave, onCancel, taken, params }: { initial: StudioCalc; onSave: (c: StudioCalc) => void; onCancel: () => void; taken: Set<string>; params: string[] }) {
  const [c, setC] = useState(initial);
  const measures = Object.entries(STUDIO_SOURCES[c.source].measures);
  const problem = c.expr.trim() === "" ? "Write a formula." : checkExpr(c.expr, new Set([...measures.map(([k]) => k), ...params]));
  const nameProblem = !c.name.trim() ? "Give it a name." : taken.has(c.name.trim().toLowerCase()) ? "Another calculated field has this name." : null;
  return (
    <div className="space-y-2.5 rounded-lg border p-3">
      <Field label="Name"><Input value={c.name} maxLength={60} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
      <Field label="Source"><Pick value={c.source} onChange={(source: StudioSourceKey) => setC({ ...c, source, expr: "" })} options={STUDIO_SOURCE_KEYS.map((k) => ({ value: k, label: STUDIO_SOURCES[k].label }))} /></Field>
      <Field label="Formula" hint="+ − × ÷, > < =, and if(), min(), max(), round(), coalesce()… e.g. if({spend} > 0, {conversionValue} / {spend}, 0)">
        <Input value={c.expr} maxLength={200} aria-invalid={!!problem} onChange={(e) => setC({ ...c, expr: e.target.value })} className="font-mono text-sm" />
      </Field>
      <div className="flex flex-wrap gap-1" aria-label="Fields you can use">
        {measures.map(([k, m]) => (
          <button key={k} type="button" title={`Insert {${k}}`} onClick={() => setC({ ...c, expr: `${c.expr}${c.expr && !c.expr.endsWith(" ") ? " " : ""}{${k}}` })} className="rounded-full bg-muted px-2 py-0.5 text-xs hover:bg-primary/10">{m.label}</button>
        ))}
      </div>
      <Field label="Show as"><Pick value={c.format} onChange={(format) => setC({ ...c, format })} options={[...FORMATS]} /></Field>
      {(problem || nameProblem) && <p role="alert" className="text-xs text-destructive">{nameProblem ?? problem}</p>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button size="sm" disabled={!!problem || !!nameProblem} onClick={() => onSave({ ...c, name: c.name.trim(), expr: c.expr.trim() })}>Save</Button>
      </div>
    </div>
  );
}

export function CalcsEditor({ doc, onChange }: { doc: DashboardDoc; onChange: (d: DashboardDoc) => void }) {
  const [editing, setEditing] = useState<StudioCalc | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isNew = editing && !doc.calcs.some((c) => c.id === editing.id);
  return (
    <section className="space-y-2" aria-label="Calculated fields">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Calculated fields</h3>
        {doc.calcs.length < 30 && !editing && <Button variant="ghost" size="sm" onClick={() => setEditing({ id: newId("c"), name: "", source: "ads", expr: "", format: "number" })}><Plus /> Add</Button>}
      </div>
      {doc.calcs.length === 0 && !editing && <p className="text-xs text-muted-foreground">Make your own number from others, like revenue per click.</p>}
      <ul className="space-y-1">
        {doc.calcs.map((c) => (
          <li key={c.id} className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-sm">
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className="block truncate font-mono text-xs text-muted-foreground">{c.expr}</span></span>
            <Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`} onClick={() => { setMessage(null); setEditing(c); }}><Pencil /></Button>
            <Button variant="ghost" size="icon" aria-label={`Delete ${c.name}`} onClick={() => {
              const n = usageOf(doc, `calc:${c.id}`);
              if (n > 0) return setMessage(`"${c.name}" is used by ${n} widget${n === 1 ? "" : "s"}. Remove it from them first.`);
              setMessage(null);
              onChange({ ...doc, calcs: doc.calcs.filter((x) => x.id !== c.id) });
            }}><Trash2 /></Button>
          </li>
        ))}
      </ul>
      {message && <p role="alert" className="text-xs text-destructive">{message}</p>}
      {editing && (
        <CalcForm
          params={doc.params.map((p) => `p_${p.key}`)}
          initial={editing}
          taken={new Set(doc.calcs.filter((c) => c.id !== editing.id).map((c) => c.name.toLowerCase()))}
          onCancel={() => setEditing(null)}
          onSave={(c) => { onChange({ ...doc, calcs: isNew ? [...doc.calcs, c] : doc.calcs.map((x) => (x.id === c.id ? c : x)) }); setEditing(null); }}
        />
      )}
    </section>
  );
}

const textDims = (source: StudioSourceKey) => Object.entries(STUDIO_SOURCES[source].dims).filter(([, d]) => d.type !== "date");

function GroupingForm({ initial, onSave, onCancel }: { initial: StudioGrouping; onSave: (g: StudioGrouping) => void; onCancel: () => void }) {
  const [g, setG] = useState(initial);
  // Values are typed as one comma-separated line per rule and split when saved.
  const [texts, setTexts] = useState(() => g.rules.map((r) => r.values.join(", ")));
  const setRule = (i: number, patch: Partial<StudioGrouping["rules"][number]>) => setG({ ...g, rules: g.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const parsed = g.rules.map((r, i) => ({ ...r, values: (texts[i] ?? "").split(",").map((v) => v.trim()).filter(Boolean) }));
  const byFormula = g.formula !== undefined;
  const formulaProblem = byFormula ? checkTextFormula(g.formula!, new Set(Object.keys(STUDIO_SOURCES[g.source].dims))) : null;
  const problem = !g.name.trim() ? "Give it a name." : byFormula ? formulaProblem : parsed.some((r) => !r.label.trim()) ? "Every bucket needs a name." : parsed.some((r) => r.values.length === 0) ? "Every bucket needs at least one word to look for." : null;
  return (
    <div className="space-y-2.5 rounded-lg border p-3">
      <Field label="Name"><Input value={g.name} maxLength={40} onChange={(e) => setG({ ...g, name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Source"><Pick value={g.source} onChange={(source: StudioSourceKey) => setG({ ...g, source, field: textDims(source)[0]![0] })} options={STUDIO_SOURCE_KEYS.map((k) => ({ value: k, label: STUDIO_SOURCES[k].label }))} /></Field>
        {!byFormula && <Field label="Group by"><Pick value={g.field} onChange={(field) => setG({ ...g, field })} options={textDims(g.source).map(([k, d]) => ({ value: k, label: d.label }))} /></Field>}
      </div>
      <Field label="Made from"><Pick value={byFormula ? "formula" : "buckets"} onChange={(v) => setG({ ...g, formula: v === "formula" ? "" : undefined, rules: v === "formula" ? [] : [{ label: "", match: "contains", values: [] }] })} options={[{ value: "buckets", label: "Buckets I name" }, { value: "formula", label: "A text or date formula" }]} /></Field>
      {byFormula && (
        <Field label="Formula" hint={'e.g. concat({platform}, " / ", {campaign}), split({campaign}, "_", 1), monthname({date}), quarter({date})'}>
          <Input value={g.formula} maxLength={200} aria-invalid={!!formulaProblem} className="font-mono text-sm" onChange={(e) => setG({ ...g, formula: e.target.value })} />
          <p className="text-xs text-muted-foreground">Functions: {Object.keys(TEXT_FUNCTIONS).join(", ")}</p>
        </Field>
      )}
      {!byFormula && (<>
      <p className="text-xs text-muted-foreground">Rows go into the first bucket that matches.</p>
      {g.rules.map((r, i) => (
        <div key={i} className="space-y-1.5 rounded-md bg-muted/50 p-2">
          <div className="flex gap-1.5">
            <Input aria-label="Bucket name" placeholder="Bucket name" value={r.label} maxLength={40} onChange={(e) => setRule(i, { label: e.target.value })} />
            <Pick ariaLabel="Match type" value={r.match} onChange={(match) => setRule(i, { match })} className="w-32" options={GROUP_MATCHES.map((m) => ({ value: m, label: MATCH_LABELS[m] }))} />
            {g.rules.length > 1 && <Button variant="ghost" size="icon" aria-label="Remove bucket" onClick={() => { setG({ ...g, rules: g.rules.filter((_, j) => j !== i) }); setTexts(texts.filter((_, j) => j !== i)); }}><Trash2 /></Button>}
          </div>
          <Input aria-label="Words to look for" placeholder="Words, separated by commas" value={texts[i] ?? ""} onChange={(e) => setTexts(texts.map((t, j) => (j === i ? e.target.value : t)))} />
        </div>
      ))}
      {g.rules.length < 20 && <Button variant="ghost" size="sm" onClick={() => { setG({ ...g, rules: [...g.rules, { label: "", match: "contains", values: [] }] }); setTexts([...texts, ""]); }}><Plus /> Add bucket</Button>}
      <Field label="Everything else is called"><Input value={g.otherLabel} maxLength={40} onChange={(e) => setG({ ...g, otherLabel: e.target.value })} /></Field>
      </>)}
      {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button size="sm" disabled={!!problem} onClick={() => onSave({ ...g, name: g.name.trim(), otherLabel: g.otherLabel.trim() || "Other", rules: byFormula ? [] : parsed.map((r) => ({ ...r, label: r.label.trim() })), field: byFormula ? (textFormulaFields(g.formula!)[0] ?? g.field) : g.field })}>Save</Button>
      </div>
    </div>
  );
}

export function GroupingsEditor({ doc, onChange }: { doc: DashboardDoc; onChange: (d: DashboardDoc) => void }) {
  const [editing, setEditing] = useState<StudioGrouping | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isNew = editing && !doc.groupings.some((g) => g.id === editing.id);
  return (
    <section className="space-y-2" aria-label="Groupings">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Groupings</h3>
        {doc.groupings.length < 10 && !editing && <Button variant="ghost" size="sm" onClick={() => setEditing({ id: newId("g"), name: "", source: "ads", field: "campaign", otherLabel: "Other", rules: [{ label: "", match: "contains", values: [] }] })}><Plus /> Add</Button>}
      </div>
      {doc.groupings.length === 0 && !editing && <p className="text-xs text-muted-foreground">Put campaigns, sources or pages into buckets you name, like Brand and Non-brand.</p>}
      <ul className="space-y-1">
        {doc.groupings.map((g) => (
          <li key={g.id} className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-sm">
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{g.name}</span><span className="block truncate text-xs text-muted-foreground">{g.formula ?? `${STUDIO_SOURCES[g.source].dims[g.field]?.label} · ${g.rules.length} bucket${g.rules.length === 1 ? "" : "s"}`}</span></span>
            <Button variant="ghost" size="icon" aria-label={`Edit ${g.name}`} onClick={() => { setMessage(null); setEditing(g); }}><Pencil /></Button>
            <Button variant="ghost" size="icon" aria-label={`Delete ${g.name}`} onClick={() => {
              const n = usageOf(doc, `${GROUPING_PREFIX}${g.id}`);
              if (n > 0) return setMessage(`"${g.name}" is used by ${n} widget${n === 1 ? "" : "s"}. Remove it from them first.`);
              setMessage(null);
              onChange({ ...doc, groupings: doc.groupings.filter((x) => x.id !== g.id) });
            }}><Trash2 /></Button>
          </li>
        ))}
      </ul>
      {message && <p role="alert" className="text-xs text-destructive">{message}</p>}
      {editing && <GroupingForm key={editing.id} initial={editing} onCancel={() => setEditing(null)} onSave={(g) => { onChange({ ...doc, groupings: isNew ? [...doc.groupings, g] : doc.groupings.map((x) => (x.id === g.id ? g : x)) }); setEditing(null); }} />}
    </section>
  );
}
