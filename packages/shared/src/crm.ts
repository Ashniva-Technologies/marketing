/** Two-way CRM sync (HubSpot, Zoho CRM, Salesforce, LeadSquared): shared types, inputs and stage mapping. */
import { z } from "zod";
import type { LeadStatus } from "./dto";
import { opsStatusDef, parseStatusTarget, salesStatusDef, type ParsedStatus } from "./lead-status-model";

export const CRM_PROVIDERS = ["HUBSPOT", "ZOHO", "SALESFORCE", "LEADSQUARED"] as const;
export type CrmProvider = (typeof CRM_PROVIDERS)[number];

export interface CrmProviderInfo {
  name: string;
  /** OAuth sign-in, or keys pasted by the user */
  connect: "oauth" | "keys";
  /** The CRM can call us when a record changes (besides the 15-minute poll) */
  webhooks: "auto" | "manual" | "none";
  /** What the value is read from by default */
  defaultValueField: string | null;
  blurb: string;
}

export const CRM_INFO: Record<CrmProvider, CrmProviderInfo> = {
  HUBSPOT: {
    name: "HubSpot",
    connect: "oauth",
    webhooks: "auto",
    defaultValueField: "amount",
    blurb: "New leads become contacts. Lifecycle stage, lead status and the deal stage and amount come back.",
  },
  ZOHO: {
    name: "Zoho CRM",
    connect: "oauth",
    webhooks: "auto",
    defaultValueField: "Amount",
    blurb: "New leads become Zoho leads. Lead status, and the stage and amount of the deal they convert to, come back.",
  },
  SALESFORCE: {
    name: "Salesforce",
    connect: "oauth",
    webhooks: "none",
    defaultValueField: "Amount",
    blurb: "New leads become Salesforce leads. Lead status, and the stage and amount of the opportunity they convert to, come back.",
  },
  LEADSQUARED: {
    name: "LeadSquared",
    connect: "keys",
    webhooks: "manual",
    defaultValueField: null,
    blurb: "New leads go in with source, campaign and medium. The lead stage (and a value field you pick) comes back.",
  },
};

/** LeadSquared API hosts by region (https://apidocs.leadsquared.com/api-host/). */
export const LEADSQUARED_HOSTS = [
  { host: "api.leadsquared.com", region: "Singapore" },
  { host: "api-us11.leadsquared.com", region: "United States" },
  { host: "api-in21.leadsquared.com", region: "India (Mumbai)" },
  { host: "api-in22.leadsquared.com", region: "India (Hyderabad)" },
  { host: "api-me61.leadsquared.com", region: "Middle East" },
  { host: "api-ir31.leadsquared.com", region: "Ireland" },
  { host: "api-ca12.leadsquared.com", region: "Canada" },
] as const;
export const LEADSQUARED_HOST_NAMES = LEADSQUARED_HOSTS.map((h) => h.host) as unknown as readonly [string, ...string[]];

export const leadSquaredConnectSchema = z
  .object({
    host: z.enum(LEADSQUARED_HOST_NAMES, { error: "Pick your LeadSquared region." }),
    accessKey: z.string().trim().min(8, "Paste the access key from Settings → API and Webhooks.").max(200),
    secretKey: z.string().trim().min(8, "Paste the secret key from Settings → API and Webhooks.").max(300),
  })
  .strict();

/** A stage a CRM record can be in. `key` is "<object>:<field>:<value>" so lead and deal stages never clash. */
export interface CrmStageOption {
  key: string;
  label: string;
  /** "lead" (contact / lead record) or "deal" (deal / opportunity). A deal's stage wins over its lead's. */
  object: "lead" | "deal";
  /** Group shown in the picker, e.g. "Lifecycle stage" or a pipeline name */
  group: string;
}

export const stageKey = (object: "lead" | "deal", field: string, value: string) => `${object}:${field}:${value}`;

/** What a CRM stage means here: one of the five stages, or a finer status such as "sales:NOT_REACHABLE" or "ops:PROFILE_SHARED". */
export type CrmStageTarget = LeadStatus | `${"sales" | "ops" | "service" | "payment"}:${string}`;
export type CrmStageMap = Record<string, CrmStageTarget>;
export const crmStageTargetSchema = z.string().refine((v) => parseStatusTarget(v) !== null, { message: "Choose one of our statuses." }) as unknown as z.ZodType<CrmStageTarget>;

export const crmSettingsSchema = z
  .object({
    pushEnabled: z.boolean().optional(),
    pullEnabled: z.boolean().optional(),
    writeBackEnabled: z.boolean().optional(),
    importEnabled: z.boolean().optional(),
    stageMap: z.record(z.string().min(1).max(200), crmStageTargetSchema).optional(),
    valueField: z.string().trim().max(100).regex(/^[A-Za-z0-9_.]*$/, "Use the field's API name.").nullable().optional(),
  })
  .strict();

