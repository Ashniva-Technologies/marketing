/**
 * The pure part of a status change: given a lead and what was asked, which columns change, which timeline rows are
 * written and whether it is allowed. No database here, so every rule is a plain unit test. `changeLead` (lead-workflow.ts)
 * and the writers that keep their own transaction (portal, share link, inbound intake, CRM create) all use it, so the finer
 * fields can never drift from the marketing stage in `Lead.status`.
 */
import type { Lead, LeadStatus, Prisma } from "@ashniva/db";
import {
  DEPLOYED_SERVICE_STATUSES,
  deriveMarketingClass,
  deriveStage,
  fineFromStage,
  legacyToFine,
  lostAreaOf,
  lostReasonDef,
  lostReasonProblem,
  opsStatusDef,
  parseLostReason,
  parseOpsStatus,
  parsePaymentStatus,
  parseSalesStatus,
  parseServiceStatus,
  type OpsStatusKey,
  type PaymentStatusKey,
  type SalesStatusKey,
  type ServiceStatusKey,
} from "@ashniva/shared";

export type LeadStatusFields = Pick<
  Lead,
  | "status"
  | "salesStatus"
  | "opsStatus"
  | "serviceStatus"
  | "paymentStatus"
  | "lostReason"
  | "lostArea"
  | "lostRemarks"
  | "lostReasonMissing"
  | "quality"
  | "qualityOverride"
  | "qualifiedAt"
  | "forwardedAt"
  | "bookingConfirmedAt"
  | "deployedAt"
  | "paidAt"
  | "cancelledAfterBookingAt"
  | "lostAt"
  | "marketingClass"
  | "opsOutcome"
  | "duplicateOfLeadId"
  | "bookingValue"
  | "paidAmount"
  | "refundedAmount"
  | "refundPending"
  | "netCollections"
>;

const MONEY_FIELDS = ["bookingValue", "paidAmount", "refundedAmount", "refundPending", "netCollections"] as const;

/** What a caller asks for. Keys are the registry's; free text from a sender is parsed with `parseStatusInput` first. */
export interface StatusPatch {
  /** One of the five stages: translated into the finer status only if it changes the derived stage */
  status?: LeadStatus;
  salesStatus?: SalesStatusKey | null;
  opsStatus?: OpsStatusKey | null;
  serviceStatus?: ServiceStatusKey | null;
  paymentStatus?: PaymentStatusKey | null;
  lostReason?: string | null;
  lostRemarks?: string | null;
  duplicateOfLeadId?: string | null;
  bookingValue?: number | null;
  paidAmount?: number | null;
  /** What the CRM's billing says after refunds. Any of them may go down again. */
  refundedAmount?: number | null;
  refundPending?: number | null;
  netCollections?: number | null;
  /** The sender's own dates for milestones (a CRM knows when the booking was confirmed); used only for a milestone not set yet */
  milestones?: Partial<Record<"qualifiedAt" | "forwardedAt" | "bookingConfirmedAt" | "deployedAt" | "paidAt" | "cancelledAfterBookingAt" | "lostAt", Date | null>>;
}

/** A change that is not allowed. `code` is stable for clients. */
export class LeadChangeError extends Error {
  constructor(
    public readonly code: "lost_reason_required" | "invalid_status" | "invalid_lost_reason",
    message: string,
  ) {
    super(message);
  }
}

export interface PlanOptions {
  /** When it happened */
  at: Date;
  /** "strict" refuses a Closed Lost with no valid reason; "flag" (a CRM, webhook or portal) accepts it and marks it for review */
  lostReason: "strict" | "flag";
}

export type FieldEvent = { field: "stage" | "sales" | "ops" | "service" | "payment" | "lostReason"; from: string | null; to: string | null; lostReason?: string | null; remarks?: string | null };

export interface StatusPlan {
  /** Columns to write (only those that change) */
  data: Prisma.LeadUncheckedUpdateInput;
  stage: LeadStatus;
  stageChanged: boolean;
  /** Anything about the status model changed (the stage may not have) */
  fineChanged: boolean;
  events: FieldEvent[];
  /** Changed fields for the audit log, by column */
  changes: Record<string, { from: unknown; to: unknown }>;
}

