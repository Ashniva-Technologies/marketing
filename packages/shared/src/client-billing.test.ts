import { describe, expect, it } from "vitest";
import {
  agencyBillingSchema,
  amountInWords,
  clientFeeSchema,
  dueReminder,
  feeLines,
  financialYear,
  formatInvoiceNumber,
  gstinCheckChar,
  gstinProblem,
  invoiceStatus,
  invoiceTotals,
  monthBounds,
  monthRange,
  placeOfSupplyFor,
  profitMonth,
  supplyType,
  upiLink,
  type FeeConfig,
  type PeriodActivity,
} from "./client-billing";
import { ROLES, can } from "./roles";

const fee = (f: Partial<FeeConfig> & Pick<FeeConfig, "kind">): FeeConfig => ({
  id: f.kind,
  label: f.kind,
  amount: null,
  percent: null,
  minAmount: null,
  maxAmount: null,
  unit: null,
  startDate: null,
  endDate: null,
  prorate: true,
  taxable: true,
  sacCode: null,
  ...f,
});

const NOV = monthBounds("2026-11");
const activity = (spend: Record<string, number> = {}, qualified: Record<string, number> = {}, won: Record<string, number> = {}): PeriodActivity => ({ spendByDay: spend, qualifiedByDay: qualified, wonByDay: won });

