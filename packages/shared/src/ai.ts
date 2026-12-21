/**
 * Platform-provided AI, metered in tokens. Every organization starts with a
 * free allowance; after that it buys token packs. Each AI action deducts the
 * tokens the model actually used (input + output).
 */

export const AI_PROVIDERS = ["GEMINI", "OPENAI", "ANTHROPIC", "OPENAI_COMPATIBLE"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** One-time free allowance for new organizations (overridable with AI_FREE_TOKENS). */
export const AI_FREE_TOKENS = 100_000;

/** Below this balance AI actions are refused, so a call can't start with nothing left. */
export const AI_MIN_BALANCE = 1_000;

/** Owners and admins get a "running low" alert when usage takes the balance below this. */
export const AI_LOW_BALANCE = 10_000;

export interface AiTokenPack {
  id: string;
  name: string;
  tokens: number;
  /** Price in INR (rupees) */
  price: number;
  popular?: boolean;
}

export const AI_TOKEN_PACKS: AiTokenPack[] = [
  { id: "pack_500k", name: "Starter", tokens: 500_000, price: 499 },
  { id: "pack_2m", name: "Growth", tokens: 2_000_000, price: 1_499, popular: true },
  { id: "pack_10m", name: "Scale", tokens: 10_000_000, price: 5_999 },
];

export const aiPackById = (id: string) => AI_TOKEN_PACKS.find((p) => p.id === id);

/** AI actions and their typical cost, shown so people know what a balance buys. */
export const AI_FEATURES: Record<string, { label: string; detail: string; typicalTokens: number }> = {
  "builder.fill": { label: "Fill an ad from a brief", detail: "Headlines, descriptions, texts and CTA in the platform's limits.", typicalTokens: 3_000 },
  "builder.suggest": { label: "Field suggestions", detail: "Alternatives for one headline, description or caption.", typicalTokens: 800 },
  "builder.keywords": { label: "Keyword ideas", detail: "Search keywords with match types.", typicalTokens: 1_500 },
  "builder.audience": { label: "Audience ideas", detail: "Interests, ages and gender for your product.", typicalTokens: 1_200 },
  "builder.review": { label: "Pre-launch review", detail: "Score and fixes for policy risks, copy and targeting.", typicalTokens: 3_500 },
  "insights.overview": { label: "Workspace insights", detail: "What's working and where budget is wasted.", typicalTokens: 6_000 },
  "insights.campaign": { label: "Campaign analysis", detail: "Plain-language read-out of one campaign.", typicalTokens: 3_000 },
  "rules.fromText": { label: "Rule from a sentence", detail: "Describe an automation rule in words.", typicalTokens: 1_500 },
  "site.summary": { label: "Weekly website summary", detail: "What happened on a website last week, why, and the one thing to fix.", typicalTokens: 1_500 },
  "copilot.chat": { label: "AI copilot question", detail: "An answer about your workspace's numbers, with a chart and suggested next steps.", typicalTokens: 6_000 },
  "creatives.variants": { label: "New ad copy variants", detail: "3-5 fresh headlines, texts and image ideas for a tired ad, in the platform's limits.", typicalTokens: 2_500 },
  "creatives.variantImage": { label: "Variant image", detail: "One image drawn from a variant's image idea (only when the platform turned image generation on).", typicalTokens: 10_000 },
  "replay.summary": { label: "Recording summary", detail: "What one visitor did and where they got stuck.", typicalTokens: 1_500 },
  "replay.pageSummary": { label: "Why people leave a page", detail: "Reasons visitors leave one page, across recent recordings.", typicalTokens: 2_000 },
  "calls.transcribe": { label: "Call transcript", detail: "A recorded phone call turned into text (about 32 tokens a second of audio).", typicalTokens: 6_000 },
  "calls.score": { label: "Call score", detail: "Intent, qualified or not, summary, outcome and next step for one call.", typicalTokens: 2_000 },
  "client.update": { label: "Client update", detail: "What happened, why and what's next, written for your client from the period's numbers.", typicalTokens: 2_500 },
  "rca.narrative": { label: "Why did this change?", detail: "A short explanation of a KPI change, written from the drivers the app computed.", typicalTokens: 2_000 },
  "client.change_reason": { label: "Change log reason", detail: "A one-line reason for a change in the client change log, from the numbers before and after it.", typicalTokens: 800 },
  "creatives.tags": { label: "Creative tags", detail: "Hook, offer, format, people, colors, text, CTA, language, tone and style of one ad, read from its picture and copy.", typicalTokens: 1_500 },
  "competitors.tags": { label: "Competitor ad tags", detail: "Hook, offer, CTA, language and tone of one competitor ad, read from its text.", typicalTokens: 800 },
  "dashboard.build": { label: "Dashboard builder", detail: "Picks charts for a dashboard from your description of what you want to see.", typicalTokens: 3_000 },
  "dashboard.ask": { label: "Ask about a dashboard", detail: "Answers a question from the numbers on a dashboard.", typicalTokens: 3_000 },
  "agent.brief": { label: "Campaign agent: brief", detail: "Ashniva reads a plain-language brief (English, Hindi or Hinglish) into goal, budget, places and dates.", typicalTokens: 1_500 },
  "agent.plan": { label: "Campaign agent: plan", detail: "Ashniva's notes on the plan: why each platform and how the budget is split.", typicalTokens: 1_000 },
  "agent.build": { label: "Campaign agent: build", detail: "Ashniva writes names, copy, keywords and audience for each platform's drafts, and fixes what fails the checks.", typicalTokens: 6_000 },
};
export type AiFeatureKey = keyof typeof AI_FEATURES;

export interface AiStatusDTO {
  /** The platform has an AI provider configured */
  available: boolean;
  balance: number;
  /** Balance is high enough to run an action */
  canUse: boolean;
}

export interface AiLedgerEntryDTO {
  id: string;
  type: "FREE_GRANT" | "PURCHASE" | "USAGE" | "ADJUSTMENT";
  tokens: number;
  balanceAfter: number;
  feature: string | null;
  note: string | null;
  user: string | null;
  createdAt: string;
}

export interface AiWalletDTO extends AiStatusDTO {
  usedThisMonth: number;
  purchasedTotal: number;
  ledger: AiLedgerEntryDTO[];
  /** Razorpay checkout available for token packs */
  checkoutEnabled: boolean;
  razorpayKeyId: string | null;
}

// ───────── Builder AI responses ─────────

export interface AiFillResponse {
  /** Field key → suggested value, for the ad level (and campaign/ad group where noted). */
  ad: Record<string, unknown>;
  adGroup: Record<string, unknown>;
  campaign: Record<string, unknown>;
  notes: string[];
}

export interface AiSuggestResponse {
  suggestions: string[];
}

export interface AiKeywordIdea {
  text: string;
  matchType: "BROAD" | "PHRASE" | "EXACT";
  intent: "high" | "medium" | "low";
}

export interface AiAudienceResponse {
  interests: string[];
  ageMin: number;
  ageMax: number;
  gender: "ALL" | "MALE" | "FEMALE";
  rationale: string;
}

export interface AiReviewIssue {
  severity: "high" | "medium" | "low";
  area: string;
  message: string;
  fix: string;
}

export interface AiReviewResponse {
  score: number;
  summary: string;
  strengths: string[];
  issues: AiReviewIssue[];
}
