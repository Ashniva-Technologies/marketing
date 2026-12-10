/**
 * Offline sales (store, POS, phone orders): the columns a file can map to, reading amounts and dates the way shops
 * write them, how sure a match to a lead / visitor / campaign is, and the shapes the API returns.
 * Pure helpers, shared by the API, the worker (Google Sheet pulls) and the web app (column mapping).
 */
import { z } from "zod";
import type { Platform } from "./platforms";

export const OFFLINE_SALE_FIELDS = ["orderId", "orderedAt", "amount", "currency", "email", "phone", "gclid", "fbclid", "couponCode", "location"] as const;
export type OfflineSaleField = (typeof OFFLINE_SALE_FIELDS)[number];

export const OFFLINE_SALE_FIELD_INFO: Record<OfflineSaleField, { label: string; required: boolean; hint: string }> = {
  orderId: { label: "Order / bill number", required: true, hint: "Unique per sale. Importing the same number again is skipped as a duplicate." },
  orderedAt: { label: "Sale date", required: true, hint: "2026-12-01, 01/12/2026 or 1 Dec 2026; a time is optional." },
  amount: { label: "Amount", required: true, hint: "The sale value, e.g. 2,499.00 or ₹2499." },
  currency: { label: "Currency", required: false, hint: "Three letters, e.g. INR. Empty = the workspace currency." },
  email: { label: "Customer email", required: false, hint: "Used only to match and as a one-way hash; never stored as typed." },
  phone: { label: "Customer phone", required: false, hint: "Used only to match and as a one-way hash; never stored as typed." },
  gclid: { label: "Google click id (gclid)", required: false, hint: "If your store form or CRM captured it." },
  fbclid: { label: "Meta click id (fbclid)", required: false, hint: "If your store form or CRM captured it." },
  couponCode: { label: "Coupon code", required: false, hint: "Codes linked to a campaign credit that campaign." },
  location: { label: "Store / branch", required: false, hint: "Shown in the report, e.g. Andheri store." },
};

/** Column headers people commonly use for each field, compared without case, spaces, dashes or underscores. */
const HEADER_ALIASES: Record<OfflineSaleField, string[]> = {
  orderId: ["orderid", "order", "ordernumber", "orderno", "billno", "billnumber", "invoiceno", "invoicenumber", "invoice", "receiptno", "transactionid", "txnid", "id"],
  orderedAt: ["date", "orderdate", "saledate", "billdate", "invoicedate", "orderedat", "createdat", "datetime", "time", "purchasedate"],
  amount: ["amount", "total", "value", "ordervalue", "saleamount", "billamount", "netamount", "grandtotal", "revenue", "price"],
  currency: ["currency", "currencycode", "cur"],
  email: ["email", "emailaddress", "customeremail", "mail"],
  phone: ["phone", "phonenumber", "mobile", "mobilenumber", "customerphone", "contactnumber", "contact", "whatsapp"],
  gclid: ["gclid", "googleclickid"],
  fbclid: ["fbclid", "metaclickid", "facebookclickid"],
  couponCode: ["coupon", "couponcode", "promocode", "discountcode", "voucher", "code"],
  location: ["store", "storename", "branch", "location", "outlet", "pos", "shop"],
};