describe("GSTIN", () => {
  it("accepts a real-shaped GSTIN whose check character matches", () => {
    const first14 = "27AAPFU0939F1Z";
    const gstin = first14 + gstinCheckChar(first14);
    expect(gstin).toBe("27AAPFU0939F1ZV");
    expect(gstinProblem(gstin)).toBeNull();
    expect(gstinProblem(gstin.toLowerCase())).toBeNull();
  });
  it("rejects a typo, a bad shape and an unknown state code", () => {
    expect(gstinProblem("27AAPFU0939F1ZW")).toMatch(/last character/);
    expect(gstinProblem("27AAPFU0939F1Z")).toMatch(/15 characters/);
    expect(gstinProblem("2AAAPFU0939F1ZV")).toMatch(/isn't a GSTIN/);
    const bad = "99AAPFU0939F1Z";
    expect(gstinProblem(bad + gstinCheckChar(bad))).toMatch(/state code/);
  });
  it("makes the agency's state match its GSTIN", () => {
    const base = { legalName: "Acme", addressLine1: "1 Road", city: "Pune", gstin: "27AAPFU0939F1ZV" };
    expect(agencyBillingSchema.safeParse({ ...base, stateCode: "27" }).success).toBe(true);
    const wrong = agencyBillingSchema.safeParse({ ...base, stateCode: "29" });
    expect(wrong.success).toBe(false);
    expect(wrong.error?.issues[0]?.path).toEqual(["stateCode"]);
  });
});

describe("financial year and numbering", () => {
  it("runs April to March", () => {
    expect(financialYear("2026-04-01")).toBe("2026-27");
    expect(financialYear("2027-03-31")).toBe("2026-27");
    expect(financialYear("2027-04-01")).toBe("2027-28");
    expect(financialYear("2099-12-01")).toBe("2099-00");
  });
  it("formats numbers within GST's 16 characters", () => {
    const n = formatInvoiceNumber("INV", "2026-27", 7);
    expect(n).toBe("INV/26-27/0007");
    expect(formatInvoiceNumber("ACMEX", "2026-27", 9999).length).toBeLessThanOrEqual(16);
  });
});

describe("place of supply and tax split", () => {
  it("uses the registered client's GSTIN state, else its address; exports go outside India", () => {
    expect(placeOfSupplyFor({ gstin: "27AAPFU0939F1ZV", stateCode: "29", taxMode: "GST" })).toBe("27");
    expect(placeOfSupplyFor({ gstin: null, stateCode: "29", taxMode: "GST" })).toBe("29");
    expect(placeOfSupplyFor({ gstin: null, stateCode: "29", taxMode: "EXPORT_LUT" })).toBe("96");
  });
  it("CGST+SGST inside the state, IGST across states, nothing for LUT exports or unregistered agencies", () => {
    expect(supplyType("GST", "27", "27")).toBe("INTRA");
    expect(supplyType("GST", "27", "29")).toBe("INTER");
    expect(supplyType("EXPORT_LUT", "27", "96")).toBe("EXPORT");
    expect(supplyType("NONE", "27", "27")).toBe("NONE");
    expect(supplyType("GST", "27", "96")).toBe("INTER"); // export without LUT pays IGST
  });
  it("splits 18% into 9% + 9% intra-state and rounds the total to the rupee", () => {
    const t = invoiceTotals([{ quantity: 1, unitPrice: 50_000.5, taxable: true }, { quantity: 3, unitPrice: 333.33, taxable: true }], "INTRA");
    expect(t.subtotal).toBe(51_000.49);
    expect(t.cgst).toBe(4590.04);
    expect(t.sgst).toBe(4590.04);
    expect(t.igst).toBe(0);
    expect(t.total).toBe(60_181);
    expect(t.roundOff).toBe(0.43);
  });
  it("charges IGST inter-state, leaves pass-through spend untaxed and out of fee revenue", () => {
    const t = invoiceTotals(
      [
        { quantity: 1, unitPrice: 10_000, taxable: true, kind: "RETAINER" },
        { quantity: 1, unitPrice: 2_00_000, taxable: false, kind: "PASS_THROUGH" },
      ],
      "INTER",
    );
    expect(t.taxableValue).toBe(10_000);
    expect(t.igst).toBe(1800);
    expect(t.total).toBe(2_11_800);
    expect(t.feeRevenue).toBe(10_000);
  });
  it("no tax on exports, and rounding can be turned off", () => {
    const t = invoiceTotals([{ quantity: 1, unitPrice: 999.99, taxable: true }], "EXPORT", 18, false);
    expect(t.cgst + t.sgst + t.igst).toBe(0);
    expect(t.total).toBe(999.99);
    expect(t.roundOff).toBe(0);
  });
});

describe("amount in words", () => {
  it("uses lakh and crore for rupees", () => {
    expect(amountInWords(118_000)).toBe("Rupees One Lakh Eighteen Thousand Only");
    expect(amountInWords(12_34_56_789.5)).toBe("Rupees Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine and Fifty Paise Only");
    expect(amountInWords(0)).toBe("Rupees Zero Only");
  });
  it("uses million for other currencies", () => {
    expect(amountInWords(1_250_000.05, "USD")).toBe("US Dollars One Million Two Hundred Fifty Thousand and Five Cents Only");
  });
});

describe("fee lines", () => {
  it("bills a full retainer, and pro-rates one that started mid-month", () => {
    const full = feeLines([fee({ kind: "RETAINER", amount: 30_000 })], NOV, activity());
    expect(full[0]).toMatchObject({ quantity: 1, unitPrice: 30_000, note: null });
    const late = feeLines([fee({ kind: "RETAINER", amount: 30_000, startDate: "2026-11-16" })], NOV, activity());
    expect(late[0]).toMatchObject({ unitPrice: 15_000, note: "Pro-rated: 15 of 30 days" });
    const notProrated = feeLines([fee({ kind: "RETAINER", amount: 30_000, startDate: "2026-11-16", prorate: false })], NOV, activity());
    expect(notProrated[0]!.unitPrice).toBe(30_000);
    expect(feeLines([fee({ kind: "RETAINER", amount: 30_000, endDate: "2026-10-31" })], NOV, activity())).toEqual([]);
  });
  it("charges a % of the spend in the active days, with the minimum and maximum (pro-rated too)", () => {
    const spend = { "2026-11-01": 50_000, "2026-11-20": 50_000, "2026-12-01": 99_999 };
    const pct = feeLines([fee({ kind: "SPEND_PERCENT", percent: 10 })], NOV, activity(spend));
    expect(pct[0]!.unitPrice).toBe(10_000);
    const min = feeLines([fee({ kind: "SPEND_PERCENT", percent: 10, minAmount: 15_000 })], NOV, activity(spend));
    expect(min[0]).toMatchObject({ unitPrice: 15_000 });
    expect(min[0]!.note).toContain("minimum fee applied");
    const max = feeLines([fee({ kind: "SPEND_PERCENT", percent: 10, maxAmount: 8000 })], NOV, activity(spend));
    expect(max[0]!.unitPrice).toBe(8000);
    // From the 16th: only the 20th's spend counts, the minimum is half.
    const half = feeLines([fee({ kind: "SPEND_PERCENT", percent: 10, minAmount: 12_000, startDate: "2026-11-16" })], NOV, activity(spend));
    expect(half[0]!.unitPrice).toBe(6000);
  });
  it("charges per qualified lead or sale, and skips a month with none", () => {
    const lines = feeLines(
      [fee({ kind: "PERFORMANCE", amount: 500, unit: "QUALIFIED_LEAD", id: "q" }), fee({ kind: "PERFORMANCE", amount: 5000, unit: "WON_LEAD", id: "w" })],
      NOV,
      activity({}, { "2026-11-02": 3, "2026-11-30": 2 }, {}),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: 5, unitPrice: 500, note: "5 qualified leads × INR 500.00" });
  });
  it("bills a one-time item once, in its month", () => {
    const setup = fee({ kind: "ONE_TIME", amount: 25_000, startDate: "2026-11-05", id: "setup" });
    expect(feeLines([setup], NOV, activity())).toHaveLength(1);
    expect(feeLines([setup], monthBounds("2026-12"), activity())).toHaveLength(0);
    expect(feeLines([setup], NOV, activity(), { currency: "INR", billedOneTimeIds: new Set(["setup"]) })).toHaveLength(0);
  });
  it("passes ad spend through as its own untaxed line", () => {
    const parsed = clientFeeSchema.parse({ kind: "PASS_THROUGH", label: "Ad spend" });
    expect(parsed.taxable).toBe(false);
    const lines = feeLines([{ ...fee({ kind: "PASS_THROUGH" }), taxable: parsed.taxable }], NOV, activity({ "2026-11-03": 1234.567 }));
    expect(lines[0]).toMatchObject({ kind: "PASS_THROUGH", unitPrice: 1234.57, taxable: false });
  });
  it("needs the right numbers for each kind", () => {
    expect(clientFeeSchema.safeParse({ kind: "RETAINER", label: "R" }).success).toBe(false);
    expect(clientFeeSchema.safeParse({ kind: "SPEND_PERCENT", label: "S", percent: 10, minAmount: 5, maxAmount: 1 }).success).toBe(false);
    expect(clientFeeSchema.safeParse({ kind: "ONE_TIME", label: "Setup", amount: 1 }).success).toBe(false);
  });
});

