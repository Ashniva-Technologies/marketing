/**
 * Agency-to-client billing: retainers, fees on ad spend, performance fees, GST invoices (India),
 * payments, reminders and profit per client. This is the agency billing its own clients — not the
 * product's own plans and payments (plans.ts, Settings → Plan & billing).
 *
 * Everything here is pure (no database), so the money math is unit-tested on its own.
 */
import { z } from "zod";
import { addDays } from "./dates";

// ───────── GST basics ─────────

/**
 * SAC for advertising services: 998361 "Advertising services" (group 99836, heading 9983), GST 18%
 * under Notification No. 11/2017-Central Tax (Rate), Sl. No. 21(ii). Confirmed in the GST Council's
 * published ruling AAAR/01/2022 (Telangana, 30.05.2022, https://www.gstcouncil.gov.in/hi/node/595):
 * advertising services "having a separate SAC code i.e., 998361". The agency can change it.
 */
export const DEFAULT_SAC = "998361";
export const DEFAULT_GST_RATE = 18;

/** GST state / union territory codes (first two digits of a GSTIN; also the place-of-supply code). */
export const GST_STATES: Record<string, string> = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
};
/** Place of supply for a client outside India (export of services). */
export const EXPORT_PLACE = "96";
/** Codes older GSTINs may still carry (Daman and Diu before the 2020 merger, Andhra Pradesh before 2014). */
const LEGACY_GSTIN_STATES = new Set(["25", "28"]);

export const placeName = (code: string | null | undefined) => (code === EXPORT_PLACE ? "Outside India" : code ? (GST_STATES[code] ?? code) : "—");

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The GSTIN check character (mod-36 checksum over the first 14 characters). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GSTIN_CHARS.indexOf(first14[i]!);
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36]!;
}

/** Why a GSTIN is not valid, or null when it is (shape, state code and check character). */
export function gstinProblem(raw: string): string | null {
  const g = raw.trim().toUpperCase();
  if (g.length !== 15) return "A GSTIN has 15 characters.";
  if (!GSTIN_SHAPE.test(g)) return "This isn't a GSTIN: it should look like 27ABCDE1234F1Z5.";
  const state = g.slice(0, 2);
  if (!GST_STATES[state] && !LEGACY_GSTIN_STATES.has(state)) return `${state} isn't a GST state code.`;
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return "The last character doesn't match: check the GSTIN for a typo.";
  return null;
}

export const gstinState = (gstin: string | null | undefined) => (gstin ? gstin.trim().slice(0, 2) : null);

// ───────── Dates, financial year, numbering ─────────

const pad2 = (n: number) => String(n).padStart(2, "0");
const toUtc = (day: string) => Date.parse(`${day}T00:00:00Z`);
/** Days from `a` to `b` (b − a; 0 for the same day). */
export const dayDiff = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
/** The due date: `terms` days after the issue date. */
export const dueDateFor = (issueDate: string, terms: number) => addDays(issueDate, terms);

