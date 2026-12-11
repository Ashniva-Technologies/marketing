/**
 * The weekly summary of a website: three or four plain lines on what happened, why, and the one thing to fix,
 * in English or Hinglish. The model only ever sees totals (visitors, leads, spend, forms, pages, ad headlines),
 * never a lead's name, email or phone. When AI is off, out of tokens, not in the plan or fails, the same numbers
 * become rule-based lines, so the Overview card and the Monday email always have something to say.
 * One summary is kept per site and week, so the card and the email agree.
 */
import { prisma, Prisma, type SiteProperty } from "@ashniva/db";
import {
  PRICING,
  SITE_SUMMARY_REGEN_COOLDOWN_SEC,
  SITE_SUMMARY_REGEN_PER_WEEK,
  adPageMatch,
  addDays,
  planHasFeature,
  type PlanId,
  type SiteAiSummaryDTO,
  type SiteSummaryLanguage,
} from "@ashniva/shared";
import { z } from "zod";
import { aiAvailable, aiGenerateJson, type AiCallResult } from "./ai-client";
import { chargeAiUsage } from "./ai-tokens";
import { dayIn } from "./digest";
import { isOrgLocked } from "./entitlements";

// ───────── The week's numbers ─────────

export interface SiteWeekStats {
  domain: string;
  currency: string;
  weekStart: string;
  weekEnd: string;
  visitors: number;
  visitorsPrev: number;
  leads: number;
  leadsPrev: number;
  qualified: number;
  won: number;
  /** Ad spend on campaigns whose ads land on this site */
  spend: number;
  paidVisits: number;
  /** Paid visits that hit a problem (frustration, abandoned form, slow page), and what they cost */
  problemVisits: number;
  moneyLost: number;
  rageClicks: number;
  siteErrors: number;
  deadClicks: number;
  callTaps: number;
  whatsappTaps: number;
  calls: number;
  /** Forms with the most visits that gave up, and the field most of them stopped at */
  forms: { path: string; form: string; starts: number; sent: number; stoppedAt: string | null }[];
  /** Ads whose headline the landing page barely mentions */
  mismatches: { headline: string; path: string; score: number }[];
  /** Short findings, worst first */
  insights: string[];
}

