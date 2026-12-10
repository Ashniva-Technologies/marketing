/** Web Push: which alerts can arrive as push notifications on a phone or computer. */
import { z } from "zod";

export const PUSH_TYPES = [
  { key: "newLead", label: "New lead", description: "A new lead arrived from an ad platform, your website or CRM." },
  { key: "leadAssigned", label: "Lead assigned to you", description: "Someone gave you a lead to follow up." },
  { key: "slaBreach", label: "Lead not followed up in time", description: "A lead waited longer than your follow-up time." },
  { key: "adPaused", label: "Ads paused", description: "Ads were paused by a rule, the budget limit or because their page broke." },
  { key: "budgetAlert", label: "Budget alerts", description: "An ad account nears or reaches its monthly budget, or has a payment problem." },
  { key: "anomaly", label: "Unusual spend", description: "Spend suddenly jumps, or a campaign spends without recording conversions." },
  { key: "clientWork", label: "Client approvals and tasks", description: "A client approved, asked for changes or raised a request; a task was given to you or is overdue." },
] as const;

export type PushType = (typeof PUSH_TYPES)[number]["key"];
export const PUSH_TYPE_KEYS = PUSH_TYPES.map((t) => t.key) as [PushType, ...PushType[]];

/** Notification types (exact) or prefixes (ending in ".") that each push type covers. */
const PUSH_MATCH: Record<PushType, readonly string[]> = {
  newLead: ["lead.new", "lead.created", "lead.received"],
  leadAssigned: ["lead.assigned", "lead_sla.assigned"],
  slaBreach: ["lead.sla_breach", "lead.sla_breached", "lead_sla.missed", "lead_sla.escalated", "sla."],
  adPaused: ["site.ads_paused", "campaign.paused", "campaigns.paused", "ads.paused", "rule.paused", "spend.paused"],
  budgetAlert: ["spend.budget_alert", "spend.budget_reached", "spend.billing_issue", "budget."],
  anomaly: ["anomaly."],
  clientWork: ["client_work."],
};

/** The push types a notification type belongs to (none = never sent as push). */
export function pushTypesOf(notificationType: string): PushType[] {
  return PUSH_TYPE_KEYS.filter((k) => PUSH_MATCH[k].some((m) => (m.endsWith(".") ? notificationType.startsWith(m) : notificationType === m)));
}

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).min(80).max(100),
    auth: z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).min(16).max(30),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushPrefsSchema = z.object({ types: z.array(z.enum(PUSH_TYPE_KEYS)).max(PUSH_TYPES.length) });

export interface PushStatusDTO {
  /** VAPID keys are set on the server. */
  configured: boolean;
  publicKey: string | null;
  types: PushType[];
  devices: { id: string; userAgent: string | null; createdAt: string; lastSuccessAt: string | null; current: boolean }[];
}

/** What the service worker receives in a push message. */
export interface PushPayload {
  title: string;
  body?: string;
  /** Same-origin path to open on click */
  url?: string;
  tag?: string;
}
