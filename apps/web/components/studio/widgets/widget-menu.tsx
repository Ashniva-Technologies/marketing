"use client";

import type { StudioResult } from "@ashniva/shared";
import { FileSpreadsheet, ImageIcon, MoreHorizontal, Pencil, Table2 } from "lucide-react";
import Link from "next/link";
import { useState, type RefObject } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { formatValue } from "../format";
import { useWidgetTools } from "./widget-tools";

/** Every row of a widget's result as a plain table, the accessible alternative to a chart. */
export function ResultTable({ result, className }: { result: StudioResult; className?: string }) {
  return (
    <div className={cn("max-h-[60svh] overflow-auto", className)}>
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
          <tr>{result.columns.map((c) => <th key={c.key} scope="col" className={cn("whitespace-nowrap border-b px-2 py-1.5 font-semibold", c.kind === "metric" && "text-right")}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {result.rows.map((r, ri) => (
            <tr key={ri} className="border-b last:border-0">
              {r.map((v, ci) => {
                const c = result.columns[ci]!;
                return <td key={c.key} className={cn("px-2 py-1.5", c.kind === "metric" ? "tabular text-right" : "font-medium")}>{formatValue(v, c.format, result.currency)}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Options for one data widget: its rows as a table, CSV, a PNG of the card, and (for editors) the editor. */
export function WidgetMenu({ widgetId, title, result, frameRef }: { widgetId: string; title: string; result: StudioResult; frameRef: RefObject<HTMLElement | null> }) {
  const tools = useWidgetTools();
  const [table, setTable] = useState(false);
  const csv = tools.csvUrl?.(widgetId);
  const edit = tools.editHref?.(widgetId);

  async function png() {
    const node = frameRef.current;
    if (!node) return;
    try {
      const { domToPng } = await import("modern-screenshot");
      const url = await domToPng(node, { scale: 2, backgroundColor: getComputedStyle(document.body).backgroundColor, filter: (n) => !(n instanceof HTMLElement && n.dataset.noExport !== undefined) });
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title.replace(/[^\w.-]+/g, "_") || "widget"}.png`;
      a.click();
    } catch {
      toast.error("Couldn't make the image. Try again.");
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" data-no-export aria-label={`Options for ${title}`} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <MoreHorizontal className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setTable(true)}><Table2 /> View as table</DropdownMenuItem>
          {csv && <DropdownMenuItem asChild><a href={csv} download><FileSpreadsheet /> Download CSV</a></DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => void png()}><ImageIcon /> Download PNG</DropdownMenuItem>
          {edit && <DropdownMenuItem asChild><Link href={edit}><Pencil /> Edit widget</Link></DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={table} onOpenChange={setTable}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{result.range.from} to {result.range.to}{result.truncated ? " · top results only" : ""}</DialogDescription>
          </DialogHeader>
          <ResultTable result={result} />
        </DialogContent>
      </Dialog>
    </>
  );
}
