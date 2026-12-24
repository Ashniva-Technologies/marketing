import { FollowUpError, LeadChangeError, audit, changeLead, completeFollowUp, contactOf, setNextFollowUp, fxContext, markFirstContact, scheduleFollowUp } from "@ashniva/core";
import { prisma, num, type Lead, type LeadFollowUp, type Prisma } from "@ashniva/db";
import {
  FOLLOW_UP_FILTERS,
  type LeadFollowUpDTO,
  type RelatedLeadDTO,
  CRM_LEADS,
  LEAD_NOTE_MAX,
  LEAD_QUALITIES,
  LEAD_SORTS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  LEAD_VALUE_MAX,
  LOST_REASON_KEYS,
  OPS_STATUS_KEYS,
  PAYMENT_STATUS_KEYS,
  PLATFORMS,
  RESPONSIBLE_AREAS,
  SALES_STATUS_KEYS,
  SERVICE_STATUS_KEYS,
  type LeadHistoryEventDTO,
  type LeadDTO,
  type LeadFacet,
  type LeadSort,
  type LeadsResponse,
  isQualifiedStage,
} from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { workspaceAccounts } from "./analytics.service";

/** Mounted under /api/workspaces/:workspaceId after loadWorkspace. */
export const leadsRouter = Router({ mergeParams: true });

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Leads are personal data: one request covers at most a year, and at most this many rows. */
const MAX_RANGE_DAYS = 366;
const MAX_ROWS = 20_000;

const id = z.string().trim().min(1).max(50);
const yesNo = z.enum(["true", "false"]).optional();

