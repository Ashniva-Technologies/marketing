/** Website analytics for a workspace: set up sites, read reports, follow one lead's visits. Mounted under the workspace router. */
import { audit, fetchPageText, pageTextForMatch, randomToken, sha256, type PageText } from "@ashniva/core";
import { prisma, Prisma, type SiteProperty } from "@ashniva/db";
import {
  CHANNELS,
  SITE_CALL_EVENTS,
  SITE_PROPERTIES_MAX,
  createSitePropertySchema,
  dateRangeQuery,
  normalizeEmail,
  phoneKey,
  scoreIntent,
  siteFunnelSchema,
  updateSitePropertySchema,
  type Channel,
  CHANNEL_LABELS,
  createSiteShareSchema,
  type SiteShareDTO,
  type SiteAttributionDTO,
  type SiteCohortsDTO,
  type SiteInsightDTO,
  type SiteLeakDTO,
  type SiteMismatchDTO,
  adPageMatch,
  type SiteExperienceDTO,
  type SiteFormsDTO,
  type SiteFunnelDTO,
  type SiteHeatmapDTO,
  type SiteHeatmapWithSourcesDTO,
  type SiteGoal,
  type SiteJourneyDTO,
  type SiteOverviewDTO,
  type SitePropertyDTO,
  type SiteRealtimeDTO,
  type SiteReplayDTO,
  type SiteReplayListItemDTO,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { randomBytes } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { badRequest, notFound, parse } from "../lib/errors";
import { heatmapAdFilterOf, heatmapAdScope, heatmapSources } from "../lib/site-heatmap-filters"; // per-ad heatmap
import { requirePermission } from "../middleware/auth";
import { forgetSiteProperty } from "./site-collect.routes";
import { siteAttributionRouter } from "./site-attribution.routes";

export const siteAnalyticsRouter = Router({ mergeParams: true });
// Multi-touch attribution, a lead's touches and linked domains live in their own file.
siteAnalyticsRouter.use(siteAttributionRouter);

const toDTO = (p: SiteProperty): SitePropertyDTO => ({
  id: p.id,
  name: p.name,
  domain: p.domain,
  publicKey: p.publicKey,
  goals: (p.goals as SiteGoal[] | null) ?? [],
  replayEnabled: p.replayEnabled,
  replaySamplePct: p.replaySamplePct,
  autoPause: p.autoPause,
  weeklyEmailTo: p.weeklyEmailTo,
  createdAt: p.createdAt.toISOString(),
  lastEventAt: p.lastEventAt?.toISOString() ?? null,
});

async function propertyOf(req: Request) {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw notFound("Site");
  return p;
}

/** Counts that arrive from SQL as bigint. */
const n = (v: unknown) => Number(v ?? 0);
// "/" means the home page only; any other path matches itself and everything under it.
const pageLike = (s: string) => (s === "/" ? "/" : `${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
const pageMatches = (path: string, match: string) => (match === "/" ? path === "/" : path.startsWith(match));

siteAnalyticsRouter.get("/site/properties", requirePermission("data:view"), async (req, res) => {
  const list = await prisma.siteProperty.findMany({ where: { workspaceId: req.workspace!.id, archivedAt: null }, orderBy: { createdAt: "asc" } });
  res.json(list.map(toDTO));
});

siteAnalyticsRouter.post("/site/properties", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(createSitePropertySchema, req.body);
  const active = await prisma.siteProperty.count({ where: { workspaceId: req.workspace!.id, archivedAt: null } });
  if (active >= SITE_PROPERTIES_MAX) throw badRequest(`A workspace can track ${SITE_PROPERTIES_MAX} websites. Remove one you no longer use.`);
  const p = await prisma.siteProperty.create({
    data: { orgId: req.org!.id, workspaceId: req.workspace!.id, name: input.name, domain: input.domain, publicKey: `pk_live_${randomToken(24)}`, createdById: req.userId },
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.created", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(201).json(toDTO(p));
});

siteAnalyticsRouter.patch("/site/properties/:propertyId", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(updateSitePropertySchema, req.body);
  const p = await propertyOf(req);
  const updated = await prisma.siteProperty.update({
    where: { id: p.id },
    data: {
      ...(input.name ? { name: input.name } : {}),
      ...(input.replayEnabled !== undefined ? { replayEnabled: input.replayEnabled } : {}),
      ...(input.replaySamplePct !== undefined ? { replaySamplePct: input.replaySamplePct } : {}),
      ...(input.autoPause !== undefined ? { autoPause: input.autoPause } : {}),
      ...(input.weeklyEmailTo !== undefined ? { weeklyEmailTo: [...new Set(input.weeklyEmailTo)] } : {}),
      ...(input.goals ? { goals: input.goals as unknown as Prisma.InputJsonValue } : {}),
    },
  });
  forgetSiteProperty(p.publicKey);
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.updated", entityType: "site", entityId: p.id, entityName: updated.name, ip: req.ip });
  res.json(toDTO(updated));
});

/** Stops the script from being accepted. Past events are kept for a while in case it was a mistake. */
siteAnalyticsRouter.delete("/site/properties/:propertyId", requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  await prisma.siteProperty.update({ where: { id: p.id }, data: { archivedAt: new Date() } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.removed", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(204).end();
});

/** The days a report covers, in the workspace's own time zone. */
function windowOf(req: Request) {
  const q = parse(dateRangeQuery, req.query);
  if (Date.parse(q.to) - Date.parse(q.from) > 366 * 86_400_000) throw badRequest("Pick a range of at most a year.");
  const tz = req.workspace!.timezone || "UTC";
  const local = Prisma.sql`(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})`;
  // The plain bounds let the index do most of the work; the local-day test makes the edges exact.
  const where = (propertyId: string) =>
    Prisma.sql`"propertyId" = ${propertyId}
      AND "createdAt" >= (${q.from}::date - 1) AND "createdAt" < (${q.to}::date + 2)
      AND ${local}::date >= ${q.from}::date AND ${local}::date <= ${q.to}::date`;
  return { q, tz, local, where };
}

siteAnalyticsRouter.get("/site/properties/:propertyId/overview", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { q, local, where } = windowOf(req);
  const w = where(p.id);
  const goals = (p.goals as SiteGoal[] | null) ?? [];

  const [totals, sessionStats, series, pages, channels, campaigns, devices] = await Promise.all([
    prisma.$queryRaw<{ visitors: bigint; pageviews: bigint }[]>`SELECT count(DISTINCT "visitorId") AS visitors, count(*) AS pageviews FROM site_events WHERE ${w} AND type = 'pageview'`,
    prisma.$queryRaw<{ sessions: bigint; bounces: bigint; avg_eng: number }[]>`
      WITH s AS (
        SELECT "sessionId", count(*) FILTER (WHERE type = 'pageview') AS pv, count(*) FILTER (WHERE type = 'event' AND name NOT IN ('web_vitals', 'rage_click', 'dead_click', 'js_error', 'form_field', 'form_error', 'ab_view')) AS ev, coalesce(sum("engagedMs"), 0) AS eng
        FROM site_events WHERE ${w} GROUP BY "sessionId")
      SELECT count(*) AS sessions, count(*) FILTER (WHERE pv <= 1 AND ev = 0) AS bounces, coalesce(avg(eng), 0)::float AS avg_eng FROM s`,
    prisma.$queryRaw<{ day: string; visitors: bigint; pageviews: bigint }[]>`
      SELECT to_char(${local}::date, 'YYYY-MM-DD') AS day, count(DISTINCT "visitorId") AS visitors, count(*) AS pageviews
      FROM site_events WHERE ${w} AND type = 'pageview' GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<{ path: string; views: bigint; visitors: bigint; eng: number | null; scroll: number | null }[]>`
      SELECT path, count(*) FILTER (WHERE type = 'pageview') AS views, count(DISTINCT "visitorId") FILTER (WHERE type = 'pageview') AS visitors,
             avg("engagedMs") FILTER (WHERE type = 'leave')::float AS eng, avg("scrollPct") FILTER (WHERE type = 'leave')::float AS scroll
      FROM site_events WHERE ${w} AND path IS NOT NULL GROUP BY path HAVING count(*) FILTER (WHERE type = 'pageview') > 0 ORDER BY views DESC LIMIT 15`,
    prisma.$queryRaw<{ channel: string; sessions: bigint; visitors: bigint }[]>`
      SELECT channel, count(DISTINCT "sessionId") AS sessions, count(DISTINCT "visitorId") AS visitors
      FROM site_events WHERE ${w} AND type = 'pageview' AND channel IS NOT NULL GROUP BY channel ORDER BY sessions DESC`,
    prisma.$queryRaw<{ source: string | null; medium: string | null; campaign: string | null; sessions: bigint; visitors: bigint }[]>`
      SELECT "utmSource" AS source, "utmMedium" AS medium, "utmCampaign" AS campaign, count(DISTINCT "sessionId") AS sessions, count(DISTINCT "visitorId") AS visitors
      FROM site_events WHERE ${w} AND type = 'pageview' AND channel IS NOT NULL AND ("utmSource" IS NOT NULL OR "utmCampaign" IS NOT NULL)
      GROUP BY 1, 2, 3 ORDER BY sessions DESC LIMIT 15`,
    prisma.$queryRaw<{ device: string; sessions: bigint }[]>`
      SELECT device, count(DISTINCT "sessionId") AS sessions FROM site_events WHERE ${w} AND type = 'pageview' AND device IS NOT NULL GROUP BY device ORDER BY sessions DESC`,
  ]);

  const sessions = n(sessionStats[0]?.sessions);
  const goalRows = await Promise.all(
    goals.map(async (g) => {
      const rows = await (g.type === "page"
        ? prisma.$queryRaw<{ c: bigint }[]>`SELECT count(DISTINCT "sessionId") AS c FROM site_events WHERE ${w} AND type = 'pageview' AND path LIKE ${pageLike(g.match)}`
        : prisma.$queryRaw<{ c: bigint }[]>`SELECT count(DISTINCT "sessionId") AS c FROM site_events WHERE ${w} AND type = 'event' AND name = ${g.match}`);
      const conversions = n(rows[0]?.c);
      return { id: g.id, name: g.name, conversions, rate: sessions ? conversions / sessions : 0 };
    }),
  );

  const dto: SiteOverviewDTO = {
    range: { from: q.from, to: q.to },
    kpis: {
      visitors: n(totals[0]?.visitors),
      sessions,
      pageviews: n(totals[0]?.pageviews),
      bounceRate: sessions ? n(sessionStats[0]?.bounces) / sessions : 0,
      avgSessionSec: Math.round(n(sessionStats[0]?.avg_eng) / 1000),
      goalConversions: goalRows.reduce((a, g) => a + g.conversions, 0),
    },
    series: series.map((r) => ({ date: r.day, visitors: n(r.visitors), pageviews: n(r.pageviews) })),
    pages: pages.map((r) => ({ path: r.path, views: n(r.views), visitors: n(r.visitors), avgEngagedSec: r.eng == null ? null : Math.round(r.eng / 1000), avgScrollPct: r.scroll == null ? null : Math.round(r.scroll) })),
    channels: channels.filter((r) => (CHANNELS as readonly string[]).includes(r.channel)).map((r) => ({ channel: r.channel as Channel, sessions: n(r.sessions), visitors: n(r.visitors) })),
    campaigns: campaigns.map((r) => ({ source: r.source ?? "(none)", medium: r.medium ?? "(none)", campaign: r.campaign ?? "(none)", sessions: n(r.sessions), visitors: n(r.visitors) })),
    devices: devices.map((r) => ({ device: r.device, sessions: n(r.sessions) })),
    goals: goalRows,
  };
  res.json(dto);
});