/** Indian financial year (April–March) of a day, e.g. 2027-02-10 → "2026-27". */
export function financialYear(day: string): string {
  const y = Number(day.slice(0, 4));
  const start = Number(day.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** The first and last day of a calendar month ("YYYY-MM"). */
export function monthBounds(month: string): { start: string; end: string; days: number } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${pad2(days)}`, days };
}

export const previousMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${pad2(m - 1)}`;
};

export const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

/** GST rule 46(b): at most 16 characters, letters, digits, "-" and "/", unique in the financial year. */
export const INVOICE_NUMBER_MAX = 16;

/** e.g. INV/26-27/0007. The prefix is the agency's; the year part is the financial year. */
export function formatInvoiceNumber(prefix: string, fy: string, seq: number): string {
  return `${prefix}/${fy.slice(2)}/${String(seq).padStart(4, "0")}`;
}

// ───────── Fees ─────────

export const FEE_KINDS = ["RETAINER", "SPEND_PERCENT", "PERFORMANCE", "ONE_TIME", "PASS_THROUGH"] as const;
export type FeeKind = (typeof FEE_KINDS)[number];
export const FEE_KIND_LABELS: Record<FeeKind, string> = {
  RETAINER: "Monthly retainer",
  SPEND_PERCENT: "% of ad spend",
  PERFORMANCE: "Performance fee",
  ONE_TIME: "One-time item",
  PASS_THROUGH: "Ad spend pass-through",
};
export const PERFORMANCE_UNITS = ["QUALIFIED_LEAD", "WON_LEAD"] as const;
export type PerformanceUnit = (typeof PERFORMANCE_UNITS)[number];
export const PERFORMANCE_UNIT_LABELS: Record<PerformanceUnit, { one: string; many: string }> = {
  QUALIFIED_LEAD: { one: "qualified lead", many: "qualified leads" },
  WON_LEAD: { one: "sale", many: "sales" },
};

export interface FeeConfig {
  id?: string;
  kind: FeeKind;
  label: string;
  /** Retainer per month, one-time amount, or fee per unit (performance). */
  amount: number | null;
  /** SPEND_PERCENT: % of ad spend. */
  percent: number | null;
  minAmount: number | null;
  maxAmount: number | null;
  unit: PerformanceUnit | null;
  /** Active from / until (inclusive). Null = open. ONE_TIME: the day it is billed. */
  startDate: string | null;
  endDate: string | null;
  /** Charge a partial month in proportion to the days the fee was active. */
  prorate: boolean;
  taxable: boolean;
  sacCode: string | null;
}

/** What happened in a billing period, by day (YYYY-MM-DD), in the invoice currency. */
export interface PeriodActivity {
  spendByDay: Record<string, number>;
  qualifiedByDay: Record<string, number>;
  wonByDay: Record<string, number>;
}

export interface LineDraft {
  kind: FeeKind | "CUSTOM";
  feeId: string | null;
  description: string;
  sacCode: string;
  quantity: number;
  unitPrice: number;
  taxable: boolean;
  /** How the line was worked out (shown under it in the editor), e.g. spend basis or pro-rating. */
  note: string | null;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The part of [start, end] a fee was active, or null when it wasn't active at all. */
export function activeWindow(fee: Pick<FeeConfig, "startDate" | "endDate">, start: string, end: string) {
  const from = fee.startDate && fee.startDate > start ? fee.startDate : start;
  const to = fee.endDate && fee.endDate < end ? fee.endDate : end;
  if (from > to) return null;
  return { from, to, days: dayDiff(from, to) + 1 };
}

const sumWindow = (byDay: Record<string, number>, from: string, to: string) =>
  Object.entries(byDay).reduce((s, [d, v]) => (d >= from && d <= to ? s + v : s), 0);

/**
 * Invoice lines for one billing period from the client's fee setup. Pure: spend and lead counts
 * come in `activity`. `billedOneTimeIds` are one-time items already on an earlier invoice.
 */
export function feeLines(
  fees: FeeConfig[],
  period: { start: string; end: string },
  activity: PeriodActivity,
  opts: { currency: string; defaultSac?: string; billedOneTimeIds?: ReadonlySet<string>; formatMoney?: (n: number) => string } = { currency: "INR" },
): LineDraft[] {
  const periodDays = dayDiff(period.start, period.end) + 1;
  const fmt = opts.formatMoney ?? ((n: number) => `${opts.currency} ${n.toFixed(2)}`);
  const sac = (f: FeeConfig) => f.sacCode || opts.defaultSac || DEFAULT_SAC;
  const lines: LineDraft[] = [];
  for (const f of fees) {
    const base = { kind: f.kind, feeId: f.id ?? null, sacCode: sac(f), taxable: f.taxable } as const;
    if (f.kind === "ONE_TIME") {
      const on = f.startDate ?? period.start;
      if (on < period.start || on > period.end || (f.id && opts.billedOneTimeIds?.has(f.id))) continue;
      lines.push({ ...base, description: f.label, quantity: 1, unitPrice: round2(f.amount ?? 0), note: null });
      continue;
    }
    const win = activeWindow(f, period.start, period.end);
    if (!win) continue;
    const factor = f.prorate ? win.days / periodDays : 1;
    const partial = factor < 1 ? `Pro-rated: ${win.days} of ${periodDays} days` : null;

    if (f.kind === "RETAINER") {
      lines.push({ ...base, description: f.label, quantity: 1, unitPrice: round2((f.amount ?? 0) * factor), note: partial });
    } else if (f.kind === "SPEND_PERCENT") {
      const spend = round2(sumWindow(activity.spendByDay, win.from, win.to));
      const raw = (spend * (f.percent ?? 0)) / 100;
      const min = f.minAmount != null ? f.minAmount * factor : null;
      const max = f.maxAmount != null ? f.maxAmount * factor : null;
      let fee = raw;
      let clamp: string | null = null;
      if (min != null && fee < min) {
        fee = min;
        clamp = "minimum fee applied";
      }
      if (max != null && fee > max) {
        fee = max;
        clamp = "maximum fee applied";
      }
      const note = [`${f.percent ?? 0}% of ad spend ${fmt(spend)} (${win.from} to ${win.to})`, clamp, partial].filter(Boolean).join(" · ");
      lines.push({ ...base, description: f.label, quantity: 1, unitPrice: round2(fee), note });
    } else if (f.kind === "PERFORMANCE") {
      const unit = f.unit ?? "QUALIFIED_LEAD";
      const count = Math.round(sumWindow(unit === "WON_LEAD" ? activity.wonByDay : activity.qualifiedByDay, win.from, win.to));
      if (count === 0) continue;
      const names = PERFORMANCE_UNIT_LABELS[unit];
      lines.push({ ...base, description: f.label, quantity: count, unitPrice: round2(f.amount ?? 0), note: `${count} ${count === 1 ? names.one : names.many} × ${fmt(f.amount ?? 0)}` });
    } else if (f.kind === "PASS_THROUGH") {
      const spend = round2(sumWindow(activity.spendByDay, win.from, win.to));
      if (spend <= 0) continue;
      lines.push({ ...base, description: f.label, quantity: 1, unitPrice: spend, note: `Ad spend paid to the platforms on your behalf (${win.from} to ${win.to})` });
    }
  }
  return lines;
}

// ───────── Tax ─────────

export const TAX_MODES = ["GST", "EXPORT_LUT", "NONE"] as const;
export type TaxMode = (typeof TAX_MODES)[number];
export const TAX_MODE_LABELS: Record<TaxMode, string> = {
  GST: "GST (India)",
  EXPORT_LUT: "Export of services under LUT (no GST)",
  NONE: "No GST (agency not registered)",
};
export type SupplyType = "INTRA" | "INTER" | "EXPORT" | "NONE";

/**
 * CGST + SGST inside the agency's own state, IGST across states; zero-rated exports under LUT; nothing when
 * not registered. An export without LUT (place of supply 96 with "GST") pays IGST, as the law requires.
 */
export function supplyType(taxMode: TaxMode, supplierState: string | null, placeOfSupply: string | null): SupplyType {
  if (taxMode === "NONE") return "NONE";
  if (taxMode === "EXPORT_LUT") return "EXPORT";
  return supplierState && placeOfSupply && supplierState === placeOfSupply ? "INTRA" : "INTER";
}

export interface InvoiceLineInput {
  quantity: number;
  unitPrice: number;
  taxable: boolean;
  kind?: string;
}

export interface InvoiceTotals {
  /** Sum of all lines before tax. */
  subtotal: number;
  /** The part GST is charged on. */
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  /** Added to reach a whole amount (−0.49 to +0.50), 0 when rounding is off. */
  roundOff: number;
  total: number;
  /** Fees only: subtotal without ad spend passed through (the agency's own revenue). */
  feeRevenue: number;
}

export const lineAmount = (l: Pick<InvoiceLineInput, "quantity" | "unitPrice">) => round2(l.quantity * l.unitPrice);

export function invoiceTotals(lines: InvoiceLineInput[], supply: SupplyType, gstRate = DEFAULT_GST_RATE, roundTotal = true): InvoiceTotals {
  const amounts = lines.map((l) => ({ ...l, amount: lineAmount(l) }));
  const subtotal = round2(amounts.reduce((s, l) => s + l.amount, 0));
  const taxableValue = round2(amounts.filter((l) => l.taxable).reduce((s, l) => s + l.amount, 0));
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (supply === "INTRA") {
    cgst = round2((taxableValue * gstRate) / 200);
    sgst = cgst;
  } else if (supply === "INTER") {
    igst = round2((taxableValue * gstRate) / 100);
  }
  const exact = round2(subtotal + cgst + sgst + igst);
  const total = roundTotal ? Math.round(exact) : exact;
  const feeRevenue = round2(amounts.filter((l) => l.kind !== "PASS_THROUGH").reduce((s, l) => s + l.amount, 0));
  return { subtotal, taxableValue, cgst, sgst, igst, roundOff: round2(total - exact), total, feeRevenue };
}

// ───────── Amount in words ─────────

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number) {
  return n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}
function below1000(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}

/** Whole number in words: Indian system (lakh, crore) or international (million, billion). */
export function integerInWords(n: number, system: "indian" | "international" = "indian"): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "Zero";
  const parts: string[] = [];
  if (system === "indian") {
    const crore = Math.floor(n / 10_000_000);
    const lakh = Math.floor((n % 10_000_000) / 100_000);
    const thousand = Math.floor((n % 100_000) / 1000);
    const rest = n % 1000;
    if (crore) parts.push(`${integerInWords(crore, "indian")} Crore`);
    if (lakh) parts.push(`${below100(lakh)} Lakh`);
    if (thousand) parts.push(`${below100(thousand)} Thousand`);
    if (rest) parts.push(below1000(rest));
  } else {
    const scales: [number, string][] = [[1e12, "Trillion"], [1e9, "Billion"], [1e6, "Million"], [1e3, "Thousand"]];
    let rest = n;
    for (const [size, name] of scales) {
      const k = Math.floor(rest / size);
      if (k) parts.push(`${below1000(k)} ${name}`);
      rest %= size;
    }
    if (rest) parts.push(below1000(rest));
  }
  return parts.join(" ");
}

