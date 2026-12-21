import { SIMPLE_CONTROLS, REPORT_PRESETS, type ReportPreset } from "@ashniva/shared";
import type { Controls } from "@/lib/studio-queries";
import type { ViewerState } from "./viewer";

/** The viewer's range and filters as query-string parameters, so a link or a reload shows the same view. */
// The four named filters keep their names in the URL; anything else (field filters, sliders, clicks on charts) is prefixed "f.".
const NAMED: readonly string[] = SIMPLE_CONTROLS;
const PREFIX = "f.";

export function readViewerState(search: string, fallbackPreset: ReportPreset): ViewerState {
  const p = new URLSearchParams(search);
  const preset = p.get("range");
  const controls: Controls = {};
  for (const key of new Set(p.keys())) {
    const name = NAMED.includes(key) ? key : key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null;
    if (!name) continue;
    const v = p.getAll(key).filter(Boolean).slice(0, 50);
    if (v.length) controls[name] = v;
  }
  return { preset: (REPORT_PRESETS as readonly string[]).includes(preset ?? "") ? (preset as ReportPreset) : fallbackPreset, controls };
}

/** Writes the state into `search`, leaving every other parameter alone and omitting what is the default. */
export function writeViewerState(search: string, state: ViewerState, defaultPreset: ReportPreset): string {
  const p = new URLSearchParams(search);
  p.delete("range");
  for (const key of [...p.keys()]) if (NAMED.includes(key) || key.startsWith(PREFIX)) p.delete(key);
  if (state.preset !== defaultPreset) p.set("range", state.preset);
  for (const [name, values] of Object.entries(state.controls)) for (const v of values) p.append(NAMED.includes(name) ? name : `${PREFIX}${name}`, v);
  const out = p.toString();
  return out ? `?${out}` : "";
}
