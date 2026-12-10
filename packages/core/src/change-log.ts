/**
 * The client-facing change log ("What we changed" / "Humne kya badla").
 *
 *  - Entries are pulled from the activity log (budget changes, pauses, new campaigns, ad swaps, location changes —
 *    automated ones keep the automation's name) and from approvals the client approved. Each source row becomes one
 *    entry once (unique workspace + source + id), so syncing again is safe; the agency's edits are never overwritten.
 *  - The agency edits the title, writes a reason (or takes an AI suggestion grounded in the campaign's numbers before
 *    and after the change, checked like client updates: every number must be in those facts), hides entries or adds
 *    its own.
 *  - Visible entries show in the client portal and in client updates' "What we changed".
 */
import { num, prisma, Prisma, type Workspace } from "@ashniva/db";
import {
  CHANGE_LOG_ACTIONS,
  addDays,
  changeTitle,
  money,
  unknownNumbers,
  type ChangeKind,
  type ChangeLogData,
  type ChangeLogEntryDTO,
  type ChangeReasonFacts,
  type ChangeReasonSuggestionDTO,
  type ClientUpdateLanguage,
  type PortalChangeDTO,
} from "@ashniva/shared";
import { z } from "zod";
import type { AiCallResult } from "./ai-client";
import { aiBlockedReason, meteredAiCall, type AiJsonCall } from "./ai-metered";
import { audit } from "./audit";
import { dayStartIn } from "./crm-sync";
import { dayIn } from "./digest";

type Ws = Pick<Workspace, "id" | "orgId" | "name" | "currency" | "timezone">;

export class ChangeLogError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ChangeLogError";
  }
}

const SYNC_DAYS = 120;

interface AuditChange {
  from?: unknown;
  to?: unknown;
}

/** Brings the change log up to date with the activity log and approvals since `since` (default 120 days). Returns how many entries were added. */
export async function syncChangeLog(ws: Ws, opts: { since?: Date; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const since = opts.since ?? new Date(now.getTime() - SYNC_DAYS * 86_400_000);
  const [audits, approvals] = await Promise.all([
    prisma.auditLog.findMany({
      where: { workspaceId: ws.id, action: { in: Object.keys(CHANGE_LOG_ACTIONS) }, createdAt: { gte: since, lte: now } },
      orderBy: { createdAt: "asc" },
      take: 2000,
      select: { id: true, action: true, entityType: true, entityId: true, entityName: true, changes: true, createdAt: true },
    }),
    prisma.clientApproval.findMany({
      where: { workspaceId: ws.id, status: "APPROVED", decidedAt: { gte: since, lte: now } },
      select: { id: true, title: true, kind: true, decidedAt: true },
    }),
  ]);
  if (!audits.length && !approvals.length) return 0;
  const existing = new Set(
    (
      await prisma.clientChangeLogEntry.findMany({
        where: { workspaceId: ws.id, OR: [{ source: "audit", sourceId: { in: audits.map((a) => a.id) } }, { source: "approval", sourceId: { in: approvals.map((a) => a.id) } }] },
        select: { source: true, sourceId: true },
      })
    ).map((e) => `${e.source}:${e.sourceId}`),
  );
  const fresh = audits.filter((a) => !existing.has(`audit:${a.id}`));
  // Ads and ad groups name their campaign through it (reasons are computed per campaign).
  const adIds = fresh.filter((a) => a.action.startsWith("ad.") && a.entityId).map((a) => a.entityId!);
  const groupIds = fresh.filter((a) => a.action.startsWith("ad_group.") && a.entityId).map((a) => a.entityId!);
  const [ads, groups] = await Promise.all([
    adIds.length ? prisma.ad.findMany({ where: { id: { in: adIds } }, select: { id: true, campaignId: true, campaign: { select: { name: true } } } }) : [],
    groupIds.length ? prisma.adGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, campaignId: true, campaign: { select: { name: true } } } }) : [],
  ]);
  const parentOf = new Map<string, { campaignId: string; name: string }>([...ads, ...groups].map((x) => [x.id, { campaignId: x.campaignId, name: x.campaign.name }]));

  const rows: Prisma.ClientChangeLogEntryCreateManyInput[] = [];
  for (const a of fresh) {
    const changes = (a.changes ?? {}) as Record<string, AuditChange | undefined>;
    const via = typeof changes.via?.to === "string" ? changes.via.to : null;
    const parent = a.entityId ? parentOf.get(a.entityId) : undefined;
    const campaignId = a.action.startsWith("campaign.") ? a.entityId : (parent?.campaignId ?? null);
    const data: ChangeLogData & { campaignId?: string | null } = {
      action: a.action,
      entityName: parent ? parent.name : a.entityName,
      via,
      campaignId,
    };
    if (a.action === "campaign.budget_changed") {
      const daily = changes.dailyBudget;
      data.from = typeof daily?.from === "number" ? daily.from : daily?.from != null ? Number(daily.from) : null;
      data.to = typeof daily?.to === "number" ? daily.to : daily?.to != null ? Number(daily.to) : null;
      data.currency = typeof changes.currency?.to === "string" ? changes.currency.to : ws.currency;
    }
    rows.push({ orgId: ws.orgId, workspaceId: ws.id, source: "audit", sourceId: a.id, kind: CHANGE_LOG_ACTIONS[a.action]!, happenedAt: a.createdAt, day: dayIn(a.createdAt, ws.timezone), data: data as Prisma.InputJsonValue });
  }
  for (const a of approvals) {
    if (existing.has(`approval:${a.id}`) || !a.decidedAt) continue;
    const data: ChangeLogData = { action: "approval.approved", entityName: a.title, approvalKind: a.kind };
    rows.push({ orgId: ws.orgId, workspaceId: ws.id, source: "approval", sourceId: a.id, kind: "approval", happenedAt: a.decidedAt, day: dayIn(a.decidedAt, ws.timezone), data: data as Prisma.InputJsonValue });
  }
  if (!rows.length) return 0;
  const done = await prisma.clientChangeLogEntry.createMany({ data: rows, skipDuplicates: true });
  return done.count;
}

