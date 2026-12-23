/**
 * Client updates: a summary for an agency's client ("what happened, why, what's next") on a schedule, and real-time
 * milestone alerts, by email and WhatsApp.
 *
 *  - Numbers are computed here into a fact sheet (spend, leads, CPL, ROAS against the period before and the month's
 *    goals, best and worst campaigns, what the team changed, budget pacing). AI only writes words over it; every
 *    number in its text must be in the fact sheet, or the templated text is used instead (client-update-text.ts).
 *  - Review mode puts a scheduled summary in a queue where the agency edits and sends it; auto mode sends it.
 *  - WhatsApp goes out as a business-initiated, approved utility template (CLIENT_UPDATE_TEMPLATE) from the
 *    workspace's WhatsApp number; delivery ticks come back on the chat message (whatsapp.ts webhook).
 *  - This replaces the website's Monday client email for workspaces that send client updates by email (site-weekly.ts).
 */
import { num, prisma, Prisma, type ClientUpdate, type ClientUpdateSettings, type Organization, type Workspace } from "@ashniva/db";
import {
  CLIENT_UPDATE_TEMPLATE,
  MILESTONES_PER_DAY,
  MILESTONE_GAP_MS,
  addDays,
  callingCodeOfZone,
  clientUpdateSettingsSchema,
  money,
  multiple,
  number,
  planHasFeature,
  whatsappNumberOf,
  type BudgetPacing,
  type ClientContact,
  type ClientMilestone,
  type ClientUpdateDTO,
  type ClientUpdateFacts,
  type ClientUpdateLanguage,
  type ClientUpdateSettingsDTO,
  type ClientUpdateSettingsInput,
  type FactCampaign,
  type FactValue,
  type PlanId,
  QUALIFIED_STAGES,
} from "@ashniva/shared";
import { z } from "zod";
import type { AiCallResult } from "./ai-client";
import { aiBlockedReason, meteredAiCall, type AiJsonCall } from "./ai-metered";
import { aiAvailable } from "./ai-client";
import { audit } from "./audit";
import {
  oneLine,
  joinNarrative,
  milestoneText,
  periodLabel,
  shortLine,
  subjectFor,
  templateNarrative,
  unknownNumbers,
  updateEmailBody,
  type MilestoneData,
  type NarrativeParts,
} from "./client-update-text";
import { changesForPeriod } from "./change-log"; // Client-facing change log ("What we changed")
import { dayStartIn } from "./crm-sync";
import { dayIn, periodTotals } from "./digest";
import { isOrgLocked } from "./entitlements";
import { sendMail } from "./mailer";
import { notify } from "./notifications";
import { renderReportPdf } from "./report-pdf";
import { runReport } from "./reports";
import { sendWhatsAppMessage, whatsappAccountOf } from "./whatsapp";
import { countLeads, daysInMonth, goalProgress, goalsFor, monthActuals, monthOf } from "./workspace-goals";

/** A problem the person can fix (bad input, nothing to send to), with an HTTP status for the API. */
export class ClientUpdateError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ClientUpdateError";
  }
}

const web = () => (process.env.WEB_URL || "http://localhost:3100").replace(/\/$/, "");
const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;

// ───────── Settings ─────────

const DEFAULTS: ClientUpdateSettingsInput = {
  enabled: false,
  frequency: "weekly",
  dayOfWeek: 1,
  dayOfMonth: 1,
  hour: 9,
  minute: 0,
  language: "en",
  reviewMode: "review",
  channels: ["email"],
  contacts: [],
  whatsappAccountId: null,
  whatsappTemplate: null,
  whatsappLanguage: null,
  attachReportId: null,
  milestones: [],
};

/** The stored settings in the input shape (defaults when there are none). */
export function settingsInput(row: ClientUpdateSettings | null): ClientUpdateSettingsInput {
  if (!row) return { ...DEFAULTS };
  const parsed = clientUpdateSettingsSchema.safeParse({
    enabled: row.enabled,
    frequency: row.frequency,
    dayOfWeek: row.dayOfWeek,
    dayOfMonth: row.dayOfMonth,
    hour: row.hour,
    minute: row.minute,
    language: row.language,
    reviewMode: row.reviewMode,
    channels: row.channels,
    contacts: Array.isArray(row.contacts) ? row.contacts : [],
    whatsappAccountId: row.whatsappAccountId,
    whatsappTemplate: row.whatsappTemplate,
    whatsappLanguage: row.whatsappLanguage,
    attachReportId: row.attachReportId,
    milestones: row.milestones,
  });
  return parsed.success ? parsed.data : { ...DEFAULTS, enabled: false };
}

type Ws = Pick<Workspace, "id" | "orgId" | "name" | "currency" | "timezone">;
type OrgLite = Pick<Organization, "id" | "name" | "plan" | "trialEndsAt" | "subscriptionStatus" | "currentPeriodEnd" | "brandName" | "brandColor" | "brandLogoUrl">;

/** Contacts with WhatsApp numbers in E.164 digits (a number without a country code takes the workspace time zone's). */
export function normalizeContacts(contacts: ClientContact[], timezone: string): ClientContact[] {
  const callingCode = callingCodeOfZone(timezone);
  return contacts.map((c) => {
    if (!c.whatsapp) return c;
    const digits = whatsappNumberOf(c.whatsapp, { callingCode });
    if (!digits) throw new ClientUpdateError(400, `"${c.whatsapp}" (${c.name}) isn't a WhatsApp number. Write it with the country code, like +91 98765 43210.`);
    return { ...c, whatsapp: digits };
  });
}

/** Local weekday (0 = Sunday) of a YYYY-MM-DD day. */
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** The first scheduled time after `from` (workspace time zone). Fortnightly waits at least 13 days after the last run. */
export function nextClientUpdateAt(s: { frequency: ClientUpdateSettingsInput["frequency"]; dayOfWeek: number; dayOfMonth: number; hour: number; minute: number }, timezone: string, from: Date, lastRunAt: Date | null = null): Date {
  const after = s.frequency === "fortnightly" && lastRunAt ? new Date(Math.max(from.getTime(), lastRunAt.getTime() + 13 * 86_400_000)) : from;
  const start = dayIn(after, timezone);
  for (let i = 0; i < 70; i++) {
    const day = addDays(start, i);
    const match = s.frequency === "monthly" ? Number(day.slice(8, 10)) === s.dayOfMonth : weekdayOf(day) === s.dayOfWeek;
    if (!match) continue;
    const at = new Date(dayStartIn(day, timezone).getTime() + (s.hour * 60 + s.minute) * 60_000);
    if (at.getTime() > after.getTime()) return at;
  }
  throw new Error("No schedule time found");
}

