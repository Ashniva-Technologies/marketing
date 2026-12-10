/**
 * Client onboarding: an agency adds a new client, which creates its workspace and a checklist, and
 * sends one branded link. The client (no account needed) fills in the steps; the agency watches
 * progress, nudges and marks steps done.
 */
import { z } from "zod";
import { CURRENCIES } from "./schemas";
import type { Platform } from "./platforms";

export const ONBOARDING_STEPS = [
  { key: "business", label: "Business details", description: "Name, website, industry, location, time zone, currency and GST." },
  { key: "goals", label: "Goals", description: "Monthly budget and the leads, cost per lead or ROAS to aim for." },
  { key: "brand", label: "Brand kit", description: "Logo, colours, fonts, brand guidelines and product photos." },
  { key: "competitors", label: "Competitors", description: "Businesses the client competes with for the same customers." },
  { key: "ad_access", label: "Ad account access", description: "Give the agency access to the ad accounts and Page." },
  { key: "tracking", label: "Website tracking", description: "Tracking code on the website, and the conversion setup." },
  { key: "terms", label: "Terms", description: "Accept the agency's terms." },
] as const;

export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]["key"];
export const ONBOARDING_STEP_KEYS = ONBOARDING_STEPS.map((s) => s.key) as [OnboardingStepKey, ...OnboardingStepKey[]];
export const onboardingStepLabel = (key: OnboardingStepKey) => ONBOARDING_STEPS.find((s) => s.key === key)?.label ?? key;

/** todo: nothing yet · waiting: the client did their part, the agency or a platform still has to confirm · done · skipped (not needed). */
export type OnboardingStepStatus = "todo" | "waiting" | "done" | "skipped";

export interface OnboardingStepState {
  status: OnboardingStepStatus;
  /** ISO time of the last change */
  at?: string;
  /** Who changed it last */
  by?: "client" | "agency" | "system";
  note?: string;
}
export type OnboardingSteps = Partial<Record<OnboardingStepKey, OnboardingStepState>>;

/** Steps asked of a client when the agency has no template yet. */
export const DEFAULT_REQUIRED_STEPS: OnboardingStepKey[] = ["business", "goals", "brand", "ad_access", "tracking"];
/** Days an onboarding link stays valid. */
export const ONBOARDING_LINK_DAYS = 30;
/** Most reminder emails one client gets. */
export const ONBOARDING_MAX_REMINDERS = 5;

/** Steps that count: the required ones, plus terms when the agency has terms (always required then). */
export function requiredStepsOf(required: readonly string[], hasTerms: boolean): OnboardingStepKey[] {
  const keys = ONBOARDING_STEP_KEYS.filter((k) => required.includes(k) && k !== "terms");
  return hasTerms ? [...keys, "terms"] : keys;
}

export interface OnboardingProgress {
  done: number;
  total: number;
  pct: number;
  complete: boolean;
  /** Required steps not done yet, each with what holds it up. */
  blocking: { step: OnboardingStepKey; waitingOn: "client" | "agency" }[];
}

export function onboardingProgress(required: OnboardingStepKey[], steps: OnboardingSteps): OnboardingProgress {
  const finished = (k: OnboardingStepKey) => steps[k]?.status === "done" || steps[k]?.status === "skipped";
  const done = required.filter(finished).length;
  const total = required.length;
  return {
    done,
    total,
    pct: total ? Math.round((done / total) * 100) : 100,
    complete: done === total,
    blocking: required.filter((k) => !finished(k)).map((step) => ({ step, waitingOn: steps[step]?.status === "waiting" ? "agency" : "client" })),
  };
}

// ───────── Validation ─────────

/** Indian GSTIN: 2-digit state code, PAN (5 letters, 4 digits, 1 letter), entity number, "Z", check character. */
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const timezone = z
  .string()
  .min(1)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Choose a valid time zone");

