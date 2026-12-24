/**
 * The agent's memory: answers it can give again without calling the AI. Each workspace remembers its own, so
 * one client's answers never reach another. Answers about data keep only which data to read, never the numbers.
 */
import { prisma, type Prisma } from "@ashniva/db";
import { addDays, type AgentMemoryDTO, type CopilotChartSpec, type CopilotHighlight, type CopilotToolName, type Role } from "@ashniva/shared";
import { allowed, notForYou, SCREENS } from "./agent-app-map";
import { HELP_ARTICLES, type HelpArticle } from "./agent-help";
import { KNOWLEDGE } from "./agent-knowledge";
import { bestMatch, likelyMatch, questionWords, related } from "./agent-match";
import { clip, scrubPersonal } from "./ai-metered";
import { runCopilotTool, type CopilotContext } from "./copilot-tools";

/** Tool calls to repeat. Dates are stored as a named period ("last_week"), never as fixed days. */
export interface Recipe {
  calls: { tool: CopilotToolName; args: Record<string, unknown>; period?: string }[];
}

const MAX_MEMORIES = 1000;
/** Lowest first: a person gets what was learned at their level or below, never above it. */
const LEVELS: Role[] = ["CLIENT", "ANALYST", "MANAGER", "ADMIN", "OWNER"];
const visibleTo = (role: Role) => ({ audience: { in: LEVELS.slice(0, LEVELS.indexOf(role) + 1) } });

/** The written how-tos, plus "what is X / where is X" for every screen. */
const HELP: HelpArticle[] = [
  ...HELP_ARTICLES,
  ...KNOWLEDGE,
  ...SCREENS.map((s) => {
    const label = s.name.replace("Settings → ", "");
    return { needs: s.needs, ask: [`What is ${label}?`, `${label} kya hai`, `${label} kaha hai`], en: `${s.name}: ${s.what}.` };
  }),
];
const REPLAYABLE: CopilotToolName[] = ["ad_metrics", "leads_breakdown"];

