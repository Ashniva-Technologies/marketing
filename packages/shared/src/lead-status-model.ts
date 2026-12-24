/**
 * The sales / operation status model, in one place. Web, API, core, the CRM sync, Zapier docs and studio SQL all read it.
 *
 * `Lead.status` (NEW / CONTACTED / QUALIFIED / WON / LOST) stays the "marketing stage": what conversions, ROI, audiences and
 * scoring count. It is derived from the finer fields by `deriveStage()`. The finer fields are plain text keys validated here,
 * not Postgres enums, so a new value never needs a migration. Keys are the same UPPER_SNAKE keys the Carelix CRM uses.
 */
import { LEAD_STATUSES, type LeadStatus } from "./dto";

// ───────────────────────── Marketing classes and stages ─────────────────────────

export const MARKETING_CLASSES = ["New", "Pending", "Contacted", "Qualified", "Nurturing", "Lost", "Invalid", "Spam", "Duplicate"] as const;
export type MarketingClass = (typeof MARKETING_CLASSES)[number];

/** Classes that are not genuine enquiries: out of the "genuine leads" count (Invalid, Spam, Duplicate). */
export const GENUINE_EXCLUDED_CLASSES: readonly MarketingClass[] = ["Invalid", "Spam", "Duplicate"];

export const OPS_OUTCOMES = ["Qualified", "In Progress", "In Progress – Alert", "Won", "Nurturing", "Lost"] as const;
export type OpsOutcome = (typeof OPS_OUTCOMES)[number];

/** Stages that count as "qualified" in every report (a won lead was qualified first). */
export const QUALIFIED_STAGES = ["QUALIFIED", "WON"] as const satisfies readonly LeadStatus[];
export const isQualifiedStage = (status: string | null | undefined): boolean => status === "QUALIFIED" || status === "WON";
/** The same list as a SQL fragment body for `l.status IN (...)` (constants only, never user input). */
export const QUALIFIED_STAGES_SQL = QUALIFIED_STAGES.map((s) => `'${s}'`).join(", ");
/** Stages that mean the team reached the person at least once (the speed-to-lead "contacted" counter). */
export const CONTACTED_OR_LATER_STAGES = ["CONTACTED", "QUALIFIED", "WON"] as const satisfies readonly LeadStatus[];

// ───────────────────────── Sales statuses ─────────────────────────

export interface SalesStatusDef {
  key: string;
  label: string;
  classification: MarketingClass;
  stage: LeadStatus;
  /** Still being worked (not Closed Lost, Invalid, Spam or Duplicate). */
  open: boolean;
}

export const SALES_STATUSES = [
  { key: "NEW_LEAD", label: "New Lead", classification: "New", stage: "NEW", open: true },
  { key: "CONTACT_ATTEMPTED", label: "Contact Attempted", classification: "Pending", stage: "CONTACTED", open: true },
  { key: "NOT_REACHABLE", label: "Not Reachable", classification: "Pending", stage: "CONTACTED", open: true },
  { key: "CONTACTED", label: "Contacted", classification: "Contacted", stage: "CONTACTED", open: true },
  { key: "REQUIREMENT_PENDING", label: "Requirement Pending", classification: "Pending", stage: "CONTACTED", open: true },
  { key: "QUALIFIED_LEAD", label: "Qualified Lead", classification: "Qualified", stage: "QUALIFIED", open: true },
  { key: "FORWARDED_TO_OPS", label: "Forwarded to Operations", classification: "Qualified", stage: "QUALIFIED", open: true },
  { key: "FUTURE_PROSPECT", label: "Future Prospect", classification: "Nurturing", stage: "CONTACTED", open: true },
  { key: "CLOSED_LOST", label: "Closed Lost", classification: "Lost", stage: "LOST", open: false },
  { key: "INVALID", label: "Invalid Lead", classification: "Invalid", stage: "LOST", open: false },
  { key: "SPAM", label: "Spam Lead", classification: "Spam", stage: "LOST", open: false },
  { key: "DUPLICATE", label: "Duplicate Lead", classification: "Duplicate", stage: "LOST", open: false },
] as const satisfies readonly SalesStatusDef[];
export type SalesStatusKey = (typeof SALES_STATUSES)[number]["key"];
export const SALES_STATUS_KEYS = SALES_STATUSES.map((s) => s.key) as SalesStatusKey[];

