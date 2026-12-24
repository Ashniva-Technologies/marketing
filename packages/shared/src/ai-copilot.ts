/**
 * The AI copilot: a chat where people ask about their workspace's numbers. Answers are always in English;
 * questions typed in Hinglish are understood too.
 * The model only reads through the tools below (tenant-scoped, permission-checked, no free-form SQL).
 * Suggested changes come back as buttons that create "ask first" suggestions; nothing changes by itself.
 */
import { z } from "zod";
import type { Permission } from "./roles";
import type { Platform } from "./platforms";
import { RULE_METRICS, RULE_OPERATORS, type RuleMetric, type RuleOperator } from "./rules";

/** Per-person limits: questions in 24 hours, and the burst limit per 10 minutes. */
export const COPILOT_QUESTIONS_PER_DAY = 60;
export const COPILOT_BURST_PER_10_MIN = 12;
/** Earlier turns of the chat sent with a new question, and tool rounds the model may take before it must answer. */
export const COPILOT_HISTORY_TURNS = 6;
export const COPILOT_MAX_TOOL_ROUNDS = 4;
export const COPILOT_MESSAGE_MAX = 1000;

/** The read tools the copilot can use, and the permission each needs. */
export const COPILOT_TOOLS = [
  { name: "list_campaigns", permission: "data:view", label: "Campaigns" },
  { name: "ad_metrics", permission: "data:view", label: "Ad metrics" },
  { name: "leads_breakdown", permission: "data:view", label: "Lead counts" },
  { name: "recent_leads", permission: "leads:manage", label: "Recent leads" },
  { name: "lead_roi", permission: "data:view", label: "Lead ROI" },
  { name: "site_analytics", permission: "data:view", label: "Website analytics" },
  { name: "conversions_status", permission: "data:view", label: "Conversions status" },
  { name: "recent_alerts", permission: "data:view", label: "Alerts" },
  { name: "creative_fatigue", permission: "data:view", label: "Tired ads" },
  { name: "creative_insights", permission: "data:view", label: "What works in creatives" }, // Creative analytics
  { name: "competitor_ads", permission: "data:view", label: "Competitor ads" }, // Competitor ads (Meta Ad Library)
  { name: "explain_change", permission: "data:view", label: "Why a KPI changed" },
] as const satisfies readonly { name: string; permission: Permission; label: string }[];
export type CopilotToolName = (typeof COPILOT_TOOLS)[number]["name"];
export const COPILOT_TOOL_NAMES = COPILOT_TOOLS.map((t) => t.name) as [CopilotToolName, ...CopilotToolName[]];

export const copilotAskSchema = z.object({
  conversationId: z.string().min(1).max(40).optional(),
  message: z.string().trim().min(1, "Type a question").max(COPILOT_MESSAGE_MAX, `Keep the question under ${COPILOT_MESSAGE_MAX} characters`),
  /** Ask the AI even if a remembered answer exists (the person said it didn't help) */
  skipMemory: z.boolean().optional(),
});
export type CopilotAskInput = z.infer<typeof copilotAskSchema>;

/** A small chart the web app draws. Values are already in `currency` when unit is "money". */
export interface CopilotChartSpec {
  type: "line" | "bar";
  title: string;
  unit: "money" | "number" | "percent";
  currency: string | null;
  /** X-axis labels (dates or names) */
  x: string[];
  series: { key: string; label: string; values: (number | null)[] }[];
}

// ───────── Suggested actions ─────────

export const COPILOT_ACTION_TYPES = ["pause_campaign", "pause_ad", "shift_budget", "create_alert"] as const;
export type CopilotActionType = (typeof COPILOT_ACTION_TYPES)[number];

