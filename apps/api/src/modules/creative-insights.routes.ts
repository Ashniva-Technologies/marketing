/**
 * Creative analytics (tags per ad creative, performance by tag, "what works") and competitor ads from the Meta
 * Ad Library. Mounted under the workspace router. Reading needs data:view; tagging, edits and competitor
 * changes need campaigns:edit (AI tagging also the ai_assistant plan feature).
 */
import {
  CompetitorError,
  CreativeInsightsError,
  CreativeTagError,
  audit,
  compareCreativeTags,
  createCompetitor,
  deleteCompetitor,
  enqueueCreativeTagging,
  ensureTaggings,
  getCreativeInsights,
  importOnboardingCompetitors,
  listCompetitorAds,
  listCompetitors,
  listTaggedAds,
  refreshWorkspaceCompetitors,
  setAutoTag,
  setManualAdTags,
  setManualCompetitorTags,
  updateCompetitor,
} from "@ashniva/core";
import { prisma } from "@ashniva/db";
import {
  competitorInputSchema,
  competitorPatchSchema,
  creativeCompareQuerySchema,
  creativeInsightsQuerySchema,
  creativeTagRunSchema,
  creativeTagsEditSchema,
  type CompetitorAdDTO,
  type CompetitorRefreshDTO,
  type CompetitorsDTO,
  type CreativeCompareDTO,
  type CreativeInsightsDTO,
  type CreativeTagRunDTO,
  type TaggedAdDTO,
} from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { HttpError, parse } from "../lib/errors";
import { requireFeature, requirePermission } from "../middleware/auth";
import { aiLimiter } from "./ai.routes";

export const creativeInsightsRouter = Router({ mergeParams: true });

function mapped(err: unknown) {
  if (err instanceof CreativeTagError || err instanceof CreativeInsightsError || err instanceof CompetitorError) {
    const code = err.status === 404 ? "NOT_FOUND" : err.status === 409 ? "CONFLICT" : "VALIDATION_ERROR";
    return new HttpError(err.status, code, err.message);
  }
  return err;
}

const ctx = (req: { org?: { id: string }; workspace?: { id: string }; userId?: string; ip?: string }) => ({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, ip: req.ip });

// ───────── Creative analytics ─────────

creativeInsightsRouter.get("/creative-insights", requirePermission("data:view"), async (req, res) => {
  const q = parse(creativeInsightsQuerySchema, req.query);
  res.json((await getCreativeInsights(req.workspace!.id, q)) satisfies CreativeInsightsDTO);
});

creativeInsightsRouter.get("/creative-insights/compare", requirePermission("data:view"), async (req, res) => {
  const q = parse(creativeCompareQuerySchema, req.query);
  try {
    res.json((await compareCreativeTags(req.workspace!.id, q)) satisfies CreativeCompareDTO);
  } catch (err) {
    throw mapped(err);
  }
});

creativeInsightsRouter.get("/creative-insights/ads", requirePermission("data:view"), async (req, res) => {
  const q = parse(creativeInsightsQuerySchema, req.query);
  res.json((await listTaggedAds(req.workspace!.id, q)) satisfies TaggedAdDTO[]);
});

/** Queues AI tags for ads that spent recently and competitor ads (the worker does the calls). */
creativeInsightsRouter.post("/creative-insights/tag", aiLimiter, requirePermission("campaigns:edit"), requireFeature("ai_assistant"), async (req, res) => {
  const input = parse(creativeTagRunSchema, req.body ?? {});
  const c = ctx(req);
  const { pending } = await ensureTaggings(c.workspaceId, { retag: input.retag });
  const done = await prisma.creativeTagging.count({ where: { workspaceId: c.workspaceId, status: "DONE" } });
  if (pending) await enqueueCreativeTagging(c.workspaceId, c.userId ?? null, input.retag);
  const settings = await prisma.creativeInsightsSettings.findUnique({ where: { workspaceId: c.workspaceId }, select: { autoTag: true } });
  await audit({ ...c, action: "creative.tags_requested", entityType: "workspace", entityId: c.workspaceId, changes: { queued: { from: null, to: pending }, retag: { from: null, to: input.retag } } });
  res.status(202).json({ queued: pending, alreadyTagged: done, autoTag: settings?.autoTag ?? false } satisfies CreativeTagRunDTO);
});

creativeInsightsRouter.put("/creative-insights/settings", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(z.object({ autoTag: z.boolean() }), req.body ?? {});
  const c = ctx(req);
  const before = await prisma.creativeInsightsSettings.findUnique({ where: { workspaceId: c.workspaceId }, select: { autoTag: true } });
  const s = await setAutoTag(c.workspaceId, input.autoTag, c.userId ?? null);
  await audit({ ...c, action: "creative.auto_tag_updated", entityType: "workspace", entityId: c.workspaceId, changes: { autoTag: { from: before?.autoTag ?? false, to: s.autoTag } } });
  res.json({ autoTag: s.autoTag });
});