const plain = (s: string) => s.toLowerCase().replace(/[\s_\-.#/]/g, "");

export type OfflineSaleMapping = Partial<Record<OfflineSaleField, string>>;

/** Best guess at which column holds which field. Each column is used once. */
export function suggestOfflineMapping(headers: string[]): OfflineSaleMapping {
  const out: OfflineSaleMapping = {};
  const used = new Set<string>();
  for (const field of OFFLINE_SALE_FIELDS) {
    for (const alias of HEADER_ALIASES[field]) {
      const hit = headers.find((h) => !used.has(h) && plain(h) === alias);
      if (hit) {
        out[field] = hit;
        used.add(hit);
        break;
      }
    }
  }
  return out;
}

/** "₹2,499.50", "2.499,50" (European) and "Rs. 2499" → number. Null when it isn't an amount. */
export function parseSaleAmount(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null;
  if (typeof raw !== "string") return null;
  let s = raw.trim().replace(/^(rs\.?|inr|usd|eur|gbp|aed)\s*/i, "").replace(/[^\d.,\-]/g, "");
  if (!s || !/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  // Comma as the decimal mark: "2.499,50" or "2499,5".
  if (lastComma > lastDot && s.length - lastComma - 1 <= 2) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export const DATE_FORMATS = ["auto", "dmy", "mdy", "ymd"] as const;
export type SaleDateFormat = (typeof DATE_FORMATS)[number];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A sale date as shops write it. "auto" reads 01/12/2026 day-first (India, UK), unless the first number is over 12.
 * Spreadsheet serial numbers (Excel days since 1899-12-30) and spreadsheet date cells are read as wall-clock times.
 * Times without a zone are read in `offsetMinutes` (the workspace's UTC offset). Null when it isn't a date.
 */
export function parseSaleDate(raw: unknown, format: SaleDateFormat = "auto", offsetMinutes = 0): Date | null {
  // Spreadsheet cells come as dates holding the wall-clock time as UTC.
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : new Date(raw.getTime() - offsetMinutes * 60_000);
  if (typeof raw === "number") {
    if (raw > 20_000 && raw < 80_000) return new Date(Math.round((raw - 25_569) * 86_400_000) - offsetMinutes * 60_000);
    return null;
  }
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  // ISO with a zone: exact.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i.exec(s);
  let hh = time ? Number(time[1]) : 0;
  const mi = time ? Number(time[2]) : 0;
  const ss = time?.[3] ? Number(time[3]) : 0;
  if (time?.[4]) hh = (hh % 12) + (time[4].toLowerCase() === "pm" ? 12 : 0);
  const datePart = time ? s.slice(0, time.index).trim() : s;
  let y: number, m: number, d: number;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(datePart))) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{1,2})[-/. ]([a-z]{3})[a-z]*[-/., ]+(\d{2,4})/i.exec(datePart)) && MONTHS.includes(match[2]!.toLowerCase())) {
    [d, m, y] = [Number(match[1]), MONTHS.indexOf(match[2]!.toLowerCase()) + 1, Number(match[3])];
  } else if ((match = /^([a-z]{3})[a-z]*[ ]+(\d{1,2}),?[ ]+(\d{4})/i.exec(datePart)) && MONTHS.includes(match[1]!.toLowerCase())) {
    [m, d, y] = [MONTHS.indexOf(match[1]!.toLowerCase()) + 1, Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(datePart))) {
    const a = Number(match[1]);
    const b = Number(match[2]);
    y = Number(match[3]);
    if (format === "mdy" || (format === "auto" && a <= 12 && b > 12)) [m, d] = [a, b];
    else [d, m] = [a, b];
    if (format === "ymd") return null;
  } else return null;
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh > 23 || mi > 59 || ss > 59 || y < 2000 || y > 2100) return null;
  const at = Date.UTC(y, m - 1, d, hh, mi, ss);
  const check = new Date(at);
  if (check.getUTCDate() !== d) return null;
  return new Date(at - offsetMinutes * 60_000);
}

/** Minutes a time zone is ahead of UTC at `at` (330 for Asia/Kolkata). 0 for an unknown zone. */
export function zoneOffsetMinutes(timeZone: string, at = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
  } catch {
    return 0;
  }
}

/** One sale after its columns were read, before matching. Email and phone are still as typed (never stored). */
export interface OfflineSaleInput {
  orderId: string;
  orderedAt: Date;
  amount: number;
  currency: string;
  email: string | null;
  phone: string | null;
  gclid: string | null;
  fbclid: string | null;
  couponCode: string | null;
  location: string | null;
}

const cell = (v: unknown, max = 200): string | null => {
  if (v == null) return null;
  const s = (v instanceof Date ? v.toISOString() : String(v)).trim();
  return s ? s.slice(0, max) : null;
};