/** The period a summary sent on local day `today` covers: the last 7 or 14 full days, or the last calendar month. */
export function updatePeriod(frequency: ClientUpdateSettingsInput["frequency"], today: string): { from: string; to: string } {
  if (frequency === "monthly") {
    const to = addDays(`${today.slice(0, 7)}-01`, -1);
    return { from: `${to.slice(0, 7)}-01`, to };
  }
  const days = frequency === "fortnightly" ? 14 : 7;
  return { from: addDays(today, -days), to: addDays(today, -1) };
}

/** The link clients get: the agency's portal, else a shared report, else a website share link. */
export async function clientUpdateLink(ws: Pick<Workspace, "id" | "orgId">, org: Pick<Organization, "plan">, attachReportId: string | null, now = new Date()): Promise<{ url: string; source: "portal" | "report" | "site" } | null> {
  if (planHasFeature(org.plan as PlanId, "white_label")) {
    const [portal, pw, domain] = await Promise.all([
      prisma.clientPortal.findUnique({ where: { orgId: ws.orgId }, select: { enabled: true } }),
      prisma.portalWorkspace.findUnique({ where: { workspaceId: ws.id }, select: { enabled: true } }),
      prisma.portalDomain.findFirst({ where: { orgId: ws.orgId, verifiedAt: { not: null } }, orderBy: { createdAt: "asc" }, select: { hostname: true } }),
    ]);
    if (portal?.enabled && pw?.enabled && domain) return { url: `https://${domain.hostname}/`, source: "portal" };
  }
  const report = attachReportId
    ? await prisma.report.findFirst({ where: { id: attachReportId, workspaceId: ws.id, shareToken: { not: null } }, select: { shareToken: true } })
    : null;
  const anyReport = report ?? (await prisma.report.findFirst({ where: { workspaceId: ws.id, shareToken: { not: null } }, orderBy: { updatedAt: "desc" }, select: { shareToken: true } }));
  if (anyReport?.shareToken) return { url: `${web()}/r/${anyReport.shareToken}`, source: "report" };
  const share = await prisma.siteShare.findFirst({
    where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], property: { workspaceId: ws.id, archivedAt: null } },
    orderBy: { createdAt: "desc" },
    select: { token: true },
  });
  if (share) return { url: `${web()}/share/${share.token}`, source: "site" };
  return null;
}

export async function clientUpdateSettingsDTO(ws: Ws, org: OrgLite): Promise<ClientUpdateSettingsDTO> {
  const [row, numbers, reports, sites] = await Promise.all([
    prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id } }),
    prisma.whatsAppAccount.findMany({ where: { workspaceId: ws.id }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { id: true, label: true, displayPhone: true, phoneNumberId: true } }),
    prisma.report.findMany({ where: { workspaceId: ws.id }, orderBy: { name: "asc" }, select: { id: true, name: true, shareToken: true }, take: 100 }),
    prisma.siteProperty.findMany({ where: { workspaceId: ws.id, archivedAt: null }, select: { weeklyEmailTo: true } }),
  ]);
  const input = settingsInput(row);
  const link = await clientUpdateLink(ws, org, input.attachReportId);
  return {
    ...input,
    nextRunAt: row?.enabled ? (row.nextRunAt?.toISOString() ?? null) : null,
    lastRunAt: row?.lastRunAt?.toISOString() ?? null,
    timezone: ws.timezone,
    link: link?.url ?? null,
    linkSource: link?.source ?? null,
    whatsappNumbers: numbers.map((n) => ({ id: n.id, label: [n.label, n.displayPhone ?? n.phoneNumberId].filter(Boolean).join(" · ") })),
    reports: reports.map((r) => ({ id: r.id, name: r.name, shared: !!r.shareToken })),
    suggestedEmails: [...new Set(sites.flatMap((s) => s.weeklyEmailTo))].slice(0, 10),
    aiAvailable: aiAvailable() && planHasFeature(org.plan as PlanId, "ai_assistant"),
    planAllowed: planHasFeature(org.plan as PlanId, "scheduled_reports"),
  };
}

export async function saveClientUpdateSettings(ws: Ws, input: ClientUpdateSettingsInput, userId: string | null, now = new Date()) {
  const contacts = normalizeContacts(input.contacts, ws.timezone);
  if (input.whatsappAccountId && !(await prisma.whatsAppAccount.findFirst({ where: { id: input.whatsappAccountId, workspaceId: ws.id }, select: { id: true } }))) {
    throw new ClientUpdateError(400, "That WhatsApp number isn't connected to this workspace.");
  }
  if (input.attachReportId && !(await prisma.report.findFirst({ where: { id: input.attachReportId, workspaceId: ws.id }, select: { id: true } }))) {
    throw new ClientUpdateError(400, "That report isn't in this workspace.");
  }
  if (input.enabled && contacts.length === 0) throw new ClientUpdateError(400, "Add at least one client contact before turning client updates on.");
  if (input.enabled && input.channels.length === 0) throw new ClientUpdateError(400, "Pick email, WhatsApp or both.");
  const existing = await prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id } });
  const data = {
    ...input,
    channels: [...new Set(input.channels)],
    milestones: [...new Set(input.milestones)],
    contacts: contacts as unknown as Prisma.InputJsonValue,
    nextRunAt: input.enabled ? nextClientUpdateAt(input, ws.timezone, now, existing?.lastRunAt ?? null) : null,
    updatedById: userId,
  };
  const row = await prisma.clientUpdateSettings.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, orgId: ws.orgId, ...data }, update: data });
  await audit({
    orgId: ws.orgId,
    workspaceId: ws.id,
    userId,
    action: "client_updates.settings_updated",
    entityType: "workspace",
    entityId: ws.id,
    entityName: ws.name,
    changes: { enabled: { from: existing?.enabled ?? false, to: input.enabled }, contacts: { from: null, to: contacts.length }, channels: { from: existing?.channels ?? null, to: input.channels } },
  });
  return row;
}

// ───────── Fact sheet ─────────