siteAnalyticsRouter.get("/site/properties/:propertyId/realtime", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const since = new Date(Date.now() - 5 * 60_000);
  const [active, pages, recent] = await Promise.all([
    prisma.$queryRaw<{ c: bigint }[]>`SELECT count(DISTINCT "visitorId") AS c FROM site_events WHERE "propertyId" = ${p.id} AND "createdAt" >= ${since}`,
    prisma.$queryRaw<{ path: string; visitors: bigint }[]>`
      SELECT path, count(DISTINCT "visitorId") AS visitors FROM site_events WHERE "propertyId" = ${p.id} AND "createdAt" >= ${since} AND type = 'pageview' AND path IS NOT NULL
      GROUP BY path ORDER BY visitors DESC LIMIT 8`,
    prisma.siteEvent.findMany({ where: { propertyId: p.id, type: { in: ["pageview", "event"] }, OR: [{ name: null }, { name: { notIn: ["web_vitals", "form_field", "form_error", "ab_view"] } }] }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const dto: SiteRealtimeDTO = {
    activeVisitors: n(active[0]?.c),
    pages: pages.map((r) => ({ path: r.path, visitors: n(r.visitors) })),
    recent: recent.map((e) => ({ at: e.createdAt.toISOString(), type: e.type, name: e.name, path: e.path, visitor: e.visitorId.slice(0, 6), channel: (e.channel as Channel | null) ?? null })),
  };
  res.json(dto);
});

/** How many sessions got through each step in order. Steps are given in the request, so any path can be tried. */
siteAnalyticsRouter.post("/site/properties/:propertyId/funnel", requirePermission("data:view"), async (req, res) => {
  const { steps } = parse(siteFunnelSchema, req.body);
  const p = await propertyOf(req);
  const { where } = windowOf(req);
  const events = await prisma.$queryRaw<{ sessionId: string; type: string; path: string | null; name: string | null }[]>`
    SELECT "sessionId", type, path, name FROM site_events WHERE ${where(p.id)} AND type IN ('pageview', 'event') ORDER BY "sessionId", "createdAt" LIMIT 300000`;
  const reached = steps.map(() => 0);
  let i = 0;
  while (i < events.length) {
    const sid = events[i]!.sessionId;
    let next = 0;
    for (; i < events.length && events[i]!.sessionId === sid; i++) {
      const e = events[i]!;
      const step = steps[next];
      if (step && (step.type === "page" ? e.type === "pageview" && pageMatches(e.path ?? "", step.match) : e.type === "event" && e.name === step.match)) {
        reached[next] = reached[next]! + 1;
        next++;
      }
    }
  }
  const first = reached[0] || 0;
  const dto: SiteFunnelDTO = {
    steps: steps.map((s, k) => ({
      label: s.label,
      sessions: reached[k]!,
      ofFirstPct: first ? Math.round((reached[k]! / first) * 1000) / 10 : 0,
      dropoffPct: k === 0 || !reached[k - 1] ? 0 : Math.round((1 - reached[k]! / reached[k - 1]!) * 1000) / 10,
    })),
  };
  res.json(dto);
});

/** Everything the person behind a lead did on the workspace's sites, matched by the email or phone they typed in a form. */
siteAnalyticsRouter.get("/site/leads/:leadId/journey", requirePermission("data:view"), async (req, res) => {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id } });
  if (!lead) throw notFound("Lead");
  const emailHash = lead.email ? sha256(normalizeEmail(lead.email)) : null;
  const phone = lead.phone ? phoneKey(lead.phone) : null;
  const phoneHash = phone ? sha256(phone) : null;
  const properties = await prisma.siteProperty.findMany({ where: { workspaceId: req.workspace!.id }, select: { id: true } });
  const ids = emailHash || phoneHash
    ? await prisma.siteIdentity.findMany({
        where: { propertyId: { in: properties.map((p) => p.id) }, OR: [...(emailHash ? [{ emailHash }] : []), ...(phoneHash ? [{ phoneHash }] : [])] },
        select: { propertyId: true, visitorId: true },
      })
    : [];
  const empty: SiteJourneyDTO = { found: false, visitors: 0, sessions: 0, firstSeen: null, firstChannel: null, firstCampaign: null, events: [], intent: null, recordings: [] };
  if (!ids.length) return void res.json(empty);

  const events = await prisma.siteEvent.findMany({
    where: {
      AND: [
        { OR: ids.map((i) => ({ propertyId: i.propertyId, visitorId: i.visitorId })) },
        { type: { in: ["pageview", "event", "leave"] } },
        { OR: [{ name: null }, { name: { notIn: ["web_vitals", "form_field", "form_error", "ab_view"] } }] },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  const firstView = events.find((e) => e.type === "pageview" && e.channel);
  const recorded = await prisma.siteReplayChunk.groupBy({
    by: ["propertyId", "sessionId"],
    where: { propertyId: { in: [...new Set(ids.map((i) => i.propertyId))] }, sessionId: { in: [...new Set(events.map((e) => e.sessionId))] } },
    _min: { firstAt: true },
    _max: { lastAt: true },
  });
  const dto: SiteJourneyDTO = {
    found: true,
    recordings: recorded
      .map((r) => ({ propertyId: r.propertyId, sessionId: r.sessionId, first: Number(r._min.firstAt ?? 0), last: Number(r._max.lastAt ?? 0) }))
      .sort((a, b) => b.first - a.first)
      .map((r) => ({ propertyId: r.propertyId, sessionId: r.sessionId, startedAt: new Date(r.first).toISOString(), durationSec: Math.max(0, Math.round((r.last - r.first) / 1000)) })),
    intent: scoreIntent(events.map((e) => ({ type: e.type as "pageview" | "event" | "leave", path: e.path, engagedSec: e.engagedMs == null ? null : Math.round(e.engagedMs / 1000), scrollPct: e.scrollPct, sessionId: e.sessionId }))),
    visitors: new Set(ids.map((i) => i.visitorId)).size,
    sessions: new Set(events.map((e) => e.sessionId)).size,
    firstSeen: events[0]?.createdAt.toISOString() ?? null,
    firstChannel: (firstView?.channel as Channel | undefined) ?? null,
    firstCampaign: firstView?.utmCampaign ?? null,
    events: events.map((e) => ({
      at: e.createdAt.toISOString(),
      type: e.type as "pageview" | "event" | "leave",
      name: e.name,
      path: e.path,
      title: e.title,
      channel: (e.channel as Channel | null) ?? null,
      source: e.utmSource ?? e.referrerHost,
      campaign: e.utmCampaign,
      engagedSec: e.engagedMs == null ? null : Math.round(e.engagedMs / 1000),
      scrollPct: e.scrollPct,
      sessionId: e.sessionId,
    })),
  };
  res.json(dto);
});

// ───────── Where people click, and where the experience goes wrong ─────────

const clickWhere = (w: Prisma.Sql) => Prisma.sql`${w} AND type = 'click' AND props->>'x' IS NOT NULL`;

siteAnalyticsRouter.get("/site/properties/:propertyId/heatmap", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { where } = windowOf(req);
  const device = typeof req.query.device === "string" && ["desktop", "mobile", "tablet"].includes(req.query.device) ? req.query.device : null;
  const deviceBase = device ? Prisma.sql`${where(p.id)} AND device = ${device}` : where(p.id);
  // ── Per-ad heatmap: optional campaign / ad / click id type or channel filter (the page list stays unfiltered) ──
  const adFilter = heatmapAdFilterOf(req.query);
  const base = Prisma.sql`${deviceBase}${heatmapAdScope(where(p.id), adFilter)}`;

  const paths = await prisma.$queryRaw<{ path: string; views: bigint; clicks: bigint }[]>`
    SELECT path, count(*) FILTER (WHERE type = 'pageview') AS views, count(*) FILTER (WHERE type = 'click') AS clicks
    FROM site_events WHERE ${deviceBase} AND path IS NOT NULL GROUP BY path ORDER BY views DESC, clicks DESC LIMIT 30`;
  const path = typeof req.query.path === "string" && req.query.path ? req.query.path.slice(0, 300) : (paths[0]?.path ?? "/");

  const [cells, elements, totals, scroll] = await Promise.all([
    prisma.$queryRaw<{ gx: number; gy: number; n: bigint }[]>`
      SELECT floor((props->>'x')::float / 2)::int AS gx, floor((props->>'y')::float / 20)::int AS gy, count(*) AS n
      FROM site_events WHERE ${clickWhere(base)} AND path = ${path} GROUP BY 1, 2 ORDER BY n DESC LIMIT 4000`,
    prisma.$queryRaw<{ sel: string | null; txt: string | null; clicks: bigint; rage: bigint; dead: bigint }[]>`
      SELECT props->>'sel' AS sel, max(props->>'txt') AS txt, count(*) FILTER (WHERE type = 'click') AS clicks,
             count(*) FILTER (WHERE name = 'rage_click') AS rage, count(*) FILTER (WHERE name = 'dead_click') AS dead
      FROM site_events WHERE ${base} AND path = ${path} AND (type = 'click' OR name IN ('rage_click', 'dead_click')) AND props->>'sel' IS NOT NULL
      GROUP BY 1 ORDER BY clicks DESC, rage DESC LIMIT 15`,
    prisma.$queryRaw<{ views: bigint; clicks: bigint; max_y: number | null }[]>`
      SELECT count(*) FILTER (WHERE type = 'pageview') AS views, count(*) FILTER (WHERE type = 'click') AS clicks, max((props->>'y')::float) FILTER (WHERE type = 'click') AS max_y
      FROM site_events WHERE ${base} AND path = ${path}`,
    prisma.$queryRaw<{ leaves: bigint; p25: bigint; p50: bigint; p75: bigint; p100: bigint }[]>`
      SELECT count(*) AS leaves, count(*) FILTER (WHERE "scrollPct" >= 25) AS p25, count(*) FILTER (WHERE "scrollPct" >= 50) AS p50,
             count(*) FILTER (WHERE "scrollPct" >= 75) AS p75, count(*) FILTER (WHERE "scrollPct" >= 95) AS p100
      FROM site_events WHERE ${base} AND path = ${path} AND type = 'leave'`,
  ]);
  const leaves = n(scroll[0]?.leaves);
  const share = (v: unknown) => (leaves ? Math.round((n(v) / leaves) * 100) : 0);
  const dto: SiteHeatmapDTO & Pick<SiteHeatmapWithSourcesDTO, "sources" | "filter"> = {
    // per-ad heatmap: the campaigns and ads whose visits reached this page, and the filter in use
    sources: await heatmapSources(deviceBase, where(p.id), path),
    ...(adFilter ? { filter: adFilter } : {}),
    path,
    paths: paths.map((r) => ({ path: r.path, views: n(r.views), clicks: n(r.clicks) })),
    views: n(totals[0]?.views),
    totalClicks: n(totals[0]?.clicks),
    cells: cells.map((c) => ({ x: Math.min(100, c.gx * 2 + 1), y: c.gy * 20 + 10, n: n(c.n) })),
    maxY: Math.round(totals[0]?.max_y ?? 0),
    elements: elements.map((e) => ({ selector: e.sel ?? "", text: e.txt, clicks: n(e.clicks), rage: n(e.rage), dead: n(e.dead) })),
    scroll: { p25: share(scroll[0]?.p25), p50: share(scroll[0]?.p50), p75: share(scroll[0]?.p75), p100: share(scroll[0]?.p100), leaves },
  };
  res.json(dto);
});

siteAnalyticsRouter.get("/site/properties/:propertyId/experience", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { where } = windowOf(req);
  const w = where(p.id);
  const issue = (name: string) => prisma.$queryRaw<{ path: string; sel: string | null; c: bigint; s: bigint }[]>`
    SELECT path, props->>'sel' AS sel, count(*) AS c, count(DISTINCT "sessionId") AS s
    FROM site_events WHERE ${w} AND type = 'event' AND name = ${name} AND path IS NOT NULL GROUP BY 1, 2 ORDER BY c DESC LIMIT 10`;
  const vitalCols = Prisma.sql`
    count(*) AS samples,
    percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'lcp')::float) AS lcp,
    percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'inp')::float) AS inp,
    percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'cls')::float) AS cls,
    percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'fcp')::float) AS fcp,
    percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'ttfb')::float) AS ttfb`;
  type V = { samples: bigint; lcp: number | null; inp: number | null; cls: number | null; fcp: number | null; ttfb: number | null };
  const vit = (v: V) => ({ lcp: v.lcp == null ? null : Math.round(v.lcp), inp: v.inp == null ? null : Math.round(v.inp), cls: v.cls == null ? null : Math.round(v.cls * 1000) / 1000, fcp: v.fcp == null ? null : Math.round(v.fcp), ttfb: v.ttfb == null ? null : Math.round(v.ttfb) });

  const [totals, rage, dead, errors, vitals, overall] = await Promise.all([
    prisma.$queryRaw<{ sessions: bigint; frustrated: bigint }[]>`
      SELECT count(DISTINCT "sessionId") AS sessions, count(DISTINCT "sessionId") FILTER (WHERE name IN ('rage_click', 'js_error')) AS frustrated FROM site_events WHERE ${w}`,
    issue("rage_click"),
    issue("dead_click"),
    prisma.$queryRaw<{ msg: string | null; src: string | null; c: bigint; s: bigint; last: Date; path: string | null }[]>`
      SELECT props->>'msg' AS msg, props->>'src' AS src, count(*) AS c, count(DISTINCT "sessionId") AS s, max("createdAt") AS last, max(path) AS path
      FROM site_events WHERE ${w} AND type = 'event' AND name = 'js_error' GROUP BY 1, 2 ORDER BY c DESC LIMIT 15`,
    prisma.$queryRaw<(V & { path: string })[]>`SELECT path, ${vitalCols} FROM site_events WHERE ${w} AND type = 'event' AND name = 'web_vitals' AND path IS NOT NULL GROUP BY path ORDER BY samples DESC LIMIT 15`,
    prisma.$queryRaw<V[]>`SELECT ${vitalCols} FROM site_events WHERE ${w} AND type = 'event' AND name = 'web_vitals'`,
  ]);
  const dto: SiteExperienceDTO = {
    sessions: n(totals[0]?.sessions),
    frustratedSessions: n(totals[0]?.frustrated),
    rage: rage.map((r) => ({ path: r.path, selector: r.sel, count: n(r.c), sessions: n(r.s) })),
    dead: dead.map((r) => ({ path: r.path, selector: r.sel, count: n(r.c), sessions: n(r.s) })),
    errors: errors.map((r) => ({ message: r.msg ?? "Unknown error", file: r.src ?? "", count: n(r.c), sessions: n(r.s), lastAt: r.last.toISOString(), path: r.path })),
    vitals: vitals.map((v) => ({ path: v.path, samples: n(v.samples), ...vit(v) })),
    vitalsOverall: { samples: n(overall[0]?.samples), ...vit(overall[0] ?? { samples: 0n, lcp: null, inp: null, cls: null, fcp: null, ttfb: null }) },
  };
  res.json(dto);
});

// ───────── Forms ─────────

siteAnalyticsRouter.get("/site/properties/:propertyId/forms", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { where } = windowOf(req);
  const w = where(p.id);
  // A visit counts as having started a form if it clicked into it or sent it (autofill can skip the click).
  const forms = await prisma.$queryRaw<{ path: string; form: string; starts: bigint; submits: bigint }[]>`
    WITH per AS (
      SELECT path, props->>'form' AS form, "sessionId", bool_or(name = 'form_submit') AS sent
      FROM site_events WHERE ${w} AND type = 'event' AND name IN ('form_start', 'form_submit') AND props->>'form' IS NOT NULL AND path IS NOT NULL
      GROUP BY 1, 2, 3)
    SELECT path, form, count(*) AS starts, count(*) FILTER (WHERE sent) AS submits FROM per
    GROUP BY 1, 2 ORDER BY starts DESC, submits DESC LIMIT 12`;
  const list = forms.map((f) => {
    const starts = n(f.starts);
    const submits = n(f.submits);
    return { path: f.path, form: f.form, starts, submits, abandons: starts - submits, completionRate: starts ? submits / starts : 0 };
  });

  const wantPath = typeof req.query.path === "string" ? req.query.path : null;
  const wantForm = typeof req.query.form === "string" ? req.query.form : null;
  const pick = list.find((f) => f.path === wantPath && f.form === wantForm) ?? list[0];
  if (!pick) return void res.json({ forms: [], selected: null } satisfies SiteFormsDTO);

  const [fields, leftAt, errorCounts] = await Promise.all([
    prisma.$queryRaw<{ field: string; sessions: bigint; avg_ms: number | null; avg_fix: number | null; n: bigint; blanks: bigint; errs: bigint; pos: number | null }[]>`
      SELECT props->>'field' AS field, count(DISTINCT "sessionId") AS sessions, avg((props->>'ms')::float) AS avg_ms, avg((props->>'fix')::float) AS avg_fix,
             count(*) AS n, count(*) FILTER (WHERE (props->>'blank')::boolean) AS blanks, count(*) FILTER (WHERE (props->>'err')::boolean) AS errs,
             avg((props->>'i')::float) AS pos
      FROM site_events WHERE ${w} AND type = 'event' AND name = 'form_field' AND path = ${pick.path} AND props->>'form' = ${pick.form} AND props->>'field' IS NOT NULL
      GROUP BY 1 ORDER BY pos NULLS LAST, n DESC LIMIT 40`,
    prisma.$queryRaw<{ field: string | null; c: bigint }[]>`
      WITH done AS (SELECT DISTINCT "sessionId" FROM site_events WHERE ${w} AND name = 'form_submit' AND props->>'form' = ${pick.form}),
      last AS (
        SELECT DISTINCT ON ("sessionId") "sessionId", props->>'field' AS field FROM site_events
        WHERE ${w} AND name = 'form_field' AND path = ${pick.path} AND props->>'form' = ${pick.form} AND "sessionId" NOT IN (SELECT "sessionId" FROM done)
        ORDER BY "sessionId", "createdAt" DESC, (props->>'i')::float DESC)
      SELECT field, count(*) AS c FROM last GROUP BY field`,
    prisma.$queryRaw<{ field: string; c: bigint }[]>`
      SELECT props->>'field' AS field, count(*) AS c FROM site_events
      WHERE ${w} AND type = 'event' AND name = 'form_error' AND path = ${pick.path} AND props->>'form' = ${pick.form} AND props->>'field' IS NOT NULL GROUP BY 1`,
  ]);
  const errored = new Map(errorCounts.map((r) => [r.field, n(r.c)]));
  const left = new Map(leftAt.map((r) => [r.field ?? "", n(r.c)]));
  const dto: SiteFormsDTO = {
    forms: list,
    selected: {
      path: pick.path,
      form: pick.form,
      fields: fields.map((f) => {
        const times = Math.max(1, n(f.n));
        const leftHere = left.get(f.field) ?? 0;
        return {
          field: f.field,
          sessions: n(f.sessions),
          avgSec: Math.round(((f.avg_ms ?? 0) / 1000) * 10) / 10,
          avgFixes: Math.round((f.avg_fix ?? 0) * 10) / 10,
          blankRate: n(f.blanks) / times,
          errorRate: Math.min(1, (n(f.errs) + (errored.get(f.field) ?? 0)) / times),
          leftHere,
          leftHereRate: pick.abandons ? leftHere / pick.abandons : 0,
        };
      }),
    },
  };
  res.json(dto);
});

// ───────── Recordings ─────────

siteAnalyticsRouter.get("/site/properties/:propertyId/replays", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { local, tz, q } = windowOf(req);
  const sessions = await prisma.$queryRaw<{ sessionId: string; first: bigint; last: bigint }[]>`
    SELECT "sessionId", min("firstAt") AS first, max("lastAt") AS last FROM site_replay_chunks
    WHERE "propertyId" = ${p.id} AND "createdAt" >= (${q.from}::date - 1) AND "createdAt" < (${q.to}::date + 2)
      AND (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date >= ${q.from}::date AND (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date <= ${q.to}::date
    GROUP BY "sessionId" ORDER BY first DESC LIMIT 60`;
  void local;
  if (!sessions.length) return void res.json([] satisfies SiteReplayListItemDTO[]);
  const ids = sessions.map((s) => s.sessionId);
  const events = await prisma.siteEvent.findMany({
    where: { propertyId: p.id, sessionId: { in: ids }, type: { in: ["pageview", "event"] } },
    orderBy: { createdAt: "asc" },
    select: { sessionId: true, type: true, name: true, path: true, device: true, channel: true, utmCampaign: true },
  });
  const by = new Map<string, typeof events>();
  for (const e of events) by.set(e.sessionId, [...(by.get(e.sessionId) ?? []), e]);
  const goals = new Set(((p.goals as SiteGoal[] | null) ?? []).filter((g) => g.type === "event").map((g) => g.match));
  const list: SiteReplayListItemDTO[] = sessions.map((s) => {
    const ev = by.get(s.sessionId) ?? [];
    const views = ev.filter((e) => e.type === "pageview");
    const first = views.find((e) => e.channel) ?? views[0];
    return {
      sessionId: s.sessionId,
      startedAt: new Date(Number(s.first)).toISOString(),
      durationSec: Math.max(0, Math.round((Number(s.last) - Number(s.first)) / 1000)),
      pages: views.length,
      firstPath: views[0]?.path ?? null,
      device: first?.device ?? null,
      channel: (first?.channel as Channel | null | undefined) ?? null,
      campaign: first?.utmCampaign ?? null,
      frustrated: ev.some((e) => e.name === "rage_click" || e.name === "js_error"),
      converted: ev.some((e) => e.name === "form_submit" || (e.name != null && ((SITE_CALL_EVENTS as readonly string[]).includes(e.name) || goals.has(e.name)))),
    };
  });
  res.json(list);
});