const query = z.object({
  from: isoDate,
  to: isoDate,
  source: z.string().max(20).optional(),
  platform: z.enum([...PLATFORMS, CRM_LEADS]).optional(),
  campaignId: id.optional(),
  adGroupId: id.optional(),
  adId: id.optional(),
  formId: z.string().trim().min(1).max(100).optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  hasPhone: yesNo,
  hasEmail: yesNo,
  origin: z.enum(["paid", "organic"]).optional(),
  search: z.string().trim().max(100).optional(),
  /** Spam is hidden unless asked for: SPAM shows only spam, "all" everything */
  quality: z.enum([...LEAD_QUALITIES, "all"]).optional(),
  /** A member's user id, or "unassigned" */
  assignee: id.optional(),
  salesStatus: z.enum(SALES_STATUS_KEYS).optional(),
  opsStatus: z.enum(OPS_STATUS_KEYS).optional(),
  marketingClass: z.string().trim().max(30).optional(),
  lostReason: z.enum(LOST_REASON_KEYS).optional(),
  lostArea: z.enum(RESPONSIBLE_AREAS).optional(),
  serviceStatus: z.enum(SERVICE_STATUS_KEYS).optional(),
  needsLostReason: z.enum(["true"]).optional(),
  opsAlert: z.enum(["true"]).optional(),
  /** Follow-ups: overdue, due today, upcoming, or none scheduled (open leads only) */
  followUp: z.enum(FOLLOW_UP_FILTERS).optional(),
  sort: z.enum(LEAD_SORTS).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
}).refine((v) => v.from <= v.to && (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= MAX_RANGE_DAYS, {
  message: `Choose a date range of up to ${MAX_RANGE_DAYS} days.`,
  path: ["from"],
});
type LeadsQuery = z.infer<typeof query>;

/** Present = a non-blank value. */
const present = (k: "phone" | "email"): Prisma.LeadWhereInput => ({ AND: [{ [k]: { not: null } }, { NOT: { [k]: "" } }] });
const missing = (k: "phone" | "email"): Prisma.LeadWhereInput => ({ OR: [{ [k]: null }, { [k]: "" }] });

/** Every filter of the query, combined (AND). The status filter is left out with `withoutStatus`. */
function leadWhere(q: LeadsQuery, workspaceId: string, createdTime: Prisma.DateTimeFilter, opts: { withoutStatus?: boolean } = {}): Prisma.LeadWhereInput {
  const and: Prisma.LeadWhereInput[] = [];
  // A brand-new lead that no one has touched carries no sales status yet: it is a New Lead.
  if (q.salesStatus) and.push(q.salesStatus === "NEW_LEAD" ? { OR: [{ salesStatus: "NEW_LEAD" }, { salesStatus: null, status: "NEW" }] } : { salesStatus: q.salesStatus });
  if (q.opsStatus) and.push({ opsStatus: q.opsStatus });
  if (q.marketingClass) and.push({ marketingClass: q.marketingClass });
  if (q.lostReason) and.push({ lostReason: q.lostReason });
  if (q.lostArea) and.push({ lostArea: q.lostArea });
  if (q.serviceStatus) and.push({ serviceStatus: q.serviceStatus });
  if (q.needsLostReason) and.push({ lostReasonMissing: true, status: "LOST" });
  if (q.opsAlert) and.push({ opsStatus: "PROFILE_UNAVAILABLE" });
  if (q.followUp) {
    const now = new Date();
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);
    const open: Prisma.LeadWhereInput = { status: { notIn: ["WON", "LOST"] } };
    and.push(
      q.followUp === "overdue" ? { ...open, nextFollowUpAt: { lt: now } }
      : q.followUp === "today" ? { ...open, nextFollowUpAt: { gte: now, lte: endOfDay } }
      : q.followUp === "upcoming" ? { ...open, nextFollowUpAt: { gt: endOfDay } }
      : { ...open, nextFollowUpAt: null },
    );
  }
  if (q.hasPhone) and.push(q.hasPhone === "true" ? present("phone") : missing("phone"));
  if (q.hasEmail) and.push(q.hasEmail === "true" ? present("email") : missing("email"));
  if (q.search) and.push({ OR: ["name", "email", "phone", "adName", "campaignName", "formName"].map((k) => ({ [k]: { contains: q.search, mode: "insensitive" as const } })) });
  return {
    workspaceId,
    createdTime,
    // "CRM" = leads that belong to no ad platform.
    ...(q.platform ? { platform: q.platform === CRM_LEADS ? null : q.platform } : {}),
    // "unknown" is how the summary labels leads with no source.
    ...(q.source ? { source: q.source === "unknown" ? null : q.source } : {}),
    ...(q.campaignId ? { campaignId: q.campaignId } : {}),
    ...(q.adGroupId ? { adGroupId: q.adGroupId } : {}),
    ...(q.adId ? { adId: q.adId } : {}),
    ...(q.formId ? { formId: q.formId } : {}),
    ...(q.origin ? { isOrganic: q.origin === "organic" } : {}),
    ...(q.status && !opts.withoutStatus ? { status: q.status } : {}),
    ...(q.quality === "all" ? {} : q.quality ? { quality: q.quality } : { quality: { not: "SPAM" as const } }),
    ...(q.assignee ? { assignedToId: q.assignee === "unassigned" ? null : q.assignee } : {}),
    ...(and.length ? { AND: and } : {}),
  };
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function parts(date: Date, tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    fmtCache.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

/** The instant a calendar day starts in `tz`. */
export function dayStart(day: string, tz: string) {
  const guess = new Date(`${day}T00:00:00Z`);
  const p = parts(guess, tz);
  const local = new Date(`${p.day}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}:00Z`);
  return new Date(guess.getTime() - (local.getTime() - guess.getTime()));
}
export const nextDay = (day: string) => new Date(new Date(`${day}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);

async function load(req: { workspace?: { id: string }; query: unknown }) {
  const q = parse(query, req.query);
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.workspace!.id }, select: { timezone: true, currency: true } });
  const tz = ws.timezone;
  const createdTime: Prisma.DateTimeFilter = { gte: dayStart(q.from, tz), lt: dayStart(nextDay(q.to), tz) };
  const where = leadWhere(q, req.workspace!.id, createdTime);
  // Past the row cap, "oldest first" keeps the oldest rows; every other order keeps the newest.
  const leads = await prisma.lead.findMany({ where, orderBy: [{ createdTime: q.sort === "oldest" ? "asc" : "desc" }, { id: "asc" }], take: MAX_ROWS });

  // Estimated cost per lead: the ad's spend that day, shared across the leads it got that day.
  const adIds = [...new Set(leads.flatMap((l) => (l.adId ? [l.adId] : [])))];
  const accounts = await workspaceAccounts(req.workspace!.id);
  const accountIds = accounts.map((a) => a.id);
  // Spend is in each ad account's currency; costs are shown in the workspace's.
  const fx = await fxContext(ws.currency, adIds.length ? accounts : [], { from: q.from, to: q.to });
  const [spend, sameAds] = adIds.length
    ? await Promise.all([
        prisma.metricDaily.findMany({
          where: { level: "AD", entityId: { in: adIds }, adAccountId: { in: accountIds }, date: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) } },
          select: { entityId: true, adAccountId: true, date: true, spend: true },
        }),
        // Count against every lead of those ads that day, even ones this filter hides.
        prisma.lead.findMany({
          where: { workspaceId: req.workspace!.id, adId: { in: adIds }, createdTime },
          select: { adId: true, createdTime: true },
        }),
      ])
    : [[], []];
  const spendBy = new Map(spend.map((m) => [`${m.entityId}|${m.date.toISOString().slice(0, 10)}`, num(m.spend) * fx.accountFactor(m.adAccountId, m.date)]));
  const countBy = new Map<string, number>();
  for (const l of sameAds) {
    const k = `${l.adId}|${parts(l.createdTime, tz).day}`;
    countBy.set(k, (countBy.get(k) ?? 0) + 1);
  }
  const costOf = (l: Lead) => {
    if (!l.adId) return null;
    const k = `${l.adId}|${parts(l.createdTime, tz).day}`;
    const s = spendBy.get(k);
    const n = countBy.get(k);
    return s != null && n ? s / n : null;
  };
  const costs = leads.map(costOf);
  const order = sortOrder(q.sort, leads, costs);
  return { q, tz, createdTime, currency: ws.currency, fx: fx.info, leads: order.map((i) => leads[i]!), costs: order.map((i) => costs[i]!) };
}

/** Row order for a sort; `leads` arrive newest (or, for "oldest", oldest) first, which breaks ties. */
function sortOrder(sort: LeadSort, leads: Lead[], costs: (number | null)[]): number[] {
  const idx = leads.map((_, i) => i);
  if (sort === "campaign") {
    // A to Z by campaign name; leads without a campaign go last.
    const name = (i: number) => leads[i]!.campaignName?.trim().toLocaleLowerCase() || null;
    return idx.sort((a, b) => {
      const x = name(a);
      const y = name(b);
      if (x === y) return a - b;
      if (x == null) return 1;
      if (y == null) return -1;
      return x.localeCompare(y) || a - b;
    });
  }
  if (sort === "cost") {
    // Most expensive first; leads without an estimate go last.
    return idx.sort((a, b) => {
      const x = costs[a]!;
      const y = costs[b]!;
      if (x == null || y == null) return x == null && y == null ? a - b : x == null ? 1 : -1;
      return y - x || a - b;
    });
  }
  return idx;
}

/** The top facets of one dimension (ad set, ad, form): leads with an id, most leads first. */
function facets(leads: Lead[], idOf: (l: Lead) => string | null, nameOf: (l: Lead) => string | null, fallback: string, limit = 50): LeadFacet[] {
  const by = new Map<string, LeadFacet>();
  for (const l of leads) {
    const key = idOf(l);
    if (!key) continue;
    const row = by.get(key) ?? { id: key, name: nameOf(l)?.trim() || fallback, count: 0 };
    row.count++;
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
}

const blank = (v: string | null) => !v?.trim();

export const toDTO = (l: Lead, estCost: number | null, currency: string, users: Map<string, string>): LeadDTO => ({
  id: l.id,
  platform: l.platform ?? CRM_LEADS,
  source: l.source,
  name: l.name,
  email: l.email,
  phone: l.phone,
  campaignId: l.campaignId,
  campaignName: l.campaignName,
  adGroupId: l.adGroupId,
  adGroupName: l.adGroupName,
  adId: l.adId,
  adName: l.adName,
  formId: l.formId,
  formName: l.formName,
  isOrganic: l.isOrganic,
  createdTime: l.createdTime.toISOString(),
  estCost,
  currency,
  fields: l.fields as Record<string, string[]>,
  status: l.status,
  note: l.note,
  value: l.value == null ? null : num(l.value),
  score: l.score,
  predictedValue: l.predictedValue == null ? null : num(l.predictedValue),
  scoreReasons: Array.isArray(l.scoreReasons) ? (l.scoreReasons as { label: string; impact: number }[]) : [],
  scoreSource: l.scoreSource === "model" || l.scoreSource === "rules" ? l.scoreSource : null,
  statusUpdatedAt: l.statusUpdatedAt?.toISOString() ?? null,
  statusUpdatedBy: l.statusUpdatedById ? { id: l.statusUpdatedById, name: users.get(l.statusUpdatedById) ?? "Former member" } : null,
  quality: l.quality,
  qualityScore: l.qualityScore,
  qualityReasons: l.qualityReasons,
  qualityOverride: l.qualityOverride,
  verifiedPhoneAt: l.verifiedPhoneAt?.toISOString() ?? null,
  assignedTo: l.assignedToId ? { id: l.assignedToId, name: users.get(l.assignedToId) ?? "Former member" } : null,
  slaStartAt: l.slaStartAt?.toISOString() ?? null,
  firstContactedAt: l.firstContactedAt?.toISOString() ?? null,
  firstContactVia: l.firstContactVia,
  whatsappAutoReplyAt: l.whatsappAutoReplyAt?.toISOString() ?? null,
  emailAutoReplyAt: l.emailAutoReplyAt?.toISOString() ?? null,
  autoReplyError: l.autoReplyError,
  salesStatus: l.salesStatus,
  opsStatus: l.opsStatus,
  marketingClass: l.marketingClass,
  opsOutcome: l.opsOutcome,
  lostReason: l.lostReason,
  lostArea: l.lostArea,
  lostRemarks: l.lostRemarks,
  lostReasonMissing: l.lostReasonMissing,
  serviceStatus: l.serviceStatus,
  paymentStatus: l.paymentStatus,
  qualifiedAt: l.qualifiedAt?.toISOString() ?? null,
  forwardedAt: l.forwardedAt?.toISOString() ?? null,
  bookingConfirmedAt: l.bookingConfirmedAt?.toISOString() ?? null,
  deployedAt: l.deployedAt?.toISOString() ?? null,
  paidAt: l.paidAt?.toISOString() ?? null,
  cancelledAfterBookingAt: l.cancelledAfterBookingAt?.toISOString() ?? null,
  lostAt: l.lostAt?.toISOString() ?? null,
  bookingValue: l.bookingValue == null ? null : num(l.bookingValue),
  paidAmount: l.paidAmount == null ? null : num(l.paidAmount),
  refundedAmount: l.refundedAmount == null ? null : num(l.refundedAmount),
  refundPending: l.refundPending == null ? null : num(l.refundPending),
  netCollections: l.netCollections == null ? null : num(l.netCollections),
  nextFollowUpAt: l.nextFollowUpAt?.toISOString() ?? null,
  leadNo: l.leadNo,
  customerId: l.customerId,
  patientId: l.patientId,
  bookingId: l.bookingId,
  deploymentIds: l.deploymentIds,
  renewalIds: l.renewalIds,
  invoiceNos: l.invoiceNos,
  previousLeadId: l.previousLeadId,
  customerType: l.customerType,
  leadType: l.leadType,
  requirementType: l.requirementType,
  originalSource: l.originalSource,
  currentSource: l.currentSource,
  externalStatus: l.externalStatus,
});

/** Names of the people who last changed these leads' status or note. */
export async function updaters(leads: Lead[]) {
  const ids = [...new Set(leads.flatMap((l) => [l.statusUpdatedById, l.assignedToId].filter((v): v is string => !!v)))];
  if (!ids.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

/** A lead the team has judged worth following up: Qualified, or already Won. */

leadsRouter.get("/leads", async (req, res) => {
  const { q, tz, createdTime, currency, fx, leads, costs } = await load(req);

  const bySource = new Map<string, number>();
  const byPlatform = new Map<string, number>();
  const byHour = Array<number>(24).fill(0);
  const byDay = new Map<string, number>();
  const byCampaign = new Map<string, { campaignId: string | null; name: string; count: number; cost: number; qualified: number }>();
  leads.forEach((l, i) => {
    bySource.set(l.source ?? "unknown", (bySource.get(l.source ?? "unknown") ?? 0) + 1);
    byPlatform.set(l.platform ?? CRM_LEADS, (byPlatform.get(l.platform ?? CRM_LEADS) ?? 0) + 1);
    const p = parts(l.createdTime, tz);
    byHour[p.hour]!++;
    byDay.set(p.day, (byDay.get(p.day) ?? 0) + 1);
    const key = l.campaignId ?? l.campaignName ?? "unknown";
    const row = byCampaign.get(key) ?? { campaignId: l.campaignId, name: l.campaignName ?? "Unknown campaign", count: 0, cost: 0, qualified: 0 };
    row.count++;
    if (isQualifiedStage(l.status)) row.qualified++;
    row.cost += costs[i] ?? 0;
    byCampaign.set(key, row);
  });

  // Status counts ignore the status filter, so every status tab keeps its number.
  const statusRows = await prisma.lead.groupBy({ by: ["status"], where: leadWhere(q, req.workspace!.id, createdTime, { withoutStatus: true }), _count: { _all: true } });
  const statusCount = new Map(statusRows.map((r) => [r.status, r._count._all]));
  const settings = await prisma.leadSettings.findUnique({ where: { workspaceId: req.workspace!.id }, select: { statusModel: true } });
  const statusModel = settings?.statusModel === "SALES_OPS" ? ("SALES_OPS" as const) : ("SIMPLE" as const);
  // The finer counts ignore their own filter, like the stage tabs, so the chips keep their numbers.
  const [salesRows, opsRows, needsReason, opsAlerts] =
    statusModel === "SALES_OPS"
      ? await Promise.all([
          prisma.lead.groupBy({ by: ["salesStatus"], where: { ...leadWhere({ ...q, salesStatus: undefined }, req.workspace!.id, createdTime), salesStatus: { not: null } }, _count: { _all: true } }),
          prisma.lead.groupBy({ by: ["opsStatus"], where: { ...leadWhere({ ...q, opsStatus: undefined }, req.workspace!.id, createdTime), opsStatus: { not: null } }, _count: { _all: true } }),
          prisma.lead.count({ where: leadWhere({ ...q, needsLostReason: "true" }, req.workspace!.id, createdTime) }),
          prisma.lead.count({ where: leadWhere({ ...q, opsAlert: "true" }, req.workspace!.id, createdTime) }),
        ])
      : [[], [], 0, 0];
  const hiddenSpam = q.quality ? 0 : await prisma.lead.count({ where: leadWhere({ ...q, quality: "SPAM" }, req.workspace!.id, createdTime) });

  const priced = costs.filter((c): c is number => c != null);
  const qualifiedTotal = leads.filter((l) => isQualifiedStage(l.status)).length;
  const totalCost = priced.length ? priced.reduce((a, b) => a + b, 0) : null;

  // Surface "reconnect to read leads" without failing the page.
  const runs = await prisma.syncRun.findMany({
    where: { status: "SUCCESS", connection: { mode: "LIVE", ...(q.platform && q.platform !== CRM_LEADS ? { platform: q.platform } : {}), adAccounts: { some: { workspaceId: req.workspace!.id } } } },
    orderBy: { startedAt: "desc" },
    take: 5,
    select: { stats: true, connectionId: true },
  });
  const latestPerConnection = new Map<string, unknown>();
  for (const r of runs) if (!latestPerConnection.has(r.connectionId)) latestPerConnection.set(r.connectionId, r.stats);
  const leadsError = q.platform === CRM_LEADS ? null : [...latestPerConnection.values()].map((s) => (s as { leadsError?: string } | null)?.leadsError).find(Boolean) ?? null;

  const start = (q.page - 1) * q.pageSize;
  const pageRows = leads.slice(start, start + q.pageSize);
  const users = await updaters(pageRows);
  const body: LeadsResponse = {
    total: leads.length,
    page: q.page,
    pageSize: q.pageSize,
    leads: pageRows.map((l, i) => toDTO(l, costs[start + i] ?? null, currency, users)),
    summary: {
      total: leads.length,
      avgCost: priced.length ? totalCost! / priced.length : null,
      totalCost,
      currency,
      fx,
      withPhone: leads.filter((l) => !blank(l.phone)).length,
      withEmail: leads.filter((l) => !blank(l.email)).length,
      organic: leads.filter((l) => l.isOrganic).length,
      qualified: qualifiedTotal,
      costPerQualified: qualifiedTotal > 0 && totalCost != null ? totalCost / qualifiedTotal : null,
    },
    byStatus: LEAD_STATUSES.map((status) => ({ status, count: statusCount.get(status) ?? 0 })),
    statusModel,
    ...(statusModel === "SALES_OPS"
      ? {
          bySales: salesRows.flatMap((r) => (r.salesStatus ? [{ salesStatus: r.salesStatus, count: r._count._all }] : [])),
          byOps: opsRows.flatMap((r) => (r.opsStatus ? [{ opsStatus: r.opsStatus, count: r._count._all }] : [])),
          needsLostReason: needsReason,
          opsAlerts,
        }
      : {}),
    bySource: [...bySource].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
    byPlatform: [...byPlatform].map(([platform, count]) => ({ platform: platform as LeadsResponse["byPlatform"][number]["platform"], count })).sort((a, b) => b.count - a.count),
    byHour,
    byDay: [...byDay].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
    byCampaign: [...byCampaign.values()]
      .map((c) => ({ campaignId: c.campaignId, name: c.name, count: c.count, cost: c.cost || null, qualified: c.qualified, costPerQualified: c.qualified > 0 && c.cost > 0 ? c.cost / c.qualified : null }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    byAdGroup: facets(leads, (l) => l.adGroupId, (l) => l.adGroupName, "Unnamed ad set"),
    byAd: facets(leads, (l) => l.adId, (l) => l.adName, "Unnamed ad"),
    byForm: facets(leads, (l) => l.formId, (l) => l.formName, "Unnamed form"),
    leadsError,
    timezone: tz,
    hiddenSpam,
  };
  res.json(body);
});

const csvCell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  // Stop spreadsheet apps from running a lead's answer as a formula.
  // Phone numbers like +91 98765 43210 are fine and must stay intact.
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().-]+$/.test(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

leadsRouter.get("/leads/export", requirePermission("leads:export"), async (req, res) => {
  const { q, tz, currency, leads, costs } = await load(req);
  // Exports leave the app with personal data, so each one is recorded.
  await audit({
    orgId: req.org!.id,
    workspaceId: req.workspace!.id,
    userId: req.userId,
    action: "leads.exported",
    entityType: "workspace",
    entityId: req.workspace!.id,
    entityName: `${leads.length} leads · ${q.from} to ${q.to}${q.platform ? ` · ${q.platform}` : ""}`,
  });
  // Name, email and phone already have their own columns.
  const shown = new Set(["full_name", "email", "phone_number"]);
  const fieldKeys = [...new Set(leads.flatMap((l) => Object.keys(l.fields as object)))].filter((k) => !shown.has(k)).sort();
  const head = ["Date", "Time", "Name", "Email", "Phone", "Source", "Campaign", "Ad set", "Ad", "Form", `Est. cost (${currency})`, "Status", `Value (${currency})`, "Note", ...fieldKeys];
  const lines = [head.map(csvCell).join(",")];
  const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  leads.forEach((l, i) => {
    const f = l.fields as Record<string, string[]>;
    const { day } = parts(l.createdTime, tz);
    const time = timeFmt.format(l.createdTime);
    const cost = costs[i];
    const c = contactOf(f);
    lines.push(
      [
        day,
        time,
        l.name ?? c.name,
        l.email ?? c.email,
        l.phone ?? c.phone,
        l.source,
        l.campaignName,
        l.adGroupName,
        l.adName,
        l.formName,
        cost == null ? "" : cost.toFixed(2),
        LEAD_STATUS_LABELS[l.status],
        l.value == null ? "" : num(l.value).toFixed(2),
        l.note,
        ...fieldKeys.map((k) => (Object.hasOwn(f, k) ? f[k]! : []).join("; ")),
      ]
        .map(csvCell)
        .join(","),
    );
  });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send("﻿" + lines.join("\r\n"));
});

const money = (what: string) => z.number({ error: `Enter the ${what} as a number.` }).min(0, `The ${what} can't be negative.`).max(LEAD_VALUE_MAX, `That ${what} is too large.`).nullable().optional();
const updateLead = z
  .object({
    status: z.enum(LEAD_STATUSES, { error: "Choose a status." }).optional(),
    salesStatus: z.enum(SALES_STATUS_KEYS, { error: "Choose a sales status." }).optional(),
    opsStatus: z.enum(OPS_STATUS_KEYS, { error: "Choose an operation status." }).nullable().optional(),
    serviceStatus: z.enum(SERVICE_STATUS_KEYS, { error: "Choose a service status." }).nullable().optional(),
    paymentStatus: z.enum(PAYMENT_STATUS_KEYS, { error: "Choose a payment status." }).nullable().optional(),
    lostReason: z.enum(LOST_REASON_KEYS, { error: "Choose a lost reason." }).nullable().optional(),
    lostRemarks: z.string().trim().max(500).nullable().optional(),
    bookingValue: money("booking value"),
    paidAmount: money("paid amount"),
    /** Schedules a follow-up at this time; null cancels the open ones */
    followUpAt: z.coerce.date({ error: "Choose a date and time." }).nullable().optional(),
    note: z.string().trim().max(LEAD_NOTE_MAX, `Keep the note under ${LEAD_NOTE_MAX.toLocaleString("en-IN")} characters.`).nullable().optional(),
    value: z.number({ error: "Enter the value as a number." }).min(0, "The value can't be negative.").max(LEAD_VALUE_MAX, "That value is too large.").nullable().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Send a status, a note, a value or a follow-up time.", path: ["status"] });

/** Moves a lead through the follow-up workflow and/or edits its note. Analysts and clients only read. */
leadsRouter.patch("/leads/:leadId", requirePermission("leads:manage"), async (req, res) => {
  const { followUpAt, ...input } = parse(updateLead, req.body);
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id } });
  if (!lead) throw notFound("Lead");

  // People in the app must give a reason when they close a lead as lost (workspaces on the sales / operation model, or any request that names a finer status).
  const settings = await prisma.leadSettings.findUnique({ where: { workspaceId: req.workspace!.id }, select: { statusModel: true } });
  const strict = settings?.statusModel === "SALES_OPS" || input.salesStatus !== undefined || input.opsStatus !== undefined;
  // The same path as a change a CRM sync brings in: audit log, conversions, late values (lead-workflow.ts in @ashniva/core).
  let result;
  try {
    result = await changeLead(lead, input, { orgId: req.org!.id, userId: req.userId!, ip: req.ip }, { lostReason: strict ? "strict" : "flag" });
  } catch (err) {
    if (err instanceof LeadChangeError) throw new HttpError(422, err.code, err.message, { lostReason: [err.message] });
    throw err;
  }
  let { lead: saved } = result;
  const { changes } = result;
  if (followUpAt !== undefined) {
    await setNextFollowUp(saved, followUpAt, req.userId!).catch(followUpHttp);
    saved = (await prisma.lead.findUnique({ where: { id: saved.id } })) ?? saved;
  }
  const status = saved.status;
  // After the save, so a problem here can never undo or block the user's change.
  // Speed to lead: moving a lead on from New is the first contact.
  if (changes.status && status !== "NEW") await markFirstContact(saved.id, "status").catch((err) => console.error("[leads] first contact not saved", saved.id, err));
  const users = await updaters([saved]);
  // The cost estimate belongs to the list view; it is not recomputed for one lead.
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.workspace!.id }, select: { currency: true } });
  res.json(toDTO(saved, null, ws.currency, users));
});

