"use client";

import { PLATFORM_INFO, STUDIO_SOURCES, type StudioResult, type StudioWidget } from "@ashniva/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { createContext, Fragment, useContext, useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { summaryOf, WidgetView } from "./widget-view";
import { WidgetMenu } from "./widget-menu";
import { ignoredText, useReportMeta, useWidgetTools, type QueryWidget } from "./widget-tools";

/** Where a widget's numbers come from: saved dashboard (viewer) or the unsaved query (editor). */
export type DataHook = (widget: Extract<StudioWidget, { query: unknown }>, page: number, path?: string[]) => UseQueryResult<StudioResult>;
/** Clicking a value filters the other charts by it. Absent where the viewer can't filter (clients, links, the editor). */
/** Lets a button on the dashboard go to another page. */
export const PageNavContext = createContext<((pageId: string) => void) | null>(null);
export const CrossFilterContext = createContext<((field: string, value: string) => void) | null>(null);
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

function DataBody({ widget, q, page, onPage, onPick }: { widget: QueryWidget; q: UseQueryResult<StudioResult>; page: number; onPage: (p: number) => void; onPick?: (value: string) => void }) {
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
      <WidgetView widget={widget} result={r} page={page} onPage={onPage} onPick={onPick} />
      {r.ignoredControls.length > 0 && <span className="sr-only">{ignoredText(r.ignoredControls)}</span>}
    </div>
  );
}

/** A widget that shows data: title row with its menu, the numbers, and a report of when they were worked out. */
function QueryFrame({ widget, flat, children }: { widget: QueryWidget; flat?: boolean; children?: React.ReactNode }) {
  const useData = useContext(DataContext)!;
  const [page, setPage] = useState(0);
  const [path, setPath] = useState<string[]>([]);
  const q = useData(widget, page, path);
  const cross = useContext(CrossFilterContext);
  // Which field a click on the chart is about, at the level the viewer has reached.
  const drill = widget.options?.drill ?? [];
  const field = path.length ? drill[path.length - 1] : widget.query.dims[0]?.field;
  const clickable = !!field && (field.startsWith("grp:") || STUDIO_SOURCES[widget.query.source].dims[field]?.type !== "date");
  const canDrill = clickable && path.length < drill.length;
  const onPick = !clickable || (!canDrill && !cross) ? undefined : (value: string) => {
    if (canDrill) {
      setPath([...path, value]);
      setPage(0);
    } else cross!(field!, value);
  };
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
      {path.length > 0 && (
        <button type="button" data-no-export className="w-fit text-[11px] font-medium text-muted-foreground hover:underline" onClick={() => { setPath(path.slice(0, -1)); setPage(0); }}>
          ← Back from {PLATFORM_INFO[path.at(-1) as keyof typeof PLATFORM_INFO]?.name ?? path.at(-1)}
        </button>
      )}
      <div className="min-h-0 flex-1"><DataBody widget={widget} q={q} page={page} onPage={setPage} onPick={onPick} /></div>
      {children}
    </div>
  );
}

function ButtonWidget({ display }: { display: { label: string; url: string; pageId: string } }) {
  const goTo = useContext(PageNavContext);
  const cls = "inline-flex size-full items-center justify-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90";
  if (display.pageId) return <button type="button" className={cls} onClick={() => goTo?.(display.pageId)}>{display.label}</button>;
  return /^https:\/\//.test(display.url) ? <a className={cls} href={display.url} target="_blank" rel="noopener noreferrer">{display.label}</a> : <span className={cn(cls, "opacity-60")}>{display.label}</span>;
}

/** Another site in a sandboxed frame. Our own address is refused: inside a frame it would run with the reader's sign-in. */
function EmbedWidget({ url, title }: { url: string; title: string }) {
  let safe = false;
  try {
    const u = new URL(url);
    safe = u.protocol === "https:" && (typeof window === "undefined" || u.origin !== window.location.origin);
  } catch {
    safe = false;
  }
  if (!safe) return <div className="flex size-full items-center justify-center text-sm text-muted-foreground">Add a link starting with https://</div>;
  return <iframe src={url} title={title} className="size-full rounded-lg border-0" loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-forms" />;
}

/** One widget: the card, its title and its body. Layout and selection are the caller's business. */
export function WidgetFrame({ widget, flat, children }: { widget: StudioWidget; flat?: boolean; children?: React.ReactNode }) {
  if (hasQuery(widget)) return <QueryFrame widget={widget} flat={flat}>{children}</QueryFrame>;
  if (widget.type === "shape") {
    const { shape, color, fill } = widget.display;
    if (shape === "line") return <div className="flex h-full items-center"><div className="h-0.5 w-full" style={{ background: color }} /></div>;
    return <div aria-hidden className={cn("size-full border-2", shape === "circle" ? "rounded-full" : "rounded-xl")} style={{ borderColor: color, background: fill ? `${color}22` : undefined }} />;
  }
  if (widget.type === "button") return <ButtonWidget display={widget.display} />;
  if (widget.type === "divider") return <div className="flex h-full items-center"><hr className="w-full border-border" /></div>;
  return (
    <div className={cn("flex h-full min-h-0 flex-col gap-2 rounded-xl p-4", flat ? "" : "border bg-card")}>
      {widget.title && <h3 title={widget.title} className="line-clamp-2 text-xs font-semibold text-muted-foreground">{widget.title}</h3>}
      <div className="min-h-0 flex-1">
        {widget.type === "text" ? <Markdown text={widget.display.markdown || "Double-click to write something…"} />
        : widget.type === "embed" ? <EmbedWidget url={widget.display.url} title={widget.title ?? "Embedded content"} />
        : widget.type === "image" ? (/^https:\/\//.test(widget.display.url) ? // eslint-disable-next-line @next/next/no-img-element
          <img src={widget.display.url} alt={widget.display.alt} className="size-full object-contain" /> : <div className="flex size-full items-center justify-center text-sm text-muted-foreground">Add an image link</div>)
        : null}
      </div>
      {children}
    </div>
  );
}
