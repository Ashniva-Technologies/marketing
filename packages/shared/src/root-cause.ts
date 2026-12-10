/**
 * "Why did this change?" — root cause analysis math, without the database.
 *
 * A KPI moved between a baseline period and the current one. The change is split exactly (the parts add up to the
 * whole change) across segments (platform → campaign → ad set → ad, or a breakdown such as region):
 *
 *  - ratio KPIs (cost per lead/result/click, ROAS, CTR) are written as K = Σ amount / Σ base. With w_i = base share
 *    and r_i = amount_i / base_i:  amount/base = Σ w_i · r_i (+ amounts with no base, e.g. leads with no spend).
 *    Each segment's change is split at the midpoint (a Shapley split of two factors):
 *      mix  = Δw_i · (r̄_i − ē)   where ē is the average of both periods' overall ratio
 *      rate = w̄_i · Δr_i
 *    Σ Δw_i = 0, so subtracting ē changes no total, and mix becomes "moved budget toward segments better/worse than
 *    average". Cost-per KPIs are 1 / (results per spend): every part is scaled by −1 / (e₀ · e₁), which is exact.
 *  - volume KPIs (leads, conversions, revenue, clicks) split each segment's change into a spend effect and an
 *    efficiency effect (results per unit of spend), also at the midpoint; spend itself is just Σ Δspend_i.
 */
import { z } from "zod";

export const RCA_METRICS = ["cpl", "cpa", "roas", "cpc", "ctr", "leads", "conversions", "revenue", "spend", "clicks"] as const;
export type RcaMetric = (typeof RCA_METRICS)[number];

export interface RcaTotals {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  leads: number;
}

export const emptyRcaTotals = (): RcaTotals => ({ spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0, leads: 0 });
export const addRcaTotals = (a: RcaTotals, b: Partial<RcaTotals>): RcaTotals => ({
  spend: a.spend + (b.spend ?? 0),
  impressions: a.impressions + (b.impressions ?? 0),
  clicks: a.clicks + (b.clicks ?? 0),
  conversions: a.conversions + (b.conversions ?? 0),
  revenue: a.revenue + (b.revenue ?? 0),
  leads: a.leads + (b.leads ?? 0),
});

type Field = keyof RcaTotals;

export interface RcaMetricDef {
  label: string;
  /** "ratio": amount / base; "inverse": base / amount (cost per …); "volume": a sum */
  kind: "ratio" | "inverse" | "volume";
  amount: Field;
  base: Field;
  /** Whether a rise is good news */
  higherIsBetter: boolean;
  unit: "money" | "number" | "multiple" | "percent";
  /** What one result is called */
  word: string;
}

export const RCA_METRIC_INFO: Record<RcaMetric, RcaMetricDef> = {
  cpl: { label: "Cost per lead", kind: "inverse", amount: "leads", base: "spend", higherIsBetter: false, unit: "money", word: "leads" },
  cpa: { label: "Cost per result", kind: "inverse", amount: "conversions", base: "spend", higherIsBetter: false, unit: "money", word: "results" },
  cpc: { label: "Cost per click", kind: "inverse", amount: "clicks", base: "spend", higherIsBetter: false, unit: "money", word: "clicks" },
  roas: { label: "ROAS", kind: "ratio", amount: "revenue", base: "spend", higherIsBetter: true, unit: "multiple", word: "revenue" },
  ctr: { label: "Click rate (CTR)", kind: "ratio", amount: "clicks", base: "impressions", higherIsBetter: true, unit: "percent", word: "clicks" },
  leads: { label: "Leads", kind: "volume", amount: "leads", base: "spend", higherIsBetter: true, unit: "number", word: "leads" },
  conversions: { label: "Results", kind: "volume", amount: "conversions", base: "spend", higherIsBetter: true, unit: "number", word: "results" },
  revenue: { label: "Revenue", kind: "volume", amount: "revenue", base: "spend", higherIsBetter: true, unit: "money", word: "revenue" },
  clicks: { label: "Clicks", kind: "volume", amount: "clicks", base: "spend", higherIsBetter: true, unit: "number", word: "clicks" },
  spend: { label: "Spend", kind: "volume", amount: "spend", base: "spend", higherIsBetter: false, unit: "money", word: "spend" },
};

/** The KPI's value for some totals, or null when it isn't defined (nothing to divide by). */
export function rcaValue(metric: RcaMetric, t: RcaTotals): number | null {
  const d = RCA_METRIC_INFO[metric];
  if (d.kind === "volume") return t[d.amount];
  if (d.kind === "ratio") return t[d.base] > 0 ? t[d.amount] / t[d.base] : null;
  return t[d.amount] > 0 ? t[d.base] / t[d.amount] : null;
}