const fv = (value: number | null, previous: number | null, fmt: (v: number) => string): FactValue => ({
  value: value == null ? null : round(value, 2),
  previous: previous == null ? null : round(previous, 2),
  changePct: value != null && previous != null && previous > 0 ? round(((value - previous) / previous) * 100) : null,
  display: value == null ? "—" : fmt(value),
  previousDisplay: previous == null ? null : fmt(previous),
});

const CHANGE_ACTIONS = ["campaign.paused", "campaign.activated", "campaign.budget_changed", "campaign.created", "ad.paused", "ad.activated", "ad_group.paused", "ad_group.activated"];

/** One activity-log entry in the client's language. */
function changeText(a: { action: string; entityName: string | null; changes: unknown }, lang: ClientUpdateLanguage, currency: string): string | null {
  const name = (a.entityName ?? "").replace(/\s*\([^)]*\)\s*$/, "").slice(0, 80) || "a campaign";
  const pick = (en: string, hinglish: string, hi: string) => (lang === "hi" ? hi : lang === "hinglish" ? hinglish : en);
  switch (a.action) {
    case "campaign.paused":
      return pick(`paused ${name}`, `${name} ko pause kiya`, `${name} को रोका`);
    case "campaign.activated":
      return pick(`turned ${name} back on`, `${name} ko dobara chalu kiya`, `${name} को फिर से चालू किया`);
    case "campaign.created":
      return pick(`launched ${name}`, `${name} launch kiya`, `${name} शुरू किया`);
    case "ad.paused":
    case "ad_group.paused":
      return pick(`paused a weak ad in ${name}`, `${name} mein ek kamzor ad pause kiya`, `${name} में एक कमज़ोर विज्ञापन रोका`);
    case "ad.activated":
    case "ad_group.activated":
      return pick(`turned an ad back on in ${name}`, `${name} mein ek ad dobara chalu kiya`, `${name} में एक विज्ञापन फिर से चालू किया`);
    case "campaign.budget_changed": {
      const c = (a.changes ?? {}) as { dailyBudget?: { from?: number | null; to?: number | null }; currency?: { to?: string } };
      const cur = c.currency?.to ?? currency;
      const from = c.dailyBudget?.from;
      const to = c.dailyBudget?.to;
      if (from == null || to == null) return pick(`changed the daily budget of ${name}`, `${name} ka daily budget badla`, `${name} का दैनिक बजट बदला`);
      return pick(
        `${to > from ? "raised" : "lowered"} the daily budget of ${name} from ${money(from, cur)} to ${money(to, cur)}`,
        `${name} ka daily budget ${money(from, cur)} se ${money(to, cur)} kiya`,
        `${name} का दैनिक बजट ${money(from, cur)} से ${money(to, cur)} किया`,
      );
    }
  }
  return null;
}

const shortDate = (d: Date, timezone: string) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, day: "numeric", month: "short" }).format(d);