const CURRENCY_WORDS: Record<string, [string, string]> = {
  INR: ["Rupees", "Paise"],
  USD: ["US Dollars", "Cents"],
  EUR: ["Euros", "Cents"],
  GBP: ["Pounds", "Pence"],
  AED: ["Dirhams", "Fils"],
  SGD: ["Singapore Dollars", "Cents"],
  AUD: ["Australian Dollars", "Cents"],
  CAD: ["Canadian Dollars", "Cents"],
};

/** e.g. "Rupees One Lakh Eighteen Thousand and Fifty Paise Only". */
export function amountInWords(amount: number, currency = "INR"): string {
  const [major, minor] = CURRENCY_WORDS[currency] ?? [currency, "Cents"];
  const cents = Math.round(Math.abs(amount) * 100);
  const whole = Math.floor(cents / 100);
  const frac = cents % 100;
  const words = integerInWords(whole, currency === "INR" ? "indian" : "international");
  return `${major} ${words}${frac ? ` and ${below100(frac)} ${minor}` : ""} Only`;
}

// ───────── Status ─────────

export const INVOICE_STATUSES = ["DRAFT", "ISSUED", "PARTLY_PAID", "PAID", "OVERDUE", "VOID"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  DRAFT: "Draft",
  ISSUED: "Issued",
  PARTLY_PAID: "Partly paid",
  PAID: "Paid",
  OVERDUE: "Overdue",
  VOID: "Void",
};

