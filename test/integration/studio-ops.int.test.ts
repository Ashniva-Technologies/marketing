/** Range limits, the result cache (and Refresh bypassing it) and the per-organisation concurrency limit. */
import { resetFxMemo, runStudioQuery, StudioError } from "@ashniva/core";
import type { QuerySpec } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../helpers/db";
import { createOrg, createUser } from "../helpers/factories";

/** A minimal in-memory stand-in for the shared Redis connection. */
const store = vi.hoisted(() => ({ kv: new Map<string, string>(), counters: new Map<string, number>(), sets: [] as { key: string; ttl: unknown }[], down: false, hold: 0, gate: null as Promise<void> | null }));
vi.mock("../../packages/core/src/queue", async (orig) => {
  const real = await orig<typeof import("../../packages/core/src/queue")>();
  const fake = {
    get: async (k: string) => { if (store.down) throw new Error("redis down"); return store.kv.get(k) ?? null; },
    set: async (k: string, v: string, _ex: string, ttl: unknown) => { if (store.down) throw new Error("redis down"); store.kv.set(k, v); store.sets.push({ key: k, ttl }); return "OK"; },
    incr: async (k: string) => { if (store.down) throw new Error("redis down"); const n = (store.counters.get(k) ?? 0) + 1; store.counters.set(k, n); return n; },
    decr: async (k: string) => { const n = (store.counters.get(k) ?? 0) - 1; store.counters.set(k, n); return n; },
    expire: async () => { if (store.hold > 0 && store.gate) { store.hold--; await store.gate; } return 1; },
  };
  return { ...real, sharedRedis: () => fake as never };
});

const q = (over: Partial<QuerySpec> = {}): QuerySpec => ({ source: "ads", dims: [], metrics: ["spend"], filters: [], compare: false, ...over });
const RANGE = { from: "2026-10-19", to: "2026-10-25" };
let wsId: string;
let orgId: string;

beforeEach(async () => {
  await prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.exchangeRate.deleteMany()]);
  resetFxMemo();
  store.kv.clear();
  store.counters.clear();
  store.sets.length = 0;
  store.down = false;
  store.hold = 0;
  store.gate = null;
  const { org, workspace } = await createOrg(await createUser());
  wsId = workspace.id;
  orgId = org.id;
});
afterEach(() => vi.restoreAllMocks());

describe("range limits", () => {
  it("refuses more than 3 years, a reversed range, website over 180 days, and an over-wide comparison", async () => {
    const tooWide = { code: "too_wide" };
    await expect(runStudioQuery(wsId, { query: q(), range: { from: "2022-01-01", to: "2026-01-01" } })).rejects.toMatchObject(tooWide);
    await expect(runStudioQuery(wsId, { query: q(), range: { from: "2026-10-25", to: "2026-10-19" } })).rejects.toMatchObject(tooWide);
    await expect(runStudioQuery(wsId, { query: q({ source: "website", metrics: ["sessions"] }), range: { from: "2026-01-01", to: "2026-10-01" } })).rejects.toMatchObject(tooWide);
    await expect(runStudioQuery(wsId, { query: q(), range: RANGE, compareRange: { from: "2020-01-01", to: "2026-01-01" } })).rejects.toMatchObject(tooWide);
    await expect(runStudioQuery(wsId, { query: q(), range: RANGE, compareRange: { from: "2026-10-12", to: "2026-10-18" } })).resolves.toBeTruthy();
  });
  it("accepts exactly the limits", async () => {
    await expect(runStudioQuery(wsId, { query: q(), range: { from: "2023-12-01", to: "2026-11-30" } })).resolves.toBeTruthy();
    await expect(runStudioQuery(wsId, { query: q({ source: "website", metrics: ["sessions"] }), range: { from: "2026-06-01", to: "2026-11-27" } })).resolves.toBeTruthy();
  });
  it("a bad query is a bad_query error and never reaches the database", async () => {
    await expect(runStudioQuery(wsId, { query: q({ metrics: ["nope"] }), range: RANGE })).rejects.toMatchObject({ code: "bad_query" });
    expect(store.counters.size).toBe(0);
    expect(store.sets).toHaveLength(0);
  });
});