const followUpBody = z.object({
  dueAt: z.coerce.date(),
  note: z.string().trim().max(500).nullish(),
  assignedToId: id.nullish(),
});

const toFollowUpDTO = (f: LeadFollowUp, names: Map<string, string>, now = new Date()): LeadFollowUpDTO => ({
  id: f.id,
  leadId: f.leadId,
  dueAt: f.dueAt.toISOString(),
  note: f.note,
  assignedToId: f.assignedToId,
  assignedToName: f.assignedToId ? (names.get(f.assignedToId) ?? null) : null,
  doneAt: f.doneAt?.toISOString() ?? null,
  outcome: f.outcome,
  overdue: !f.doneAt && f.dueAt < now,
});

async function followUpNames(rows: LeadFollowUp[]) {
  const ids = [...new Set(rows.map((r) => r.assignedToId).filter((v): v is string => !!v))];
  return new Map((ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
}

const followUpHttp = (err: unknown): never => {
  if (err instanceof FollowUpError) throw err.code === "not_found" ? notFound("Follow-up") : new HttpError(422, err.code, err.message);
  throw err;
};

/** The same customer's other enquiries: the same CRM customer id, or the same phone number. Newest first. */
leadsRouter.get("/leads/:leadId/related", async (req, res) => {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id } });
  if (!lead) throw notFound("Lead");
  const same: Prisma.LeadWhereInput[] = [...(lead.customerId ? [{ customerId: lead.customerId }] : []), ...(lead.phoneKey ? [{ phoneKey: lead.phoneKey }] : []), ...(lead.previousLeadId ? [{ id: lead.previousLeadId }] : []), { previousLeadId: lead.id }];
  const rows = await prisma.lead.findMany({ where: { workspaceId: lead.workspaceId, id: { not: lead.id }, OR: same }, orderBy: { createdTime: "desc" }, take: 25 });
  res.json({
    leads: rows.map((r) => ({ id: r.id, leadNo: r.leadNo, name: r.name, status: r.status, salesStatus: r.salesStatus, opsStatus: r.opsStatus, createdTime: r.createdTime.toISOString(), source: r.source, isPrevious: r.id === lead.previousLeadId }) satisfies RelatedLeadDTO),
  });
});

