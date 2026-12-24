/**
 * Moves leads that predate the status model onto it: the finer sales / operation status that matches the stored stage, the
 * classification and the milestone dates. Idempotent (only leads with no sales status are touched, so a second run changes
 * nothing) and silent: it writes columns and timeline rows directly, so no ad conversion, CRM write-back or audit entry is
 * created, and `leads.status` is never rewritten. Leads the spam check marked SPAM are left alone.
 *
 * Old LOST leads get the "Not recorded" area, not the review flag, so the "Needs lost reason" queue starts empty.
 */
import { Prisma, prisma } from "@ashniva/db";

export interface BackfillResult {
  /** Leads that would be (dry run) or were updated, by stored stage */
  byStage: Record<"NEW" | "CONTACTED" | "QUALIFIED" | "WON" | "LOST", number>;
  total: number;
}

const WHEN = (stages: string, extra = Prisma.empty) => Prisma.sql`COALESCE(
  (SELECT min(e."at") FROM "lead_status_events" e WHERE e."leadId" = l."id" AND e."stageTo"::text IN (${Prisma.raw(stages)})${extra}),
  l."statusUpdatedAt", l."createdTime")`;

export async function backfillLeadStatusModel(opts: { workspaceId?: string; dryRun?: boolean } = {}): Promise<BackfillResult> {
  const ws = opts.workspaceId ? Prisma.sql`AND l."workspaceId" = ${opts.workspaceId}` : Prisma.empty;
  const todo = Prisma.sql`l."salesStatus" IS NULL AND l."quality" <> 'SPAM' ${ws}`;
  const byStage = { NEW: 0, CONTACTED: 0, QUALIFIED: 0, WON: 0, LOST: 0 } as BackfillResult["byStage"];

  if (opts.dryRun) {
    const rows = await prisma.$queryRaw<{ status: keyof BackfillResult["byStage"]; n: bigint }[]>`SELECT l."status"::text AS status, count(*) AS n FROM "leads" l WHERE ${todo} GROUP BY 1`;
    for (const r of rows) byStage[r.status] = Number(r.n);
    return { byStage, total: Object.values(byStage).reduce((a, b) => a + b, 0) };
  }

  const event = (stage: string, field: "sales" | "ops", to: string) => Prisma.sql`
    INSERT INTO "lead_status_events" ("id", "workspaceId", "leadId", "at", "actorKind", "via", "field", "toValue", "stageTo")
    SELECT gen_random_uuid()::text, l."workspaceId", l."id", now(), 'BACKFILL', 'Status model backfill', ${field}, ${to}, ${stage}::"LeadStatus"
    FROM "leads" l WHERE ${todo} AND l."status" = ${stage}::"LeadStatus"`;

  await prisma.$transaction(
    async (tx) => {
      // The timeline rows first: they select the same leads the update below then moves on.
      for (const [stage, sales] of [["NEW", "NEW_LEAD"], ["CONTACTED", "CONTACTED"], ["QUALIFIED", "QUALIFIED_LEAD"], ["WON", "FORWARDED_TO_OPS"], ["LOST", "CLOSED_LOST"]] as const) {
        await tx.$executeRaw(event(stage, "sales", sales));
      }
      await tx.$executeRaw(event("WON", "ops", "BOOKING_CONFIRMED"));

      byStage.NEW = await tx.$executeRaw`UPDATE "leads" l SET "salesStatus" = 'NEW_LEAD', "marketingClass" = 'New' WHERE ${todo} AND l."status" = 'NEW'`;
      byStage.CONTACTED = await tx.$executeRaw`UPDATE "leads" l SET "salesStatus" = 'CONTACTED', "marketingClass" = 'Contacted' WHERE ${todo} AND l."status" = 'CONTACTED'`;
      byStage.QUALIFIED = await tx.$executeRaw`UPDATE "leads" l SET "salesStatus" = 'QUALIFIED_LEAD', "marketingClass" = 'Qualified',
        "qualifiedAt" = COALESCE(l."qualifiedAt", ${WHEN("'QUALIFIED'", Prisma.sql` AND e."actorKind" <> 'BACKFILL'`)}) WHERE ${todo} AND l."status" = 'QUALIFIED'`;
      // Won becomes Booking Confirmed. The date is the first time it was Won, else the sent "-WON" conversion, else the last status change.
      byStage.WON = await tx.$executeRaw`UPDATE "leads" l SET "salesStatus" = 'FORWARDED_TO_OPS', "opsStatus" = 'BOOKING_CONFIRMED', "marketingClass" = 'Won', "opsOutcome" = 'Won',
        "bookingConfirmedAt" = COALESCE(l."bookingConfirmedAt", (SELECT min(e."at") FROM "lead_status_events" e WHERE e."leadId" = l."id" AND e."stageTo" = 'WON' AND e."actorKind" <> 'BACKFILL'),
          (SELECT min(c."createdAt") FROM "conversion_events" c WHERE c."leadId" = l."id" AND c."stage" = 'WON' AND NOT c."predicted"), l."statusUpdatedAt", l."createdTime"),
        "qualifiedAt" = COALESCE(l."qualifiedAt", ${WHEN("'QUALIFIED', 'WON'", Prisma.sql` AND e."actorKind" <> 'BACKFILL'`)}),
        "forwardedAt" = COALESCE(l."forwardedAt", ${WHEN("'QUALIFIED', 'WON'", Prisma.sql` AND e."actorKind" <> 'BACKFILL'`)})
        WHERE ${todo} AND l."status" = 'WON'`;
      byStage.LOST = await tx.$executeRaw`UPDATE "leads" l SET "salesStatus" = 'CLOSED_LOST', "marketingClass" = 'Lost', "lostArea" = 'UNKNOWN',
        "lostAt" = COALESCE(l."lostAt", ${WHEN("'LOST'", Prisma.sql` AND e."actorKind" <> 'BACKFILL'`)}) WHERE ${todo} AND l."status" = 'LOST'`;
    },
    { timeout: 600_000 },
  );
  return { byStage, total: Object.values(byStage).reduce((a, b) => a + b, 0) };
}
