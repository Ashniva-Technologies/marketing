import { num } from "@ashniva/db";

type Amount = Parameters<typeof num>[0];

/**
 * What a lead is worth in ROI reports. A CRM that reports billing sends net collections: verified payments less refunds paid out,
 * without GST and refundable deposits. That figure wins whatever the lead's status, and it goes down when a refund is paid, on the
 * lead's own campaign and day. Leads whose CRM sends no billing keep the value booked when they were won.
 */
export function leadRevenue(l: { status: string; value: Amount; netCollections: Amount }): number {
  if (l.netCollections != null) return num(l.netCollections);
  return l.status === "WON" && l.value != null ? num(l.value) : 0;
}

/** The leads whose booked value counts, for grouped queries: add their `value` to the sum of `netCollections` of all leads. */
export const BOOKED_VALUE_ONLY = { status: "WON", netCollections: null } as const;
