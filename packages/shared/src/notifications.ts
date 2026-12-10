import { z } from "zod";

/** Emails a user can turn off. In-app notifications are always shown. */
export const NOTIFICATION_PREFS = [
  {
    key: "ruleAlerts",
    label: "Automation rule alerts",
    description: "When a rule with “Notify” and email turned on acts on campaigns.",
  },
  {
    key: "reportCopies",
    label: "Scheduled report copies",
    description: "Scheduled report PDFs sent to your email address. Recipients outside your team aren't affected.",
  },
  {
    key: "lowAiBalance",
    label: "Low AI token balance",
    description: "When your organization's AI tokens are running low. Owners and admins only.",
  },
  {
    key: "syncFailures",
    label: "Sync failures",
    description: "When an ad platform connection stops syncing or its access expires. Owners and admins only.",
  },
  {
    key: "spendAlerts",
    label: "Spend and billing alerts",
    description: "When an ad account nears or reaches its monthly budget, or its platform reports a payment problem.",
  },
  {
    key: "anomalyAlerts",
    label: "Unusual spend or tracking",
    description: "When a campaign's spend suddenly jumps, or it keeps spending but stops recording conversions.",
  },
  {
    key: "deliveryAlerts",
    label: "Ads rejected or not delivering",
    description: "When a running campaign is rejected, limited, out of budget or otherwise stops delivering on the platform.",
  },
  {
    key: "digests",
    label: "Daily and weekly summaries",
    description: "A short morning summary of yesterday's results, and one on Mondays for the week.",
  },
  {
    key: "clientWork",
    label: "Client approvals, requests and tasks",
    description: "A client approved or asked for changes, raised a request or commented; a task was given to you or is overdue.",
  },
] as const;

export type NotificationPrefKey = (typeof NOTIFICATION_PREFS)[number]["key"];
export type NotificationPrefsDTO = Record<NotificationPrefKey, boolean>;

export const notificationPrefsSchema = z.object({
  ruleAlerts: z.boolean(),
  reportCopies: z.boolean(),
  lowAiBalance: z.boolean(),
  syncFailures: z.boolean(),
  spendAlerts: z.boolean(),
  anomalyAlerts: z.boolean(),
  deliveryAlerts: z.boolean(),
  digests: z.boolean(),
  // Optional so an older settings page that doesn't send it keeps working.
  clientWork: z.boolean().default(true),
}) satisfies z.ZodType<NotificationPrefsDTO>;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefsDTO = {
  ruleAlerts: true,
  reportCopies: true,
  lowAiBalance: true,
  syncFailures: true,
  spendAlerts: true,
  anomalyAlerts: true,
  deliveryAlerts: true,
  digests: true,
  clientWork: true,
};

/** What a Slack or webhook channel can be limited to. A notification type's prefix picks its group. */
export const ALERT_GROUPS = [
  { key: "rules", label: "Automation rules", description: "A rule paused, changed or flagged campaigns.", prefix: "rule." },
  { key: "anomalies", label: "Unusual spend or tracking", description: "Spend spikes and campaigns spending without conversions.", prefix: "anomaly." },
  { key: "sync", label: "Sync and connections", description: "A platform login expired or a sync failed.", prefix: "integration." },
  { key: "spend", label: "Spend and billing", description: "Monthly budgets and platform payment problems.", prefix: "spend." },
  { key: "delivery", label: "Ads rejected or not delivering", description: "A running campaign is rejected, limited or out of budget.", prefix: "delivery." },
  { key: "digest", label: "Daily and weekly summaries", description: "The morning summaries.", prefix: "digest." },
  { key: "conversions", label: "Conversions API", description: "Sending lead stages to an ad platform stopped after failures.", prefix: "conversions." },
  { key: "account", label: "Account", description: "Low AI token balance and similar organization notices.", prefix: "ai." },
  { key: "site", label: "Website problems", description: "Tracking stopped, traffic or form drops, error spikes and ads paused by the site guard.", prefix: "site." },
  { key: "leads", label: "Client feedback on leads", description: "A client rated or commented on a lead through their report link.", prefix: "lead." },
  { key: "siteSummary", label: "Weekly website summary", description: "Monday's summary of each website. Only sent to channels that tick it.", prefix: "site_summary." },
  { key: "speedToLead", label: "Speed to lead", description: "A new lead was assigned, or one wasn't contacted within the SLA. Only sent to channels that tick it.", prefix: "lead_sla." },
  { key: "creatives", label: "Tired ads (creative fatigue)", description: "An ad's click rate fell well below its first days while its costs went up.", prefix: "creative." },
  { key: "clientWork", label: "Client approvals, requests and tasks", description: "A client approved, asked for changes or raised a request; tasks assigned or overdue. Only sent to channels that tick it.", prefix: "client_work." },
] as const;

/** Groups a channel only gets when it ticks them, even if it takes "all alerts". */
export const OPT_IN_ALERT_GROUPS: readonly AlertGroupKey[] = ["siteSummary", "speedToLead", "clientWork"];

export type AlertGroupKey = (typeof ALERT_GROUPS)[number]["key"];
export const ALERT_GROUP_KEYS = ALERT_GROUPS.map((g) => g.key) as [AlertGroupKey, ...AlertGroupKey[]];

/** The group an alert type belongs to; null for types no channel filter knows (those go to channels that take everything). */
export function alertGroupOf(type: string): AlertGroupKey | null {
  return ALERT_GROUPS.find((g) => type.startsWith(g.prefix))?.key ?? null;
}

/** Per-workspace tuning of the unusual-spend alerts. */
export const ANOMALY_SPIKE_RATIOS = [1.5, 2, 3] as const;
export const ANOMALY_DEAD_DAYS = [2, 3, 5, 7] as const;
export const anomalySettingsSchema = z.object({
  enabled: z.boolean(),
  spikeRatio: z.number().refine((v) => (ANOMALY_SPIKE_RATIOS as readonly number[]).includes(v), "Pick one of the listed sensitivities"),
  deadDays: z.number().int().refine((v) => (ANOMALY_DEAD_DAYS as readonly number[]).includes(v), "Pick one of the listed day counts"),
});

/** Per-workspace choice of the morning summaries. */
export const digestSettingsSchema = z.object({ daily: z.boolean(), weekly: z.boolean() });
export type DigestSettingsDTO = z.infer<typeof digestSettingsSchema>;

/** The share of sales revenue a workspace keeps after product costs, or null when not set. */
export const profitSettingsSchema = z.object({ marginPct: z.number().min(1, "Enter a margin between 1 and 100").max(100, "Enter a margin between 1 and 100").nullable() });
export type ProfitSettingsDTO = z.infer<typeof profitSettingsSchema>;