const num = (v: unknown) => (v == null ? null : Number(v));
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Works out the change. Throws LeadChangeError for a refused one. */
export function planStatusChange(lead: LeadStatusFields, patch: StatusPatch, opts: PlanOptions): StatusPlan {
  const at = opts.at;
  let sales = lead.salesStatus as SalesStatusKey | null;
  let ops = lead.opsStatus as OpsStatusKey | null;
  let service = lead.serviceStatus as ServiceStatusKey | null;
  let payment = lead.paymentStatus as PaymentStatusKey | null;

  // The fine fields that were asked for directly win over a stage word sent with them.
  const finePatch = patch.salesStatus !== undefined || patch.opsStatus !== undefined;
  if (patch.salesStatus !== undefined) {
    if (patch.salesStatus !== null && !parseSalesStatus(patch.salesStatus)) throw new LeadChangeError("invalid_status", `Unknown sales status "${patch.salesStatus}".`);
    sales = patch.salesStatus;
  }
  if (patch.opsStatus !== undefined) {
    if (patch.opsStatus !== null && !parseOpsStatus(patch.opsStatus)) throw new LeadChangeError("invalid_status", `Unknown operation status "${patch.opsStatus}".`);
    ops = patch.opsStatus;
  }
  if (!finePatch && patch.status !== undefined) {
    const fine = legacyToFine(patch.status, { salesStatus: sales, opsStatus: ops, qualifiedAt: lead.qualifiedAt, status: lead.status });
    if (fine?.salesStatus) sales = fine.salesStatus;
    if (fine?.opsStatus) ops = fine.opsStatus;
  }
  // A lead that predates the model gets its finer status from the stage it holds; an operation status needs the lead to have been forwarded.
  if (!sales && !ops && (finePatch || (patch.status !== undefined && patch.status !== lead.status))) {
    const f = fineFromStage(patch.status ?? lead.status);
    sales = f.salesStatus;
    ops = f.opsStatus ?? null;
  } else if (ops && !sales) {
    sales = "FORWARDED_TO_OPS";
  }
  // Forwarding hands the same lead to operations: the operation side starts at "New Operation Lead".
  if (sales === "FORWARDED_TO_OPS" && !ops) ops = "NEW_OPERATION_LEAD";
  if (patch.serviceStatus !== undefined) {
    if (patch.serviceStatus !== null && !parseServiceStatus(patch.serviceStatus)) throw new LeadChangeError("invalid_status", `Unknown service status "${patch.serviceStatus}".`);
    service = patch.serviceStatus;
  }
  if (patch.paymentStatus !== undefined) {
    if (patch.paymentStatus !== null && !parsePaymentStatus(patch.paymentStatus)) throw new LeadChangeError("invalid_status", `Unknown payment status "${patch.paymentStatus}".`);
    payment = patch.paymentStatus;
  }

  const qualifiedAtForStage = lead.qualifiedAt;
  const stage = deriveStage({ salesStatus: sales, opsStatus: ops, qualifiedAt: qualifiedAtForStage, status: lead.status });
  const stageChanged = stage !== lead.status;

  // ── lost reason ──
  const closedLost = (ops ?? sales) === "CLOSED_LOST";
  const wasClosedLost = ((lead.opsStatus ?? lead.salesStatus) as string | null) === "CLOSED_LOST";
  let lostReason: string | null = lead.lostReason;
  let lostRemarks: string | null = lead.lostRemarks;
  let lostReasonMissing = lead.lostReasonMissing;
  if (patch.lostReason !== undefined) lostReason = patch.lostReason ? (parseLostReason(patch.lostReason) ?? patch.lostReason) : null;
  if (patch.lostRemarks !== undefined) lostRemarks = patch.lostRemarks?.trim() ? patch.lostRemarks.trim().slice(0, 500) : null;
  if (closedLost) {
    const problem = lostReasonProblem(lostReason, lostRemarks);
    const asked = !wasClosedLost || patch.lostReason !== undefined || patch.lostRemarks !== undefined;
    if (problem && asked) {
      if (opts.lostReason === "strict") throw new LeadChangeError(lostReason ? "invalid_lost_reason" : "lost_reason_required", problem);
      // An external writer's close is kept; the missing reason is flagged so staff can fill it in.
      if (lostReason && !lostReasonDef(lostReason)) lostReason = null;
      lostReasonMissing = true;
    } else if (!problem) {
      lostReasonMissing = false;
    }
  } else if (wasClosedLost) {
    // Re-opened: the reason belonged to the close.
    lostReason = null;
    lostRemarks = null;
    lostReasonMissing = false;
  }
  const lostArea = closedLost ? (lostReason ? lostAreaOf(lostReason) : "UNKNOWN") : null;

  const marketingClass = deriveMarketingClass({ salesStatus: sales, opsStatus: ops });
  const opsOutcome = opsStatusDef(ops)?.outcome ?? null;

  // ── milestones: set once, the first time each is reached ──
  const m: Record<string, Date> = {};
  if ((stage === "QUALIFIED" || stage === "WON") && !lead.qualifiedAt) m.qualifiedAt = at;
  if ((sales === "FORWARDED_TO_OPS" || ops) && !lead.forwardedAt) m.forwardedAt = at;
  if (ops === "BOOKING_CONFIRMED" && !lead.bookingConfirmedAt) m.bookingConfirmedAt = at;
  if (stage === "LOST" && !lead.lostAt) m.lostAt = at;
  if (service && (DEPLOYED_SERVICE_STATUSES as readonly string[]).includes(service) && !lead.deployedAt) m.deployedAt = at;
  // The first payment received, a part payment too: the same rule as the report's Paid count (paidWhere).
  if ((payment === "PAID" || payment === "PARTIAL" || Number(patch.paidAmount ?? 0) > 0) && !lead.paidAt) m.paidAt = at;
  const bookedAt = lead.bookingConfirmedAt ?? m.bookingConfirmedAt;
  const deployedAt = lead.deployedAt ?? m.deployedAt;
  if (service === "CANCELLED" && bookedAt && !deployedAt && !lead.cancelledAfterBookingAt) m.cancelledAfterBookingAt = at;
  // The sender's dates win for a milestone reached now, and fill one passed earlier that we never saw (a CRM read every few minutes
  // misses a lead that was Qualified and then marked Duplicate in between). A date already set is never moved.
  for (const [k, v] of Object.entries(patch.milestones ?? {}) as [keyof NonNullable<StatusPatch["milestones"]>, Date | null | undefined][]) {
    if (v && (k in m || !lead[k])) m[k] = v;
  }

  // ── Spam is a person's decision about quality; leaving it undoes that ──
  const quality: { quality?: "SPAM" | "VALID"; qualityOverride?: boolean } = {};
  if (sales === "SPAM" && lead.salesStatus !== "SPAM") Object.assign(quality, { quality: "SPAM", qualityOverride: true });
  else if (lead.salesStatus === "SPAM" && sales !== "SPAM" && lead.quality === "SPAM") Object.assign(quality, { quality: "VALID", qualityOverride: true });

  // Money the sender gave; what it did not send stays.
  const money = MONEY_FIELDS.flatMap((k) => (patch[k] === undefined ? [] : [{ k, v: patch[k] == null ? null : round2(patch[k]!) }]));

  // ── diff ──
  const changes: StatusPlan["changes"] = {};
  const events: FieldEvent[] = [];
  const diff = (key: string, from: unknown, to: unknown) => {
    if (from !== to) changes[key] = { from, to };
    return from !== to;
  };
  const lostNote = closedLost ? { lostReason, remarks: lostRemarks } : {};
  if (diff("status", lead.status, stage)) events.push({ field: "stage", from: lead.status, to: stage, ...lostNote });
  // A plain stage word (legacy writer) moves the finer fields along, but is one change on the timeline: the stage row.
  if (finePatch) {
    if (diff("salesStatus", lead.salesStatus, sales)) events.push({ field: "sales", from: lead.salesStatus, to: sales, ...(sales === "CLOSED_LOST" ? lostNote : {}) });
    if (diff("opsStatus", lead.opsStatus, ops)) events.push({ field: "ops", from: lead.opsStatus, to: ops, ...(ops === "CLOSED_LOST" ? lostNote : {}) });
  }
  if (diff("serviceStatus", lead.serviceStatus, service)) events.push({ field: "service", from: lead.serviceStatus, to: service });
  if (diff("paymentStatus", lead.paymentStatus, payment)) events.push({ field: "payment", from: lead.paymentStatus, to: payment });
  // A reason added later to an already closed lead is its own timeline row.
  if (diff("lostReason", lead.lostReason, lostReason) && closedLost && wasClosedLost) events.push({ field: "lostReason", from: lead.lostReason, to: lostReason, lostReason, remarks: lostRemarks });
  for (const { k, v } of money) diff(k, num(lead[k]), v);

  const data: Prisma.LeadUncheckedUpdateInput = { ...m, ...quality };
  const set = <K extends keyof Prisma.LeadUncheckedUpdateInput>(k: K, v: Prisma.LeadUncheckedUpdateInput[K], current: unknown) => {
    if (current !== v) data[k] = v;
  };
  set("status", stage, lead.status);
  set("salesStatus", sales, lead.salesStatus);
  set("opsStatus", ops, lead.opsStatus);
  set("serviceStatus", service, lead.serviceStatus);
  set("paymentStatus", payment, lead.paymentStatus);
  set("marketingClass", marketingClass, lead.marketingClass);
  set("opsOutcome", opsOutcome, lead.opsOutcome);
  set("lostReason", lostReason, lead.lostReason);
  set("lostRemarks", lostRemarks, lead.lostRemarks);
  set("lostArea", lostArea, lead.lostArea);
  set("lostReasonMissing", lostReasonMissing, lead.lostReasonMissing);
  if (patch.duplicateOfLeadId !== undefined) set("duplicateOfLeadId", patch.duplicateOfLeadId, lead.duplicateOfLeadId);
  for (const { k, v } of money) data[k] = v;

  const fineChanged = Object.keys(changes).some((k) => k !== "status");
  return { data, stage, stageChanged, fineChanged, events, changes };
}

