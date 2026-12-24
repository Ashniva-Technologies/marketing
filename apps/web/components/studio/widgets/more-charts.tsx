"use client";

import type { StudioResult, StudioWidget } from "@ashniva/shared";
import { Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Sankey, Scatter, ScatterChart, Tooltip, Treemap, XAxis, YAxis, ZAxis, BarChart, Brush, LabelList } from "recharts";
import { cn } from "@/lib/utils";
import { formatDim, formatValue, SERIES_COLORS } from "../format";
import { fiveNumbers, isAdditive, pivot, toneOf, TONE_CLASS } from "./chart-data";

const axis = { fontSize: 11, fill: "var(--muted-foreground)" } as const;
const tip = { borderRadius: 10, fontSize: 12 } as const;
const color = (i: number) => SERIES_COLORS[i % SERIES_COLORS.length]!;
type W<T extends StudioWidget["type"]> = Extract<StudioWidget, { type: T }>;

const dimsOf = (r: StudioResult) => r.columns.filter((c) => c.kind === "dim");
const metricsOf = (r: StudioResult) => r.columns.filter((c) => c.kind === "metric");
const label = (r: StudioResult, row: StudioResult["rows"][number], i = 0) => formatDim(String(row[i] ?? ""), r.columns[i]!.format);

export function PivotView({ widget, result }: { widget: W<"pivot">; result: StudioResult }) {
  const g = pivot(result);
  const m = metricsOf(result)[0]!;
  const max = Math.max(0, ...g.cells.flat().map((v) => v ?? 0));
  const totals = isAdditive(widget.query.source, m);
  const sum = (xs: (number | null)[]) => xs.reduce<number>((a, v) => a + (v ?? 0), 0);
  const show = (v: number | null) => formatValue(v, m.format, result.currency, { short: true });
  return (
    <div className="h-full overflow-auto">
      <table className="w-full min-w-max text-sm">
        <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="sticky left-0 bg-card border-b px-2 py-1.5 text-left font-semibold">{dimsOf(result)[0]!.label}</th>
            {g.cols.map((c) => <th key={c} scope="col" className="whitespace-nowrap border-b px-2 py-1.5 text-right font-semibold">{c}</th>)}
            {totals && <th scope="col" className="border-b px-2 py-1.5 text-right font-bold">Total</th>}
          </tr>
        </thead>
        <tbody>
          {g.rows.map((name, ri) => (
            <tr key={name} className="border-b last:border-0">
              <th scope="row" className="sticky left-0 max-w-[14rem] truncate bg-card px-2 py-1.5 text-left font-medium">{name}</th>
              {g.cells[ri]!.map((v, ci) => {
                const tone = toneOf(widget.options?.rules, m.key, v);
                const heat = widget.display.heat && !tone && v != null && max > 0 ? `color-mix(in srgb, var(--chart-1) ${Math.round((v / max) * 45)}%, transparent)` : undefined;
                return <td key={ci} className={cn("tabular px-2 py-1.5 text-right", tone && TONE_CLASS[tone])} style={{ background: heat }}>{show(v)}</td>;
              })}
              {totals && <td className="tabular px-2 py-1.5 text-right font-semibold">{show(sum(g.cells[ri]!))}</td>}
            </tr>
          ))}
          {totals && (
            <tr className="border-t font-semibold">
              <th scope="row" className="sticky left-0 bg-card px-2 py-1.5 text-left">Total</th>
              {g.cols.map((c, ci) => <td key={c} className="tabular px-2 py-1.5 text-right">{show(sum(g.cells.map((r) => r[ci]!)))}</td>)}
              <td className="tabular px-2 py-1.5 text-right">{show(sum(g.cells.flat()))}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function ComboView({ widget, result }: { widget: W<"combo">; result: StudioResult }) {
  const dim = dimsOf(result)[0]!;
  const metrics = metricsOf(result);
  const data = result.rows.map((r) => Object.fromEntries(result.columns.map((c, i) => [c.key, c.kind === "dim" ? label(result, r, i) : r[i]])));
  const fmt = (v: unknown, key: unknown) => formatValue(v as number, metrics.find((m) => m.key === key)?.format ?? "number", result.currency, { short: true });
  const right = widget.display.rightAxis ? "right" : "left";
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey={dim.key} tick={axis} tickLine={false} axisLine={false} minTickGap={16} />
        <YAxis yAxisId="left" tick={axis} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => fmt(v, metrics[0]!.key)} />
        {widget.display.rightAxis && <YAxis yAxisId="right" orientation="right" tick={axis} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => fmt(v, metrics[1]?.key)} />}
        <Tooltip formatter={(v, n) => [fmt(v, n), metrics.find((m) => m.key === n)?.label ?? String(n)]} contentStyle={tip} />
        {widget.display.legend && <Legend formatter={(n) => metrics.find((m) => m.key === n)?.label ?? n} wrapperStyle={{ fontSize: 11 }} />}
        <Bar yAxisId="left" dataKey={metrics[0]!.key} fill={color(0)} radius={[4, 4, 0, 0]}>
          {widget.options?.labels && <LabelList position="top" fontSize={10} formatter={(v: unknown) => fmt(v, metrics[0]!.key)} />}
        </Bar>
        {metrics.slice(1).map((m, i) => <Line key={m.key} yAxisId={right} dataKey={m.key} stroke={color(i + 1)} strokeWidth={2} dot={false} />)}
        {widget.options?.refs?.map((r, i) => <ReferenceLine key={i} yAxisId="left" y={r.value} stroke="var(--foreground)" strokeDasharray="4 4" label={{ value: r.label, fontSize: 10, position: "insideTopRight" }} />)}
        {widget.options?.zoom && <Brush dataKey={dim.key} height={18} stroke="var(--chart-1)" />}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function ScatterView({ result }: { result: StudioResult }) {
  const [x, y, z] = metricsOf(result);
  const at = dimsOf(result).length;
  const data = result.rows.map((r) => ({ name: label(result, r), x: Number(r[at]) || 0, y: Number(r[at + 1]) || 0, z: z ? Number(r[at + 2]) || 0 : 1 }));
  const fmt = (v: unknown, m: typeof x) => formatValue(v as number, m!.format, result.currency, { short: true });
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ScatterChart margin={{ top: 6, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid stroke="var(--border)" />
        <XAxis type="number" dataKey="x" name={x!.label} tick={axis} tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, x)} />
        <YAxis type="number" dataKey="y" name={y!.label} tick={axis} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => fmt(v, y)} />
        <ZAxis type="number" dataKey="z" name={z?.label ?? ""} range={z ? [40, 500] : [60, 60]} />
        <Tooltip
          content={({ active, payload }) => {
            const p = payload?.[0]?.payload as (typeof data)[number] | undefined;
            if (!active || !p) return null;
            return (
              <div className="rounded-lg border bg-card p-2 text-xs shadow">
                <p className="font-semibold">{p.name}</p>
                <p>{x!.label}: {fmt(p.x, x)}</p>
                <p>{y!.label}: {fmt(p.y, y)}</p>
                {z && <p>{z.label}: {fmt(p.z, z)}</p>}
              </div>
            );
          }}
        />
        <Scatter data={data} fill={color(0)} fillOpacity={0.7} />
      </ScatterChart>
    </ResponsiveContainer>
  );
}

export function GaugeView({ widget, result }: { widget: W<"gauge"> | W<"bullet">; result: StudioResult }) {
  const m = metricsOf(result)[0]!;
  const value = Number(result.totals?.[0] ?? result.rows[0]?.[dimsOf(result).length] ?? 0);
  const { max, target } = widget.display;
  const format = widget.display.format ?? m.format;
  const share = Math.max(0, Math.min(1, value / max));
  const show = (v: number) => formatValue(v, format, result.currency, { short: true });
  const note = target != null ? `Target ${show(target)}` : `of ${show(max)}`;
  if (widget.type === "bullet") {
    return (
      <div className="flex h-full flex-col justify-center gap-2" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
        <div className="flex items-baseline justify-between gap-2"><span className="tabular text-xl font-bold">{show(value)}</span><span className="text-xs text-muted-foreground">{note}</span></div>
        <div className="relative h-5 overflow-hidden rounded bg-muted">
          <div className="absolute inset-y-1 left-0 rounded bg-primary" style={{ width: `${share * 100}%` }} />
          {target != null && <div aria-hidden className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${Math.min(100, (target / max) * 100)}%` }} />}
        </div>
      </div>
    );
  }
  // A half circle: the arc's length is pi * r, so the filled part is a dash of that length times the share.
  const arc = Math.PI * 40;
  const angle = target != null ? Math.PI * (1 - Math.min(1, Math.max(0, target / max))) : null;
  return (
    <div className="flex h-full flex-col items-center justify-center" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <svg viewBox="0 0 100 58" className="max-h-full w-full max-w-64" aria-hidden>
        <path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke="var(--muted)" strokeWidth="10" />
        <path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke="var(--chart-1)" strokeWidth="10" strokeDasharray={`${arc * share} ${arc}`} />
        {angle != null && <line x1={50 + 33 * Math.cos(angle)} y1={50 - 33 * Math.sin(angle)} x2={50 + 47 * Math.cos(angle)} y2={50 - 47 * Math.sin(angle)} stroke="var(--foreground)" strokeWidth="1.5" />}
        <text x="50" y="48" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--foreground)">{show(value)}</text>
        <text x="50" y="57" textAnchor="middle" fontSize="5" fill="var(--muted-foreground)">{note}</text>
      </svg>
    </div>
  );
}

export function TreemapView({ result, onPick }: { result: StudioResult; onPick?: (value: string) => void }) {
  const at = dimsOf(result).length;
  const m = metricsOf(result)[0]!;
  const data = result.rows.map((r, i) => ({ name: label(result, r), raw: String(r[0] ?? ""), size: Math.max(0, Number(r[at]) || 0), fill: color(i) })).filter((d) => d.size > 0);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <Treemap data={data} dataKey="size" nameKey="name" stroke="var(--card)" isAnimationActive={false} onClick={(n: unknown) => onPick?.((n as { raw: string }).raw)}>
        <Tooltip formatter={(v) => formatValue(v as number, m.format, result.currency)} contentStyle={tip} />
      </Treemap>
    </ResponsiveContainer>
  );
}

export function SankeyView({ result }: { result: StudioResult }) {
  const m = metricsOf(result)[0]!;
  const names: string[] = [];
  const node = (name: string) => {
    let i = names.indexOf(name);
    if (i < 0) i = names.push(name) - 1;
    return i;
  };
  // The same word on both sides is two different nodes, so a flow can never loop back.
  const links = [...result.rows]
    .sort((a, b) => (Number(b[2]) || 0) - (Number(a[2]) || 0))
    .slice(0, 40)
    .filter((r) => Number(r[2]) > 0)
    .map((r) => ({ source: node(`${label(result, r, 0)}\u0001a`), target: node(`${label(result, r, 1)}\u0001b`), value: Number(r[2]) }));
  if (!links.length) return <p className="flex h-full items-center justify-center text-sm text-muted-foreground">Nothing flows in this range</p>;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <Sankey
        data={{ nodes: names.map((n) => ({ name: n.split("\u0001")[0]! })), links }}
        nodePadding={14}
        margin={{ top: 4, right: 90, bottom: 4, left: 4 }}
        link={{ stroke: "var(--chart-1)", strokeOpacity: 0.25 }}
        node={({ x, y, width, height, payload }: { x: number; y: number; width: number; height: number; payload: { name: string } }) => (
          <g>
            <rect x={x} y={y} width={width} height={height} fill="var(--chart-1)" />
            <text x={x + width + 4} y={y + height / 2} dominantBaseline="middle" fontSize={10} fill="var(--foreground)">{payload.name}</text>
          </g>
        )}
      >
        <Tooltip formatter={(v) => formatValue(v as number, m.format, result.currency)} contentStyle={tip} />
      </Sankey>
    </ResponsiveContainer>
  );
}

export function WaterfallView({ widget, result }: { widget: W<"waterfall">; result: StudioResult }) {
  const at = dimsOf(result).length;
  const m = metricsOf(result)[0]!;
  // Each step starts where the one before it ended.
  const data = result.rows.reduce<{ name: string; range: [number, number]; value: number; total: boolean }[]>((steps, r) => {
    const v = Number(r[at]) || 0;
    const from = steps.at(-1)?.range[1] ?? 0;
    return [...steps, { name: label(result, r), range: [from, from + v], value: v, total: false }];
  }, []);
  const running = data.at(-1)?.range[1] ?? 0;
  if (widget.display.total) data.push({ name: "Total", range: [0, running], value: running, total: true });
  const fmt = (v: number) => formatValue(v, m.format, result.currency, { short: true });
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval="preserveStartEnd" />
        <YAxis tick={axis} tickLine={false} axisLine={false} width={48} tickFormatter={fmt} />
        <Tooltip cursor={{ fill: "var(--muted)" }} formatter={(_v, _n, p) => [fmt((p.payload as (typeof data)[number]).value), m.label]} contentStyle={tip} />
        <Bar dataKey="range" isAnimationActive={false}>{data.map((d, i) => <Cell key={i} fill={d.total ? color(1) : d.value < 0 ? "var(--destructive)" : color(0)} />)}</Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Drawn as plain SVG: a scale, then one shape per group. */
function Plot({ names, lo, hi, format, currency, children }: { names: string[]; lo: number; hi: number; format: StudioResult["columns"][number]["format"]; currency: string; children: (i: number, x: number, y: (v: number) => number, w: number) => React.ReactNode }) {
  const W = 600;
  const H = 220;
  const left = 52;
  const step = (W - left) / Math.max(1, names.length);
  const y = (v: number) => 8 + (H - 30) * (1 - (v - lo) / (hi - lo || 1));
  const every = Math.ceil(names.length / 10);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="size-full" preserveAspectRatio="none">
      {[0, 0.5, 1].map((f) => {
        const v = lo + (hi - lo) * f;
        return (
          <g key={f}>
            <line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke="var(--border)" />
            <text x={left - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill="var(--muted-foreground)">{formatValue(v, format, currency, { short: true })}</text>
          </g>
        );
      })}
      {names.map((n, i) => (
        <g key={i}>
          {children(i, left + step * i + step / 2, y, Math.min(36, step * 0.6))}
          {i % every === 0 && <text x={left + step * i + step / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--muted-foreground)">{n.length > 14 ? `${n.slice(0, 13)}…` : n}</text>}
        </g>
      ))}
    </svg>
  );
}

export function BoxplotView({ result }: { result: StudioResult }) {
  const m = metricsOf(result)[0]!;
  const groups = new Map<string, number[]>();
  for (const r of result.rows) {
    const k = label(result, r);
    groups.set(k, [...(groups.get(k) ?? []), Number(r[2]) || 0]);
  }
  const boxes = [...groups].slice(0, 20).map(([name, values]) => ({ name, five: fiveNumbers(values) }));
  const hi = Math.max(1, ...boxes.map((b) => b.five[4]));
  const lo = Math.min(0, ...boxes.map((b) => b.five[0]));
  return (
    <Plot names={boxes.map((b) => b.name)} lo={lo} hi={hi} format={m.format} currency={result.currency}>
      {(i, x, y, w) => {
        const [min, q1, mid, q3, max] = boxes[i]!.five;
        return (
          <g>
            <title>{`${boxes[i]!.name}: lowest ${min}, middle ${mid}, highest ${max}`}</title>
            <line x1={x} x2={x} y1={y(max)} y2={y(min)} stroke="var(--foreground)" />
            <rect x={x - w / 2} y={y(q3)} width={w} height={Math.max(1, y(q1) - y(q3))} fill="var(--chart-1)" fillOpacity={0.35} stroke="var(--chart-1)" />
            <line x1={x - w / 2} x2={x + w / 2} y1={y(mid)} y2={y(mid)} stroke="var(--foreground)" strokeWidth={2} />
          </g>
        );
      }}
    </Plot>
  );
}

export function CandlestickView({ result }: { result: StudioResult }) {
  const at = dimsOf(result).length;
  const m = metricsOf(result);
  const bars = result.rows.map((r) => ({ name: label(result, r), open: Number(r[at]) || 0, high: Number(r[at + 1]) || 0, low: Number(r[at + 2]) || 0, close: Number(r[at + 3]) || 0 }));
  const all = bars.flatMap((b) => [b.open, b.high, b.low, b.close]);
  return (
    <Plot names={bars.map((b) => b.name)} lo={Math.min(0, ...all)} hi={Math.max(1, ...all)} format={m[0]!.format} currency={result.currency}>
      {(i, x, y, w) => {
        const b = bars[i]!;
        const up = b.close >= b.open;
        return (
          <g stroke={up ? "var(--success, #15803d)" : "var(--destructive)"}>
            <title>{`${b.name}: ${m[0]!.label} ${b.open}, ${m[1]!.label} ${b.high}, ${m[2]!.label} ${b.low}, ${m[3]!.label} ${b.close}`}</title>
            <line x1={x} x2={x} y1={y(Math.max(b.high, b.low))} y2={y(Math.min(b.high, b.low))} />
            <rect x={x - w / 2} y={y(Math.max(b.open, b.close))} width={w} height={Math.max(1, Math.abs(y(b.open) - y(b.close)))} fill={up ? "none" : "var(--destructive)"} />
          </g>
        );
      }}
    </Plot>
  );
}

/** One row per name, a bar from the first to the last date it has anything. */
export function TimelineView({ result }: { result: StudioResult }) {
  const spans = new Map<string, [string, string]>();
  for (const r of result.rows) {
    if (!(Number(r[2]) > 0)) continue;
    const k = label(result, r);
    const d = String(r[1]);
    const s = spans.get(k);
    spans.set(k, s ? [d < s[0] ? d : s[0], d > s[1] ? d : s[1]] : [d, d]);
  }
  const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const from = t(result.range.from);
  const span = Math.max(86_400_000, t(result.range.to) - from + 86_400_000);
  return (
    <ul className="h-full space-y-1.5 overflow-auto text-xs">
      {[...spans].sort((a, b) => a[1][0].localeCompare(b[1][0])).map(([name, [a, b]]) => {
        const left = Math.max(0, ((t(a) - from) / span) * 100);
        const width = Math.max(1, Math.min(100 - left, ((t(b) - t(a) + 86_400_000) / span) * 100));
        return (
          <li key={name} className="flex items-center gap-2" title={`${name}: ${a} to ${b}`}>
            <span className="w-32 shrink-0 truncate font-medium">{name}</span>
            <span className="relative h-3 flex-1 rounded bg-muted"><span className="absolute inset-y-0 rounded bg-primary/80" style={{ left: `${left}%`, width: `${width}%` }} /></span>
            <span className="sr-only">{a} to {b}</span>
          </li>
        );
      })}
    </ul>
  );
}
