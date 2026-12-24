/** Leads another system (a CRM, a website) sends in. */
import { z } from "zod";
import { parseStatusTarget } from "./lead-status-model";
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

/** What a source's own fields can be pointed at. */
export const LEAD_MAP_TARGETS = [
  "id",
  "name",
  "firstName",
  "lastName",
  "email",
  "phone",
  "status",
  "note",
  "source",
  "campaignName",
  "createdAt",
  "value",
  // Sales / operation status model (shared/lead-status-model.ts)
  "salesStatus",
  "opsStatus",
  "serviceStatus",
  "paymentStatus",
  "lostReason",
  "lostRemarks",
  "followUpAt",
  "bookingValue",
  "paidAmount",
  "refundedAmount",
  "refundPending",
  "netCollections",
] as const;
export type LeadMapTarget = (typeof LEAD_MAP_TARGETS)[number];
export const LEAD_MAP_LABELS: Record<LeadMapTarget, string> = {
  id: "Lead id",
  name: "Full name",
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  status: "Status / stage",
  note: "Note",
  source: "Source",
  campaignName: "Campaign",
  createdAt: "Created date",
  value: "Deal value",
  salesStatus: "Sales status",
  opsStatus: "Operation status",
  serviceStatus: "Service status",
  paymentStatus: "Payment status",
  lostReason: "Lost reason",
  lostRemarks: "Lost remarks",
  followUpAt: "Next follow-up",
  bookingValue: "Booking value",
  paidAmount: "Paid amount",
  refundedAmount: "Refunded amount",
  refundPending: "Refund pending",
  netCollections: "Net collections (after refunds)",
};

/**
 * Where a status word of the sender's can be sent: one of our five stages (NEW ... LOST), or one finer status written with
 * its kind in front: "sales:QUALIFIED_LEAD", "ops:PROFILE_SHARED", "service:ONGOING", "payment:PAID".
 */
export const statusTargetSchema = z.string().trim().max(60).refine((v) => parseStatusTarget(v) !== null, { message: "Choose one of our statuses." });

/** `fields`: our field -> where to find it in the sender's JSON (a dotted path like "contact.mobile"). `statusMap`: their stage text -> ours. */
export const leadFieldMapSchema = z
  .object({
    fields: z.partialRecord(z.enum(LEAD_MAP_TARGETS), z.string().trim().min(1).max(200)).default({}),
    statusMap: z.record(z.string().trim().min(1).max(60), statusTargetSchema).default({}),
  })
  .strict();
export type LeadFieldMap = z.infer<typeof leadFieldMapSchema>;

/** Where and how to read leads from a CRM's own API. */
export const PULL_FORMATS = ["iso", "unix", "unix_ms"] as const;

