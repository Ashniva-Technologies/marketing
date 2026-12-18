"use client";

import { ChevronLeft, ChevronRight, Copy, EyeOff, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { newId } from "../templates";
import { deletePage, duplicatePage, movePage, setPageHidePdf } from "./pages";
import { useEditor } from "./store";

/** Pages along the top of the canvas: click to open, double-click to rename, the menu reorders, copies, hides from PDF or deletes. */
export function PageTabs() {
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.pageId);
  const [editing, setEditing] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) ref.current?.select(); }, [editing]);
  const st = () => useEditor.getState();
  const rename = (id: string, title: string) => st().commit({ ...doc, pages: doc.pages.map((p) => (p.id === id ? { ...p, title: title.trim().slice(0, 40) || p.title } : p)) }, `page:${id}`);

  return (
    <div role="tablist" aria-label="Pages" className="flex flex-wrap items-center gap-1 border-b">
      {doc.pages.map((p, i) => (
        <div key={p.id} className={cn("group flex items-center border-b-2", p.id === pageId ? "border-primary" : "border-transparent")}>
          {editing === p.id ? (
            <Input ref={ref} defaultValue={p.title} aria-label="Page name" className="h-7 w-32" onBlur={(e) => { rename(p.id, e.target.value); setEditing(null); }} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          ) : (
            <button role="tab" aria-selected={p.id === pageId} onClick={() => st().setPage(p.id)} onDoubleClick={() => setEditing(p.id)} className="flex items-center gap-1 px-3 py-2 text-sm font-medium" title="Double-click to rename">
              {p.title}
              {p.hidePdf && <EyeOff className="size-3 text-muted-foreground" aria-label="Hidden from PDF" />}
            </button>
          )}
          {p.id === pageId && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-6" aria-label={`Page options for ${p.title}`}><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => setEditing(p.id)}>Rename</DropdownMenuItem>
                <DropdownMenuItem disabled={i === 0} onSelect={() => { st().commit(movePage(doc, p.id, -1)); st().say(`${p.title} moved to position ${i}`); }}><ChevronLeft /> Move left</DropdownMenuItem>
                <DropdownMenuItem disabled={i === doc.pages.length - 1} onSelect={() => { st().commit(movePage(doc, p.id, 1)); st().say(`${p.title} moved to position ${i + 2}`); }}><ChevronRight /> Move right</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { const r = duplicatePage(doc, p.id); if (r.pageId) { st().commit(r.doc); st().setPage(r.pageId); } else toast.error("A dashboard can have 10 pages."); }}><Copy /> Duplicate</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => st().commit(setPageHidePdf(doc, p.id, !p.hidePdf))}><EyeOff /> {p.hidePdf ? "Show in PDF" : "Hide from PDF"}</DropdownMenuItem>
                {doc.pages.length > 1 && (
                  <DropdownMenuItem className="text-destructive" onSelect={() => { st().commit(deletePage(doc, p.id)); toast(`Page "${p.title}" deleted`, { action: { label: "Undo", onClick: () => st().undo() } }); }}><Trash2 /> Delete</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      ))}
      {doc.pages.length < 10 && (
        <button aria-label="Add page" className="ml-1 rounded p-1.5 text-muted-foreground hover:bg-muted" onClick={() => { const id = newId("p"); st().commit({ ...doc, pages: [...doc.pages, { id, title: `Page ${doc.pages.length + 1}`, widgets: [] }] }); st().setPage(id); }}><Plus className="size-4" /></button>
      )}
    </div>
  );
}