const website = z
  .string()
  .trim()
  .max(300)
  .transform((s) => (s && !/^https?:\/\//i.test(s) ? `https://${s}` : s))
  .refine((s) => {
    if (!s) return true;
    try {
      const u = new URL(s);
      return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".");
    } catch {
      return false;
    }
  }, "Enter a website address, e.g. https://example.com");

const optionalText = (max: number) => z.string().trim().max(max).optional().transform((s) => s || null);

export const onboardingBusinessSchema = z.object({
  businessName: z.string().trim().min(2, "Enter the business name").max(120),
  legalName: optionalText(160),
  website: website.optional().transform((s) => s || null),
  industry: optionalText(80),
  city: optionalText(80),
  /** ISO 3166-1 alpha-2, e.g. IN */
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Choose a country")
    .optional()
    .transform((s) => s || null),
  timezone,
  currency: z.enum(CURRENCIES),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((s) => s || null)
    .refine((s) => s === null || GSTIN_RE.test(s), "That GSTIN doesn't look right (15 characters, e.g. 27ABCDE1234F1Z5)."),
  billingAddress: optionalText(500),
  billingEmail: z.string().trim().email("Enter a valid email").max(200).optional().or(z.literal("")).transform((s) => s || null),
});
export type OnboardingBusinessInput = z.infer<typeof onboardingBusinessSchema>;

const money = z.number().nonnegative().max(1e10).nullable().optional().transform((v) => v ?? null);

export const clientGoalsSchema = z
  .object({
    monthlyBudget: money,
    targetLeads: z.number().int().nonnegative().max(1e7).nullable().optional().transform((v) => v ?? null),
    targetCpl: money,
    /** Return on ad spend as a multiple, e.g. 4 = ₹4 back for ₹1 */
    targetRoas: z.number().nonnegative().max(1000).nullable().optional().transform((v) => v ?? null),
    notes: optionalText(2000),
  })
  .refine((g) => g.monthlyBudget !== null || g.targetLeads !== null || g.targetCpl !== null || g.targetRoas !== null, "Fill in at least one goal.");
export type ClientGoals = z.infer<typeof clientGoalsSchema>;

/**
 * A workspace's goals as the client gave them during onboarding, or null.
 * Shared getter: other features read goals through this (core's getClientGoals loads the row).
 */
export function parseClientGoals(raw: unknown): ClientGoals | null {
  const res = clientGoalsSchema.safeParse(raw);
  return res.success ? res.data : null;
}

const hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #1a2b3c");
export const onboardingBrandSchema = z.object({
  colors: z.array(hex).max(8).default([]),
  fonts: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
  guidelines: optionalText(5000),
});
export type OnboardingBrandInput = z.infer<typeof onboardingBrandSchema>;

export const onboardingCompetitorsSchema = z.object({
  competitors: z
    .array(z.object({ name: z.string().trim().min(1).max(120), website: website.optional().transform((s) => s || null), notes: optionalText(500) }))
    .max(20),
});
export type OnboardingCompetitor = z.infer<typeof onboardingCompetitorsSchema>["competitors"][number];

/** Brand kit files: what each kind accepts and how big it may be. */
export const ONBOARDING_FILE_KINDS = {
  logo: { label: "Logo", types: ["image/png", "image/jpeg", "image/webp", "image/svg+xml"], maxBytes: 5 * 1024 * 1024, max: 3 },
  product: { label: "Product photos", types: ["image/png", "image/jpeg", "image/webp"], maxBytes: 15 * 1024 * 1024, max: 30 },
  guidelines: { label: "Brand guidelines", types: ["application/pdf", "image/png", "image/jpeg"], maxBytes: 20 * 1024 * 1024, max: 3 },
  font: { label: "Font files", types: ["font/ttf", "font/otf", "font/woff", "font/woff2", "application/x-font-ttf", "application/x-font-otf", "application/font-woff", "application/octet-stream"], maxBytes: 5 * 1024 * 1024, max: 6 },
} as const;
export type OnboardingFileKind = keyof typeof ONBOARDING_FILE_KINDS;
export const ONBOARDING_FILE_KIND_KEYS = Object.keys(ONBOARDING_FILE_KINDS) as [OnboardingFileKind, ...OnboardingFileKind[]];

/** Google Ads customer ids: 10 digits, written 123-456-7890. */
export const googleCustomerIdSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s-]/g, ""))
  .refine((s) => /^\d{10}$/.test(s), "A Google Ads customer ID has 10 digits, like 123-456-7890.");
/** Meta ad account: act_123…, the number, or the Ads Manager address. */
export const metaAdAccountIdSchema = z
  .string()
  .trim()
  .transform((s) => s.match(/[?&]act=(\d+)/)?.[1] ?? s.replace(/^act_/i, ""))
  .refine((s) => /^\d{5,20}$/.test(s), "Enter the ad account ID (the number after act_).");
