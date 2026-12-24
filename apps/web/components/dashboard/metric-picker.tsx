"use client";

import { cardLabel, dynamicKey, MAX_CARDS, MAX_GRAPH, metricInfo, platformCatalog, type LayoutScope, type OverviewCatalogExtras, type OverviewLayout } from "@ashniva/shared";
import { ChevronDown, GripVertical, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { Reorder } from "motion/react";
import { useMemo, useState } from "react";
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
  catalog: extras,
  saving,
  onSave,
}: {
  scope: LayoutScope;
  platformName: string | null;
  layout: OverviewLayout;
  /** Conversion actions and categories (Google). */
  catalog?: OverviewCatalogExtras | null;
  saving: boolean;
  /** `null` goes back to the default set. */
  onSave: (next: { cards: string[]; graph: string[] } | null) => Promise<unknown>;
}) {
  const catalog = platformCatalog(scope);
  const [open, setOpen] = useState(false);
  const [cards, setCards] = useState<string[]>(layout.cards);
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());

  // Every time the panel opens it starts from what is saved.
  const [shown, setShown] = useState({ open, saved: layout.cards });
  if (shown.open !== open || shown.saved !== layout.cards) {
    setShown({ open, saved: layout.cards });
    if (open) {
      setCards(layout.cards);
      setQuery("");
    }
  }

  const q = query.trim().toLowerCase();
  type Item = { key: string; label: string; hint?: string; note?: string };
  type Sub = { id: string; title: string; items: Item[] };
  const groups = useMemo(() => {
    const fixed = (m: { key: string; label: string; hint: string; note?: string }): Item => ({ key: m.key, label: m.label, hint: m.hint, note: m.note });
    const subsFor = (kind: "conv" | "convValue"): Sub[] =>
      extras && (extras.actions.length || extras.categories.length)
        ? [
            { id: `${kind}-actions`, title: "Conversion actions", items: extras.actions.map((a) => ({ key: dynamicKey(kind, "action", a.id), label: kind === "conv" ? a.name : `${a.name} (value)` })) },
            { id: `${kind}-categories`, title: "Conversion categories", items: extras.categories.map((c) => ({ key: dynamicKey(kind, "category", c.category), label: kind === "conv" ? c.label : `${c.label} (value)` })) },
          ].filter((x) => x.items.length > 0)
        : [];
    const recommended = { id: "recommended", title: "Recommended columns", items: catalog.recommended.map((k) => fixed(metricInfo(scope, k))), subs: [] as Sub[] };
    const real = catalog.groups.map((g) => ({
      id: g.id,
      title: g.title,
      items: g.metrics.map(fixed),
      subs: g.id === "conversions" ? subsFor("conv") : g.id === "value" ? subsFor("convValue") : [],
    }));
    const match = (i: Item) => !q || i.label.toLowerCase().includes(q) || (i.hint ?? "").toLowerCase().includes(q);
    return [recommended, ...real]
      .map((g) => ({ ...g, items: g.items.filter(match), subs: g.subs.map((s) => ({ ...s, items: s.items.filter(match) })).filter((s) => s.items.length > 0) }))
      .filter((g) => g.items.length > 0 || g.subs.length > 0);
  }, [catalog, scope, q, extras]);

  const setMany = (keys: string[], on: boolean) =>
    setCards((cur) => {
      const rest = cur.filter((k) => !keys.includes(k));
      return on ? [...cur, ...keys.filter((k) => !cur.includes(k))].slice(0, MAX_CARDS) : rest;
    });

  const toggle = (k: string) =>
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
                      <>
                        <ul className="pb-1">
                          {g.items.map((m) => (
                            <PickRow key={m.key} id={`mp-${g.id}-${m.key}`} item={m} on={cards.includes(m.key)} onToggle={() => toggle(m.key)} />
                          ))}
                        </ul>
                        {g.subs.map((sub) => {
                          const keys = sub.items.map((i) => i.key);
                          return (
                            <div key={sub.id} className="mb-1 ml-2 border-l pl-2">
                              <div className="flex items-center justify-between px-2 pt-1.5 text-xs font-semibold text-muted-foreground">
                                {sub.title}
                                <span className="flex gap-2">
                                  <button type="button" className="hover:text-foreground hover:underline" onClick={() => setMany(keys, true)}>Select all</button>
                                  <button type="button" className="hover:text-foreground hover:underline" onClick={() => setMany(keys, false)}>Clear all</button>
                                </span>
                              </div>
                              <ul>
                                {sub.items.map((m) => (
                                  <PickRow key={m.key} id={`mp-${sub.id}-${m.key}`} item={m} on={cards.includes(m.key)} onToggle={() => toggle(m.key)} />
                                ))}
                              </ul>
                            </div>
                          );
                        })}
                      </>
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
                  <span className="min-w-0 flex-1 truncate font-medium">{cardLabel(scope, k, extras)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${cardLabel(scope, k, extras)}`}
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

function PickRow({ id, item, on, onToggle }: { id: string; item: { key: string; label: string; note?: string }; on: boolean; onToggle: () => void }) {
  return (
    <li>
      <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/50">
        <Checkbox id={id} checked={on} onCheckedChange={onToggle} className="mt-0.5" />
        <span className="min-w-0 text-sm">
          <span className="font-medium text-foreground">{item.label}</span>
          {item.note && <span className="mt-0.5 block text-xs text-muted-foreground">{item.note}</span>}
        </span>
      </label>
    </li>
  );
}