/** The numbers a summary of `period` is written from, all computed here. */
export async function buildClientUpdateFacts(ws: Ws, org: Pick<Organization, "name" | "brandName">, period: { from: string; to: string }, lang: ClientUpdateLanguage): Promise<ClientUpdateFacts> {
  const days = Math.round((Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000) + 1;
  const previous = { from: addDays(period.from, -days), to: addDays(period.from, -1) };
  const cur = ws.currency;
  const m = (v: number) => money(v, cur);
  const n = (v: number) => number(v, { currency: cur });
  const leadWhere = (p: { from: string; to: string }) => ({ workspaceId: ws.id, createdTime: { gte: dayStartIn(p.from, ws.timezone), lt: dayStartIn(addDays(p.to, 1), ws.timezone) }, quality: { not: "SPAM" as const }, isPartial: false });

  const [totals, leads, leadsPrev, good, goodPrev, wonValue, wonValuePrev, perCampaignLeads, auditRows, site] = await Promise.all([
    periodTotals(ws, { current: period, previous }),
    countLeads(ws, period.from, period.to),
    countLeads(ws, previous.from, previous.to),
    countLeads(ws, period.from, period.to, { status: { in: [...QUALIFIED_STAGES] } }),
    countLeads(ws, previous.from, previous.to, { status: { in: [...QUALIFIED_STAGES] } }),
    prisma.lead.aggregate({ where: { ...leadWhere(period), status: "WON" }, _sum: { value: true } }),
    prisma.lead.aggregate({ where: { ...leadWhere(previous), status: "WON" }, _sum: { value: true } }),
    prisma.lead.groupBy({ by: ["campaignId"], where: { ...leadWhere(period), campaignId: { not: null } }, _count: { _all: true } }),
    prisma.auditLog.findMany({
      where: { workspaceId: ws.id, action: { in: CHANGE_ACTIONS }, createdAt: { gte: dayStartIn(period.from, ws.timezone), lt: dayStartIn(addDays(period.to, 1), ws.timezone) } },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { action: true, entityName: true, changes: true, createdAt: true },
    }),
    prisma.siteProperty.findFirst({ where: { workspaceId: ws.id, archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } }),
  ]);

  const c = totals?.current;
  const p = totals?.previous;
  const spend = c?.spend ?? 0;
  const spendPrev = p?.spend ?? 0;
  // Sales value the platforms reported; for lead businesses without it, the value of leads marked won.
  const platformRevenue = c?.conversionValue ?? 0;
  const revenue = platformRevenue > 0 ? platformRevenue : num(wonValue._sum.value ?? 0);
  const revenuePrev = platformRevenue > 0 ? (p?.conversionValue ?? 0) : num(wonValuePrev._sum.value ?? 0);
  const cpl = leads > 0 ? spend / leads : null;
  const cplPrev = leadsPrev > 0 ? spendPrev / leadsPrev : null;
  const roas = spend > 0 && revenue > 0 ? revenue / spend : null;
  const roasPrev = spendPrev > 0 && revenuePrev > 0 ? revenuePrev / spendPrev : null;

  // Best and worst campaigns by cost per result (leads where the workspace gets leads, else platform conversions).
  const leadsBy = new Map(perCampaignLeads.map((r) => [r.campaignId!, r._count._all]));
  const camps = (totals?.campaigns ?? []).map((x) => {
    const l = leadsBy.get(x.id) ?? 0;
    const results = leads > 0 ? l : x.conversions;
    return { ...x, leads: l, results, cpr: results > 0 ? x.spend / results : null };
  });
  const meaningful = camps.filter((x) => x.spend >= spend * 0.05 && x.spend > 0);
  const top = meaningful.filter((x) => x.cpr != null).sort((a, b) => a.cpr! - b.cpr! || b.results - a.results).slice(0, 2);
  const avgCpr = leads > 0 ? cpl : c?.cpa ?? null;
  const bottom = meaningful
    .filter((x) => !top.some((t) => t.id === x.id) && (x.results === 0 || (avgCpr != null && x.cpr != null && x.cpr > avgCpr * 1.5)))
    .sort((a, b) => (a.results === 0 ? 0 : 1) - (b.results === 0 ? 0 : 1) || b.spend - a.spend)
    .slice(0, 2);
  const factCampaign = (x: (typeof camps)[number]): FactCampaign => ({
    name: x.name.slice(0, 80),
    platform: x.platform,
    spend: m(round(x.spend, 2)),
    conversions: round(x.conversions),
    leads: x.leads,
    costPerResult: x.cpr == null ? null : m(round(x.cpr, 2)),
    roas: x.roas == null || x.roas <= 0 ? null : multiple(x.roas),
  });

  // "What we changed": the curated change log (visible entries, with their reasons); the raw activity log only if it can't be read.
  const curated = await changesForPeriod(ws, period, lang, { take: 8 }).catch((err) => {
    console.error("[client updates] change log failed", ws.id, err);
    return null;
  });
  const changes = curated
    ? curated.map((c) => ({ date: shortDate(new Date(`${c.day}T12:00:00Z`), "UTC"), change: c.title, ...(c.reason ? { reason: c.reason } : {}) }))
    : auditRows.flatMap((a) => {
        const t = changeText(a, lang, cur);
        return t ? [{ date: shortDate(a.createdAt, ws.timezone), change: t }] : [];
      }).slice(0, 8);

  // Goals and pacing for the month the period ends in, as of its last day.
  const month = monthOf(period.to);
  const { goals } = await goalsFor(ws.id, month);
  const dim = daysInMonth(month);
  const elapsed = Number(period.to.slice(8, 10));
  const actuals = Object.values(goals).some((v) => v) ? await monthActuals(ws, month, period.to) : null;
  const progress = actuals ? goalProgress(goals, actuals, { month, currency: cur, daysElapsed: elapsed, daysInMonth: dim }) : null;
  let pacing: BudgetPacing | null = null;
  if (goals.spend && actuals) {
    const expected = (goals.spend * elapsed) / dim;
    const projected = elapsed > 0 ? (actuals.spend / elapsed) * dim : 0;
    pacing = {
      budget: m(goals.spend),
      spentToDate: m(round(actuals.spend, 2)),
      expectedToDate: m(round(expected, 2)),
      projected: m(round(projected, 2)),
      pct: round((actuals.spend / goals.spend) * 100),
      status: actuals.spend > expected * 1.1 ? "ahead" : actuals.spend < expected * 0.9 ? "behind" : "on_track",
    };
  }

  let website: ClientUpdateFacts["website"] = null;
  if (site) {
    const visitors = async (r: { from: string; to: string }) =>
      Number(
        (
          await prisma.$queryRaw<{ c: bigint }[]>`SELECT count(DISTINCT "visitorId") AS c FROM site_events WHERE "propertyId" = ${site.id} AND type = 'pageview' AND "createdAt" >= ${dayStartIn(r.from, ws.timezone)} AND "createdAt" < ${dayStartIn(addDays(r.to, 1), ws.timezone)}`
        )[0]?.c ?? 0,
      );
    const [v1, v0] = await Promise.all([visitors(period), visitors(previous)]);
    if (v1 > 0 || v0 > 0) website = { visitors: v1, previous: v0, changePct: v0 > 0 ? round(((v1 - v0) / v0) * 100) : null };
  }

  return {
    workspace: ws.name,
    agency: org.brandName || org.name,
    currency: cur,
    period: { from: period.from, to: period.to, days, label: periodLabel(period.from, period.to) },
    previousPeriod: previous,
    metrics: {
      spend: fv(spend, spendPrev, m),
      leads: fv(leads, leadsPrev, n),
      qualifiedLeads: fv(good, goodPrev, n),
      conversions: fv(c ? round(c.conversions) : 0, p ? round(p.conversions) : 0, n),
      revenue: fv(revenue, revenuePrev, m),
      costPerLead: fv(cpl == null ? null : round(cpl, 2), cplPrev == null ? null : round(cplPrev, 2), m),
      roas: fv(roas == null ? null : round(roas, 2), roasPrev == null ? null : round(roasPrev, 2), multiple),
    },
    goals: progress,
    pacing,
    topCampaigns: top.map(factCampaign),
    bottomCampaigns: bottom.map(factCampaign),
    changes,
    campaignsRunning: totals?.running ?? 0,
    website,
  };
}

// ───────── AI narrative ─────────

const narrativeSchema = z.object({
  happened: z.string().max(900).describe("What happened in the period: spend, leads, cost per lead, sales/ROAS and the goals, against the period before."),
  why: z.string().max(900).describe("Why it happened: only from the best and worst campaigns, the changes the team made and the comparisons given."),
  next: z.string().max(700).describe("What the agency will do next, following from the facts (e.g. moving budget from the worst campaign). No promises of results."),
});

const LANGUAGE_RULE: Record<ClientUpdateLanguage, string> = {
  en: "Write in plain English.",
  hi: "Write in Hindi in Devanagari script, with Western digits (0-9) for numbers. Common English ad words (ads, leads, ROAS, campaign names) may stay as they are.",
  hinglish: "Write in Hinglish: Hindi in Roman (Latin) script the way people text in India, mixing in common English words like ads, leads, budget, campaign.",
};

const SYSTEM = [
  "You write a short update from a digital marketing agency to its client, who is a business owner and not technical.",
  "You get a JSON fact sheet. Write three parts: what happened, why it happened, and what the agency will do next.",
  "Rules: use only facts from the sheet. Every number you write must appear in the sheet; copy money, counts, percentages and ROAS exactly as written in the 'display' fields (same digits, no rounding, no abbreviations like k, L, lakh, Cr or M).",
  "Never invent numbers, causes, campaigns or plans that the facts don't support. Do not do arithmetic to create new numbers. If something is unknown, leave it out.",
  "Each part is 1 to 3 sentences, each sentence under 30 words. Warm and professional, no jargon, no emojis, no greetings or sign-off.",
].join(" ");

export function narrativePrompt(facts: ClientUpdateFacts, lang: ClientUpdateLanguage) {
  return `${LANGUAGE_RULE[lang]}\n\nFact sheet (JSON):\n${JSON.stringify(facts, null, 1)}`;
}

export type ClientUpdateAi = (opts: { schema: typeof narrativeSchema; system: string; prompt: string; maxTokens?: number }) => Promise<AiCallResult<NarrativeParts>>;
let aiOverride: ClientUpdateAi | null = null;
/** Swaps the model call (tests); null restores the real one. */
export function setClientUpdateAi(fn: ClientUpdateAi | null) {
  aiOverride = fn;
}

const DEVANAGARI = /[ऀ-ॿ]/;

/** Why an AI answer can't be used (a number not in the facts, wrong script, empty part), or null when it can. */
export function narrativeProblem(parts: NarrativeParts, facts: ClientUpdateFacts, lang: ClientUpdateLanguage): string | null {
  const text = joinNarrative(parts);
  if (!parts.happened.trim() || !parts.why.trim() || !parts.next.trim()) return "a part was empty";
  const unknown = unknownNumbers(text, facts);
  if (unknown.length) return `it used numbers that aren't in the facts (${unknown.slice(0, 5).join(", ")})`;
  if (lang === "hi" && !DEVANAGARI.test(text)) return "it wasn't in Hindi";
  if (lang !== "hi" && DEVANAGARI.test(text)) return "it used Devanagari script";
  return null;
}

export interface WrittenUpdate {
  facts: ClientUpdateFacts;
  text: string;
  shortText: string;
  subject: string;
  source: "AI" | "TEMPLATE";
  fallbackReason: string | null;
}

/** Facts and words for one period. AI when allowed and its answer passes every check; the template otherwise. Never throws for AI problems. */
export async function writeClientUpdate(ws: Ws, org: OrgLite, period: { from: string; to: string }, lang: ClientUpdateLanguage, opts: { userId?: string | null; now?: Date } = {}): Promise<WrittenUpdate> {
  const facts = await buildClientUpdateFacts(ws, org, period, lang);
  const base = { facts, shortText: shortLine(facts, lang), subject: subjectFor(facts, lang) };
  let fallbackReason: string | null = await aiBlockedReason(org.id, !!aiOverride, opts.now ?? new Date());
  if (!fallbackReason) {
    try {
      const r = await meteredAiCall({ orgId: org.id, workspaceId: ws.id, userId: opts.userId ?? null }, "client.update", aiOverride as AiJsonCall | null, {
        schema: narrativeSchema,
        system: SYSTEM,
        prompt: narrativePrompt(facts, lang),
        maxTokens: 1500,
      });
      const parsed = narrativeSchema.safeParse(r.data);
      const parts = parsed.success ? { happened: oneLine(parsed.data.happened, 900), why: oneLine(parsed.data.why, 900), next: oneLine(parsed.data.next, 700) } : null;
      const problem = parts ? narrativeProblem(parts, facts, lang) : "the answer had the wrong shape";
      if (parts && !problem) return { ...base, text: joinNarrative(parts), source: "AI", fallbackReason: null };
      fallbackReason = `The AI text was not used because ${problem}.`;
      console.warn("[client updates] AI text rejected", ws.id, problem);
    } catch (err) {
      fallbackReason = err instanceof Error ? err.message : "The AI service failed.";
      console.warn("[client updates] AI failed, using the template", ws.id, fallbackReason);
    }
  }
  return { ...base, text: joinNarrative(templateNarrative(facts, lang)), source: "TEMPLATE", fallbackReason };
}

// ───────── Updates and delivery ─────────

/** A new summary in the given state. A new summary for review retires older ones still waiting. */
export async function createSummary(ws: Ws, org: OrgLite, settings: ClientUpdateSettingsInput, opts: { kind?: "summary" | "test"; period?: { from: string; to: string }; status: "pending_review" | "sending"; userId?: string | null; now?: Date }) {
  const now = opts.now ?? new Date();
  const period = opts.period ?? updatePeriod(settings.frequency, dayIn(now, ws.timezone));
  const written = await writeClientUpdate(ws, org, period, settings.language, { userId: opts.userId, now });
  const link = await clientUpdateLink(ws, org, settings.attachReportId, now);
  const kind = opts.kind ?? "summary";
  if (kind === "summary" && opts.status === "pending_review") {
    await prisma.clientUpdate.updateMany({ where: { workspaceId: ws.id, kind: "summary", status: "pending_review" }, data: { status: "discarded", error: "Replaced by a newer summary." } });
  }
  return prisma.clientUpdate.create({
    data: {
      orgId: ws.orgId,
      workspaceId: ws.id,
      kind,
      periodStart: period.from,
      periodEnd: period.to,
      language: settings.language,
      facts: written.facts as unknown as Prisma.InputJsonValue,
      source: written.source,
      subject: written.subject,
      text: written.text,
      shortText: written.shortText,
      link: link?.url ?? null,
      status: opts.status,
      error: written.fallbackReason,
      createdById: opts.userId ?? null,
    },
  });
}

interface Recipient {
  name: string;
  email: string | null;
  whatsapp: string | null;
}

/** The email PDF attachment: the chosen report for the update's period. Null when there is none or it fails. */
async function reportPdf(reportId: string | null, workspaceId: string, period: { from: string; to: string }) {
  if (!reportId) return null;
  const report = await prisma.report.findFirst({ where: { id: reportId, workspaceId } });
  if (!report) return null;
  try {
    const result = await runReport(report, { range: period });
    const pdf = await renderReportPdf(result);
    return { filename: `${report.name.replace(/[^\w\- ]+/g, "").trim() || "report"} ${period.from} to ${period.to}.pdf`, content: pdf };
  } catch (err) {
    console.error("[client updates] report PDF failed", reportId, err);
    return null;
  }
}

/**
 * Sends an update to its recipients (the workspace's contacts, or `to` for a test) on the settings' channels, and
 * records each delivery. Status: sent, partial (some failed) or failed. Never throws for a failed delivery.
 */
export async function deliverClientUpdate(updateId: string, opts: { userId?: string | null; to?: Recipient[] } = {}): Promise<ClientUpdate> {
  const update = await prisma.clientUpdate.findUniqueOrThrow({ where: { id: updateId } });
  const [ws, org, row, portal] = await Promise.all([
    prisma.workspace.findUniqueOrThrow({ where: { id: update.workspaceId } }),
    prisma.organization.findUniqueOrThrow({ where: { id: update.orgId } }),
    prisma.clientUpdateSettings.findUnique({ where: { workspaceId: update.workspaceId } }),
    prisma.clientPortal.findUnique({ where: { orgId: update.orgId }, select: { emailSenderName: true, appName: true } }),
  ]);
  const settings = settingsInput(row);
  const recipients: Recipient[] = opts.to ?? settings.contacts;
  const lang = (["en", "hi", "hinglish"].includes(update.language) ? update.language : "en") as ClientUpdateLanguage;
  const facts = update.kind === "milestone" ? null : (update.facts as unknown as ClientUpdateFacts);
  const agency = org.brandName || org.name;
  await prisma.clientUpdate.update({ where: { id: update.id }, data: { status: "sending" } });

  const results: { channel: string; recipient: string; contactName: string; ok: boolean; error: string | null; whatsappMessageId?: string | null }[] = [];
  const wantEmail = settings.channels.includes("email") || (opts.to != null && opts.to.some((r) => r.email));
  const wantWhatsApp = settings.channels.includes("whatsapp") || (opts.to != null && opts.to.some((r) => r.whatsapp));

  if (wantEmail && recipients.some((r) => r.email)) {
    const pdf = update.kind === "milestone" ? null : await reportPdf(settings.attachReportId, ws.id, { from: update.periodStart, to: update.periodEnd });
    for (const r of recipients) {
      if (!r.email) continue;
      try {
        await sendMail({
          to: r.email,
          subject: update.subject,
          heading: update.subject.replace(/[<>&]/g, ""),
          body: updateEmailBody({ text: update.text, facts, lang, color: org.brandColor }),
          cta: update.link ? { label: lang === "hi" ? "पूरी रिपोर्ट देखें" : lang === "hinglish" ? "Poori report dekhein" : "See the full report", url: update.link } : undefined,
          attachments: pdf ? [pdf] : undefined,
          brand: { name: portal?.appName || agency, color: org.brandColor, logoUrl: org.brandLogoUrl },
          fromName: portal?.emailSenderName || agency,
        });
        results.push({ channel: "email", recipient: r.email, contactName: r.name, ok: true, error: null });
      } catch (err) {
        results.push({ channel: "email", recipient: r.email, contactName: r.name, ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
      }
    }
  }

  if (wantWhatsApp && recipients.some((r) => r.whatsapp)) {
    const account = settings.whatsappAccountId ? await prisma.whatsAppAccount.findFirst({ where: { id: settings.whatsappAccountId, workspaceId: ws.id } }) : await whatsappAccountOf(ws.id);
    for (const r of recipients) {
      if (!r.whatsapp) continue;
      const fail = (error: string) => results.push({ channel: "whatsapp", recipient: r.whatsapp!, contactName: r.name, ok: false, error });
      if (!account) {
        fail("No WhatsApp number is connected to this workspace (Leads → Routing → WhatsApp Business numbers).");
        continue;
      }
      if (!update.link) {
        fail("There is no report link to send: turn on the client portal, share a report or share a website.");
        continue;
      }
      const sent = await sendWhatsAppMessage(
        account,
        r.whatsapp,
        {
          template: settings.whatsappTemplate || CLIENT_UPDATE_TEMPLATE.name,
          language: settings.whatsappLanguage || (lang === "hi" ? "hi" : "en"),
          params: [oneLine(r.name, 60), oneLine(agency, 60), update.shortText, update.link],
        },
        { sentById: opts.userId ?? null, auto: !opts.userId },
      );
      results.push({ channel: "whatsapp", recipient: r.whatsapp, contactName: r.name, ok: sent.ok, error: sent.error, whatsappMessageId: sent.message.id });
    }
  }

  if (results.length) {
    await prisma.clientUpdateDelivery.createMany({
      data: results.map((x) => ({ updateId: update.id, channel: x.channel, recipient: x.recipient, contactName: x.contactName, status: x.ok ? "sent" : "failed", error: x.error, whatsappMessageId: x.whatsappMessageId ?? null })),
    });
  }
  const ok = results.filter((x) => x.ok).length;
  const status = results.length === 0 ? "failed" : ok === results.length ? "sent" : ok === 0 ? "failed" : "partial";
  const error = results.length === 0 ? "No contact has an address on the chosen channels." : (results.find((x) => !x.ok)?.error ?? (update.source === "TEMPLATE" ? update.error : null));
  return prisma.clientUpdate.update({ where: { id: update.id }, data: { status, sentAt: ok ? new Date() : null, error } });
}

/** Approves a summary from the review queue (with the agency's edits) and sends it. */
export async function approveClientUpdate(ws: Ws, updateId: string, edit: { text: string; subject?: string }, userId: string) {
  const update = await prisma.clientUpdate.findFirst({ where: { id: updateId, workspaceId: ws.id } });
  if (!update) throw new ClientUpdateError(404, "Update not found.");
  // Claimed in one statement, so two people approving at once send it once.
  const claimed = await prisma.clientUpdate.updateMany({ where: { id: update.id, status: "pending_review" }, data: { status: "sending" } });
  if (claimed.count === 0) throw new ClientUpdateError(409, "This update was already sent or discarded.");
  const edited = edit.text.trim() !== update.text.trim() || (edit.subject != null && edit.subject !== update.subject);
  await prisma.clientUpdate.update({
    where: { id: update.id },
    data: { text: edit.text.trim(), subject: edit.subject ?? update.subject, source: edited ? "EDITED" : update.source, reviewedById: userId, reviewedAt: new Date() },
  });
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId, action: "client_update.approved", entityType: "client_update", entityId: update.id, entityName: update.subject, changes: { edited: { from: null, to: edited } } });
  return deliverClientUpdate(update.id, { userId });
}

export async function discardClientUpdate(ws: Ws, updateId: string, userId: string) {
  const done = await prisma.clientUpdate.updateMany({ where: { id: updateId, workspaceId: ws.id, status: "pending_review" }, data: { status: "discarded", reviewedById: userId, reviewedAt: new Date() } });
  if (done.count === 0) throw new ClientUpdateError(409, "Only an update waiting for review can be discarded.");
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId, action: "client_update.discarded", entityType: "client_update", entityId: updateId });
}

