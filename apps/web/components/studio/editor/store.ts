import { dashboardDocSchema, mergeDocs, type DashboardDoc, type StudioWidget } from "@ashniva/shared";
import { create } from "zustand";

export type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";
const HISTORY = 100;
const GROUP_MS = 500;

interface EditorState {
  /** Which dashboard the store currently holds */
  loadedId: string | null;
  doc: DashboardDoc;
  revision: number;
  /** The draft as the server last had it, for merging someone else's changes into mine */
  base: DashboardDoc;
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
  setSave: (s: SaveState, revision?: number, base?: DashboardDoc) => void;
  /** Brings in the server's newer draft. False when the two can't be put together. */
  absorb: (theirs: DashboardDoc, revision: number) => boolean;
  say: (message: string) => void;
}

let last: { group: string; at: number } | null = null;

export const useEditor = create<EditorState>((set, get) => ({
  doc: { schemaVersion: 1, theme: { palette: "brand", surface: "cards", density: "comfortable", showLogo: true }, controls: { date: { preset: "30d", compare: "previous_period" }, items: [] }, calcs: [], groupings: [], params: [], pages: [] },
  loadedId: null,
  revision: 1,
  base: { schemaVersion: 1, theme: { palette: "brand", surface: "cards", density: "comfortable", showLogo: true }, controls: { date: { preset: "30d", compare: "previous_period" }, items: [] }, calcs: [], groupings: [], params: [], pages: [] },
  pageId: "",
  selectedId: null,
  past: [],
  future: [],
  clipboard: null,
  save: "saved",
  announce: "",
  init: (id, doc, revision) => {
    last = null;
    set({ loadedId: id, doc, base: doc, revision, pageId: doc.pages[0]!.id, selectedId: null, past: [], future: [], save: "saved" });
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
  setSave: (save, revision, base) => set({ save, ...(revision === undefined ? {} : { revision }), ...(base ? { base } : {}) }),
  absorb: (theirs, revision) => {
    const s = get();
    const parsed = dashboardDocSchema.safeParse(mergeDocs(s.base, s.doc, theirs));
    if (!parsed.success) return false;
    const merged = parsed.data;
    const unchanged = JSON.stringify(merged) === JSON.stringify(theirs);
    const pageId = merged.pages.some((p) => p.id === s.pageId) ? s.pageId : merged.pages[0]!.id;
    const selectedId = merged.pages.some((p) => p.widgets.some((w) => w.id === s.selectedId)) ? s.selectedId : null;
    last = null;
    // Undo history would take the other person's work back out, so it starts again.
    set({ doc: merged, base: theirs, revision, pageId, selectedId, past: [], future: [], save: unchanged ? "saved" : "dirty" });
    return true;
  },
  say: (announce) => set({ announce }),
}));
