/** Canned agent shapes for the Ashniva web tests. */
import type { AgentMessageDto, AgentPlan, AgentQuestion, AgentReview, AgentRunDto } from "@ashniva/shared";

export const makeQuestions = (): AgentQuestion[] => [
  {
    id: "q_dest",
    field: "destination",
    text: "Log form kahan bharenge?",
    choices: [
      { value: "LEAD_FORM", label: "Platform ka lead form" },
      { value: "WEBSITE", label: "Hamari website" },
    ],
    allowText: false,
    multi: false,
  },
  {
    id: "q_age",
    field: "ageMin",
    text: "Kis umar ke log?",
    choices: [
      { value: "18-24", label: "18–24" },
      { value: "25-45", label: "25–45" },
      { value: "ALL", label: "Sab" },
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
      structure: { campaigns: 1, adGroups: 2, ads: 6, summary: "1 Leads campaign → 2 ad sets (Jaipur, Jodhpur) → 3 ads har set mein" },
      reason: "Meta ka cost per lead kam tha",
    },
    {
      platform: "GOOGLE",
      adAccountId: "acc_g",
      adAccountName: "Acme Google",
      budget: 20000,
      share: 0.4,
      setup: {},
      structure: { campaigns: 1, adGroups: 1, ads: 2, summary: "1 Search campaign → 1 ad group → 2 responsive ads" },
      reason: "Search par intent zyada hai",
    },
  ],
  skipped: [{ platform: "LINKEDIN", reason: "Phase 2 mein aayega" }],
  forecast: { results: null, costPerResult: null, basis: "Pichhle 90 din ka data" },
  warnings: ["Budget kam hai, results dheere aayenge"],
  estimatedTokens: 12000,
  ...o,
});

export const makeReview = (): AgentReview => ({
  drafts: [
    {
      platform: "META",
      draftId: "d_meta",
      name: "Diwali Leads",
      campaign: { name: "Diwali Leads – Jaipur", budget: "₹500/din", why: "Do city alag taaki CPL alag dikhe" },
      adGroups: [
        {
          key: "g1",
          name: "Jaipur · 25–45",
          summary: "3 ads",
          why: "Jaipur mein pichhle leads sabse sasti",
          ads: [
            { key: "a1", headline: "Diwali par 20% off", body: "Form bhariye, hum call karenge.", cta: "Sign up", imageUrl: null },
            { key: "a2", headline: "Ghar laayein khushiyan", body: "Sirf Jaipur mein.", cta: "Sign up", imageUrl: null },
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
      campaign: { name: "Diwali Search", budget: "₹650/din", why: "" },
      adGroups: [{ key: "g1", name: "Diwali offer", summary: "14 keywords · 2 ads", why: "", ads: [{ key: "a1", headline: "Diwali Offer 20%", body: "Abhi call karein", cta: null, imageUrl: null }] }],
      issues: [{ level: "error", message: "Final URL missing hai", field: "finalUrl" }],
      approval: null,
    },
  ],
});

export const makeMessage = (o: Partial<AgentMessageDto> = {}): AgentMessageDto => ({
  id: `m_${Math.random().toString(36).slice(2, 8)}`,
  role: "tara",
  kind: "text",
  text: "Namaste",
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