/** "Bring in existing CRM leads": lead records created in the CRM in the last N days. */
export const CRM_IMPORT_DEFAULT_DAYS = 30;
export const CRM_IMPORT_MAX_DAYS = 365;
export const crmImportSchema = z
  .object({ days: z.number({ error: "Pick how many days." }).int().min(1, "Pick at least 1 day.").max(CRM_IMPORT_MAX_DAYS, `Pick at most ${CRM_IMPORT_MAX_DAYS} days.`) })
  .strict();

/** "Send existing leads": the days leads arrived in (default the last 90). */
export const CRM_BACKFILL_DEFAULT_DAYS = 90;
export const CRM_BACKFILL_MAX_DAYS = 730;
export const crmBackfillSchema = z
  .object({
    from: z.iso.date({ error: "Pick the first day." }),
    to: z.iso.date({ error: "Pick the last day." }),
  })
  .strict()
  .refine((v) => v.from <= v.to, { message: "The first day must be before the last day.", path: ["from"] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= CRM_BACKFILL_MAX_DAYS, { message: `Pick at most ${CRM_BACKFILL_MAX_DAYS} days.`, path: ["from"] });

/**
 * Write-back: the CRM stage to set for one of our statuses: the reverse of the stage map. Only stages of the given
 * object count, and only of the fields in `preferFields` when it is given (in that order of preference). When several
 * map to the status, the one the record is in now wins.
 */
export function stageForStatus(
  status: LeadStatus,
  map: CrmStageMap,
  opts: { object: "lead" | "deal"; preferFields?: string[]; current?: string | null; /** The lead's finer statuses: a CRM stage mapped to exactly one of them is preferred */ fine?: { salesStatus?: string | null; opsStatus?: string | null } },
): string | null {
  const ofObject = Object.entries(map).filter(([key]) => key.startsWith(`${opts.object}:`));
  const pick = (keys: string[]): string | null => {
    if (!keys.length) return null;
    if (opts.current && keys.includes(opts.current) && (!opts.preferFields?.length || opts.preferFields.includes(parseStageKey(opts.current).field))) return opts.current;
    for (const field of opts.preferFields ?? []) {
      const hit = keys.find((k) => k.split(":")[1] === field);
      if (hit) return hit;
    }
    return opts.preferFields?.length ? null : keys[0]!;
  };
  // The most specific word first: the operation status, then the sales status, then the five-stage one.
  for (const exact of [opts.fine?.opsStatus && `ops:${opts.fine.opsStatus}`, opts.fine?.salesStatus && `sales:${opts.fine.salesStatus}`]) {
    if (!exact) continue;
    const hit = pick(ofObject.filter(([, t]) => t === exact).map(([key]) => key));
    if (hit) return hit;
  }
  return pick(ofObject.filter(([, t]) => t === status).map(([key]) => key));
}

/** "<object>:<field>:<value>" back into its parts. */
export const parseStageKey = (key: string) => {
  const [object, field, ...rest] = key.split(":");
  return { object: object as "lead" | "deal", field: field ?? "", value: rest.join(":") };
};

const PATTERNS: [RegExp, LeadStatus][] = [
  [/closed ?won|\bwon\b|customer|converted|paid|enrolled|admitted|booked|deal closed|\bsale\b/i, "WON"],
  [/closed ?lost|\blost\b|unqualified|disqualified|junk|not interested|invalid|dead|rejected|spam|bad/i, "LOST"],
  [/qualified|sql|mql|opportunity|proposal|negotiation|demo|appointment|meeting|presentation|decision|contract|evangelist|prospect/i, "QUALIFIED"],
  [/not contacted|uncontacted/i, "NEW"],
  [/contacted|attempted|working|in progress|connected|follow|open deal|called|nurtur/i, "CONTACTED"],
  [/^new$|\bnew\b|open|subscriber|^lead$|not contacted|fresh|raw/i, "NEW"],
];

/** A first guess for one CRM stage, from its name. Null when nothing fits: that stage then changes nothing. */
export function suggestStatus(label: string): LeadStatus | null {
  for (const [re, status] of PATTERNS) if (re.test(label)) return status;
  return null;
}

/**
 * A finer guess for a workspace on the sales / operation statuses: "Not reachable" is sales:NOT_REACHABLE, "Profile shared" is
 * ops:PROFILE_SHARED. Null when the name only suggests one of the five stages.
 */
const FINE_PATTERNS: [RegExp, CrmStageTarget][] = [
  [/booking confirmed|booked|confirmed booking/i, "ops:BOOKING_CONFIRMED"],
  [/profile unavailable|unable to share|no profile/i, "ops:PROFILE_UNAVAILABLE"],
  [/profile shared/i, "ops:PROFILE_SHARED"],
  [/profile pending/i, "ops:PROFILE_PENDING"],
  [/profile (searching|search)/i, "ops:PROFILE_SEARCHING"],
  [/interview/i, "ops:INTERVIEW_SCHEDULED"],
  [/negotiat/i, "ops:NEGOTIATION"],
  [/awaiting booking/i, "ops:AWAITING_BOOKING_CONFIRMATION"],
  [/spam/i, "sales:SPAM"],
  [/duplicate/i, "sales:DUPLICATE"],
  [/invalid|wrong number|fake/i, "sales:INVALID"],
  [/not reachable|unreachable|no answer|not answering|ringing/i, "sales:NOT_REACHABLE"],
  [/contact attempted|attempted/i, "sales:CONTACT_ATTEMPTED"],
  [/requirement pending|details pending/i, "sales:REQUIREMENT_PENDING"],
  [/forwarded to ops|forwarded to operation|handed over/i, "sales:FORWARDED_TO_OPS"],
  [/future prospect|follow up later|call later|nurtur/i, "sales:FUTURE_PROSPECT"],
  [/closed lost|\blost\b/i, "sales:CLOSED_LOST"],
  [/qualified lead/i, "sales:QUALIFIED_LEAD"],
];

export function suggestTarget(label: string, opts: { fine?: boolean } = {}): CrmStageTarget | null {
  if (opts.fine) for (const [re, target] of FINE_PATTERNS) if (re.test(label)) return target;
  return suggestStatus(label);
}

/** First guesses for every stage that isn't mapped yet. `fine`: also suggest the sales / operation statuses. */
export function suggestStageMap(options: CrmStageOption[], current: CrmStageMap = {}, opts: { fine?: boolean } = {}): CrmStageMap {
  const out: CrmStageMap = { ...current };
  for (const o of options) {
    if (out[o.key]) continue;
    const s = suggestTarget(o.label, opts) ?? suggestTarget(o.key.split(":").slice(2).join(":"), opts);
    if (s) out[o.key] = s;
  }
  return out;
}

/**
 * Our status for a record, given its stage keys (deal / opportunity first, then the lead record's own fields).
 * The first mapped key wins; null when none is mapped. `status` is the stage the target implies (null for a service or
 * payment status, which never moves the stage); `target` says what to set.
 */
export function statusFromStages(stageKeys: string[], map: CrmStageMap): { status: LeadStatus | null; key: string; target: ParsedStatus } | null {
  for (const key of stageKeys) {
    const raw = map[key];
    const target = raw ? parseStatusTarget(raw) : null;
    if (!target) continue;
    const status = target.kind === "stage" ? target.stage : target.kind === "sales" ? salesStatusDef(target.key)?.stage : target.kind === "ops" ? opsStatusDef(target.key)?.stage : null;
    return { status: status ?? null, key, target };
  }
  return null;
}

export interface CrmConnectionDTO {
  id: string;
  provider: CrmProvider;
  accountName: string | null;
  status: "ACTIVE" | "EXPIRED" | "REVOKED" | "ERROR";
  pushEnabled: boolean;
  pullEnabled: boolean;
  writeBackEnabled: boolean;
  /** Leads created straight in the CRM come in as new leads (with the pull) */
  importEnabled: boolean;
  /** Only CRM leads created on or after this come in */
  importSince: string;
  /** Leads brought in from the CRM so far */
  importedLeads: number;
  stageMap: CrmStageMap;
  valueField: string | null;
  webhook: { url: string; secretSet: boolean; expiresAt: string | null } | null;
  lastPulledAt: string | null;
  lastPushedAt: string | null;
  lastError: string | null;
  pausedAt: string | null;
  pauseReason: string | null;
  linkedLeads: number;
  /** Changes waiting to be written back, and links whose write-back failed for good */
  writeBack: { pending: number; failed: number };
  /** "Send existing leads" */
  backfill: { status: "RUNNING" | "DONE" | "CANCELLED"; from: string; to: string; total: number; done: number; startedAt: string | null; finishedAt: string | null } | null;
  createdAt: string;
}

export interface CrmOverviewDTO {
  /** Which OAuth CRMs this server has client keys for */
  configured: Record<CrmProvider, boolean>;
  connections: CrmConnectionDTO[];
}

export interface CrmSyncLogDTO {
  id: string;
  createdAt: string;
  direction: string;
  outcome: string;
  leadId: string | null;
  externalId: string | null;
  message: string | null;
}
