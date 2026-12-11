/**
 * Call tracking: a workspace's telephony provider (Exotel or Twilio), its tracking numbers (one per source, or a pool
 * for dynamic number insertion on a website), the calls they receive and the AI read-out of each recording.
 */
import { z } from "zod";
import { PLATFORMS, type Platform } from "./platforms";

export const CALL_PROVIDERS = ["exotel", "twilio"] as const;
export type CallProviderKind = (typeof CALL_PROVIDERS)[number];
export const CALL_PROVIDER_LABELS: Record<CallProviderKind, string> = { exotel: "Exotel", twilio: "Twilio" };

/** Exotel's API hosts: Singapore (default) and India. https://developer.exotel.com/docs/references/authentication */
export const EXOTEL_API_HOSTS = ["api.exotel.com", "api.in.exotel.com"] as const;

export const CALL_STATUSES = ["ringing", "answered", "missed", "busy", "failed"] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];
export const CALL_STATUS_LABELS: Record<CallStatus, string> = { ringing: "In progress", answered: "Answered", missed: "Missed", busy: "Busy", failed: "Failed" };

export const CALL_OUTCOMES = ["booked", "price_asked", "info", "complaint", "spam", "wrong_number", "other"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];
export const CALL_OUTCOME_LABELS: Record<CallOutcome, string> = {
  booked: "Booked",
  price_asked: "Asked the price",
  info: "Wanted information",
  complaint: "Complaint",
  spam: "Spam",
  wrong_number: "Wrong number",
  other: "Other",
};
export const CALL_SENTIMENTS = ["positive", "neutral", "negative"] as const;
export type CallSentiment = (typeof CALL_SENTIMENTS)[number];

export const CALL_AI_STATUSES = ["none", "queued", "done", "skipped", "failed"] as const;
export type CallAiStatus = (typeof CALL_AI_STATUSES)[number];

export const CALL_NUMBER_KINDS = ["source", "pool"] as const;
export type CallNumberKind = (typeof CALL_NUMBER_KINDS)[number];

export const CALL_TRACKING_NUMBERS_MAX = 100;
/** Calls shorter than this are not transcribed: there is nothing to score. */
export const CALL_AI_MIN_SECONDS = 15;
/** Longest recording sent for transcription (minutes). */
export const CALL_AI_MAX_MINUTES = 30;
/** Tries per call before AI gives up on it. */
export const CALL_AI_MAX_ATTEMPTS = 3;

/** The last 10 digits: how a tracking number is matched however the provider writes it ("0806…", "+91806…"). */
export const callNumberKey = (v: string | null | undefined) => {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length >= 7 ? d.slice(-10) : null;
};

/** "••••1234" */
export const maskCallNumber = (v: string | null | undefined) => {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length >= 4 ? `••••${d.slice(-4)}` : null;
};

const phoneText = z
  .string()
  .trim()
  .min(6, "Enter the phone number.")
  .max(24, "That number is too long.")
  .regex(/^\+?[\d\s().-]+$/, "Use digits, spaces and + only.")
  .refine((v) => {
    const n = v.replace(/\D/g, "").length;
    return n >= 7 && n <= 15;
  }, "A phone number has 7 to 15 digits.");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);

const ipList = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .nullable()
  .transform((v) => v || null)
  .refine((v) => !v || v.split(/[\s,]+/).filter(Boolean).every((x) => /^[\d.:a-fA-F]+(\/\d{1,3})?$/.test(x)), "List IP addresses or CIDR ranges, separated by commas.");

export const callProviderConnectSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("exotel"),
    accountSid: z.string().trim().min(2, "Enter the account SID.").max(100),
    apiKey: z.string().trim().min(2, "Enter the API key.").max(200),
    secret: z.string().trim().min(2, "Enter the API token.").max(500),
    apiHost: z.enum(EXOTEL_API_HOSTS).default("api.in.exotel.com"),
  }),
  z.object({
    provider: z.literal("twilio"),
    accountSid: z.string().trim().regex(/^AC[0-9a-fA-F]{32}$/, "A Twilio Account SID starts with AC and has 34 characters."),
    secret: z.string().trim().min(16, "Enter the auth token.").max(200),
  }),
]);
export type CallProviderConnectInput = z.input<typeof callProviderConnectSchema>;