/** Monday to Sunday of the last full week before `today` (YYYY-MM-DD). */
export function lastFullWeek(today: string): { weekStart: string; weekEnd: string } {
  const back = addDays(today, -7);
  const dow = new Date(`${back}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const weekStart = addDays(back, -((dow + 6) % 7));
  return { weekStart, weekEnd: addDays(weekStart, 6) };
}

const n = (v: unknown) => Number(v ?? 0);
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export async function collectSiteWeek(site: Pick<SiteProperty, "id" | "domain" | "workspaceId">, weekStart: string, currency: string): Promise<SiteWeekStats> {
  const weekEnd = addDays(weekStart, 6);
  const range = (from: string, to: string) => ({ gte: new Date(`${from}T00:00:00Z`), lt: new Date(`${addDays(to, 1)}T00:00:00Z`) });
  const week = range(weekStart, weekEnd);
  const before = range(addDays(weekStart, -7), addDays(weekStart, -1));
  const w = Prisma.sql`"propertyId" = ${site.id} AND "createdAt" >= ${week.gte} AND "createdAt" < ${week.lt}`;
  const bareDomain = site.domain.replace(/:\d+$/, "");

  const visitors = async (createdAt: { gte: Date; lt: Date }) =>
    n((await prisma.$queryRaw<{ c: bigint }[]>`SELECT count(DISTINCT "visitorId") AS c FROM site_events WHERE "propertyId" = ${site.id} AND type = 'pageview' AND "createdAt" >= ${createdAt.gte} AND "createdAt" < ${createdAt.lt}`)[0]?.c);
  const leads = (createdAt: { gte: Date; lt: Date }, status?: "QUALIFIED" | "WON") =>
    prisma.lead.count({ where: { workspaceId: site.workspaceId, createdAt, ...(status ? { status } : {}) } });

  const [v1, v0, l1, l0, qualified, won, events, calls, forms, leak, ads, landings] = await Promise.all([
    visitors(week),
    visitors(before),
    leads(week),
    leads(before),
    leads(week, "QUALIFIED"),
    leads(week, "WON"),
    prisma.$queryRaw<{ name: string; c: bigint }[]>`
      SELECT name, count(*) AS c FROM site_events WHERE ${w} AND name IN ('rage_click', 'js_error', 'dead_click', 'call_click', 'whatsapp_click') GROUP BY 1`,
    prisma.siteCall.count({ where: { propertyId: site.id, calledAt: week } }),
    prisma.$queryRaw<{ path: string; form: string; starts: bigint; sent: bigint }[]>`
      WITH per AS (SELECT path, props->>'form' AS form, "sessionId", bool_or(name = 'form_submit') AS sent FROM site_events
        WHERE ${w} AND type = 'event' AND name IN ('form_start', 'form_submit') AND props->>'form' IS NOT NULL AND path IS NOT NULL GROUP BY 1, 2, 3)
      SELECT path, form, count(*) AS starts, count(*) FILTER (WHERE sent) AS sent FROM per GROUP BY 1, 2
      HAVING count(*) FILTER (WHERE NOT sent) > 0 ORDER BY count(*) FILTER (WHERE NOT sent) DESC LIMIT 3`,
    prisma.$queryRaw<{ paid: bigint; bad: bigint }[]>`
      WITH s AS (
        SELECT "sessionId", bool_or(channel = 'paid') AS paid, bool_or(name IN ('rage_click', 'js_error')) AS frus,
          bool_or(name = 'form_start') AS fstart, bool_or(name IN ('form_submit', 'call_click', 'whatsapp_click', 'call')) AS fsub,
          bool_or(name = 'web_vitals' AND CASE WHEN props->>'lcp' ~ '^[0-9.]+$' THEN (props->>'lcp')::float ELSE 0 END > 4000) AS slow
        FROM site_events WHERE ${w} GROUP BY 1)
      SELECT count(*) FILTER (WHERE paid) AS paid, count(*) FILTER (WHERE paid AND (frus OR (fstart AND NOT fsub) OR slow)) AS bad FROM s`,
    prisma.ad.findMany({
      where: { finalUrl: { contains: bareDomain }, campaign: { adAccount: { workspaceId: site.workspaceId } } },
      select: { campaignId: true, headline: true, finalUrl: true, status: true, campaign: { select: { adAccount: { select: { currency: true } } } } },
      take: 200,
    }),
    prisma.$queryRaw<{ path: string; title: string | null }[]>`
      SELECT DISTINCT ON (path) path, title FROM site_events WHERE ${w} AND type = 'pageview' AND title IS NOT NULL AND path IS NOT NULL ORDER BY path, "createdAt" DESC LIMIT 500`,
  ]);
  const count = (name: string) => n(events.find((e) => e.name === name)?.c);

  const campaignIds = [...new Set(ads.filter((a) => a.campaign.adAccount.currency === currency).map((a) => a.campaignId))];
  const spendRow = campaignIds.length
    ? await prisma.metricDaily.aggregate({ _sum: { spend: true }, where: { level: "CAMPAIGN", entityId: { in: campaignIds }, date: { gte: new Date(`${weekStart}T00:00:00Z`), lte: new Date(`${weekEnd}T00:00:00Z`) } } })
    : null;
  const spend = Math.round(Number(spendRow?._sum.spend ?? 0) * 100) / 100;
  const paidVisits = n(leak[0]?.paid);
  const problemVisits = n(leak[0]?.bad);
  const moneyLost = paidVisits > 0 && spend > 0 ? Math.round((problemVisits * spend) / paidVisits) : 0;

  const formRows = await Promise.all(
    forms.map(async (f) => {
      const [last] = await prisma.$queryRaw<{ field: string; c: bigint }[]>`
        WITH done AS (SELECT DISTINCT "sessionId" FROM site_events WHERE ${w} AND name = 'form_submit' AND props->>'form' = ${f.form}),
        last AS (SELECT DISTINCT ON ("sessionId") "sessionId", props->>'field' AS field FROM site_events WHERE ${w} AND name = 'form_field' AND path = ${f.path} AND props->>'form' = ${f.form} AND "sessionId" NOT IN (SELECT "sessionId" FROM done) ORDER BY "sessionId", "createdAt" DESC)
        SELECT field, count(*) AS c FROM last WHERE field IS NOT NULL GROUP BY 1 ORDER BY c DESC LIMIT 1`;
      return { path: f.path, form: cut(f.form, 60), starts: n(f.starts), sent: n(f.sent), stoppedAt: last ? cut(last.field, 60) : null };
    }),
  );

  const titles = new Map(landings.map((l) => [l.path.length > 1 ? l.path.replace(/\/+$/, "") : l.path, l.title ?? ""]));
  const mismatches: SiteWeekStats["mismatches"] = [];
  const seen = new Set<string>();
  for (const a of ads) {
    if (a.status !== "ACTIVE" || !a.headline || !a.finalUrl) continue;
    let path: string;
    try {
      path = new URL(a.finalUrl).pathname;
    } catch {
      continue;
    }
    path = path.length > 1 ? path.replace(/\/+$/, "") : path;
    const title = titles.get(path);
    const match = title ? adPageMatch(a.headline, title) : null;
    const key = `${a.headline}|${path}`;
    if (!match || match.score >= 40 || seen.has(key)) continue;
    seen.add(key);
    mismatches.push({ headline: cut(a.headline, 90), path, score: match.score });
  }
  mismatches.sort((a, b) => a.score - b.score);

  const stats: SiteWeekStats = {
    domain: site.domain,
    currency,
    weekStart,
    weekEnd,
    visitors: v1,
    visitorsPrev: v0,
    leads: l1,
    leadsPrev: l0,
    qualified,
    won,
    spend,
    paidVisits,
    problemVisits,
    moneyLost,
    rageClicks: count("rage_click"),
    siteErrors: count("js_error"),
    deadClicks: count("dead_click"),
    callTaps: count("call_click"),
    whatsappTaps: count("whatsapp_click"),
    calls,
    forms: formRows,
    mismatches: mismatches.slice(0, 3),
    insights: [],
  };
  stats.insights = weekInsights(stats);
  return stats;
}

function weekInsights(s: SiteWeekStats): string[] {
  const out: string[] = [];
  const f = s.forms[0];
  if (f && f.starts >= 3) out.push(`${f.starts - f.sent} of ${f.starts} visits gave up on the "${f.form}" form on ${f.path}${f.stoppedAt ? `, most at "${f.stoppedAt}"` : ""}.`);
  if (s.moneyLost > 0) out.push(`About ${s.currency} ${s.moneyLost} of ad spend went to ${s.problemVisits} paid visits that hit a problem.`);
  if (s.siteErrors >= 3) out.push(`${s.siteErrors} site errors showed up for visitors.`);
  if (s.rageClicks >= 3) out.push(`Visitors clicked in frustration ${s.rageClicks} times.`);
  const m = s.mismatches[0];
  if (m) out.push(`The ad "${m.headline}" lands on ${m.path}, which barely mentions it.`);
  return out;
}

// ───────── Words ─────────

const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);

/** The plain lines used when AI can't write them. Same shape: what happened, why, the one fix. */
export function ruleBasedSummary(s: SiteWeekStats, language: SiteSummaryLanguage): string[] {
  const hi = language === "hi";
  const vp = pct(s.visitors, s.visitorsPrev);
  const trend = vp === null || vp === 0 ? "" : hi ? ` (pichle hafte se ${Math.abs(vp)}% ${vp > 0 ? "zyada" : "kam"})` : ` (${vp > 0 ? "up" : "down"} ${Math.abs(vp)}%)`;
  const good = s.qualified + s.won;
  const happened = hi
    ? `Pichle hafte ${s.domain} par ${s.visitors} visitors aaye${trend} aur ${s.leads} leads mile, jinme ${good} achhe the.`
    : `Last week ${s.domain} had ${s.visitors} visitors${trend} and ${s.leads} leads, ${good} of them good.`;

  const f = s.forms[0];
  const m = s.mismatches[0];
  let why: string;
  let fix: string;
  if (f && f.starts >= 3 && f.sent / f.starts < 0.6) {
    why = hi
      ? `"${f.form}" form ${f.starts} logon ne shuru kiya par sirf ${f.sent} ne bheja${f.stoppedAt ? `; zyada log "${f.stoppedAt}" par ruk gaye` : ""}.`
      : `${f.starts - f.sent} of ${f.starts} visits gave up on the "${f.form}" form${f.stoppedAt ? `, most at "${f.stoppedAt}"` : ""}.`;
    fix = hi
      ? `Sabse pehle: ${f.path} ka form chhota karein${f.stoppedAt ? ` ya "${f.stoppedAt}" field optional karein` : ""}.`
      : `Fix first: shorten the form on ${f.path}${f.stoppedAt ? ` or make "${f.stoppedAt}" optional` : ""}.`;
  } else if (s.siteErrors >= 3) {
    why = hi ? `Visitors ko ${s.siteErrors} baar site error dikha.` : `Visitors hit ${s.siteErrors} site errors.`;
    fix = hi ? "Sabse pehle: developer se site errors theek karwayein (Problems & speed tab dekhein)." : "Fix first: ask your developer to clear the site errors (see the Problems & speed tab).";
  } else if (m) {
    why = hi ? `Ad "${m.headline}" jis page (${m.path}) par jaata hai, wahan uski baat hi nahi hai.` : `The ad "${m.headline}" sends people to ${m.path}, which barely talks about it.`;
    fix = hi ? `Sabse pehle: ${m.path} ka heading ad se milayein, ya ad ko sahi page par bhejein.` : `Fix first: match the heading on ${m.path} to the ad, or point the ad at the right page.`;
  } else if (s.rageClicks >= 3) {
    why = hi ? `Logon ne ${s.rageClicks} baar gusse mein click kiya, yaani kuch kaam nahi kar raha.` : `Visitors clicked in frustration ${s.rageClicks} times, so something looks clickable but isn't.`;
    fix = hi ? "Sabse pehle: heatmap mein dekhein kahan click ho rahe hain aur wo cheez theek karein." : "Fix first: check the heatmap for where people click and make that element work.";
  } else {
    why = hi ? "Koi badi dikkat nahi dikhi." : "No big problems showed up.";
    fix = hi ? "Sabse pehle: jo ad sabse achhe leads la raha hai, uska budget thoda badhayein." : "Next step: give a little more budget to the ad bringing the best leads.";
  }
  const lines = [happened, why];
  if (s.moneyLost > 0) {
    lines.push(
      hi
        ? `Lagbhag ${s.currency} ${s.moneyLost} ka ad kharch un visits par gaya jo kisi dikkat mein atak gaye.`
        : `About ${s.currency} ${s.moneyLost} of ad spend went to visits that ran into a problem.`,
    );
  }
  lines.push(fix);
  return lines;
}