const numericId = (what: string) => z.string().trim().regex(/^\d{5,20}$/, `Enter the ${what} (numbers only).`);

/** Platforms whose access the agency requests through the API; every other one is a manual step. */
export const ONBOARDING_API_PLATFORMS = ["META", "GOOGLE"] as const satisfies readonly Platform[];
export const ONBOARDING_MANUAL_PLATFORMS = ["LINKEDIN", "MICROSOFT", "TIKTOK", "SNAPCHAT", "PINTEREST", "X", "REDDIT", "AMAZON", "QUORA"] as const satisfies readonly Platform[];
export const ONBOARDING_PLATFORMS = [...ONBOARDING_API_PLATFORMS, ...ONBOARDING_MANUAL_PLATFORMS] as const;
export type OnboardingPlatform = (typeof ONBOARDING_PLATFORMS)[number];

export const onboardingAccessSchema = z.object({
  meta: z.object({ adAccountId: metaAdAccountIdSchema.optional(), pageId: numericId("Page ID").optional().or(z.literal("")).transform((s) => s || undefined) }).optional(),
  google: z.object({ customerId: googleCustomerIdSchema }).optional(),
  /** Manual platforms: the client says it's done (with the account id, when they have it) */
  manual: z.array(z.object({ platform: z.enum(ONBOARDING_MANUAL_PLATFORMS), accountId: optionalText(80), done: z.boolean() })).max(ONBOARDING_MANUAL_PLATFORMS.length).optional(),
});
export type OnboardingAccessInput = z.infer<typeof onboardingAccessSchema>;

export const onboardingTermsSchema = z.object({ accept: z.literal(true, { message: "Tick the box to accept" }), name: z.string().trim().min(2, "Type your full name").max(120) });

/** Per-platform access as stored on the onboarding. */
export type OnboardingAccessStatus = "not_started" | "requested" | "pending" | "granted" | "attached" | "refused" | "failed" | "manual_done";
export interface OnboardingAccessEntry {
  /** Ad account / customer id */
  accountId?: string | null;
  pageId?: string | null;
  status: OnboardingAccessStatus;
  /** The API couldn't be used (not set up, no permission): the client follows the manual steps */
  manual?: boolean;
  error?: string | null;
  requestedAt?: string | null;
  checkedAt?: string | null;
  attachedAdAccountId?: string | null;
  pageStatus?: "requested" | "failed" | null;
}
export type OnboardingAccess = Partial<Record<OnboardingPlatform, OnboardingAccessEntry>>;

// ───────── Agency side ─────────

export const createOnboardingClientSchema = z.object({
  name: z.string().trim().min(2, "Must be at least 2 characters").max(60),
  website: website.optional().transform((s) => s || null),
  contactName: optionalText(120),
  contactEmail: z.string().trim().toLowerCase().email("Enter a valid email").max(200).optional().or(z.literal("")).transform((s) => s || null),
  contactPhone: z.string().trim().max(30).optional().transform((s) => s || null),
  currency: z.enum(CURRENCIES).default("INR"),
  timezone: timezone.default("Asia/Kolkata"),
  templateId: z.string().min(1).optional().nullable(),
  /** Overrides the template */
  requiredSteps: z.array(z.enum(ONBOARDING_STEP_KEYS)).min(1).optional(),
  /** Platforms the client will be asked to give access to */
  platforms: z.array(z.enum(ONBOARDING_PLATFORMS)).max(ONBOARDING_PLATFORMS.length).default(["META", "GOOGLE"]),
  /** Email the link to contactEmail now */
  sendEmail: z.boolean().default(false),
});
export type CreateOnboardingClientInput = z.infer<typeof createOnboardingClientSchema>;

export const updateOnboardingClientSchema = z.object({
  contactName: optionalText(120),
  contactEmail: z.string().trim().toLowerCase().email("Enter a valid email").max(200).optional().or(z.literal("")).transform((s) => s || null),
  contactPhone: z.string().trim().max(30).optional().transform((s) => s || null),
  requiredSteps: z.array(z.enum(ONBOARDING_STEP_KEYS)).min(1).optional(),
  platforms: z.array(z.enum(ONBOARDING_PLATFORMS)).max(ONBOARDING_PLATFORMS.length).optional(),
  remindersEnabled: z.boolean().optional(),
});