/** History rows, with WhatsApp delivery ticks read from the chat messages. */
export async function clientUpdatesDTO(workspaceId: string, opts: { take?: number } = {}): Promise<ClientUpdateDTO[]> {
  const rows = await prisma.clientUpdate.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: opts.take ?? 50, include: { deliveries: { orderBy: { createdAt: "asc" } } } });
  const waIds = rows.flatMap((r) => r.deliveries.flatMap((d) => (d.whatsappMessageId ? [d.whatsappMessageId] : [])));
  const messages = waIds.length ? await prisma.whatsAppMessage.findMany({ where: { id: { in: waIds } }, select: { id: true, status: true, error: true } }) : [];
  const byId = new Map(messages.map((x) => [x.id, x]));
  const reviewerIds = [...new Set(rows.flatMap((r) => (r.reviewedById ? [r.reviewedById] : [])))];
  const reviewers = new Map((reviewerIds.length ? await prisma.user.findMany({ where: { id: { in: reviewerIds } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  return rows.map((r) => {
    const facts = r.kind === "milestone" ? null : (r.facts as unknown as ClientUpdateFacts);
    return {
      id: r.id,
      kind: r.kind as ClientUpdateDTO["kind"],
      milestone: r.kind === "milestone" ? ((r.dedupeKey?.split(":")[0] ?? null) as ClientMilestone | null) : null,
      periodStart: r.periodStart,
      periodEnd: r.periodEnd,
      language: r.language as ClientUpdateLanguage,
      source: r.source as ClientUpdateDTO["source"],
      subject: r.subject,
      text: r.text,
      shortText: r.shortText,
      link: r.link,
      status: r.status as ClientUpdateDTO["status"],
      error: r.error,
      facts,
      unknownNumbers: facts && r.source === "EDITED" ? unknownNumbers(r.text, facts) : [],
      createdAt: r.createdAt.toISOString(),
      sentAt: r.sentAt?.toISOString() ?? null,
      reviewedBy: r.reviewedById ? (reviewers.get(r.reviewedById) ?? null) : null,
      deliveries: r.deliveries.map((d) => {
        const msg = d.whatsappMessageId ? byId.get(d.whatsappMessageId) : undefined;
        return {
          id: d.id,
          channel: d.channel as "email" | "whatsapp",
          recipient: d.recipient,
          contactName: d.contactName,
          status: msg && d.status !== "failed" ? msg.status : d.status,
          error: d.error ?? msg?.error ?? null,
          createdAt: d.createdAt.toISOString(),
        };
      }),
    };
  });
}

// ───────── Schedule ─────────

const mayRun = (org: Pick<Organization, "plan" | "trialEndsAt" | "subscriptionStatus" | "currentPeriodEnd">, now: Date) => !isOrgLocked(org, now) && planHasFeature(org.plan as PlanId, "scheduled_reports");

/** Writes the summaries that are due: into the review queue (team notified) or straight out (auto mode). */
export async function sendDueClientUpdates(now = new Date()): Promise<{ due: number; queued: number; sent: number; failed: number }> {
  const due = await prisma.clientUpdateSettings.findMany({ where: { enabled: true, nextRunAt: { lte: now }, workspace: { archivedAt: null } }, include: { workspace: { include: { org: true } } }, take: 200 });
  let queued = 0;
  let sent = 0;
  let failed = 0;
  for (const row of due) {
    const { workspace, ...s } = row;
    const { org, ...ws } = workspace;
    const settings = settingsInput(s as ClientUpdateSettings);
    // Claim this run (another worker may hold the same row) and move the schedule on before the slow work.
    const claimed = await prisma.clientUpdateSettings.updateMany({
      where: { workspaceId: ws.id, nextRunAt: row.nextRunAt },
      data: { lastRunAt: now, nextRunAt: nextClientUpdateAt(settings, ws.timezone, now, now) },
    });
    if (claimed.count === 0 || !mayRun(org, now)) continue;
    try {
      const auto = settings.reviewMode === "auto";
      const update = await createSummary(ws, org, settings, { status: auto ? "sending" : "pending_review", now });
      if (auto) {
        const done = await deliverClientUpdate(update.id);
        if (done.status === "failed") failed++;
        else sent++;
      } else {
        queued++;
        await notify({
          orgId: ws.orgId,
          workspaceId: ws.id,
          type: "client_update.review",
          title: `Client update for ${ws.name} is ready for review`,
          body: update.shortText,
          link: `/w/${ws.id}/settings/client-updates`,
          ctaLabel: "Review and send",
          roles: ["OWNER", "ADMIN", "MANAGER"],
        });
      }
    } catch (err) {
      failed++;
      console.error("[client updates] summary failed", ws.id, err);
    }
  }
  return { due: due.length, queued, sent, failed };
}

// ───────── Milestones ─────────

/** Milestone alerts go out between these local hours; outside them they wait for the morning. */
export const MILESTONE_HOURS = { from: 9, to: 21 } as const;

const localHour = (now: Date, timezone: string) => {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(now));
  } catch {
    return now.getUTCHours();
  }
};

interface FoundMilestone {
  key: string;
  data: MilestoneData;
}

/** Milestones that are true now, each with the key that makes it go out once. */
export async function findMilestones(ws: Ws, wanted: ClientMilestone[], since: Date, now: Date): Promise<FoundMilestone[]> {
  const out: FoundMilestone[] = [];
  const today = dayIn(now, ws.timezone);
  const yesterday = addDays(today, -1);
  const month = monthOf(today);
  const cur = ws.currency;
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId: ws.id }, select: { id: true } });
  const accountIds = accounts.map((a) => a.id);

  if (wanted.includes("campaign_live") && accountIds.length) {
    // A campaign that started spending in the last 3 days, after the client opted in (so connecting an account doesn't announce old campaigns).
    const active = await prisma.campaign.findMany({ where: { adAccountId: { in: accountIds }, status: "ACTIVE" }, select: { id: true, name: true, adAccount: { select: { currency: true } } } });
    const first = active.length
      ? await prisma.metricDaily.groupBy({ by: ["entityId"], where: { level: "CAMPAIGN", entityId: { in: active.map((c) => c.id) }, spend: { gt: 0 } }, _min: { date: true }, _sum: { spend: true } })
      : [];
    const sinceDay = dayIn(since, ws.timezone);
    const fresh = first.filter((r) => {
      const d = r._min.date?.toISOString().slice(0, 10);
      return d && d >= addDays(today, -3) && d >= sinceDay;
    });
    if (fresh.length) {
      const campaigns = active.filter((c) => fresh.some((f) => f.entityId === c.id));
      for (const c of campaigns) {
        const spend = num(fresh.find((f) => f.entityId === c.id)?._sum.spend ?? 0);
        out.push({ key: `campaign_live:${c.id}`, data: { type: "campaign_live", name: c.name.slice(0, 80), value: money(spend, c.adAccount.currency) } });
      }
    }
  }

  const needMonth = wanted.includes("budget_80") || wanted.includes("goal_reached");
  if (needMonth) {
    const { goals } = await goalsFor(ws.id, month);
    if (goals.spend || goals.leads || goals.revenue) {
      const a = await monthActuals(ws, month, today);
      if (wanted.includes("budget_80") && goals.spend && a.spend >= goals.spend * 0.8) {
        out.push({ key: `budget_80:${month}`, data: { type: "budget_80", pct: Math.floor((a.spend / goals.spend) * 100), value: money(round(a.spend, 2), cur), target: money(goals.spend, cur) } });
      }
      if (wanted.includes("goal_reached") && goals.leads && a.leads >= goals.leads) {
        out.push({ key: `goal_reached:leads:${month}`, data: { type: "goal_reached", name: "Leads", value: number(a.leads, { currency: cur }), target: number(goals.leads, { currency: cur }) } });
      }
      if (wanted.includes("goal_reached") && goals.revenue && a.revenue >= goals.revenue) {
        out.push({ key: `goal_reached:revenue:${month}`, data: { type: "goal_reached", name: "Revenue", value: money(round(a.revenue, 2), cur), target: money(goals.revenue, cur) } });
      }
    }
  }

  if (wanted.includes("spike")) {
    // Yesterday against the 14 days before it: at least twice the usual, and at least 5 leads.
    const before = { from: addDays(yesterday, -14), to: addDays(yesterday, -1) };
    const [y, base] = await Promise.all([countLeads(ws, yesterday, yesterday), countLeads(ws, before.from, before.to)]);
    const usual = base / 14;
    if (usual > 0 && y >= 5 && y >= usual * 2) {
      out.push({ key: `spike:leads:${yesterday}`, data: { type: "spike", kind: "leads", value: number(y, { currency: cur }), usual: number(round(usual, 1), { currency: cur, decimals: 1 }) } });
    }
    const totals = await periodTotals(ws, { current: { from: yesterday, to: yesterday }, previous: before });
    if (totals) {
      const sales = totals.current.conversionValue;
      const usualSales = totals.previous.conversionValue / 14;
      if (usualSales > 0 && sales >= usualSales * 2) {
        out.push({ key: `spike:sales:${yesterday}`, data: { type: "spike", kind: "sales", value: money(round(sales, 2), cur), usual: money(round(usualSales, 2), cur) } });
      }
    }
  }
  return out;
}

