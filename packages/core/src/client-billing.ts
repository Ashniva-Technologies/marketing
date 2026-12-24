/**
 * Agency-to-client billing (the agency invoicing its own clients; the product's own plans live in
 * entitlements/plans). Monthly drafts from each client's fee setup, GST invoices with numbers per
 * financial year, credit notes, payments the agency records by hand, reminders, and profit per client.
 *
 * Money never moves through us: invoices show the agency's own UPI ID and bank account, which the
 * agency typed in (stored encrypted). There is no payment link: no Razorpay setup for the agency's
 * own account exists in this product (the Razorpay keys here are the product's, for its own plans).
 */
import { num, prisma, type Invoice, type InvoiceLine, type InvoicePayment, type Prisma } from "@ashniva/db";
import {
  DEFAULT_GST_RATE,
  DEFAULT_REMINDER_DAYS,
  DEFAULT_SAC,
  EXPORT_PLACE,
  amountInWords,
  dayDiff,
  dueDateFor,
  dueReminder,
  feeLines,
  financialYear,
  formatInvoiceNumber,
  invoiceShareText,
  invoiceStatus,
  invoiceTotals,
  monthBounds,
  monthRange,
  placeOfSupplyFor,
  previousMonth,
  profitMonth,
  round2,
  supplyType as supplyTypeOf,
  upiLink,
  money as formatMoney,
  type AgencyBillingDTO,
  type ClientBillingDTO,
  type ClientFeeDTO,
  type FeeConfig,
  type InvoiceDTO,
  type InvoiceListItemDTO,
  type InvoiceStatus,
  type LineDraft,
  type PayToDTO,
  type PerformanceUnit,
  type ProfitMonth,
  type SupplyType,
  type TaxMode,
  QUALIFIED_STAGES,
} from "@ashniva/shared";
import { audit } from "./audit";
import { decryptSecret, encryptSecret } from "./crypto";
import { convert, fxContext } from "./fx";
import { renderInvoicePdf, type InvoiceParty } from "./invoice-pdf";
import { esc, sendMail } from "./mailer";
import { notify } from "./notifications";
import { dayInZone } from "./spend";

export class BillingError extends Error {
  constructor(
    message: string,
    public readonly code = "BILLING_ERROR",
    public readonly status = 400,
  ) {
    super(message);
    this.name = "BillingError";
  }
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const BILLING_ROLES = ["OWNER", "ADMIN"] as const;

// ───────── Payment details (encrypted) ─────────

export function readPayTo(enc: string | null | undefined): PayToDTO {
  if (!enc) return { upiId: null, bank: null };
  try {
    const v = JSON.parse(decryptSecret(enc)) as PayToDTO;
    return { upiId: v.upiId ?? null, bank: v.bank ?? null };
  } catch {
    return { upiId: null, bank: null };
  }
}

export const writePayTo = (p: PayToDTO): string | null => (p.upiId || p.bank ? encryptSecret(JSON.stringify(p)) : null);

// ───────── Profiles ─────────

type AgencyRow = NonNullable<Awaited<ReturnType<typeof prisma.agencyBillingProfile.findUnique>>>;
type ClientRow = NonNullable<Awaited<ReturnType<typeof prisma.clientBillingProfile.findUnique>>>;
type FeeRow = Awaited<ReturnType<typeof prisma.clientFee.findMany>>[number];

export function agencyDTO(a: AgencyRow | null, logoUrl: string | null): AgencyBillingDTO {
  const payTo = readPayTo(a?.payToEnc);
  return {
    configured: Boolean(a),
    legalName: a?.legalName ?? "",
    gstin: a?.gstin ?? null,
    pan: a?.pan ?? null,
    addressLine1: a?.addressLine1 ?? "",
    addressLine2: a?.addressLine2 ?? null,
    city: a?.city ?? "",
    postalCode: a?.postalCode ?? null,
    stateCode: a?.stateCode ?? "",
    country: a?.country ?? "India",
    email: a?.email ?? null,
    phone: a?.phone ?? null,
    currency: a?.currency ?? "INR",
    invoicePrefix: a?.invoicePrefix ?? "INV",
    creditNotePrefix: a?.creditNotePrefix ?? "CN",
    defaultSac: a?.defaultSac ?? DEFAULT_SAC,
    gstRate: a ? num(a.gstRate) : DEFAULT_GST_RATE,
    roundTotal: a?.roundTotal ?? true,
    lutNumber: a?.lutNumber ?? null,
    notes: a?.notes ?? null,
    terms: a?.terms ?? null,
    remindersEnabled: a?.remindersEnabled ?? true,
    reminderDays: a?.reminderDays ?? DEFAULT_REMINDER_DAYS,
    upiId: payTo.upiId,
    bank: payTo.bank
      ? { accountName: payTo.bank.accountName, accountNumberMasked: `•••• ${payTo.bank.accountNumber.slice(-4)}`, ifsc: payTo.bank.ifsc, bankName: payTo.bank.bankName, branch: payTo.bank.branch, swift: payTo.bank.swift }
      : null,
    logoUrl,
    paymentLinks: false,
  };
}

/** What still stops the agency from issuing invoices. */
export function agencyProblems(a: AgencyRow | null, taxMode?: TaxMode): string[] {
  if (!a) return ["Add your agency's billing details (legal name, address, state)."];
  const out: string[] = [];
  if (!a.legalName || !a.addressLine1 || !a.city || !a.stateCode) out.push("Complete your agency's legal name and address.");
  if ((taxMode ?? "GST") !== "NONE" && !a.gstin) out.push("Add your GSTIN, or bill this client with “No GST”.");
  if (taxMode === "EXPORT_LUT" && !a.lutNumber) out.push("Add your LUT number for exports without GST.");
  return out;
}

export function clientDTO(c: ClientRow | null): ClientBillingDTO | null {
  if (!c) return null;
  return {
    configured: true,
    legalName: c.legalName,
    gstin: c.gstin,
    addressLine1: c.addressLine1,
    addressLine2: c.addressLine2,
    city: c.city,
    postalCode: c.postalCode,
    stateCode: c.stateCode,
    country: c.country,
    placeOfSupply: c.placeOfSupply,
    currency: c.currency,
    taxMode: c.taxMode,
    paymentTermsDays: c.paymentTermsDays,
    billingEmails: c.billingEmails,
    contactName: c.contactName,
    contactPhone: c.contactPhone,
    autoDraft: c.autoDraft,
    draftDay: c.draftDay,
    showInPortal: c.showInPortal,
    remindersEnabled: c.remindersEnabled,
    notes: c.notes,
  };
}

/**
 * A starting point from what the client onboarding wizard collected (business name, GSTIN, address,
 * billing email), for a workspace that has no billing profile yet. Nothing is saved until the agency does.
 */
export async function suggestedClientProfile(workspaceId: string): Promise<ClientBillingDTO | null> {
  const [ws, biz] = await Promise.all([
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, currency: true } }),
    prisma.clientBusinessProfile.findUnique({ where: { workspaceId } }).catch(() => null),
  ]);
  if (!ws) return null;
  const gstin = biz?.gstin?.trim().toUpperCase() || null;
  const state = gstin?.slice(0, 2) ?? "";
  const india = !biz?.country || biz.country === "IN";
  return {
    configured: false,
    legalName: biz?.legalName || biz?.businessName || ws.name,
    gstin,
    addressLine1: biz?.billingAddress ?? "",
    addressLine2: null,
    city: biz?.city ?? "",
    postalCode: null,
    stateCode: state,
    country: india ? "India" : (biz?.country ?? "India"),
    placeOfSupply: india ? null : EXPORT_PLACE,
    currency: biz?.currency || ws.currency,
    taxMode: india ? "GST" : "EXPORT_LUT",
    paymentTermsDays: 15,
    billingEmails: biz?.billingEmail ? [biz.billingEmail] : [],
    contactName: null,
    contactPhone: null,
    autoDraft: true,
    draftDay: 2,
    showInPortal: true,
    remindersEnabled: true,
    notes: null,
  };
}