const httpsAddress = (what: string) => z.string().trim().min(8, `Paste the full address of ${what}.`).max(1000).refine((v) => /^https:\/\//i.test(v), "The address must start with https://");

/**
 * How we prove who we are to the CRM: a key in a header, or, when `tokenUrl` is set, a login first. The login sends
 * `tokenBody` to `tokenUrl` (with {{secret}} replaced by the saved secret), takes the token from `tokenPath` in the answer
 * and sends `authPrefix + token` in the header.
 */
const crmAuthShape = {
  authHeader: z.string().trim().regex(/^[A-Za-z0-9-]{1,60}$/, "Header names use letters, digits and dashes, like Authorization or X-Api-Key.").optional(),
  /** The secret: a key such as "Bearer abc123", or with a login the client secret or password. Stored encrypted and never shown again. */
  authValue: z.string().trim().max(2000).optional(),
  tokenUrl: httpsAddress("the CRM's login (token) endpoint").optional(),
  tokenBody: z.string().max(2000).optional(),
  tokenFormat: z.enum(["form", "json"]).default("form"),
  tokenPath: z.string().trim().max(100).default("access_token"),
  authPrefix: z.string().max(30).default("Bearer "),
};

export const HTTP_BODY_METHODS = ["GET", "POST"] as const;
export const pullConfigSchema = z
  .object({
    url: httpsAddress("the CRM's leads endpoint"),
    ...crmAuthShape,
    /** GET (default) or POST, for CRMs that search with a request body */
    method: z.enum(HTTP_BODY_METHODS).default("GET"),
    /** JSON sent with a POST. {{since}}, {{page}}, {{pageSize}} and {{cursor}} are replaced; put quotes around text ones. */
    bodyTemplate: z.string().max(4000).optional(),
    /** Where the list of leads is in the response: "data.items". Empty when the response itself is the list. */
    listPath: z.string().trim().max(200).default(""),
    /** Query parameter that asks only for leads changed since the last read, e.g. "updated_since". */
    sinceParam: z.string().trim().max(60).optional(),
    sinceFormat: z.enum(PULL_FORMATS).default("iso"),
    pageParam: z.string().trim().max(60).optional(),
    pageSizeParam: z.string().trim().max(60).optional(),
    pageSize: z.number().int().min(10).max(200).default(100),
    firstPage: z.number().int().min(0).max(1).default(1),
    /** Cursor paging: the parameter to send, and where the next cursor is in the answer. */
    cursorParam: z.string().trim().max(60).optional(),
    nextCursorPath: z.string().trim().max(200).optional(),
    /** Link paging: where the full address of the next page is in the answer. */
    nextLinkPath: z.string().trim().max(200).optional(),
    everyMinutes: z.number().int().min(1).max(1440).default(30),
  })
  .strict();
export type PullConfigInput = z.infer<typeof pullConfigSchema>;
/** What is kept in the database (no secret). */
export type PullConfig = Omit<PullConfigInput, "authValue">;

/** Our stage words: what to call each of them in the CRM. */
export const writeStatusOutSchema = z.record(statusTargetSchema, z.string().trim().max(60));

export const WRITE_METHODS = ["PATCH", "PUT", "POST"] as const;
/** Sending a lead's stage, value or note back to the CRM record it came from. */
export const writeConfigSchema = z
  .object({
    /** The record's address; {{id}} is the CRM's own id for the lead */
    url: httpsAddress("the CRM's update endpoint"),
    method: z.enum(WRITE_METHODS).default("PATCH"),
    /** JSON sent. {{status}}, {{value}}, {{note}}, {{name}}, {{email}}, {{phone}} and {{id}} are replaced; put quotes around text ones, none around {{value}}. */
    bodyTemplate: z.string().trim().min(2, "Write the JSON to send, for example {\"stage\": \"{{status}}\"}").max(4000),
    statusOut: writeStatusOutSchema.default({}),
    /** Use the key and login of the "read the CRM" settings (only for a source that reads the CRM) */
    sameAuth: z.boolean().default(true),
    ...crmAuthShape,
  })
  .strict();
export type WriteConfigInput = z.infer<typeof writeConfigSchema>;
export type WriteConfig = Omit<WriteConfigInput, "authValue">;

export const WRITE_FIELDS = ["status", "value", "note", "name", "email", "phone", "id"] as const;

export const createPullSourceSchema = z.object({
  name: createLeadSourceSchema.shape.name,
  pull: pullConfigSchema,
  fieldMap: leadFieldMapSchema.optional(),
});

/** Where Google Ads sends lead form submissions: this path, then the source's token. */
export const GOOGLE_LEAD_PATH = "/api/inbound/leads/google";

export interface LeadSourceDTO {
  id: string;
  name: string;
  /** CRM (default: it sends to us), GOOGLE (a Google Ads lead form webhook) or PULL (we read the CRM's own API) */
  kind: "CRM" | "GOOGLE" | "PULL";
  fieldMap: LeadFieldMap | null;
  pull: LeadSourcePullDTO | null;
  /** Sending changes back to the CRM, when set up */
  write: LeadSourceWriteDTO | null;
  keyPrefix: string;
  createdAt: string;
  lastReceivedAt: string | null;
  /** Leads this source has added */
  leads: number;
}

export interface LeadSourcePullDTO extends Omit<PullConfig, "url"> {
  /** Host and path only: the query string may carry something private */
  url: string;
  hasSecret: boolean;
  lastRunAt: string | null;
  lastError: string | null;
  paused: boolean;
}

export interface LeadSourceWriteDTO extends Omit<WriteConfig, "url"> {
  url: string;
  hasSecret: boolean;
  lastAt: string | null;
  lastError: string | null;
}

/** What would be sent for a sample lead, shown before anything is saved. */
export interface WritePreviewDTO {
  ok: boolean;
  message: string | null;
  method: string;
  url: string;
  body: string;
}

/** How one sample would be read, shown before anything is saved. */
export interface LeadMapPreviewDTO {
  ok: boolean;
  /** Why it would be refused */
  message: string | null;
  read: { name: string | null; email: string | null; phone: string | null; status: string | null; salesStatus?: string | null; opsStatus?: string | null; lostReason?: string | null; value: number | null; note: string | null; source: string | null; campaignName: string | null; reference: string | null } | null;
  /** Answers kept as form answers because nothing in the mapping or the usual names claimed them */
  extra: string[];
}

export interface PullTestDTO {
  ok: boolean;
  message: string | null;
  /** How many leads the first page had */
  found: number;
  /** The first lead, as the CRM sent it (long values cut) */
  sample: unknown;
  preview: LeadMapPreviewDTO | null;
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

// ───────── The Carelix CRM feed (v2) ─────────

/** The Carelix marketing feed that carries the sales / operation status layer (GET /marketing-feed/v2/leads). v1 has no such fields. */
export const isCarelixFeedV2 = (url: string | null | undefined) => /\/marketing-feed\/v2\/(leads|operation-leads)(\/|\?|$)/i.test(url ?? "");

/** How to read the feed's answer: the list is in `data`, the next page in `meta.nextCursor`, the key in X-Api-Key. */
export const CARELIX_FEED_V2_PULL = {
  listPath: "data",
  authHeader: "X-Api-Key",
  sinceParam: "updatedSince",
  cursorParam: "cursor",
  nextCursorPath: "meta.nextCursor",
  pageSizeParam: "perPage",
  pageSize: 100,
} as const;

/**
 * The field map for the feed: the marketing stage comes from `stage` (NEW / CONTACTED / QUALIFIED / WON / LOST, worked out by the
 * CRM: Won only from Booking Confirmed), and the finer statuses, lost reason and dates are read by their own names. The feed
 * carries no phone number or email, so a lead from it never has one.
 */
export const CARELIX_FEED_V2_FIELD_MAP: LeadFieldMap = {
  fields: { status: "stage" },
  statusMap: { new: "NEW", contacted: "CONTACTED", qualified: "QUALIFIED", won: "WON", lost: "LOST" },
};
