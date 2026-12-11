/** Conversions API: sending lead stage changes back to the ad platform that produced the lead. */
import { z } from "zod";
import { LEAD_STATUSES, type LeadStatus } from "./dto";

export const CONVERSION_STATUSES = ["QUEUED", "SENT", "FAILED", "SKIPPED"] as const;
export type ConversionStatus = (typeof CONVERSION_STATUSES)[number];
export const CONVERSION_STATUS_LABELS: Record<ConversionStatus, string> = { QUEUED: "Queued", SENT: "Sent", FAILED: "Failed", SKIPPED: "Skipped" };

export interface ConversionMapping {
  send: boolean;
  /** Event name the platform receives */
  event: string;
  /** Optional value of a lead reaching this stage, in the workspace currency */
  value: number | null;
}
export type ConversionMappings = Record<LeadStatus, ConversionMapping>;

export const DEFAULT_CONVERSION_MAPPINGS: ConversionMappings = {
  NEW: { send: true, event: "Lead", value: null },
  CONTACTED: { send: true, event: "Contacted", value: null },
  QUALIFIED: { send: true, event: "Qualified", value: null },
  WON: { send: true, event: "Converted", value: null },
  LOST: { send: true, event: "Disqualified", value: null },
};

const mapping = z.object({
  send: z.boolean(),
  event: z.string().trim().min(1, "Name the event.").max(50, "Keep the event name under 50 characters."),
  value: z.number().min(0, "Value can't be negative.").max(1_000_000_000).nullable(),
});

export const conversionDestinationSchema = z
  .object({
    /** The Meta login to send with; null when a dataset token is pasted. */
    connectionId: z.string().trim().min(1).max(50).nullable(),
    datasetId: z.string().trim().regex(/^\d{5,25}$/, "The dataset ID is the number shown in Meta Events Manager."),
    datasetName: z.string().trim().max(120).nullable().optional(),
    /** Omit to keep the saved token; null to remove it. */
    accessToken: z.string().trim().min(20, "That token looks too short.").max(600).nullable().optional(),
    testEventCode: z.string().trim().max(40).nullable().optional(),
    mappings: z.object(Object.fromEntries(LEAD_STATUSES.map((s) => [s, mapping])) as Record<LeadStatus, typeof mapping>),
    privacyAccepted: z.boolean(),
  })
  .strict();
export type ConversionDestinationInput = z.infer<typeof conversionDestinationSchema>;

export const conversionToggleSchema = z.object({
  enabled: z.boolean(),
  /** Also send the current stage of leads that came in or changed in the last 7 days. */
  backfill: z.boolean().default(false),
});

