/**
 * Creative fatigue: an ad whose click-through rate has fallen well below its own first days while its costs
 * (or how often the same people see it) went up. And the AI copy variants made to replace it.
 */
import { z } from "zod";
import type { Platform } from "./platforms";

/** Thresholds, tuned to flag real wear-out and not one bad day. */
export const FATIGUE = {
  /** Days the ad must have run (with impressions) before it can be called tired */
  minActiveDays: 7,
  /** First active days that make its baseline, and the recent days compared with it */
  baselineDays: 3,
  recentDays: 3,
  /** Impressions each window needs, so tiny numbers don't trigger it */
  minImpressions: 1000,
  /** CTR at or below this share of the baseline counts as decay (0.7 = down 30% or more) */
  ctrRatio: 0.7,
  /** Supporting signals: CPC, cost per lead/conversion or frequency up by this share */
  cpcRise: 0.2,
  cplRise: 0.25,
  frequencyRise: 0.25,
  /** Days of metrics read per ad */
  lookbackDays: 45,
} as const;

export interface FatigueSignals {
  baselineFrom: string;
  baselineTo: string;
  recentFrom: string;
  recentTo: string;
  baselineCtr: number;
  recentCtr: number;
  /** Negative share, e.g. -0.42 = CTR down 42% */
  ctrChange: number;
  baselineCpc: number | null;
  recentCpc: number | null;
  cpcChange: number | null;
  /** Cost per conversion/lead in the ad account's currency */
  baselineCpl: number | null;
  recentCpl: number | null;
  cplChange: number | null;
  /** impressions / reach, where the platform reports reach */
  baselineFrequency: number | null;
  recentFrequency: number | null;
  frequencyChange: number | null;
  /** Daily CTR for the sparkline, oldest first */
  daily: { date: string; ctr: number | null; impressions: number }[];
}

export interface FatiguedAdDTO {
  adId: string;
  adName: string;
  headline: string | null;
  thumbnailUrl: string | null;
  campaignId: string;
  campaignName: string;
  platform: Platform;
  currency: string;
  since: string;
  reason: string;
  signals: FatigueSignals;
  detectedAt: string;
}

// ───────── AI variants ─────────

export const VARIANT_COUNT_MIN = 3;
export const VARIANT_COUNT_MAX = 5;

export const variantRequestSchema = z.object({
  count: z.number().int().min(VARIANT_COUNT_MIN).max(VARIANT_COUNT_MAX).default(4),
  /** "Hinglish" was offered once; it now reads as English. */
  language: z.string().trim().max(40).default("English").transform((l) => (/^hinglish$/i.test(l) || !l ? "English" : l)),
  /** Extra direction from the person, e.g. "push the free trial" */
  angle: z.string().trim().max(300).optional(),
});
export type VariantRequest = z.infer<typeof variantRequestSchema>;

/** The text fields the variants fill, with the platform's limits from the builder spec. */
export interface VariantFieldLimit {
  role: "headline" | "primaryText" | "description";
  /** Builder field key at the ad level */
  key: string;
  label: string;
  maxLength: number;
  recommendedLength: number | null;
}

export interface AdCopyVariant {
  headline: string;
  primaryText: string;
  description: string;
  /** A prompt for an image generator or a designer; never sent to the platform */
  imagePrompt: string;
  angle: string;
}

export interface AdVariantsDTO {
  adId: string;
  platform: Platform;
  limits: VariantFieldLimit[];
  variants: AdCopyVariant[];
  landingTitle: string | null;
  /** The platform turned AI image generation on (AI_IMAGE_MODEL with a Gemini or OpenAI key); otherwise copy the prompt and upload an image. */
  imageGeneration?: boolean;
  /** What this workspace's tagged ads say works (creative analytics), given to the AI as guidance */
  guidance?: string[];
}

export const variantImageSchema = z.object({
  prompt: z.string().trim().min(5, "Describe the image").max(1000),
  aspectRatio: z.enum(["1:1", "4:5", "16:9"]).default("1:1"),
});
export type VariantImageInput = z.infer<typeof variantImageSchema>;

/** A variant's image, saved in the creative library (generated or uploaded) and put on the variant's ad in the draft. */
export interface VariantImageDTO {
  creativeId: string;
  url: string;
  name: string;
  width: number | null;
  height: number | null;
}

export const variantDraftSchema = z.object({
  variants: z
    .array(
      z.object({
        headline: z.string().max(2000),
        primaryText: z.string().max(5000),
        description: z.string().max(2000),
        imagePrompt: z.string().max(2000).default(""),
        angle: z.string().max(200).default(""),
        /** An image from the creative library (generated or uploaded) for this variant's ad. */
        imageCreativeId: z.string().max(60).nullable().optional(),
      }),
    )
    .min(1)
    .max(VARIANT_COUNT_MAX),
});
export type VariantDraftInput = z.infer<typeof variantDraftSchema>;

export interface VariantDraftResponse {
  draftId: string;
  href: string;
}
