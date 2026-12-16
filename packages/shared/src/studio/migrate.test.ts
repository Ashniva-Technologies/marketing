import { describe, expect, it } from "vitest";
import { dashboardDocSchema } from "./doc";
import { DOC_VERSION, DocVersionError, migrateDoc, migrateDocWith, parseDashboardDoc } from "./migrate";

const minimal = { pages: [{ id: "p1", title: "Overview", widgets: [] }] };

describe("migrateDoc", () => {
  it("leaves a current document alone, and treats a missing version as the first", () => {
    const doc = { ...minimal, schemaVersion: DOC_VERSION };
    expect(migrateDoc(doc)).toEqual(doc);
    expect(migrateDoc(minimal)).toEqual(minimal);
  });

  it("hands anything that isn't an object back for the schema to refuse", () => {
    for (const v of [null, undefined, 5, "x", [1]]) expect(migrateDoc(v)).toBe(v);
    expect(dashboardDocSchema.safeParse(migrateDoc("x")).success).toBe(false);
  });

  it("refuses a newer or nonsensical version in plain words", () => {
    expect(() => migrateDoc({ ...minimal, schemaVersion: DOC_VERSION + 1 })).toThrow(/newer version/);
    for (const v of [0, -1, 1.5, "1", null]) expect(() => migrateDoc({ ...minimal, schemaVersion: v })).toThrow(DocVersionError);
  });

  it("runs each step in order and stamps the new version (fixtures from a pretend v1 → v3)", () => {
    const steps = {
      1: (d: Record<string, unknown>) => ({ ...d, renamed: d.title, title: undefined }),
      2: (d: Record<string, unknown>) => ({ ...d, extra: `${String(d.renamed)}!` }),
    };
    const out = migrateDocWith({ schemaVersion: 1, title: "Hi" }, steps, 3) as Record<string, unknown>;
    expect(out).toMatchObject({ schemaVersion: 3, renamed: "Hi", extra: "Hi!" });
    expect(migrateDocWith({ schemaVersion: 2, renamed: "A" }, steps, 3)).toMatchObject({ schemaVersion: 3, extra: "A!" });
    expect(migrateDocWith({ schemaVersion: 3 }, steps, 3)).toEqual({ schemaVersion: 3 });
    // A gap in the steps is an error, not a silent skip.
    expect(() => migrateDocWith({ schemaVersion: 1 }, { 2: (d) => d }, 3)).toThrow(/can't be upgraded/);
  });

  it("does not change the input", () => {
    const input = { schemaVersion: 1, title: "Hi" };
    migrateDocWith(input, { 1: (d) => ({ ...d, a: 1 }) }, 2);
    expect(input).toEqual({ schemaVersion: 1, title: "Hi" });
  });
});

describe("parseDashboardDoc", () => {
  it("parses like the schema, and reports a version problem as a failed parse", () => {
    const ok = parseDashboardDoc(minimal);
    expect(ok.success).toBe(true);
    const newer = parseDashboardDoc({ ...minimal, schemaVersion: 99 });
    expect(newer.success).toBe(false);
    if (!newer.success) {
      expect(newer.error.issues[0]!.path).toEqual(["schemaVersion"]);
      expect(newer.error.issues[0]!.message).toMatch(/newer version/);
    }
    expect(parseDashboardDoc({ pages: [] }).success).toBe(false);
  });
});