type EntryRow = Prisma.ClientChangeLogEntryGetPayload<object>;

const dataOf = (e: Pick<EntryRow, "data">) => (e.data ?? {}) as ChangeLogData & { campaignId?: string | null };

/** The title the client sees: the team's own, or the automatic one in their language. */
export const entryTitle = (e: Pick<EntryRow, "title" | "data">, lang: ClientUpdateLanguage = "en") => e.title || changeTitle(dataOf(e), lang);

export async function changeLogDTO(ws: Ws, opts: { from?: string; to?: string; includeHidden?: boolean; take?: number } = {}): Promise<ChangeLogEntryDTO[]> {
  const rows = await prisma.clientChangeLogEntry.findMany({
    where: {
      workspaceId: ws.id,
      ...(opts.includeHidden ? {} : { hidden: false }),
      ...(opts.from || opts.to ? { day: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) } } : {}),
    },
    orderBy: [{ happenedAt: "desc" }, { id: "asc" }],
    take: opts.take ?? 300,
  });
  // Who made each change: the activity log's person (automations have none).
  const auditIds = rows.filter((r) => r.source === "audit").map((r) => r.sourceId);
  const audits = auditIds.length ? await prisma.auditLog.findMany({ where: { id: { in: auditIds } }, select: { id: true, user: { select: { name: true } } } }) : [];
  const byAudit = new Map(audits.map((a) => [a.id, a.user?.name ?? null]));
  const creators = [...new Set(rows.filter((r) => r.source === "manual" && r.createdById).map((r) => r.createdById!))];
  const users = new Map((creators.length ? await prisma.user.findMany({ where: { id: { in: creators } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  return rows.map((r) => {
    const d = dataOf(r);
    const auto = changeTitle(d, "en");
    return {
      id: r.id,
      day: r.day,
      happenedAt: r.happenedAt.toISOString(),
      kind: r.kind as ChangeKind,
      title: r.title || auto,
      autoTitle: auto,
      edited: !!r.title && r.source !== "manual",
      reason: r.reason,
      reasonSource: (r.reasonSource as ChangeLogEntryDTO["reasonSource"]) ?? null,
      hidden: r.hidden,
      source: r.source as ChangeLogEntryDTO["source"],
      via: d.via ?? null,
      by: r.source === "audit" ? (byAudit.get(r.sourceId) ?? null) : r.source === "manual" && r.createdById ? (users.get(r.createdById) ?? null) : null,
    };
  });
}

/** What the client portal shows: visible entries only, newest first. */
export async function portalChanges(ws: Ws, opts: { take?: number } = {}): Promise<PortalChangeDTO[]> {
  await syncChangeLog(ws).catch((err) => console.error("[change log] sync failed", ws.id, err));
  const rows = await prisma.clientChangeLogEntry.findMany({ where: { workspaceId: ws.id, hidden: false }, orderBy: { happenedAt: "desc" }, take: opts.take ?? 100 });
  return rows.map((r) => ({ id: r.id, day: r.day, kind: r.kind as ChangeKind, title: entryTitle(r), reason: r.reason, automated: !!dataOf(r).via }));
}

/** Visible entries of a period in the client's language (client updates' "What we changed", meeting decks). */
export async function changesForPeriod(ws: Ws, period: { from: string; to: string }, lang: ClientUpdateLanguage, opts: { take?: number; sync?: boolean } = {}) {
  if (opts.sync !== false) {
    await syncChangeLog(ws, { since: dayStartIn(addDays(period.from, -1), ws.timezone) }).catch((err) => console.error("[change log] sync failed", ws.id, err));
  }
  const rows = await prisma.clientChangeLogEntry.findMany({
    where: { workspaceId: ws.id, hidden: false, day: { gte: period.from, lte: period.to } },
    orderBy: { happenedAt: "desc" },
    take: opts.take ?? 30,
  });
  return rows.map((r) => ({ day: r.day, title: entryTitle(r, lang), reason: r.reason }));
}

export async function updateChangeLogEntry(ws: Ws, entryId: string, input: { title?: string; reason?: string | null; hidden?: boolean; reasonFromAi?: boolean }, userId: string | null) {
  const entry = await prisma.clientChangeLogEntry.findFirst({ where: { id: entryId, workspaceId: ws.id } });
  if (!entry) throw new ChangeLogError(404, "That change isn't in this workspace's log.");
  const data: Prisma.ClientChangeLogEntryUpdateInput = { updatedById: userId };
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (input.title !== undefined) {
    // Writing the automatic title back clears the edit (the client then sees it in their language).
    const title = input.title === changeTitle(dataOf(entry), "en") && entry.source !== "manual" ? null : input.title;
    if (title !== entry.title) {
      data.title = title;
      changes.title = { from: entry.title, to: title };
    }
  }
  if (input.reason !== undefined) {
    const reason = input.reason?.trim() || null;
    if (reason !== entry.reason) {
      data.reason = reason;
      data.reasonSource = reason ? (input.reasonFromAi ? "AI" : entry.source === "manual" ? "MANUAL" : "EDITED") : null;
      changes.reason = { from: entry.reason, to: reason };
    }
  }
  if (input.hidden !== undefined && input.hidden !== entry.hidden) {
    data.hidden = input.hidden;
    changes.hidden = { from: entry.hidden, to: input.hidden };
  }
  if (!Object.keys(changes).length) return entry;
  const row = await prisma.clientChangeLogEntry.update({ where: { id: entry.id }, data });
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId, action: "change_log.updated", entityType: "change_log", entityId: entry.id, entityName: entryTitle(row).slice(0, 200), changes });
  return row;
}

export async function addChangeLogEntry(ws: Ws, input: { title: string; reason?: string | null; kind: ChangeKind; day?: string }, userId: string | null, now = new Date()) {
  const today = dayIn(now, ws.timezone);
  const day = input.day ?? today;
  if (day > today) throw new ChangeLogError(400, "A change can't be in the future.");
  const happenedAt = day === today ? now : new Date(dayStartIn(day, ws.timezone).getTime() + 12 * 3600_000);
  const id = `m_${crypto.randomUUID()}`;
  const row = await prisma.clientChangeLogEntry.create({
    data: { orgId: ws.orgId, workspaceId: ws.id, source: "manual", sourceId: id, kind: input.kind, happenedAt, day, title: input.title, reason: input.reason?.trim() || null, reasonSource: input.reason?.trim() ? "MANUAL" : null, createdById: userId, updatedById: userId },
  });
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId, action: "change_log.created", entityType: "change_log", entityId: row.id, entityName: input.title.slice(0, 200) });
  return row;
}