/** What the model may propose; the server checks every id against the workspace before showing it. */
export const copilotActionProposalSchema = z.object({
  type: z.enum(COPILOT_ACTION_TYPES),
  campaignId: z.string().describe("Campaign id from a tool result (pause_campaign, shift_budget source, or create_alert scope). Empty string if none."),
  adId: z.string().default("").describe("pause_ad only: the ad id from a tool result (e.g. a tired ad from creative_fatigue). Empty string otherwise."),
  toCampaignId: z.string().describe("shift_budget only: campaign id that gets the budget. Empty string otherwise."),
  percent: z.number().describe("shift_budget only: percent of daily budget to move, 5 to 50. 0 otherwise."),
  metric: z.string().describe(`create_alert only: one of ${RULE_METRICS.join(", ")}. Empty string otherwise.`),
  operator: z.string().describe(`create_alert only: one of ${RULE_OPERATORS.join(", ")}. Empty string otherwise.`),
  value: z.number().describe("create_alert only: the threshold. 0 otherwise."),
  reason: z.string().describe("One short sentence: why, with the number behind it."),
});
export type CopilotActionProposal = z.infer<typeof copilotActionProposalSchema>;

export type CopilotAction =
  | { type: "pause_campaign"; campaignId: string; campaignName: string; platform: Platform }
  | { type: "pause_ad"; campaignId: string; campaignName: string; adId: string; adName: string; platform: Platform }
  | { type: "shift_budget"; campaignId: string; campaignName: string; toCampaignId: string; toCampaignName: string; platform: Platform; percent: number }
  | { type: "create_alert"; campaignId: string | null; campaignName: string | null; metric: RuleMetric; operator: RuleOperator; value: number };

/** A suggested action on an answer, and what became of it. */
export type CopilotActionDTO = CopilotAction & {
  id: string;
  label: string;
  reason: string;
  /** proposed: a button; queued: waiting for approval under Automations; created: the alert rule exists */
  status: "proposed" | "queued" | "created";
  /** Where to follow it up (Automations page or the new rule) */
  href: string | null;
};

export const copilotActionRunSchema = z.object({ messageId: z.string().min(1), actionId: z.string().min(1) });

export interface CopilotHighlight {
  label: string;
  value: string;
}

/** Stored on an assistant message. */
export interface CopilotAnswerPayload {
  highlights: CopilotHighlight[];
  chart: CopilotChartSpec | null;
  actions: CopilotActionDTO[];
  toolsUsed: CopilotToolName[];
  /** Set when the answer cost no AI tokens */
  from?: "memory" | "help" | "none";
  memoryId?: string;
  /** Questions it can answer that are close to the one it couldn't */
  suggestions?: string[];
}

export interface CopilotMessageDTO extends Partial<CopilotAnswerPayload> {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface CopilotConversationDTO {
  id: string;
  title: string;
  updatedAt: string;
}

export interface CopilotConversationDetailDTO extends CopilotConversationDTO {
  messages: CopilotMessageDTO[];
}

export interface CopilotAskResponse {
  conversation: CopilotConversationDTO;
  question: CopilotMessageDTO;
  answer: CopilotMessageDTO;
}

export interface CopilotStatusDTO {
  /** The person can ask: the plan includes the assistant and the daily limit isn't used up */
  canUse: boolean;
  /** Why the AI itself can't run; remembered answers and app help still work */
  aiOff: string | null;
  reason: string | null;
  questionsLeftToday: number;
  /** Data the copilot can read for this person */
  tools: { name: CopilotToolName; label: string }[];
  /** Can turn suggestions into approvals (campaigns:edit) */
  canAct: boolean;
}

export const COPILOT_EXAMPLES = [
  "Why did Meta's CPL go up this week?",
  "Which campaigns brought the most qualified leads last 30 days?",
  "Which ads are getting tired (fatigued)?",
  "Where do people give up on my website's forms?",
  "Are my conversions reaching Meta and Google?",
] as const;

export interface AgentMemoryDTO {
  id: string;
  question: string;
  answer: string | null;
  /** answer: saved text; data: reads fresh numbers; waiting: nobody has answered it yet */
  kind: "answer" | "data" | "waiting";
  source: "ai" | "person";
  hits: number;
  updatedAt: string;
}

export const agentMemorySaveSchema = z.object({ question: z.string().trim().min(3).max(500).optional(), answer: z.string().trim().min(1).max(2500) });
