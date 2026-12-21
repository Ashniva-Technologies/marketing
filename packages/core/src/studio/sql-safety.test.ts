/**
 * Property-style safety checks over every source, dimension, measure, filter operator and grouping rule: whatever
 * text a dashboard carries, the compiled statement keeps the workspace scope and holds the text only as parameters.
 */
import { GRAINS, GROUP_MATCHES, GROUPING_PREFIX, STUDIO_SOURCES, STUDIO_SOURCE_KEYS, type QuerySpec, type StudioGrouping, type StudioSourceKey } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { build, type Planned } from "./engine";
import { SOURCES, withGroupings, type Fx, type StudioCtx } from "./sources";

const ctx: StudioCtx = { orgId: "org-X", workspaceId: "ws-SCOPE-1", currency: "USD", timezone: "Asia/Kolkata", accounts: [{ id: "acct-SCOPE-1", currency: "INR", platform: "META" }, { id: "acct-SCOPE-2", currency: "EUR", platform: "GOOGLE" }] };
const fx: Fx = { currencies: ["INR"], days: ["2026-10-01"], factors: [0.012] };
const range = { from: "2026-10-01", to: "2026-10-31" };

/** Text that would do damage if it ever reached the statement. None is long-lived: each is unique enough to search for. */
const HOSTILE = [
  "'; DROP TABLE leads; --",
  `" OR 1=1 --`,
  "x'); DELETE FROM campaigns; /*",
  "\\'; SELECT pg_sleep(10); --",
  "100%_wild\\card",
  "नमस्ते 'दुनिया' ; DROP",
  "\u0000nul‮rtl",
  "${evil}{{template}}$1 $2",
  "A".repeat(5000),
];

const NUMBERED = /\?/;
// Placeholders print as "?" in Prisma.Sql.sql.
const scopeFor = (key: StudioSourceKey) => (key === "ads" ? /m\."adAccountId" = ANY\(\?/ : key === "lead_roi" ? /m\."adAccountId" = ANY\(\?[\s\S]*l\."workspaceId" = \?/ : key === "website" ? /p\."workspaceId" = \?/ : key === "shopify" ? /st\."adAccountId" = ANY\(\?/ : /\."workspaceId" = \?/);

function grouping(key: StudioSourceKey, field: string, evil: string, match: StudioGrouping["rules"][number]["match"]): StudioGrouping {
  return { id: "g1", name: evil.slice(0, 40) || "g", source: key, field, otherLabel: evil.slice(0, 40) || "Other", rules: [{ label: evil.slice(0, 40) || "L", match, values: [evil.slice(0, 100) || "v"] }, { label: "second", match: "in", values: ["a", evil.slice(0, 100)] }] };
}

/** Statement text must not contain any hostile text (nor the label text we passed). */
function assertClean(q: { sql: string; values: unknown[] }, evil: string[], key: StudioSourceKey) {
  for (const e of evil) {
    if (e.length >= 3) expect(q.sql, `statement leaks ${JSON.stringify(e.slice(0, 20))}`).not.toContain(e);
  }
  expect(q.sql).not.toMatch(/DROP TABLE|DELETE FROM|pg_sleep|नमस्ते/);
  expect(q.sql).not.toMatch(/ws-SCOPE|acct-SCOPE/);
  expect(q.sql).toMatch(scopeFor(key));
  const bound = JSON.stringify(q.values);
  expect(bound.includes("ws-SCOPE-1") || bound.includes("acct-SCOPE-1"), "scope is bound").toBe(true);
  expect(q.sql).toMatch(NUMBERED);
}

describe("compiled SQL: scope kept, values only as parameters", () => {
  for (const key of STUDIO_SOURCE_KEYS) {
    const meta = STUDIO_SOURCES[key];
    const textDims = Object.entries(meta.dims).filter(([, d]) => d.type !== "date").map(([k]) => k);
    const dateDim = Object.entries(meta.dims).find(([, d]) => d.type === "date")![0];

    it(`${key}: every filter operator on every text field, with every hostile string`, () => {
      for (const field of textDims) {
        for (const op of ["in", "not_in", "eq", "contains"] as const) {
          const filters: QuerySpec["filters"] = [{ field, op, values: op === "eq" ? [HOSTILE[0]!] : HOSTILE }];
          for (const withDims of [true, false]) {
            const planned: Planned = { def: SOURCES[key], dimKeys: [{ field, grain: "day" }, { field: dateDim, grain: "week" }], baseMeasures: Object.keys(SOURCES[key].measures), filters };
            const q = build(ctx, planned, range, fx, withDims);
            assertClean(q, HOSTILE, key);
            expect(JSON.stringify(q.values)).toContain("DROP TABLE");
          }
        }
      }
    });

    it(`${key}: each measure alone, each date grain, each dimension as a column`, () => {
      for (const m of Object.keys(SOURCES[key].measures)) {
        for (const grain of GRAINS) {
          const planned: Planned = { def: SOURCES[key], dimKeys: [{ field: dateDim, grain }], baseMeasures: [m], filters: [] };
          const q = build(ctx, planned, range, fx, true);
          assertClean(q, [], key);
          // The grain is one of our own words, never user text.
          expect(q.sql).toMatch(new RegExp(`date_trunc\\('${grain}'`));
        }
      }
      for (const dim of Object.keys(meta.dims)) {
        const planned: Planned = { def: SOURCES[key], dimKeys: [{ field: dim, grain: "month" }], baseMeasures: Object.keys(SOURCES[key].measures).slice(0, 1), filters: [] };
        assertClean(build(ctx, planned, range, fx, true), [], key);
      }
    });

    it(`${key}: custom groupings with hostile names, labels and words, in every match mode, as a column and as a filter`, () => {
      for (const field of textDims) {
        for (const match of GROUP_MATCHES) {
          for (const evil of HOSTILE) {
            const g = grouping(key, field, evil, match);
            const def = withGroupings(SOURCES[key], [g]);
            const gdim = `${GROUPING_PREFIX}${g.id}`;
            expect(def.dims[gdim], `${key}.${field} gets a grouping dimension`).toBeDefined();
            const planned: Planned = { def, dimKeys: [{ field: gdim, grain: "day" }], baseMeasures: Object.keys(def.measures).slice(0, 2), filters: [{ field: gdim, op: "in", values: [evil] }] };
            const q = build(ctx, planned, range, fx, true);
            assertClean(q, [evil, g.name, g.otherLabel, g.rules[0]!.label], key);
            // Labels and words ride along as parameters.
            const bound = JSON.stringify(q.values);
            expect(bound).toContain(JSON.stringify(g.otherLabel).slice(1, -1));
          }
        }
      }
    });
  }

  it("a grouping of another source, or of an unknown field, adds nothing", () => {
    const g = grouping("leads", "campaign", "x", "contains");
    expect(withGroupings(SOURCES.ads, [g])).toBe(SOURCES.ads);
    expect(withGroupings(SOURCES.leads, [{ ...g, field: "nope" }])).toBe(SOURCES.leads);
  });

  it("the same query always compiles to the same text, whatever the values", () => {
    const planned = (v: string): Planned => ({ def: SOURCES.leads, dimKeys: [{ field: "campaign", grain: "day" }], baseMeasures: ["leads"], filters: [{ field: "platform", op: "in", values: [v] }] });
    const a = build(ctx, planned("one"), range, fx, true).sql;
    for (const e of HOSTILE) expect(build(ctx, planned(e), range, fx, true).sql).toBe(a);
  });
});
