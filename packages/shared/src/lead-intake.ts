/** Leads another system (a CRM, a website) sends in. */
import { z } from "zod";
import type { Platform } from "./platforms";

/** Leads that belong to no ad platform are grouped under this in the Leads screens. */
export const CRM_LEADS = "CRM";
export type LeadPlatform = Platform | typeof CRM_LEADS;

/** Where a source sends to. The key goes in the Authorization header, or after the last slash. */
export const LEAD_INTAKE_PATH = "/api/inbound/leads";
/** Most leads one request may carry. */
export const LEAD_INTAKE_MAX_BATCH = 100;
/** Most active sources one workspace may have (sources the app makes for itself do not count). */
export const LEAD_SOURCES_MAX = 20;
/**
 * Lead sources the app makes and uses itself (LANDING: the "Landing page" source its hosted forms feed; API: the Zapier / Make Developer API source). They take no
 * slot of LEAD_SOURCES_MAX and are not shown or managed under Integrations → Lead sources; their leads show as usual.
 */
export const INTERNAL_LEAD_SOURCE_KINDS = ["LANDING", "API"] as const;

export const createLeadSourceSchema = z.object({
  name: z.string().trim().min(2, "Give it a name, e.g. the CRM it comes from.").max(60, "Keep the name under 60 characters."),
});

/** Where Google Ads sends lead form submissions: this path, then the source's token. */
export const GOOGLE_LEAD_PATH = "/api/inbound/leads/google";

export interface LeadSourceDTO {
  id: string;
  name: string;
  /** CRM (default) or GOOGLE (a Google Ads lead form webhook) */
  kind: "CRM" | "GOOGLE";
  keyPrefix: string;
  createdAt: string;
  lastReceivedAt: string | null;
  /** Leads this source has added */
  leads: number;
}

export interface LeadSourceRequestDTO {
  id: string;
  createdAt: string;
  outcome: "CREATED" | "UPDATED" | "REJECTED";
  /** The sender's id for the lead */
  reference: string | null;
  message: string | null;
}

/** The key is only ever returned once, when the source is created. */
export interface CreatedLeadSourceDTO extends LeadSourceDTO {
  key: string;
}

export interface LeadIntakeResult {
  received: number;
  created: number;
  updated: number;
  rejected: number;
  results: { reference: string | null; outcome: LeadSourceRequestDTO["outcome"]; leadId: string | null; message: string | null }[];
}

/** Shown once when a Google webhook is created or rotated: `key` is the address token, `googleKey` the secret to paste into Google. */
export interface CreatedGoogleLeadSourceDTO extends CreatedLeadSourceDTO {
  googleKey: string;
}
