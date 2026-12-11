/**
 * Ashniva's plan: which platforms (asked for ∩ Meta/Google ∩ connected), which ad account, how the budget splits
 * (cheaper results get more, from the last 90 days), the structure per platform, an honest forecast (only from
 * real history) and warnings (special ad categories, budget minimums, spend control).
 */
import { prisma } from "@ashniva/db";
import {
  AGENT_PLATFORMS,
  AI_FEATURES,
  BUILDER_SPECS,
  PLATFORM_INFO,
  daysBetween,
  minDailyBudget,
  setupOptions,
  splitBudget,
  type AgentAllocation,
  type AgentBrief,
  type AgentForecast,
  type AgentGoal,
  type AgentPlan,
  type AgentPlatform,
  type Platform,
  type Values,
} from "@ashniva/shared";
import { z } from "zod";
import { clip, meteredAiCall, type AiCaller, type AiJsonCall } from "../ai-metered";
import { pickSetup } from "../creative-variants";
import { convert } from "../fx";
import { dayInZone, monthSpendByAccount } from "../spend";
import { wantedPlatforms } from "./questions";

// ───────── Special ad categories ─────────

export interface SpecialCategory {
  /** Meta's category value (campaign.specialAdCategories). */
  meta: "FINANCIAL_PRODUCTS_SERVICES" | "EMPLOYMENT" | "HOUSING" | "ISSUES_ELECTIONS_POLITICS";
  label: string;
  matched: string;
}

const SPECIAL: [SpecialCategory["meta"], string, RegExp][] = [
  ["FINANCIAL_PRODUCTS_SERVICES", "credit, loans and financial services", /\b(loans?|credit\s*cards?|credit|emi|mortgage|insurance|bima|karz|karza|lending|nbfc|mutual\s*funds?|demat|trading\s*account|personal\s*loan|home\s*loan|gold\s*loan)\b|लोन|बीमा/i],
  ["EMPLOYMENT", "jobs and employment", /\b(jobs?|hiring|vacanc(y|ies)|recruit(ment|ing)?|naukri|bharti|internships?|we\s*are\s*hiring|walk-?in\s*interview|career\s*opportunit)/i],
  ["HOUSING", "housing and real estate", /\b(flats?|apartments?|plots?|villas?|real\s*estate|property|properties|for\s*rent|on\s*rent|kiraye|makaan|makan|ghar\s*bech|\dbhk|bhk|township|housing)\b/i],
  ["ISSUES_ELECTIONS_POLITICS", "social issues, elections or politics", /\b(elections?|vote|voting|candidate|chunav|political|politics|neta|mla|mp\s*candidate|party\s*(ke|ka|for)|rally)\b/i],
];

/** Special ad categories the brief falls into (Meta needs them declared; targeting is limited). */
export function detectSpecialCategories(brief: AgentBrief, rawText = ""): SpecialCategory[] {
  const text = [rawText, brief.product, brief.offer, brief.notes, ...(brief.interests ?? [])].filter(Boolean).join(" \n ");
  const out: SpecialCategory[] = [];
  for (const [meta, label, re] of SPECIAL) {
    const m = text.match(re);
    if (m) out.push({ meta, label, matched: m[0] });
  }
  return out;
}

// ───────── Money helpers ─────────

const FACTOR: Record<string, number> = { INR: 1, USD: 0.012, EUR: 0.011, GBP: 0.0095, CAD: 0.016, AUD: 0.018, SGD: 0.016, CHF: 0.011, AED: 0.044, SAR: 0.045, QAR: 0.044, MYR: 0.056 };

/** A platform's minimum daily budget in a currency (Meta and Google both want roughly ₹100 / $1–2 a day). */
export function minDailyIn(platform: AgentPlatform, currency: string): number {
  const factor = FACTOR[currency.toUpperCase()];
  const inr = minDailyBudget(platform);
  return factor ? Math.max(1, Math.ceil(inr * factor)) : inr;
}