export function feeDTO(f: FeeRow): ClientFeeDTO {
  return {
    id: f.id,
    kind: f.kind,
    label: f.label,
    amount: f.amount == null ? null : num(f.amount),
    percent: f.percent == null ? null : num(f.percent),
    minAmount: f.minAmount == null ? null : num(f.minAmount),
    maxAmount: f.maxAmount == null ? null : num(f.maxAmount),
    unit: (f.unit as PerformanceUnit | null) ?? null,
    startDate: day(f.startDate),
    endDate: day(f.endDate),
    prorate: f.prorate,
    taxable: f.taxable,
    sacCode: f.sacCode,
    active: f.active,
    billedInvoiceId: f.billedInvoiceId,
  };
}

// ───────── Activity for a period ─────────

/** Spend (in `currency`) and qualified / won leads per day of [from, to] for a workspace. */
export async function periodActivity(workspaceId: string, from: string, to: string, currency: string) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId }, select: { id: true, currency: true } });
  const spendByDay: Record<string, number> = {};
  if (accounts.length) {
    const rows = await prisma.metricDaily.groupBy({
      by: ["adAccountId", "date"],
      where: { adAccountId: { in: accounts.map((a) => a.id) }, level: "CAMPAIGN", date: { gte: asDate(from), lte: asDate(to) } },
      _sum: { spend: true },
    });
    const fx = await fxContext(currency, accounts, { from, to });
    for (const r of rows) {
      const d = day(r.date)!;
      spendByDay[d] = (spendByDay[d] ?? 0) + num(r._sum.spend) * fx.accountFactor(r.adAccountId, d);
    }
  }
  // Leads that came in during the period and the team marked good (or won). Spam and abandoned forms never count.
  const pad = 2 * 86_400_000;
  const leads = await prisma.lead.findMany({
    where: { workspaceId, isPartial: false, quality: { not: "SPAM" }, status: { in: [...QUALIFIED_STAGES] }, createdTime: { gte: new Date(asDate(from).getTime() - pad), lte: new Date(asDate(to).getTime() + 86_400_000 + pad) } },
    select: { createdTime: true, status: true },
  });
  const qualifiedByDay: Record<string, number> = {};
  const wonByDay: Record<string, number> = {};
  for (const l of leads) {
    const d = dayInZone(l.createdTime, ws.timezone);
    if (d < from || d > to) continue;
    qualifiedByDay[d] = (qualifiedByDay[d] ?? 0) + 1;
    if (l.status === "WON") wonByDay[d] = (wonByDay[d] ?? 0) + 1;
  }
  return { spendByDay, qualifiedByDay, wonByDay };
}

// ───────── Drafts ─────────

const toFeeConfig = (f: FeeRow): FeeConfig => {
  const d = feeDTO(f);
  return { id: d.id, kind: d.kind, label: d.label, amount: d.amount, percent: d.percent, minAmount: d.minAmount, maxAmount: d.maxAmount, unit: d.unit, startDate: d.startDate, endDate: d.endDate, prorate: d.prorate, taxable: d.taxable, sacCode: d.sacCode };
};

/** Lines for a month from the client's active fees. */
export async function linesForMonth(workspaceId: string, month: string): Promise<LineDraft[]> {
  const profile = await prisma.clientBillingProfile.findUnique({ where: { workspaceId }, include: { fees: { where: { active: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] } } });
  if (!profile) throw new BillingError("Set up this client's billing details first.", "BILLING_NOT_SET_UP");
  const agency = await prisma.agencyBillingProfile.findUnique({ where: { orgId: profile.orgId } });
  const { start, end } = monthBounds(month);
  const activity = await periodActivity(workspaceId, start, end, profile.currency);
  const billed = new Set(profile.fees.filter((f) => f.billedInvoiceId).map((f) => f.id));
  return feeLines(profile.fees.map(toFeeConfig), { start, end }, activity, {
    currency: profile.currency,
    defaultSac: agency?.defaultSac,
    billedOneTimeIds: billed,
    formatMoney: (n) => formatMoney(n, profile.currency, { decimals: 2 }),
  });
}

