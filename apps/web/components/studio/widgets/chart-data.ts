import { STUDIO_SOURCES, type StudioCell, type StudioColumn, type StudioResult, type StudioSourceKey, type WidgetRule } from "@ashniva/shared";
import { formatDim } from "../format";

/** Numbers that may be added together. Ratios and averages may not. */
export function isAdditive(source: StudioSourceKey, c: StudioColumn): boolean {
  if (c.format !== "number" && c.format !== "money") return false;
  const m = STUDIO_SOURCES[source]?.measures[c.key];
  return !!m && !m.derived && !c.key.startsWith("avg") && !c.key.startsWith("median");
}

export function toneOf(rules: readonly WidgetRule[] | undefined, metric: string, v: StudioCell | undefined): WidgetRule["tone"] | null {
  if (typeof v !== "number") return null;
  const hit = rules?.find((r) => {
    if (r.metric !== metric) return false;
    if (r.op === "gt") return v > r.value;
    if (r.op === "gte") return v >= r.value;
    if (r.op === "lt") return v < r.value;
    if (r.op === "lte") return v <= r.value;
    if (r.op === "eq") return v === r.value;
    return v >= Math.min(r.value, r.to ?? r.value) && v <= Math.max(r.value, r.to ?? r.value);
  });
  return hit?.tone ?? null;
}

export const TONE_CLASS: Record<WidgetRule["tone"], string> = { good: "bg-success-soft text-success", bad: "bg-destructive/10 text-destructive", warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400" };

/** Running totals along the rows, for the metric columns that can be added up. */
export function cumulate(source: StudioSourceKey, result: StudioResult): StudioResult {
  const sums = new Map<number, number>();
  return {
    ...result,
    rows: result.rows.map((row) =>
      row.map((v, i) => {
        const c = result.columns[i]!;
        if (c.kind !== "metric" || !isAdditive(source, c)) return v;
        const next = (sums.get(i) ?? 0) + (Number(v) || 0);
        sums.set(i, next);
        return next;
      }),
    ),
  };
}

export interface Grid {
  rows: string[];
  cols: string[];
  /** cells[row][col] */
  cells: (number | null)[][];
}

/** Two fields and one number, turned into a grid: the first field down the side, the second across the top. */
export function pivot(result: StudioResult, maxCols = 40): Grid {
  const [a, b] = result.columns;
  const rows: string[] = [];
  const cols: string[] = [];
  const raw = new Map<string, number | null>();
  const colRaw: string[] = [];
  for (const r of result.rows) {
    const x = String(r[0] ?? "");
    const y = String(r[1] ?? "");
    if (!rows.includes(x)) rows.push(x);
    if (!colRaw.includes(y)) colRaw.push(y);
    raw.set(`${x}\u0000${y}`, typeof r[2] === "number" ? r[2] : null);
  }
  if (b?.format === "date") colRaw.sort();
  const keep = colRaw.slice(0, maxCols);
  cols.push(...keep.map((c) => formatDim(c, b?.format ?? "text")));
  return { rows: rows.map((x) => formatDim(x, a?.format ?? "text")), cols, cells: rows.map((x) => keep.map((y) => raw.get(`${x}\u0000${y}`) ?? null)) };
}

/** min, lower quartile, middle, upper quartile and max of some numbers. */
export function fiveNumbers(values: number[]): [number, number, number, number, number] {
  const s = [...values].sort((x, y) => x - y);
  const at = (q: number) => {
    const i = (s.length - 1) * q;
    const lo = Math.floor(i);
    return s[lo]! + (s[Math.ceil(i)]! - s[lo]!) * (i - lo);
  };
  return s.length ? [s[0]!, at(0.25), at(0.5), at(0.75), s.at(-1)!] : [0, 0, 0, 0, 0];
}