export async function deleteChangeLogEntry(ws: Ws, entryId: string, userId: string | null) {
  const entry = await prisma.clientChangeLogEntry.findFirst({ where: { id: entryId, workspaceId: ws.id } });
  if (!entry) throw new ChangeLogError(404, "That change isn't in this workspace's log.");
  // Pulled entries would come back on the next sync: hide them instead.
  if (entry.source !== "manual") throw new ChangeLogError(409, "Changes from the activity log can't be deleted. Hide it instead.");
  await prisma.clientChangeLogEntry.delete({ where: { id: entry.id } });
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId, action: "change_log.deleted", entityType: "change_log", entityId: entry.id, entityName: (entry.title ?? "").slice(0, 200) });
}

// ───────── Reason suggestions ─────────

/** Spend and results of one campaign over some days (account currency; leads where the workspace gets leads). */
async function campaignWindow(ws: Ws, campaignId: string, from: string, to: string, useLeads: boolean) {
  if (to < from) return null;
  const [rows, leads, campaign] = await Promise.all([
    prisma.metricDaily.aggregate({ where: { level: "CAMPAIGN", entityId: campaignId, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, _sum: { spend: true, conversions: true }, _count: { _all: true } }),
    useLeads ? prisma.lead.count({ where: { workspaceId: ws.id, campaignId, quality: { not: "SPAM" }, isPartial: false, createdTime: { gte: dayStartIn(from, ws.timezone), lt: dayStartIn(addDays(to, 1), ws.timezone) } } }) : Promise.resolve(0),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { adAccount: { select: { currency: true } } } }),
  ]);
  if (!rows._count._all) return null;
  const cur = campaign?.adAccount.currency ?? ws.currency;
  const spend = num(rows._sum.spend ?? 0);
  const results = useLeads ? leads : Math.round(num(rows._sum.conversions ?? 0));
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  return { days, spend: money(Math.round(spend * 100) / 100, cur), results, costPerResult: results > 0 ? money(Math.round((spend / results) * 100) / 100, cur) : null, currency: cur };
}

