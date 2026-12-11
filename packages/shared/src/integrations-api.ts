/**
 * Developer API for no-code tools and BI: Looker Studio datasets, and Zapier / Make REST hooks, polling triggers
 * and actions. Everything is authenticated with an organization's Developer API key (Authorization: Bearer ak_live_…).
 */
import { z } from "zod";
import { LEAD_NOTE_MAX, LEAD_STATUSES, LEAD_VALUE_MAX } from "./dto";

export const HOOK_EVENTS = ["lead.created", "lead.status_changed", "lead.won", "conversion.sent", "alert.fired"] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

export const HOOK_EVENT_LABELS: Record<HookEvent, string> = {
  "lead.created": "New lead",
  "lead.status_changed": "Lead status changed",
  "lead.won": "Lead won",
  "conversion.sent": "Conversion sent to an ad platform",
  "alert.fired": "Alert fired",
};

/** Header carrying `sha256=<hex HMAC-SHA256 of "<X-Ashniva-Timestamp>.<raw body>">`, keyed with the subscription secret. */
export const HOOK_SIGNATURE_HEADER = "X-Ashniva-Signature";
export const HOOK_TIMESTAMP_HEADER = "X-Ashniva-Timestamp";
/** Attempts per delivery before it is given up (1 now, then after 1, 5, 30 minutes, 2 and 6 hours). */
export const HOOK_RETRY_DELAYS_MIN = [1, 5, 30, 120, 360] as const;
/** Subscriptions per organization. */
export const HOOK_SUBSCRIPTIONS_MAX = 100;

export const hookSubscribeSchema = z.object({
  target_url: z.url({ error: "Send target_url as an https:// address." }).max(2000),
  event: z.enum(HOOK_EVENTS, { error: `event must be one of: ${HOOK_EVENTS.join(", ")}.` }),
  workspace_id: z.string().min(1).max(64).nullish(),
  source: z.enum(["zapier", "make", "api"]).optional(),
});
export type HookSubscribeInput = z.infer<typeof hookSubscribeSchema>;

export const apiLeadStatusSchema = z
  .object({
    status: z.enum(LEAD_STATUSES, { error: `status must be one of: ${LEAD_STATUSES.join(", ")}.` }),
    value: z.number().min(0).max(LEAD_VALUE_MAX).nullable().optional(),
    note: z.string().trim().max(LEAD_NOTE_MAX).nullable().optional(),
  })
  .strict();
export type ApiLeadStatusInput = z.infer<typeof apiLeadStatusSchema>;

export const LOOKER_DATASETS = ["campaign_daily", "leads", "site_daily", "lead_roi"] as const;
export type LookerDataset = (typeof LOOKER_DATASETS)[number];

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates are YYYY-MM-DD.");
/** Read endpoints: a date range of up to 3 years, cursor paging (page_size up to 5,000 rows). */
export const pagedRangeQuery = z
  .object({
    from: isoDay,
    to: isoDay,
    page_size: z.coerce.number().int().min(1).max(5000).default(1000),
    cursor: z.string().max(200).optional(),
  })
  .refine((v) => v.from <= v.to && (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 1100, { message: "Ask for at most three years, with from on or before to.", path: ["from"] });

/** Opaque cursor: the offset of the next row. */
export const encodeCursor = (offset: number) => Buffer.from(JSON.stringify({ o: offset })).toString("base64url");
export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const o = (JSON.parse(Buffer.from(cursor, "base64url").toString()) as { o?: unknown }).o;
    return typeof o === "number" && Number.isInteger(o) && o >= 0 ? o : 0;
  } catch {
    return 0;
  }
}

export interface PagedResponse<T> {
  data: T[];
  /** Pass as `cursor` for the next page; null on the last page */
  next_cursor: string | null;
}
