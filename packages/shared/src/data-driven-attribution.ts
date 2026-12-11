/**
 * Data-driven attribution: credit learned from the paths people actually took, converting or not.
 *
 *  - Markov (removal effect): the paths become a chain of steps (start → channel → … → lead / no lead).
 *    A channel's credit is how much the chance of a lead drops when that channel is taken out of the chain.
 *  - Shapley: a fair split of the leads between channels, from what each channel adds on average when it
 *    joins any group of the other channels. Exact for up to 10 channels, estimated from random orders beyond.
 *
 * Pure functions, no I/O. A "path" is the ordered list of channel (or campaign) labels one person touched,
 * with how many people took it and became a lead (`conversions`) or did not (`nulls`).
 */

export interface AttributionPath {
  steps: readonly string[];
  conversions: number;
  nulls: number;
}

export interface DataDrivenWeight {
  label: string;
  /** Share of the credit, 0–1; the shares add up to 1 (or all are 0 when nothing converted). */
  share: number;
  /** Leads credited to this label: share × all leads in the paths. */
  credit: number;
}

export interface DataDrivenResult {
  weights: DataDrivenWeight[];
  totalConversions: number;
}

/** The fewest leads with traced visits, and different channels or campaigns, before a data-driven model is shown. */
export const DATA_DRIVEN_MIN_CONVERSIONS = 20;
export const DATA_DRIVEN_MIN_LABELS = 2;
/** Shapley is worked out exactly up to this many channels; beyond it, from random orders. */
export const SHAPLEY_EXACT_MAX = 10;
export const SHAPLEY_SAMPLES = 2000;

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Merges paths with the same steps, drops empty ones and folds repeats in a row ("A, A, B" → "A, B"). */
export function mergePaths(paths: readonly AttributionPath[]): AttributionPath[] {
  const byKey = new Map<string, { steps: string[]; conversions: number; nulls: number }>();
  for (const p of paths) {
    const steps: string[] = [];
    for (const s of p.steps) if (steps[steps.length - 1] !== s) steps.push(s);
    if (!steps.length || p.conversions + p.nulls <= 0) continue;
    const key = steps.join("\u0001");
    const m = byKey.get(key) ?? { steps, conversions: 0, nulls: 0 };
    m.conversions += Math.max(0, p.conversions);
    m.nulls += Math.max(0, p.nulls);
    byKey.set(key, m);
  }
  return [...byKey.values()];
}

/** Is there enough to learn from? `null` when yes; otherwise one plain sentence saying what is missing. */
export function dataDrivenGuard(paths: readonly AttributionPath[], min = DATA_DRIVEN_MIN_CONVERSIONS): string | null {
  const merged = mergePaths(paths);
  const conversions = sum(merged.map((p) => p.conversions));
  const labels = new Set(merged.flatMap((p) => (p.conversions > 0 ? p.steps : [])));
  if (conversions < min) {
    return `Data-driven models need at least ${min} leads with tracked visits in this period; there ${conversions === 1 ? "is" : "are"} ${Math.round(conversions)} so far. Pick a longer date range or use a rule-based model for now.`;
  }
  if (labels.size < DATA_DRIVEN_MIN_LABELS) return "Every lead came through the same channel, so there is nothing to compare yet. A data-driven model needs leads from at least two.";
  return null;
}

/** Solves A·x = b in place (Gaussian elimination with partial pivoting). Returns null for a singular system. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
    if (Math.abs(a[pivot]![col]!) < 1e-12) return null;
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    [b[col], b[pivot]] = [b[pivot]!, b[col]!];
    for (let r = col + 1; r < n; r++) {
      const f = a[r]![col]! / a[col]![col]!;
      if (!f) continue;
      for (let c = col; c < n; c++) a[r]![c]! -= f * a[col]![c]!;
      b[r]! -= f * b[col]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]!;
    for (let c = r + 1; c < n; c++) s -= a[r]![c]! * x[c]!;
    x[r] = s / a[r]![r]!;
  }
  return x;
}

/**
 * First-order Markov chain over the paths. States: start, one per label, lead, no lead.
 * Returns the chance a path starting at "start" ends in a lead, optionally with one label removed
 * (every step into it goes to "no lead" instead).
 */