/** Reads one row with a mapping. Returns the sale or why the row can't be used. */
export function readOfflineSaleRow(
  row: Record<string, unknown>,
  mapping: OfflineSaleMapping,
  opts: { currency: string; dateFormat?: SaleDateFormat; offsetMinutes?: number; now?: Date },
): { sale: OfflineSaleInput } | { error: string } {
  const get = (f: OfflineSaleField) => (mapping[f] ? row[mapping[f]!] : undefined);
  const orderId = cell(get("orderId"), 100);
  if (!orderId) return { error: "No order number." };
  const orderedAt = parseSaleDate(get("orderedAt") ?? null, opts.dateFormat ?? "auto", opts.offsetMinutes ?? 0);
  if (!orderedAt) return { error: `"${cell(get("orderedAt")) ?? ""}" is not a date.` };
  const now = opts.now ?? new Date();
  if (orderedAt.getTime() > now.getTime() + 86_400_000) return { error: "The sale date is in the future." };
  const amount = parseSaleAmount(get("amount") ?? null);
  if (amount == null) return { error: `"${cell(get("amount")) ?? ""}" is not an amount.` };
  if (amount < 0) return { error: "The amount is negative (returns are not imported)." };
  if (amount > 1_000_000_000) return { error: "The amount is too large." };
  const currency = (cell(get("currency"), 3) ?? opts.currency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { error: `"${currency}" is not a currency code.` };
  const email = cell(get("email"), 200);
  const phone = cell(get("phone"), 40);
  return {
    sale: {
      orderId,
      orderedAt,
      amount,
      currency,
      email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
      phone: phone && phone.replace(/\D/g, "").length >= 7 ? phone : null,
      gclid: cell(get("gclid"), 200),
      fbclid: cell(get("fbclid"), 300),
      couponCode: cell(get("couponCode"), 50)?.toUpperCase() ?? null,
      location: cell(get("location"), 100),
    },
  };
}

// ───────── Matching ─────────

export const OFFLINE_MATCHES = ["order_id", "gclid", "fbclid", "phone_email", "email", "phone", "visitor", "coupon"] as const;
export type OfflineMatch = (typeof OFFLINE_MATCHES)[number];

/** How sure each kind of match is (0-100). An order id or click id is exact; a coupon code only names the campaign. */
export const OFFLINE_MATCH_CONFIDENCE: Record<OfflineMatch, number> = {
  order_id: 100,
  phone_email: 98,
  gclid: 95,
  fbclid: 95,
  email: 90,
  phone: 85,
  visitor: 70,
  coupon: 60,
};

export const OFFLINE_MATCH_LABELS: Record<OfflineMatch | "none", string> = {
  order_id: "Order number (lead)",
  gclid: "Google click id",
  fbclid: "Meta click id",
  phone_email: "Phone and email (lead)",
  email: "Email (lead)",
  phone: "Phone (lead)",
  visitor: "Website visitor",
  coupon: "Coupon code",
  none: "Not matched",
};

/** The strongest of the signals found. */
export function bestMatch(found: OfflineMatch[]): { matchedBy: OfflineMatch | null; confidence: number } {
  let best: OfflineMatch | null = null;
  for (const m of found) if (!best || OFFLINE_MATCH_CONFIDENCE[m] > OFFLINE_MATCH_CONFIDENCE[best]) best = m;
  return { matchedBy: best, confidence: best ? OFFLINE_MATCH_CONFIDENCE[best] : 0 };
}

// ───────── API shapes ─────────

export const offlineMappingSchema = z.object({
  orderId: z.string().max(200).optional(),
  orderedAt: z.string().max(200).optional(),
  amount: z.string().max(200).optional(),
  currency: z.string().max(200).optional(),
  email: z.string().max(200).optional(),
  phone: z.string().max(200).optional(),
  gclid: z.string().max(200).optional(),
  fbclid: z.string().max(200).optional(),
  couponCode: z.string().max(200).optional(),
  location: z.string().max(200).optional(),
});

export const offlineImportOptionsSchema = z.object({
  mapping: offlineMappingSchema.refine((m) => m.orderId && m.orderedAt && m.amount, "Pick the columns for order number, date and amount."),
  dateFormat: z.enum(DATE_FORMATS).default("auto"),
  /** Save the mapping under this name for next time */
  saveAs: z.string().trim().max(60).optional(),
});
export type OfflineImportOptions = z.infer<typeof offlineImportOptionsSchema>;

export const offlineSavedMappingSchema = z.object({
  name: z.string().trim().min(1, "Name it.").max(60),
  mapping: offlineMappingSchema,
  dateFormat: z.enum(DATE_FORMATS).default("auto"),
  /** A Google Sheet's address (shared "Anyone with the link" or published to the web) */
  sheetUrl: z.string().trim().max(1000).nullable().optional(),
  /** 0 = no scheduled pull; else every 6, 12 or 24 hours */
  sheetEveryHours: z.union([z.literal(0), z.literal(6), z.literal(12), z.literal(24)]).default(0),
});
export type OfflineSavedMappingInput = z.infer<typeof offlineSavedMappingSchema>;

export const offlineSettingsSchema = z.object({
  updateLeads: z.boolean().optional(),
  sendConversions: z.boolean().optional(),
  sendUnmatched: z.boolean().optional(),
  couponCampaigns: z.record(z.string().trim().min(1).max(50), z.string().min(1).max(40)).optional(),
});
export type OfflineSettingsInput = z.infer<typeof offlineSettingsSchema>;

/** Developer API / Zapier: one sale or up to 500. */
export const apiOfflineSaleSchema = z.object({
  order_id: z.string().trim().min(1).max(100),
  ordered_at: z.string().trim().min(1).max(40),
  amount: z.union([z.number(), z.string().max(40)]),
  currency: z.string().trim().length(3).optional(),
  email: z.string().trim().max(200).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  gclid: z.string().trim().max(200).optional().nullable(),
  fbclid: z.string().trim().max(300).optional().nullable(),
  coupon_code: z.string().trim().max(50).optional().nullable(),
  location: z.string().trim().max(100).optional().nullable(),
});
export const apiOfflineSalesSchema = z.union([apiOfflineSaleSchema, z.object({ sales: z.array(apiOfflineSaleSchema).min(1).max(500) })]);

export interface OfflineParseDTO {
  fileName: string;
  headers: string[];
  /** First rows, for the preview */
  sample: Record<string, string>[];
  rows: number;
  suggested: OfflineSaleMapping;
}

export interface OfflinePreviewRowDTO {
  row: number;
  orderId: string | null;
  orderedAt: string | null;
  amount: number | null;
  currency: string | null;
  error: string | null;
  duplicate: boolean;
  matchedBy: OfflineMatch | null;
  confidence: number;
  leadName: string | null;
  campaignName: string | null;
}

export interface OfflinePreviewDTO {
  rows: number;
  valid: number;
  invalid: number;
  duplicates: number;
  matched: number;
  preview: OfflinePreviewRowDTO[];
}

export interface OfflineImportResultDTO {
  importId: string;
  rows: number;
  created: number;
  duplicates: number;
  invalid: number;
  matched: number;
  leadsWon: number;
  conversionsQueued: number;
  errors: { row: number; message: string }[];
}

export interface OfflineImportDTO {
  id: string;
  source: string;
  fileName: string | null;
  rows: number;
  created: number;
  duplicates: number;
  invalid: number;
  matched: number;
  createdAt: string;
}

export interface OfflineSavedMappingDTO {
  id: string;
  name: string;
  mapping: OfflineSaleMapping;
  dateFormat: SaleDateFormat;
  sheetUrl: string | null;
  sheetEveryHours: number;
  sheetLastAt: string | null;
  sheetNextAt: string | null;
  sheetLastError: string | null;
}

export interface OfflineSettingsDTO {
  updateLeads: boolean;
  sendConversions: boolean;
  sendUnmatched: boolean;
  couponCampaigns: Record<string, string>;
  /** Meta / Google destinations that are on (Conversions page) */
  destinations: ("META" | "GOOGLE")[];
}

export interface OfflineSaleDTO {
  id: string;
  orderId: string;
  orderedAt: string;
  amount: number;
  currency: string;
  location: string | null;
  source: string;
  matchedBy: OfflineMatch | null;
  confidence: number;
  leadId: string | null;
  leadName: string | null;
  campaignName: string | null;
  platform: Platform | null;
  channel: string;
}

export interface OfflineReportDTO {
  from: string;
  to: string;
  currency: string;
  totals: {
    sales: number;
    revenue: number;
    matched: number;
    /** 0-1 */
    matchRate: number;
    attributedRevenue: number;
    onlineRevenue: number;
    offlineRevenue: number;
  };
  byCampaign: { campaignId: string | null; name: string; platform: Platform | null; sales: number; revenue: number; spend: number; roas: number | null }[];
  byMatch: { matchedBy: OfflineMatch | "none"; sales: number; revenue: number }[];
  byLocation: { location: string; sales: number; revenue: number; matched: number }[];
  /** Online = won lead value + Shopify orders in range; offline = these sales */
  split: { label: string; revenue: number }[];
  recent: OfflineSaleDTO[];
}