// ───────────────────────── Operation statuses ─────────────────────────

export interface OpsStatusDef {
  key: string;
  label: string;
  outcome: OpsOutcome;
  stage: LeadStatus;
  /** Shown with an alert (Profile Unavailable) */
  alert?: boolean;
  /** On-call and visit services may skip this profile-sharing stage */
  skippable?: boolean;
}

export const OPS_STATUSES = [
  { key: "NEW_OPERATION_LEAD", label: "New Operation Lead", outcome: "Qualified", stage: "QUALIFIED" },
  { key: "REQUIREMENT_CONFIRMED", label: "Requirement Confirmed", outcome: "Qualified", stage: "QUALIFIED" },
  { key: "PROFILE_SEARCHING", label: "Profile Searching", outcome: "In Progress", stage: "QUALIFIED", skippable: true },
  { key: "PROFILE_PENDING", label: "Profile Pending", outcome: "In Progress", stage: "QUALIFIED", skippable: true },
  { key: "PROFILE_UNAVAILABLE", label: "Profile Unavailable", outcome: "In Progress – Alert", stage: "QUALIFIED", alert: true },
  { key: "PROFILE_SHARED", label: "Profile Shared", outcome: "In Progress", stage: "QUALIFIED", skippable: true },
  { key: "AWAITING_CUSTOMER_RESPONSE", label: "Awaiting Customer Response", outcome: "In Progress", stage: "QUALIFIED", skippable: true },
  { key: "INTERVIEW_SCHEDULED", label: "Interview Scheduled", outcome: "In Progress", stage: "QUALIFIED", skippable: true },
  { key: "PROFILE_REJECTED", label: "Profile Rejected", outcome: "In Progress", stage: "QUALIFIED", skippable: true },
  { key: "PROFILE_SELECTED", label: "Profile Selected", outcome: "In Progress", stage: "QUALIFIED", skippable: true },
  { key: "NEGOTIATION", label: "Negotiation", outcome: "In Progress", stage: "QUALIFIED" },
  { key: "AWAITING_BOOKING_CONFIRMATION", label: "Awaiting Booking Confirmation", outcome: "In Progress", stage: "QUALIFIED" },
  { key: "BOOKING_CONFIRMED", label: "Booking Confirmed", outcome: "Won", stage: "WON" },
  { key: "FUTURE_PROSPECT", label: "Future Prospect", outcome: "Nurturing", stage: "QUALIFIED" },
  { key: "CLOSED_LOST", label: "Closed Lost", outcome: "Lost", stage: "LOST" },
] as const satisfies readonly OpsStatusDef[];
export type OpsStatusKey = (typeof OPS_STATUSES)[number]["key"];
export const OPS_STATUS_KEYS = OPS_STATUSES.map((s) => s.key) as OpsStatusKey[];

// ───────────────────────── Lost reasons, areas ─────────────────────────

export const RESPONSIBLE_AREAS = ["PRICING", "SALES", "OPERATIONS", "CUSTOMER", "SALES_OPERATIONS", "SERVICE_COVERAGE", "COMMERCIAL", "REVIEW_REQUIRED", "UNKNOWN"] as const;
export type ResponsibleArea = (typeof RESPONSIBLE_AREAS)[number];
export const RESPONSIBLE_AREA_LABELS: Record<ResponsibleArea, string> = {
  PRICING: "Pricing",
  SALES: "Sales",
  OPERATIONS: "Operations",
  CUSTOMER: "Customer",
  SALES_OPERATIONS: "Sales / Operations",
  SERVICE_COVERAGE: "Service coverage",
  COMMERCIAL: "Commercial",
  REVIEW_REQUIRED: "Review required",
  UNKNOWN: "Not recorded",
};
/** Failures the business can fix itself, against the ones outside its hands (the document's "marketing vs internal" view). */
export const INTERNAL_AREAS: readonly ResponsibleArea[] = ["SALES", "OPERATIONS", "SALES_OPERATIONS", "PRICING"];

