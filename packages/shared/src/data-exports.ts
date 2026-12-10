/** Data exports: a workspace's numbers copied every morning to a Google Sheet or a BigQuery dataset. */
import { z } from "zod";

export const EXPORT_DATASETS = ["campaign_daily", "leads", "site_daily", "lead_roi"] as const;
export type ExportDataset = (typeof EXPORT_DATASETS)[number];

export const EXPORT_DATASET_INFO: Record<ExportDataset, { label: string; description: string }> = {
  campaign_daily: { label: "Campaign daily", description: "Spend, impressions, clicks and conversions per campaign per day" },
  leads: { label: "Leads", description: "Every lead with its status, value, source and campaign" },
  site_daily: { label: "Website daily", description: "Visitors, sessions, leads and goals per day, channel and campaign" },
  lead_roi: { label: "Lead ROI", description: "Spend, leads, won deals and revenue per campaign per day" },
};

export const DATA_EXPORT_KINDS = ["GOOGLE_SHEETS", "BIGQUERY"] as const;
export type DataExportKind = (typeof DATA_EXPORT_KINDS)[number];

/** What the Google export sign-in may be asked for. Each destination type needs only its own scopes. */
export const EXPORT_PURPOSES = ["SHEETS", "BIGQUERY"] as const;
export type ExportPurpose = (typeof EXPORT_PURPOSES)[number];
export const EXPORT_KIND_PURPOSE: Record<DataExportKind, ExportPurpose> = { GOOGLE_SHEETS: "SHEETS", BIGQUERY: "BIGQUERY" };

/** Exports run once a day at this hour, workspace time. */
export const EXPORT_HOUR = 6;
/** Failed runs in a row before exports pause and the admins are told. */
export const EXPORT_PAUSE_AFTER = 3;
/** Days a Google Sheet holds (it is rewritten each run). */
export const EXPORT_SHEETS_DAYS = 90;
/** Days BigQuery re-writes on every run, and what its first run backfills. */
export const EXPORT_BQ_DAYS = 3;
export const EXPORT_BQ_BACKFILL_DAYS = 90;

/** "https://docs.google.com/spreadsheets/d/<id>/edit" or the bare id. Null when it doesn't look like either. */
export function spreadsheetIdFrom(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (m) return m[1]!;
  return /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : null;
}

const datasets = z.array(z.enum(EXPORT_DATASETS)).min(1, "Pick at least one dataset.").max(EXPORT_DATASETS.length);

export const createDataExportSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("GOOGLE_SHEETS"),
    connectionId: z.string().min(1),
    /** A spreadsheet URL or id; leave empty to create a new spreadsheet. */
    spreadsheet: z.string().trim().max(500).optional(),
    datasets,
    includeContacts: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("BIGQUERY"),
    connectionId: z.string().min(1),
    projectId: z.string().trim().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$|^[a-z0-9.-]+:[a-z][a-z0-9-]{4,28}[a-z0-9]$/, "Enter the Google Cloud project id, like my-project-123."),
    dataset: z.string().trim().regex(/^[A-Za-z0-9_]{1,1024}$/, "Use letters, numbers and underscores for the dataset name."),
    location: z.string().trim().regex(/^[A-Za-z0-9-]{2,40}$/).optional(),
    datasets,
    includeContacts: z.boolean().optional(),
  }),
]);
export type CreateDataExportInput = z.infer<typeof createDataExportSchema>;

export const updateDataExportSchema = z.object({
  datasets: datasets.optional(),
  includeContacts: z.boolean().optional(),
  enabled: z.boolean().optional(),
  /** Switch to another Google sign-in (also clears a pause). */
  connectionId: z.string().min(1).optional(),
  /** Clears a pause after repeated failures. */
  resume: z.literal(true).optional(),
});

export interface DataConnectionDTO {
  id: string;
  email: string | null;
  status: "ACTIVE" | "EXPIRED" | "ERROR" | "REVOKED";
  purposes: ExportPurpose[];
  lastError: string | null;
  createdAt: string;
}

export interface DataExportRunDTO {
  id: string;
  trigger: string;
  status: "RUNNING" | "SUCCESS" | "FAILED";
  rowCounts: Partial<Record<ExportDataset, number>> | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface DataExportDTO {
  id: string;
  kind: DataExportKind;
  connectionId: string | null;
  connectionEmail: string | null;
  spreadsheetId: string | null;
  spreadsheetName: string | null;
  spreadsheetUrl: string | null;
  bqProjectId: string | null;
  bqDataset: string | null;
  bqLocation: string | null;
  datasets: ExportDataset[];
  includeContacts: boolean;
  enabled: boolean;
  pausedAt: string | null;
  pauseReason: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastRun: DataExportRunDTO | null;
}

export interface DataExportsOverviewDTO {
  /** The platform has a Google OAuth client for exports. */
  configured: boolean;
  connections: DataConnectionDTO[];
  exports: DataExportDTO[];
  timezone: string;
  hour: number;
}