const summarySchema = z.object({
  happened: z.string().describe("One sentence: what happened last week, with the key numbers."),
  why: z.string().describe("One sentence: the main reason, from the numbers given."),
  extra: z.string().describe("Optional fourth line with one more useful fact; empty string if nothing to add."),
  fix: z.string().describe("One sentence: the single most valuable thing to fix this week."),
});

const SYSTEM =
  "You write the Monday summary of a business's website for its owner, who is not technical. You get last week's totals. Write exactly three short sentences (a fourth only if it adds something important): what happened, why, and the one thing to fix this week. Use only the numbers given; never invent figures, names or causes. Plain words, no jargon, no marketing fluff, no emojis, each sentence under 30 words. If the language is Hinglish, write Hindi in Roman (Latin) script the way people text in India, mixing in common English words like visitors, leads, form, ad.";

export function summaryPrompt(s: SiteWeekStats, language: SiteSummaryLanguage) {
  const facts = {
    website: s.domain,
    week: `${s.weekStart} to ${s.weekEnd}`,
    currency: s.currency,
    visitors: s.visitors,
    visitorsWeekBefore: s.visitorsPrev,
    leads: s.leads,
    leadsWeekBefore: s.leadsPrev,
    qualifiedLeads: s.qualified,
    wonLeads: s.won,
    adSpend: s.spend,
    paidVisits: s.paidVisits,
    paidVisitsThatHitAProblem: s.problemVisits,
    estimatedSpendLostOnProblemVisits: s.moneyLost,
    siteErrors: s.siteErrors,
    frustratedClicks: s.rageClicks,
    clicksOnThingsThatDoNothing: s.deadClicks,
    callButtonTaps: s.callTaps,
    whatsappTaps: s.whatsappTaps,
    phoneCalls: s.calls,
    formDropOffs: s.forms,
    adsWhoseLandingPageBarelyMentionsThem: s.mismatches,
    topFindings: s.insights,
  };
  return `Language: ${language === "hi" ? "Hinglish (Hindi in Roman script)" : "English"}.\n\nLast week's totals (JSON):\n${JSON.stringify(facts, null, 1)}`;
}