interface TaxContext {
  taxMode: TaxMode;
  supply: SupplyType;
  placeOfSupply: string | null;
  gstRate: number;
  roundTotal: boolean;
  currency: string;
}

async function taxContext(workspaceId: string): Promise<TaxContext> {
  const client = await prisma.clientBillingProfile.findUnique({ where: { workspaceId } });
  if (!client) throw new BillingError("Set up this client's billing details first.", "BILLING_NOT_SET_UP");
  const agency = await prisma.agencyBillingProfile.findUnique({ where: { orgId: client.orgId } });
  const pos = client.taxMode === "NONE" ? null : placeOfSupplyFor({ gstin: client.gstin, stateCode: client.stateCode, placeOfSupply: client.placeOfSupply, taxMode: client.taxMode });
  return {
    taxMode: client.taxMode,
    supply: supplyTypeOf(client.taxMode, agency?.stateCode ?? null, pos),
    placeOfSupply: pos,
    gstRate: agency ? num(agency.gstRate) : DEFAULT_GST_RATE,
    roundTotal: agency?.roundTotal ?? true,
    currency: client.currency,
  };
}

const lineRows = (lines: LineDraft[]) =>
  lines.map((l, i) => ({
    position: i,
    kind: l.kind,
    feeId: l.feeId,
    description: l.description,
    sacCode: l.sacCode,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    amount: round2(l.quantity * l.unitPrice),
    taxable: l.taxable,
    note: l.note,
  }));

const totalsData = (lines: LineDraft[], t: Pick<TaxContext, "supply" | "gstRate" | "roundTotal">) => {
  const x = invoiceTotals(lines, t.supply, t.gstRate, t.roundTotal);
  return { subtotal: x.subtotal, taxableValue: x.taxableValue, cgst: x.cgst, sgst: x.sgst, igst: x.igst, roundOff: x.roundOff, total: x.total, feeRevenue: x.feeRevenue };
};

/** A new draft invoice: built from the fees for `month`, or blank. The worker's monthly drafts carry a periodKey. */
export async function createDraftInvoice(p: { workspaceId: string; month: string | null; userId: string | null; auto?: boolean }) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: p.workspaceId }, select: { orgId: true } });
  const tax = await taxContext(p.workspaceId);
  const lines = p.month ? await linesForMonth(p.workspaceId, p.month) : [];
  const bounds = p.month ? monthBounds(p.month) : null;
  return prisma.invoice.create({
    data: {
      orgId: ws.orgId,
      workspaceId: p.workspaceId,
      kind: "INVOICE",
      status: "DRAFT",
      periodKey: p.auto && p.month ? p.month : null,
      periodStart: bounds ? asDate(bounds.start) : null,
      periodEnd: bounds ? asDate(bounds.end) : null,
      currency: tax.currency,
      taxMode: tax.taxMode,
      supplyType: tax.supply,
      placeOfSupply: tax.placeOfSupply,
      gstRate: tax.gstRate,
      roundTotal: tax.roundTotal,
      ...totalsData(lines, tax),
      autoGenerated: Boolean(p.auto),
      createdById: p.userId,
      lines: { create: lineRows(lines) },
    },
  });
}

/** Replaces a draft's lines (and dates/notes) and recomputes it with the client's current tax setup. */
export async function updateDraft(
  invoiceId: string,
  input: { lines?: LineDraft[]; periodStart?: string | null; periodEnd?: string | null; issueDate?: string | null; dueDate?: string | null; notes?: string | null; remindersPaused?: boolean },
) {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: { orderBy: { position: "asc" } } } });
  if (inv.status !== "DRAFT") {
    // Issued invoices are fixed; only reminders can be paused or resumed.
    if (input.lines || input.periodStart !== undefined || input.periodEnd !== undefined || input.issueDate !== undefined || input.dueDate !== undefined || input.notes !== undefined) {
      throw new BillingError("An issued invoice can't be changed. Issue a credit note, or void it if nothing was paid.", "INVOICE_LOCKED", 409);
    }
    return prisma.invoice.update({ where: { id: invoiceId }, data: { remindersPaused: input.remindersPaused ?? inv.remindersPaused } });
  }
  const tax = await taxContext(inv.workspaceId);
  const lines: LineDraft[] =
    input.lines ?? inv.lines.map((l) => ({ kind: l.kind as LineDraft["kind"], feeId: l.feeId, description: l.description, sacCode: l.sacCode, quantity: num(l.quantity), unitPrice: num(l.unitPrice), taxable: l.taxable, note: l.note }));
  const dateField = (v: string | null | undefined, current: Date | null) => (v === undefined ? current : v ? asDate(v) : null);
  return prisma.$transaction(async (tx) => {
    if (input.lines) {
      await tx.invoiceLine.deleteMany({ where: { invoiceId } });
      await tx.invoiceLine.createMany({ data: lineRows(lines).map((l) => ({ ...l, invoiceId })) });
    }
    return tx.invoice.update({
      where: { id: invoiceId },
      data: {
        currency: tax.currency,
        taxMode: tax.taxMode,
        supplyType: tax.supply,
        placeOfSupply: tax.placeOfSupply,
        gstRate: tax.gstRate,
        roundTotal: tax.roundTotal,
        ...totalsData(lines, tax),
        periodStart: dateField(input.periodStart, inv.periodStart),
        periodEnd: dateField(input.periodEnd, inv.periodEnd),
        issueDate: dateField(input.issueDate, inv.issueDate),
        dueDate: dateField(input.dueDate, inv.dueDate),
        notes: input.notes === undefined ? inv.notes : input.notes,
        remindersPaused: input.remindersPaused ?? inv.remindersPaused,
      },
    });
  });
}

/** Rebuilds a draft's lines from the fee setup for its period (after spend synced or fees changed). */
export async function regenerateDraft(invoiceId: string) {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  if (inv.status !== "DRAFT") throw new BillingError("Only a draft can be rebuilt.", "INVOICE_LOCKED", 409);
  if (!inv.periodStart) throw new BillingError("This draft has no billing month to rebuild from.");
  const lines = await linesForMonth(inv.workspaceId, day(inv.periodStart)!.slice(0, 7));
  return updateDraft(invoiceId, { lines });
}