describe("cache", () => {
  it("serves a repeat from the cache, but Refresh recomputes; a different range is a different key", async () => {
    const run = (range = RANGE, refresh = false) => runStudioQuery(wsId, { query: q(), range }, { today: "2026-12-01", refresh });
    await run();
    expect(store.sets).toHaveLength(1); // computed and stored
    await run();
    expect(store.sets).toHaveLength(1); // served from the cache
    await run(RANGE, true);
    expect(store.sets).toHaveLength(2); // Refresh recomputed
    await run({ from: "2026-10-18", to: "2026-10-25" });
    expect(store.sets).toHaveLength(3);
    expect(new Set(store.sets.map((x) => x.key)).size).toBe(2);
  });
  it("a range that includes today is cached for 5 minutes, a finished one for 6 hours", async () => {
    await runStudioQuery(wsId, { query: q(), range: { from: "2026-11-25", to: "2026-12-01" } }, { today: "2026-12-01" });
    await runStudioQuery(wsId, { query: q(), range: RANGE }, { today: "2026-12-01" });
    expect(store.sets.map((s) => s.ttl)).toEqual([300, 21600]);
  });
  it("the cache key is scoped to the workspace", async () => {
    await runStudioQuery(wsId, { query: q(), range: RANGE }, { today: "2026-12-01" });
    const other = await createOrg(await createUser());
    await runStudioQuery(other.workspace.id, { query: q(), range: RANGE }, { today: "2026-12-01" });
    expect(store.sets).toHaveLength(2);
    expect(store.sets.every((s) => s.key.includes(s.key.split(":")[2]!))).toBe(true);
    expect(new Set(store.sets.map((s) => s.key.split(":")[2])).size).toBe(2);
  });
  it("runs the query anyway when Redis is down", async () => {
    store.down = true;
    const r = await runStudioQuery(wsId, { query: q(), range: RANGE }, { today: "2026-12-01" });
    expect(r.rows).toHaveLength(1);
  });
});

describe("concurrency limit", () => {
  it("lets 6 queries of one organisation run at once and answers the 7th with a busy error; the slot is released afterwards", async () => {
    let release!: () => void;
    store.gate = new Promise<void>((r) => (release = r));
    store.hold = 6; // the first six hold their slot until released
    const day = (i: number) => ({ from: `2026-10-${String(10 + i).padStart(2, "0")}`, to: "2026-10-25" }); // distinct keys, so none hits the cache
    const running = Array.from({ length: 6 }, (_, i) => runStudioQuery(wsId, { query: q(), range: day(i) }, { today: "2026-12-01" }));
    await vi.waitFor(() => expect(store.counters.get(`studio:slots:${orgId}`)).toBe(6));
    await expect(runStudioQuery(wsId, { query: q(), range: day(7) }, { today: "2026-12-01" })).rejects.toBeInstanceOf(StudioError);
    await expect(runStudioQuery(wsId, { query: q(), range: day(8) }, { today: "2026-12-01" })).rejects.toMatchObject({ code: "busy" });
    expect(store.counters.get(`studio:slots:${orgId}`)).toBe(6); // the refused ones gave their slot back
    release();
    await Promise.all(running);
    expect(store.counters.get(`studio:slots:${orgId}`)).toBe(0);
    await expect(runStudioQuery(wsId, { query: q(), range: day(9) }, { today: "2026-12-01" })).resolves.toBeTruthy();
  });
  it("another organisation is not held up", async () => {
    store.counters.set(`studio:slots:${orgId}`, 6);
    await expect(runStudioQuery(wsId, { query: q(), range: RANGE }, { today: "2026-12-01" })).rejects.toMatchObject({ code: "busy" });
    const other = await createOrg(await createUser());
    await expect(runStudioQuery(other.workspace.id, { query: q(), range: RANGE }, { today: "2026-12-01" })).resolves.toBeTruthy();
  });
});