export interface RcaSegmentInput {
  key: string;
  label: string;
  before: RcaTotals;
  after: RcaTotals;
  /** e.g. the platform or campaign it belongs to */
  parent?: string | null;
}

export interface RcaSegmentResult {
  key: string;
  label: string;
  parent: string | null;
  before: number | null;
  after: number | null;
  spendBefore: number;
  spendAfter: number;
  amountBefore: number;
  amountAfter: number;
  /** In KPI units; the segments' contributions add up to the KPI's change */
  contribution: number;
  /** Ratio KPIs: from budget moving between segments (mix) and from the segment's own rate; volume KPIs: spend vs efficiency */
  mix: number;
  rate: number;
  /** Results with no base (e.g. leads where nothing was spent), ratio KPIs only */
  unpaid: number;
  /** Share of the total change (can be negative when a segment moved the other way) */
  shareOfChange: number | null;
  /** new = no base before; stopped = none now */
  state: "new" | "stopped" | "both";
}

export interface RcaDecomposition {
  metric: RcaMetric;
  before: number | null;
  after: number | null;
  change: number | null;
  changePct: number | null;
  /** True when the KPI isn't defined in one period (fell back to explaining the volume) */
  undefinedReason: string | null;
  segments: RcaSegmentResult[];
  /** Sum of every segment's contribution minus the change (≈ 0; floating error only) */
  residual: number;
}

function totalOf(segs: RcaSegmentInput[], p: "before" | "after"): RcaTotals {
  return segs.reduce((t, s) => addRcaTotals(t, s[p]), emptyRcaTotals());
}

/**
 * Splits the change of Σ amount / Σ base across segments (see the file comment). Returns the parts in "amount per
 * base" units; the caller scales them for inverse KPIs.
 */
function splitRatio(segs: RcaSegmentInput[], amount: Field, base: Field) {
  const T0 = totalOf(segs, "before");
  const T1 = totalOf(segs, "after");
  const e0 = T0[base] > 0 ? T0[amount] / T0[base] : 0;
  const e1 = T1[base] > 0 ? T1[amount] / T1[base] : 0;
  const eBar = (e0 + e1) / 2;
  return segs.map((s) => {
    const b0 = s.before[base];
    const b1 = s.after[base];
    const w0 = T0[base] > 0 ? b0 / T0[base] : 0;
    const w1 = T1[base] > 0 ? b1 / T1[base] : 0;
    let r0 = b0 > 0 ? s.before[amount] / b0 : null;
    let r1 = b1 > 0 ? s.after[amount] / b1 : null;
    // A segment with a base in one period only borrows that period's rate for the other (its rate effect is 0).
    if (r0 == null && r1 != null) r0 = r1;
    if (r1 == null && r0 != null) r1 = r0;
    const paid0 = b0 > 0 ? w0 * (r0 ?? 0) : 0;
    const paid1 = b1 > 0 ? w1 * (r1 ?? 0) : 0;
    // Amounts with no base (leads from a segment that spent nothing that period).
    const free0 = b0 > 0 || T0[base] <= 0 ? 0 : s.before[amount] / T0[base];
    const free1 = b1 > 0 || T1[base] <= 0 ? 0 : s.after[amount] / T1[base];
    const rBar = ((r0 ?? 0) + (r1 ?? 0)) / 2;
    const mix = r0 == null ? 0 : (w1 - w0) * (rBar - eBar);
    const rate = r0 == null ? 0 : ((w0 + w1) / 2) * ((r1 ?? 0) - r0);
    // mix + rate = paid1 − paid0 − (w1 − w0)·ē; the ē parts cancel across segments.
    const unpaid = free1 - free0;
    return { s, mix, rate, unpaid, check: paid1 - paid0 + unpaid, centered: (w1 - w0) * eBar };
  });
}