describe("status and reminders", () => {
  const base = { status: "ISSUED" as const, total: 1000, credited: 0, settled: 0, dueDate: "2026-11-15" };
  it("moves from issued to partly paid, paid and overdue", () => {
    expect(invoiceStatus(base, "2026-11-10")).toBe("ISSUED");
    expect(invoiceStatus({ ...base, settled: 400 }, "2026-11-10")).toBe("PARTLY_PAID");
    expect(invoiceStatus({ ...base, settled: 400 }, "2026-11-16")).toBe("OVERDUE");
    expect(invoiceStatus({ ...base, settled: 900, credited: 100 }, "2026-12-30")).toBe("PAID");
    expect(invoiceStatus({ ...base, status: "VOID" }, "2026-12-30")).toBe("VOID");
  });
  it("sends the latest reminder reached, once, and never a burst of old ones", () => {
    const schedule = [-3, 0, 3, 7];
    expect(dueReminder(schedule, "2026-11-15", "2026-11-10", [])).toEqual({ send: null, markSent: [] });
    expect(dueReminder(schedule, "2026-11-15", "2026-11-12", [])).toEqual({ send: -3, markSent: [-3] });
    expect(dueReminder(schedule, "2026-11-15", "2026-11-12", [-3])).toEqual({ send: null, markSent: [] });
    expect(dueReminder(schedule, "2026-11-15", "2026-11-22", [-3])).toEqual({ send: 7, markSent: [0, 3, 7] });
    // The worker was down for weeks: mark everything, send nothing stale.
    expect(dueReminder(schedule, "2026-11-15", "2026-12-20", [])).toEqual({ send: null, markSent: [-3, 0, 3, 7] });
  });
});

describe("payment details and profit", () => {
  it("builds a UPI link for rupee invoices only", () => {
    expect(upiLink({ upiId: "acme@okhdfc", payee: "Acme Ads", amount: 1180, note: "INV/26-27/0001" })).toBe(
      "upi://pay?pa=acme%40okhdfc&pn=Acme%20Ads&am=1180.00&cu=INR&tn=INV%2F26-27%2F0001",
    );
    expect(upiLink({ upiId: "acme@okhdfc", payee: "Acme", amount: 10, note: "x", currency: "USD" })).toBeNull();
  });
  it("works out margin and margin %", () => {
    const m = profitMonth({ month: "2026-11", invoiced: 50_000, collected: 20_000, teamCost: 22_000, hours: 40, otherCost: 3000 });
    expect(m.margin).toBe(25_000);
    expect(m.marginPct).toBe(0.5);
    expect(profitMonth({ month: "2026-11", invoiced: 0, collected: 0, teamCost: 100, hours: 1, otherCost: 0 }).marginPct).toBeNull();
    expect(monthRange("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
  it("only owners and admins see client billing", () => {
    expect(ROLES.filter((r) => can(r, "client_billing:manage"))).toEqual(["OWNER", "ADMIN"]);
  });
});
