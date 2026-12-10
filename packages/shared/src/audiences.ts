/** Ad audiences: customer lists built from lead stages and site visits, kept in step on Meta and Google. */
import { z } from "zod";

export const AUDIENCE_PRESETS = ["won", "qualified", "bad", "site_pricing"] as const;
export type AudiencePreset = (typeof AUDIENCE_PRESETS)[number];

export const AUDIENCE_PLATFORMS = ["META", "GOOGLE"] as const;
export type AudiencePlatform = (typeof AUDIENCE_PLATFORMS)[number];

export interface AudiencePresetInfo {
  name: string;
  description: string;
  /** Built from site visitors, so only people who typed an email into a form on the tracked site can be included */
  site: boolean;
  /** Meant to be excluded from targeting rather than targeted */
  exclude: boolean;
}

export const AUDIENCE_PRESET_INFO: Record<AudiencePreset, AudiencePresetInfo> = {
  won: { name: "Won customers", description: "Leads marked won. Good for lookalikes, or to stop showing ads to people who already bought.", site: false, exclude: false },
  qualified: { name: "Qualified leads", description: "Leads marked qualified or won.", site: false, exclude: false },
  bad: { name: "Bad leads (exclude)", description: "Leads marked lost. Exclude them so the budget goes to better people.", site: false, exclude: true },
  site_pricing: {
    name: "Visited pricing, no lead",
    description: "Visitors who viewed a page whose address contains the path below, and never became a lead.",
    site: true,
    exclude: false,
  },
};

/** Meta needs this many matched people before an audience can be used in an ad set. */
export const META_AUDIENCE_MIN = 100;
/** How often each audience is brought up to date. */
export const AUDIENCE_SYNC_HOURS = 6;

export const audienceDefinitionSchema = z.object({
  /** site_pricing: part of the page address, e.g. "/pricing" */
  path: z.string().trim().min(1).max(200).regex(/^\//, "Start the path with /.").optional(),
  /** site_pricing: how far back visits count */
  days: z.number().int().min(1).max(180).optional(),
});
export type AudienceDefinition = z.infer<typeof audienceDefinitionSchema>;

export const createAudienceSchema = z.object({
  preset: z.enum(AUDIENCE_PRESETS),
  name: z.string().trim().min(1).max(100).optional(),
  definition: audienceDefinitionSchema.default({}),
  /** Our ad account ids (Meta or Google), one audience each */
  adAccountIds: z.array(z.string().min(1).max(50)).min(1, "Pick at least one ad account.").max(10),
  privacyAccepted: z.literal(true, { message: "Confirm that your privacy policy covers sharing customer data first." }),
  /** Google lists: the business confirms these people consented to ad user data and ad personalization */
  consentGranted: z.boolean().optional(),
});
export type CreateAudienceInput = z.input<typeof createAudienceSchema>;

export const updateAudienceSchema = z
  .object({ enabled: z.boolean().optional(), consentGranted: z.boolean().optional() })
  .refine((v) => v.enabled !== undefined || v.consentGranted !== undefined, "Nothing to change.");

export interface AudienceSyncDTO {
  id: string;
  status: "SUCCESS" | "FAILED" | "SKIPPED";
  added: number;
  removed: number;
  size: number;
  error: string | null;
  simulated: boolean;
  startedAt: string;
  /**
   * Google Data Manager API: how Google processed what this sync sent (checked later). REJECTED covers some or all
   * records; confirmed and rejected are record counts once known. Null when nothing needed checking.
   */
  google: { check: "PENDING" | "CONFIRMED" | "REJECTED" | "UNCONFIRMED"; confirmed: number | null; rejected: number | null; message: string | null } | null;
}

export interface AudienceDTO {
  id: string;
  preset: AudiencePreset;
  name: string;
  definition: AudienceDefinition;
  platform: AudiencePlatform;
  adAccountId: string;
  adAccountName: string | null;
  externalId: string | null;
  enabled: boolean;
  /** People in the list Google accepted (or not checked yet); those it rejected are left out */
  size: number;
  /** People Google rejected (not sent again unless their details change), with the most common reason */
  rejected: number;
  rejectReason: string | null;
  /** Of those, people whose removal Google rejected 3 times: no longer retried, probably still on Google's list */
  removalGivenUp: number;
  lastSyncAt: string | null;
  lastSyncStatus: AudienceSyncDTO["status"] | null;
  lastSyncError: string | null;
  pausedAt: string | null;
  pauseReason: string | null;
  simulated: boolean;
  /** Google: consent is sent as granted only when the business confirmed it */
  consentGranted: boolean;
  createdAt: string;
}

export interface AudiencesOverviewDTO {
  available: boolean;
  audiences: AudienceDTO[];
  /** dataManagerReady: the account's sign-in allowed the Data Manager API (always true for Meta and samples) */
  accounts: { id: string; name: string; platform: AudiencePlatform; sample: boolean; dataManagerReady: boolean }[];
  /** How this workspace uploads Customer Match lists (set on the Google Ads conversions card) */
  googleUploadApi: "DATA_MANAGER" | "GOOGLE_ADS";
}