/** The model call, swappable so tests (and anything else) never reach a real AI service. */
export type SiteSummaryAi = (opts: { schema: typeof summarySchema; system: string; prompt: string; maxTokens?: number }) => Promise<AiCallResult<z.infer<typeof summarySchema>>>;
let aiOverride: SiteSummaryAi | null = null;
export function setSiteSummaryAi(fn: SiteSummaryAi | null) {
  aiOverride = fn;
}

/** Why AI is not used for this organization right now, or null when it can be. */
async function aiBlocked(orgId: string, now: Date): Promise<string | null> {
  if (!aiOverride && !aiAvailable()) return "AI is not set up";
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true, aiTokenBalance: true } });
  if (!org || isOrgLocked(org, now)) return "organization locked";
  if (!planHasFeature(org.plan as PlanId, "ai_assistant")) return "plan has no AI";
  if (org.aiTokenBalance < PRICING.aiMinBalance) return "out of AI tokens";
  return null;
}

const clean = (line: string) => cut(line.replace(/\s+/g, " ").trim(), 280);

/** Lines for one week: from the model when allowed and it answers well, otherwise rule-based. Never throws for AI problems. */
export async function writeSiteSummary(opts: { orgId: string; workspaceId: string; userId?: string | null; stats: SiteWeekStats; language: SiteSummaryLanguage; now?: Date }) {
  const { stats, language } = opts;
  const blocked = await aiBlocked(opts.orgId, opts.now ?? new Date());
  if (!blocked) {
    try {
      const call = aiOverride ?? aiGenerateJson;
      const r = await call({ schema: summarySchema, system: SYSTEM, prompt: summaryPrompt(stats, language), maxTokens: 800 });
      await chargeAiUsage({ orgId: opts.orgId, feature: "site.summary", model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens, userId: opts.userId ?? null, workspaceId: opts.workspaceId });
      const parsed = summarySchema.safeParse(r.data);
      const lines = parsed.success ? [parsed.data.happened, parsed.data.why, parsed.data.extra, parsed.data.fix].map(clean).filter(Boolean) : [];
      if (lines.length >= 3) return { source: "AI" as const, lines, model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens };
      console.warn("[site summary] AI answer unusable, using rules", stats.domain);
    } catch (err) {
      console.warn("[site summary] AI failed, using rules", stats.domain, err instanceof Error ? err.message : err);
    }
  }
  return { source: "RULES" as const, lines: ruleBasedSummary(stats, language), model: null, inputTokens: 0, outputTokens: 0 };
}

