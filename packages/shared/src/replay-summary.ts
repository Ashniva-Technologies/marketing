/** AI read-outs of session recordings: one visit, and "why people leave" one page across recent visits. */
import { z } from "zod";

/** Recent recordings read for a page summary, and how long a page summary is kept before it is rewritten. */
export const PAGE_SUMMARY_SESSIONS = 40;
export const PAGE_SUMMARY_DAYS = 30;
export const PAGE_SUMMARY_TTL_HOURS = 24;

/** "true" / "1" in a query string; anything else is false. */
const queryFlag = z.preprocess((v) => v === true || v === "true" || v === "1", z.boolean());

export const replaySummaryQuery = z.object({
  /** Summaries are always in English; "hi" is still accepted from pages opened before that and reads as "en". */
  language: z.enum(["en", "hi"]).default("en").transform(() => "en" as const),
  refresh: queryFlag,
});

export const pageSummaryQuery = replaySummaryQuery.extend({
  path: z.string().trim().min(1).max(500),
});

/** One step of a visit, as the model and the panel see it. No typed values, ever. */
export interface ReplayStep {
  /** Seconds from the start of the visit */
  at: number;
  kind: "page" | "click" | "rage_click" | "dead_click" | "error" | "form_start" | "form_field" | "form_error" | "form_submit" | "call" | "whatsapp" | "goal" | "leave";
  path: string | null;
  /** A short label: page title, element selector, form/field name or error text (trimmed, no emails or numbers) */
  detail: string | null;
}

export interface ReplayFacts {
  durationSec: number;
  pages: number;
  clicks: number;
  scrolls: number;
  inputs: number;
  rageClicks: number;
  deadClicks: number;
  errors: number;
  /** Longest stretch with nothing happening, in seconds */
  longestIdleSec: number;
  converted: boolean;
  device: string | null;
  channel: string | null;
  lastPath: string | null;
  /** Form fields touched (names only) and the one the visitor stopped at, if they left a form unsent */
  formFields: string[];
  stoppedAtField: string | null;
  steps: ReplayStep[];
}

export interface PageLeaveFacts {
  path: string;
  sessions: number;
  /** Sessions whose last page was this one, without converting */
  leftHere: number;
  converted: number;
  medianSecondsOnPage: number | null;
  medianScrollPct: number | null;
  rageClicks: { target: string; count: number }[];
  deadClicks: { target: string; count: number }[];
  errors: { message: string; count: number }[];
  /** Form fields people stopped at without sending */
  formStops: { form: string; field: string; count: number }[];
  devices: { device: string; sessions: number; leftHere: number }[];
}

export interface ReplaySummaryDTO {
  kind: "session" | "page";
  key: string;
  language: "en";
  source: "AI" | "RULES";
  summary: string;
  /** Where the visitor got stuck (session) or the main reasons people leave (page) */
  points: string[];
  facts: ReplayFacts | PageLeaveFacts;
  generatedAt: string;
}