/**
 * Status of an issued invoice from what is owed: credit notes lower the amount due, payments and
 * TDS the client deducted settle it. Past the due date with something left → Overdue.
 */
export function invoiceStatus(i: { status: InvoiceStatus; total: number; credited: number; settled: number; dueDate: string | null }, today: string): InvoiceStatus {
  if (i.status === "DRAFT" || i.status === "VOID") return i.status;
  const due = round2(i.total - i.credited);
  const balance = round2(due - i.settled);
  if (balance <= 0) return "PAID";
  if (i.dueDate && today > i.dueDate) return "OVERDUE";
  return i.settled > 0 ? "PARTLY_PAID" : "ISSUED";
}

export const PAYMENT_MODES = ["UPI", "BANK_TRANSFER", "CHEQUE", "CASH", "CARD", "OTHER"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  UPI: "UPI",
  BANK_TRANSFER: "Bank transfer (NEFT/RTGS/IMPS)",
  CHEQUE: "Cheque",
  CASH: "Cash",
  CARD: "Card",
  OTHER: "Other",
};

// ───────── Reminders ─────────

/** Default schedule: days relative to the due date (−3 = three days before, 7 = a week late). */
export const DEFAULT_REMINDER_DAYS = [-3, 0, 3, 7, 15];

/**
 * Which reminder (by day offset) to send today, if any: the latest offset reached that hasn't gone
 * out yet. Older missed ones are skipped (marked sent) so a client never gets a burst at once.
 */
export function dueReminder(schedule: number[], dueDate: string, today: string, sent: readonly number[]): { send: number | null; markSent: number[] } {
  const late = dayDiff(dueDate, today);
  const reached = [...new Set(schedule)].filter((d) => d <= late && !sent.includes(d)).sort((a, b) => a - b);
  if (!reached.length) return { send: null, markSent: [] };
  // A reminder only goes out on (or within two days after) its own day; anything older is just marked.
  const latest = reached[reached.length - 1]!;
  return { send: late - latest <= 2 ? latest : null, markSent: reached };
}

