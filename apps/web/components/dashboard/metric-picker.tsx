"use client";

import { MAX_CARDS, MAX_GRAPH, metricInfo, platformCatalog, type LayoutScope, type OverviewLayout, type OverviewMetricKey } from "@ashniva/shared";
import { ChevronDown, GripVertical, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { Reorder } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * "Modify metrics": pick the cards the Overview shows, in the names and groups of the platform
 * chosen on the page. The right column is what is on the page now; drag to reorder, × to remove.
 */
export function MetricPicker({
  scope,
  platformName,
  layout,
  saving,
  onSave,
}: {
  scope: LayoutScope;
  platformName: string | null;
  layout: OverviewLayout;
  saving: boolean;
  /** `null` goes back to the default set. */
  onSave: (next: { cards: OverviewMetricKey[]; graph: OverviewMetricKey[] } | null) => Promise<unknown>;
}) {
  const catalog = platformCatalog(scope);
  const [open, setOpen] = useState(false);
  const [cards, setCards] = useState<OverviewMetricKey[]>(layout.cards);
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());

  // Every time the panel opens it starts from what is saved.
  useEffect(() => {
    if (open) {
      setCards(layout.cards);
      setQuery("");
    }
  }, [open, layout.cards]);

  const q = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const recommended = { id: "recommended", title: "Recommended columns", metrics: catalog.recommended.map((k) => metricInfo(scope, k)) };
    return [recommended, ...catalog.groups]
      .map((g) => ({ ...g, metrics: q ? g.metrics.filter((m) => m.label.toLowerCase().includes(q) || m.hint.toLowerCase().includes(q)) : g.metrics }))
      .filter((g) => g.metrics.length > 0);
  }, [catalog, scope, q]);

  const toggle = (k: OverviewMetricKey) =>
    setCards((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : cur.length >= MAX_CARDS ? cur : [...cur, k]));

  const apply = async () => {
    if (cards.length === 0) return;
    // Graph lines must still be cards; keep those that survive, else the platform's default pair.
    const graph = layout.graph.filter((k) => cards.includes(k));
    const next = graph.length ? graph : cards.slice(0, 2);
    try {
      await onSave({ cards, graph: next.slice(0, MAX_GRAPH) });
      setOpen(false);
      toast.success("Metrics saved");
    } catch (e) {
      toastError(e);
    }
  };

  const reset = async () => {
    try {
      await onSave(null);
      setOpen(false);
      toast.success("Back to the default metrics");
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <SlidersHorizontal className="size-3.5" />
          {catalog.pickerTitle}
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full gap-0 sm:max-w-3xl" aria-describedby="metric-picker-desc">
        <SheetHeader className="border-b pb-4">
          <SheetTitle>{catalog.pickerTitle}</SheetTitle>
          <SheetDescription id="metric-picker-desc">
            {platformName ? `Choose the ${platformName} metrics that appear as cards on your Overview.` : "Choose the metrics that appear as cards on your Overview."}
          </SheetDescription>
        </SheetHeader>

        <div className="grid min-h-0 flex-1 gap-0 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <div className="flex min-h-0 flex-col border-b sm:border-r sm:border-b-0">
            <div className="p-4 pb-2">
              <label className="relative block">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search metrics"
                  aria-label="Search metrics"
                  className="h-9 w-full rounded-lg border bg-background pr-3 pl-9 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/45"
                />
              </label>
            </div>
            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-4">
              {groups.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No metric matches “{query}”.</p>}
              {groups.map((g) => {
                const shut = !q && closed.has(g.id);
                return (
                  <section key={g.id}>
                    <button
                      type="button"
                      aria-expanded={!shut}
                      onClick={() => setClosed((cur) => { const n = new Set(cur); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-[0.8125rem] font-bold text-foreground hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none"
                    >
                      {g.title}
                      <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", shut && "-rotate-90")} />
                    </button>
                    {!shut && (
                      <ul className="pb-1">
                        {g.metrics.map((m) => {
                          const on = cards.includes(m.key);
                          const id = `mp-${g.id}-${m.key}`;
                          return (
                            <li key={m.key}>
                              <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/50">
                                <Checkbox id={id} checked={on} onCheckedChange={() => toggle(m.key)} className="mt-0.5" />
                                <span className="min-w-0 text-sm">
                                  <span className="font-medium text-foreground">{m.label}</span>
                                  {m.note && <span className="mt-0.5 block text-xs text-muted-foreground">{m.note}</span>}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          </div>

          <div className="flex min-h-0 flex-col">
            <div className="p-4 pb-2">
              <div className="text-[0.8125rem] font-bold text-foreground">Your columns</div>
              <p className="text-xs text-muted-foreground">Drag and drop to reorder. Up to {MAX_CARDS}.</p>
            </div>
            <Reorder.Group axis="y" values={cards} onReorder={setCards} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 pb-4">
              {cards.map((k) => (
                <Reorder.Item key={k} value={k} className="flex cursor-grab items-center gap-2 rounded-lg border bg-card px-2 py-2 text-sm shadow-soft-1 active:cursor-grabbing">
                  <GripVertical className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-medium">{metricInfo(scope, k).label}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${metricInfo(scope, k).label}`}
                    onClick={() => toggle(k)}
                    className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none"
                  >
                    <X className="size-3.5" />
                  </button>
                </Reorder.Item>
              ))}
              {cards.length === 0 && <li className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">Pick at least one metric.</li>}
            </Reorder.Group>
          </div>
        </div>

        <SheetFooter className="flex-row items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={reset} disabled={saving || !layout.custom} className="gap-1.5 text-muted-foreground">
            <RotateCcw className="size-3.5" />
            Reset to default
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={apply} disabled={saving || cards.length === 0}>
              Apply
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