export const callSettingsSchema = z.object({
  forwardTo: phoneText.nullable().or(z.literal("").transform(() => null)).optional(),
  recordCalls: z.boolean().optional(),
  aiEnabled: z.boolean().optional(),
  qualifyLeads: z.boolean().optional(),
  missedCallAlert: z.boolean().optional(),
  allowedIps: ipList,
});
export type CallSettingsInput = z.input<typeof callSettingsSchema>;

export const callTrackingNumberSchema = z
  .object({
    number: phoneText,
    label: optionalText(60),
    kind: z.enum(CALL_NUMBER_KINDS).default("source"),
    platform: z.enum(PLATFORMS).optional().nullable().transform((v) => v ?? null),
    campaignId: optionalText(60),
    utmSource: optionalText(60),
    utmCampaign: optionalText(100),
    propertyId: optionalText(60),
  })
  .refine((v) => v.kind !== "pool" || !!v.propertyId, { message: "Pick the website whose visitors are shown this number.", path: ["propertyId"] });
export type CallTrackingNumberInput = z.input<typeof callTrackingNumberSchema>;

export const callListQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(CALL_STATUSES).optional(),
  qualified: z.enum(["yes", "no", "unscored"]).optional(),
  outcome: z.enum(CALL_OUTCOMES).optional(),
  campaignId: z.string().max(60).optional(),
  numberId: z.string().max(60).optional(),
  leadId: z.string().max(60).optional(),
  search: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

/** What the AI returns for one call. */
export const callScoreSchema = z.object({
  intent: z.string().describe("What the caller wanted, in a few words").max(120),
  qualified: z.boolean().describe("A real prospect for the business who could buy (not spam, a wrong number, a job seeker or a vendor)"),
  summary: z.string().describe("Two or three sentences on what was said").max(600),
  sentiment: z.enum(CALL_SENTIMENTS),
  outcome: z.enum(CALL_OUTCOMES),
  nextStep: z.string().describe("The one thing the team should do next").max(200),
});
export type CallScore = z.infer<typeof callScoreSchema>;

// ───────── DTOs ─────────

export interface CallProviderDTO {
  connected: boolean;
  provider: CallProviderKind | null;
  accountSid: string | null;
  apiHost: string | null;
  forwardTo: string | null;
  recordCalls: boolean;
  aiEnabled: boolean;
  qualifyLeads: boolean;
  missedCallAlert: boolean;
  allowedIps: string | null;
  lastWebhookAt: string | null;
  lastError: string | null;
  /** The platform can transcribe audio (Gemini or OpenAI) */
  aiAudioSupported: boolean;
  /** Only right after connecting or replacing the address: the full paths (shown once) */
  webhookPaths?: { events: string; voice: string };
}

export interface CallTrackingNumberDTO {
  id: string;
  number: string;
  label: string | null;
  kind: CallNumberKind;
  platform: Platform | null;
  campaignId: string | null;
  campaignName: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  propertyId: string | null;
  propertyName: string | null;
  calls30d: number;
  createdAt: string;
}

export interface CallDTO {
  id: string;
  startedAt: string;
  /** Full number for members who can manage leads; masked otherwise */
  from: string | null;
  to: string | null;
  status: CallStatus;
  answered: boolean;
  durationSec: number;
  hasRecording: boolean;
  verified: boolean;
  numberLabel: string | null;
  leadId: string | null;
  leadName: string | null;
  newLead: boolean;
  platform: Platform | null;
  campaignId: string | null;
  campaignName: string | null;
  sourceLabel: string | null;
  clickIdType: string | null;
  aiStatus: CallAiStatus;
  aiError: string | null;
  intent: string | null;
  qualified: boolean | null;
  summary: string | null;
  sentiment: CallSentiment | null;
  outcome: CallOutcome | null;
  nextStep: string | null;
  /** Only for members who can manage leads */
  transcript: string | null;
}

export interface CallListDTO {
  calls: CallDTO[];
  total: number;
  page: number;
  pageSize: number;
  totals: { calls: number; answered: number; missed: number; qualified: number; avgDurationSec: number };
  timezone: string;
}

export interface CallCampaignRow {
  campaignId: string | null;
  name: string;
  platform: Platform | null;
  spend: number;
  calls: number;
  answered: number;
  qualified: number;
  costPerQualifiedCall: number | null;
}

export interface CallCampaignReportDTO {
  currency: string;
  rows: CallCampaignRow[];
  totals: CallCampaignRow;
}
