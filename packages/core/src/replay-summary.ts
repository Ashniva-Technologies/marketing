/**
 * Read-outs of session recordings, from what the visitor did (pages, clicks, frustrated clicks, errors,
 * form fields by name) and never from what they typed: typed text is masked by the recorder and is not
 * read here at all. One visit: what happened and where they got stuck. One page: why people leave it,
 * across recent recordings. Both are cached; when AI can't run, plain rule-based lines are used instead.
 */
import { gunzipSync } from "node:zlib";
import { prisma, type SiteReplaySummary } from "@ashniva/db";
import {
  PAGE_SUMMARY_DAYS,
  PAGE_SUMMARY_SESSIONS,
  PAGE_SUMMARY_TTL_HOURS,
  SITE_CALL_EVENTS,
  type PageLeaveFacts,
  type ReplayFacts,
  type ReplayStep,
  type ReplaySummaryDTO,
} from "@ashniva/shared";
import { z } from "zod";
import { aiBlockedReason, clip, meteredAiCall, scrubPersonal, type AiJsonCall } from "./ai-metered";

export type SummaryLanguage = "en" | "hi";

let aiOverride: AiJsonCall | null = null;
/** Swaps the model call (tests). */
export function setReplaySummaryAi(fn: AiJsonCall | null) {
  aiOverride = fn;
}

export class ReplaySummaryError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Seconds between two regenerations of the same summary. */
export const REPLAY_SUMMARY_COOLDOWN_SEC = 60;

const label = (s: unknown, max = 80) => clip(scrubPersonal(String(s ?? "")), max) || null;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
};

// ───────── rrweb: counts only ─────────

interface RrwebEvent {
  type?: number;
  timestamp?: number;
  data?: { source?: number; type?: number; href?: string };
}

/** Clicks, scrolls, inputs and idle time from the recorded events. Input events carry masked text, which is ignored. */
export function rrwebCounts(events: RrwebEvent[]) {
  let clicks = 0;
  let scrolls = 0;
  let inputs = 0;
  let first = Infinity;
  let last = 0;
  let longestIdle = 0;
  let prevActive: number | null = null;
  for (const e of events) {
    const t = typeof e.timestamp === "number" ? e.timestamp : null;
    if (t == null) continue;
    first = Math.min(first, t);
    last = Math.max(last, t);
    if (e.type !== 3 || !e.data) continue;
    const src = e.data.source;
    const active = src === 1 || src === 2 || src === 3 || src === 5 || src === 6;
    if (src === 2 && (e.data.type === 2 || e.data.type === 4 || e.data.type === 9)) clicks++;
    if (src === 3) scrolls++;
    if (src === 5) inputs++;
    if (active) {
      if (prevActive != null) longestIdle = Math.max(longestIdle, t - prevActive);
      prevActive = t;
    }
  }
  return { clicks, scrolls, inputs, first: first === Infinity ? null : first, last: last || null, longestIdleSec: Math.round(longestIdle / 1000) };
}

async function replayEvents(propertyId: string, sessionId: string): Promise<RrwebEvent[] | null> {
  const chunks = await prisma.siteReplayChunk.findMany({
    where: { propertyId, sessionId },
    orderBy: [{ firstAt: "asc" }, { createdAt: "asc" }],
    select: { data: true },
    take: 600,
  });
  if (!chunks.length) return null;
  const out: RrwebEvent[] = [];
  for (const c of chunks) {
    try {
      out.push(...(JSON.parse(gunzipSync(c.data).toString("utf8")) as RrwebEvent[]));
    } catch {
      /* a damaged chunk: skip it */
    }
  }
  return out;
}

// ───────── One visit ─────────

type EventRow = { type: string; name: string | null; path: string | null; title: string | null; createdAt: Date; props: unknown; engagedMs: number | null; scrollPct: number | null; device: string | null; channel: string | null };

const CALLS = new Set<string>(SITE_CALL_EVENTS);
const SKIP = new Set(["web_vitals", "ab_view"]);

