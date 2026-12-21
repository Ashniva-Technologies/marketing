import { z } from "zod";
import { REPORT_PRESETS, type ReportPreset } from "../reports";
import { dateRangeQuery } from "../schemas";
import type { StudioSourceMeta } from "./catalog";
import { dashboardNameSchema, querySpecSchema, calcSchema, groupingSchema, type DashboardDoc } from "./doc";

export interface DashboardSummaryDTO {
  id: string;
  name: string;
  description: string | null;
  /** Latest published version, or null while it is only a draft */
  publishedVersion: number | null;
  hasUnpublishedChanges: boolean;
  portalVisible: boolean;
  updatedAt: string;
  updatedByName: string | null;
  folder: string | null;
  /** Open only to chosen members (and owners and admins) */
  restricted: boolean;
}

export interface DashboardDTO extends DashboardSummaryDTO {
  doc: DashboardDoc;
  /** The draft's save counter; send it back when saving */
  revision: number;
  /** Which copy `doc` is */
  viewing: "draft" | "published";
  canEdit: boolean;
}

export interface ArchivedDashboardDTO {
  id: string;
  name: string;
  archivedAt: string;
  /** When it will be deleted for good */
  deletesAt: string;
}

/** How long an archived dashboard can still be brought back. */
export const ARCHIVE_KEEP_DAYS = 30;

export interface DashboardVersionDTO {
  version: number;
  note: string | null;
  createdAt: string;
  publishedByName: string | null;
}

export interface StudioCatalogDTO {
  sources: (StudioSourceMeta & { available: boolean; reason: string | null })[];
  limits: { pages: number; widgetsPerPage: number; maxRangeDays: number; dashboards: number };
}

export const createDashboardSchema = dashboardNameSchema.extend({ templateKey: z.string().max(40).optional() });
export const saveDraftSchema = z.object({ doc: z.unknown(), revision: z.number().int().min(1) });
export const publishSchema = z.object({ note: z.string().trim().max(200).optional() });
export const patchDashboardSchema = z.object({ name: z.string().trim().min(1).max(80).optional(), description: z.string().trim().max(300).nullable().optional(), portalVisible: z.boolean().optional() });
export const duplicateSchema = z.object({ targetWorkspaceId: z.string().optional(), name: z.string().trim().min(1).max(80).optional() });

const controlValues = z.record(z.string().max(70), z.array(z.string().max(200)).max(50));
/** Widget data: the range and controls a viewer is looking at. Controls travel as base64url JSON in `c`. */
export const widgetDataQuery = z.object({
  v: z.enum(["draft", "published"]).optional(),
  from: dateRangeQuery.shape.from.optional(),
  to: dateRangeQuery.shape.to.optional(),
  page: z.coerce.number().int().min(0).max(10_000).default(0),
  refresh: z.enum(["0", "1"]).optional(),
  c: z.string().max(4000).optional(),
  /** How far a viewer has drilled into the chart: base64url JSON of the values clicked */
  d: z.string().max(1500).optional(),
});
export const parsePath = (d: string | undefined): string[] => {
  if (!d) return [];
  try {
    return z.array(z.string().max(200)).max(4).parse(JSON.parse(Buffer.from(d, "base64url").toString("utf8")));
  } catch {
    return [];
  }
};
export const parseControls = (c: string | undefined): z.infer<typeof controlValues> => {
  if (!c) return {};
  try {
    return controlValues.parse(JSON.parse(Buffer.from(c, "base64url").toString("utf8")));
  } catch {
    return {};
  }
};

export const previewSchema = z.object({
  query: querySpecSchema,
  calcs: z.array(calcSchema).max(30).default([]),
  groupings: z.array(groupingSchema).max(10).default([]),
  params: z.array(z.object({ key: z.string().max(31), label: z.string().max(40), value: z.number(), viewers: z.boolean().default(true) })).max(10).default([]),
  from: dateRangeQuery.shape.from,
  to: dateRangeQuery.shape.to,
  compare: z.enum(["previous_period", "previous_year"]).nullable().default(null),
  controls: controlValues.default({}),
  refresh: z.boolean().default(false),
});

// ───────── Sharing ─────────

export const createShareSchema = z.object({
  kind: z.enum(["link", "embed"]),
  /** Empty or absent: no password */
  password: z.string().min(6).max(100).optional(),
  expiresAt: z.string().datetime().nullable().default(null),
  /** "fixed": viewers see the published range. "within": they may pick a range up to maxLookbackDays back. */
  rangePolicy: z.enum(["fixed", "within"]).default("fixed"),
  maxLookbackDays: z.number().int().min(7).max(1096).default(365),
  allowFilters: z.boolean().default(false),
  embedOrigins: z.array(z.string().trim().url().max(200)).max(10).default([]),
  /** Invite by email: only these addresses can open the link */
  emails: z.array(z.string().trim().toLowerCase().email().max(200)).max(30).default([]),
});
export const updateShareSchema = createShareSchema.partial().omit({ kind: true, emails: true }).extend({ password: z.string().min(6).max(100).nullable().optional() });
export const unlockSchema = z.object({ password: z.string().max(100).optional(), email: z.string().trim().toLowerCase().max(200).optional(), code: z.string().max(12).optional() });
export const shareCodeSchema = z.object({ email: z.string().trim().toLowerCase().email().max(200) });

export interface DashboardShareDTO {
  id: string;
  kind: "link" | "embed";
  token: string;
  hasPassword: boolean;
  expiresAt: string | null;
  revokedAt: string | null;
  rangePolicy: "fixed" | "within";
  maxLookbackDays: number;
  allowFilters: boolean;
  embedOrigins: string[];
  emails: string[];
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
}

