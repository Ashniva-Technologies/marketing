/**
 * Visit paths that did not end in a lead, for the data-driven attribution models: every visitor to the
 * workspace's sites in the period who isn't one of the leads, as the ordered list of where each of their
 * visits came from. One path per visitor.
 */
import { prisma } from "@ashniva/db";
import { touchSourceLabel, type AttributionPath, type Channel } from "@ashniva/shared";

export interface PathTouch {
  channel: Channel | null;
  campaign: string | null;
  label: string;
}

/** At most this many first page views are read; enough for a stable estimate without a heavy query. */
const MAX_VIEWS = 150_000;

export async function nonConvertingPaths(
  workspaceId: string,
  range: { from: Date; to: Date },
  /** "<propertyId>|<visitorId>" of visitors who became one of the leads. */
  converted: ReadonlySet<string>,
  labelOf: (t: PathTouch) => string,
): Promise<AttributionPath[]> {
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId }, select: { id: true } });
  if (!sites.length) return [];
  const views = await prisma.siteEvent.findMany({
    where: { propertyId: { in: sites.map((s) => s.id) }, type: "pageview", channel: { not: null }, createdAt: { gte: range.from, lt: range.to } },
    orderBy: { createdAt: "asc" },
    select: { propertyId: true, visitorId: true, sessionId: true, channel: true, utmSource: true, utmCampaign: true, clickIdType: true, referrerHost: true },
    take: MAX_VIEWS,
  });
  const byVisitor = new Map<string, { sessions: Set<string>; steps: string[] }>();
  for (const v of views) {
    const key = `${v.propertyId}|${v.visitorId}`;
    if (converted.has(key)) continue;
    const entry = byVisitor.get(key) ?? { sessions: new Set<string>(), steps: [] };
    if (entry.sessions.has(v.sessionId)) continue;
    entry.sessions.add(v.sessionId);
    const channel = (v.channel as Channel | null) ?? null;
    entry.steps.push(labelOf({ channel, campaign: v.utmCampaign, label: touchSourceLabel({ channel, source: v.utmSource, referrerHost: v.referrerHost, clickIdType: v.clickIdType }) }));
    byVisitor.set(key, entry);
  }
  return [...byVisitor.values()].map((e) => ({ steps: e.steps, conversions: 0, nulls: 1 }));
}