/** Exact split of a KPI's change across segments. */
export function decomposeChange(metric: RcaMetric, segs: RcaSegmentInput[]): RcaDecomposition {
  const d = RCA_METRIC_INFO[metric];
  const T0 = totalOf(segs, "before");
  const T1 = totalOf(segs, "after");
  const before = rcaValue(metric, T0);
  const after = rcaValue(metric, T1);
  const change = before != null && after != null ? after - before : null;
  const changePct = change != null && before != null && before !== 0 ? (change / Math.abs(before)) * 100 : null;
  const base = (s: RcaSegmentInput) => ({
    key: s.key,
    label: s.label,
    parent: s.parent ?? null,
    before: rcaValue(metric, s.before),
    after: rcaValue(metric, s.after),
    spendBefore: s.before.spend,
    spendAfter: s.after.spend,
    amountBefore: s.before[d.amount],
    amountAfter: s.after[d.amount],
    state: (s.before[d.base] <= 0 && s.before[d.amount] <= 0 ? "new" : s.after[d.base] <= 0 && s.after[d.amount] <= 0 ? "stopped" : "both") as RcaSegmentResult["state"],
  });

  let undefinedReason: string | null = null;
  let segments: RcaSegmentResult[];

  if (d.kind !== "volume" && (before == null || after == null)) {
    const missing = d.kind === "inverse" ? d.word : d.base === "spend" ? "spend" : "impressions";
    undefinedReason = `${d.label} can't be compared: there ${before == null ? "were no" : "are no"} ${missing} in the ${before == null ? "earlier" : "current"} period. Showing what changed in ${d.word} instead.`;
    const volumeOf: Partial<Record<Field, RcaMetric>> = { leads: "leads", clicks: "clicks", conversions: "conversions", revenue: "revenue" };
    const vol = decomposeChange(volumeOf[d.amount] ?? "spend", segs);
    return { ...vol, metric, before, after, change, changePct, undefinedReason };
  }

  if (d.kind === "volume") {
    segments = segs.map((s) => {
      const a0 = s.before[d.amount];
      const a1 = s.after[d.amount];
      const contribution = a1 - a0;
      if (metric === "spend") return { ...base(s), contribution, mix: contribution, rate: 0, unpaid: 0, shareOfChange: null };
      // Spend effect vs efficiency (amount per spend), at the midpoint; amounts with no spend are "unpaid".
      const s0 = s.before.spend;
      const s1 = s.after.spend;
      let r0 = s0 > 0 ? a0 / s0 : null;
      let r1 = s1 > 0 ? a1 / s1 : null;
      if (r0 == null && r1 != null) r0 = r1;
      if (r1 == null && r0 != null) r1 = r0;
      const paid0 = s0 > 0 ? a0 : 0;
      const paid1 = s1 > 0 ? a1 : 0;
      const spendEffect = r0 == null ? 0 : (s1 - s0) * (((r0 ?? 0) + (r1 ?? 0)) / 2);
      const rateEffect = r0 == null ? 0 : ((s0 + s1) / 2) * ((r1 ?? 0) - (r0 ?? 0));
      const unpaid = a1 - paid1 - (a0 - paid0);
      // spendEffect + rateEffect = paid1 − paid0 exactly.
      return { ...base(s), contribution, mix: spendEffect, rate: rateEffect, unpaid, shareOfChange: null };
    });
  } else {
    const parts = splitRatio(segs, d.amount, d.base);
    const e0 = T0[d.base] > 0 ? T0[d.amount] / T0[d.base] : 0;
    const e1 = T1[d.base] > 0 ? T1[d.amount] / T1[d.base] : 0;
    // Inverse KPI (cost per …): K = 1/e, so ΔK = −Δe / (e0 · e1), and each part scales the same way.
    const scale = d.kind === "inverse" ? -1 / (e0 * e1) : 1;
    segments = parts.map((p) => {
      const mix = p.mix * scale;
      const rate = p.rate * scale;
      const unpaid = p.unpaid * scale;
      return { ...base(p.s), contribution: mix + rate + unpaid, mix, rate, unpaid, shareOfChange: null };
    });
  }

  const sum = segments.reduce((s, x) => s + x.contribution, 0);
  for (const s of segments) s.shareOfChange = change != null && Math.abs(change) > 1e-12 ? s.contribution / change : null;
  segments.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
  return {
    metric,
    before,
    after,
    change,
    changePct,
    undefinedReason,
    segments,
    residual: change == null ? 0 : sum - change,
  };
}

// ───────── Seasonality ─────────

export interface RcaDay {
  /** YYYY-MM-DD */
  date: string;
  totals: RcaTotals;
}

/**
 * How much of the change comes only from a different mix of weekdays: the KPI the current period would have had if
 * every weekday had kept its baseline level. Zero when both periods hold the same weekdays (e.g. whole weeks).
 */
