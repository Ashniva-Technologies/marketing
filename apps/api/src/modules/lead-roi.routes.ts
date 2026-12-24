/** Lead ROI: what each campaign's spend turned into, down to won leads and the money they brought. Mounted under the workspace router. */
import { BOOKED_VALUE_ONLY, NOT_GENUINE_CLASSES, fxContext, leadStatusReport } from "@ashniva/core";
import { prisma, num } from "@ashniva/db";
import { CRM_LEADS, PLATFORMS, breakEvenRoas, leadBilling, profitAfterAds, type LeadRoiResponse, type LeadRoiRow, type Platform, isQualifiedStage } from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { workspaceAccounts } from "./analytics.service";
import { dayStart, nextDay } from "./leads.routes";

export const leadRoiRouter = Router({ mergeParams: true });

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const MAX_RANGE_DAYS = 366;
const query = z
  // `platform` limits spend, campaigns and leads to one platform; "CRM" = leads from a CRM or website (no ad spend).
  .object({ from: isoDate, to: isoDate, platform: z.enum([...PLATFORMS, CRM_LEADS]).optional() })
  .refine((v) => v.from <= v.to && (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= MAX_RANGE_DAYS, {
    message: `Choose a date range of up to ${MAX_RANGE_DAYS} days.`,
    path: ["from"],
  });

type Acc = { campaignId: string | null; name: string; platform: Platform | null; spend: number; leads: number; genuine: number; qualified: number; won: number; revenue: number; gross: number; refunded: number; booked: number; wonWithoutValue: number };
const blankAcc = (campaignId: string | null, name: string, platform: Platform | null): Acc => ({ campaignId, name, platform, spend: 0, leads: 0, genuine: 0, qualified: 0, won: 0, revenue: 0, gross: 0, refunded: 0, booked: 0, wonWithoutValue: 0 });

const div = (a: number, b: number) => (b > 0 ? a / b : null);
const cents = (n: number) => Math.round(n * 100) / 100;

/** Turns running totals into a report row. `marginPct` set = profit is worked out. */
export function roiRow(a: Acc, marginPct: number | null, basis: "all" | "genuine" = "all"): LeadRoiRow {
  const spend = cents(a.spend);
  const revenue = cents(a.revenue);
  const cost = (n: number) => (spend > 0 && n > 0 ? cents(spend / n) : null);
  return {
    campaignId: a.campaignId,
    name: a.name,
    platform: a.platform,
    spend,
    leads: a.leads,
    genuine: a.genuine,
    qualified: a.qualified,
    won: a.won,
    revenue,
    grossCollections: cents(a.gross),
    refunded: cents(a.refunded),
    bookedRevenue: cents(a.booked),
    refundRatePct: a.gross > 0 ? Math.round((a.refunded / a.gross) * 10_000) / 100 : null,
    wonWithoutValue: a.wonWithoutValue,
    // On the sales / operation statuses a lead costs what a genuine lead costs: Invalid, Duplicate and Spam are not leads worth buying.
    costPerLead: cost(basis === "genuine" ? a.genuine : a.leads),
    costPerQualified: cost(a.qualified),
    costPerWon: cost(a.won),
    roas: spend > 0 ? Math.round((revenue / spend) * 100) / 100 : null,
    profit: marginPct != null ? cents(profitAfterAds(spend, revenue, marginPct)) : null,
  };
}

/** Worst first: spend with the least return on top, then rows with no spend by lead count. */
export function worstFirst(rows: LeadRoiRow[]): LeadRoiRow[] {
  return [...rows].sort((a, b) => {
    const aSpent = a.spend > 0;
    const bSpent = b.spend > 0;
    if (aSpent !== bSpent) return aSpent ? -1 : 1;
    if (!aSpent) return b.leads - a.leads || a.name.localeCompare(b.name);
    return (a.roas ?? 0) - (b.roas ?? 0) || b.spend - a.spend || a.name.localeCompare(b.name);
  });
}

leadRoiRouter.get("/lead-roi", requirePermission("data:view"), async (req, res) => {
  const q = parse(query, req.query);
  const workspaceId = req.workspace!.id;
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true, currency: true, profitMarginPct: true } });
  const salesOps = (await prisma.leadSettings.findUnique({ where: { workspaceId }, select: { statusModel: true } }))?.statusModel === "SALES_OPS";
  const basis = salesOps ? ("genuine" as const) : ("all" as const);
  const createdTime = { gte: dayStart(q.from, ws.timezone), lt: dayStart(nextDay(q.to), ws.timezone) };
  const allAccounts = await workspaceAccounts(workspaceId);
  // CRM and website leads have no ad account, so they carry no spend.
  const accounts = q.platform ? (q.platform === CRM_LEADS ? [] : allAccounts.filter((a) => a.platform === q.platform)) : allAccounts;
  const leadPlatform = q.platform ? { platform: q.platform === CRM_LEADS ? null : q.platform } : {};
  const accountIds = accounts.map((a) => a.id);
  const fx = await fxContext(ws.currency, accounts, { from: q.from, to: q.to });

  // Spam (see lead-quality.ts) is no lead: it never counts toward cost per lead or revenue. Abandoned-form leads are left out.
  const leadWhere = { workspaceId, createdTime, ...leadPlatform, quality: { not: "SPAM" as const }, isPartial: false };
  const [leadRows, netRows, bookedRows, spendRows] = await Promise.all([
    prisma.lead.groupBy({ by: ["campaignId", "campaignName", "platform", "status", "marketingClass"], where: leadWhere, _count: { _all: true } }),
    // Revenue is what stayed after refunds, whatever became of the lead (a customer who paid and later stopped still paid).
    prisma.lead.groupBy({ by: ["campaignId", "campaignName", "platform"], where: { ...leadWhere, netCollections: { not: null } }, _sum: { netCollections: true, paidAmount: true, refundedAmount: true } }),
    // Where no CRM reports collections, the booked value of the won lead is the best there is.
    prisma.lead.groupBy({ by: ["campaignId", "campaignName", "platform"], where: { ...leadWhere, ...BOOKED_VALUE_ONLY }, _sum: { value: true } }),
    accountIds.length
      ? prisma.metricDaily.findMany({
          where: { level: "CAMPAIGN", adAccountId: { in: accountIds }, date: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) } },
          select: { entityId: true, adAccountId: true, platform: true, date: true, spend: true },
        })
      : [],
  ]);

  const byCampaign = new Map<string, Acc>();
  const names = new Map<string, string>();
  const ids = [...new Set([...spendRows.map((m) => m.entityId), ...leadRows.flatMap((l) => (l.campaignId ? [l.campaignId] : []))])];
  if (ids.length) for (const c of await prisma.campaign.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })) names.set(c.id, c.name);

  const rowFor = (campaignId: string | null, fallbackName: string | null, platform: Platform | null) => {
    const key = campaignId ?? `name:${fallbackName ?? ""}`;
    let a = byCampaign.get(key);
    if (!a) {
      a = blankAcc(campaignId, (campaignId ? names.get(campaignId) : null) ?? fallbackName ?? "No campaign", platform);
      byCampaign.set(key, a);
    }
    a.platform ??= platform;
    return a;
  };

  for (const m of spendRows) rowFor(m.entityId, null, m.platform).spend += num(m.spend) * fx.accountFactor(m.adAccountId, m.date);
  for (const l of leadRows) {
    const a = rowFor(l.campaignId, l.campaignName, l.platform);
    const n = l._count._all;
    a.leads += n;
    if (!l.marketingClass || !NOT_GENUINE_CLASSES.includes(l.marketingClass)) a.genuine += n;
    if (isQualifiedStage(l.status)) a.qualified += n;
    if (l.status === "WON") a.won += n;
  }
  for (const l of netRows) {
    const a = rowFor(l.campaignId, l.campaignName, l.platform);
    a.revenue += num(l._sum.netCollections);
    a.gross += num(l._sum.paidAmount);
    a.refunded += num(l._sum.refundedAmount);
  }
  for (const l of bookedRows) {
    const a = rowFor(l.campaignId, l.campaignName, l.platform);
    a.revenue += num(l._sum.value);
    a.booked += num(l._sum.value);
  }
  // Won leads with neither net collections nor a value yet, counted exactly (a lead valued at 0 has been valued).
  const unvalued = await prisma.lead.groupBy({ by: ["campaignId", "campaignName", "platform"], where: { ...leadWhere, ...BOOKED_VALUE_ONLY, value: null }, _count: { _all: true } });
  for (const u of unvalued) rowFor(u.campaignId, u.campaignName, u.platform).wonWithoutValue += u._count._all;

  // Payments arrive as ordinary CRM fields. A rupee amount in a workspace of another currency is not added up.
  const paid = await prisma.lead.findMany({ where: { workspaceId, createdTime, ...leadPlatform, quality: { not: "SPAM" }, isPartial: false }, select: { fields: true } });
  const received = paid.reduce((sum, l) => {
    const r = leadBilling((l.fields ?? {}) as Record<string, string[]>).received;
    return r && (!r.currency || r.currency === ws.currency) ? sum + r.amount : sum;
  }, 0);

  const margin = ws.profitMarginPct;
  const accs = [...byCampaign.values()].filter((a) => a.spend > 0 || a.leads > 0);
  const byPlatform = new Map<string, Acc>();
  const total = blankAcc(null, "All campaigns", null);
  for (const a of accs) {
    const p = byPlatform.get(a.platform ?? "CRM") ?? blankAcc(null, a.platform ?? "CRM & website", a.platform);
    for (const t of [p, total]) {
      t.spend += a.spend;
      t.leads += a.leads;
      t.genuine += a.genuine;
      t.qualified += a.qualified;
      t.won += a.won;
      t.revenue += a.revenue;
      t.gross += a.gross;
      t.refunded += a.refunded;
      t.booked += a.booked;
      t.wonWithoutValue += a.wonWithoutValue;
    }
    byPlatform.set(a.platform ?? "CRM", p);
  }

  const body: LeadRoiResponse = {
    from: q.from,
    to: q.to,
    currency: ws.currency,
    fx: fx.info,
    marginPct: margin,
    breakEvenRoas: margin != null && margin > 0 ? breakEvenRoas(margin) : null,
    totals: roiRow(total, margin, basis),
    byCampaign: worstFirst(accs.map((a) => roiRow(a, margin, basis))),
    byPlatform: worstFirst([...byPlatform.values()].map((a) => roiRow(a, margin, basis))),
    wonWithoutValue: total.wonWithoutValue,
    received: cents(received),
    revenueBasis: netRows.length ? "net" : "value",
    leadsBasis: basis,
    ...(salesOps ? { statusReport: await leadStatusReport({ workspaceId, createdTime, ...(q.platform ? { platform: q.platform === CRM_LEADS ? null : q.platform } : {}) }) } : {}),
  };
  res.json(body);
});