// ───────── Payment details ─────────

/** UPI deep link (NPCI linking spec): opens the client's UPI app with the amount filled in. We never collect money ourselves. */
export function upiLink(p: { upiId: string; payee: string; amount: number; note: string; currency?: string }): string | null {
  if (!p.upiId || (p.currency && p.currency !== "INR") || p.amount <= 0) return null;
  const q = new URLSearchParams({ pa: p.upiId, pn: p.payee.slice(0, 50), am: p.amount.toFixed(2), cu: "INR", tn: p.note.slice(0, 80) });
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}

export const maskAccount = (n: string | null | undefined) => (n ? `•••• ${n.slice(-4)}` : null);

/** Ready-to-paste WhatsApp message about an invoice (the agency sends it from their own WhatsApp). */
export function invoiceShareText(i: { clientName: string; number: string; amountDue: string; dueDate: string | null; agencyName: string; upiId?: string | null; overdueDays?: number; portalUrl?: string | null }): string {
  const lines = [
    `Hi ${i.clientName},`,
    i.overdueDays && i.overdueDays > 0
      ? `A gentle reminder: invoice ${i.number} for ${i.amountDue} was due on ${i.dueDate} (${i.overdueDays} ${i.overdueDays === 1 ? "day" : "days"} ago).`
      : `Invoice ${i.number} for ${i.amountDue} is ready${i.dueDate ? `, due on ${i.dueDate}` : ""}.`,
    i.upiId ? `You can pay by UPI to ${i.upiId}.` : null,
    i.portalUrl ? `View and download it here: ${i.portalUrl}` : null,
    `Thank you,`,
    i.agencyName,
  ];
  return lines.filter(Boolean).join("\n");
}

// ───────── Profit ─────────

export interface ProfitMonth {
  month: string;
  /** Fees invoiced for the month (before tax, without ad spend passed through, net of credit notes). */
  invoiced: number;
  /** The fee share of payments received in the month. */
  collected: number;
  teamCost: number;
  hours: number;
  otherCost: number;
  margin: number;
  /** margin ÷ invoiced, null when nothing was invoiced. */
  marginPct: number | null;
}

export function profitMonth(m: Omit<ProfitMonth, "margin" | "marginPct">): ProfitMonth {
  const margin = round2(m.invoiced - m.teamCost - m.otherCost);
  return { ...m, invoiced: round2(m.invoiced), collected: round2(m.collected), teamCost: round2(m.teamCost), otherCost: round2(m.otherCost), hours: round2(m.hours), margin, marginPct: m.invoiced > 0 ? margin / m.invoiced : null };
}

/** The months from `from` to `to` (YYYY-MM, inclusive). */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  for (let i = 0; i < 120; i++) {
    const cur = `${y}-${pad2(m)}`;
    if (cur > to) break;
    out.push(cur);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export const COST_CATEGORIES = ["TOOL", "FREELANCER", "PLATFORM_FEE", "OTHER"] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];
export const COST_CATEGORY_LABELS: Record<CostCategory, string> = {
  TOOL: "Tools & software",
  FREELANCER: "Freelancer / outsourced",
  PLATFORM_FEE: "Platform / card / forex fees",
  OTHER: "Other",
};