function stepOf(e: EventRow, start: number): ReplayStep | null {
  const at = Math.max(0, Math.round((e.createdAt.getTime() - start) / 1000));
  const p = (e.props ?? {}) as Record<string, unknown>;
  if (e.type === "pageview") return { at, kind: "page", path: e.path, detail: label(e.title, 100) };
  if (e.type === "leave") {
    const secs = e.engagedMs != null ? Math.round(e.engagedMs / 1000) : null;
    return { at, kind: "leave", path: e.path, detail: [secs != null ? `${secs}s on page` : null, e.scrollPct != null ? `scrolled ${e.scrollPct}%` : null].filter(Boolean).join(", ") || null };
  }
  const n = e.name ?? "";
  if (SKIP.has(n)) return null;
  if (n === "rage_click") return { at, kind: "rage_click", path: e.path, detail: label(p.sel) };
  if (n === "dead_click") return { at, kind: "dead_click", path: e.path, detail: label(p.sel) };
  if (n === "js_error") return { at, kind: "error", path: e.path, detail: label(p.msg, 120) };
  if (n === "form_start") return { at, kind: "form_start", path: e.path, detail: label(p.form) };
  if (n === "form_field") return { at, kind: "form_field", path: e.path, detail: label(`${p.form ?? "form"} › ${p.field ?? "field"}${p.err ? " (error shown)" : ""}`) };
  if (n === "form_error") return { at, kind: "form_error", path: e.path, detail: label(`${p.form ?? "form"} › ${p.field ?? "field"}`) };
  if (n === "form_submit") return { at, kind: "form_submit", path: e.path, detail: label(p.form) };
  if (n === "whatsapp_click") return { at, kind: "whatsapp", path: e.path, detail: null };
  if (CALLS.has(n)) return { at, kind: "call", path: e.path, detail: null };
  return { at, kind: "goal", path: e.path, detail: label(n, 60) };
}

/** The facts of one recorded visit. Null when there is no recording. */
export async function collectReplayFacts(propertyId: string, sessionId: string): Promise<ReplayFacts | null> {
  const [events, rows] = await Promise.all([
    replayEvents(propertyId, sessionId),
    prisma.siteEvent.findMany({
      where: { propertyId, sessionId },
      orderBy: { createdAt: "asc" },
      take: 2000,
      select: { type: true, name: true, path: true, title: true, createdAt: true, props: true, engagedMs: true, scrollPct: true, device: true, channel: true },
    }),
  ]);
  if (!events) return null;
  const rr = rrwebCounts(events);
  const start = Math.min(rr.first ?? Infinity, rows[0]?.createdAt.getTime() ?? Infinity);
  const end = Math.max(rr.last ?? 0, rows.at(-1)?.createdAt.getTime() ?? 0);
  const steps: ReplayStep[] = [];
  for (const r of rows) {
    const s = stepOf(r, Number.isFinite(start) ? start : r.createdAt.getTime());
    if (!s) continue;
    const prev = steps.at(-1);
    if (prev && prev.kind === s.kind && prev.detail === s.detail && prev.path === s.path && s.kind !== "page") continue;
    steps.push(s);
  }
  const named = (n: string) => rows.filter((r) => r.name === n);
  const pages = rows.filter((r) => r.type === "pageview");
  const sent = named("form_submit").length > 0;
  const fields = [...new Set(named("form_field").map((r) => label(((r.props ?? {}) as Record<string, unknown>).field, 60)).filter((f): f is string => !!f))];
  const lastField = named("form_field").at(-1);
  const converted = sent || rows.some((r) => r.name != null && CALLS.has(r.name));
  const first = pages.find((r) => r.channel) ?? pages[0] ?? rows[0];
  return {
    durationSec: Number.isFinite(start) && end > start ? Math.round((end - start) / 1000) : 0,
    pages: pages.length,
    clicks: rr.clicks,
    scrolls: rr.scrolls,
    inputs: rr.inputs,
    rageClicks: named("rage_click").length,
    deadClicks: named("dead_click").length,
    errors: named("js_error").length,
    longestIdleSec: rr.longestIdleSec,
    converted,
    device: first?.device ?? null,
    channel: first?.channel ?? null,
    lastPath: pages.at(-1)?.path ?? null,
    formFields: fields.slice(0, 20),
    stoppedAtField: named("form_start").length && !sent && lastField ? label(((lastField.props ?? {}) as Record<string, unknown>).field, 60) : null,
    steps: steps.slice(0, 80),
  };
}