// ───────── Cached per site and week ─────────

export class SummaryRateLimitError extends Error {}

type SummaryRow = Awaited<ReturnType<typeof prisma.siteAiSummary.findUnique>> & {};

export function summaryDTO(row: SummaryRow, now = new Date()): SiteAiSummaryDTO {
  const left = Math.max(0, SITE_SUMMARY_REGEN_PER_WEEK - row.regenCount);
  return {
    weekStart: row.weekStart,
    weekEnd: addDays(row.weekStart, 6),
    language: row.language === "hi" ? "hi" : "en",
    source: row.source === "AI" ? "AI" : "RULES",
    lines: row.lines,
    generatedAt: row.generatedAt.toISOString(),
    canRegenerate: left > 0 && now.getTime() - row.generatedAt.getTime() >= SITE_SUMMARY_REGEN_COOLDOWN_SEC * 1000,
    regenerationsLeft: left,
  };
}

/**
 * The summary of the last full week for a site: the stored one, or a new one when there is none yet,
 * the language changed, or a manager asked to regenerate (limited per week, with a short wait between).
 */
export async function siteWeeklySummary(
  siteId: string,
  opts: { now?: Date; regenerate?: boolean; userId?: string | null } = {},
): Promise<SummaryRow> {
  const now = opts.now ?? new Date();
  const site = await prisma.siteProperty.findUniqueOrThrow({ where: { id: siteId } });
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: site.workspaceId }, select: { timezone: true, currency: true } });
  const { weekStart } = lastFullWeek(dayIn(now, workspace.timezone));
  const language: SiteSummaryLanguage = site.summaryLanguage === "hi" ? "hi" : "en";
  const existing = await prisma.siteAiSummary.findUnique({ where: { propertyId_weekStart: { propertyId: site.id, weekStart } } });
  if (existing && !opts.regenerate && existing.language === language) return existing;
  if (existing && opts.regenerate) {
    if (existing.regenCount >= SITE_SUMMARY_REGEN_PER_WEEK) throw new SummaryRateLimitError(`The summary can be regenerated ${SITE_SUMMARY_REGEN_PER_WEEK} times a week. Try again next week.`);
    if (now.getTime() - existing.generatedAt.getTime() < SITE_SUMMARY_REGEN_COOLDOWN_SEC * 1000) throw new SummaryRateLimitError("The summary was just written. Wait a minute before regenerating it.");
  }

  const stats = await collectSiteWeek(site, weekStart, workspace.currency);
  const written = await writeSiteSummary({ orgId: site.orgId, workspaceId: site.workspaceId, userId: opts.userId, stats, language, now });
  const data = { language, source: written.source, lines: written.lines, model: written.model, inputTokens: written.inputTokens, outputTokens: written.outputTokens, generatedAt: now, generatedById: opts.userId ?? null };
  return prisma.siteAiSummary.upsert({
    where: { propertyId_weekStart: { propertyId: site.id, weekStart } },
    create: { propertyId: site.id, weekStart, ...data },
    update: { ...data, ...(opts.regenerate ? { regenCount: { increment: 1 } } : {}) },
  });
}
