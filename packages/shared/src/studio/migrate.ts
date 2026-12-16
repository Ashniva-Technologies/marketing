/**
 * Dashboards are stored as JSON with a `schemaVersion`. When the shape changes, add a step to STEPS (version n → n+1)
 * and raise DOC_VERSION; every stored document is run through here before it is parsed, so old drafts and published
 * versions keep opening. A document saved by a newer app than this one is refused with a clear message instead of
 * being half understood.
 */
import { z } from "zod";
import { dashboardDocSchema } from "./doc";

export const DOC_VERSION = 1;

type Step = (doc: Record<string, unknown>) => Record<string, unknown>;
/** STEPS[n] upgrades a version-n document to version n + 1. Nothing yet: version 1 is the first. */
const STEPS: Record<number, Step> = {};

export class DocVersionError extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Upgrades a stored document to `current`. Anything that isn't an object is returned for the schema to refuse. */
export function migrateDocWith(raw: unknown, steps: Record<number, Step>, current: number): unknown {
  if (!isObject(raw)) return raw;
  const v = raw.schemaVersion === undefined ? 1 : raw.schemaVersion;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new DocVersionError("This dashboard has an unknown version.");
  if (v > current) throw new DocVersionError("This dashboard was saved by a newer version of the app. Reload the page and try again.");
  let doc = raw;
  for (let n = v; n < current; n++) {
    const step = steps[n];
    if (!step) throw new DocVersionError(`This dashboard (version ${v}) can't be upgraded.`);
    doc = { ...step(doc), schemaVersion: n + 1 };
  }
  return doc;
}

export const migrateDoc = (raw: unknown) => migrateDocWith(raw, STEPS, DOC_VERSION);

/** `dashboardDocSchema.safeParse` after migrating. A version problem comes back as an ordinary failed parse. */
export function parseDashboardDoc(raw: unknown) {
  try {
    return dashboardDocSchema.safeParse(migrateDoc(raw));
  } catch (err) {
    if (!(err instanceof DocVersionError)) throw err;
    return { success: false as const, error: new z.ZodError([{ code: "custom", path: ["schemaVersion"], message: err.message, input: raw }]) };
  }
}
