/** Canned agent shapes for the Ashniva web tests. */
import type { AgentMessageDto, AgentPlan, AgentQuestion, AgentReview, AgentRunDto } from "@ashniva/shared";

export const makeQuestions = (): AgentQuestion[] => [
  {
    id: "q_dest",
    field: "destination",
    text: "Where should people fill in the form?",
    choices: [
      { value: "LEAD_FORM", label: "Lead form on the platform" },
      { value: "WEBSITE", label: "Our website" },
    ],
    allowText: false,
    multi: false,
  },
  {
    id: "q_age",
    field: "ageMin",
    text: "What age group?",
    choices: [
      { value: "18-24", label: "18–24" },
      { value: "25-45", label: "25–45" },
      { value: "ALL", label: "Everyone" },
    ],
    allowText: true,
    multi: true,
  },
];

export const makePlan = (o: Partial<AgentPlan> = {}): AgentPlan => ({
  allocations: [
    {
      platform: "META",
      adAccountId: "acc_m",
      adAccountName: "Acme Meta",
      budget: 30000,
      share: 0.6,
      setup: {},
      structure: { campaigns: 1, adGroups: 2, ads: 6, summary: "1 Leads campaign → 2 ad sets (Jaipur, Jodhpur) → 3 ads in each set" },
      reason: "Meta had the lower cost per lead",
    },
    {
      platform: "GOOGLE",
      adAccountId: "acc_g",
      adAccountName: "Acme Google",
      budget: 20000,
      share: 0.4,
      setup: {},
      structure: { campaigns: 1, adGroups: 1, ads: 2, summary: "1 Search campaign → 1 ad group → 2 responsive ads" },
      reason: "People searching have higher intent",
    },
  ],
  skipped: [{ platform: "LINKEDIN", reason: "Coming in phase 2" }],
  forecast: { results: null, costPerResult: null, basis: "Data from the last 90 days" },
  warnings: ["The budget is low, so results will come slowly"],
  estimatedTokens: 12000,
  ...o,
});

export const makeReview = (): AgentReview => ({
  drafts: [
    {
      platform: "META",
      draftId: "d_meta",
      name: "Diwali Leads",
      campaign: { name: "Diwali Leads – Jaipur", budget: "₹500/day", why: "Two separate cities so each CPL is visible" },
      adGroups: [
        {
          key: "g1",
          name: "Jaipur · 25–45",
          summary: "3 ads",
          why: "Jaipur has had the cheapest leads so far",
          ads: [
            { key: "a1", headline: "20% off this Diwali", body: "Fill in the form and we will call you.", cta: "Sign up", imageUrl: null },
            { key: "a2", headline: "Bring home happiness", body: "Only in Jaipur.", cta: "Sign up", imageUrl: null },
          ],
        },
      ],
      issues: [],
      approval: null,
    },
    {
      platform: "GOOGLE",
      draftId: "d_google",
      name: "Diwali Search",
      campaign: { name: "Diwali Search", budget: "₹650/day", why: "" },
      adGroups: [{ key: "g1", name: "Diwali offer", summary: "14 keywords · 2 ads", why: "", ads: [{ key: "a1", headline: "Diwali Offer 20%", body: "Call now", cta: null, imageUrl: null }] }],
      issues: [{ level: "error", message: "Final URL is missing", field: "finalUrl" }],
      approval: null,
    },
  ],
});

export const makeMessage = (o: Partial<AgentMessageDto> = {}): AgentMessageDto => ({
  id: `m_${Math.random().toString(36).slice(2, 8)}`,
  role: "tara",
  kind: "text",
  text: "Hello",
  data: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...o,
});

export const makeRun = (o: Partial<AgentRunDto> = {}): AgentRunDto => ({
  id: "run_1",
  status: "ASKING",
  title: "Diwali leads",
  brief: { goal: "LEADS", platforms: ["META", "GOOGLE"], locations: [{ name: "Jaipur" }], budget: { amount: 50000, period: "TOTAL" }, currency: "INR" },
  plan: null,
  review: null,
  launch: null,
  messages: [],
  tokensUsed: 0,
  error: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...o,
});