// ───────── Input schemas ─────────

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-04-01.");
const money = z.number().finite().min(0).max(1e11);
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).nullish().transform((v) => (v ? v : null));
const stateCode = z.string().refine((c) => c === EXPORT_PLACE || Boolean(GST_STATES[c]), "Pick a state.");
const gstin = z
  .string()
  .trim()
  .toUpperCase()
  .nullish()
  .transform((v) => (v ? v : null))
  .superRefine((v, ctx) => {
    const problem = v ? gstinProblem(v) : null;
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

const address = {
  addressLine1: text(200).min(1, "Enter the address."),
  addressLine2: optText(200),
  city: text(100).min(1, "Enter the city."),
  postalCode: optText(20),
  stateCode,
  country: text(60).default("India"),
};

export const agencyBillingSchema = z
  .object({
    legalName: text(200).min(1, "Enter the legal name."),
    gstin,
    pan: z
      .string()
      .trim()
      .toUpperCase()
      .nullish()
      .transform((v) => (v ? v : null))
      .refine((v) => !v || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v), "A PAN looks like ABCDE1234F."),
    ...address,
    email: z.email("Enter a valid email.").nullish().or(z.literal("")).transform((v) => v || null),
    phone: optText(30),
    currency: z.string().regex(/^[A-Z]{3}$/).default("INR"),
    invoicePrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,5}$/, "1 to 5 letters, digits or -.").default("INV"),
    creditNotePrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,5}$/, "1 to 5 letters, digits or -.").default("CN"),
    defaultSac: z.string().trim().regex(/^\d{6}$/, "A SAC has 6 digits.").default(DEFAULT_SAC),
    gstRate: z.number().min(0).max(28).default(DEFAULT_GST_RATE),
    roundTotal: z.boolean().default(true),
    lutNumber: optText(60),
    notes: optText(1000),
    terms: optText(2000),
    remindersEnabled: z.boolean().default(true),
    reminderDays: z.array(z.number().int().min(-30).max(90)).max(8).default(DEFAULT_REMINDER_DAYS),
    /** Payment details: undefined = keep what's saved, null = remove. */
    upiId: z
      .string()
      .trim()
      .regex(/^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/, "A UPI ID looks like agency@okbank.")
      .nullish()
      .or(z.literal("").transform(() => null)),
    bank: z
      .object({
        accountName: text(120).min(1, "Enter the account name."),
        accountNumber: z.string().trim().regex(/^[0-9]{6,20}$/, "6 to 20 digits."),
        ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "An IFSC looks like HDFC0001234."),
        bankName: text(120).min(1, "Enter the bank name."),
        branch: optText(120),
        swift: optText(11),
      })
      .nullish(),
  })
  .superRefine((v, ctx) => {
    if (v.gstin && gstinState(v.gstin) !== v.stateCode && !LEGACY_GSTIN_STATES.has(gstinState(v.gstin)!)) {
      ctx.addIssue({ code: "custom", path: ["stateCode"], message: `Your GSTIN is registered in ${placeName(gstinState(v.gstin))}.` });
    }
  });
export type AgencyBillingInput = z.input<typeof agencyBillingSchema>;

export const clientBillingSchema = z
  .object({
    legalName: text(200).min(1, "Enter the client's legal name."),
    gstin,
    ...address,
    /** Place of supply (state code, or 96 for outside India). Defaults to the GSTIN's state, else the address state. */
    placeOfSupply: stateCode.nullish(),
    currency: z.string().regex(/^[A-Z]{3}$/).default("INR"),
    taxMode: z.enum(TAX_MODES).default("GST"),
    paymentTermsDays: z.number().int().min(0).max(180).default(15),
    billingEmails: z.array(z.email("Enter valid emails.")).max(10).default([]),
    contactName: optText(120),
    contactPhone: optText(30),
    autoDraft: z.boolean().default(true),
    draftDay: z.number().int().min(1).max(28).default(2),
    showInPortal: z.boolean().default(true),
    remindersEnabled: z.boolean().default(true),
    notes: optText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.gstin && v.taxMode !== "NONE" && v.placeOfSupply && v.placeOfSupply !== gstinState(v.gstin) && !LEGACY_GSTIN_STATES.has(gstinState(v.gstin)!)) {
      ctx.addIssue({ code: "custom", path: ["placeOfSupply"], message: `A registered client's place of supply is its GSTIN state (${placeName(gstinState(v.gstin))}).` });
    }
  });
export type ClientBillingInput = z.input<typeof clientBillingSchema>;

/** Place of supply for B2B services (IGST Act s.12(2)): the GSTIN's state when registered, else the billing address. */
export function placeOfSupplyFor(c: { gstin: string | null; stateCode: string; placeOfSupply?: string | null; taxMode: TaxMode }): string {
  if (c.taxMode === "EXPORT_LUT") return EXPORT_PLACE;
  return (c.gstin && GST_STATES[gstinState(c.gstin)!] ? gstinState(c.gstin) : null) ?? c.placeOfSupply ?? c.stateCode;
}