export interface LostReasonDef {
  key: string;
  label: string;
  area: ResponsibleArea;
  requiresRemarks?: boolean;
}

export const LOST_REASONS = [
  { key: "PRICE_TOO_HIGH", label: "Price too high", area: "PRICING" },
  { key: "CHOSE_COMPETITOR", label: "Customer chose competitor", area: "SALES" },
  { key: "NO_SUITABLE_PROFILE", label: "No suitable profile available", area: "OPERATIONS" },
  { key: "STAFF_UNAVAILABLE_IN_LOCATION", label: "Staff unavailable in location", area: "OPERATIONS" },
  { key: "PROFILE_REJECTED_BY_CUSTOMER", label: "Profile rejected by customer", area: "OPERATIONS" },
  { key: "DELAY_IN_RESPONSE", label: "Delay in response", area: "SALES" },
  { key: "DELAY_IN_PROFILE_SHARING", label: "Delay in profile sharing", area: "OPERATIONS" },
  { key: "REQUIREMENT_CANCELLED", label: "Customer requirement cancelled", area: "CUSTOMER" },
  { key: "ARRANGED_INDEPENDENTLY", label: "Customer arranged service independently", area: "CUSTOMER" },
  { key: "NOT_REACHABLE_AFTER_FOLLOW_UPS", label: "Customer not reachable after follow-ups", area: "SALES_OPERATIONS" },
  { key: "SERVICE_NOT_AVAILABLE_IN_LOCATION", label: "Service not available in location", area: "SERVICE_COVERAGE" },
  { key: "PAYMENT_TERMS_NOT_ACCEPTED", label: "Payment terms not accepted", area: "COMMERCIAL" },
  { key: "OTHER", label: "Other – mandatory remarks", area: "REVIEW_REQUIRED", requiresRemarks: true },
] as const satisfies readonly LostReasonDef[];
export type LostReasonKey = (typeof LOST_REASONS)[number]["key"];
export const LOST_REASON_KEYS = LOST_REASONS.map((r) => r.key) as LostReasonKey[];
export const LOST_REMARKS_MIN = 5;

// ───────────────────────── Service, payment, conversion levels ─────────────────────────

export const SERVICE_STATUSES = [
  { key: "DEPLOYMENT_PENDING", label: "Deployment Pending" },
  { key: "DEPLOYMENT_SCHEDULED", label: "Deployment Scheduled" },
  { key: "ONGOING", label: "Ongoing" },
  { key: "TEMPORARILY_PAUSED", label: "Temporarily Paused" },
  { key: "REPLACEMENT_REQUIRED", label: "Replacement Required" },
  { key: "COMPLETED", label: "Completed" },
  { key: "DISCONTINUED", label: "Discontinued" },
  { key: "CANCELLED", label: "Cancelled" },
] as const;
export type ServiceStatusKey = (typeof SERVICE_STATUSES)[number]["key"];
export const SERVICE_STATUS_KEYS = SERVICE_STATUSES.map((s) => s.key) as ServiceStatusKey[];
/** Service statuses that mean the service has really started (Successful Deployment). */
export const DEPLOYED_SERVICE_STATUSES: readonly ServiceStatusKey[] = ["ONGOING", "TEMPORARILY_PAUSED", "REPLACEMENT_REQUIRED", "COMPLETED", "DISCONTINUED"];