export const conversionEventsQuery = z.object({
  status: z.enum(CONVERSION_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export interface ConversionDestinationDTO {
  id: string;
  platform: "META";
  connectionId: string | null;
  datasetId: string;
  datasetName: string | null;
  hasOwnToken: boolean;
  testEventCode: string | null;
  mappings: ConversionMappings;
  enabled: boolean;
  privacyAccepted: boolean;
  pausedAt: string | null;
  pauseReason: string | null;
  lastTestAt: string | null;
}

export interface ConversionConnectionDTO {
  id: string;
  name: string;
  /** Sample logins simulate sending; nothing leaves Ashniva. */
  sample: boolean;
  active: boolean;
}

export interface ConversionDatasetDTO {
  id: string;
  name: string;
}

export interface ConversionStatsDTO {
  /** Over the last 7 days */
  sent: number;
  failed: number;
  skipped: number;
  queued: number;
  /** Share (0-100) of sent events carrying each match key; null with nothing sent */
  matchLeadId: number | null;
  matchEmail: number | null;
  matchPhone: number | null;
  medianMs: number | null;
  /** Last 14 days, oldest first */
  daily: { date: string; sent: number; failed: number }[];
  lastSentAt: string | null;
}

/**
 * The Google API that takes offline conversions and Customer Match uploads. Google requires the Data Manager API for new
 * implementations (offline conversions since June 15 2026, Customer Match since April 1 2026); the legacy Google Ads API
 * uploads still work only for Google Cloud projects Google has allowlisted.
 * https://developers.google.com/google-ads/api/docs/conversions/upload-offline
 */
export type GoogleUploadApi = "DATA_MANAGER" | "GOOGLE_ADS";
/** OAuth scope of the Data Manager API, asked for only when a workspace uses it. https://developers.google.com/data-manager/api/devguides/quickstart/set-up-access */
export const GOOGLE_DATA_MANAGER_SCOPE = "https://www.googleapis.com/auth/datamanager";

/** Won leads sent to Google Ads as offline conversions, tied to the ad click (gclid) the person left on the tracked site. */
export const googleConversionSchema = z
  .object({
    adAccountId: z.string().trim().min(1).max(50),
    conversionActionId: z.string().trim().regex(/^\d{5,20}$/, "The conversion action ID is the number in the Google Ads URL (ctId)."),
    mappings: z.object(Object.fromEntries(LEAD_STATUSES.map((s) => [s, mapping])) as Record<LeadStatus, typeof mapping>),
    enabled: z.boolean(),
    privacyAccepted: z.boolean(),
    /** Workspace-wide: also used for Customer Match lists. Left out keeps the current choice. */
    api: z.enum(["DATA_MANAGER", "GOOGLE_ADS"]).optional(),
    /** The business confirms the people behind these leads consented to ad user data and ad personalization */
    consentGranted: z.boolean().optional(),
  })
  .strict();
export interface ConversionGoogleDTO {
  adAccountId: string | null;
  conversionActionId: string | null;
  mappings: ConversionDestinationDTO["mappings"];
  enabled: boolean;
  privacyAccepted: boolean;
  pausedAt: string | null;
  pauseReason: string | null;
  /** How this workspace uploads to Google (conversions and Customer Match) */
  api: GoogleUploadApi;
  /** Consent is sent as granted only when the business confirmed it */
  consentGranted: boolean;
  /** Google Ads accounts in this workspace that can be picked. dataManagerReady: its sign-in allowed the Data Manager API (always true for samples). */
  accounts: { id: string; name: string; dataManagerReady: boolean }[];
}

export interface ConversionOverviewDTO {
  google?: ConversionGoogleDTO;
  /** The plan includes the Conversions API */
  available: boolean;
  destination: ConversionDestinationDTO | null;
  connections: ConversionConnectionDTO[];
  stats: ConversionStatsDTO;
  /** Why Meta leads aren't syncing, if they aren't */
  leadsError: string | null;
  currency: string;
}

export interface ConversionEventDTO {
  id: string;
  /** "website": a lead, purchase or contact seen on a tracked site (no lead stage); "lead": a lead's stage; "offline": an imported store sale */
  source: "lead" | "website" | "offline";
  leadId: string | null;
  leadName: string;
  campaignName: string | null;
  stage: LeadStatus;
  eventName: string;
  status: ConversionStatus;
  error: string | null;
  attempts: number;
  durationMs: number | null;
  simulated: boolean;
  /** An early conversion with the lead's predicted value (lead scoring), not a stage the team set */
  predicted?: boolean;
  createdAt: string;
  sentAt: string | null;
  /**
   * Google Data Manager API uploads, checked after sending (Google processes them later): PENDING while Google is
   * still processing, CONFIRMED, REJECTED (the reason is in error), UNCONFIRMED (no answer within 24 hours). Null otherwise.
   */
  googleCheck: GoogleRequestCheck | null;
}

export type GoogleRequestCheck = "PENDING" | "CONFIRMED" | "REJECTED" | "UNCONFIRMED";

export const GOOGLE_CHECK_LABELS: Record<GoogleRequestCheck, string> = {
  PENDING: "Google is still processing it",
  CONFIRMED: "Confirmed by Google",
  REJECTED: "Rejected by Google",
  UNCONFIRMED: "Google didn't confirm it within 24 hours",
};

/** A stored Data Manager request state, as shown in the app. */
export function googleRequestCheck(state: string | null | undefined): GoogleRequestCheck | null {
  if (state === "PENDING" || state === "PROCESSING") return "PENDING";
  if (state === "SUCCESS") return "CONFIRMED";
  if (state === "FAILED" || state === "PARTIAL_SUCCESS") return "REJECTED";
  if (state === "EXPIRED") return "UNCONFIRMED";
  return null;
}

export interface ConversionEventDetailDTO extends ConversionEventDTO {
  eventId: string;
  matchKeys: string[];
  payload: unknown;
  response: unknown;
}

export interface ConversionTestResultDTO {
  ok: boolean;
  simulated: boolean;
  message: string;
}
