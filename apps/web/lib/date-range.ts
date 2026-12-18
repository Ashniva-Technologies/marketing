"use client";

import { addDays, comparisonRange, type CompareMode } from "@ashniva/shared";
import { format } from "date-fns";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type RangePreset = "today" | "yesterday" | "this_week" | "last_week" | "7d" | "14d" | "30d" | "90d" | "mtd" | "last_month" | "ytd" | "last_year" | "custom";

export const PRESET_LABELS: Record<Exclude<RangePreset, "custom">, string> = {
  today: "Today",
  yesterday: "Yesterday",
  this_week: "This week",
  last_week: "Last week",
  "7d": "Last 7 days",
  "14d": "Last 14 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  mtd: "Month to date",
  last_month: "Last month",
  ytd: "This year",
  last_year: "Last year",
};

/** How the overview compares the chosen dates. "none" hides the comparison. */
export type CompareChoice = CompareMode | "none";
export const COMPARE_LABELS: Record<CompareChoice, string> = {
  previous: "Previous period",
  year: "Same dates last year",
  none: "No comparison",
};

/** Monday of the week a day falls in (weeks run Monday to Sunday). */
function mondayOf(iso: string) {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, -((day + 6) % 7));
}

export interface Range {
  from: string;
  to: string;
}

/** Today in the viewer's local calendar, as YYYY-MM-DD. */
export const localToday = () => format(new Date(), "yyyy-MM-dd");

export function resolvePreset(preset: Exclude<RangePreset, "custom">, today = localToday()): Range {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "this_week":
      return { from: mondayOf(today), to: today };
    case "last_week": {
      const monday = addDays(mondayOf(today), -7);
      return { from: monday, to: addDays(monday, 6) };
    }
    case "ytd":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case "last_year": {
      const y = Number(today.slice(0, 4)) - 1;
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    }
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "14d":
      return { from: addDays(today, -13), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "90d":
      return { from: addDays(today, -89), to: today };
    case "mtd":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "last_month": {
      const firstThisMonth = `${today.slice(0, 7)}-01`;
      const lastPrev = addDays(firstThisMonth, -1);
      return { from: `${lastPrev.slice(0, 7)}-01`, to: lastPrev };
    }
  }
}

interface DateRangeState {
  /** False until the saved choice has been read from localStorage. */
  hydrated: boolean;
  preset: RangePreset;
  custom: Range | null;
  compare: CompareChoice;
  setCompare: (c: CompareChoice) => void;
  setPreset: (p: Exclude<RangePreset, "custom">) => void;
  setCustom: (r: Range) => void;
}

/** Selected reporting period, remembered per browser. */
export const useDateRangeStore = create<DateRangeState>()(
  persist(
    (set) => ({
      hydrated: false,
      preset: "30d",
      custom: null,
      compare: "previous",
      setCompare: (compare) => set({ compare }),
      setPreset: (preset) => set({ preset }),
      setCustom: (custom) => set({ preset: "custom", custom }),
    }),
    {
      name: "ashniva-date-range",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ preset, custom, compare }) => ({ preset, custom, compare }),
      // Read storage after mount so server and first client render match.
      skipHydration: true,
      onRehydrateStorage: () => () => useDateRangeStore.setState({ hydrated: true }),
    },
  ),
);

export function useDateRange(): Range & { preset: RangePreset; label: string; ready: boolean } {
  const { preset, custom, hydrated } = useDateRangeStore();
  if (preset === "custom" && custom) return { ...custom, preset, label: "Custom range", ready: hydrated };
  const p = preset === "custom" ? "30d" : preset;
  return { ...resolvePreset(p), preset: p, label: PRESET_LABELS[p], ready: hydrated };
}

/** The comparison the person picked, and the dates it covers for the chosen range. */
export function useCompare(): { choice: CompareChoice; mode: CompareMode; range: Range; label: string; setCompare: (c: CompareChoice) => void } {
  const { compare, setCompare } = useDateRangeStore();
  const { from, to } = useDateRange();
  // "No comparison" still asks the server for the previous period; the screen just doesn't show it.
  const mode: CompareMode = compare === "year" ? "year" : "previous";
  return { choice: compare, mode, range: comparisonRange(mode, from, to), label: COMPARE_LABELS[compare], setCompare };
}