const dur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

export function ruleBasedReplaySummary(f: ReplayFacts, language: SummaryLanguage): { summary: string; points: string[] } {
  const hi = language === "hi";
  const where = [f.device, f.channel].filter(Boolean).join(", ");
  const summary = hi
    ? `Visitor ne ${dur(f.durationSec)} mein ${f.pages} page dekhe${where ? ` (${where})` : ""} aur ${f.clicks} click kiye; ${f.converted ? "aakhir mein form bheja ya call/WhatsApp kiya." : `bina lead diye ${f.lastPath ?? "site"} se chala gaya.`}`
    : `The visitor viewed ${f.pages} page${f.pages === 1 ? "" : "s"} in ${dur(f.durationSec)}${where ? ` (${where})` : ""} and clicked ${f.clicks} times; ${f.converted ? "they converted (sent a form or tapped call/WhatsApp)." : `they left from ${f.lastPath ?? "the site"} without converting.`}`;
  const points: string[] = [];
  const rage = f.steps.find((s) => s.kind === "rage_click");
  const dead = f.steps.find((s) => s.kind === "dead_click");
  const err = f.steps.find((s) => s.kind === "error");
  if (f.stoppedAtField) points.push(hi ? `Form shuru kiya par "${f.stoppedAtField}" field par ruk gaya.` : `Started the form but stopped at the "${f.stoppedAtField}" field.`);
  if (rage) points.push(hi ? `Gusse mein baar-baar click kiya${rage.detail ? ` (${rage.detail})` : ""} ${rage.path ?? ""} par.` : `Clicked repeatedly in frustration${rage.detail ? ` on ${rage.detail}` : ""} at ${rage.path ?? "a page"}.`);
  if (dead) points.push(hi ? `Aisi cheez par click kiya jo kuch nahi karti${dead.detail ? ` (${dead.detail})` : ""}.` : `Clicked something that does nothing${dead.detail ? ` (${dead.detail})` : ""}.`);
  if (err) points.push(hi ? `Page par error aaya: ${err.detail ?? "script error"}.` : `Hit a site error: ${err.detail ?? "a script error"}.`);
  if (f.longestIdleSec >= 30 && !f.converted) points.push(hi ? `${dur(f.longestIdleSec)} tak kuch nahi kiya, shayad confuse tha ya page slow tha.` : `Sat idle for ${dur(f.longestIdleSec)}, perhaps confused or waiting on the page.`);
  return { summary, points: points.slice(0, 4) };
}

const sessionSchema = z.object({
  summary: z.string().describe("2-3 plain sentences: who came, what they did, how it ended. Under 70 words."),
  stuckPoints: z.array(z.string()).describe("0 to 4 short lines: where and why the visitor got stuck or hesitated, each tied to a page or element. Empty if nothing went wrong."),
});

const pageSchema = z.object({
  summary: z.string().describe("2 plain sentences on how visitors behave on this page and how many leave from it."),
  reasons: z.array(z.string()).describe("2 to 5 short lines: the main reasons people leave this page, most important first, each backed by a number given."),
  fix: z.string().describe("One sentence: the single change most likely to keep more people."),
});

const LANG = (l: SummaryLanguage) =>
  l === "hi" ? "Write in Hinglish: Hindi in Roman (Latin) script the way people text in India, mixing common English words like form, page, click, button." : "Write in plain English.";

const SESSION_SYSTEM =
  "You explain a website visit to a small-business owner from a list of steps recorded in the visitor's browser: pages, clicks, frustrated (rage) clicks, clicks on things that do nothing (dead clicks), script errors, and form fields by name. You never see what anyone typed. Say what the visitor did and where they got stuck, using only the facts given; never guess personal details or invent causes. Short, concrete, no jargon, no emojis.";

const PAGE_SYSTEM =
  "You explain to a small-business owner why visitors leave one page of their website, from totals across recent recorded visits: how many left from it, time on page, scroll depth, frustrated clicks and dead clicks by element, script errors, form fields where people stopped, and devices. You never see what anyone typed. Use only the numbers given; never invent causes. Short, concrete, no jargon, no emojis.";

