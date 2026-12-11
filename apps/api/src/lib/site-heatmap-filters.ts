/**
 * Per-ad heatmap: narrow the click heatmap and scroll depth to visits from one campaign (utm_campaign),
 * ad (utm_content), click id type or channel. Only a visit's first page view carries where it came from,
 * so the filter picks the visits (sessions) first and then their clicks.
 */
import { prisma, Prisma } from "@ashniva/db";
import { CHANNELS, HEATMAP_CLICK_ID_TYPES, heatmapAdFilterSchema, type Channel, type HeatmapAdFilter, type SiteHeatmapSourcesDTO } from "@ashniva/shared";

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** The filter in a request's query, or null when there is none (or it cannot be read). */
export function heatmapAdFilterOf(query: Record<string, unknown>): HeatmapAdFilter | null {
  const r = heatmapAdFilterSchema.safeParse({ campaign: str(query.campaign), ad: str(query.ad), source: str(query.source) });
  if (!r.success) return null;
  return r.data.campaign || r.data.ad || r.data.source ? r.data : null;
}

/** SQL to add to a site_events WHERE clause: only events of visits that match. `w` is the report's window. */
export function heatmapAdScope(w: Prisma.Sql, f: HeatmapAdFilter | null): Prisma.Sql {
  if (!f) return Prisma.empty;
  const conds: Prisma.Sql[] = [];
  if (f.campaign) conds.push(Prisma.sql`"utmCampaign" = ${f.campaign}`);
  if (f.ad) conds.push(Prisma.sql`"utmContent" = ${f.ad}`);
  if (f.source) {
    if ((HEATMAP_CLICK_ID_TYPES as readonly string[]).includes(f.source)) conds.push(Prisma.sql`"clickIdType" = ${f.source}`);
    else if ((CHANNELS as readonly string[]).includes(f.source)) conds.push(Prisma.sql`channel = ${f.source}`);
    else conds.push(Prisma.sql`false`);
  }
  return Prisma.sql` AND "sessionId" IN (SELECT "sessionId" FROM site_events WHERE ${w} AND type = 'pageview' AND ${Prisma.join(conds, " AND ")})`;
}

/** Campaigns, ads, click id types and channels of the visits that reached `path`, for the filter pickers. */
export async function heatmapSources(base: Prisma.Sql, w: Prisma.Sql, path: string): Promise<SiteHeatmapSourcesDTO> {
  const reached = Prisma.sql`"sessionId" IN (SELECT DISTINCT "sessionId" FROM site_events WHERE ${base} AND type = 'pageview' AND path = ${path})`;
  const [ads, clickIds, channels] = await Promise.all([
    prisma.$queryRaw<{ campaign: string | null; ad: string | null; sessions: bigint }[]>`
      SELECT "utmCampaign" AS campaign, "utmContent" AS ad, count(DISTINCT "sessionId") AS sessions FROM site_events
      WHERE ${w} AND type = 'pageview' AND ("utmCampaign" IS NOT NULL OR "utmContent" IS NOT NULL) AND ${reached}
      GROUP BY 1, 2 ORDER BY sessions DESC LIMIT 15`,
    prisma.$queryRaw<{ type: string; sessions: bigint }[]>`
      SELECT "clickIdType" AS type, count(DISTINCT "sessionId") AS sessions FROM site_events
      WHERE ${w} AND type = 'pageview' AND "clickIdType" IS NOT NULL AND ${reached} GROUP BY 1 ORDER BY sessions DESC`,
    prisma.$queryRaw<{ channel: string; sessions: bigint }[]>`
      SELECT channel, count(DISTINCT "sessionId") AS sessions FROM site_events
      WHERE ${w} AND type = 'pageview' AND channel IS NOT NULL AND ${reached} GROUP BY 1 ORDER BY sessions DESC`,
  ]);
  return {
    ads: ads.map((r) => ({ campaign: r.campaign, ad: r.ad, sessions: Number(r.sessions) })),
    clickIds: clickIds.map((r) => ({ type: r.type, sessions: Number(r.sessions) })),
    channels: channels.filter((r) => (CHANNELS as readonly string[]).includes(r.channel)).map((r) => ({ channel: r.channel as Channel, sessions: Number(r.sessions) })),
  };
}