/** The numbers a reason may use: the change, and the campaign's 7 days before it and the days after (up to 7, through yesterday). */
export async function changeReasonFacts(ws: Ws, entry: EntryRow, now = new Date()): Promise<ChangeReasonFacts> {
  const d = dataOf(entry);
  const useLeads = !!(await prisma.lead.findFirst({ where: { workspaceId: ws.id, quality: { not: "SPAM" }, createdTime: { gte: new Date(now.getTime() - 90 * 86_400_000) } }, select: { id: true } }));
  const yesterday = addDays(dayIn(now, ws.timezone), -1);
  const before = d.campaignId ? await campaignWindow(ws, d.campaignId, addDays(entry.day, -7), addDays(entry.day, -1), useLeads) : null;
  const afterTo = addDays(entry.day, 7) < yesterday ? addDays(entry.day, 7) : yesterday;
  const after = d.campaignId ? await campaignWindow(ws, d.campaignId, addDays(entry.day, 1), afterTo, useLeads) : null;
  const strip = (w: typeof before) => (w ? { days: w.days, spend: w.spend, results: w.results, costPerResult: w.costPerResult } : null);
  return {
    change: entryTitle(entry, "en"),
    day: entry.day,
    currency: before?.currency ?? ws.currency,
    before: strip(before),
    after: strip(after),
    campaign: d.entityName ? d.entityName.replace(/\s*\([^)]*\)\s*$/, "") : null,
  };
}

