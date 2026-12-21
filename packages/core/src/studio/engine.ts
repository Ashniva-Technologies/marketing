/**
 * The dashboard query engine: a widget's query (source, dimensions, measures, filters) plus a date range and the
 * viewer's controls become one scoped, parameterised SQL statement per period. Ratios and calculated fields are worked
 * out here on the added-up rows, never averaged and never sent to SQL.
 *
 * Scope: the only way in is `runStudioQuery(workspaceId, ...)`. The workspace's ad accounts, currency and time zone are
 * loaded here from the database, and every source starts from them, so a request can't reach another workspace's data.
 */
import { createHash } from "node:crypto";
import { prisma, Prisma } from "@ashniva/db";
import {
  GRAINS,
  GROUPING_PREFIX,
  STUDIO_LIMITS,
  STUDIO_SOURCES,
  daysBetween,
  evalExpr,
  paramValues,
  type DashboardDoc,
  exprRefs,
  isPlatformShown,
  queryProblems,
  type Platform,
  type QuerySpec,
  type StudioBlock,
  type StudioCalc,
  type StudioCell,
  type StudioGrouping,
  type StudioColumn,
  type StudioGrain,
  type StudioRequest,
  type StudioResult,
} from "@ashniva/shared";
import { fxContext } from "../fx";
import { sharedRedis } from "../queue";
import { SOURCES, usesFx, withGroupings, type Fx, type SourceDef, type StudioCtx } from "./sources";

export type StudioErrorCode = "bad_query" | "too_wide" | "timeout" | "busy";
export class StudioError extends Error {
  constructor(
    readonly code: StudioErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const sql = Prisma.sql;

/** The workspace as the engine sees it. Built only from the database, never from a request. */
export async function scopeFor(workspaceId: string): Promise<StudioCtx> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { id: true, orgId: true, currency: true, timezone: true } });
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId }, select: { id: true, currency: true, platform: true } });
  return { orgId: ws.orgId, workspaceId: ws.id, currency: ws.currency, timezone: ws.timezone, accounts: accounts.filter((a) => isPlatformShown(a.platform as Platform)) };
}

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

/** One block of rows (or the totals when there are no dimensions) as plain numbers keyed d0.., m_<key>. */
export interface Planned {
  def: SourceDef;
  dimKeys: { field: string; grain: StudioGrain }[];
  baseMeasures: string[];
  filters: QuerySpec["filters"];
}

export function build(ctx: StudioCtx, p: Planned, range: { from: string; to: string }, fx: Fx, withDims: boolean): Prisma.Sql {
  const { def } = p;
  const used = new Set<string>();
  const dims = withDims ? p.dimKeys : [];
  for (const { field } of [...dims, ...p.filters]) {
    const dim = def.dims[field];
    for (const j of [dim?.join, ...(dim?.also ?? [])]) if (j) used.add(j);
  }
  const plan = def.plan(ctx, range, used, fx, dims.map((d) => d.field));

  const select: Prisma.Sql[] = [
    ...dims.map((d, i) => sql`${def.dims[d.field]!.sql(d.grain, ctx)} AS ${Prisma.raw(`d${i}`)}`),
    ...p.baseMeasures.map((m) => sql`${def.measures[m]!} AS ${Prisma.raw(`"m_${m}"`)}`),
  ];
  const where = [...plan.where];
  for (const f of p.filters) {
    const expr = def.dims[f.field]!.sql("day", ctx);
    if (f.op === "in") where.push(sql`${expr} = ANY(${f.values}::text[])`);
    else if (f.op === "not_in") where.push(sql`NOT (${expr} = ANY(${f.values}::text[]))`);
    else if (f.op === "eq") where.push(sql`${expr} = ${f.values[0]!}`);
    else where.push(sql`${expr} ILIKE ANY(${f.values.map((v) => `%${escapeLike(v)}%`)}::text[])`);
  }
  const groupBy = dims.length ? sql` GROUP BY ${Prisma.join(dims.map((_, i) => Prisma.raw(`d${i}`)), ", ")}` : Prisma.empty;
  const order = dims.length ? sql` ORDER BY d0` : Prisma.empty;
  const limit = dims.length ? sql` LIMIT ${STUDIO_LIMITS.maxGroups + 1}` : Prisma.empty;
  const withs = plan.with.length ? sql`WITH ${Prisma.join(plan.with, ", ")} ` : Prisma.empty;
  const whereSql = where.length ? sql` WHERE ${Prisma.join(where, " AND ")}` : Prisma.empty;
  return sql`${withs}SELECT ${Prisma.join(select, ", ")} FROM ${plan.from}${whereSql}${groupBy}${order}${limit}`;
}

