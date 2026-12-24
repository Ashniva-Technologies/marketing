/**
 * The AI weekly summary card on a site's Overview: read it (written on first view and cached per week),
 * and regenerate it (managers and up, a few times a week). Summaries are always in English; the settings
 * call stays for pages opened before that and turns an old language choice back to English.
 */
import { SummaryRateLimitError, audit, siteWeeklySummary, summaryDTO } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { can, siteSummarySettingsSchema, type SiteAiSummaryDTO } from "@ashniva/shared";
import { Router, type Request } from "express";
import { HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const siteAiSummaryRouter = Router({ mergeParams: true });

async function propertyOf(req: Request) {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw notFound("Site");
  return p;
}

const mayRegenerate = (req: Request) => Boolean(req.membership && can(req.membership.role, "campaigns:edit"));

const dto = (req: Request, row: Parameters<typeof summaryDTO>[0]): SiteAiSummaryDTO => {
  const out = summaryDTO(row);
  return mayRegenerate(req) ? out : { ...out, canRegenerate: false };
};

siteAiSummaryRouter.get("/site/properties/:propertyId/ai-summary", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const row = await siteWeeklySummary(p.id, { userId: req.userId });
  res.json(dto(req, row));
});

siteAiSummaryRouter.post("/site/properties/:propertyId/ai-summary/regenerate", requirePermission("campaigns:edit"), async (req, res) => {
  const p = await propertyOf(req);
  try {
    const row = await siteWeeklySummary(p.id, { regenerate: true, userId: req.userId });
    res.json(dto(req, row));
  } catch (err) {
    if (err instanceof SummaryRateLimitError) throw new HttpError(429, "RATE_LIMITED", err.message);
    throw err;
  }
});

siteAiSummaryRouter.put("/site/properties/:propertyId/ai-summary/settings", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(siteSummarySettingsSchema, req.body ?? {});
  const p = await propertyOf(req);
  if (p.summaryLanguage !== input.language) {
    await prisma.siteProperty.update({ where: { id: p.id }, data: { summaryLanguage: input.language } });
    await audit({
      orgId: req.org!.id,
      workspaceId: req.workspace!.id,
      userId: req.userId,
      action: "site.summary_language",
      entityType: "site",
      entityId: p.id,
      entityName: p.name,
      changes: { summaryLanguage: { from: p.summaryLanguage, to: input.language } },
      ip: req.ip,
    });
  }
  // A summary saved in another language is rewritten (not counted as a regeneration).
  const row = await siteWeeklySummary(p.id, { userId: req.userId });
  res.json(dto(req, row));
});