export function formatMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: amount % 1 === 0 ? 0 : 2 }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString("en-IN")}`;
  }
}

const floor2 = (n: number) => Math.floor(n * 100) / 100;

/** Splits `total` by shares without ever going over it (each part rounded down to the paisa/cent). */
export function allocateAmounts(total: number, shares: Partial<Record<AgentPlatform, number>>, platforms: readonly AgentPlatform[]): Record<AgentPlatform, number> {
  const out = {} as Record<AgentPlatform, number>;
  const sum = platforms.reduce((a, p) => a + (shares[p] ?? 0), 0) || 1;
  for (const p of platforms) out[p] = floor2((total * (shares[p] ?? 0)) / sum);
  return out;
}

// ───────── History ─────────

export interface PlatformHistory {
  platform: AgentPlatform;
  spend: number;
  results: number;
  /** null when there are fewer than 5 results or no spend */
  costPerResult: number | null;
  resultLabel: string;
}

const RESULT_LABEL: Record<AgentGoal, string> = { LEADS: "lead", SALES: "sale", TRAFFIC: "click", AWARENESS: "1,000 impressions", APP_INSTALLS: "install", STORE_VISITS: "1,000 impressions" };

/** Spend and results per platform over the last 90 days, from ad accounts in the plan's currency. */
export async function platformHistory(workspaceId: string, platforms: readonly AgentPlatform[], goal: AgentGoal, currency: string, now = new Date()): Promise<PlatformHistory[]> {
  const since = new Date(now.getTime() - 90 * 86_400_000);
  const out: PlatformHistory[] = [];
  for (const platform of platforms) {
    const accounts = await prisma.adAccount.findMany({ where: { workspaceId, platform, currency }, select: { id: true } });
    const ids = accounts.map((a) => a.id);
    let spend = 0;
    let results = 0;
    if (ids.length) {
      const sums = await prisma.metricDaily.aggregate({ where: { adAccountId: { in: ids }, level: "CAMPAIGN", date: { gte: since } }, _sum: { spend: true, conversions: true, clicks: true, impressions: true } });
      spend = Number(sums._sum.spend ?? 0);
      const conversions = Number(sums._sum.conversions ?? 0);
      if (goal === "LEADS") {
        const leads = await prisma.lead.count({ where: { workspaceId, platform, createdTime: { gte: since }, quality: { not: "SPAM" } } });
        results = leads > 0 ? leads : conversions;
      } else if (goal === "SALES" || goal === "APP_INSTALLS") results = conversions;
      else if (goal === "TRAFFIC") results = sums._sum.clicks ?? 0;
      else results = Math.floor((sums._sum.impressions ?? 0) / 1000);
    }
    out.push({ platform, spend, results, costPerResult: spend > 0 && results >= 5 ? Math.round((spend / results) * 100) / 100 : null, resultLabel: RESULT_LABEL[goal] });
  }
  return out;
}

/** Results over the plan from each platform's real cost per result; null (with why) when any platform lacks history. */
export function forecastFrom(allocations: { platform: AgentPlatform; budget: number }[], history: PlatformHistory[], period: "DAILY" | "TOTAL", days: number | null, currency: string): AgentForecast {
  if (allocations.length === 0) return { results: null, costPerResult: null, basis: "Nothing to forecast yet." };
  const missing = allocations.filter((a) => !history.find((h) => h.platform === a.platform)?.costPerResult);
  if (missing.length) {
    return {
      results: null,
      costPerResult: null,
      basis: `Not enough history on ${missing.map((m) => PLATFORM_INFO[m.platform].name).join(" and ")} in the last 90 days to estimate honestly (needs at least 5 results).`,
    };
  }
  const span = period === "TOTAL" ? 1 : (days ?? 30);
  let spend = 0;
  let results = 0;
  for (const a of allocations) {
    const h = history.find((x) => x.platform === a.platform)!;
    const s = a.budget * span;
    spend += s;
    results += s / h.costPerResult!;
  }
  const cpr = spend / results;
  const label = history[0]!.resultLabel;
  const horizon = period === "TOTAL" ? "over the whole budget" : days ? `over ${days} days` : "over 30 days";
  return {
    results: { low: Math.floor(results * 0.75), high: Math.ceil(results * 1.25) },
    costPerResult: { low: Math.round(cpr * 0.8), high: Math.round(cpr * 1.33) },
    basis: `From your last 90 days: ${history.map((h) => `${PLATFORM_INFO[h.platform].name} ${formatMoney(h.costPerResult!, currency)} per ${h.resultLabel} (${h.results} ${h.resultLabel}s)`).join(", ")}; ${horizon}. Per ${label}.`,
  };
}

// ───────── Setup per platform ─────────

const META_OBJECTIVE: Record<AgentGoal, string> = {
  LEADS: "OUTCOME_LEADS",
  SALES: "OUTCOME_SALES",
  TRAFFIC: "OUTCOME_TRAFFIC",
  AWARENESS: "OUTCOME_AWARENESS",
  APP_INSTALLS: "OUTCOME_APP_PROMOTION",
  STORE_VISITS: "OUTCOME_AWARENESS",
};
const GOOGLE_GOAL: Partial<Record<AgentGoal, string>> = { LEADS: "LEADS", SALES: "SALES", TRAFFIC: "WEBSITE_TRAFFIC", AWARENESS: "WEBSITE_TRAFFIC", STORE_VISITS: "WEBSITE_TRAFFIC" };

/** True when every setup choice is one the spec offers (and not disabled). */
function setupValid(platform: AgentPlatform, setup: Values) {
  const spec = BUILDER_SPECS[platform];
  return spec.setup.every((c) => (c.showIf && !c.showIf(setup)) || setupOptions(c, setup).some((o) => o.value === setup[c.key] && !o.disabled));
}

/** The builder start-screen choice for a goal: Meta objective; Google Search with the matching goal. Null = can't build it. */
export function setupFor(platform: AgentPlatform, goal: AgentGoal): Values | null {
  if (platform === "META") {
    const setup = { objective: META_OBJECTIVE[goal] };
    return setupValid("META", setup) ? setup : pickSetup(BUILDER_SPECS.META, META_OBJECTIVE[goal]);
  }
  const g = GOOGLE_GOAL[goal];
  if (!g) return null;
  const setup = { goal: g, campaignType: "SEARCH" };
  return setupValid("GOOGLE", setup) ? setup : null;
}

/** Up to three groups of places, one Meta ad set each. */
export function locationGroups(names: string[]): string[][] {
  if (names.length <= 3) return names.map((n) => [n]);
  const groups: string[][] = [[], [], []];
  names.forEach((n, i) => groups[Math.floor((i * 3) / names.length)]!.push(n));
  return groups.filter((g) => g.length);
}

// ───────── Plan ─────────

export interface PlanInput {
  workspace: { id: string; orgId: string; currency: string; timezone: string };
  brief: AgentBrief;
  rawText: string;
  defaultPlatforms: AgentPlatform[];
  language: "en" | "hi" | "hinglish";
  /** Shares chosen by the person (sum 1); otherwise split from history. */
  shares?: Partial<Record<AgentPlatform, number>>;
  now?: Date;
}

export const planAiSchema = z.object({
  summary: z.string().describe("Two or three short sentences for the advertiser explaining the plan, in their language and script"),
  themes: z.array(z.string()).describe("1 to 3 Google Search ad group themes (what people search for), 2-5 words each; empty if Google isn't in the plan"),
  reasons: z.array(z.object({ platform: z.enum(AGENT_PLATFORMS), reason: z.string().describe("One short sentence: why this platform and share") })),
});

const PLAN_SYSTEM =
  "You are Ashniva, a friendly performance-marketing planner for Indian businesses. Explain a campaign plan in plain words the advertiser understands, and suggest Google Search ad group themes that match how customers search. Write in the language and script of the brief (Hinglish = Roman Hindi mixed with English). Do not promise results.";

export interface PlanResult {
  plan: AgentPlan;
  tokens: number;
}

export async function planCampaign(caller: AiCaller, ai: AiJsonCall | null, input: PlanInput): Promise<PlanResult> {
  const { workspace, brief } = input;
  const now = input.now ?? new Date();
  const today = dayInZone(now, workspace.timezone);
  const goal = brief.goal ?? "LEADS";
  const currency = brief.currency ?? workspace.currency;
  const period = brief.budget?.period ?? "DAILY";
  const total = brief.budget?.amount ?? 0;
  const start = brief.startDate && brief.startDate > today ? brief.startDate : today;
  const days = brief.endDate ? Math.max(1, daysBetween(start, brief.endDate)) : null;
  const warnings: string[] = [];
  const skipped: AgentPlan["skipped"] = [];

  const accounts = await prisma.adAccount.findMany({
    where: { workspaceId: workspace.id, platform: { in: [...AGENT_PLATFORMS] }, connection: { status: { not: "REVOKED" } } },
    include: { connection: { select: { mode: true, status: true } } },
    orderBy: [{ lastSyncedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
  });
  const connected = [...new Set(accounts.map((a) => a.platform as AgentPlatform))];

  const requested: Platform[] = brief.platforms?.length ? brief.platforms : input.defaultPlatforms.length ? input.defaultPlatforms : [...AGENT_PLATFORMS];
  for (const p of requested) {
    if (!(AGENT_PLATFORMS as readonly string[]).includes(p)) {
      const info = PLATFORM_INFO[p];
      const noApi = ["SWIGGY", "ZEPTO", "NAUKRI", "QUORA", "REDDIT"].includes(p);
      skipped.push({ platform: p, reason: noApi ? `${info?.name ?? p} has no ads API here; a ready-to-paste pack comes in a later phase.` : `Ashniva builds on Meta and Google for now; ${info?.name ?? p} comes in a later phase. Use the campaign builder for it.` });
    } else if (!connected.includes(p as AgentPlatform)) {
      skipped.push({ platform: p, reason: `${PLATFORM_INFO[p].name} isn't connected to this workspace. Connect it on the Integrations page.` });
    }
  }
  let eligible = wantedPlatforms(brief, { connected, defaultPlatforms: input.defaultPlatforms });
  if (eligible.includes("GOOGLE") && !brief.websiteUrl) {
    eligible = eligible.filter((p) => p !== "GOOGLE");
    skipped.push({ platform: "GOOGLE", reason: "Google Search ads need a website link to send people to." });
  }
  const setups = new Map<AgentPlatform, Values>();
  for (const p of [...eligible]) {
    const setup = setupFor(p, goal);
    const account = accounts.find((a) => a.platform === p)!;
    const creatable = setup && account.connection.mode === "LIVE" ? (BUILDER_SPECS[p].apiCreatable?.(setup) ?? true) : true;
    if (!setup || creatable !== true) {
      eligible = eligible.filter((x) => x !== p);
      skipped.push({ platform: p, reason: typeof creatable === "string" ? creatable : `Ashniva can't build a ${goal.toLowerCase().replace("_", " ")} campaign on ${PLATFORM_INFO[p].name} yet.` });
    } else setups.set(p, setup);
  }

  // Accounts in another currency: the budget has to convert, or the platform is left out.
  const accountFor = (p: AgentPlatform) => accounts.find((a) => a.platform === p)!;
  const rate = new Map<AgentPlatform, number>();
  for (const p of [...eligible]) {
    const acc = accountFor(p);
    if (acc.currency === currency) {
      rate.set(p, 1);
      continue;
    }
    const one = await convert(1000, currency, acc.currency, today).catch(() => null);
    if (!one) {
      eligible = eligible.filter((x) => x !== p);
      skipped.push({ platform: p, reason: `The ${PLATFORM_INFO[p].name} account is in ${acc.currency} and there's no exchange rate to ${currency} yet.` });
    } else rate.set(p, one / 1000);
  }

  const history = await platformHistory(workspace.id, eligible, goal, currency, now);
  const cpr = Object.fromEntries(history.map((h) => [h.platform, h.costPerResult])) as Partial<Record<AgentPlatform, number | null>>;
  const dailyOf = (amount: number) => (period === "DAILY" ? amount : amount / (days ?? 30));

  // Split, then drop platforms whose share falls under their daily minimum (the rest gets their part).
  let shares: Partial<Record<AgentPlatform, number>> = input.shares ? { ...input.shares } : splitBudget(eligible, cpr);
  let amounts = allocateAmounts(total, shares, eligible);
  while (eligible.length > 1 && total > 0) {
    const low = eligible.filter((p) => dailyOf(amounts[p] ?? 0) * (rate.get(p) ?? 1) < minDailyIn(p, accountFor(p).currency));
    if (!low.length) break;
    const drop = low.sort((a, b) => (amounts[a] ?? 0) - (amounts[b] ?? 0))[0]!;
    eligible = eligible.filter((p) => p !== drop);
    skipped.push({ platform: drop, reason: `The budget is too small to split: ${PLATFORM_INFO[drop].name} needs at least ${formatMoney(minDailyIn(drop, currency), currency)} a day.` });
    shares = input.shares ? Object.fromEntries(eligible.map((p) => [p, input.shares![p] ?? 0])) : splitBudget(eligible, cpr);
    if (input.shares && eligible.every((p) => !shares[p])) shares = Object.fromEntries(eligible.map((p) => [p, 1 / eligible.length]));
    amounts = allocateAmounts(total, shares, eligible);
  }
  for (const p of eligible) {
    const min = minDailyIn(p, currency);
    if (total > 0 && dailyOf(amounts[p] ?? 0) < min) warnings.push(`${PLATFORM_INFO[p].name} usually needs at least ${formatMoney(min, currency)} a day; ${formatMoney(Math.floor(dailyOf(amounts[p] ?? 0)), currency)} a day may barely deliver.`);
  }
  if (period === "TOTAL" && !days) warnings.push("There's no end date, so a total budget can't be paced. Add an end date before building.");

  const special = detectSpecialCategories(brief, input.rawText);
  for (const s of special) {
    warnings.push(
      s.meta === "ISSUES_ELECTIONS_POLITICS"
        ? "This looks like a political or social-issue ad. Meta needs ad authorization and a 'Paid for by' disclaimer, and Google needs advertiser verification. Do that before launching."
        : `This looks like ${s.label} ("${s.matched}"). Meta's special ad category rules apply: all ages 18–65+, all genders and limited detailed targeting. Google has its own policy for these ads too.`,
    );
  }

  const placeNames = (brief.locations ?? []).map((l) => l.name);
  const groups = locationGroups(placeNames.length ? placeNames : [workspace.currency === "INR" ? "India" : "Your country"]);
  if (accounts.filter((a) => eligible.includes(a.platform as AgentPlatform)).length > eligible.length) {
    for (const p of eligible) {
      const all = accounts.filter((a) => a.platform === p);
      if (all.length > 1) warnings.push(`${PLATFORM_INFO[p].name}: using "${all[0]!.name}" (synced most recently) out of ${all.length} ad accounts. Change it in the builder if needed.`);
    }
  }
  if (brief.destination === "WHATSAPP" && eligible.includes("META")) warnings.push("WhatsApp ads need a WhatsApp Business number linked to your Facebook Page.");
  if (brief.destination === "LEAD_FORM" && eligible.includes("GOOGLE")) warnings.push("Google Search ads send people to your website; instant lead forms are Meta-only in this plan.");

  // Spend control (B7): a monthly budget on the account that this plan would push past.
  const budgets = await prisma.spendBudget.findMany({ where: { adAccountId: { in: eligible.map((p) => accountFor(p).id) } }, include: { adAccount: { select: { id: true, timezone: true, platform: true } } } });
  if (budgets.length) {
    const spent = await monthSpendByAccount(budgets.map((b) => b.adAccount), now);
    for (const b of budgets) {
      const p = b.adAccount.platform as AgentPlatform;
      const ms = spent.get(b.adAccountId);
      const left = ms ? ms.daysInMonth - ms.daysElapsed + 1 : 30;
      const planned = (period === "DAILY" ? (amounts[p] ?? 0) * left : (amounts[p] ?? 0)) * (rate.get(p) ?? 1);
      const limit = Number(b.monthlyLimit);
      if ((ms?.spend ?? 0) + planned > limit) warnings.push(`${PLATFORM_INFO[p].name}: this plan could take the account past its monthly budget of ${formatMoney(limit, accountFor(p).currency)} (spend control).`);
    }
  }

  // Ashniva's words and Google's themes.
  let tokens = 0;
  let summary = "";
  let themes: string[] = [];
  const reasons = new Map<AgentPlatform, string>();
  if (eligible.length) {
    const prompt = [
      `Brief: ${JSON.stringify({ goal, product: brief.product, offer: brief.offer, locations: placeNames, audience: { ageMin: brief.ageMin, ageMax: brief.ageMax, gender: brief.gender, interests: brief.interests }, website: brief.websiteUrl })}`,
      `Plan: ${eligible.map((p) => `${PLATFORM_INFO[p].name} ${formatMoney(amounts[p] ?? 0, currency)} ${period === "DAILY" ? "a day" : "in total"}${cpr[p] ? ` (cost per result ${formatMoney(cpr[p]!, currency)} last 90 days)` : " (no history)"}`).join("; ")}.`,
      skipped.length ? `Left out: ${skipped.map((s) => `${s.platform}: ${s.reason}`).join(" ")}` : null,
      `Language of the advertiser: ${input.language === "en" ? "English" : input.language === "hi" ? "Hindi (Devanagari)" : "Hinglish (Roman Hindi)"}.`,
      eligible.includes("GOOGLE") ? "Suggest 1 to 3 Google Search ad group themes." : "Google isn't in the plan: return an empty themes list.",
    ]
      .filter(Boolean)
      .join("\n");
    const r = await meteredAiCall(caller, "agent.plan", ai, { schema: planAiSchema, system: PLAN_SYSTEM, prompt, maxTokens: 1000 });
    tokens += r.inputTokens + r.outputTokens;
    const parsed = planAiSchema.safeParse(r.data);
    if (parsed.success) {
      summary = clip(parsed.data.summary, 600);
      themes = [...new Set(parsed.data.themes.map((t) => clip(t, 60)).filter(Boolean))].slice(0, 3);
      for (const x of parsed.data.reasons) reasons.set(x.platform, clip(x.reason, 240));
    }
  }
  if (!themes.length) themes = [clip(brief.product ?? brief.offer ?? "Main", 60)];

  const allocations: AgentAllocation[] = eligible.map((p) => {
    const acc = accountFor(p);
    const share = Math.round(((amounts[p] ?? 0) / (total || 1)) * 100) / 100;
    const structure =
      p === "META"
        ? { campaigns: 1, adGroups: groups.length, ads: groups.length * 3, summary: `1 campaign · ${groups.length} ad set${groups.length > 1 ? "s" : ""} (${groups.map((g) => g.join(", ")).join(" | ")}) · ${groups.length * 3} ads` }
        : { campaigns: 1, adGroups: themes.length, ads: themes.length, summary: `1 Search campaign · ${themes.length} ad group${themes.length > 1 ? "s" : ""} (${themes.join(" | ")}) · ${themes.length} responsive search ad${themes.length > 1 ? "s" : ""}` };
    const why = cpr[p] ? `${formatMoney(cpr[p]!, currency)} per result over the last 90 days.` : "No history yet, so the budget is split evenly.";
    return {
      platform: p,
      adAccountId: acc.id,
      adAccountName: acc.name,
      budget: amounts[p] ?? 0,
      share,
      setup: setups.get(p)!,
      structure,
      reason: reasons.get(p) ?? why,
      ...(p === "META" ? { locationGroups: groups } : { themes }),
      ...(acc.currency !== currency ? { accountCurrency: acc.currency } : {}),
    };
  });
  if (!allocations.length) warnings.unshift(connected.length ? "Nothing Ashniva can build from this brief yet. See the platforms left out below." : "Connect Meta or Google to this workspace first; Ashniva builds on those.");

  const forecast = forecastFrom(allocations, history.filter((h) => eligible.includes(h.platform)), period, days, currency);
  const perPlatform = AI_FEATURES["agent.build"]?.typicalTokens ?? 6_000;
  return {
    plan: {
      allocations,
      skipped,
      forecast,
      warnings,
      estimatedTokens: Math.round(allocations.length * perPlatform * 1.5),
      currency,
      period,
      days,
      budget: floor2(allocations.reduce((a, x) => a + x.budget, 0)),
      summary: summary || undefined,
    },
    tokens,
  };
}

/** The budget in the plan's currency, as the review shows it ("₹25,000 total", "₹1,000/day"). */
export const budgetLabel = (amount: number, currency: string, period: "DAILY" | "TOTAL") => `${formatMoney(amount, currency)}${period === "DAILY" ? "/day" : " total"}`;