function conversionProbability(labels: readonly string[], counts: Map<string, Map<string, number>>, removed: string | null): number {
  // Transient states: start (index 0) and each label (1..n). p_i = T(i, lead) + Σ_j T(i, j)·p_j.
  const index = new Map(labels.map((l, i) => [l, i + 1]));
  const n = labels.length + 1;
  const a = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  const b = new Array<number>(n).fill(0);
  const from = ["\u0000start", ...labels];
  from.forEach((state, i) => {
    if (state === removed) return; // A removed label never converts: p = 0 (row stays the identity, b = 0).
    const out = counts.get(state);
    if (!out) return;
    const total = sum([...out.values()]);
    if (!total) return;
    for (const [to, c] of out) {
      const t = c / total;
      if (to === "\u0000lead") b[i]! += t;
      else if (to === "\u0000null" || to === removed) continue;
      else a[i]![index.get(to)!]! -= t;
    }
  });
  const x = solve(a, b);
  return x ? Math.min(1, Math.max(0, x[0]!)) : 0;
}

/**
 * Markov removal effect. Each label's removal effect is 1 − P(lead without it) / P(lead); the shares are
 * the removal effects scaled to add up to 1, and the credit is the share of all leads in the paths.
 */
export function markovAttribution(paths: readonly AttributionPath[]): DataDrivenResult & { conversionRate: number; removalEffects: Record<string, number> } {
  const merged = mergePaths(paths);
  const totalConversions = sum(merged.map((p) => p.conversions));
  const counts = new Map<string, Map<string, number>>();
  const add = (from: string, to: string, n: number) => {
    if (n <= 0) return;
    const m = counts.get(from) ?? new Map<string, number>();
    m.set(to, (m.get(to) ?? 0) + n);
    counts.set(from, m);
  };
  for (const p of merged) {
    const n = p.conversions + p.nulls;
    add("\u0000start", p.steps[0]!, n);
    for (let i = 0; i + 1 < p.steps.length; i++) add(p.steps[i]!, p.steps[i + 1]!, n);
    const last = p.steps[p.steps.length - 1]!;
    add(last, "\u0000lead", p.conversions);
    add(last, "\u0000null", p.nulls);
  }
  const labels = [...new Set(merged.flatMap((p) => p.steps))].sort();
  const base = conversionProbability(labels, counts, null);
  const removalEffects: Record<string, number> = {};
  for (const l of labels) removalEffects[l] = base > 0 ? Math.max(0, 1 - conversionProbability(labels, counts, l) / base) : 0;
  const total = sum(Object.values(removalEffects));
  const weights = labels.map((label) => {
    const share = total > 0 ? removalEffects[label]! / total : 0;
    return { label, share, credit: share * totalConversions };
  });
  return { weights: weights.sort((x, y) => y.share - x.share || x.label.localeCompare(y.label)), totalConversions, conversionRate: base, removalEffects };
}

/** Small seeded random number generator (mulberry32), so sampled results repeat for the same data. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shapley values over channels. The "worth" of a group S of channels is the leads we would expect if only
 * the channels in S had run: each person who saw the set T would have seen only T ∩ S, and converts at the
 * rate observed for people who saw exactly T ∩ S (non-converting paths count here). A set never seen on its
 * own uses the best rate of any seen set inside it. The worth of all channels is exactly the leads seen, so
 * the values add up to the leads. A channel whose arrival lowers the rate would get a negative value; those
 * are set to 0 and the rest scaled back to the total.
 *
 * Exact over all 2^n groups for n ≤ 10 channels; for more, the average over `samples` random orders.
 */