function periods(today: string): Record<string, { from: string; to: string }> {
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const first = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDays(first, -1);
  return {
    today: { from: today, to: today },
    yesterday: { from: addDays(today, -1), to: addDays(today, -1) },
    last_7_days: { from: addDays(today, -6), to: today },
    last_30_days: { from: addDays(today, -29), to: today },
    this_week: { from: monday, to: today },
    last_week: { from: addDays(monday, -7), to: addDays(monday, -1) },
    this_month: { from: first, to: today },
    last_month: { from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  };
}

/**
 * Turns the AI's tool calls into something that can be repeated on a later day, or null when that isn't safe:
 * a "why" question needs reasoning, and dates that match no period (or two at once) could mean the wrong days later.
 */
export function recipeFrom(question: string, calls: { tool: CopilotToolName; args: string }[], today: string): Recipe | null {
  if (calls.length === 0 || questionWords(question).has("why")) return null;
  const known = periods(today);
  const out: Recipe["calls"] = [];
  for (const call of calls) {
    if (!REPLAYABLE.includes(call.tool)) return null;
    let args: Record<string, unknown>;
    try {
      args = JSON.parse(call.args.trim() || "{}") as Record<string, unknown>;
    } catch {
      return null;
    }
    const { from, to, ...rest } = args;
    if (rest.campaignId) return null;
    if (from === undefined && to === undefined) {
      out.push({ tool: call.tool, args: rest });
      continue;
    }
    const matches = Object.entries(known).filter(([, r]) => r.from === from && r.to === (to ?? today));
    if (matches.length !== 1) return null;
    out.push({ tool: call.tool, args: rest, period: matches[0]![0] });
  }
  return { calls: out };
}

interface Replayed {
  answer: string;
  highlights: CopilotHighlight[];
  chart: CopilotChartSpec | null;
  toolsUsed: CopilotToolName[];
}

const show = (v: unknown) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");

/** Reads today's numbers for a remembered question; null when a tool can't run for this person any more. */
async function replay(ctx: CopilotContext, recipe: Recipe): Promise<Replayed | null> {
  const known = periods(ctx.today);
  const lines: string[] = [];
  const highlights: CopilotHighlight[] = [];
  let chart: Replayed["chart"] = null;
  for (const call of recipe.calls) {
    const args = { ...call.args, ...(call.period ? known[call.period] : {}) };
    const out = await runCopilotTool(ctx, call.tool, JSON.stringify(args));
    if (!out.ok) return null;
    chart = out.chart ?? chart;
    const data = out.data as { range?: { from: string; to: string }; currency?: string; rows?: Record<string, unknown>[]; total?: number; groups?: Record<string, unknown>[] };
    if (data.range) lines.push(`${data.range.from} → ${data.range.to}${data.currency ? ` (${data.currency})` : ""}`);
    if (call.tool === "ad_metrics") {
      const rows = data.rows ?? [];
      if (rows.length === 1 && rows[0]!.key === "total") {
        const r = rows[0]!;
        highlights.push({ label: "Spend", value: show(r.spend) }, { label: "Leads", value: show(r.leads) }, { label: "CPL", value: show(r.cpl) }, { label: "CTR %", value: show(r.ctrPct) });
      } else {
        for (const r of rows.slice(0, 8)) lines.push(`• ${String(r.label)}: spend ${show(r.spend)}, leads ${show(r.leads)}, CPL ${show(r.cpl)}`);
        if (rows.length === 0) lines.push("No ad results in this period.");
      }
    } else {
      highlights.push({ label: "Leads", value: show(data.total) });
      for (const g of (data.groups ?? []).slice(0, 8)) lines.push(`• ${String(g.label ?? g.key)}: ${show(g.leads ?? g.count)}`);
    }
  }
  return { answer: ["Here are the latest numbers:", ...lines].join("\n"), highlights: highlights.slice(0, 4), chart: chart ?? null, toolsUsed: [...new Set(recipe.calls.map((c) => c.tool))] };
}

export type Recalled = Replayed & { from: "memory" | "help"; memoryId?: string };

function fromHelp(role: Role, article: HelpArticle, guessed: boolean): Recalled {
  const text = allowed(role, article.needs) ? article.en : notForYou(role);
  const answer = guessed ? `I think you're asking: ${article.ask[0]}\n\n${text}` : text;
  return { answer, highlights: [], chart: null, toolsUsed: [], from: "help" };
}

/** A looser app-guide match, used only when the AI can't be asked. */
export function guessHelp(role: Role, question: string): Recalled | null {
  const article = likelyMatch(question, HELP, (h) => h.ask);
  return article ? fromHelp(role, article, true) : null;
}

/**
 * AI answers saved before the assistant became English only. They are not given again; the AI writes a new one in
 * English, which replaces them. Answers a person wrote are always given as written.
 */
const HINGLISH_WORDS = /\b(hai|hain|nahi|kya|kyunki|aur|karo|karein|kare|gaya|gayi|gaye|raha|rahi|rahe|hua|hui|hue|ka|ki|ke|mein|aap|aapke|sabse|zyada|kam|liye|wala|wale|sakte|chahiye)\b/gi;
export const writtenInHinglish = (text: string) => new Set((text.match(HINGLISH_WORDS) ?? []).map((w) => w.toLowerCase())).size >= 3;

/** The answer from memory or the built-in help, or null when only the AI can answer. */
export async function recall(ctx: CopilotContext, question: string): Promise<Recalled | null> {
  const rows = await prisma.agentMemory.findMany({
    where: { workspaceId: ctx.workspaceId, ...visibleTo(ctx.role), OR: [{ answer: { not: null } }, { recipe: { not: { equals: null as unknown as Prisma.InputJsonValue } } }] },
    orderBy: { updatedAt: "desc" },
    take: MAX_MEMORIES,
  });
  const row = bestMatch(question, rows.filter((r) => !(r.source === "AI" && r.answer && writtenInHinglish(r.answer))), (r) => [r.question]);
  if (row) {
    const found = row.answer ? { answer: row.answer, highlights: [], chart: null, toolsUsed: [] } : await replay(ctx, row.recipe as unknown as Recipe);
    if (found) {
      await prisma.agentMemory.update({ where: { id: row.id }, data: { hits: { increment: 1 }, updatedAt: row.updatedAt } });
      return { ...found, from: "memory", memoryId: row.id };
    }
  }
  const article = bestMatch(question, HELP, (h) => h.ask);
  return article ? fromHelp(ctx.role, article, false) : null;
}

/** Help close to a question, only for things this person's role can do. */
export function relatedHelp(role: Role, question: string, count: number): HelpArticle[] {
  return related(question, HELP.filter((h) => allowed(role, h.needs)), (h) => h.ask, count);
}

/** Saves a question with its answer, its recipe, or (neither) as one still waiting for an answer. */
export async function remember(ctx: CopilotContext, question: string, what: { answer?: string; recipe?: Recipe }): Promise<string | null> {
  const q = clip(question, 500);
  // Anything that looks like a phone number or email is left out of memory altogether.
  if (scrubPersonal(q) !== q || (what.answer && scrubPersonal(what.answer) !== what.answer) || questionWords(q).size < 2) return null;
  const rows = await prisma.agentMemory.findMany({ where: { workspaceId: ctx.workspaceId, audience: ctx.role }, select: { id: true, question: true }, orderBy: { updatedAt: "desc" }, take: MAX_MEMORIES });
  const same = bestMatch(q, rows, (r) => [r.question]);
  const data = { answer: what.answer ?? null, ...(what.recipe ? { recipe: what.recipe as unknown as Prisma.InputJsonValue } : {}), source: "AI", audience: ctx.role };
  if (same) {
    if (!what.answer && !what.recipe) return same.id;
    await prisma.agentMemory.update({ where: { id: same.id }, data });
    return same.id;
  }
  if (rows.length >= MAX_MEMORIES) return null;
  return (await prisma.agentMemory.create({ data: { orgId: ctx.orgId, workspaceId: ctx.workspaceId, question: q, ...data } })).id;
}

const memoryDTO = (m: { id: string; question: string; answer: string | null; recipe: Prisma.JsonValue; source: string; hits: number; updatedAt: Date }): AgentMemoryDTO => ({
  id: m.id,
  question: m.question,
  answer: m.answer,
  kind: m.answer ? "answer" : m.recipe ? "data" : "waiting",
  source: m.source === "PERSON" ? "person" : "ai",
  hits: m.hits,
  updatedAt: m.updatedAt.toISOString(),
});

export async function listMemories(workspaceId: string, role: Role): Promise<AgentMemoryDTO[]> {
  const rows = await prisma.agentMemory.findMany({ where: { workspaceId, ...visibleTo(role) }, orderBy: { updatedAt: "desc" }, take: MAX_MEMORIES });
  return rows.map(memoryDTO);
}

/** A person writes or corrects an answer; it then wins over the built-in help and the AI. */
export async function saveMemory(orgId: string, workspaceId: string, role: Role, input: { id?: string; question?: string; answer: string }): Promise<AgentMemoryDTO | null> {
  const data = { answer: input.answer.trim(), source: "PERSON" };
  if (input.id) {
    const found = await prisma.agentMemory.findFirst({ where: { id: input.id, workspaceId, ...visibleTo(role) } });
    if (!found) return null;
    return memoryDTO(await prisma.agentMemory.update({ where: { id: found.id }, data }));
  }
  return memoryDTO(await prisma.agentMemory.create({ data: { orgId, workspaceId, question: clip(input.question, 500), ...data } }));
}

export async function deleteMemory(workspaceId: string, id: string, role: Role, onlyLearned = false): Promise<boolean> {
  const { count } = await prisma.agentMemory.deleteMany({ where: { id, workspaceId, ...visibleTo(role), ...(onlyLearned ? { source: "AI" } : {}) } });
  return count > 0;
}
