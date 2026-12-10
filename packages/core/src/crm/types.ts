/** What every CRM adapter (HubSpot, Zoho CRM, Salesforce, LeadSquared) does, in the app's own terms. */
import type { CrmProvider, CrmStageOption } from "@ashniva/shared";

/** A lead as it is written into the CRM. No value is invented: empty fields are left out. */
export interface CrmLeadPayload {
  /** Our lead id, stored in a custom field where the CRM has one */
  leadId: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  /** Where it came from in words, e.g. "Meta Ads (fb)", "Google Ads lead form", "Website" */
  source: string;
  platform: string | null;
  campaign: string | null;
  adName: string | null;
  formName: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; term: string | null; content: string | null };
  gclid: string | null;
  fbclid: string | null;
  createdTime: Date;
  /** A plain-text summary of all of the above, for the CRM's description / notes field */
  summary: string;
}

/** One changed CRM record, as the sync needs it. */
export interface CrmRecord {
  /** The contact / lead record id our lead is linked to. Null for a deal whose contact we only know by contactId / dealId. */
  externalId: string | null;
  /** The contact a lead was converted to (Zoho, Salesforce) */
  contactId?: string | null;
  /** The deal / opportunity */
  dealId?: string | null;
  /** Stage keys (see stageKey in @ashniva/shared), most important first */
  stageKeys: string[];
  /** The deal value (or the picked value field); null = not set / not read */
  value: number | null;
  modifiedAt: Date;
  email?: string | null;
  phone?: string | null;
  /** Our lead id, read back from the custom field */
  ourLeadId?: string | null;
  /** "lead" for the contact / lead record, "deal" for a deal / opportunity */
  object: "lead" | "deal";
}

export interface CrmContext {
  accessToken: string;
  /** Salesforce instance_url, Zoho api_domain, LeadSquared host */
  apiBase: string | null;
  /** LeadSquared keys */
  keys?: { accessKey: string; secretKey: string } | null;
  valueField: string | null;
}

export interface CrmTokens {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
  apiBase?: string | null;
}

export interface CrmChanges {
  records: CrmRecord[];
  /** Where the next pull starts: the last modified time read (or `since` when nothing changed) */
  cursor: Date;
}

export interface CrmAdapter {
  provider: CrmProvider;
  /** Our id, then email, then phone. The CRM's own record id, or null. */
  findExisting(ctx: CrmContext, lead: CrmLeadPayload): Promise<string | null>;
  /** Creates the record; a duplicate the CRM itself spots is returned as { linked: true }. */
  createLead(ctx: CrmContext, lead: CrmLeadPayload): Promise<{ id: string; linked: boolean }>;
  listStages(ctx: CrmContext): Promise<CrmStageOption[]>;
  /** Records changed since `since` (lead records and deals), oldest first, at most a few pages per call. */
  changesSince(ctx: CrmContext, since: Date): Promise<CrmChanges>;
  /** OAuth CRMs: a fresh access token. */
  refresh?(refreshToken: string, authBase: string | null): Promise<CrmTokens>;
}
