/**
 * Client updates: the summary an agency's client gets ("what happened, why, what's next"), written by AI over a
 * fact sheet of numbers computed in code, plus milestone alerts and the workspace's monthly goals.
 */
import { z } from "zod";
import type { Platform } from "./platforms";

export const CLIENT_UPDATE_FREQUENCIES = ["weekly", "fortnightly", "monthly"] as const;
export type ClientUpdateFrequency = (typeof CLIENT_UPDATE_FREQUENCIES)[number];

export const CLIENT_UPDATE_LANGUAGES = [
  { key: "en", label: "English" },
  { key: "hi", label: "Hindi" },
] as const;
export type ClientUpdateLanguage = (typeof CLIENT_UPDATE_LANGUAGES)[number]["key"];
export const CLIENT_UPDATE_LANGUAGE_KEYS = CLIENT_UPDATE_LANGUAGES.map((l) => l.key) as [ClientUpdateLanguage, ...ClientUpdateLanguage[]];
/** The language of a saved row. "hinglish" was offered once; it and anything unknown read as English. */
export const clientUpdateLanguage = (v: unknown): ClientUpdateLanguage => (v === "hi" ? "hi" : "en");
/** Accepts the old "hinglish" choice (saved settings, playbooks, pages opened before it was removed) as English. */
export const clientUpdateLanguageSchema = z.enum([...CLIENT_UPDATE_LANGUAGE_KEYS, "hinglish"]).transform(clientUpdateLanguage);

export const CLIENT_UPDATE_CHANNELS = ["email", "whatsapp"] as const;
export type ClientUpdateChannel = (typeof CLIENT_UPDATE_CHANNELS)[number];

export const CLIENT_UPDATE_REVIEW_MODES = ["review", "auto"] as const;
export type ClientUpdateReviewMode = (typeof CLIENT_UPDATE_REVIEW_MODES)[number];

/** Real-time alerts a client can opt into, one switch each. */
export const CLIENT_MILESTONES = [
  { key: "campaign_live", label: "Campaign went live", description: "A new campaign started spending." },
  { key: "budget_80", label: "80% of the monthly budget spent", description: "Month-to-date spend reached 80% of the spend goal." },
  { key: "goal_reached", label: "Goal reached", description: "The month's leads or revenue goal was reached." },
  { key: "spike", label: "Big sale or lead spike", description: "A day with at least twice the usual leads or sales value." },
] as const;
export type ClientMilestone = (typeof CLIENT_MILESTONES)[number]["key"];
export const CLIENT_MILESTONE_KEYS = CLIENT_MILESTONES.map((m) => m.key) as [ClientMilestone, ...ClientMilestone[]];

export const MAX_CLIENT_CONTACTS = 10;
/** Milestone alerts per workspace: at most this many a day, and this long apart. */
export const MILESTONES_PER_DAY = 3;
export const MILESTONE_GAP_MS = 2 * 3600_000;

/**
 * The WhatsApp template to create in WhatsApp Manager (category Utility). Business-initiated messages need an
 * approved template; the body variables are filled as listed in CLIENT_UPDATE_TEMPLATE_PARAMS.
 */
export const CLIENT_UPDATE_TEMPLATE = {
  name: "client_update",
  category: "UTILITY",
  bodies: {
    en: "Hello {{1}}, here is your update from {{2}}: {{3}} See the full report here: {{4}} Reply to this message if you have any questions.",
    hi: "नमस्ते {{1}}, {{2}} की ओर से आपका अपडेट: {{3}} पूरी रिपोर्ट यहाँ देखें: {{4}} कोई सवाल हो तो इसी मैसेज का जवाब दें।",
  },
} as const;
export const CLIENT_UPDATE_TEMPLATE_PARAMS = ["Contact's name", "Agency name", "One-line update", "Report link"] as const;

const money = z.number().min(0).max(1e12).nullable();

export const workspaceGoalsSchema = z.object({
  leads: z.number().int().min(0).max(10_000_000).nullable(),
  cpl: money,
  roas: z.number().min(0).max(1000).nullable(),
  revenue: money,
  spend: money,
});
export type WorkspaceGoalsInput = z.infer<typeof workspaceGoalsSchema>;