/**
 * The columns a writer that only knows a new stage (portal rating, share link, CRM create, the inbound webhook) must also set,
 * so the finer fields follow. `lostReason` is for a close that came with one (the portal's "bad" rating).
 */
export function stageColumns(lead: LeadStatusFields, stage: LeadStatus, at = new Date(), lost?: { reason: string; remarks: string }): Prisma.LeadUncheckedUpdateInput {
  const plan = planStatusChange(lead, { status: stage, ...(lost ? { lostReason: lost.reason, lostRemarks: lost.remarks } : {}) }, { at, lostReason: "flag" });
  return plan.data;
}

/** An empty set of fine fields, for a lead that is about to be created. */
export const NEW_LEAD_FIELDS: LeadStatusFields = {
  status: "NEW",
  salesStatus: null,
  opsStatus: null,
  serviceStatus: null,
  paymentStatus: null,
  lostReason: null,
  lostArea: null,
  lostRemarks: null,
  lostReasonMissing: false,
  quality: "VALID",
  qualityOverride: false,
  qualifiedAt: null,
  forwardedAt: null,
  bookingConfirmedAt: null,
  deployedAt: null,
  paidAt: null,
  cancelledAfterBookingAt: null,
  lostAt: null,
  marketingClass: null,
  opsOutcome: null,
  duplicateOfLeadId: null,
  bookingValue: null,
  paidAmount: null,
  refundedAmount: null,
  refundPending: null,
  netCollections: null,
};
