import type { FxInfo } from "../format";
import type { StudioFormat } from "./catalog";
import type { QuerySpec } from "./doc";

export interface StudioColumn {
  key: string;
  label: string;
  kind: "dim" | "metric";
  format: StudioFormat | "text" | "date" | "platform";
  lowerIsBetter?: boolean;
}

export type StudioCell = string | number | null;

export interface StudioBlock {
  rows: StudioCell[][];
  /** The whole range with no grouping, for the metrics asked for */
  totals: StudioCell[] | null;
}

/** What a widget gets back. Columns are the dimensions first, then the metrics, in the order asked. */
export interface StudioResult {
  columns: StudioColumn[];
  rows: StudioCell[][];
  totals: StudioCell[] | null;
  /** The previous period, same shape, when the query asked to compare */
  compare: StudioBlock | null;
  range: { from: string; to: string };
  compareRange: { from: string; to: string } | null;
  /** Paging for tables */
  page: { offset: number; total: number } | null;
  fx: FxInfo | null;
  currency: string;
  /** When the numbers were worked out (ISO) */
  asOf: string;
  /** More groups than we keep; the rest are left out */
  truncated: boolean;
  /** Dashboard controls this widget could not apply (it has no such field) */
  ignoredControls: string[];
}

export interface StudioRequest {
  query: QuerySpec;
  range: { from: string; to: string };
  compareRange?: { from: string; to: string } | null;
  /** Control values by dimension: platform → ["META"] */
  controls?: Record<string, string[]>;
  offset?: number;
  pageSize?: number;
}