const reasonSchema = z.object({ reason: z.string().max(400).describe("One short sentence for the client: why the agency made this change.") });

const REASON_SYSTEM = [
  "You write one short reason, for a business owner, for a change their digital marketing agency made to their ads.",
  "You get a JSON fact sheet: the change, and the campaign's spend and results in the 7 days before it and the days after it.",
  "Rules: one sentence, under 25 words, plain words, no jargon, no emojis. Use only the facts. Every number you write must appear in the facts exactly as written (no rounding, no k / L / lakh).",
  "Never invent results, causes or plans. If the facts don't show why, say the change was made to keep spend on what works, without numbers.",
].join(" ");

export type ChangeReasonAi = (opts: { schema: typeof reasonSchema; system: string; prompt: string; maxTokens?: number }) => Promise<AiCallResult<{ reason: string }>>;
let aiOverride: ChangeReasonAi | null = null;
/** Swaps the model call (tests); null restores the real one. */
export function setChangeReasonAi(fn: ChangeReasonAi | null) {
  aiOverride = fn;
}

/** A reason written from the facts alone (used when AI can't or its answer fails the number check). */
export function templateReason(kind: string, f: ChangeReasonFacts): string {
  const b = f.before;
  switch (kind) {
    case "budget":
      if (b && b.costPerResult) return `In the week before, it brought ${b.results} results at ${b.costPerResult} each, so we moved budget to match.`;
      return "We adjusted the budget to keep spend on what brings results.";
    case "pause":
      if (b && b.results === 0) return `It spent ${b.spend} in the week before without results, so we paused it.`;
      if (b && b.costPerResult) return `It cost ${b.costPerResult} per result in the week before, so we paused it and moved the money to better campaigns.`;
      return "We paused it to keep the budget on campaigns that bring results.";
    case "resume":
      return "We turned it back on to bring in more results.";
    case "launch":
      return "We launched it to reach more of the right people.";
    case "creative":
      return "We swapped ads to keep them fresh and keep costs down.";
    case "targeting":
      return "We changed where the ads show to cut spend on places that weren't working.";
    case "approval":
      return "You approved it, so we put it live.";
    default:
      return "We made this change to improve results.";
  }
}

/** An AI-written reason checked against the facts (template text when AI isn't available or fails). Not saved. */
export async function suggestChangeReason(ws: Ws, entryId: string, userId: string | null, now = new Date()): Promise<ChangeReasonSuggestionDTO> {
  const entry = await prisma.clientChangeLogEntry.findFirst({ where: { id: entryId, workspaceId: ws.id } });
  if (!entry) throw new ChangeLogError(404, "That change isn't in this workspace's log.");
  const facts = await changeReasonFacts(ws, entry, now);
  let fallbackReason: string | null = await aiBlockedReason(ws.orgId, !!aiOverride, now);
  if (!fallbackReason) {
    try {
      const r = await meteredAiCall({ orgId: ws.orgId, workspaceId: ws.id, userId }, "client.change_reason", aiOverride as AiJsonCall | null, {
        schema: reasonSchema,
        system: REASON_SYSTEM,
        prompt: `Fact sheet (JSON):\n${JSON.stringify(facts, null, 1)}`,
        maxTokens: 300,
      });
      const parsed = reasonSchema.safeParse(r.data);
      const reason = parsed.success ? parsed.data.reason.replace(/\s+/g, " ").trim() : "";
      const unknown = reason ? unknownNumbers(reason, facts) : [];
      if (reason && !unknown.length) return { reason, source: "AI", fallbackReason: null, facts };
      fallbackReason = `The AI text was not used because ${!reason ? "the answer was empty" : `it used numbers that aren't in the facts (${unknown.slice(0, 5).join(", ")})`}.`;
    } catch (err) {
      fallbackReason = err instanceof Error ? err.message : "The AI service failed.";
    }
  }
  return { reason: templateReason(entry.kind, facts), source: "TEMPLATE", fallbackReason, facts };
}
