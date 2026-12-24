/** The AI weekly summary of a website: a few plain lines on what happened, why, and the one thing to fix. */
import { z } from "zod";

/** Summaries are always in English; "hi" is still accepted from pages opened before that and reads as "en". */
export const siteSummarySettingsSchema = z.object({ language: z.enum(["en", "hi"]).transform(() => "en" as const) });

/** Manual regenerations allowed per site per week, and the wait between two of them. */
export const SITE_SUMMARY_REGEN_PER_WEEK = 5;
export const SITE_SUMMARY_REGEN_COOLDOWN_SEC = 60;

export interface SiteAiSummaryDTO {
  /** Monday of the week summarised (YYYY-MM-DD) and the Sunday it ends on */
  weekStart: string;
  weekEnd: string;
  language: "en";
  /** "AI" when the model wrote it; "RULES" for the plain fallback (AI off, out of tokens, or it failed) */
  source: "AI" | "RULES";
  /** What happened, why, and (last) the one thing to fix */
  lines: string[];
  generatedAt: string;
  /** Whether this person may regenerate it now, and how many regenerations are left this week */
  canRegenerate: boolean;
  regenerationsLeft: number;
}