export const PAYMENT_STATUSES = [
  { key: "UNPAID", label: "Unpaid" },
  { key: "PARTIAL", label: "Part paid" },
  { key: "PAID", label: "Paid" },
  { key: "REFUNDED", label: "Refunded" },
] as const;
export type PaymentStatusKey = (typeof PAYMENT_STATUSES)[number]["key"];
export const PAYMENT_STATUS_KEYS = PAYMENT_STATUSES.map((s) => s.key) as PaymentStatusKey[];

/** The document's four conversion levels. Only the first two are sent to ad platforms; the others are reported (owner decision). */
export const CONVERSION_LEVELS = [
  { key: "QUALIFIED", label: "Qualified", meaning: "The lead is qualified (sales or operation)", sendsToAds: true },
  { key: "WON", label: "Won (Booking Confirmed)", meaning: "Operation status is Booking Confirmed", sendsToAds: true },
  { key: "DEPLOYED", label: "Successful Deployment", meaning: "The service has started", sendsToAds: false },
  { key: "PAID", label: "Paid Customer", meaning: "Payment received", sendsToAds: false },
] as const;
export type ConversionLevelKey = (typeof CONVERSION_LEVELS)[number]["key"];

/** The conversion levels a lead has reached, with the date of each. A level is reached once and stays (a later cancellation is reported on its own, not taken back). */
export function conversionLevelsReached(lead: {
  status: LeadStatus;
  qualifiedAt?: Date | string | null;
  bookingConfirmedAt?: Date | string | null;
  deployedAt?: Date | string | null;
  paidAt?: Date | string | null;
  paidAmount?: number | null;
}): { key: ConversionLevelKey; at: Date | null }[] {
  const d = (v: Date | string | null | undefined) => (v ? new Date(v) : null);
  const out: { key: ConversionLevelKey; at: Date | null }[] = [];
  if (isQualifiedStage(lead.status) || lead.qualifiedAt) out.push({ key: "QUALIFIED", at: d(lead.qualifiedAt) });
  if (lead.status === "WON" || lead.bookingConfirmedAt) out.push({ key: "WON", at: d(lead.bookingConfirmedAt) });
  if (lead.deployedAt) out.push({ key: "DEPLOYED", at: d(lead.deployedAt) });
  if (lead.paidAt || (lead.paidAmount ?? 0) > 0) out.push({ key: "PAID", at: d(lead.paidAt) });
  return out;
}

/** The soonest of a lead's open follow-up times, or null. */
export function nextFollowUpOf(dueDates: (Date | string)[]): Date | null {
  let best: Date | null = null;
  for (const v of dueDates) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime()) && (!best || d < best)) best = d;
  }
  return best;
}

/** Where a lead stands on follow-ups, for the list filter and its chips. */
export const FOLLOW_UP_FILTERS = ["overdue", "today", "upcoming", "none"] as const;
export type FollowUpFilter = (typeof FOLLOW_UP_FILTERS)[number];

export const CUSTOMER_TYPES = ["FIRST_TIME", "EXISTING", "PREVIOUSLY_UNCONVERTED"] as const;
export const LEAD_TYPES = ["NEW_ENQUIRY", "REPEAT_REQUIREMENT", "CROSS_SELLING", "REACTIVATED"] as const;
export const REQUIREMENT_TYPES = ["SAME_SERVICE", "NEW_SERVICE"] as const;
export const PREFERRED_STAFF = ["SAME_STAFF", "NEW_STAFF", "NO_PREFERENCE"] as const;
export const ENQUIRY_SOURCES = ["GOOGLE", "META", "DIRECT", "REFERRAL", "OTHER"] as const;

/** Per-workspace switch: SIMPLE keeps today's five-stage UI, SALES_OPS shows the sales / operation vocabulary. */
export const STATUS_MODELS = ["SIMPLE", "SALES_OPS"] as const;
export type StatusModel = (typeof STATUS_MODELS)[number];