// ───────── Issue, number, snapshot ─────────

/** The next number in a series for a financial year; gap-free, safe under concurrent issues. */
async function nextSequence(tx: Prisma.TransactionClient, orgId: string, series: string, fy: string): Promise<number> {
  const rows = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "invoice_sequences" ("orgId", "series", "fy", "last") VALUES (${orgId}, ${series}, ${fy}, 1)
    ON CONFLICT ("orgId", "series", "fy") DO UPDATE SET "last" = "invoice_sequences"."last" + 1
    RETURNING "last"`;
  return Number(rows[0]!.last);
}

const addressLines = (p: { addressLine1: string; addressLine2: string | null; city: string; postalCode: string | null; country: string }) =>
  [p.addressLine1, p.addressLine2, [p.city, p.postalCode].filter(Boolean).join(" "), p.country !== "India" ? p.country : null].filter((l): l is string => Boolean(l));

function supplierParty(a: AgencyRow): InvoiceParty {
  return { legalName: a.legalName, gstin: a.gstin, pan: a.pan, address: addressLines(a), stateCode: a.stateCode, email: a.email, phone: a.phone };
}
function buyerParty(c: ClientRow): InvoiceParty {
  return { legalName: c.legalName, gstin: c.gstin, address: addressLines(c), stateCode: c.country === "India" ? c.stateCode : null, email: c.billingEmails[0] ?? null, phone: c.contactPhone };
}

export async function issueInvoice(invoiceId: string, p: { userId: string | null; issueDate?: string | null }) {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: true, workspace: { select: { timezone: true } } } });
  if (inv.status !== "DRAFT") throw new BillingError("This invoice is already issued.", "INVOICE_LOCKED", 409);
  if (inv.lines.length === 0) throw new BillingError("Add at least one line before issuing.");
  if (num(inv.total) <= 0) throw new BillingError("The invoice total must be more than zero.");
  const client = await prisma.clientBillingProfile.findUnique({ where: { workspaceId: inv.workspaceId } });
  if (!client) throw new BillingError("Set up this client's billing details first.", "BILLING_NOT_SET_UP");
  const agency = await prisma.agencyBillingProfile.findUnique({ where: { orgId: inv.orgId } });
  const problems = agencyProblems(agency, client.taxMode);
  if (problems.length) throw new BillingError(problems.join(" "), "AGENCY_BILLING_INCOMPLETE");
  // Recompute with today's tax setup so what's issued matches what was reviewed.
  await updateDraft(invoiceId, {});
  const today = dayInZone(new Date(), inv.workspace.timezone);
  const issueDate = p.issueDate ?? day(inv.issueDate) ?? today;
  const fy = financialYear(issueDate);
  const dueDate = day(inv.dueDate) && day(inv.dueDate)! >= issueDate ? day(inv.dueDate)! : dueDateFor(issueDate, client.paymentTermsDays);
  const issued = await prisma.$transaction(async (tx) => {
    const seq = await nextSequence(tx, inv.orgId, "INV", fy);
    const number = formatInvoiceNumber(agency!.invoicePrefix, fy, seq);
    const row = await tx.invoice.update({
      where: { id: invoiceId, status: "DRAFT" },
      data: {
        status: "ISSUED",
        number,
        fy,
        issueDate: asDate(issueDate),
        dueDate: asDate(dueDate),
        supplier: supplierParty(agency!) as unknown as Prisma.InputJsonValue,
        buyer: buyerParty(client) as unknown as Prisma.InputJsonValue,
        payToEnc: agency!.payToEnc,
        terms: agency!.terms,
        notes: inv.notes ?? agency!.notes,
        issuedById: p.userId,
        issuedAt: new Date(),
      },
    });
    const oneTime = inv.lines.filter((l) => l.kind === "ONE_TIME" && l.feeId).map((l) => l.feeId!);
    if (oneTime.length) await tx.clientFee.updateMany({ where: { id: { in: oneTime }, workspaceId: inv.workspaceId }, data: { billedInvoiceId: invoiceId } });
    return row;
  });
  await refreshInvoiceStatus(issued.id);
  return issued;
}

/** Settled (payments + TDS), credited (issued credit notes) and the status that follows. */
export async function refreshInvoiceStatus(invoiceId: string, now = new Date()) {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { payments: true, creditNotes: { where: { status: { not: "VOID" } } }, workspace: { select: { timezone: true } } } });
  if (inv.kind === "CREDIT_NOTE") return inv;
  const settled = round2(inv.payments.reduce((s, p) => s + num(p.amount) + num(p.tdsAmount), 0));
  const credited = round2(inv.creditNotes.reduce((s, c) => s + num(c.total), 0));
  const status = invoiceStatus({ status: inv.status as InvoiceStatus, total: num(inv.total), credited, settled, dueDate: day(inv.dueDate) }, dayInZone(now, inv.workspace.timezone));
  if (status === inv.status && settled === num(inv.settled) && credited === num(inv.credited)) return inv;
  return prisma.invoice.update({ where: { id: invoiceId }, data: { settled, credited, status } });
}

export async function voidInvoice(invoiceId: string, reason: string) {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { payments: true, creditNotes: { where: { status: { not: "VOID" } } } } });
  if (inv.status === "DRAFT") throw new BillingError("Delete a draft instead of voiding it.");
  if (inv.status === "VOID") throw new BillingError("This invoice is already void.");
  if (inv.payments.length) throw new BillingError("Remove its payments first, or issue a credit note instead.", "INVOICE_HAS_PAYMENTS", 409);
  if (inv.creditNotes.length) throw new BillingError("This invoice has credit notes; it can't be voided.", "INVOICE_HAS_CREDITS", 409);
  return prisma.$transaction(async (tx) => {
    // A one-time item on a void invoice can be billed again.
    await tx.clientFee.updateMany({ where: { billedInvoiceId: invoiceId }, data: { billedInvoiceId: null } });
    return tx.invoice.update({ where: { id: invoiceId }, data: { status: "VOID", voidReason: reason, voidedAt: new Date() } });
  }).then(async (row) => {
    // A void credit note no longer lowers what its invoice owes.
    if (inv.originalInvoiceId) await refreshInvoiceStatus(inv.originalInvoiceId);
    return row;
  });
}

/** A credit note against an issued invoice: issued at once, with its own number series, never more than what's left to credit. */
export async function createCreditNote(originalId: string, input: { reason: string; issueDate?: string | null; lines: LineDraft[] }, userId: string | null) {
  const orig = await prisma.invoice.findUniqueOrThrow({ where: { id: originalId }, include: { creditNotes: { where: { status: { not: "VOID" } } }, workspace: { select: { timezone: true } } } });
  if (orig.kind !== "INVOICE" || orig.status === "DRAFT" || orig.status === "VOID") throw new BillingError("Credit notes go against an issued invoice.");
  const agency = await prisma.agencyBillingProfile.findUniqueOrThrow({ where: { orgId: orig.orgId } });
  const client = await prisma.clientBillingProfile.findUniqueOrThrow({ where: { workspaceId: orig.workspaceId } });
  const supply = orig.supplyType as SupplyType;
  const totals = totalsData(input.lines, { supply, gstRate: num(orig.gstRate), roundTotal: orig.roundTotal });
  const left = round2(num(orig.total) - orig.creditNotes.reduce((s, c) => s + num(c.total), 0));
  if (totals.total <= 0) throw new BillingError("The credit must be more than zero.");
  if (totals.total > left) throw new BillingError(`At most ${formatMoney(left, orig.currency, { decimals: 2 })} can still be credited on this invoice.`, "CREDIT_TOO_LARGE");
  const issueDate = input.issueDate ?? dayInZone(new Date(), orig.workspace.timezone);
  const fy = financialYear(issueDate);
  const note = await prisma.$transaction(async (tx) => {
    const seq = await nextSequence(tx, orig.orgId, "CN", fy);
    return tx.invoice.create({
      data: {
        orgId: orig.orgId,
        workspaceId: orig.workspaceId,
        kind: "CREDIT_NOTE",
        status: "ISSUED",
        number: formatInvoiceNumber(agency.creditNotePrefix, fy, seq),
        fy,
        issueDate: asDate(issueDate),
        periodStart: orig.periodStart,
        periodEnd: orig.periodEnd,
        currency: orig.currency,
        taxMode: orig.taxMode,
        supplyType: orig.supplyType,
        placeOfSupply: orig.placeOfSupply,
        gstRate: orig.gstRate,
        roundTotal: orig.roundTotal,
        ...totals,
        supplier: supplierParty(agency) as unknown as Prisma.InputJsonValue,
        buyer: (orig.buyer ?? buyerParty(client)) as Prisma.InputJsonValue,
        originalInvoiceId: orig.id,
        reason: input.reason,
        createdById: userId,
        issuedById: userId,
        issuedAt: new Date(),
        lines: { create: lineRows(input.lines) },
      },
    });
  });
  await refreshInvoiceStatus(orig.id);
  return note;
}

// ───────── Read models ─────────

type InvoiceFull = Invoice & { lines: InvoiceLine[]; payments: InvoicePayment[]; creditNotes: Invoice[]; original: Invoice | null };

export function invoiceListItem(i: Invoice): InvoiceListItemDTO {
  const total = num(i.total);
  const credited = num(i.credited);
  const settled = num(i.settled);
  return {
    id: i.id,
    kind: i.kind,
    number: i.number,
    status: i.status,
    periodStart: day(i.periodStart),
    periodEnd: day(i.periodEnd),
    issueDate: day(i.issueDate),
    dueDate: day(i.dueDate),
    currency: i.currency,
    total,
    credited,
    settled,
    balance: i.kind === "INVOICE" && i.status !== "DRAFT" && i.status !== "VOID" ? Math.max(0, round2(total - credited - settled)) : 0,
    autoGenerated: i.autoGenerated,
    originalInvoiceId: i.originalInvoiceId,
  };
}

export const loadInvoice = (where: Prisma.InvoiceWhereInput) =>
  prisma.invoice.findFirst({
    where,
    include: { lines: { orderBy: { position: "asc" } }, payments: { orderBy: { paidOn: "asc" } }, creditNotes: { orderBy: { createdAt: "asc" } }, original: true },
  });

/** Where the client can see the invoice online: the agency's verified portal domain, when the portal is on. */
async function portalUrlFor(orgId: string, workspaceId: string): Promise<string | null> {
  const [portal, ws, domain] = await Promise.all([
    prisma.clientPortal.findUnique({ where: { orgId }, select: { enabled: true } }),
    prisma.portalWorkspace.findUnique({ where: { workspaceId }, select: { enabled: true } }),
    prisma.portalDomain.findFirst({ where: { orgId, verifiedAt: { not: null } }, orderBy: { createdAt: "asc" }, select: { hostname: true } }),
  ]);
  return portal?.enabled && ws?.enabled && domain ? `https://${domain.hostname}/` : null;
}