// ───────── Cache ─────────

export function replaySummaryDTO(row: SiteReplaySummary): ReplaySummaryDTO {
  return {
    kind: row.kind === "page" ? "page" : "session",
    key: row.key,
    language: row.language === "hi" ? "hi" : "en",
    source: row.source === "AI" ? "AI" : "RULES",
    summary: row.summary,
    points: row.points,
    facts: row.facts as unknown as ReplayFacts | PageLeaveFacts,
    generatedAt: row.generatedAt.toISOString(),
  };
}

interface Who {
  orgId: string;
  workspaceId: string;
  userId?: string | null;
}

async function write<S extends z.ZodType>(
  who: Who,
  feature: "replay.summary" | "replay.pageSummary",
  opts: { schema: S; system: string; prompt: string },
  now: Date,
): Promise<{ data: z.infer<S>; model: string; inputTokens: number; outputTokens: number } | null> {
  if (await aiBlockedReason(who.orgId, aiOverride !== null, now)) return null;
  try {
    const r = await meteredAiCall(who, feature, aiOverride, { ...opts, maxTokens: 900 });
    const parsed = opts.schema.safeParse(r.data);
    return parsed.success ? { ...r, data: parsed.data } : null;
  } catch (err) {
    console.warn("[replay summary] AI failed, using rules", err instanceof Error ? err.message : err);
    return null;
  }
}

async function save(propertyId: string, kind: "session" | "page", key: string, data: Omit<SiteReplaySummary, "id" | "propertyId" | "kind" | "key">) {
  const values = { ...data, facts: data.facts as object };
  return prisma.siteReplaySummary.upsert({
    where: { propertyId_kind_key: { propertyId, kind, key } },
    create: { propertyId, kind, key, ...values },
    update: values,
  });
}

function assertCooldown(existing: SiteReplaySummary | null, now: Date) {
  if (existing && now.getTime() - existing.generatedAt.getTime() < REPLAY_SUMMARY_COOLDOWN_SEC * 1000) {
    throw new ReplaySummaryError(429, "This summary was just written. Wait a minute before regenerating it.");
  }
}

const line = (s: string) => clip(s, 300);

/** The summary of one recording: cached, written on first ask, rewritten for a new language or on request. */
export async function replaySessionSummary(who: Who, propertyId: string, sessionId: string, opts: { language: SummaryLanguage; refresh?: boolean; now?: Date }) {
  const now = opts.now ?? new Date();
  const existing = await prisma.siteReplaySummary.findUnique({ where: { propertyId_kind_key: { propertyId, kind: "session", key: sessionId } } });
  if (existing && !opts.refresh && existing.language === opts.language) return existing;
  if (opts.refresh) assertCooldown(existing, now);
  const facts = await collectReplayFacts(propertyId, sessionId);
  if (!facts) throw new ReplaySummaryError(404, "Recording not found.");
  const prompt = `${LANG(opts.language)}\n\nThe visit (JSON; "at" is seconds from the start):\n${JSON.stringify(facts)}`;
  const ai = await write(who, "replay.summary", { schema: sessionSchema, system: SESSION_SYSTEM, prompt }, now);
  const rules = ruleBasedReplaySummary(facts, opts.language);
  const summary = ai ? line(ai.data.summary) : rules.summary;
  const points = ai ? ai.data.stuckPoints.map(line).filter(Boolean).slice(0, 4) : rules.points;
  return save(propertyId, "session", sessionId, {
    language: opts.language,
    source: ai && summary ? "AI" : "RULES",
    summary: summary || rules.summary,
    points,
    facts: facts as never,
    model: ai?.model ?? null,
    inputTokens: ai?.inputTokens ?? 0,
    outputTokens: ai?.outputTokens ?? 0,
    generatedAt: now,
    generatedById: who.userId ?? null,
  });
}

// ───────── One page, across recent recordings ─────────

const normPath = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

