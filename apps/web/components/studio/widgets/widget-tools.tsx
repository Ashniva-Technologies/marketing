"use client";

import type { StudioResult, StudioWidget } from "@ashniva/shared";
import { fxNote } from "@ashniva/shared";
import { createContext, useContext, useState, useSyncExternalStore } from "react";

/** Where a viewer can send a widget's data: a CSV address and, for editors, the editor. Absent means the viewer has none. */
export interface WidgetTools {
  /** Viewers turn this on; the editor canvas leaves the options menu off */
  menu?: boolean;
  csvUrl?: (widgetId: string) => string;
  editHref?: (widgetId: string) => string;
}
export const WidgetToolsContext = createContext<WidgetTools>({});
export const useWidgetTools = () => useContext(WidgetToolsContext);

/** What the footer needs from each widget's result, collected outside React state so widgets can report during effects. */
interface Meta { asOf: string; fx: StudioResult["fx"] }
export function createMetaStore() {
  const map = new Map<string, Meta>();
  const subs = new Set<() => void>();
  let snap: Meta[] = [];
  return {
    set(id: string, m: Meta) {
      const cur = map.get(id);
      if (cur && cur.asOf === m.asOf) return;
      map.set(id, m);
      snap = [...map.values()];
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => void subs.delete(f);
    },
    get: () => snap,
  };
}
export type MetaStore = ReturnType<typeof createMetaStore>;
const MetaContext = createContext<MetaStore | null>(null);

export function MetaProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(createMetaStore);
  return <MetaContext.Provider value={store}>{children}</MetaContext.Provider>;
}
export const useReportMeta = () => useContext(MetaContext);

const EMPTY: Meta[] = [];
/** "Data as of 14:05" (the oldest widget) and the currency note, once any widget has loaded. */
export function ViewerFooter({ className }: { className?: string }) {
  const store = useContext(MetaContext);
  const metas = useSyncExternalStore(store?.subscribe ?? (() => () => undefined), store?.get ?? (() => EMPTY), () => EMPTY);
  if (metas.length === 0) return null;
  const oldest = metas.map((m) => m.asOf).sort()[0]!;
  const note = metas.map((m) => fxNote(m.fx)).find(Boolean);
  const time = new Date(oldest).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <p className={className ?? "text-xs text-muted-foreground"}>
      Data as of {time}.{note ? ` ${note}` : ""}
    </p>
  );
}

export const CONTROL_LABEL: Record<string, string> = { platform: "Platform", campaign: "Campaign", leadSource: "Lead source", site: "Site" };
export const ignoredText = (kinds: string[]) => `${kinds.map((k) => CONTROL_LABEL[k] ?? k).join(", ")} filter not applied`;

export type QueryWidget = Extract<StudioWidget, { query: unknown }>;