export const clientFeeSchema = z
  .object({
    kind: z.enum(FEE_KINDS),
    label: text(200).min(1, "Describe the fee."),
    amount: money.nullish().transform((v) => v ?? null),
    percent: z.number().min(0).max(100).nullish().transform((v) => v ?? null),
    minAmount: money.nullish().transform((v) => v ?? null),
    maxAmount: money.nullish().transform((v) => v ?? null),
    unit: z.enum(PERFORMANCE_UNITS).nullish().transform((v) => v ?? null),
    startDate: day.nullish().transform((v) => v ?? null),
    endDate: day.nullish().transform((v) => v ?? null),
    prorate: z.boolean().default(true),
    taxable: z.boolean().optional(),
    sacCode: z.string().trim().regex(/^\d{6}$/, "A SAC has 6 digits.").nullish().or(z.literal("").transform(() => null)),
    active: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    const need = (field: "amount" | "percent", message: string) => v[field] == null && ctx.addIssue({ code: "custom", path: [field], message });
    if (v.kind === "RETAINER" || v.kind === "ONE_TIME") need("amount", "Enter the amount.");
    if (v.kind === "PERFORMANCE") need("amount", "Enter the fee per lead or sale.");
    if (v.kind === "SPEND_PERCENT") need("percent", "Enter the percentage.");
    if (v.kind === "ONE_TIME" && !v.startDate) ctx.addIssue({ code: "custom", path: ["startDate"], message: "Pick the day to bill it." });
    if (v.minAmount != null && v.maxAmount != null && v.minAmount > v.maxAmount) ctx.addIssue({ code: "custom", path: ["maxAmount"], message: "The maximum is below the minimum." });
    if (v.startDate && v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "Ends before it starts." });
  })
  // Ad spend passed through is the client's own money: no GST by default (pure agent, CGST Rules r.33).
  .transform((v) => ({ ...v, taxable: v.taxable ?? v.kind !== "PASS_THROUGH", unit: v.kind === "PERFORMANCE" ? (v.unit ?? "QUALIFIED_LEAD") : null }));
export type ClientFeeInput = z.input<typeof clientFeeSchema>;

export const invoiceLineSchema = z.object({
  kind: z.enum([...FEE_KINDS, "CUSTOM"]).default("CUSTOM"),
  feeId: z.string().nullish().transform((v) => v ?? null),
  description: text(300).min(1, "Describe the line."),
  sacCode: z.string().trim().regex(/^\d{6}$/, "A SAC has 6 digits.").default(DEFAULT_SAC),
  quantity: z.number().finite().min(0).max(1e7),
  unitPrice: z.number().finite().min(-1e11).max(1e11),
  taxable: z.boolean().default(true),
  note: optText(300),
});

export const invoiceUpdateSchema = z.object({
  periodStart: day.nullish(),
  periodEnd: day.nullish(),
  issueDate: day.nullish(),
  dueDate: day.nullish(),
  lines: z.array(invoiceLineSchema).min(1, "Add at least one line.").max(100).optional(),
  notes: optText(1000).optional(),
  remindersPaused: z.boolean().optional(),
});

export const invoiceCreateSchema = z.object({
  /** Build lines from the fee setup for this month (YYYY-MM), or start blank. */
  month: z.string().regex(/^\d{4}-\d{2}$/).nullish(),
});

export const invoiceIssueSchema = z.object({ issueDate: day.nullish(), sendEmail: z.boolean().default(false) });
export const invoiceVoidSchema = z.object({ reason: text(300).min(3, "Say why it's void.") });

export const paymentSchema = z.object({
  amount: money.refine((v) => v > 0, "Enter the amount received."),
  tdsAmount: money.default(0),
  paidOn: day,
  mode: z.enum(PAYMENT_MODES),
  reference: optText(120),
  note: optText(300),
});

export const creditNoteSchema = z.object({
  reason: text(300).min(3, "Say why the credit is given."),
  issueDate: day.nullish(),
  lines: z.array(invoiceLineSchema).min(1).max(50),
});

export const timeEntrySchema = z.object({
  userId: z.string().nullish(),
  date: day,
  hours: z.number().min(0.25, "At least 15 minutes.").max(24),
  note: optText(300),
});

export const costRateSchema = z.object({ rates: z.array(z.object({ userId: z.string(), hourlyCost: money.nullable() })).max(500) });

export const clientCostSchema = z
  .object({
    category: z.enum(COST_CATEGORIES),
    description: text(200).min(1, "Describe the cost."),
    amount: money.refine((v) => v > 0, "Enter the amount."),
    month: z.string().regex(/^\d{4}-\d{2}$/),
    recurring: z.boolean().default(false),
    endMonth: z.string().regex(/^\d{4}-\d{2}$/).nullish().transform((v) => v ?? null),
  })
  .refine((v) => !v.endMonth || v.endMonth >= v.month, { path: ["endMonth"], message: "Ends before it starts." });

// ───────── DTOs ─────────

export interface PayToDTO {
  upiId: string | null;
  bank: { accountName: string; accountNumber: string; ifsc: string; bankName: string; branch: string | null; swift: string | null } | null;
}