siteAnalyticsRouter.get("/site/properties/:propertyId/replays/:sessionId", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const chunks = await prisma.siteReplayChunk.findMany({
    where: { propertyId: p.id, sessionId: String(req.params.sessionId) },
    orderBy: [{ firstAt: "asc" }, { createdAt: "asc" }],
    select: { data: true },
    take: 600,
  });
  if (!chunks.length) throw notFound("Recording");
  const events: unknown[] = [];
  for (const c of chunks) events.push(...(JSON.parse(gunzipSync(c.data).toString("utf8")) as unknown[]));
  res.json({ sessionId: String(req.params.sessionId), events } satisfies SiteReplayDTO);
});

siteAnalyticsRouter.delete("/site/properties/:propertyId/replays/:sessionId", requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  const { count } = await prisma.siteReplayChunk.deleteMany({ where: { propertyId: p.id, sessionId: String(req.params.sessionId) } });
  if (!count) throw notFound("Recording");
  res.status(204).end();
});

// ───────── Attribution, returning visitors and insights ─────────

siteAnalyticsRouter.get("/site/properties/:propertyId/attribution", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { q, where } = windowOf(req);
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId: req.workspace!.id }, select: { id: true } });
  const leads = await prisma.lead.findMany({
    where: { workspaceId: req.workspace!.id, createdAt: { gte: new Date(`${q.from}T00:00:00Z`), lt: new Date(Date.parse(`${q.to}T00:00:00Z`) + 2 * 86_400_000) } },
    select: { id: true, email: true, phone: true, createdAt: true, status: true },
    orderBy: { createdAt: "desc" },
    take: 3000,
  });
  const keyOf = (l: { email: string | null; phone: string | null }) => ({
    e: l.email ? sha256(normalizeEmail(l.email)) : null,
    p: l.phone && phoneKey(l.phone) ? sha256(phoneKey(l.phone)!) : null,
  });
  const keys = leads.map(keyOf);
  const emails = [...new Set(keys.map((k) => k.e).filter((x): x is string => !!x))];
  const phones = [...new Set(keys.map((k) => k.p).filter((x): x is string => !!x))];
  const idents = emails.length || phones.length
    ? await prisma.siteIdentity.findMany({
        where: { propertyId: { in: sites.map((x) => x.id) }, OR: [...(emails.length ? [{ emailHash: { in: emails } }] : []), ...(phones.length ? [{ phoneHash: { in: phones } }] : [])] },
        select: { propertyId: true, visitorId: true, emailHash: true, phoneHash: true },
        take: 20000,
      })
    : [];
  const byHash = new Map<string, { propertyId: string; visitorId: string }[]>();
  for (const i of idents) for (const h of [i.emailHash, i.phoneHash]) if (h) byHash.set(h, [...(byHash.get(h) ?? []), { propertyId: i.propertyId, visitorId: i.visitorId }]);
  const visitorIds = [...new Set(idents.map((i) => i.visitorId))];
  const views = visitorIds.length
    ? await prisma.siteEvent.findMany({
        where: { visitorId: { in: visitorIds }, propertyId: { in: sites.map((x) => x.id) }, type: "pageview", channel: { not: null } },
        orderBy: { createdAt: "asc" },
        select: { propertyId: true, visitorId: true, createdAt: true, channel: true, utmCampaign: true },
        take: 50000,
      })
    : [];
  const viewsBy = new Map<string, typeof views>();
  for (const v of views) viewsBy.set(`${v.propertyId}|${v.visitorId}`, [...(viewsBy.get(`${v.propertyId}|${v.visitorId}`) ?? []), v]);
  const label = (v: { channel: string | null; utmCampaign: string | null }) => v.utmCampaign || CHANNEL_LABELS[v.channel as Channel] || "Other";

  type Row = SiteAttributionDTO["rows"][number];
  const rows = new Map<string, Row>();
  const row = (l: string, channel: string | null) => {
    if (!rows.has(l)) rows.set(l, { label: l, channel: (channel as Channel | null) ?? null, visits: 0, firstTouchLeads: 0, lastTouchLeads: 0, qualified: 0, won: 0, leadRate: 0 });
    return rows.get(l)!;
  };
  let matched = 0;
  leads.forEach((lead, i) => {
    const touches = [...new Map([...(keys[i]!.e ? byHash.get(keys[i]!.e!) ?? [] : []), ...(keys[i]!.p ? byHash.get(keys[i]!.p!) ?? [] : [])].map((x) => [`${x.propertyId}|${x.visitorId}`, x])).values()]
      .flatMap((x) => viewsBy.get(`${x.propertyId}|${x.visitorId}`) ?? [])
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    if (!touches.length) return;
    matched++;
    const first = touches[0]!;
    const before = touches.filter((t) => t.createdAt.getTime() <= lead.createdAt.getTime() + 300_000);
    const last = before[before.length - 1] ?? first;
    const a = row(label(first), first.channel);
    a.firstTouchLeads++;
    if (lead.status === "QUALIFIED" || lead.status === "WON") a.qualified++;
    if (lead.status === "WON") a.won++;
    row(label(last), last.channel).lastTouchLeads++;
  });
  const visits = await prisma.$queryRaw<{ channel: string | null; campaign: string | null; c: bigint }[]>`
    SELECT channel, "utmCampaign" AS campaign, count(DISTINCT "sessionId") AS c FROM site_events
    WHERE ${where(p.id)} AND type = 'pageview' AND channel IS NOT NULL GROUP BY 1, 2`;
  for (const v of visits) row(label({ channel: v.channel, utmCampaign: v.campaign }), v.channel).visits += n(v.c);
  const list = [...rows.values()].map((r) => ({ ...r, leadRate: r.visits ? r.firstTouchLeads / r.visits : 0 })).sort((a, b) => b.firstTouchLeads - a.firstTouchLeads || b.visits - a.visits).slice(0, 30);
  res.json({ rows: list, totals: { leads: leads.length, matched, unmatched: leads.length - matched, visits: list.reduce((s2, r) => s2 + r.visits, 0) } } satisfies SiteAttributionDTO);
});