export const clientContactSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(80),
    email: z.union([z.email("Enter a valid email address").max(160), z.literal(""), z.null()]).transform((v) => (v ? v.toLowerCase() : null)),
    whatsapp: z.union([z.string().trim().max(32), z.null()]).transform((v) => v || null),
  })
  .refine((c) => c.email || c.whatsapp, { message: "Add an email or a WhatsApp number", path: ["email"] });
export type ClientContact = z.infer<typeof clientContactSchema>;

export const clientUpdateSettingsSchema = z.object({
  enabled: z.boolean(),
  frequency: z.enum(CLIENT_UPDATE_FREQUENCIES),
  dayOfWeek: z.number().int().min(0).max(6),
  dayOfMonth: z.number().int().min(1).max(28),
  hour: z.number().int().min(0).max(23),
  minute: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(45)]),
  language: clientUpdateLanguageSchema,
  reviewMode: z.enum(CLIENT_UPDATE_REVIEW_MODES),
  channels: z.array(z.enum(CLIENT_UPDATE_CHANNELS)).max(2),
  contacts: z.array(clientContactSchema).max(MAX_CLIENT_CONTACTS),
  whatsappAccountId: z.string().max(40).nullable(),
  whatsappTemplate: z.string().trim().max(512).regex(/^[a-z0-9_]*$/, "Template names use lower case letters, digits and _").nullable(),
  whatsappLanguage: z.string().trim().max(20).nullable(),
  attachReportId: z.string().max(40).nullable(),
  milestones: z.array(z.enum(CLIENT_MILESTONE_KEYS)).max(CLIENT_MILESTONES.length),
});
export type ClientUpdateSettingsInput = z.infer<typeof clientUpdateSettingsSchema>;

/** Approving a summary from the review queue, with the text as edited. */
export const clientUpdateApproveSchema = z.object({
  text: z.string().trim().min(10, "The update is too short").max(4000),
  subject: z.string().trim().min(3).max(200).optional(),
});

export const clientUpdateTestSchema = z.object({
  /** A WhatsApp number to send the test to (the email test goes to you) */
  whatsapp: z.string().trim().max(32).nullable().optional(),
});

// ───────── Fact sheet ─────────

/** One number with its previous-period value, change and the exact way the text must write it. */
export interface FactValue {
  value: number | null;
  previous: number | null;
  /** Whole percent, positive or negative; null without a previous value */
  changePct: number | null;
  display: string;
  previousDisplay: string | null;
}

export interface FactCampaign {
  name: string;
  platform: Platform;
  spend: string;
  conversions: number;
  leads: number;
  costPerResult: string | null;
  roas: string | null;
}

export interface GoalProgressItem {
  key: "leads" | "cpl" | "roas" | "revenue" | "spend";
  label: string;
  target: number;
  actual: number | null;
  targetDisplay: string;
  actualDisplay: string;
  /** Share of the target done (leads, revenue, spend), or how the ratio compares (cpl, roas): 100 = exactly on goal */
  pct: number | null;
  /** Met or on pace for the month */
  onTrack: boolean | null;
}

export interface GoalProgressDTO {
  month: string;
  currency: string;
  daysElapsed: number;
  daysInMonth: number;
  items: GoalProgressItem[];
}

export interface BudgetPacing {
  budget: string;
  spentToDate: string;
  expectedToDate: string;
  projected: string;
  /** Share of the budget spent so far */
  pct: number;
  status: "on_track" | "ahead" | "behind";
}

export interface ClientUpdateFacts {
  workspace: string;
  agency: string;
  currency: string;
  period: { from: string; to: string; days: number; label: string };
  previousPeriod: { from: string; to: string };
  metrics: {
    spend: FactValue;
    leads: FactValue;
    qualifiedLeads: FactValue;
    conversions: FactValue;
    revenue: FactValue;
    costPerLead: FactValue;
    roas: FactValue;
  };
  goals: GoalProgressDTO | null;
  pacing: BudgetPacing | null;
  topCampaigns: FactCampaign[];
  bottomCampaigns: FactCampaign[];
  /** What the team changed in the period (activity log and approved suggestions) */
  changes: { date: string; change: string; reason?: string | null }[];
  campaignsRunning: number;
  website: { visitors: number; previous: number; changePct: number | null } | null;
}