export async function invoiceDTO(inv: InvoiceFull): Promise<InvoiceDTO> {
  const base = invoiceListItem(inv);
  const payTo = readPayTo(inv.payToEnc);
  const buyer = inv.buyer as InvoiceParty | null;
  const supplier = inv.supplier as InvoiceParty | null;
  const issuedInvoice = inv.kind === "INVOICE" && inv.number && inv.status !== "VOID" && inv.status !== "DRAFT";
  let shareText: string | null = null;
  let link: string | null = null;
  if (issuedInvoice) {
    const tz = (await prisma.workspace.findUnique({ where: { id: inv.workspaceId }, select: { timezone: true } }))?.timezone;
    const today = dayInZone(new Date(), tz);
    const due = day(inv.dueDate);
    shareText = invoiceShareText({
      clientName: buyer?.legalName ?? "there",
      number: inv.number!,
      amountDue: formatMoney(base.balance, inv.currency, { decimals: 2 }),
      dueDate: due,
      agencyName: supplier?.legalName ?? "",
      upiId: payTo.upiId,
      overdueDays: due ? dayDiff(due, today) : 0,
      portalUrl: await portalUrlFor(inv.orgId, inv.workspaceId),
    });
    link = payTo.upiId ? upiLink({ upiId: payTo.upiId, payee: supplier?.legalName ?? "", amount: base.balance, note: inv.number!, currency: inv.currency }) : null;
  }
  return {
    ...base,
    supplyType: inv.supplyType as SupplyType,
    placeOfSupply: inv.placeOfSupply,
    taxMode: inv.taxMode,
    gstRate: num(inv.gstRate),
    subtotal: num(inv.subtotal),
    taxableValue: num(inv.taxableValue),
    cgst: num(inv.cgst),
    sgst: num(inv.sgst),
    igst: num(inv.igst),
    roundOff: num(inv.roundOff),
    feeRevenue: num(inv.feeRevenue),
    amountInWords: amountInWords(num(inv.total), inv.currency),
    notes: inv.notes,
    reason: inv.reason,
    voidReason: inv.voidReason,
    remindersPaused: inv.remindersPaused,
    remindersSent: inv.remindersSent,
    lastReminderAt: inv.lastReminderAt?.toISOString() ?? null,
    lines: inv.lines.map((l) => ({
      id: l.id,
      kind: l.kind as LineDraft["kind"],
      feeId: l.feeId,
      description: l.description,
      sacCode: l.sacCode,
      quantity: num(l.quantity),
      unitPrice: num(l.unitPrice),
      amount: num(l.amount),
      taxable: l.taxable,
      note: l.note,
    })),
    payments: inv.payments.map((p) => ({
      id: p.id,
      amount: num(p.amount),
      tdsAmount: num(p.tdsAmount),
      paidOn: day(p.paidOn)!,
      mode: p.mode,
      reference: p.reference,
      note: p.note,
      createdAt: p.createdAt.toISOString(),
    })),
    creditNotes: inv.creditNotes.map(invoiceListItem),
    shareText,
    upiLink: link,
  };
}

