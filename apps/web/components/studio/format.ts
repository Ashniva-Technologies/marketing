import { PLATFORM_INFO, compact, money, multiple, number, percent, type Platform, type StudioCell, type StudioColumn } from "@ashniva/shared";
import { shortDate } from "@/lib/format";

/** A number in the way its column says: money in the workspace currency, a fraction as a percent, minutes... */
export function formatValue(v: StudioCell | undefined, format: StudioColumn["format"], currency: string, opts: { short?: boolean } = {}): string {
  if (v == null) return "—";
  if (typeof v === "string") return formatDim(v, format);
  switch (format) {
    case "money":
      return opts.short && Math.abs(v) >= 100_000 ? compact(v, currency) : money(v, currency);
    case "percent":
      return percent(v, 1);
    case "ratio":
      return multiple(v);
    case "minutes":
      return v >= 90 ? `${(v / 60).toFixed(1)} h` : `${Math.round(v)} min`;
    default:
      return opts.short ? compact(v, currency) : number(v, { decimals: Math.abs(v) < 10 && v % 1 !== 0 ? 1 : 0, currency });
  }
}

export function formatDim(v: string, format: StudioColumn["format"]): string {
  if (format === "platform") return PLATFORM_INFO[v as Platform]?.name ?? v;
  if (format === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return shortDate(v);
  return v === "" ? "(none)" : v;
}

/** Colours in the order series take them. */
export const SERIES_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "#8a8f98", "#2f9e8f", "#c28b2c"];
