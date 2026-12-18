"use client";

import type { StudioWidget } from "@ashniva/shared";
import { useEffect } from "react";
import { toast } from "sonner";
import { addWidget, cloneWidget, nextFreeY, nudge, removeWidget, updateWidget } from "./model";
import { useEditor } from "./store";

/** Keyboard control of the canvas. Ignored while typing in a field. */
export function useShortcuts(openHelp: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable)) return;
      const s = useEditor.getState();
      const page = s.doc.pages.find((p) => p.id === s.pageId)!;
      const sel = page.widgets.find((w) => w.id === s.selectedId);
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); s.redo(); return; }
      if (e.key === "Escape") { s.select(null); return; }
      if (e.key === "?" && !mod) { e.preventDefault(); openHelp(); return; }
      // Paste works with or without a selection, and on any page.
      if (mod && e.key.toLowerCase() === "v" && s.clipboard) { e.preventDefault(); const c = cloneWidget(s.clipboard, nextFreeY(page)); s.commit(addWidget(s.doc, s.pageId, c)); s.select(c.id); s.say("Widget pasted"); return; }
      if (!sel) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); s.commit(removeWidget(s.doc, s.pageId, sel.id)); s.select(null); s.say("Widget deleted. Press Control Z to undo."); toast("Widget deleted", { action: { label: "Undo", onClick: () => useEditor.getState().undo() } }); return; }
      if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); const c = cloneWidget(sel, nextFreeY(page)); s.commit(addWidget(s.doc, s.pageId, c)); s.select(c.id); s.say("Widget duplicated"); return; }
      if (mod && e.key.toLowerCase() === "c") { s.copy(sel); s.say("Widget copied"); return; }
      const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const step = d[e.key];
      if (step && (!(t instanceof Element) || t === document.body || t.closest("[data-widget]") || t.closest("[data-canvas]"))) {
        e.preventDefault();
        const layout = nudge(sel, step[0], step[1], e.shiftKey);
        s.commit(updateWidget(s.doc, s.pageId, sel.id, (w) => ({ ...w, layout }) as StudioWidget));
        s.say(`${e.shiftKey ? "Resized" : "Moved"} to column ${layout.x + 1}, row ${layout.y + 1}, ${layout.w} wide, ${layout.h} tall`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

