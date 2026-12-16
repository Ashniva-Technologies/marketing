import { CONTROL_KINDS, REPORT_PRESETS, type ReportPreset } from "@ashniva/shared";
import type { Controls } from "@/lib/studio-queries";
import type { ViewerState } from "./viewer";

/** The viewer's range and filters as query-string parameters, so a link or a reload shows the same view. */
const KINDS: readonly string[] = CONTROL_KINDS;

export function readViewerState(search: string, fallbackPreset: ReportPreset): ViewerState {
  const p = new URLSearchParams(search);
  const preset = p.get("range");
  const controls: Controls = {};
  for (const kind of KINDS) {
    const v = p.getAll(kind).filter(Boolean).slice(0, 50);
    if (v.length) controls[kind] = v;
  }
  return { preset: (REPORT_PRESETS as readonly string[]).includes(preset ?? "") ? (preset as ReportPreset) : fallbackPreset, controls };
}

/** Writes the state into `search`, leaving every other parameter alone and omitting what is the default. */
export function writeViewerState(search: string, state: ViewerState, defaultPreset: ReportPreset): string {
  const p = new URLSearchParams(search);
  p.delete("range");
  for (const kind of KINDS) p.delete(kind);
  if (state.preset !== defaultPreset) p.set("range", state.preset);
  for (const [kind, values] of Object.entries(state.controls)) if (KINDS.includes(kind)) for (const v of values) p.append(kind, v);
  const out = p.toString();
  return out ? `?${out}` : "";
}
