/** Campaign-tag health for a site: paid visits that arrive without a campaign tag, and live ads whose address is not tagged properly. */
import { prisma, Prisma } from "@ashniva/db";
import { checkUtm, buildTaggedUrl, dateRangeQuery, presetForPlatform, type SiteUntaggedDTO } from "@ashniva/shared";
import { Router } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const siteUtmRouter = Router({ mergeParams: true });

/** Ad networks that show up as the referrer when the click id was stripped on the way. */
const AD_REFERRER = "(googleadservices|doubleclick|googlesyndication|syndicatedsearch|ads\\.linkedin|ads\\.tiktok|adsmanager|ads\\.google|bingads|ads\\.microsoft)";

siteUtmRouter.get("/site/properties/:propertyId/untagged", requirePermission("data:view"), async (req, res) => {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw notFound("Site");
  const q = parse(dateRangeQuery, req.query);
  if (Date.parse(q.to) - Date.parse(q.from) > 366 * 86_400_000) throw badRequest("Pick a range of at most a year.");
  const tz = req.workspace!.timezone || "UTC";
  const local = Prisma.sql`(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})`;
  const where = Prisma.sql`"propertyId" = ${p.id} AND type = 'pageview'
    AND "createdAt" >= (${q.from}::date - 1) AND "createdAt" < (${q.to}::date + 2)
    AND ${local}::date >= ${q.from}::date AND ${local}::date <= ${q.to}::date`;

  // One row per visit: the first page view of the visit that looks like it came from an ad.
  const paid = await prisma.$queryRaw<{ path: string | null; click: string; tagged: boolean; src: string | null; med: string | null }[]>`
    SELECT DISTINCT ON ("sessionId") path, coalesce("clickIdType", CASE WHEN channel = 'paid' AND "clickIdType" IS NULL AND "utmMedium" IS NOT NULL THEN 'paid medium' ELSE 'referrer' END) AS click,
           ("utmCampaign" IS NOT NULL AND "utmCampaign" <> '') AS tagged, "utmSource" AS src, "utmMedium" AS med
    FROM site_events
    WHERE ${where} AND ("clickIdType" IS NOT NULL OR channel = 'paid' OR "referrerHost" ~* ${AD_REFERRER})
    ORDER BY "sessionId", "createdAt"`;

  const paidVisits = paid.length;
  const untagged = paid.filter((r) => !r.tagged);
  const grouped = new Map<string, { path: string; clickIdType: string; visits: number }>();
  for (const r of untagged) {
    const path = r.path || "/";
    const k = `${path}\u0000${r.click}`;
    const g = grouped.get(k) ?? { path, clickIdType: r.click, visits: 0 };
    g.visits += 1;
    grouped.set(k, g);
  }
  const pages = [...grouped.values()].sort((a, b) => b.visits - a.visits).slice(0, 25).map((g) => ({ ...g, share: paidVisits ? g.visits / paidVisits : 0 }));

  // The same source or medium written two ways splits one channel into two rows.
  const bySource = new Map<string, { spellings: Set<string>; mediums: Set<string>; visits: number }>();
  for (const r of paid) {
    if (!r.src) continue;
    const key = r.src.toLowerCase().replace(/[\s_-]+/g, "");
    const e = bySource.get(key) ?? { spellings: new Set<string>(), mediums: new Set<string>(), visits: 0 };
    e.spellings.add(r.src);
    if (r.med) e.mediums.add(r.med);
    e.visits += 1;
    bySource.set(key, e);
  }
  const inconsistent = [...bySource.values()]
    .filter((e) => e.spellings.size > 1 || e.mediums.size > 1)
    .map((e) => ({ source: [...e.spellings][0]!.toLowerCase(), spellings: [...e.spellings].sort(), mediums: [...e.mediums].sort(), visits: e.visits }))
    .sort((a, b) => b.visits - a.visits)
    .slice(0, 20);

  const host = p.domain.replace(/:\d+$/, "");
  const found = await prisma.ad.findMany({
    where: { status: "ACTIVE", finalUrl: { contains: host }, campaign: { adAccount: { workspaceId: req.workspace!.id } } },
    select: { id: true, name: true, finalUrl: true, campaign: { select: { name: true, platform: true } }, adGroup: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const ads: SiteUntaggedDTO["ads"] = [];
  let adsChecked = 0;
  for (const a of found) {
    let u: URL;
    try {
      u = new URL(a.finalUrl!);
    } catch {
      continue;
    }
    const h = u.hostname.toLowerCase().replace(/^www\./, "");
    if (h !== host && !h.endsWith(`.${host}`)) continue;
    adsChecked += 1;
    const issues = checkUtm(a.finalUrl!);
    if (!issues.length) continue;
    const preset = presetForPlatform(a.campaign.platform);
    ads.push({ adId: a.id, adName: a.name, campaignName: a.campaign.name, adGroupName: a.adGroup.name, platform: a.campaign.platform, finalUrl: a.finalUrl!, path: u.pathname || "/", issues, suggestedUrl: preset ? buildTaggedUrl(a.finalUrl!, preset.tags) : null });
  }
  ads.sort((x, y) => y.issues.filter((i) => i.severity === "error").length - x.issues.filter((i) => i.severity === "error").length);

  res.json({ paidVisits, untaggedVisits: untagged.length, untaggedShare: paidVisits ? untagged.length / paidVisits : 0, pages, inconsistent, ads, adsChecked } satisfies SiteUntaggedDTO);
});

