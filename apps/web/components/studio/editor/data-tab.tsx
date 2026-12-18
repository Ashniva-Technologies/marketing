"use client";

import type { StudioCatalogDTO, StudioSourceKey, StudioWidget } from "@ashniva/shared";
import { GripVertical } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { addWidget, nextFreeY, updateWidget } from "./model";
import { widgetFromField } from "./pages";
import { useEditor } from "./store";

type Field = { kind: "measure" | "dim"; key: string };

/** Puts a field on the canvas: into the selected widget when it fits, otherwise as a new widget. Used by click, Enter and drop. */
export function placeField(source: StudioSourceKey, field: Field) {
  const s = useEditor.getState();
  const page = s.doc.pages.find((p) => p.id === s.pageId)!;
  const selected = page.widgets.find((w) => w.id === s.selectedId) ?? null;
  const { widget, added } = widgetFromField(source, field, nextFreeY(page), selected);
  if (added && selected) {
    s.commit(updateWidget(s.doc, s.pageId, selected.id, () => widget as StudioWidget));
    s.say(`${field.key} added to the selected widget`);
  } else {
    s.commit(addWidget(s.doc, s.pageId, widget));
    s.select(widget.id);
    s.say(`${widget.type === "scorecard" ? "Scorecard" : "Chart"} added`);
  }
}

/** The Data tab: sources with their fields. Click a field, or drag it onto the canvas. Sources that aren't set up are greyed with the reason. */
export function DataTab({ catalog }: { catalog: StudioCatalogDTO | undefined }) {
  const [open, setOpen] = useState<StudioSourceKey | null>(null);
  if (!catalog) return <p className="p-2 text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-2">
      <p className="px-1 text-xs text-muted-foreground">Click a field to add it, or drag it onto the canvas. With a widget selected, the field is added to it.</p>
      {catalog.sources.map((src) => {
        const isOpen = open === src.key && src.available;
        return (
          <section key={src.key} className={cn("rounded-lg border", !src.available && "opacity-60")}>
            <button type="button" disabled={!src.available} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : src.key)} className="flex w-full flex-col items-start px-2.5 py-2 text-left disabled:cursor-not-allowed">
              <span className="text-sm font-semibold">{src.label}</span>
              <span className="text-xs text-muted-foreground">{src.available ? src.description : (src.reason ?? "Not available here.")}</span>
            </button>
            {isOpen && (
              <div className="space-y-2 border-t p-2">
                <FieldGroup title="Numbers" source={src.key} kind="measure" items={Object.entries(src.measures).map(([key, m]) => ({ key, label: m.label }))} />
                <FieldGroup title="Group by" source={src.key} kind="dim" items={Object.entries(src.dims).map(([key, d]) => ({ key, label: d.label }))} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function FieldGroup({ title, source, kind, items }: { title: string; source: StudioSourceKey; kind: Field["kind"]; items: { key: string; label: string }[] }) {
  return (
    <div>
      <h3 className="mb-1 px-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <div className="flex flex-wrap gap-1">
        {items.map((f) => (
          <button
            key={f.key}
            type="button"
            draggable
            onDragStart={(e) => { e.dataTransfer.setData("application/x-studio-field", JSON.stringify({ source, kind, key: f.key })); e.dataTransfer.effectAllowed = "copy"; }}
            onClick={() => placeField(source, { kind, key: f.key })}
            className={cn("inline-flex items-center gap-0.5 rounded-md border px-1.5 py-1 text-xs hover:border-primary/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50", kind === "measure" ? "bg-primary/10 font-medium" : "bg-muted")}
          >
            <GripVertical className="size-3 text-muted-foreground" aria-hidden />
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}