/** The PDF of an invoice or credit note. Drafts use today's agency and client details. */
export async function invoicePdf(inv: InvoiceFull): Promise<{ filename: string; pdf: Buffer }> {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: inv.orgId }, select: { name: true, brandName: true, brandColor: true, brandLogoUrl: true, reportFooter: true } });
  const agency = await prisma.agencyBillingProfile.findUnique({ where: { orgId: inv.orgId } });
  const client = await prisma.clientBillingProfile.findUnique({ where: { workspaceId: inv.workspaceId } });
  const draft = inv.status === "DRAFT";
  const supplier = (!draft && (inv.supplier as InvoiceParty | null)) || (agency ? supplierParty(agency) : { legalName: org.brandName ?? org.name, gstin: null, address: [], stateCode: null });
  const buyer = (!draft && (inv.buyer as InvoiceParty | null)) || (client ? buyerParty(client) : { legalName: "—", gstin: null, address: [], stateCode: null });
  const payTo = readPayTo(draft ? agency?.payToEnc : inv.payToEnc);
  const pdf = await renderInvoicePdf({
    kind: inv.kind,
    draft,
    void: inv.status === "VOID",
    number: inv.number,
    issueDate: day(inv.issueDate),
    dueDate: day(inv.dueDate),
    periodStart: day(inv.periodStart),
    periodEnd: day(inv.periodEnd),
    originalNumber: inv.original?.number ?? null,
    reason: inv.reason,
    currency: inv.currency,
    supplyType: inv.supplyType as SupplyType,
    placeOfSupply: inv.placeOfSupply,
    gstRate: num(inv.gstRate),
    lutNumber: agency?.lutNumber ?? null,
    supplier,
    buyer,
    lines: inv.lines.map((l) => ({ description: l.description, note: l.note, sacCode: l.sacCode, quantity: num(l.quantity), unitPrice: num(l.unitPrice), amount: num(l.amount), taxable: l.taxable })),
    subtotal: num(inv.subtotal),
    cgst: num(inv.cgst),
    sgst: num(inv.sgst),
    igst: num(inv.igst),
    roundOff: num(inv.roundOff),
    total: num(inv.total),
    settled: num(inv.settled),
    credited: num(inv.credited),
    amountInWords: amountInWords(num(inv.total), inv.currency),
    notes: inv.notes,
    terms: draft ? (agency?.terms ?? null) : inv.terms,
    payTo,
    brand: { name: org.brandName ?? org.name, color: org.brandColor ?? "#3b5bdb", logoUrl: org.brandLogoUrl, footer: org.reportFooter },
  });
  const name = (inv.number ?? `draft-${inv.id.slice(-6)}`).replace(/[^A-Za-z0-9-]+/g, "-");
  return { filename: `${inv.kind === "CREDIT_NOTE" ? "credit-note" : "invoice"}-${name}.pdf`, pdf };
}

// ───────── Emails ─────────