export async function collectPageLeaveFacts(propertyId: string, rawPath: string, now = new Date()): Promise<PageLeaveFacts> {
  const path = normPath(rawPath);
  const since = new Date(now.getTime() - PAGE_SUMMARY_DAYS * 86_400_000);
  const sessions = await prisma.$queryRaw<{ sessionId: string }[]>`
    SELECT r."sessionId" FROM site_replay_chunks r
    WHERE r."propertyId" = ${propertyId} AND r."createdAt" >= ${since}
      AND EXISTS (SELECT 1 FROM site_events e WHERE e."propertyId" = ${propertyId} AND e."sessionId" = r."sessionId" AND e.type = 'pageview' AND (e.path = ${path} OR e.path = ${`${path}/`}))
    GROUP BY r."sessionId" ORDER BY max(r."createdAt") DESC LIMIT ${PAGE_SUMMARY_SESSIONS}`;
  const ids = sessions.map((s) => s.sessionId);
  const rows = ids.length
    ? await prisma.siteEvent.findMany({
        where: { propertyId, sessionId: { in: ids } },
        orderBy: { createdAt: "asc" },
        select: { sessionId: true, type: true, name: true, path: true, props: true, engagedMs: true, scrollPct: true, device: true },
        take: 20_000,
      })
    : [];
  const bySession = new Map<string, typeof rows>();
  for (const r of rows) bySession.set(r.sessionId, [...(bySession.get(r.sessionId) ?? []), r]);

  const tally = (m: Map<string, number>, k: string | null) => {
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  };
  const rage = new Map<string, number>();
  const dead = new Map<string, number>();
  const errors = new Map<string, number>();
  const stops = new Map<string, number>();
  const devices = new Map<string, { sessions: number; leftHere: number }>();
  const secs: number[] = [];
  const scroll: number[] = [];
  let leftHere = 0;
  let converted = 0;

  for (const [, ev] of bySession) {
    const here = ev.filter((e) => e.path != null && normPath(e.path) === path);
    const props = (e: (typeof ev)[number]) => (e.props ?? {}) as Record<string, unknown>;
    const didConvert = ev.some((e) => e.name === "form_submit" || (e.name != null && CALLS.has(e.name)));
    const views = ev.filter((e) => e.type === "pageview");
    const last = views.at(-1);
    const left = !didConvert && last?.path != null && normPath(last.path) === path;
    if (didConvert) converted++;
    if (left) leftHere++;
    const device = ev.find((e) => e.device)?.device ?? "unknown";
    const d = devices.get(device) ?? { sessions: 0, leftHere: 0 };
    d.sessions++;
    if (left) d.leftHere++;
    devices.set(device, d);
    for (const e of here) {
      if (e.type === "leave") {
        if (e.engagedMs != null) secs.push(Math.round(e.engagedMs / 1000));
        if (e.scrollPct != null) scroll.push(e.scrollPct);
      }
      if (e.name === "rage_click") tally(rage, label(props(e).sel));
      if (e.name === "dead_click") tally(dead, label(props(e).sel));
      if (e.name === "js_error") tally(errors, label(props(e).msg, 120));
    }
    const sentHere = here.some((e) => e.name === "form_submit");
    const lastField = here.filter((e) => e.name === "form_field").at(-1);
    if (lastField && !sentHere) tally(stops, `${label(props(lastField).form, 60) ?? "form"}\u0000${label(props(lastField).field, 60) ?? "field"}`);
  }
  const top = (m: Map<string, number>, n = 3) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  return {
    path,
    sessions: bySession.size,
    leftHere,
    converted,
    medianSecondsOnPage: median(secs),
    medianScrollPct: median(scroll),
    rageClicks: top(rage).map(([target, count]) => ({ target, count })),
    deadClicks: top(dead).map(([target, count]) => ({ target, count })),
    errors: top(errors).map(([message, count]) => ({ message, count })),
    formStops: top(stops).map(([k, count]) => {
      const [form, field] = k.split("\u0000");
      return { form: form!, field: field!, count };
    }),
    devices: [...devices.entries()].map(([device, v]) => ({ device, ...v })).sort((a, b) => b.sessions - a.sessions).slice(0, 4),
  };
}

