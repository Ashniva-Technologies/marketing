/**
 * Invoice and payment totals a CRM sends along with a lead. They arrive as ordinary fields ("Billing total": "₹12,500",
 * "Received": "-"), so they are read from there by name.
 */
export interface LeadAmount {
  amount: number;
  /** "INR" when the CRM wrote a rupee sign; null means the workspace's currency. */
  currency: "INR" | null;
}

export interface LeadBilling {
  invoiced: LeadAmount | null;
  received: LeadAmount | null;
}

const INVOICED = ["billingtotal", "invoiceamount", "invoicetotal", "invoicedamount", "invoiced", "billedamount"];
const RECEIVED = ["received", "receivedamount", "amountreceived", "paymentreceived"];

const plain = (k: string) => k.toLowerCase().replace(/[\s_-]/g, "");

/** Only a bare amount counts, so a "Received" date or note from another CRM is not read as money. */
function amountIn(fields: Record<string, string[]>, names: string[]): LeadAmount | null {
  for (const [key, values] of Object.entries(fields)) {
    if (!names.includes(plain(key))) continue;
    const raw = values[0]?.trim() ?? "";
    const match = /^(₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)$/i.exec(raw);
    if (match) return { amount: Number(match[2]!.replace(/,/g, "")), currency: match[1] ? "INR" : null };
  }
  return null;
}

export const leadBilling = (fields: Record<string, string[]>): LeadBilling => ({ invoiced: amountIn(fields, INVOICED), received: amountIn(fields, RECEIVED) });