export const setOnboardingStepSchema = z.object({ status: z.enum(["todo", "done", "skipped"]), note: optionalText(500) });

export const onboardingTemplateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  requiredSteps: z.array(z.enum(ONBOARDING_STEP_KEYS)).min(1, "Pick at least one step"),
  platforms: z.array(z.enum(ONBOARDING_PLATFORMS)).max(ONBOARDING_PLATFORMS.length).default(["META", "GOOGLE"]),
  isDefault: z.boolean().default(false),
});
export type OnboardingTemplateInput = z.infer<typeof onboardingTemplateSchema>;

export const onboardingSettingsSchema = z.object({
  metaBusinessId: z.string().trim().regex(/^\d{5,20}$/, "The Business ID is a number (Business settings → Business info).").optional().or(z.literal("")).transform((s) => s || null),
  metaConnectionId: z.string().trim().max(40).optional().transform((s) => s || null),
  googleManagerId: googleCustomerIdSchema.optional().or(z.literal("")).transform((s) => s || null),
  googleConnectionId: z.string().trim().max(40).optional().transform((s) => s || null),
  agencyEmail: z.string().trim().toLowerCase().email("Enter a valid email").max(200).optional().or(z.literal("")).transform((s) => s || null),
  termsText: optionalText(20_000),
  termsUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((s) => s || null)
    .refine((s) => s === null || /^https:\/\/[^\s]+$/.test(s), "Use an https:// address"),
  reminderDays: z.number().int().min(1).max(30).default(3),
});
export type OnboardingSettingsInput = z.infer<typeof onboardingSettingsSchema>;

// ───────── DTOs ─────────

export interface OnboardingTemplateDTO {
  id: string;
  name: string;
  requiredSteps: OnboardingStepKey[];
  platforms: OnboardingPlatform[];
  isDefault: boolean;
}

export interface OnboardingSettingsDTO {
  metaBusinessId: string | null;
  metaConnectionId: string | null;
  googleManagerId: string | null;
  googleConnectionId: string | null;
  agencyEmail: string | null;
  termsText: string | null;
  termsUrl: string | null;
  reminderDays: number;
}

export interface OnboardingStepDTO extends OnboardingStepState {
  key: OnboardingStepKey;
  label: string;
  required: boolean;
}

export interface OnboardingFileDTO {
  id: string;
  kind: OnboardingFileKind;
  name: string;
  mimeType: string;
  sizeBytes: number;
  /** Set when the file also went to the workspace's creatives library */
  creativeId: string | null;
}

export interface OnboardingTrackingDTO {
  siteId: string | null;
  domain: string | null;
  snippet: string | null;
  lastEventAt: string | null;
  /** Conversion destinations (Meta CAPI, Google offline conversions) set up for the workspace */
  conversions: { platform: Platform; enabled: boolean; datasetName: string | null }[];
  metaWebsiteEvents: boolean;
}

export interface OnboardingClientDTO {
  id: string;
  workspaceId: string;
  workspaceName: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  steps: OnboardingStepDTO[];
  progress: OnboardingProgress;
  platforms: OnboardingPlatform[];
  access: OnboardingAccess;
  link: { url: string | null; expiresAt: string; revoked: boolean; expired: boolean };
  remindersEnabled: boolean;
  remindersSent: number;
  lastReminderAt: string | null;
  lastClientSeenAt: string | null;
  completedAt: string | null;
  createdAt: string;
  templateId: string | null;
}

export interface OnboardingClientDetailDTO extends OnboardingClientDTO {
  business: (OnboardingBusinessInput & { updatedAt: string }) | null;
  goals: ClientGoals | null;
  brand: OnboardingBrandInput | null;
  competitors: OnboardingCompetitor[];
  files: OnboardingFileDTO[];
  tracking: OnboardingTrackingDTO;
  terms: { acceptedAt: string | null; acceptedBy: string | null };
  shareText: string;
}

export interface OnboardingCreatedDTO {
  client: OnboardingClientDTO;
  url: string;
  shareText: string;
  whatsappUrl: string;
  emailed: boolean;
}

