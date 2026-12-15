import type { DashboardDoc, StudioWidget } from "@ashniva/shared";
import { create } from "zustand";

export type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";
const HISTORY = 100;
const GROUP_MS = 500;

interface EditorState {
  /** Which dashboard the store currently holds */
  loadedId: string | null;
  doc: DashboardDoc;
  revision: number;
  pageId: string;
  selectedId: string | null;
  past: DashboardDoc[];
  future: DashboardDoc[];
  clipboard: StudioWidget | null;
  save: SaveState;
  announce: string;
  init: (id: string, doc: DashboardDoc, revision: number) => void;
  /** Records a change. Edits with the same `group` within half a second share one undo step (typing). */
  commit: (next: DashboardDoc, group?: string) => void;
  undo: () => void;
  redo: () => void;
  setPage: (id: string) => void;
  select: (id: string | null) => void;
  copy: (w: StudioWidget | null) => void;
  setSave: (s: SaveState, revision?: number) => void;
  say: (message: string) => void;
}

let last: { group: string; at: number } | null = null;

export const useEditor = create<EditorState>((set, get) => ({
  doc: { schemaVersion: 1, theme: { palette: "brand", surface: "cards", density: "comfortable", showLogo: true }, controls: { date: { preset: "30d", compare: "previous_period" }, items: [] }, calcs: [], groupings: [], pages: [] },
  loadedId: null,
  revision: 1,
  pageId: "",
  selectedId: null,
  past: [],
  future: [],
  clipboard: null,
  save: "saved",
  announce: "",
  init: (id, doc, revision) => {
    last = null;
    set({ loadedId: id, doc, revision, pageId: doc.pages[0]!.id, selectedId: null, past: [], future: [], save: "saved" });
  },
  commit: (next, group) => {
    const s = get();
    if (next === s.doc) return;
    const now = Date.now();
    const joins = group && last && last.group === group && now - last.at < GROUP_MS;
    last = group ? { group, at: now } : null;
    const pageId = next.pages.some((p) => p.id === s.pageId) ? s.pageId : next.pages[0]!.id;
    set({ doc: next, pageId, past: joins ? s.past : [...s.past, s.doc].slice(-HISTORY), future: [], save: "dirty" });
  },
  undo: () => {
    const { past, doc, future } = get();
    if (!past.length) return;
    last = null;
    const prev = past[past.length - 1]!;
    set((s) => ({ doc: prev, past: past.slice(0, -1), future: [doc, ...future], save: "dirty", pageId: prev.pages.some((p) => p.id === s.pageId) ? s.pageId : prev.pages[0]!.id }));
  },
  redo: () => {
    const { past, doc, future } = get();
    if (!future.length) return;
    last = null;
    const next = future[0]!;
    set((s) => ({ doc: next, past: [...past, doc], future: future.slice(1), save: "dirty", pageId: next.pages.some((p) => p.id === s.pageId) ? s.pageId : next.pages[0]!.id }));
  },
  setPage: (id) => set({ pageId: id, selectedId: null }),
  select: (id) => set({ selectedId: id }),
  copy: (w) => set({ clipboard: w }),
  setSave: (save, revision) => set(revision === undefined ? { save } : { save, revision }),
  say: (announce) => set({ announce }),
}));
