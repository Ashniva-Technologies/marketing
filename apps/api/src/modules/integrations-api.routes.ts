/**
 * Developer API for Looker Studio and Zapier / Make, mounted at /api/v1 next to the public API.
 * Authenticated with an organization's Developer API key (Authorization: Bearer ak_live_…), Agency plan.
 *
 * Looker Studio (read-only, cursor-paged):
 *   GET /workspaces/:workspaceId/looker/campaign_daily?from&to&page_size&cursor
 *   GET /workspaces/:workspaceId/looker/leads?from&to&include_pii=false&page_size&cursor
 *   GET /workspaces/:workspaceId/looker/site_daily?from&to&page_size&cursor
 *   GET /workspaces/:workspaceId/looker/lead_roi?from&to&page_size&cursor
 * Zapier / Make:
 *   GET /me                                    key check (Zapier's auth test)
 *   POST /hooks, GET /hooks, DELETE /hooks/:id REST hooks (subscribe / list / unsubscribe)
 *   GET /events/:event?workspace_id&limit      polling triggers, newest first
 *   POST /workspaces/:workspaceId/leads        create (or update) a lead
 *   PATCH /leads/:leadId/status                update a lead's status, value, note
 */
import {
  BOOKED_VALUE_ONLY,
  createHookSubscription,
  createLeadViaApi,
  deleteHookSubscription,
  fxContext,
  HookError,
  isOrgLocked,
  listHookSubscriptions,
  pollHookEvents,
  sha256,
  updateLeadStatusViaApi,
} from "@ashniva/core";
import { num, prisma, Prisma, type ApiKey, type Organization } from "@ashniva/db";
import {
  apiLeadStatusSchema,
  decodeCursor,
  encodeCursor,
  HOOK_EVENTS,
  hookSubscribeSchema,
  pagedRangeQuery,
  PLANS,
  type HookEvent,
  type Platform,
  type PlanId,
  isQualifiedStage,
} from "@ashniva/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { HttpError, notFound, parse } from "../lib/errors";
import { workspaceAccounts } from "./analytics.service";

export const integrationsApiRouter = Router();

interface ApiCaller {
  org: Organization;
  key: Pick<ApiKey, "id" | "name">;
}
const callers = new WeakMap<Request, ApiCaller>();
export const caller = (req: Request) => callers.get(req)!;

const limiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  keyGenerator: (req) => `int:${req.get("authorization")?.slice(0, 60) ?? ipKeyGenerator(req.ip ?? "")}`,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Rate limit: 120 requests per minute per key." } },
});

/** Same rules as the public API's key check: a live, unrevoked key of an organization on a plan with API access. */
async function keyAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.get("authorization") ?? "";
  const secret = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!secret.startsWith("ak_live_")) throw new HttpError(401, "UNAUTHORIZED", "Send your API key as `Authorization: Bearer ak_live_…`.");
  const key = await prisma.apiKey.findUnique({ where: { keyHash: sha256(secret) }, include: { org: true } });
  if (!key || key.revokedAt) throw new HttpError(401, "UNAUTHORIZED", "This API key is invalid or has been revoked.");
  if (!PLANS[key.org.plan as PlanId].features.includes("public_api")) throw new HttpError(402, "FEATURE_LOCKED", "API access requires the Agency plan.");
  if (isOrgLocked(key.org)) throw new HttpError(402, "ORG_LOCKED", "This organization's plan is inactive.");
  callers.set(req, { org: key.org, key: { id: key.id, name: key.name } });
  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
    void prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  next();
}

export const authed = [limiter, keyAuth] as const;

function hookError(err: unknown): never {
  if (err instanceof HookError) throw new HttpError(err.status, err.status === 404 ? "NOT_FOUND" : err.status === 409 ? "CONFLICT" : err.status === 422 ? "VALIDATION_ERROR" : "BAD_REQUEST", err.message);
  throw err;
}

export async function workspaceOf(req: Request) {
  const ws = await prisma.workspace.findFirst({ where: { id: String(req.params.workspaceId), orgId: caller(req).org.id, archivedAt: null } });
  if (!ws) throw notFound("Workspace");
  return ws;
}