/** What anyone with a link can learn before signing in: only the dashboard's name and the owner's branding. */
export interface PublicDashboardMetaDTO {
  name: string;
  requiresPassword: boolean;
  requiresEmail?: boolean;
  branding: { name: string; color: string; logoUrl: string | null; footer: string | null };
}

export interface PublicDashboardDTO extends PublicDashboardMetaDTO {
  doc: DashboardDoc;
  workspaceName: string;
  currency: string;
  range: { from: string; to: string };
  rangePolicy: "fixed" | "within";
  maxLookbackDays: number;
  allowFilters: boolean;
}

// ───────── Email schedule ─────────

export const dashboardScheduleSchema = z.object({
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
  hour: z.number().int().min(0).max(23).default(9),
  dayOfWeek: z.number().int().min(0).max(6).default(1),
  dayOfMonth: z.number().int().min(1).max(28).default(1),
  recipients: z.array(z.email("Enter valid email addresses")).min(1, "Add at least one recipient").max(20),
  /** The emailed copy's date range; null uses the dashboard's own */
  datePreset: z.enum(REPORT_PRESETS).nullable().default(null),
  attachCsv: z.boolean().default(false),
  slack: z.boolean().default(false),
});
export interface DashboardScheduleDTO {
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  hour: number;
  dayOfWeek: number;
  dayOfMonth: number;
  recipients: string[];
  datePreset: ReportPreset | null;
  attachCsv: boolean;
  slack: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastStatus: "SUCCESS" | "FAILED" | "SKIPPED" | null;
  lastError: string | null;
}

// ───────── Agency templates and send history ─────────

export const DASHBOARD_TEMPLATES_PER_ORG = 20;
export const createTemplateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).nullable().default(null),
  doc: z.unknown(),
});
export interface DashboardTemplateDTO {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  /** Present on the single-template read only */
  doc?: DashboardDoc;
}
export interface DashboardRunDTO {
  id: string;
  status: "SUCCESS" | "FAILED" | "SKIPPED";
  trigger: "schedule" | "manual";
  recipients: string[];
  error: string | null;
  createdAt: string;
}

const connectorQuery = z.string().trim().min(1).max(5000);
/** A source Ashniva reads for you, once now and then once a day. */
export const datasetConnectorSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("url"), url: z.string().trim().min(1).max(500) }),
  z.object({ type: z.literal("postgres"), url: z.string().trim().min(1).max(500), query: connectorQuery }),
  z.object({ type: z.literal("mysql"), url: z.string().trim().min(1).max(500), query: connectorQuery }),
  z.object({ type: z.literal("bigquery"), connectionId: z.string().max(40), projectId: z.string().trim().regex(/^[a-z][a-z0-9:.-]{4,61}[a-z0-9]$/, "Enter the Google Cloud project id."), query: connectorQuery }),
  z.object({ type: z.literal("youtube"), apiKey: z.string().trim().min(20).max(100), channel: z.string().trim().regex(/^(UC[\w-]{22}|@[\w.-]{3,30})$/, "Enter the channel id (starts with UC) or its @handle.") }),
]);
export type DatasetConnector = z.infer<typeof datasetConnectorSchema>;
export type DatasetKind = "csv" | "sheet" | DatasetConnector["type"];
export const DATASET_KIND_LABELS: Record<DatasetKind, string> = { csv: "CSV file", sheet: "Google Sheet", url: "Web address", postgres: "PostgreSQL", mysql: "MySQL", bigquery: "BigQuery", youtube: "YouTube channel" };
export const studioDatasetSchema = z
  .object({ name: z.string().trim().min(1).max(60), csv: z.string().max(900_000).optional(), sheetUrl: z.string().max(500).optional(), connect: datasetConnectorSchema.optional() })
  .refine((b) => [b.csv, b.sheetUrl, b.connect].filter(Boolean).length === 1, "Give one of: a CSV file, a Google Sheet link or a connection.");
export interface StudioDatasetDTO {
  id: string;
  name: string;
  kind: DatasetKind;
  rowCount: number;
  columns: { date: string | null; category: string | null; subcategory: string | null; values: string[] };
  lastError: string | null;
  updatedAt: string;
}

export const dashboardFolderSchema = z.object({ folder: z.string().trim().max(60).nullable() });
export const dashboardAccessSchema = z.object({ userIds: z.array(z.string().max(40)).max(200) });
export const dashboardCommentSchema = z.object({ body: z.string().trim().min(1).max(2000), widgetId: z.string().max(40).nullable().default(null) });
export const dashboardAlertSchema = z.object({ widgetId: z.string().max(40), metric: z.string().max(60), direction: z.enum(["above", "below"]), threshold: z.number().finite() });
export interface DashboardAccessDTO {
  userIds: string[];
  members: { id: string; name: string; role: string; always: boolean }[];
}
export interface DashboardCommentDTO {
  id: string;
  author: string;
  mine: boolean;
  widgetId: string | null;
  body: string;
  resolved: boolean;
  createdAt: string;
}
export interface DashboardAlertDTO {
  id: string;
  widgetId: string;
  metric: string;
  direction: "above" | "below";
  threshold: number;
  triggered: boolean;
  lastValue: number | null;
}

export const dashboardAiSchema = z.object({ request: z.string().trim().min(5).max(1000) });
export const dashboardAskSchema = z.object({ question: z.string().trim().min(3).max(500) });