export interface AgencyBillingDTO {
  configured: boolean;
  legalName: string;
  gstin: string | null;
  pan: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  postalCode: string | null;
  stateCode: string;
  country: string;
  email: string | null;
  phone: string | null;
  currency: string;
  invoicePrefix: string;
  creditNotePrefix: string;
  defaultSac: string;
  gstRate: number;
  roundTotal: boolean;
  lutNumber: string | null;
  notes: string | null;
  terms: string | null;
  remindersEnabled: boolean;
  reminderDays: number[];
  upiId: string | null;
  /** The account number is never sent back whole; only its last four digits. */
  bank: { accountName: string; accountNumberMasked: string; ifsc: string; bankName: string; branch: string | null; swift: string | null } | null;
  logoUrl: string | null;
  /** True when a Razorpay setup for the agency's own account exists (it does not today: payment details only). */
  paymentLinks: false;
}

export interface ClientBillingDTO {
  configured: boolean;
  legalName: string;
  gstin: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  postalCode: string | null;
  stateCode: string;
  country: string;
  placeOfSupply: string | null;
  currency: string;
  taxMode: TaxMode;
  paymentTermsDays: number;
  billingEmails: string[];
  contactName: string | null;
  contactPhone: string | null;
  autoDraft: boolean;
  draftDay: number;
  showInPortal: boolean;
  remindersEnabled: boolean;
  notes: string | null;
}

export interface ClientFeeDTO extends FeeConfig {
  id: string;
  active: boolean;
  billedInvoiceId: string | null;
}

export interface InvoiceLineDTO extends LineDraft {
  id: string;
  amount: number;
}

export interface InvoicePaymentDTO {
  id: string;
  amount: number;
  tdsAmount: number;
  paidOn: string;
  mode: PaymentMode;
  reference: string | null;
  note: string | null;
  createdAt: string;
}

export interface InvoiceListItemDTO {
  id: string;
  kind: "INVOICE" | "CREDIT_NOTE";
  number: string | null;
  status: InvoiceStatus;
  periodStart: string | null;
  periodEnd: string | null;
  issueDate: string | null;
  dueDate: string | null;
  currency: string;
  total: number;
  credited: number;
  settled: number;
  balance: number;
  autoGenerated: boolean;
  originalInvoiceId: string | null;
}

export interface InvoiceDTO extends InvoiceListItemDTO {
  supplyType: SupplyType;
  placeOfSupply: string | null;
  taxMode: TaxMode;
  gstRate: number;
  subtotal: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  feeRevenue: number;
  amountInWords: string;
  notes: string | null;
  reason: string | null;
  voidReason: string | null;
  remindersPaused: boolean;
  remindersSent: number[];
  lastReminderAt: string | null;
  lines: InvoiceLineDTO[];
  payments: InvoicePaymentDTO[];
  creditNotes: InvoiceListItemDTO[];
  /** Ready-to-share WhatsApp text and UPI link (issued invoices). */
  shareText: string | null;
  upiLink: string | null;
}

export interface BillingOverviewDTO {
  agencyReady: boolean;
  agencyProblems: string[];
  profile: ClientBillingDTO | null;
  fees: ClientFeeDTO[];
  invoices: InvoiceListItemDTO[];
  totals: { outstanding: number; overdue: number; paidThisFy: number; currency: string };
}

export interface TimeEntryDTO {
  id: string;
  userId: string | null;
  userName: string;
  date: string;
  hours: number;
  note: string | null;
  /** Only for roles that see billing. */
  cost: number | null;
}

export interface ClientCostDTO {
  id: string;
  category: CostCategory;
  description: string;
  amount: number;
  month: string;
  recurring: boolean;
  endMonth: string | null;
}

export interface CostRateDTO {
  userId: string;
  name: string;
  email: string;
  role: string;
  hourlyCost: number | null;
}

export interface ClientProfitDTO {
  currency: string;
  converted: boolean;
  months: ProfitMonth[];
  totals: ProfitMonth;
}

export interface ProfitabilityRowDTO {
  workspaceId: string;
  name: string;
  totals: ProfitMonth;
  outstanding: number;
}

export interface ProfitabilityDTO {
  currency: string;
  from: string;
  to: string;
  rows: ProfitabilityRowDTO[];
  totals: ProfitMonth;
}

export interface PortalInvoicesDTO {
  enabled: boolean;
  invoices: InvoiceListItemDTO[];
  payTo: PayToDTO | null;
  payee: string | null;
}