const page = <T>(rows: T[], offset: number, size: number) => ({ data: rows.slice(0, size), next_cursor: rows.length > size ? encodeCursor(offset + size) : null });
const r2 = (n: number) => Math.round(n * 100) / 100;
const day = (d: Date) => d.toISOString().slice(0, 10);

// ───────── Key check ─────────

integrationsApiRouter.get("/me", ...authed, async (req, res) => {
  const { org, key } = caller(req);
  const workspaces = await prisma.workspace.findMany({ where: { orgId: org.id, archivedAt: null }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  res.json({ organization: { id: org.id, name: org.name }, key: { name: key.name }, workspaces });
});

// ───────── Looker Studio datasets ─────────

/** Daily campaign metrics. Money is in the workspace currency when an exchange rate exists (see `currency`). */
integrationsApiRouter.get("/workspaces/:workspaceId/looker/campaign_daily", ...authed, async (req, res) => {
  const q = parse(pagedRangeQuery, req.query);
  const ws = await workspaceOf(req);
  const offset = decodeCursor(q.cursor);
  const accounts = await workspaceAccounts(ws.id);
  const fx = await fxContext(ws.currency, accounts, { from: q.from, to: q.to });
  const rows = await prisma.metricDaily.findMany({
    where: { level: "CAMPAIGN", adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    skip: offset,
    take: q.page_size + 1,
  });
  const ids = [...new Set(rows.map((r) => r.campaignId))];
  const campaigns = new Map(
    (await prisma.campaign.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, externalId: true, adAccount: { select: { id: true, name: true, currency: true } } } })).map((c) => [c.id, c]),
  );
  const data = rows.map((m) => {
    const c = campaigns.get(m.campaignId);
    const f = fx.accountFactor(m.adAccountId, m.date);
    const spend = r2(num(m.spend) * f);
    return {
      date: day(m.date),
      platform: m.platform,
      ad_account_id: m.adAccountId,
      ad_account_name: c?.adAccount.name ?? null,
      campaign_id: m.campaignId,
      campaign_external_id: c?.externalId ?? null,
      campaign_name: c?.name ?? null,
      impressions: m.impressions,
      clicks: m.clicks,
      spend,
      conversions: num(m.conversions),
      conversion_value: r2(num(m.conversionValue) * f),
      video_views: m.videoViews,
      currency: fx.converts(m.adAccountId) ? ws.currency : (c?.adAccount.currency ?? ws.currency),
    };
  });
  res.json(page(data, offset, q.page_size));
});

/** Leads by day. Contact details only with include_pii=true. */
integrationsApiRouter.get("/workspaces/:workspaceId/looker/leads", ...authed, async (req, res) => {
  const q = parse(pagedRangeQuery.and(z.object({ include_pii: z.enum(["true", "false"]).default("false") })), req.query);
  const ws = await workspaceOf(req);
  const offset = decodeCursor(q.cursor);
  const pii = q.include_pii === "true";
  const leads = await prisma.lead.findMany({
    where: { workspaceId: ws.id, createdTime: { gte: new Date(`${q.from}T00:00:00Z`), lt: new Date(Date.parse(`${q.to}T00:00:00Z`) + 86_400_000) } },
    orderBy: [{ createdTime: "asc" }, { id: "asc" }],
    skip: offset,
    take: q.page_size + 1,
  });
  const data = leads.map((l) => ({
    id: l.id,
    date: day(l.createdTime),
    submitted_at: l.createdTime.toISOString(),
    platform: l.platform ?? "CRM",
    source: l.source,
    campaign_id: l.campaignId,
    campaign_name: l.campaignName,
    ad_group_name: l.adGroupName,
    ad_name: l.adName,
    form_name: l.formName,
    status: l.status,
    quality: l.quality,
    is_organic: l.isOrganic,
    value: l.value == null ? null : num(l.value),
    score: l.score,
    currency: ws.currency,
    ...(pii ? { name: l.name, email: l.email, phone: l.phone } : {}),
  }));
  res.json(page(data, offset, q.page_size));
});