// ───────────────────────── Lookups ─────────────────────────

const salesByKey = new Map<string, SalesStatusDef>(SALES_STATUSES.map((s) => [s.key, s]));
const opsByKey = new Map<string, OpsStatusDef>(OPS_STATUSES.map((s) => [s.key, s]));
const reasonByKey = new Map<string, LostReasonDef>(LOST_REASONS.map((r) => [r.key, r]));

export const salesStatusDef = (key: string | null | undefined) => (key ? salesByKey.get(key) : undefined);
export const opsStatusDef = (key: string | null | undefined) => (key ? opsByKey.get(key) : undefined);
export const lostReasonDef = (key: string | null | undefined) => (key ? reasonByKey.get(key) : undefined);
export const lostAreaOf = (reason: string | null | undefined): ResponsibleArea => lostReasonDef(reason)?.area ?? "UNKNOWN";

/** Colour family per marketing stage, shared by the badges in the leads list and detail. */
export const STAGE_TONE: Record<LeadStatus, "slate" | "blue" | "amber" | "green" | "red"> = { NEW: "slate", CONTACTED: "blue", QUALIFIED: "amber", WON: "green", LOST: "red" };

// ───────────────────────── Derivation ─────────────────────────

export interface StageInput {
  salesStatus?: string | null;
  opsStatus?: string | null;
  /** Future Prospect is Qualified when the lead was ever qualified, else Contacted */
  qualifiedAt?: Date | string | null;
  /** The stored stage, used when no fine status is set */
  status?: LeadStatus | null;
}

/**
 * The marketing stage. The operation status governs once set; otherwise the sales status. Service and payment status never
 * change it (a discontinued or cancelled service leaves a Won lead Won).
 */
export function deriveStage(lead: StageInput): LeadStatus {
  const o = opsStatusDef(lead.opsStatus);
  if (o) return o.stage;
  const s = salesStatusDef(lead.salesStatus);
  if (!s) return lead.status ?? "NEW";
  if (s.key === "FUTURE_PROSPECT") return lead.qualifiedAt ? "QUALIFIED" : "CONTACTED";
  return s.stage;
}

/** The classification stored for filters and SQL: the ops outcome when in operations, else the sales class. */
export function deriveMarketingClass(lead: Pick<StageInput, "salesStatus" | "opsStatus">): MarketingClass | OpsOutcome | null {
  const o = opsStatusDef(lead.opsStatus);
  if (o) return o.outcome;
  return salesStatusDef(lead.salesStatus)?.classification ?? null;
}

/** Is this lead a genuine enquiry (not Invalid, Spam or Duplicate)? A lead with no sales status is genuine. */
export function isGenuine(lead: Pick<StageInput, "salesStatus">): boolean {
  const c = salesStatusDef(lead.salesStatus)?.classification;
  return !c || !GENUINE_EXCLUDED_CLASSES.includes(c);
}

/** Closing a lead as lost (sales or operation) needs a reason. Invalid, Spam and Duplicate are their own reason. */
export const needsLostReason = (salesStatus: string | null | undefined, opsStatus: string | null | undefined): boolean => (opsStatus ?? salesStatus) === "CLOSED_LOST";

/** An error text when the reason is missing / unknown / lacks remarks, else null. */
export function lostReasonProblem(reason: string | null | undefined, remarks: string | null | undefined): string | null {
  const def = lostReasonDef(reason);
  if (!def) return "Choose why the lead was lost.";
  if ("requiresRemarks" in def && def.requiresRemarks && (remarks ?? "").trim().length < LOST_REMARKS_MIN) return `Add remarks (at least ${LOST_REMARKS_MIN} characters) when the reason is Other.`;
  return null;
}

// ───────────────────────── Legacy five stages ─────────────────────────

/**
 * What a write of one of the five old stages means in the fine fields. Returns null when the lead's derived stage already
 * equals the target, so a CRM re-sending "CONTACTED" never overwrites "Not Reachable".
 */
