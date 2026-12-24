/**
 * The sales / operation report for a date range: the funnel from genuine leads to paid customers, lost leads by the
 * area responsible and by reason, net bookings, how long leads take to move on, and the operations alerts.
 * Only workspaces on the SALES_OPS statuses have it (Lead ROI shows it next to the spend table).
 */
import { prisma, Prisma, type Platform } from "@ashniva/db";
import { LOST_REASONS, QUALIFIED_STAGES, RESPONSIBLE_AREA_LABELS, RESPONSIBLE_AREAS, type LeadStatusReport, type ResponsibleArea } from "@ashniva/shared";

/** Invalid, Duplicate and Spam are not genuine leads. */
export const NOT_GENUINE_CLASSES = ["Invalid", "Duplicate", "Spam"];

export interface ReportScope {
  workspaceId: string;
  createdTime: { gte: Date; lt: Date };
  /** `null` = CRM and website leads (no ad platform) */
  platform?: Platform | null;
}

const base = (s: ReportScope): Prisma.LeadWhereInput => ({
  workspaceId: s.workspaceId,
  createdTime: s.createdTime,
  quality: { not: "SPAM" },
  isPartial: false,
  ...(s.platform !== undefined ? { platform: s.platform } : {}),
});

/** Genuine = every lead except Invalid, Duplicate and Spam (sales classes; leads with no class yet count). */
export const genuineWhere = (): Prisma.LeadWhereInput => ({ OR: [{ marketingClass: null }, { marketingClass: { notIn: NOT_GENUINE_CLASSES } }] });

/** Paid = any payment received, as in the CRM's own conversion report; a part payment counts. */
export const paidWhere = (): Prisma.LeadWhereInput => ({ OR: [{ paidAt: { not: null } }, { paidAmount: { gt: 0 } }] });

export async function leadStatusReport(scope: ReportScope): Promise<LeadStatusReport> {
  const where = base(scope);
  const count = (extra: Prisma.LeadWhereInput) => prisma.lead.count({ where: { AND: [where, extra] } });
  const platformSql = scope.platform === undefined ? Prisma.empty : scope.platform === null ? Prisma.sql`AND l.platform IS NULL` : Prisma.sql`AND l.platform = ${scope.platform}::"Platform"`;

  const [leads, genuine, qualified, forwarded, booked, cancelled, deployed, paid, lost, lostNoReason, opsAlerts, byReason, times, bookingValue, bookedAsValue, paidAmount] = await Promise.all([
    count({}),
    count(genuineWhere()),
    count({ OR: [{ qualifiedAt: { not: null } }, { status: { in: [...QUALIFIED_STAGES] } }] }),
    count({ forwardedAt: { not: null } }),
    count({ bookingConfirmedAt: { not: null } }),
    count({ cancelledAfterBookingAt: { not: null } }),
    count({ deployedAt: { not: null } }),
    count(paidWhere()),
    count({ status: "LOST" }),
    count({ status: "LOST", lostReasonMissing: true }),
    count({ opsStatus: "PROFILE_UNAVAILABLE" }),
    prisma.lead.groupBy({ by: ["lostReason", "lostArea"], where: { AND: [where, { status: "LOST", marketingClass: { notIn: NOT_GENUINE_CLASSES } }] }, _count: { _all: true } }),
    prisma.$queryRaw<{ q: number | null; f: number | null; b: number | null; d: number | null; p: number | null }[]>`
      SELECT avg(extract(epoch FROM (l."qualifiedAt" - l."createdTime")) / 3600) AS q,
             avg(extract(epoch FROM (l."forwardedAt" - coalesce(l."qualifiedAt", l."createdTime"))) / 3600) AS f,
             avg(extract(epoch FROM (l."bookingConfirmedAt" - coalesce(l."forwardedAt", l."createdTime"))) / 86400) AS b,
             avg(extract(epoch FROM (l."deployedAt" - l."bookingConfirmedAt")) / 86400) AS d,
             avg(extract(epoch FROM (l."paidAt" - coalesce(l."deployedAt", l."bookingConfirmedAt"))) / 86400) AS p
      FROM leads l
      WHERE l."workspaceId" = ${scope.workspaceId} AND l."createdTime" >= ${scope.createdTime.gte} AND l."createdTime" < ${scope.createdTime.lt}
        AND l.quality <> 'SPAM' AND NOT l."isPartial" ${platformSql}`,
    prisma.lead.aggregate({ where: { AND: [where, { bookingConfirmedAt: { not: null }, cancelledAfterBookingAt: null }] }, _sum: { bookingValue: true } }),
    // A CRM feed sends the booking amount as the lead's value.
    prisma.lead.aggregate({ where: { AND: [where, { bookingConfirmedAt: { not: null }, cancelledAfterBookingAt: null, bookingValue: null }] }, _sum: { value: true } }),
    prisma.lead.aggregate({ where: { AND: [where, paidWhere()] }, _sum: { paidAmount: true } }),
  ]);

  const reasonLabel = new Map<string, string>(LOST_REASONS.map((r) => [r.key, r.label]));
  const areaTotals = new Map<ResponsibleArea, number>();
  const lostByReason = byReason
    .map((r) => {
      const area = (r.lostArea ?? "UNKNOWN") as ResponsibleArea;
      areaTotals.set(area, (areaTotals.get(area) ?? 0) + r._count._all);
      return { reason: r.lostReason, label: r.lostReason ? (reasonLabel.get(r.lostReason) ?? r.lostReason) : "No reason given", area, count: r._count._all };
    })
    .sort((a, b) => b.count - a.count);
  const lostByArea = RESPONSIBLE_AREAS.map((a) => ({ area: a, label: RESPONSIBLE_AREA_LABELS[a], count: areaTotals.get(a) ?? 0 })).filter((a) => a.count > 0).sort((a, b) => b.count - a.count);
  const t = times[0];
  const n = (v: number | null | undefined) => (v == null ? null : Math.round(Number(v) * 10) / 10);
  const num = (v: Prisma.Decimal | null) => (v == null ? 0 : Math.round(Number(v) * 100) / 100);

  return {
    funnel: { leads, genuine, qualified, forwarded, booked, netBooked: Math.max(0, booked - cancelled), cancelledAfterBooking: cancelled, deployed, paid },
    lost: { total: lost, noReason: lostNoReason },
    lostByArea,
    lostByReason,
    timeInStage: { hoursToQualify: n(t?.q), hoursToForward: n(t?.f), daysToBooking: n(t?.b), daysToDeploy: n(t?.d), daysToPaid: n(t?.p) },
    opsAlerts,
    bookingValue: Math.round((num(bookingValue._sum.bookingValue) + num(bookedAsValue._sum.value)) * 100) / 100,
    paidAmount: num(paidAmount._sum.paidAmount),
  };
}
