/**
 * Public REST API (read-only), authenticated with organization API keys:
 *   Authorization: Bearer ak_live_…
 * Mounted at /api/v1.
 */
import { fxContext, isOrgLocked, sha256 } from "@ashniva/core";
import { prisma, type Organization } from "@ashniva/db";
import { PLANS, campaignListQuery, dateRangeQuery, deriveMetrics, type PlanId } from "@ashniva/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { HttpError, badRequest, notFound, parse } from "../lib/errors";
import { convertedByEntity, convertedDaily, metricsByEntity, seriesOf, toCampaignRow, dateFilter, workspaceAccounts } from "./analytics.service";

declare global {
  namespace Express {
    interface Request {
      apiOrg?: Organization;
    }
  }
}

export const publicApiRouter = Router();

async function apiKeyAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.get("authorization") ?? "";
  const secret = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!secret.startsWith("ak_live_")) throw new HttpError(401, "UNAUTHORIZED", "Send your API key as `Authorization: Bearer ak_live_…`.");
  const key = await prisma.apiKey.findUnique({ where: { keyHash: sha256(secret) }, include: { org: true } });
  if (!key || key.revokedAt) throw new HttpError(401, "UNAUTHORIZED", "This API key is invalid or has been revoked.");
  if (!PLANS[key.org.plan as PlanId].features.includes("public_api")) {
    throw new HttpError(402, "FEATURE_LOCKED", "API access requires the Agency plan.");
  }
  if (isOrgLocked(key.org)) throw new HttpError(402, "ORG_LOCKED", "This organization's plan is inactive.");
  req.apiOrg = key.org;
  // Track usage at most once a minute per key.
  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
    void prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  next();
}

publicApiRouter.use(
  rateLimit({
    windowMs: 60_000,
    limit: 120,
    keyGenerator: (req) => req.get("authorization")?.slice(0, 60) ?? ipKeyGenerator(req.ip ?? ""),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Rate limit: 120 requests per minute per key." } },
  }),
  apiKeyAuth,
);

async function workspaceOf(req: Request) {
  const ws = await prisma.workspace.findFirst({ where: { id: req.params.workspaceId as string, orgId: req.apiOrg!.id, archivedAt: null } });
  if (!ws) throw notFound("Workspace");
  const accounts = await workspaceAccounts(ws.id);
  return { ws, accounts, accountIds: accounts.map((a) => a.id) };
}

publicApiRouter.get("/workspaces", async (req, res) => {
  const list = await prisma.workspace.findMany({ where: { orgId: req.apiOrg!.id, archivedAt: null }, orderBy: { createdAt: "asc" } });
  res.json({ data: list.map((w) => ({ id: w.id, name: w.name, currency: w.currency, timezone: w.timezone })) });
});

publicApiRouter.get("/workspaces/:workspaceId/campaigns", async (req, res) => {
  const q = parse(campaignListQuery, req.query);
  const { ws, accounts, accountIds } = await workspaceOf(req);
  const campaigns = await prisma.campaign.findMany({
    where: {
      adAccountId: { in: q.adAccountId ? accountIds.filter((id) => id === q.adAccountId) : accountIds },
      status: q.status ?? { not: "REMOVED" },
      ...(q.search ? { name: { contains: q.search, mode: "insensitive" as const } } : {}),
      ...(q.platform ? { platform: q.platform } : {}),
    },
    include: { adAccount: { select: { id: true, name: true, currency: true } } },
    orderBy: { name: "asc" },
  });
  const where = { level: "CAMPAIGN" as const, entityId: { in: campaigns.map((c) => c.id) }, date: dateFilter(q) };
  const fx = await fxContext(ws.currency, accounts, q);
  const [metrics, converted] = await Promise.all([metricsByEntity(where), convertedByEntity(where, fx, accountIds.filter((id) => fx.converts(id)))]);
  const data = campaigns.map((c) => {
    // `currency` stays the account's, for the budgets; metrics are in the workspace currency whenever a rate exists.
    const totals = converted.get(c.id);
    const row = toCampaignRow(c, totals ? deriveMetrics(totals) : metrics.get(c.id));
    return { ...row, metricsCurrency: fx.converts(c.adAccountId) ? ws.currency : c.adAccount.currency };
  });
  res.json({ range: { from: q.from, to: q.to }, data });
});

publicApiRouter.get("/workspaces/:workspaceId/metrics", async (req, res) => {
  const q = parse(dateRangeQuery.and(z.object({ campaignId: z.string().optional() })), req.query);
  if (Date.parse(q.to) - Date.parse(q.from) > 1100 * 86_400_000) throw badRequest("Ask for at most three years at a time.");
  const { ws, accounts, accountIds } = await workspaceOf(req);
  const where = {
    level: "CAMPAIGN" as const,
    adAccountId: { in: accountIds },
    ...(q.campaignId ? { entityId: q.campaignId } : {}),
    date: dateFilter(q),
  };
  const fx = await fxContext(ws.currency, accounts, q);
  res.json({ range: { from: q.from, to: q.to }, currency: ws.currency, data: seriesOf(await convertedDaily(where, fx), q) });
});
