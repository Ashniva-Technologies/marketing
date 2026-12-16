import { z } from "zod";
import { dateRangeQuery } from "../schemas";
import type { StudioSourceMeta } from "./catalog";
import { CONTROL_KINDS, dashboardNameSchema, querySpecSchema, calcSchema, groupingSchema, type DashboardDoc } from "./doc";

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
}

export interface DashboardDTO extends DashboardSummaryDTO {
  doc: DashboardDoc;
  /** The draft's save counter; send it back when saving */
  revision: number;
  /** Which copy `doc` is */
  viewing: "draft" | "published";
  canEdit: boolean;
}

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

const controlValues = z.partialRecord(z.enum(CONTROL_KINDS), z.array(z.string().max(200)).max(50));
/** Widget data: the range and controls a viewer is looking at. Controls travel as base64url JSON in `c`. */
export const widgetDataQuery = z.object({
  v: z.enum(["draft", "published"]).optional(),
  from: dateRangeQuery.shape.from.optional(),
  to: dateRangeQuery.shape.to.optional(),
  page: z.coerce.number().int().min(0).max(10_000).default(0),
  refresh: z.enum(["0", "1"]).optional(),
  c: z.string().max(4000).optional(),
});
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
});
export const updateShareSchema = createShareSchema.partial().omit({ kind: true }).extend({ password: z.string().min(6).max(100).nullable().optional() });
export const unlockSchema = z.object({ password: z.string().max(100) });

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
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
}

/** What anyone with a link can learn before signing in: only the dashboard's name and the owner's branding. */
export interface PublicDashboardMetaDTO {
  name: string;
  requiresPassword: boolean;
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
});
export interface DashboardScheduleDTO {
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  hour: number;
  dayOfWeek: number;
  dayOfMonth: number;
  recipients: string[];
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
