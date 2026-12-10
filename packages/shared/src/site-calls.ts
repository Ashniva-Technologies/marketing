/** Call and WhatsApp tracking for a website: click events, tracking numbers and the call log. */
import { z } from "zod";
import type { Channel } from "./site-analytics";

export const SITE_CALL_NUMBERS_MAX = 25;
/** Events that count as a conversion even when the site has no form. */
export const SITE_CALL_EVENTS = ["call_click", "whatsapp_click", "call"] as const;
export type SiteCallEvent = (typeof SITE_CALL_EVENTS)[number];
export const SITE_CALL_EVENT_LABELS: Record<SiteCallEvent, string> = { call_click: "Call button taps", whatsapp_click: "WhatsApp taps", call: "Phone calls" };
/** How long after a visitor was shown a tracking number a call to it is still credited to that visit. */
export const SITE_CALL_WINDOW_MS = 60 * 60_000;

const phoneText = z
  .string()
  .trim()
  .min(6, "Enter the phone number.")
  .max(24, "That number is too long.")
  .regex(/^\+?[\d\s().-]+$/, "Use digits, spaces and + only.")
  .refine((v) => v.replace(/\D/g, "").length >= 7 && v.replace(/\D/g, "").length <= 15, "A phone number has 7 to 15 digits.");
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

export const siteCallNumberSchema = z.object({
  number: phoneText,
  label: optionalText(60),
  matchSource: optionalText(60),
  matchCampaign: optionalText(100),
});
export const updateSiteCallNumberSchema = siteCallNumberSchema.partial();
export const siteCallSettingsSchema = z.object({
  mainNumber: phoneText.nullable().or(z.literal("").transform(() => null)),
  selector: z.string().trim().max(120).optional().nullable().transform((v) => v || null),
});

export interface SiteCallNumberDTO {
  id: string;
  number: string;
  label: string | null;
  matchSource: string | null;
  matchCampaign: string | null;
  createdAt: string;
  /** Visits shown this number in the last 7 days */
  shown7d: number;
}
export interface SiteCallSettingsDTO {
  mainNumber: string | null;
  selector: string | null;
  webhookReady: boolean;
  numbers: SiteCallNumberDTO[];
}

export interface SiteCallsReportDTO {
  totals: { callClicks: number; whatsappClicks: number; calls: number; answered: number; unmatched: number };
  rows: { label: string; channel: Channel | null; callClicks: number; whatsappClicks: number; calls: number; answered: number }[];
  pages: { path: string; callClicks: number; whatsappClicks: number }[];
  recent: { at: string; from: string | null; to: string | null; answered: boolean; durationSec: number; label: string | null; leadId: string | null }[];
}