// ───────── DTOs ─────────

export interface ClientUpdateSettingsDTO extends ClientUpdateSettingsInput {
  nextRunAt: string | null;
  lastRunAt: string | null;
  timezone: string;
  /** The link clients get (portal, report share or website share), or why there is none */
  link: string | null;
  linkSource: "portal" | "report" | "site" | null;
  whatsappNumbers: { id: string; label: string }[];
  reports: { id: string; name: string; shared: boolean }[];
  /** Emails from the website weekly email, offered as contacts when none are set */
  suggestedEmails: string[];
  /** The plan includes AI (otherwise the template text is used) */
  aiAvailable: boolean;
  /** Scheduled updates need a plan with scheduled reports */
  planAllowed: boolean;
}

export interface ClientUpdateDeliveryDTO {
  id: string;
  channel: ClientUpdateChannel;
  recipient: string;
  contactName: string | null;
  /** sent, failed, delivered or read */
  status: string;
  error: string | null;
  createdAt: string;
}

export type ClientUpdateStatus = "pending_review" | "sending" | "sent" | "partial" | "failed" | "discarded";

export interface ClientUpdateDTO {
  id: string;
  kind: "summary" | "milestone" | "test";
  milestone: ClientMilestone | null;
  periodStart: string;
  periodEnd: string;
  language: ClientUpdateLanguage;
  source: "AI" | "TEMPLATE" | "EDITED";
  subject: string;
  text: string;
  shortText: string;
  link: string | null;
  status: ClientUpdateStatus;
  error: string | null;
  facts: ClientUpdateFacts | null;
  /** Numbers in the text that aren't in the fact sheet (shown as a warning before sending an edited text) */
  unknownNumbers: string[];
  createdAt: string;
  sentAt: string | null;
  reviewedBy: string | null;
  deliveries: ClientUpdateDeliveryDTO[];
}

export interface ClientUpdatePreviewDTO {
  subject: string;
  text: string;
  shortText: string;
  source: "AI" | "TEMPLATE";
  /** Why the template text was used instead of AI, if it was */
  fallbackReason: string | null;
  facts: ClientUpdateFacts;
  link: string | null;
}

export interface WorkspaceGoalsDTO {
  month: string;
  goals: WorkspaceGoalsInput;
  /** The month the goals were set for (an earlier month carries forward) */
  setFor: string | null;
  progress: GoalProgressDTO | null;
}

// ───────── Numbers: every number in a client update must be in its fact sheet ─────────

const DEVANAGARI_DIGITS = /[०-९]/g;
const toAscii = (s: string) => s.replace(DEVANAGARI_DIGITS, (d) => String(d.charCodeAt(0) - 0x0966));
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

/** A number in a canonical form: 12,340.50 → "12340.5". */
const canon = (n: number) => String(Math.round(n * 100) / 100);

/** The numbers written in a text, as written (Devanagari digits read as 0-9). */
export function numbersIn(text: string): string[] {
  return toAscii(text).match(NUMBER)?.map((m) => m.replace(/,+$/, "")) ?? [];
}

/** Every number a text about these facts may use: the values (and their rounded forms) and every number in the fact sheet's text. */
export function allowedNumbers(facts: unknown): Set<string> {
  const out = new Set<string>();
  const add = (n: number) => {
    if (!Number.isFinite(n)) return;
    for (const v of [n, Math.abs(n), Math.round(n), Math.abs(Math.round(n)), Math.round(n * 10) / 10, Math.abs(Math.round(n * 10) / 10)]) out.add(canon(v));
  };
  const walk = (v: unknown) => {
    if (typeof v === "number") add(v);
    else if (typeof v === "string") for (const t of numbersIn(v)) add(Number(t.replace(/,/g, "")));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(facts);
  return out;
}

/** The numbers in `text` that the fact sheet doesn't have (empty = every number is grounded). */
export function unknownNumbers(text: string, facts: unknown): string[] {
  const allowed = allowedNumbers(facts);
  return [...new Set(numbersIn(text).filter((t) => !allowed.has(canon(Number(t.replace(/,/g, ""))))))];
}