// ───────── Concurrency and cache ─────────

async function withSlot<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  let redis: ReturnType<typeof sharedRedis> | null = null;
  const key = `studio:slots:${orgId}`;
  try {
    redis = sharedRedis();
    const n = await redis.incr(key);
    await redis.expire(key, 60);
    if (n > STUDIO_LIMITS.concurrentQueriesPerOrg) {
      await redis.decr(key);
      throw new StudioError("busy", "Lots of dashboards are loading at once. Trying again…");
    }
  } catch (err) {
    if (err instanceof StudioError) throw err;
    redis = null; // no Redis: run without the limit rather than fail
  }
  try {
    return await fn();
  } finally {
    if (redis) await redis.decr(key).catch(() => undefined);
  }
}

async function cached<T>(key: string, ttlSeconds: number, refresh: boolean, fn: () => Promise<T>): Promise<T> {
  try {
    const redis = sharedRedis();
    if (!refresh) {
      const hit = await redis.get(key);
      if (hit) return JSON.parse(hit) as T;
    }
    const value = await fn();
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds).catch(() => undefined);
    return value;
  } catch (err) {
    if (err instanceof StudioError || (err as { name?: string }).name === "PrismaClientKnownRequestError") throw err;
    return fn();
  }
}

// ───────── Execution ─────────

type RawRow = Record<string, unknown>;