export function weekdayEffect(metric: RcaMetric, before: RcaDay[], after: RcaDay[]): number | null {
  const d = RCA_METRIC_INFO[metric];
  const byDow = new Map<number, { n: number; t: RcaTotals }>();
  for (const x of before) {
    const k = new Date(`${x.date}T00:00:00Z`).getUTCDay();
    const cur = byDow.get(k) ?? { n: 0, t: emptyRcaTotals() };
    byDow.set(k, { n: cur.n + 1, t: addRcaTotals(cur.t, x.totals) });
  }
  const K0 = rcaValue(metric, before.reduce((t, x) => addRcaTotals(t, x.totals), emptyRcaTotals()));
  if (K0 == null) return null;
  let expected = emptyRcaTotals();
  for (const x of after) {
    const k = new Date(`${x.date}T00:00:00Z`).getUTCDay();
    const ref = byDow.get(k);
    if (!ref) return null;
    const scaled: RcaTotals = { spend: ref.t.spend / ref.n, impressions: ref.t.impressions / ref.n, clicks: ref.t.clicks / ref.n, conversions: ref.t.conversions / ref.n, revenue: ref.t.revenue / ref.n, leads: ref.t.leads / ref.n };
    expected = addRcaTotals(expected, scaled);
  }
  const Kexp = rcaValue(metric, expected);
  if (Kexp == null) return null;
  // Volume KPIs compare per-day levels when the periods differ in length.
  if (d.kind === "volume" && after.length !== before.length) return Kexp - (K0 * after.length) / Math.max(1, before.length);
  return Kexp - K0;
}

// ───────── Request and DTOs ─────────

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const rcaQuerySchema = z
  .object({
    metric: z.enum(RCA_METRICS).default("cpl"),
    from: isoDay,
    to: isoDay,
    /** Baseline; defaults to the equally long period just before */
    compareFrom: isoDay.optional(),
    compareTo: isoDay.optional(),
    platform: z.string().max(30).optional(),
    campaignId: z.string().max(60).optional(),
  })
  .refine((v) => v.from <= v.to, { message: "The start date must be before the end date", path: ["from"] })
  .refine((v) => !v.compareFrom || !v.compareTo || v.compareFrom <= v.compareTo, { message: "The comparison start must be before its end", path: ["compareFrom"] });
export type RcaQuery = z.infer<typeof rcaQuerySchema>;

export type RcaDriverKind = "segment" | "weekday" | "unpaid" | "fatigue" | "change" | "tracking" | "seasonal" | "breakdown";

export interface RcaDriver {
  kind: RcaDriverKind;
  title: string;
  detail: string;
  /** In KPI units, when it can be put in numbers; drivers are ranked by its size */
  contribution: number | null;
  shareOfChange: number | null;
  /** Did it push the KPI the bad way? */
  direction: "worse" | "better" | "neutral";
  level?: "platform" | "campaign" | "adGroup" | "ad";
  entityId?: string | null;
  link?: string | null;
}

export interface RcaSignal {
  kind: "fatigue" | "change" | "tracking";
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  at?: string | null;
  entityId?: string | null;
}

export interface RcaBreakdownDTO {
  key: "platform" | "campaign" | "adGroup" | "ad" | "region" | "device";
  label: string;
  /** What the breakdown measures (region/device read leads or sessions, not the KPI) */
  metric: RcaMetric | "sessions";
  decomposition: RcaDecomposition;
  note: string | null;
}

export interface RcaResultDTO {
  metric: RcaMetric;
  metricLabel: string;
  unit: RcaMetricDef["unit"];
  higherIsBetter: boolean;
  currency: string;
  range: { from: string; to: string };
  compare: { from: string; to: string };
  before: number | null;
  after: number | null;
  change: number | null;
  changePct: number | null;
  verdict: string;
  totals: { before: RcaTotals; after: RcaTotals };
  drivers: RcaDriver[];
  breakdowns: RcaBreakdownDTO[];
  signals: RcaSignal[];
  seasonality: { weekdayEffect: number | null; lastYearChangePct: number | null; note: string | null };
  /** Platform → campaign → ad set → ad path of the biggest driver */
  drillPath: { level: string; key: string; label: string; contribution: number }[];
  fxNote: string | null;
  generatedAt: string;
}

export interface RcaNarrativeDTO {
  text: string;
  source: "AI" | "TEMPLATE";
  fallbackReason: string | null;
}

/** "Cost per lead went up 18% (₹420 → ₹496)": the facts' one-line verdict. */
export function rcaVerdict(metric: RcaMetric, before: number | null, after: number | null, fmt: (v: number) => string): string {
  const d = RCA_METRIC_INFO[metric];
  if (before == null || after == null) return `${d.label} can't be compared between these periods.`;
  if (Math.abs(after - before) < 1e-9) return `${d.label} didn't change (${fmt(after)}).`;
  const pct = before !== 0 ? Math.round((Math.abs(after - before) / Math.abs(before)) * 100) : null;
  return `${d.label} went ${after > before ? "up" : "down"}${pct != null ? ` ${pct}%` : ""} (${fmt(before)} → ${fmt(after)}).`;
}

/** Whether a contribution pushed the KPI the bad way. */
export const rcaDirection = (metric: RcaMetric, contribution: number): RcaDriver["direction"] =>
  Math.abs(contribution) < 1e-9 ? "neutral" : (contribution > 0) === RCA_METRIC_INFO[metric].higherIsBetter ? "better" : "worse";