/** A lead's follow-ups: open ones first (soonest due), then the last few closed. */
leadsRouter.get("/leads/:leadId/follow-ups", async (req, res) => {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id }, select: { id: true } });
  if (!lead) throw notFound("Lead");
  const rows = await prisma.leadFollowUp.findMany({ where: { leadId: lead.id }, orderBy: [{ doneAt: { sort: "asc", nulls: "first" } }, { dueAt: "asc" }], take: 50 });
  const names = await followUpNames(rows);
  res.json({ followUps: rows.map((r) => toFollowUpDTO(r, names)) });
});

leadsRouter.post("/leads/:leadId/follow-ups", requirePermission("leads:manage"), async (req, res) => {
  const input = parse(followUpBody, req.body);
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id } });
  if (!lead) throw notFound("Lead");
  const row = await scheduleFollowUp(lead, { dueAt: input.dueAt, note: input.note, assignedToId: input.assignedToId, createdById: req.userId! }).catch(followUpHttp);
  res.status(201).json(toFollowUpDTO(row, await followUpNames([row])));
});

/** Done (default) or cancelled. */
leadsRouter.patch("/leads/:leadId/follow-ups/:followUpId", requirePermission("leads:manage"), async (req, res) => {
  const { outcome } = parse(z.object({ outcome: z.enum(["DONE", "CANCELLED"]).default("DONE") }), req.body ?? {});
  const row = await completeFollowUp(req.workspace!.id, String(req.params.followUpId), req.userId!, outcome).catch(followUpHttp);
  res.json(toFollowUpDTO(row, await followUpNames([row])));
});

/** The lead's status timeline, newest first: every stage, sales, operation, service, payment and lost-reason change. */
leadsRouter.get("/leads/:leadId/history", async (req, res) => {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id }, select: { id: true } });
  if (!lead) throw notFound("Lead");
  const rows = await prisma.leadStatusEvent.findMany({ where: { leadId: lead.id }, orderBy: [{ at: "desc" }, { id: "desc" }], take: 200 });
  const userIds = [...new Set(rows.filter((r) => r.actorKind === "USER" && r.actorId).map((r) => r.actorId!))];
  const users = userIds.length ? new Map((await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])) : new Map<string, string>();
  const events: LeadHistoryEventDTO[] = rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    field: r.field,
    from: r.fromValue,
    to: r.toValue,
    lostReason: r.lostReason,
    remarks: r.remarks,
    actorKind: r.actorKind,
    by: r.actorKind === "USER" ? (r.actorId ? (users.get(r.actorId) ?? "Former member") : null) : r.via,
    externalStatus: r.externalStatus,
  }));
  res.json({ events });
});