export function shapleyAttribution(paths: readonly AttributionPath[], opts: { samples?: number; seed?: number; exactMax?: number } = {}): DataDrivenResult & { method: "exact" | "sampled"; raw: Record<string, number> } {
  const merged = mergePaths(paths);
  const totalConversions = sum(merged.map((p) => p.conversions));
  const labels = [...new Set(merged.flatMap((p) => p.steps))].sort();
  const n = labels.length;
  const exactMax = opts.exactMax ?? SHAPLEY_EXACT_MAX;
  if (n > 30) throw new Error("Shapley attribution supports at most 30 channels; group the rest first.");
  const bit = new Map(labels.map((l, i) => [l, 1 << i]));

  // People and leads by the exact set of channels they saw.
  const sets = new Map<number, { people: number; conversions: number }>();
  for (const p of merged) {
    let mask = 0;
    for (const s of p.steps) mask |= bit.get(s)!;
    const e = sets.get(mask) ?? { people: 0, conversions: 0 };
    e.people += p.conversions + p.nulls;
    e.conversions += p.conversions;
    sets.set(mask, e);
  }
  const seen = [...sets.entries()].map(([mask, e]) => ({ mask, rate: e.people > 0 ? e.conversions / e.people : 0, people: e.people }));
  const rateMemo = new Map<number, number>([[0, 0]]);
  const rate = (mask: number): number => {
    const hit = rateMemo.get(mask);
    if (hit !== undefined) return hit;
    let r = 0;
    const exact = sets.get(mask);
    if (exact && exact.people > 0) r = exact.conversions / exact.people;
    else for (const s of seen) if ((s.mask & ~mask) === 0 && s.rate > r) r = s.rate;
    rateMemo.set(mask, r);
    return r;
  };
  const worthMemo = new Map<number, number>();
  const worth = (s: number): number => {
    const hit = worthMemo.get(s);
    if (hit !== undefined) return hit;
    let w = 0;
    for (const t of seen) w += t.people * rate(t.mask & s);
    worthMemo.set(s, w);
    return w;
  };

  const raw = new Array<number>(n).fill(0);
  let method: "exact" | "sampled" = "exact";
  if (n <= exactMax) {
    // φ_i = Σ_{S ⊆ N∖{i}} |S|!(n−|S|−1)!/n! · (v(S ∪ {i}) − v(S))
    const fact = [1];
    for (let k = 1; k <= n; k++) fact.push(fact[k - 1]! * k);
    const size = (m: number) => {
      let c = 0;
      for (let x = m; x; x &= x - 1) c++;
      return c;
    };
    for (let s = 0; s < 1 << n; s++) {
      const k = size(s);
      const weight = (fact[k]! * fact[n - k - 1 >= 0 ? n - k - 1 : 0]!) / fact[n]!;
      const v = worth(s);
      for (let i = 0; i < n; i++) if (!(s & (1 << i))) raw[i]! += weight * (worth(s | (1 << i)) - v);
    }
  } else {
    method = "sampled";
    const samples = opts.samples ?? SHAPLEY_SAMPLES;
    const rnd = seededRandom(opts.seed ?? 42);
    const order = labels.map((_, i) => i);
    for (let it = 0; it < samples; it++) {
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
      let s = 0;
      let v = 0;
      for (const i of order) {
        const next = s | (1 << i);
        const nv = worth(next);
        raw[i]! += nv - v;
        s = next;
        v = nv;
      }
      // Keep the memo from growing without bound on many channels.
      if (worthMemo.size > 200_000) worthMemo.clear();
    }
    for (let i = 0; i < n; i++) raw[i]! /= samples;
  }

  const clipped = raw.map((x) => Math.max(0, x));
  const total = sum(clipped);
  const weights = labels.map((label, i) => {
    const share = total > 0 ? clipped[i]! / total : 0;
    return { label, share, credit: share * totalConversions };
  });
  return {
    weights: weights.sort((x, y) => y.share - x.share || x.label.localeCompare(y.label)),
    totalConversions,
    method,
    raw: Object.fromEntries(labels.map((l, i) => [l, raw[i]!])),
  };
}

/**
 * One lead's touches, credited by the learned weights: each label in the path gets its weight's share of
 * the lead (scaled so the path adds up to 1), split evenly between that label's visits. When no label in
 * the path has any weight, every visit gets an equal share.
 */
export function creditByWeights(labels: readonly string[], weights: ReadonlyMap<string, number>): number[] {
  if (!labels.length) return [];
  const distinct = [...new Set(labels)];
  const w = distinct.map((l) => Math.max(0, weights.get(l) ?? 0));
  const total = sum(w);
  if (total <= 0) return labels.map(() => 1 / labels.length);
  const per = new Map(distinct.map((l, i) => [l, w[i]! / total / labels.filter((x) => x === l).length]));
  return labels.map((l) => per.get(l)!);
}

/** Keeps the `max` most frequent labels and folds the rest into "Other", so the models stay fast and readable. */
export function capLabels(paths: readonly AttributionPath[], max: number, other = "Other"): AttributionPath[] {
  const freq = new Map<string, number>();
  for (const p of paths) for (const s of new Set(p.steps)) freq.set(s, (freq.get(s) ?? 0) + p.conversions + p.nulls);
  if (freq.size <= max) return [...paths];
  const keep = new Set([...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max - 1).map(([l]) => l));
  return paths.map((p) => ({ ...p, steps: p.steps.map((s) => (keep.has(s) ? s : other)) }));
}