export function ruleBasedPageSummary(f: PageLeaveFacts, language: SummaryLanguage): { summary: string; points: string[] } {
  const hi = language === "hi";
  const share = f.sessions ? Math.round((f.leftHere / f.sessions) * 100) : 0;
  const summary = hi
    ? `Pichle ${PAGE_SUMMARY_DAYS} din ki ${f.sessions} recordings mein ${f.leftHere} log (${share}%) ${f.path} se hi chale gaye${f.medianSecondsOnPage != null ? `; aam taur par ${f.medianSecondsOnPage}s ruke` : ""}${f.medianScrollPct != null ? ` aur ${f.medianScrollPct}% tak scroll kiya` : ""}.`
    : `In ${f.sessions} recorded visits over the last ${PAGE_SUMMARY_DAYS} days, ${f.leftHere} (${share}%) left from ${f.path}${f.medianSecondsOnPage != null ? `; a typical visitor stayed ${f.medianSecondsOnPage}s` : ""}${f.medianScrollPct != null ? ` and scrolled ${f.medianScrollPct}%` : ""}.`;
  const points: string[] = [];
  const stop = f.formStops[0];
  if (stop) points.push(hi ? `${stop.count} log "${stop.form}" form mein "${stop.field}" par ruk gaye.` : `${stop.count} visitors stopped at "${stop.field}" in the "${stop.form}" form.`);
  const rage = f.rageClicks[0];
  if (rage) points.push(hi ? `${rage.count} baar gusse mein click: ${rage.target}.` : `${rage.count} frustrated clicks on ${rage.target}.`);
  const dead = f.deadClicks[0];
  if (dead) points.push(hi ? `${dead.count} click aisi cheez par jo kuch nahi karti: ${dead.target}.` : `${dead.count} clicks on something that does nothing: ${dead.target}.`);
  const err = f.errors[0];
  if (err) points.push(hi ? `${err.count} baar error: ${err.message}.` : `${err.count} script errors: ${err.message}.`);
  if (f.medianScrollPct != null && f.medianScrollPct < 40) points.push(hi ? "Zyada log page ke upar wale hisse se aage nahi badhe; zaroori baat upar rakhein." : "Most visitors never scroll past the top part; put the key message and button there.");
  if (!points.length) points.push(hi ? "Koi saaf dikkat nahi dikhi; heading aur offer ko ad ke saath milayein." : "No clear problem showed up; check that the heading and offer match the ad.");
  return { summary, points: points.slice(0, 5) };
}

/** "Why people leave" for one page: cached for a day, rewritten for a new language or on request. */
export async function pageLeaveSummary(who: Who, propertyId: string, path: string, opts: { language: SummaryLanguage; refresh?: boolean; now?: Date }) {
  const now = opts.now ?? new Date();
  const key = normPath(path);
  const existing = await prisma.siteReplaySummary.findUnique({ where: { propertyId_kind_key: { propertyId, kind: "page", key } } });
  const fresh = existing && now.getTime() - existing.generatedAt.getTime() < PAGE_SUMMARY_TTL_HOURS * 3_600_000;
  if (existing && fresh && !opts.refresh && existing.language === opts.language) return existing;
  if (opts.refresh) assertCooldown(existing, now);
  const facts = await collectPageLeaveFacts(propertyId, key, now);
  if (facts.sessions === 0) throw new ReplaySummaryError(404, "No recent recordings visited this page.");
  const prompt = `${LANG(opts.language)}\n\nTotals for the page across recent recorded visits (JSON):\n${JSON.stringify(facts)}`;
  const ai = await write(who, "replay.pageSummary", { schema: pageSchema, system: PAGE_SYSTEM, prompt }, now);
  const rules = ruleBasedPageSummary(facts, opts.language);
  const points = ai ? [...ai.data.reasons.map(line).filter(Boolean).slice(0, 5), ...(ai.data.fix ? [line(ai.data.fix)] : [])] : rules.points;
  const summary = ai ? line(ai.data.summary) : rules.summary;
  return save(propertyId, "page", key, {
    language: opts.language,
    source: ai && summary ? "AI" : "RULES",
    summary: summary || rules.summary,
    points: points.length ? points : rules.points,
    facts: facts as never,
    model: ai?.model ?? null,
    inputTokens: ai?.inputTokens ?? 0,
    outputTokens: ai?.outputTokens ?? 0,
    generatedAt: now,
    generatedById: who.userId ?? null,
  });
}