export function legacyToFine(target: LeadStatus, lead: StageInput): { salesStatus?: SalesStatusKey; opsStatus?: OpsStatusKey } | null {
  if (deriveStage(lead) === target) return null;
  const inOps = !!lead.opsStatus;
  switch (target) {
    case "NEW":
      return { salesStatus: "NEW_LEAD" };
    case "CONTACTED":
      return { salesStatus: "CONTACTED" };
    case "QUALIFIED":
      return inOps ? { opsStatus: "REQUIREMENT_CONFIRMED" } : { salesStatus: "QUALIFIED_LEAD" };
    case "WON":
      return { salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED" };
    case "LOST":
      return inOps ? { opsStatus: "CLOSED_LOST" } : { salesStatus: "CLOSED_LOST" };
  }
}

/** The fine fields for a lead that only has a stored stage (the backfill and the "SIMPLE" workspace mirror). */
export function fineFromStage(status: LeadStatus): { salesStatus: SalesStatusKey; opsStatus?: OpsStatusKey } {
  switch (status) {
    case "NEW":
      return { salesStatus: "NEW_LEAD" };
    case "CONTACTED":
      return { salesStatus: "CONTACTED" };
    case "QUALIFIED":
      return { salesStatus: "QUALIFIED_LEAD" };
    case "WON":
      return { salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED" };
    case "LOST":
      return { salesStatus: "CLOSED_LOST" };
  }
}

// ───────────────────────── Parsing what a sender writes ─────────────────────────

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/[-_\s]+/g, " ");

const salesLookup = new Map<string, SalesStatusKey>();
for (const s of SALES_STATUSES) {
  salesLookup.set(norm(s.key), s.key);
  salesLookup.set(norm(s.label), s.key);
}
const opsLookup = new Map<string, OpsStatusKey>();
for (const s of OPS_STATUSES) {
  opsLookup.set(norm(s.key), s.key);
  opsLookup.set(norm(s.label), s.key);
}
const serviceLookup = new Map<string, ServiceStatusKey>(SERVICE_STATUSES.flatMap((s) => [[norm(s.key), s.key] as const, [norm(s.label), s.key] as const]));
const paymentLookup = new Map<string, PaymentStatusKey>(PAYMENT_STATUSES.flatMap((s) => [[norm(s.key), s.key] as const, [norm(s.label), s.key] as const]));
const reasonLookup = new Map<string, LostReasonKey>(LOST_REASONS.flatMap((r) => [[norm(r.key), r.key] as const, [norm(r.label), r.key] as const]));

export const parseSalesStatus = (input: string | null | undefined): SalesStatusKey | null => salesLookup.get(norm(input)) ?? null;
export const parseOpsStatus = (input: string | null | undefined): OpsStatusKey | null => opsLookup.get(norm(input)) ?? null;
export const parseServiceStatus = (input: string | null | undefined): ServiceStatusKey | null => serviceLookup.get(norm(input)) ?? null;
export const parsePaymentStatus = (input: string | null | undefined): PaymentStatusKey | null => paymentLookup.get(norm(input)) ?? null;
export const parseLostReason = (input: string | null | undefined): LostReasonKey | null => reasonLookup.get(norm(input)) ?? null;

export type ParsedStatus =
  | { kind: "stage"; stage: LeadStatus }
  | { kind: "sales"; key: SalesStatusKey }
  | { kind: "ops"; key: OpsStatusKey }
  | { kind: "service"; key: ServiceStatusKey }
  | { kind: "payment"; key: PaymentStatusKey };

/**
 * A status word from a sender: one of the five stages, a sales or operation key, or a label ("Profile Shared",
 * "profile_shared"), ignoring case and spacing. The five stages win, so today's senders keep today's meaning
 * ("contacted" is the stage). Null when it is none of them.
 */
export function parseStatusInput(input: string | null | undefined): ParsedStatus | null {
  const n = norm(input);
  if (!n) return null;
  const stage = n.toUpperCase();
  if ((LEAD_STATUSES as readonly string[]).includes(stage)) return { kind: "stage", stage: stage as LeadStatus };
  const sales = salesLookup.get(n);
  const ops = opsLookup.get(n);
  // "Closed Lost" and "Future Prospect" exist on both sides; the operation side wins when asked in an operation context only.
  if (sales) return { kind: "sales", key: sales };
  if (ops) return { kind: "ops", key: ops };
  return null;
}

/**
 * A mapping target: one of the five stages, or a prefixed fine key ("sales:QUALIFIED_LEAD", "ops:PROFILE_SHARED",
 * "service:ONGOING", "payment:PAID"). Used by status maps and CRM stage maps. Null when invalid.
 */
export function parseStatusTarget(target: string | null | undefined): ParsedStatus | null {
  const t = (target ?? "").trim();
  if (!t) return null;
  const colon = t.indexOf(":");
  if (colon < 0) return (LEAD_STATUSES as readonly string[]).includes(t.toUpperCase()) ? { kind: "stage", stage: t.toUpperCase() as LeadStatus } : null;
  const prefix = t.slice(0, colon).toLowerCase();
  const rest = t.slice(colon + 1);
  if (prefix === "sales") return salesLookup.has(norm(rest)) ? { kind: "sales", key: salesLookup.get(norm(rest))! } : null;
  if (prefix === "ops") return opsLookup.has(norm(rest)) ? { kind: "ops", key: opsLookup.get(norm(rest))! } : null;
  if (prefix === "service") return serviceLookup.has(norm(rest)) ? { kind: "service", key: serviceLookup.get(norm(rest))! } : null;
  if (prefix === "payment") return paymentLookup.has(norm(rest)) ? { kind: "payment", key: paymentLookup.get(norm(rest))! } : null;
  return null;
}

export const formatStatusTarget = (p: ParsedStatus): string => (p.kind === "stage" ? p.stage : `${p.kind}:${p.key}`);

/** Every valid mapping target, grouped for a picker. */
export function statusTargetGroups(): { group: string; options: { value: string; label: string }[] }[] {
  return [
    { group: "Stage", options: LEAD_STATUSES.map((s) => ({ value: s, label: s[0] + s.slice(1).toLowerCase() })) },
    { group: "Sales status", options: SALES_STATUSES.map((s) => ({ value: `sales:${s.key}`, label: s.label })) },
    { group: "Operation status", options: OPS_STATUSES.map((s) => ({ value: `ops:${s.key}`, label: s.label })) },
    { group: "Service status", options: SERVICE_STATUSES.map((s) => ({ value: `service:${s.key}`, label: s.label })) },
    { group: "Payment status", options: PAYMENT_STATUSES.map((s) => ({ value: `payment:${s.key}`, label: s.label })) },
  ];
}

/** The vocabulary as one JSON object (GET /api/v1/lead-statuses, Zapier dynamic dropdowns). */
export function statusRegistry() {
  return {
    stages: LEAD_STATUSES,
    marketingClasses: MARKETING_CLASSES,
    salesStatuses: SALES_STATUSES.map((s) => ({ key: s.key, label: s.label, class: s.classification, stage: s.stage })),
    opsStatuses: OPS_STATUSES.map((s) => ({ key: s.key, label: s.label, outcome: s.outcome, stage: s.stage })),
    serviceStatuses: SERVICE_STATUSES.map((s) => ({ key: s.key, label: s.label })),
    paymentStatuses: PAYMENT_STATUSES.map((s) => ({ key: s.key, label: s.label })),
    lostReasons: LOST_REASONS.map((r) => ({ key: r.key, label: r.label, area: r.area })),
    responsibleAreas: RESPONSIBLE_AREAS,
    conversionLevels: CONVERSION_LEVELS,
  };
}