/** Website traffic by day, site, channel and ad tags (from the tracking script). */
integrationsApiRouter.get("/workspaces/:workspaceId/looker/site_daily", ...authed, async (req, res) => {
  const q = parse(pagedRangeQuery, req.query);
  const ws = await workspaceOf(req);
  const offset = decodeCursor(q.cursor);
  const properties = await prisma.siteProperty.findMany({ where: { workspaceId: ws.id }, select: { id: true, name: true, domain: true } });
  if (!properties.length) return void res.json({ data: [], next_cursor: null });
  const names = new Map(properties.map((p) => [p.id, p]));
  const from = new Date(`${q.from}T00:00:00Z`);
  const to = new Date(Date.parse(`${q.to}T00:00:00Z`) + 86_400_000);
  const rows = await prisma.$queryRaw<
    { day: Date; propertyId: string; channel: string | null; utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; pageviews: bigint; events: bigint; sessions: bigint; visitors: bigint }[]
  >`SELECT date_trunc('day', "createdAt") AS day, "propertyId", channel, "utmSource", "utmMedium", "utmCampaign",
        count(*) FILTER (WHERE type = 'pageview') AS pageviews,
        count(*) FILTER (WHERE type <> 'pageview') AS events,
        count(DISTINCT "sessionId") AS sessions,
        count(DISTINCT "visitorId") AS visitors
      FROM "site_events"
      WHERE "propertyId" IN (${Prisma.join(properties.map((p) => p.id))}) AND "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY 1, 2, 3, 4, 5, 6
      ORDER BY 1, 2, 3 NULLS FIRST, 4 NULLS FIRST, 5 NULLS FIRST, 6 NULLS FIRST
      LIMIT ${q.page_size + 1} OFFSET ${offset}`;
  const data = rows.map((r) => ({
    date: day(r.day),
    site_id: r.propertyId,
    site_name: names.get(r.propertyId)?.name ?? null,
    site_domain: names.get(r.propertyId)?.domain ?? null,
    channel: r.channel ?? "direct",
    utm_source: r.utmSource,
    utm_medium: r.utmMedium,
    utm_campaign: r.utmCampaign,
    pageviews: Number(r.pageviews),
    events: Number(r.events),
    sessions: Number(r.sessions),
    visitors: Number(r.visitors),
  }));
  res.json(page(data, offset, q.page_size));
});

/** Spend → leads → won leads → revenue per campaign for the range (the Lead ROI report). */
integrationsApiRouter.get("/workspaces/:workspaceId/looker/lead_roi", ...authed, async (req, res) => {
  const q = parse(pagedRangeQuery, req.query);
  const ws = await workspaceOf(req);
  const offset = decodeCursor(q.cursor);
  const accounts = await workspaceAccounts(ws.id);
  const fx = await fxContext(ws.currency, accounts, { from: q.from, to: q.to });
  const createdTime = { gte: new Date(`${q.from}T00:00:00Z`), lt: new Date(Date.parse(`${q.to}T00:00:00Z`) + 86_400_000) };
  const leadWhere = { workspaceId: ws.id, createdTime, quality: { not: "SPAM" as const }, isPartial: false };
  const [spendRows, leadRows, bookedRows] = await Promise.all([
    prisma.metricDaily.findMany({
      where: { level: "CAMPAIGN", adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) } },
      select: { campaignId: true, adAccountId: true, platform: true, date: true, spend: true },
    }),
    prisma.lead.groupBy({
      by: ["campaignId", "campaignName", "platform", "status"],
      where: leadWhere,
      _count: { _all: true },
      _sum: { netCollections: true },
    }),
    prisma.lead.groupBy({ by: ["campaignId", "campaignName", "platform"], where: { ...leadWhere, ...BOOKED_VALUE_ONLY }, _sum: { value: true } }),
  ]);
  type Row = { campaign_id: string | null; campaign_name: string; platform: Platform | "CRM"; spend: number; leads: number; qualified: number; won: number; revenue: number };
  const rows = new Map<string, Row>();
  const ids = [...new Set([...spendRows.map((m) => m.campaignId), ...leadRows.flatMap((l) => (l.campaignId ? [l.campaignId] : []))])];
  const names = new Map((await prisma.campaign.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  const rowFor = (id: string | null, name: string | null, platform: Platform | null) => {
    const key = id ?? `name:${name ?? ""}`;
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { campaign_id: id, campaign_name: (id ? names.get(id) : null) ?? name ?? "No campaign", platform: platform ?? "CRM", spend: 0, leads: 0, qualified: 0, won: 0, revenue: 0 }));
    return r;
  };
  for (const m of spendRows) rowFor(m.campaignId, null, m.platform).spend += num(m.spend) * fx.accountFactor(m.adAccountId, m.date);
  for (const l of leadRows) {
    const r = rowFor(l.campaignId, l.campaignName, l.platform);
    r.leads += l._count._all;
    if (isQualifiedStage(l.status)) r.qualified += l._count._all;
    if (l.status === "WON") r.won += l._count._all;
    r.revenue += num(l._sum.netCollections);
  }
  for (const l of bookedRows) rowFor(l.campaignId, l.campaignName, l.platform).revenue += num(l._sum.value);
  const all = [...rows.values()]
    .filter((r) => r.spend > 0 || r.leads > 0)
    .map((r) => ({
      from: q.from,
      to: q.to,
      ...r,
      spend: r2(r.spend),
      revenue: r2(r.revenue),
      cost_per_lead: r.spend > 0 && r.leads > 0 ? r2(r.spend / r.leads) : null,
      cost_per_won: r.spend > 0 && r.won > 0 ? r2(r.spend / r.won) : null,
      roas: r.spend > 0 ? r2(r.revenue / r.spend) : null,
      currency: ws.currency,
    }))
    .sort((a, b) => b.spend - a.spend || b.leads - a.leads || a.campaign_name.localeCompare(b.campaign_name) || String(a.campaign_id).localeCompare(String(b.campaign_id)));
  res.json(page(all.slice(offset), offset, q.page_size));
});