/** What the client sees on the onboarding link. */
export interface OnboardingPublicDTO {
  agency: { name: string; color: string; hasLogo: boolean; supportEmail: string | null };
  clientName: string;
  contactName: string | null;
  steps: OnboardingStepDTO[];
  progress: OnboardingProgress;
  business: OnboardingBusinessInput | null;
  goals: ClientGoals | null;
  brand: OnboardingBrandInput | null;
  competitors: OnboardingCompetitor[];
  files: OnboardingFileDTO[];
  platforms: OnboardingPlatform[];
  access: OnboardingAccess;
  /** What the client needs to give access: the agency's Business ID, manager account id and user email */
  agencyIds: { metaBusinessId: string | null; googleManagerId: string | null; agencyEmail: string | null; metaApi: boolean; googleApi: boolean };
  tracking: OnboardingTrackingDTO;
  terms: { text: string | null; url: string | null; acceptedAt: string | null; acceptedBy: string | null } | null;
  expiresAt: string;
  completedAt: string | null;
  currencies: readonly string[];
}

/** The message an agency sends with the link (email, WhatsApp, SMS). */
export function onboardingShareText(input: { agencyName: string; contactName?: string | null; clientName: string; url: string }) {
  const hi = input.contactName ? `Hi ${input.contactName.split(" ")[0]},` : "Hi,";
  return `${hi} welcome to ${input.agencyName}! Please complete ${input.clientName}'s onboarding here — it takes about 10 minutes and you can stop and continue any time: ${input.url}`;
}

export const whatsappShareUrl = (text: string, phone?: string | null) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  return `https://wa.me/${digits.length >= 10 ? digits : ""}?text=${encodeURIComponent(text)}`;
};

// ───────── Access guides ─────────

/** Official help pages behind the manual steps. */
export const ACCESS_HELP = {
  googleAccept: "https://support.google.com/google-ads/answer/7459601",
  metaPartners: "https://business.facebook.com/settings/partners",
  metaRequests: "https://business.facebook.com/settings/requests",
} as const;

/**
 * Manual steps for platforms without an access-request API in this app. `{email}` is the agency's
 * user email. Menu names follow each platform's help pages as of 2026 and can move; the client
 * marks the step done and the agency confirms.
 */
export const MANUAL_ACCESS_GUIDES: Record<(typeof ONBOARDING_MANUAL_PLATFORMS)[number], { name: string; steps: string[]; url: string }> = {
  LINKEDIN: { name: "LinkedIn Ads", url: "https://www.linkedin.com/campaignmanager/", steps: ["Open Campaign Manager and pick the ad account.", "Account settings (gear) → Manage access → Edit.", "Add {email} as Campaign Manager and Save."] },
  MICROSOFT: { name: "Microsoft Advertising", url: "https://ui.ads.microsoft.com/", steps: ["Sign in to Microsoft Advertising.", "Tools → Account access (or Settings → Users).", "Invite {email} with the Standard user role."] },
  TIKTOK: { name: "TikTok Ads", url: "https://business.tiktok.com/", steps: ["Open TikTok Business Center.", "Users → Partners → Add partner, using the agency's Business Center ID.", "Share the ad account with Operator access."] },
  SNAPCHAT: { name: "Snapchat Ads", url: "https://ads.snapchat.com/", steps: ["Open Ads Manager → Members.", "Invite {email}.", "Give the ad account the Campaign Manager role."] },
  PINTEREST: { name: "Pinterest Ads", url: "https://ads.pinterest.com/", steps: ["Open Business Manager → Business access.", "Partners → Add partner (or People → Invite {email}).", "Give ad account access as Campaign Manager."] },
  X: { name: "X Ads", url: "https://ads.x.com/", steps: ["Open X Ads → your account menu → Edit access to account.", "Add the agency's X handle or {email}.", "Choose Account Administrator or Ad Manager."] },
  REDDIT: { name: "Reddit Ads", url: "https://ads.reddit.com/", steps: ["Open Reddit Ads → Business settings → Members.", "Invite {email}.", "Give the ad account Admin or Editor access."] },
  AMAZON: { name: "Amazon Ads", url: "https://advertising.amazon.com/", steps: ["Open the Amazon Ads console → Administration → User management.", "Invite {email}.", "Give Editor access to the advertiser account."] },
  QUORA: { name: "Quora Ads", url: "https://www.quora.com/ads", steps: ["Open Quora Ads Manager → Settings → Account access.", "Invite {email}.", "Give Advertiser access."] },
};