siteAnalyticsRouter.get("/site/properties/:propertyId/cohorts", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { q, tz } = windowOf(req);
  const WEEKS = 8;
  const raw = await prisma.$queryRaw<{ cw: Date; wk: number; c: bigint }[]>`
    WITH first AS (SELECT "visitorId", min("createdAt") AS fs FROM site_events WHERE "propertyId" = ${p.id} AND type = 'pageview' GROUP BY 1),
    c AS (SELECT "visitorId", date_trunc('week', (fs AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date AS cw FROM first WHERE fs >= (${q.from}::date - 1) AND fs < (${q.to}::date + 2))
    SELECT c.cw, ((date_trunc('week', (e."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date - c.cw) / 7)::int AS wk, count(DISTINCT e."visitorId") AS c
    FROM site_events e JOIN c ON c."visitorId" = e."visitorId" WHERE e."propertyId" = ${p.id} AND e.type = 'pageview' GROUP BY 1, 2 ORDER BY 1, 2`;
  const by = new Map<string, number[]>();
  for (const r of raw) {
    const key = r.cw.toISOString().slice(0, 10);
    const arr = by.get(key) ?? Array(WEEKS + 1).fill(0);
    if (r.wk >= 0 && r.wk <= WEEKS) arr[r.wk] = n(r.c);
    by.set(key, arr);
  }
  const nowWeek = Date.now();
  const cohorts = [...by.entries()].map(([week, arr]) => {
    const size = arr[0] ?? 0;
    const age = Math.floor((nowWeek - Date.parse(`${week}T00:00:00Z`)) / (7 * 86_400_000));
    // Weeks that have not happened yet are left out instead of shown as zero.
    return { week, size, returned: arr.slice(1, Math.min(WEEKS, age) + 1).map((x) => (size ? x / size : 0)) };
  });
  res.json({ weeks: WEEKS, cohorts } satisfies SiteCohortsDTO);
});