// ───────── Zapier / Make: REST hooks ─────────

integrationsApiRouter.post("/hooks", ...authed, async (req, res) => {
  const input = parse(hookSubscribeSchema, req.body);
  const { org, key } = caller(req);
  const sub = await createHookSubscription(org.id, key.id, input).catch(hookError);
  res.status(201).json(sub);
});

integrationsApiRouter.get("/hooks", ...authed, async (req, res) => {
  res.json({ data: await listHookSubscriptions(caller(req).org.id) });
});

integrationsApiRouter.delete("/hooks/:id", ...authed, async (req, res) => {
  if (!(await deleteHookSubscription(caller(req).org.id, String(req.params.id)))) throw notFound("Subscription");
  res.status(204).end();
});

// ───────── Polling triggers ─────────

const pollQuery = z.object({
  workspace_id: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

integrationsApiRouter.get("/events/:event", ...authed, async (req, res) => {
  const event = String(req.params.event);
  if (!(HOOK_EVENTS as readonly string[]).includes(event)) throw new HttpError(404, "NOT_FOUND", `Unknown event. Use one of: ${HOOK_EVENTS.join(", ")}.`);
  const q = parse(pollQuery, req.query);
  const { org } = caller(req);
  if (q.workspace_id && !(await prisma.workspace.findFirst({ where: { id: q.workspace_id, orgId: org.id }, select: { id: true } }))) throw notFound("Workspace");
  res.json({ data: await pollHookEvents(org.id, event as HookEvent, { workspaceId: q.workspace_id ?? null, limit: q.limit }) });
});

// ───────── Actions ─────────

integrationsApiRouter.post("/workspaces/:workspaceId/leads", ...authed, async (req, res) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) throw new HttpError(422, "VALIDATION_ERROR", "Send the lead as a JSON object.");
  const ws = await workspaceOf(req);
  const result = await createLeadViaApi(caller(req).org.id, ws.id, req.body as Record<string, unknown>).catch(hookError);
  res.status(result.outcome === "created" ? 201 : 200).json(result);
});

integrationsApiRouter.patch("/leads/:leadId/status", ...authed, async (req, res) => {
  const input = parse(apiLeadStatusSchema, req.body);
  const { org, key } = caller(req);
  res.json(await updateLeadStatusViaApi(org.id, String(req.params.leadId), input, key.name).catch(hookError));
});