/** Sends milestone alerts the clients opted into: each event once, at most MILESTONES_PER_DAY a day, MILESTONE_GAP_MS apart, in daytime. */
export async function sendClientMilestones(now = new Date()): Promise<{ checked: number; sent: number }> {
  const rows = await prisma.clientUpdateSettings.findMany({ where: { enabled: true, milestones: { isEmpty: false }, workspace: { archivedAt: null } }, include: { workspace: { include: { org: true } } }, take: 500 });
  let checked = 0;
  let sent = 0;
  for (const row of rows) {
    const { workspace, ...s } = row;
    const { org, ...ws } = workspace;
    if (!mayRun(org, now)) continue;
    const hour = localHour(now, ws.timezone);
    if (hour < MILESTONE_HOURS.from || hour >= MILESTONE_HOURS.to) continue;
    const settings = settingsInput(s as ClientUpdateSettings);
    if (!settings.contacts.length || !settings.channels.length) continue;
    checked++;
    const recent = await prisma.clientUpdate.findMany({ where: { workspaceId: ws.id, kind: "milestone", createdAt: { gte: new Date(now.getTime() - 86_400_000) } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (recent.length >= MILESTONES_PER_DAY || (recent[0] && now.getTime() - recent[0].createdAt.getTime() < MILESTONE_GAP_MS)) continue;
    const found = await findMilestones(ws, settings.milestones, row.createdAt, now).catch((err) => {
      console.error("[client updates] milestones failed", ws.id, err);
      return [];
    });
    if (!found.length) continue;
    const taken = new Set((await prisma.clientUpdate.findMany({ where: { workspaceId: ws.id, dedupeKey: { in: found.map((f) => f.key) } }, select: { dedupeKey: true } })).map((r) => r.dedupeKey));
    const next = found.find((f) => !taken.has(f.key));
    if (!next) continue;
    const { subject, text } = milestoneText(next.data, settings.language, ws.name);
    const link = await clientUpdateLink(ws, org, settings.attachReportId, now);
    const today = dayIn(now, ws.timezone);
    let update: ClientUpdate;
    try {
      update = await prisma.clientUpdate.create({
        data: { orgId: ws.orgId, workspaceId: ws.id, kind: "milestone", dedupeKey: next.key, periodStart: today, periodEnd: today, language: settings.language, facts: next.data as unknown as Prisma.InputJsonValue, source: "TEMPLATE", subject, text, shortText: oneLine(text, 600), link: link?.url ?? null, status: "sending", createdAt: now },
      });
    } catch (err) {
      // Another worker sent the same event first (unique workspace + key).
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
    const done = await deliverClientUpdate(update.id);
    if (done.status !== "failed") sent++;
  }
  return { checked, sent };
}

/** The worker's tick: due summaries, then milestone alerts. */
export async function clientUpdatesTick(now = new Date()) {
  const summaries = await sendDueClientUpdates(now);
  const milestones = await sendClientMilestones(now);
  return { summaries, milestones };
}

/** Workspaces whose client updates go by email, so the website's Monday client email (site-weekly.ts) isn't sent twice. */
export async function clientUpdateEmailWorkspaces(workspaceIds: string[]): Promise<Set<string>> {
  if (!workspaceIds.length) return new Set();
  const rows = await prisma.clientUpdateSettings.findMany({ where: { workspaceId: { in: workspaceIds }, enabled: true, channels: { has: "email" } }, select: { workspaceId: true, contacts: true } });
  return new Set(rows.filter((r) => Array.isArray(r.contacts) && (r.contacts as { email?: string | null }[]).some((c) => c?.email)).map((r) => r.workspaceId));
}