siteAnalyticsRouter.get("/site/properties/:propertyId/insights", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { where } = windowOf(req);
  const w = where(p.id);
  const [rage, errs, speed, forms, devices] = await Promise.all([
    prisma.$queryRaw<{ path: string; sel: string; c: bigint }[]>`SELECT path, props->>'sel' AS sel, count(*) AS c FROM site_events WHERE ${w} AND name = 'rage_click' GROUP BY 1, 2 ORDER BY c DESC LIMIT 1`,
    prisma.$queryRaw<{ msg: string; path: string; c: bigint }[]>`SELECT props->>'msg' AS msg, min(path) AS path, count(*) AS c FROM site_events WHERE ${w} AND name = 'js_error' GROUP BY 1 ORDER BY c DESC LIMIT 1`,
    prisma.$queryRaw<{ path: string; lcp: number; s: bigint }[]>`
      SELECT path, percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'lcp')::float) AS lcp, count(*) AS s FROM site_events
      WHERE ${w} AND name = 'web_vitals' AND props->>'lcp' IS NOT NULL AND path IS NOT NULL GROUP BY 1 HAVING count(*) >= 3 ORDER BY lcp DESC LIMIT 1`,
    prisma.$queryRaw<{ path: string; form: string; starts: bigint; sent: bigint }[]>`
      WITH per AS (SELECT path, props->>'form' AS form, "sessionId", bool_or(name = 'form_submit') AS sent FROM site_events
        WHERE ${w} AND type = 'event' AND name IN ('form_start', 'form_submit') AND props->>'form' IS NOT NULL AND path IS NOT NULL GROUP BY 1, 2, 3)
      SELECT path, form, count(*) AS starts, count(*) FILTER (WHERE sent) AS sent FROM per GROUP BY 1, 2 HAVING count(*) >= 5 ORDER BY (count(*) FILTER (WHERE sent))::float / count(*) ASC LIMIT 1`,
    prisma.$queryRaw<{ device: string; s: bigint; conv: bigint }[]>`
      WITH per AS (SELECT "sessionId", max(device) AS device, bool_or(name IN ('form_submit', 'call_click', 'whatsapp_click', 'call')) AS conv FROM site_events WHERE ${w} AND device IS NOT NULL GROUP BY 1)
      SELECT device, count(*) AS s, count(*) FILTER (WHERE conv) AS conv FROM per GROUP BY 1`,
  ]);
  const out: SiteInsightDTO[] = [];
  if (forms[0]) {
    const f = forms[0];
    const rate = n(f.sent) / n(f.starts);
    const last = await prisma.$queryRaw<{ field: string; c: bigint }[]>`
      WITH done AS (SELECT DISTINCT "sessionId" FROM site_events WHERE ${w} AND name = 'form_submit' AND props->>'form' = ${f.form}),
      last AS (SELECT DISTINCT ON ("sessionId") "sessionId", props->>'field' AS field FROM site_events WHERE ${w} AND name = 'form_field' AND path = ${f.path} AND props->>'form' = ${f.form} AND "sessionId" NOT IN (SELECT "sessionId" FROM done) ORDER BY "sessionId", "createdAt" DESC)
      SELECT field, count(*) AS c FROM last GROUP BY 1 ORDER BY c DESC LIMIT 1`;
    if (rate < 0.6) out.push({ level: rate < 0.3 ? "high" : "medium", tab: "forms", title: `Only ${Math.round(rate * 100)}% finish the “${f.form}” form`, detail: last[0] ? `${n(f.starts) - n(f.sent)} of ${n(f.starts)} visits gave up on ${f.path}. Most stopped at “${last[0].field}”. Try making that field optional or simpler.` : `${n(f.starts) - n(f.sent)} of ${n(f.starts)} visits gave up on ${f.path}.` });
  }
  if (rage[0] && n(rage[0].c) >= 3) out.push({ level: "high", tab: "heatmap", title: `People keep clicking ${rage[0].sel} on ${rage[0].path}`, detail: `${n(rage[0].c)} rage clicks. It probably looks clickable or does not respond. Check the Problems & speed tab and watch a recording.` });
  if (errs[0] && n(errs[0].c) >= 3) out.push({ level: "high", tab: "experience", title: `A site error happened ${n(errs[0].c)} times`, detail: `“${errs[0].msg}” on ${errs[0].path}. Ask your developer to look at it.` });
  if (speed[0] && speed[0].lcp > 2500) out.push({ level: speed[0].lcp > 4000 ? "high" : "medium", tab: "experience", title: `${speed[0].path} loads slowly`, detail: `The typical visitor waits ${(speed[0].lcp / 1000).toFixed(1)}s for the main content. Under 2.5s is good. Large images are the usual cause.` });
  const d = new Map(devices.map((x) => [x.device, { s: n(x.s), r: n(x.conv) / Math.max(1, n(x.s)) }]));
  const m = d.get("mobile");
  const dk = d.get("desktop");
  if (m && dk && m.s >= 30 && dk.s >= 30 && dk.r > 0 && m.r < dk.r * 0.6) out.push({ level: "medium", tab: "overview", title: "Mobile visitors convert much less than desktop", detail: `${Math.round(m.r * 1000) / 10}% on mobile against ${Math.round(dk.r * 1000) / 10}% on desktop. Open the site on a phone and watch mobile recordings.` });
  const order = { high: 0, medium: 1, info: 2 } as const;
  out.sort((a, b) => order[a.level] - order[b.level]);
  res.json(out);
});