/** Emails the invoice (PDF attached) to the client's billing contacts, as a fresh invoice or a reminder. */
export async function emailInvoice(invoiceId: string, kind: "invoice" | "reminder"): Promise<{ sentTo: string[] }> {
  const inv = await loadInvoice({ id: invoiceId });
  if (!inv || inv.kind !== "INVOICE" || inv.status === "DRAFT" || inv.status === "VOID") throw new BillingError("Only an issued invoice can be emailed.");
  const client = await prisma.clientBillingProfile.findUnique({ where: { workspaceId: inv.workspaceId } });
  const to = client?.billingEmails ?? [];
  if (!to.length) throw new BillingError("Add the client's billing email first.", "NO_BILLING_EMAIL");
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: inv.orgId }, select: { name: true, brandName: true, brandColor: true, brandLogoUrl: true } });
  const dto = await invoiceDTO(inv);
  const { filename, pdf } = await invoicePdf(inv);
  const supplier = inv.supplier as InvoiceParty | null;
  const agencyName = supplier?.legalName ?? org.brandName ?? org.name;
  const due = dto.dueDate;
  const amount = formatMoney(dto.balance, dto.currency, { decimals: 2 });
  const payTo = readPayTo(inv.payToEnc);
  const today = dayInZone(new Date(), (await prisma.workspace.findUnique({ where: { id: inv.workspaceId }, select: { timezone: true } }))?.timezone);
  const late = due ? dayDiff(due, today) : 0;
  const heading =
    kind === "invoice" ? `Invoice ${inv.number} from ${agencyName}` : late > 0 ? `Invoice ${inv.number} is ${late} ${late === 1 ? "day" : "days"} overdue` : late === 0 ? `Invoice ${inv.number} is due today` : `Invoice ${inv.number} is due on ${due}`;
  const pay = [
    payTo.upiId ? `UPI: <b>${esc(payTo.upiId)}</b>` : null,
    payTo.bank ? `Bank: ${esc(payTo.bank.accountName)}, A/c ${esc(payTo.bank.accountNumber)}, IFSC ${esc(payTo.bank.ifsc)} (${esc(payTo.bank.bankName)})` : null,
  ].filter(Boolean);
  const portal = await portalUrlFor(inv.orgId, inv.workspaceId);
  await sendMail({
    to,
    subject: kind === "invoice" ? `Invoice ${inv.number} — ${amount}` : `Reminder: invoice ${inv.number} — ${amount} ${late > 0 ? "overdue" : "due"}`,
    heading: esc(heading),
    body: [
      `<p>Hello ${esc(client!.contactName ?? client!.legalName)},</p>`,
      `<p>${kind === "invoice" ? "Please find attached" : "A friendly reminder about"} invoice <b>${esc(inv.number!)}</b> for <b>${esc(amount)}</b>${due ? `, due on <b>${esc(due)}</b>` : ""}.</p>`,
      pay.length ? `<p>You can pay by:<br>${pay.join("<br>")}</p>` : "",
      `<p>If you've already paid, please reply with the payment reference so we can update our records.</p>`,
      `<p>Thank you,<br>${esc(agencyName)}</p>`,
    ].join(""),
    cta: portal ? { label: "View invoice", url: portal } : undefined,
    attachments: [{ filename, content: pdf }],
    brand: { name: org.brandName ?? org.name, color: org.brandColor, logoUrl: org.brandLogoUrl },
    fromName: org.brandName ?? org.name,
  });
  await prisma.invoice.update({ where: { id: invoiceId }, data: kind === "invoice" ? { sentAt: new Date() } : { lastReminderAt: new Date() } });
  return { sentTo: to };
}

// ───────── Worker ─────────

export interface BillingTickResult {
  drafted: number;
  statusChanged: number;
  reminders: number;
  failed: number;
}

/**
 * Hourly: (1) on each client's draft day, last month's invoice is drafted for review (once per month,
 * even if the agency later voids or deletes it… a deleted draft can be recreated from the page);
 * (2) due dates turn issued invoices overdue; (3) due / overdue reminders go to the client's billing
 * emails on the agency's schedule, and stop once the invoice is paid, void, or reminders are paused.
 */
export async function runBillingTick(now = new Date()): Promise<BillingTickResult> {
  const out: BillingTickResult = { drafted: 0, statusChanged: 0, reminders: 0, failed: 0 };

  const profiles = await prisma.clientBillingProfile.findMany({
    where: { autoDraft: true, fees: { some: { active: true } }, workspace: { archivedAt: null } },
    select: { workspaceId: true, orgId: true, draftDay: true, workspace: { select: { timezone: true, name: true } } },
  });
  for (const p of profiles) {
    const today = dayInZone(now, p.workspace.timezone);
    if (Number(today.slice(8, 10)) < p.draftDay) continue;
    const month = previousMonth(today.slice(0, 7));
    const exists = await prisma.invoice.findUnique({ where: { workspaceId_periodKey: { workspaceId: p.workspaceId, periodKey: month } }, select: { id: true } });
    if (exists) continue;
    try {
      const draft = await createDraftInvoice({ workspaceId: p.workspaceId, month, userId: null, auto: true });
      out.drafted++;
      await notify({
        orgId: p.orgId,
        workspaceId: p.workspaceId,
        type: "billing.draft_ready",
        title: `Invoice draft ready: ${p.workspace.name}`,
        body: `The ${month} invoice is drafted (${formatMoney(num(draft.total), draft.currency, { decimals: 2 })}). Review it and issue it.`,
        link: `/w/${p.workspaceId}/billing?invoice=${draft.id}`,
        ctaLabel: "Review draft",
        roles: [...BILLING_ROLES],
      }).catch(() => undefined);
    } catch (err) {
      // A second worker drafting the same month hits the unique key: not a failure.
      if ((err as { code?: string }).code !== "P2002") {
        out.failed++;
        console.error("[billing] draft failed", p.workspaceId, err);
      }
    }
  }

  const open = await prisma.invoice.findMany({ where: { kind: "INVOICE", status: { in: ["ISSUED", "PARTLY_PAID", "OVERDUE"] } }, select: { id: true, status: true } });
  for (const i of open) {
    const after = await refreshInvoiceStatus(i.id, now);
    if (after.status !== i.status) out.statusChanged++;
  }

  const due = await prisma.invoice.findMany({
    where: { kind: "INVOICE", status: { in: ["ISSUED", "PARTLY_PAID", "OVERDUE"] }, remindersPaused: false, dueDate: { not: null } },
    include: { workspace: { select: { timezone: true, clientBilling: { select: { remindersEnabled: true, billingEmails: true } } } } },
  });
  const agencies = new Map<string, { enabled: boolean; days: number[] }>();
  for (const inv of due) {
    const cb = inv.workspace.clientBilling;
    if (!cb?.remindersEnabled || !cb.billingEmails.length) continue;
    let a = agencies.get(inv.orgId);
    if (!a) {
      const row = await prisma.agencyBillingProfile.findUnique({ where: { orgId: inv.orgId }, select: { remindersEnabled: true, reminderDays: true } });
      a = { enabled: row?.remindersEnabled ?? false, days: row?.reminderDays ?? [] };
      agencies.set(inv.orgId, a);
    }
    if (!a.enabled || !a.days.length) continue;
    const today = dayInZone(now, inv.workspace.timezone);
    const plan = dueReminder(a.days, day(inv.dueDate)!, today, inv.remindersSent);
    if (!plan.markSent.length) continue;
    // Mark first, so a crash mid-send never sends the same reminder twice.
    const claimed = await prisma.invoice.updateMany({ where: { id: inv.id, remindersSent: { equals: inv.remindersSent } }, data: { remindersSent: [...inv.remindersSent, ...plan.markSent] } });
    if (!claimed.count || plan.send == null) continue;
    try {
      await emailInvoice(inv.id, "reminder");
      out.reminders++;
      await audit({ orgId: inv.orgId, workspaceId: inv.workspaceId, action: "invoice.reminder_sent", entityType: "invoice", entityId: inv.id, entityName: inv.number, changes: { reminder: { from: null, to: `${plan.send} days from due date` } } });
    } catch (err) {
      out.failed++;
      console.error("[billing] reminder failed", inv.id, err);
    }
  }
  return out;
}