async function runSql(query: Prisma.Sql): Promise<RawRow[]> {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${STUDIO_LIMITS.statementTimeoutMs}`);
      return tx.$queryRaw<RawRow[]>(query);
    });
  } catch (err) {
    if (/statement timeout|57014/i.test(String((err as Error)?.message ?? err))) throw new StudioError("timeout", "This took too long. Try a shorter date range or fewer rows.");
    throw err;
  }
}

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Metrics the caller asked for, as columns, with everything each one needs from the database. */
function resolveMetrics(def: SourceDef, metrics: string[], calcs: readonly StudioCalc[]) {
  const base = new Set<string>();
  const need = (name: string) => {
    if (def.measures[name]) base.add(name);
    else if (def.derived[name]) def.derived[name]!.needs.forEach(need);
  };
  for (const m of metrics) {
    if (m.startsWith("calc:")) {
      const c = calcs.find((x) => x.id === m.slice(5));
      if (c) exprRefs(c.expr).forEach(need);
    } else need(m);
  }
  return [...base];
}

/** Every measure of the source (added up and ratios) for one row of added-up numbers. */
function valuesOf(def: SourceDef, base: Record<string, number | null>): Record<string, number | null> {
  const out = { ...base };
  for (const [k, d] of Object.entries(def.derived)) if (d.needs.every((n) => n in base)) out[k] = d.fn(base);
  return out;
}

function cellsOf(def: SourceDef, spec: QuerySpec, calcs: readonly StudioCalc[], base: Record<string, number | null>, params: Record<string, number> = {}): StudioCell[] {
  const all = { ...valuesOf(def, base), ...params };
  return spec.metrics.map((m) => {
    if (m.startsWith("calc:")) {
      const c = calcs.find((x) => x.id === m.slice(5));
      return c ? evalExpr(c.expr, all) : null;
    }
    return all[m] ?? null;
  });
}

const formatOf = (spec: QuerySpec, calcs: readonly StudioCalc[], m: string): StudioColumn["format"] =>
  m.startsWith("calc:") ? (calcs.find((c) => c.id === m.slice(5))?.format ?? "number") : STUDIO_SOURCES[spec.source].measures[m]!.format;

export interface StudioRunOptions {
  calcs?: readonly StudioCalc[];
  groupings?: readonly StudioGrouping[];
  /** The dashboard's parameters; a viewer's own values arrive as "=key" controls */
  params?: DashboardDoc["params"];
  /** Skip the cache (an editor pressed Refresh) */
  refresh?: boolean;
  today?: string;
}

/** Runs one widget's query for the workspace. */
export async function runStudioQuery(workspaceId: string, req: StudioRequest, opts: StudioRunOptions = {}): Promise<StudioResult> {
  const calcs = opts.calcs ?? [];
  const groupings = opts.groupings ?? [];
  const spec = req.query;
  const problems = queryProblems(spec, calcs, undefined, groupings);
  if (problems.length) throw new StudioError("bad_query", problems[0]!);
  if (spec.blend) return blended(workspaceId, req, opts);
  const params = paramValues(opts.params ?? [], req.controls);
  if (daysBetween(req.range.from, req.range.to) > STUDIO_LIMITS.maxRangeDays || req.range.from > req.range.to) throw new StudioError("too_wide", "Pick a date range of up to 3 years.");
  const maxDays = spec.source === "website" ? STUDIO_LIMITS.websiteMaxRangeDays : STUDIO_LIMITS.maxRangeDays;
  if (daysBetween(req.range.from, req.range.to) > maxDays) throw new StudioError("too_wide", spec.source === "website" ? "Website numbers cover up to 180 days at a time. Pick a shorter range." : "Pick a date range of up to 3 years.");
  if (req.compareRange && daysBetween(req.compareRange.from, req.compareRange.to) > STUDIO_LIMITS.maxRangeDays) throw new StudioError("too_wide", "Pick a date range of up to 3 years.");

  const ctx = await scopeFor(workspaceId);
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const key = `studio:v1:${workspaceId}:${createHash("sha256").update(JSON.stringify({ req, calcs: calcs.filter((c) => spec.metrics.includes(`calc:${c.id}`)), groupings: usedGroupings(spec, groupings), params, tz: ctx.timezone, cur: ctx.currency })).digest("hex")}`;
  const ttl = req.range.to >= today ? 300 : 6 * 3600;
  return cached(key, ttl, Boolean(opts.refresh), () => withSlot(ctx.orgId, () => execute(ctx, req, calcs, groupings, params)));
}

/** The groupings a query actually uses, so the cache key only changes when they do. */
const usedGroupings = (spec: QuerySpec, groupings: readonly StudioGrouping[]) =>
  groupings.filter((g) => [...spec.dims.map((d) => d.field), ...spec.filters.map((f) => f.field)].includes(`${GROUPING_PREFIX}${g.id}`));

async function execute(ctx: StudioCtx, req: StudioRequest, calcs: readonly StudioCalc[], groupings: readonly StudioGrouping[], params: Record<string, number>): Promise<StudioResult> {
  let spec = req.query;
  const def = withGroupings(SOURCES[spec.source], groupings);
  const base = STUDIO_SOURCES[spec.source];
  const meta = {
    ...base,
    dims: { ...base.dims, ...Object.fromEntries(groupings.filter((g) => g.source === spec.source).map((g) => [`${GROUPING_PREFIX}${g.id}`, { label: g.name, type: "string" as const }])) },
  };

  // The viewer's controls become filters on the matching field; a widget without that field ignores the control.
  const ignored: string[] = [];
  const filters = [...spec.filters];
  const atLeast: { metric: string; min: number }[] = [];
  for (const [kind, values] of Object.entries(req.controls ?? {})) {
    if (!values.length) continue;
    if (kind.startsWith("=")) continue; // parameters, already read
    if (kind.startsWith(">")) {
      const min = Number(values[0]);
      if (Number.isFinite(min)) atLeast.push({ metric: kind.slice(1), min });
      continue;
    }
    if (kind.startsWith("@")) {
      const field = values[0]!;
      if (kind.slice(1) !== spec.source || !Object.hasOwn(def.dims, field)) continue;
      const i = spec.dims.findIndex((d) => meta.dims[d.field]?.type !== "date");
      if (i >= 0 && !spec.dims.some((d) => d.field === field)) spec = { ...spec, dims: spec.dims.map((d, j) => (j === i ? { field } : d)), sort: spec.sort?.by === spec.dims[i]!.field ? undefined : spec.sort };
      continue;
    }
    const part = kind.startsWith("~");
    const field = part ? kind.slice(1) : kind;
    if (Object.hasOwn(def.dims, field) && meta.dims[field]?.type !== "date") filters.push({ field, op: part ? "contains" : "in", values: values.slice(0, 50) });
    else ignored.push(field);
  }

  const dimKeys = spec.dims.map((d) => ({ field: d.field, grain: (meta.dims[d.field]!.type === "date" ? (d.grain ?? "day") : "day") as StudioGrain }));
  if (dimKeys.some((d) => !(GRAINS as readonly string[]).includes(d.grain))) throw new StudioError("bad_query", "Unknown grouping.");
  const planned: Planned = { def, dimKeys, baseMeasures: resolveMetrics(def, spec.metrics, calcs), filters };

  // One rates load covers both periods.
  const periods = [req.range, ...(spec.compare && req.compareRange ? [req.compareRange] : [])];
  const fx = await fxFor(ctx, spec.source, periods);

  const block = async (range: { from: string; to: string }): Promise<{ rows: StudioCell[][]; totals: StudioCell[] | null; truncated: boolean }> => {
    const [groups, total] = await Promise.all([
      dimKeys.length ? runSql(build(ctx, planned, range, fx.fx, true)) : Promise.resolve([]),
      runSql(build(ctx, planned, range, fx.fx, false)),
    ]);
    const baseOf = (r: RawRow) => Object.fromEntries(planned.baseMeasures.map((m) => [m, numOrNull(r[`m_${m}`])]));
    const truncated = groups.length > STUDIO_LIMITS.maxGroups;
    const rows = groups.slice(0, STUDIO_LIMITS.maxGroups).map((r) => [...dimKeys.map((_, i) => (r[`d${i}`] == null ? "—" : String(r[`d${i}`]))), ...cellsOf(def, spec, calcs, baseOf(r), params)]);
    const totals = total[0] ? cellsOf(def, spec, calcs, baseOf(total[0]), params) : null;
    return { rows: dimKeys.length ? rows : totals ? [totals] : [], totals, truncated };
  };

  const [current, previous] = await Promise.all([block(req.range), spec.compare && req.compareRange ? block(req.compareRange) : Promise.resolve(null)]);

  const columns: StudioColumn[] = [
    ...dimKeys.map((d) => ({ key: d.field, label: meta.dims[d.field]!.label, kind: "dim" as const, format: (meta.dims[d.field]!.type === "date" ? "date" : meta.dims[d.field]!.type === "platform" ? "platform" : "text") as StudioColumn["format"] })),
    ...spec.metrics.map((m) => ({
      key: m,
      label: m.startsWith("calc:") ? (calcs.find((c) => c.id === m.slice(5))?.name ?? m) : meta.measures[m]!.label,
      kind: "metric" as const,
      format: formatOf(spec, calcs, m),
      ...(!m.startsWith("calc:") && meta.measures[m]!.lowerIsBetter ? { lowerIsBetter: true } : {}),
    })),
  ];

  // Order: a date reads left to right; otherwise the first metric, biggest first, unless the widget chose.
  const nDims = dimKeys.length;
  const sortIdx = spec.sort ? columns.findIndex((c) => c.key === spec.sort!.by) : -1;
  const dateFirst = nDims > 0 && meta.dims[dimKeys[0]!.field]!.type === "date";
  const sorter = (a: StudioCell[], b: StudioCell[]) => {
    const i = sortIdx >= 0 ? sortIdx : dateFirst ? 0 : nDims;
    const dir = sortIdx >= 0 ? (spec.sort!.dir === "asc" ? 1 : -1) : dateFirst ? 1 : -1;
    const x = a[i];
    const y = b[i];
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return (x! < y! ? -1 : 1) * dir;
  };
  const arrange = (rows: StudioCell[][]) => (nDims ? [...rows].sort(sorter) : rows);

  let rows = arrange(current.rows);
  for (const a of atLeast) {
    const i = columns.findIndex((c) => c.kind === "metric" && c.key === a.metric);
    if (nDims && i >= 0) rows = rows.filter((r) => Number(r[i] ?? 0) >= a.min);
  }
  const total = rows.length;
  let page: StudioResult["page"] = null;
  if (req.pageSize) {
    const offset = Math.max(0, req.offset ?? 0);
    rows = rows.slice(offset, offset + req.pageSize);
    page = { offset, total };
  } else if (spec.limit) rows = rows.slice(0, spec.limit);

  const compare: StudioBlock | null = previous ? { rows: arrange(previous.rows), totals: previous.totals } : null;
  return {
    columns,
    rows,
    totals: nDims ? current.totals : null,
    compare,
    range: req.range,
    compareRange: spec.compare ? (req.compareRange ?? null) : null,
    page,
    fx: fx.info,
    currency: ctx.currency,
    asOf: new Date().toISOString(),
    truncated: current.truncated,
    ignoredControls: ignored,
  };
}

/** Rates for every day of the periods, as three parallel arrays the SQL turns into a table. Empty when nothing converts. */
async function fxFor(ctx: StudioCtx, source: QuerySpec["source"], periods: { from: string; to: string }[]) {
  const empty = { fx: { currencies: [], days: [], factors: [] } as Fx, info: null as StudioResult["fx"] };
  if (!usesFx(source)) return empty;
  const from = periods.map((p) => p.from).sort()[0]!;
  const to = periods.map((p) => p.to).sort().at(-1)!;
  // Ads convert from their accounts' currencies; offline sales from the currencies they were entered in.
  const held = source === "offline_sales"
    ? (await prisma.offlineSale.findMany({ where: { workspaceId: ctx.workspaceId }, distinct: ["currency"], select: { currency: true } })).map((r) => ({ id: r.currency, currency: r.currency, platform: "OFFLINE" }))
    : source === "shopify"
      ? (await prisma.shopifyOrder.findMany({ where: { store: { adAccountId: { in: ctx.accounts.map((a) => a.id) } } }, distinct: ["currency"], select: { currency: true } })).map((r) => ({ id: r.currency, currency: r.currency, platform: "SHOPIFY" }))
      : ctx.accounts;
  const ctxFx = await fxContext(ctx.currency, held, { from, to });
  const sources = [...new Set(held.map((a) => a.currency))].filter((c) => c !== ctx.currency);
  if (!sources.length || ctxFx.info.conversion !== "converted") return { fx: empty.fx, info: ctxFx.info };
  const currencies: string[] = [];
  const days: string[] = [];
  const factors: number[] = [];
  for (const c of sources) {
    for (let d = from; d <= to; d = nextDay(d)) {
      currencies.push(c);
      days.push(d);
      factors.push(ctxFx.factor(c, d));
    }
  }
  return { fx: { currencies, days, factors }, info: ctxFx.info };
}

const nextDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Two sources side by side: each is added up on its own (so nothing is counted twice), then matched on the fields
 * they are grouped by. A group only one of them has keeps a gap for the other.
 */
async function blended(workspaceId: string, req: StudioRequest, opts: StudioRunOptions): Promise<StudioResult> {
  const { blend, ...query } = req.query;
  const other = STUDIO_SOURCES[blend!.source];
  const whole = { ...req, pageSize: undefined, offset: undefined };
  const [a, b] = await Promise.all([
    runStudioQuery(workspaceId, { ...whole, query: { ...query, limit: undefined } }, opts),
    runStudioQuery(workspaceId, { ...whole, query: { source: blend!.source, dims: query.dims, metrics: blend!.metrics, filters: query.filters.filter((f) => Object.hasOwn(other.dims, f.field)), compare: query.compare } }, opts),
  ]);
  const n = query.dims.length;
  const keyOf = (row: StudioCell[]) => JSON.stringify(row.slice(0, n));
  const join = (left: StudioCell[][], right: StudioCell[][]) => {
    const byKey = new Map(right.map((r) => [keyOf(r), r.slice(n)]));
    const seen = new Set<string>();
    const gap = (len: number): StudioCell[] => Array<StudioCell>(len).fill(null);
    const rows = left.map((r) => {
      seen.add(keyOf(r));
      return [...r, ...(byKey.get(keyOf(r)) ?? gap(blend!.metrics.length))];
    });
    for (const r of right) if (!seen.has(keyOf(r))) rows.push([...r.slice(0, n), ...gap(query.metrics.length), ...r.slice(n)]);
    return rows;
  };
  let rows = join(a.rows, b.rows);
  if (n && a.columns[0]?.format === "date") rows.sort((x, y) => String(x[0]).localeCompare(String(y[0])));
  const total = rows.length;
  let page: StudioResult["page"] = null;
  if (req.pageSize) {
    const offset = Math.max(0, req.offset ?? 0);
    rows = rows.slice(offset, offset + req.pageSize);
    page = { offset, total };
  } else if (query.limit) rows = rows.slice(0, query.limit);
  const totals = (x: StudioCell[] | null, y: StudioCell[] | null) => (x && y ? [...x, ...y] : null);
  return {
    ...a,
    columns: [...a.columns, ...b.columns.slice(n).map((c) => ({ ...c, key: `${blend!.source}.${c.key}`, label: `${c.label} (${other.label})` }))],
    rows,
    totals: totals(a.totals, b.totals),
    compare: a.compare && b.compare ? { rows: join(a.compare.rows, b.compare.rows), totals: totals(a.compare.totals, b.compare.totals) } : null,
    page,
    truncated: a.truncated || b.truncated,
    ignoredControls: a.ignoredControls,
  };
}