// ───────── Links for clients ─────────

const shareDTO = (s: { id: string; token: string; name: string | null; createdAt: Date; expiresAt: Date | null; lastViewedAt: Date | null; allowLeadFeedback: boolean }): SiteShareDTO => ({
  id: s.id,
  token: s.token,
  name: s.name,
  createdAt: s.createdAt.toISOString(),
  expiresAt: s.expiresAt?.toISOString() ?? null,
  lastViewedAt: s.lastViewedAt?.toISOString() ?? null,
  allowLeadFeedback: s.allowLeadFeedback,
});

siteAnalyticsRouter.get("/site/properties/:propertyId/shares", requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  const rows = await prisma.siteShare.findMany({ where: { propertyId: p.id, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { createdAt: "desc" } });
  res.json(rows.map(shareDTO));
});

siteAnalyticsRouter.post("/site/properties/:propertyId/shares", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(createSiteShareSchema, req.body ?? {});
  const p = await propertyOf(req);
  if ((await prisma.siteShare.count({ where: { propertyId: p.id, revokedAt: null } })) >= 20) throw badRequest("This site already has 20 links. Remove one first.");
  const row = await prisma.siteShare.create({
    data: {
      propertyId: p.id,
      token: randomBytes(24).toString("base64url"),
      name: input.name || null,
      allowLeadFeedback: input.allowLeadFeedback ?? false,
      createdById: req.userId,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
    },
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.share_created", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(201).json(shareDTO(row));
});

siteAnalyticsRouter.delete("/site/properties/:propertyId/shares/:shareId", requirePermission("integrations:manage"), async (req, res) => {
  const p = await propertyOf(req);
  const { count } = await prisma.siteShare.updateMany({ where: { id: String(req.params.shareId), propertyId: p.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!count) throw notFound("Link");
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.share_revoked", entityType: "site", entityId: p.id, entityName: p.name, ip: req.ip });
  res.status(204).end();
});

siteAnalyticsRouter.get("/site/properties/:propertyId/leak", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { q, where } = windowOf(req);
  const currency = req.workspace!.currency;
  const ads = await prisma.ad.findMany({
    where: { finalUrl: { contains: p.domain.replace(/:\d+$/, "") }, campaign: { adAccount: { workspaceId: req.workspace!.id, currency } } },
    select: { campaignId: true },
  });
  const campaignIds = [...new Set(ads.map((a) => a.campaignId))];
  const spendRow = campaignIds.length
    ? await prisma.metricDaily.aggregate({ _sum: { spend: true }, where: { level: "CAMPAIGN", entityId: { in: campaignIds }, date: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) } } })
    : null;
  const spend = Number(spendRow?._sum.spend ?? 0);
  const [r] = await prisma.$queryRaw<Record<string, bigint>[]>`
    WITH s AS (
      SELECT "sessionId",
        bool_or(channel = 'paid') AS paid,
        bool_or(name IN ('rage_click', 'js_error')) AS frus,
        bool_or(name = 'form_start') AS fstart,
        bool_or(name IN ('form_submit', 'call_click', 'whatsapp_click', 'call')) AS fsub,
        bool_or(name = 'web_vitals' AND CASE WHEN props->>'lcp' ~ '^[0-9.]+$' THEN (props->>'lcp')::float ELSE 0 END > 4000) AS slow
      FROM site_events WHERE ${where(p.id)} GROUP BY 1),
    t AS (SELECT *, (fstart AND NOT fsub) AS aband, (frus OR (fstart AND NOT fsub) OR slow) AS bad FROM s WHERE paid)
    SELECT count(*) AS paid, count(*) FILTER (WHERE frus) AS frus, count(*) FILTER (WHERE aband) AS aband, count(*) FILTER (WHERE slow) AS slow,
      count(*) FILTER (WHERE bad) AS bad, count(*) FILTER (WHERE bad AND fsub) AS bad_conv, count(*) FILTER (WHERE NOT bad AND fsub) AS ok_conv FROM t`;
  const paid = n(r?.paid);
  const bad = n(r?.bad);
  const costPerVisit = paid > 0 && spend > 0 ? spend / paid : 0;
  const okVisits = paid - bad;
  const okRate = okVisits > 0 ? n(r?.ok_conv) / okVisits : 0;
  const round = (v: number) => Math.round(v * 100) / 100;
  const dto: SiteLeakDTO = {
    currency,
    spend: round(spend),
    paidVisits: paid,
    costPerVisit: round(costPerVisit),
    problems: [
      { key: "frustrated" as const, label: "Clicked in frustration or hit a site error", visits: n(r?.frus) },
      { key: "abandoned" as const, label: "Started a form and gave up", visits: n(r?.aband) },
      { key: "slow" as const, label: "Waited on a slow page", visits: n(r?.slow) },
    ].map((x) => ({ ...x, money: round(x.visits * costPerVisit) })),
    affectedVisits: bad,
    wastedMoney: round(bad * costPerVisit),
    estLeadsLost: Math.max(0, Math.round(bad * okRate - n(r?.bad_conv))),
  };
  res.json(dto);
});

