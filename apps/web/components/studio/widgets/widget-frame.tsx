"use client";

import type { StudioResult, StudioWidget } from "@ashniva/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { createContext, Fragment, useContext, useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { summaryOf, WidgetView } from "./widget-view";
import { WidgetMenu } from "./widget-menu";
import { ignoredText, useReportMeta, useWidgetTools, type QueryWidget } from "./widget-tools";

/** Where a widget's numbers come from: saved dashboard (viewer) or the unsaved query (editor). */
export type DataHook = (widget: Extract<StudioWidget, { query: unknown }>, page: number) => UseQueryResult<StudioResult>;
export const DataContext = createContext<DataHook | null>(null);

const hasQuery = (w: StudioWidget): w is Extract<StudioWidget, { query: unknown }> => "query" in w;

/** **bold**, # headings and - lists; nothing else, and never HTML. */
function Markdown({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>));
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {lines.map((l, i) =>
        l.startsWith("# ") ? <h3 key={i} className="text-base font-bold">{inline(l.slice(2))}</h3>
        : l.startsWith("- ") ? <p key={i} className="flex gap-2"><span aria-hidden>•</span><span>{inline(l.slice(2))}</span></p>
        : l.trim() === "" ? <div key={i} className="h-1.5" />
        : <p key={i}>{inline(l)}</p>,
      )}
    </div>
  );
}

function DataBody({ widget, q, page, onPage }: { widget: QueryWidget; q: UseQueryResult<StudioResult>; page: number; onPage: (p: number) => void }) {
  if (q.isPending) return <Skeleton className="h-full min-h-16 w-full rounded-lg" />;
  if (q.isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
        <p>{q.error.message}</p>
        <button className="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted" onClick={() => q.refetch()}>Try again</button>
      </div>
    );
  }
  const r = q.data;
  const empty = r.rows.length === 0 || (widget.type === "scorecard" && r.rows[0]?.every((v) => v == null));
  if (empty) return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">No data for this range</div>;
  return (
    <div className={cn("h-full min-h-0 transition-opacity", q.isPlaceholderData && "opacity-60")} role="figure" aria-label={`${widget.title ?? "Widget"}. ${summaryOf(widget, r)}`}>
      <WidgetView widget={widget} result={r} page={page} onPage={onPage} />
      {r.ignoredControls.length > 0 && <span className="sr-only">{ignoredText(r.ignoredControls)}</span>}
    </div>
  );
}

/** A widget that shows data: title row with its menu, the numbers, and a report of when they were worked out. */
function QueryFrame({ widget, flat, children }: { widget: QueryWidget; flat?: boolean; children?: React.ReactNode }) {
  const useData = useContext(DataContext)!;
  const [page, setPage] = useState(0);
  const q = useData(widget, page);
  const meta = useReportMeta();
  const tools = useWidgetTools();
  const frame = useRef<HTMLDivElement>(null);
  const asOf = q.data?.asOf;
  const fx = q.data?.fx ?? null;
  useEffect(() => {
    if (asOf) meta?.set(widget.id, { asOf, fx });
  }, [asOf, fx, meta, widget.id]);
  const ignored = q.data?.ignoredControls ?? [];
  return (
    <div ref={frame} className={cn("flex h-full min-h-0 flex-col gap-2 rounded-xl p-4", flat ? "" : "border bg-card")}>
      <div className="flex min-h-5 items-center gap-1.5">
        {widget.title && <h3 title={widget.title} className="line-clamp-2 min-w-0 flex-1 text-xs font-semibold text-muted-foreground">{widget.title}</h3>}
        {!widget.title && <span className="flex-1" />}
        {ignored.length > 0 && (
          <span data-no-export title={ignoredText(ignored)} className="text-muted-foreground" role="img" aria-label={ignoredText(ignored)}>
            <Info className="size-3.5" />
          </span>
        )}
        {q.data && !flat && tools.menu && <WidgetMenu widgetId={widget.id} title={widget.title ?? "Widget"} result={q.data} frameRef={frame} />}
      </div>
      <div className="min-h-0 flex-1"><DataBody widget={widget} q={q} page={page} onPage={setPage} /></div>
      {children}
    </div>
  );
}

/** One widget: the card, its title and its body. Layout and selection are the caller's business. */
export function WidgetFrame({ widget, flat, children }: { widget: StudioWidget; flat?: boolean; children?: React.ReactNode }) {
  if (hasQuery(widget)) return <QueryFrame widget={widget} flat={flat}>{children}</QueryFrame>;
  if (widget.type === "divider") return <div className="flex h-full items-center"><hr className="w-full border-border" /></div>;
  return (
    <div className={cn("flex h-full min-h-0 flex-col gap-2 rounded-xl p-4", flat ? "" : "border bg-card")}>
      {widget.title && <h3 title={widget.title} className="line-clamp-2 text-xs font-semibold text-muted-foreground">{widget.title}</h3>}
      <div className="min-h-0 flex-1">
        {widget.type === "text" ? <Markdown text={widget.display.markdown || "Double-click to write something…"} />
        : widget.type === "image" ? (/^https:\/\//.test(widget.display.url) ? // eslint-disable-next-line @next/next/no-img-element
          <img src={widget.display.url} alt={widget.display.alt} className="size-full object-contain" /> : <div className="flex size-full items-center justify-center text-sm text-muted-foreground">Add an image link</div>)
        : null}
      </div>
      {children}
    </div>
  );
}