// ───────── Profit ─────────

const monthOf = (d: Date | null) => (d ? d.toISOString().slice(0, 7) : null);

/** Per month: fees invoiced and collected (fee share, before tax), team time cost and other costs, in the agency's currency. */
export async function clientProfit(orgId: string, workspaceIds: string[], from: string, to: string) {
  const agency = await prisma.agencyBillingProfile.findUnique({ where: { orgId }, select: { currency: true } });
  const currency = agency?.currency ?? "INR";
  const months = monthRange(from, to);
  const start = asDate(monthBounds(from).start);
  const end = asDate(monthBounds(to).end);
  const [invoices, payments, time, costs] = await Promise.all([
    prisma.invoice.findMany({
      where: { workspaceId: { in: workspaceIds }, status: { notIn: ["DRAFT", "VOID"] }, OR: [{ periodStart: { gte: start, lte: end } }, { periodStart: null, issueDate: { gte: start, lte: end } }] },
      select: { workspaceId: true, kind: true, periodStart: true, issueDate: true, feeRevenue: true, currency: true },
    }),
    prisma.invoicePayment.findMany({
      where: { invoice: { workspaceId: { in: workspaceIds } }, paidOn: { gte: start, lte: end } },
      select: { amount: true, tdsAmount: true, paidOn: true, invoice: { select: { workspaceId: true, total: true, feeRevenue: true, currency: true } } },
    }),
    prisma.timeEntry.findMany({ where: { workspaceId: { in: workspaceIds }, date: { gte: start, lte: end } }, select: { workspaceId: true, date: true, hours: true, hourlyCost: true } }),
    prisma.clientCost.findMany({ where: { workspaceId: { in: workspaceIds }, month: { lte: to }, OR: [{ recurring: false, month: { gte: from } }, { recurring: true, OR: [{ endMonth: null }, { endMonth: { gte: from } }] }] } }),
  ]);
  let converted = true;
  const toAgency = async (amount: number, cur: string, when: string) => {
    if (cur === currency || amount === 0) return amount;
    const v = await convert(amount, cur, currency, when).catch(() => null);
    if (v == null) {
      converted = false;
      return amount;
    }
    return v;
  };
  type Acc = Omit<ProfitMonth, "margin" | "marginPct">;
  const per = new Map<string, Map<string, Acc>>();
  const cell = (ws: string, m: string): Acc => {
    let w = per.get(ws);
    if (!w) per.set(ws, (w = new Map()));
    let c = w.get(m);
    if (!c) w.set(m, (c = { month: m, invoiced: 0, collected: 0, teamCost: 0, hours: 0, otherCost: 0 }));
    return c;
  };
  for (const i of invoices) {
    const m = monthOf(i.periodStart) ?? monthOf(i.issueDate)!;
    const v = await toAgency(num(i.feeRevenue), i.currency, `${m}-15`);
    cell(i.workspaceId, m).invoiced += i.kind === "CREDIT_NOTE" ? -v : v;
  }
  for (const p of payments) {
    const total = num(p.invoice.total);
    const share = total > 0 ? num(p.invoice.feeRevenue) / total : 0;
    const m = monthOf(p.paidOn)!;
    cell(p.invoice.workspaceId, m).collected += await toAgency((num(p.amount) + num(p.tdsAmount)) * share, p.invoice.currency, day(p.paidOn)!);
  }
  for (const t of time) {
    const c = cell(t.workspaceId, monthOf(t.date)!);
    c.hours += num(t.hours);
    c.teamCost += num(t.hours) * num(t.hourlyCost);
  }
  for (const k of costs) {
    for (const m of months) {
      const applies = k.recurring ? k.month <= m && (!k.endMonth || k.endMonth >= m) : k.month === m;
      if (applies) cell(k.workspaceId, m).otherCost += num(k.amount);
    }
  }
  const byWorkspace = new Map<string, { months: ProfitMonth[]; totals: ProfitMonth }>();
  for (const ws of workspaceIds) {
    const rows = months.map((m) => profitMonth(per.get(ws)?.get(m) ?? { month: m, invoiced: 0, collected: 0, teamCost: 0, hours: 0, otherCost: 0 }));
    byWorkspace.set(ws, { months: rows, totals: sumProfit(rows, `${from}..${to}`) });
  }
  return { currency, converted, byWorkspace };
}

export function sumProfit(rows: ProfitMonth[], label: string): ProfitMonth {
  return profitMonth(
    rows.reduce((a, r) => ({ month: label, invoiced: a.invoiced + r.invoiced, collected: a.collected + r.collected, teamCost: a.teamCost + r.teamCost, hours: a.hours + r.hours, otherCost: a.otherCost + r.otherCost }), {
      month: label,
      invoiced: 0,
      collected: 0,
      teamCost: 0,
      hours: 0,
      otherCost: 0,
    }),
  );
}