siteAnalyticsRouter.get("/site/properties/:propertyId/mismatch", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const { where } = windowOf(req);
  const ads = await prisma.ad.findMany({
    where: { status: "ACTIVE", finalUrl: { contains: p.domain.replace(/:\d+$/, "") }, campaign: { adAccount: { workspaceId: req.workspace!.id } } },
    select: { id: true, name: true, headline: true, body: true, finalUrl: true, campaign: { select: { name: true } } },
    take: 100,
  });
  const pages = await prisma.$queryRaw<{ path: string; title: string | null; visits: bigint; bounced: bigint }[]>`
    WITH s AS (
      SELECT "sessionId", (array_agg(path ORDER BY "createdAt") FILTER (WHERE type = 'pageview'))[1] AS landing,
        (array_agg(title ORDER BY "createdAt") FILTER (WHERE type = 'pageview' AND title IS NOT NULL))[1] AS title,
        count(*) FILTER (WHERE type = 'pageview') AS views, bool_or(channel = 'paid') AS paid
      FROM site_events WHERE ${where(p.id)} GROUP BY 1)
    SELECT landing AS path, max(title) AS title, count(*) AS visits, count(*) FILTER (WHERE views <= 1) AS bounced
    FROM s WHERE paid AND landing IS NOT NULL GROUP BY 1`;
  const byPath = new Map(pages.map((x) => [x.path.length > 1 ? x.path.replace(/\/+$/, "") : x.path, x]));
  // Read each distinct landing page once (a few at a time, and not more than 20) so the match uses what the page says, not just its title.
  const urls = [...new Set(ads.map((a) => a.finalUrl!).filter((u) => /^https?:\/\//i.test(u)))].slice(0, 20);
  const pageText = new Map<string, PageText | null>();
  for (let i = 0; i < urls.length; i += 5) {
    await Promise.all(urls.slice(i, i + 5).map(async (u) => pageText.set(u, await fetchPageText(u, p.domain))));
  }
  const rows: SiteMismatchDTO["rows"] = ads.flatMap((a) => {
    let path = "/";
    try {
      path = new URL(a.finalUrl!).pathname;
    } catch {
      return [];
    }
    path = path.length > 1 ? path.replace(/\/+$/, "") : path;
    const page = byPath.get(path);
    const adText = `${a.headline ?? ""} ${a.body ?? ""}`;
    const read = pageText.get(a.finalUrl!);
    const fromPage = read ? adPageMatch(adText, pageTextForMatch(read)) : null;
    const match = fromPage ?? (page?.title ? adPageMatch(adText, page.title) : null);
    const source = fromPage ? ("page" as const) : match ? ("title" as const) : undefined;
    const visits = n(page?.visits);
    const bouncePct = visits >= 10 ? Math.round((n(page?.bounced) / visits) * 100) : null;
    const verdict = match === null ? "unknown" : match.score < 40 ? "mismatch" : match.score < 70 ? "weak" : "ok";
    return [{ adId: a.id, adName: a.name, campaignName: a.campaign.name, headline: a.headline, path, pageTitle: read?.title || page?.title || null, source, score: match?.score ?? null, missing: match?.missing ?? [], paidVisits: visits, bouncePct, verdict }];
  });
  rows.sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
  res.json({ rows } satisfies SiteMismatchDTO);
});
