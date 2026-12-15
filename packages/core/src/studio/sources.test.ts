import { STUDIO_SOURCES, STUDIO_SOURCE_KEYS, type QuerySpec } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { build, type Planned } from "./engine";
import { SOURCES, type Fx, type StudioCtx } from "./sources";

const ctx: StudioCtx = { orgId: "org1", workspaceId: "ws-SCOPE", currency: "USD", timezone: "Asia/Kolkata", accounts: [{ id: "acct-SCOPE", currency: "INR", platform: "META" }] };
const fx: Fx = { currencies: [], days: [], factors: [] };
const range = { from: "2026-10-01", to: "2026-10-31" };
const EVIL = "'; DROP TABLE leads; --";

describe("catalog and SQL stay in step", () => {
  it("every dimension, measure and ratio in the catalog has SQL, and nothing extra exists", () => {
    for (const key of STUDIO_SOURCE_KEYS) {
      const meta = STUDIO_SOURCES[key];
      const def = SOURCES[key];
      expect(Object.keys(def.dims).sort(), `${key} dims`).toEqual(Object.keys(meta.dims).sort());
      const sqlMeasures = [...Object.keys(def.measures), ...Object.keys(def.derived)].sort();
      expect(sqlMeasures, `${key} measures`).toEqual(Object.keys(meta.measures).sort());
      for (const [name, d] of Object.entries(def.derived)) {
        expect(meta.measures[name]?.derived, `${key}.${name} is flagged derived`).toBe(true);
        for (const n of d.needs) expect(def.measures[n], `${key}.${name} needs ${n}`).toBeDefined();
      }
    }
  });
});

describe("every compiled query is scoped and carries values only as parameters", () => {
  for (const key of STUDIO_SOURCE_KEYS) {
    const def = SOURCES[key];
    const meta = STUDIO_SOURCES[key];
    for (const dim of Object.keys(meta.dims)) {
      for (const withDims of [true, false]) {
        it(`${key} by ${dim}${withDims ? "" : " (totals)"}`, () => {
          const filters: QuerySpec["filters"] = meta.dims[dim]!.type === "date" ? [] : [{ field: dim, op: "contains", values: [EVIL] }];
          const planned: Planned = { def, dimKeys: [{ field: dim, grain: "week" }], baseMeasures: Object.keys(def.measures), filters };
          const q = build(ctx, planned, range, fx, withDims);
          // Scope: the workspace id (leads) or the workspace's own ad account ids (ads) is a bound value.
          const bound = JSON.stringify(q.values);
          expect(bound.includes("ws-SCOPE") || bound.includes("acct-SCOPE"), "scope value").toBe(true);
          // User text never appears in the statement itself.
          expect(q.sql).not.toContain("DROP TABLE");
          if (filters.length) expect(bound).toContain("DROP TABLE");
          // No stray string literal except the fixed words we wrote.
          expect(q.sql).not.toMatch(/ws-SCOPE|acct-SCOPE/);
        });
      }
    }
  }
});