creativeInsightsRouter.patch("/creative-insights/ads/:adId/tags", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(creativeTagsEditSchema, req.body ?? {});
  const c = ctx(req);
  try {
    const r = await setManualAdTags(c.workspaceId, String(req.params.adId), input.tags, c.userId!);
    await audit({ ...c, action: "creative.tags_edited", entityType: "ad", entityId: r.ad.id, entityName: r.ad.name, changes: { tags: { from: r.before, to: r.tags } } });
    res.json({ adId: r.ad.id, tags: r.tags, source: "MANUAL" });
  } catch (err) {
    throw mapped(err);
  }
});

// ───────── Competitors ─────────

creativeInsightsRouter.get("/competitors", requirePermission("data:view"), async (req, res) => {
  res.json((await listCompetitors(req.workspace!.id)) satisfies CompetitorsDTO);
});

const adsQuery = z.object({
  competitorId: z.string().max(40).optional(),
  new: z.preprocess((v) => v === "true" || v === "1", z.boolean()).optional(),
  active: z.preprocess((v) => v === "true" || v === "1", z.boolean()).optional(),
  limit: z.coerce.number().int().min(1).max(300).optional(),
});

creativeInsightsRouter.get("/competitors/ads", requirePermission("data:view"), async (req, res) => {
  const q = parse(adsQuery, req.query);
  try {
    res.json((await listCompetitorAds(req.workspace!.id, { competitorId: q.competitorId, onlyNew: q.new, activeOnly: q.active, limit: q.limit })) satisfies CompetitorAdDTO[]);
  } catch (err) {
    throw mapped(err);
  }
});

creativeInsightsRouter.post("/competitors", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(competitorInputSchema, req.body ?? {});
  const c = ctx(req);
  try {
    const comp = await createCompetitor(c.workspaceId, input, c.userId ?? null);
    await audit({ ...c, action: "competitor.created", entityType: "competitor", entityId: comp.id, entityName: comp.name, changes: { countries: { from: null, to: comp.countries }, pageIds: { from: null, to: comp.pageIds } } });
    res.status(201).json({ id: comp.id });
  } catch (err) {
    throw mapped(err);
  }
});

creativeInsightsRouter.post("/competitors/import-onboarding", requirePermission("campaigns:edit"), async (req, res) => {
  const c = ctx(req);
  const created = await importOnboardingCompetitors(c.workspaceId, c.userId ?? null);
  for (const comp of created) await audit({ ...c, action: "competitor.created", entityType: "competitor", entityId: comp.id, entityName: comp.name, changes: { source: { from: null, to: "ONBOARDING" } } });
  res.status(201).json({ imported: created.length });
});

/** Checks the Ad Library now; at most once per 10 minutes per workspace (the worker checks daily anyway). */
const lastRefresh = new Map<string, number>();
const REFRESH_EVERY_MS = 10 * 60 * 1000;

creativeInsightsRouter.post("/competitors/refresh", requirePermission("campaigns:edit"), async (req, res) => {
  const ws = req.workspace!.id;
  const last = lastRefresh.get(ws) ?? 0;
  if (Date.now() - last < REFRESH_EVERY_MS) {
    throw new HttpError(429, "RATE_LIMITED", `Competitors were checked a moment ago. Try again in ${Math.ceil((REFRESH_EVERY_MS - (Date.now() - last)) / 60_000)} min.`);
  }
  lastRefresh.set(ws, Date.now());
  const out: CompetitorRefreshDTO = await refreshWorkspaceCompetitors(ws);
  res.json(out);
});

creativeInsightsRouter.patch("/competitors/:id", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(competitorPatchSchema, req.body ?? {});
  const c = ctx(req);
  try {
    const { before, after } = await updateCompetitor(c.workspaceId, String(req.params.id), input);
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of ["name", "website", "pageIds", "searchTerms", "countries", "active"] as const) {
      if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) changes[k] = { from: before[k], to: after[k] };
    }
    await audit({ ...c, action: "competitor.updated", entityType: "competitor", entityId: after.id, entityName: after.name, changes });
    res.json({ id: after.id });
  } catch (err) {
    throw mapped(err);
  }
});

creativeInsightsRouter.delete("/competitors/:id", requirePermission("campaigns:edit"), async (req, res) => {
  const c = ctx(req);
  try {
    const comp = await deleteCompetitor(c.workspaceId, String(req.params.id));
    await audit({ ...c, action: "competitor.deleted", entityType: "competitor", entityId: comp.id, entityName: comp.name });
    res.status(204).end();
  } catch (err) {
    throw mapped(err);
  }
});

creativeInsightsRouter.patch("/competitors/ads/:id/tags", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(creativeTagsEditSchema, req.body ?? {});
  const c = ctx(req);
  try {
    const r = await setManualCompetitorTags(c.workspaceId, String(req.params.id), input.tags, c.userId!);
    await audit({ ...c, action: "competitor.ad_tags_edited", entityType: "competitor_ad", entityId: String(req.params.id), changes: { tags: { from: r.before, to: r.tags } } });
    res.json({ id: String(req.params.id), tags: r.tags, source: "MANUAL" });
  } catch (err) {
    throw mapped(err);
  }
});

