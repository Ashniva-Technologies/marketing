/**
 * Tired ads (creative fatigue) and AI copy variants for them, which a person can put into the campaign
 * builder as a draft. Nothing here publishes anything. Mounted under the workspace router.
 */
import { AiError, VariantError, audit, createVariantDraft, generateAdVariants, generateVariantImage, listFatiguedAds, refreshWorkspaceFatigue } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { variantDraftSchema, variantImageSchema, variantRequestSchema, type AdVariantsDTO, type FatiguedAdDTO, type VariantDraftResponse, type VariantImageDTO } from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { HttpError, notFound, parse } from "../lib/errors";
import { requireFeature, requirePermission } from "../middleware/auth";
import { aiLimiter } from "./ai.routes";

export const creativeFatigueRouter = Router({ mergeParams: true });

/** A workspace is re-checked at most this often on page loads (the worker checks every few hours anyway). */
const REFRESH_EVERY_MS = 10 * 60 * 1000;
const lastRefresh = new Map<string, number>();

const listQuery = z.object({ campaignId: z.string().max(60).optional(), refresh: z.preprocess((v) => v === true || v === "true" || v === "1", z.boolean()) });

creativeFatigueRouter.get("/creatives/fatigue", requirePermission("data:view"), async (req, res) => {
  const q = parse(listQuery, req.query);
  const ws = req.workspace!.id;
  if (q.campaignId) {
    const c = await prisma.campaign.findFirst({ where: { id: q.campaignId, adAccount: { workspaceId: ws } }, select: { id: true } });
    if (!c) throw notFound("Campaign");
  }
  if (q.refresh || Date.now() - (lastRefresh.get(ws) ?? 0) > REFRESH_EVERY_MS) {
    await refreshWorkspaceFatigue(ws);
    lastRefresh.set(ws, Date.now());
  }
  res.json((await listFatiguedAds(ws, { campaignId: q.campaignId })) satisfies FatiguedAdDTO[]);
});

function mapped(err: unknown) {
  if (err instanceof VariantError) return new HttpError(err.status, err.status === 404 ? "NOT_FOUND" : err.status === 422 ? "UNSUPPORTED" : err.status === 503 ? "AI_IMAGES_OFF" : "AI_ERROR", err.message);
  if (err instanceof AiError) return new HttpError(err.status, err.code, err.message);
  return err;
}

creativeFatigueRouter.post(
  "/creatives/fatigue/:adId/variants",
  aiLimiter,
  requirePermission("campaigns:edit"),
  requireFeature("ai_assistant"),
  async (req, res) => {
    const input = parse(variantRequestSchema, req.body ?? {});
    try {
      const out: AdVariantsDTO = await generateAdVariants({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId }, String(req.params.adId), input);
      res.json(out);
    } catch (err) {
      throw mapped(err);
    }
  },
);

/** One AI image for a variant, saved to the creative library. Only when the platform turned image generation on. */
creativeFatigueRouter.post(
  "/creatives/fatigue/:adId/variants/image",
  aiLimiter,
  requirePermission("campaigns:edit"),
  requireFeature("ai_assistant"),
  async (req, res) => {
    const input = parse(variantImageSchema, req.body ?? {});
    try {
      const out: VariantImageDTO = await generateVariantImage({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId ?? null }, String(req.params.adId), input);
      await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "creative.ai_image", entityType: "creative", entityId: out.creativeId, entityName: out.name, ip: req.ip });
      res.status(201).json(out);
    } catch (err) {
      throw mapped(err);
    }
  },
);

creativeFatigueRouter.post("/creatives/fatigue/:adId/variants/draft", requirePermission("campaigns:edit"), requireFeature("campaign_builder"), async (req, res) => {
  const input = parse(variantDraftSchema, req.body ?? {});
  try {
    const out: VariantDraftResponse = await createVariantDraft({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId! }, String(req.params.adId), input);
    await audit({
      orgId: req.org!.id,
      workspaceId: req.workspace!.id,
      userId: req.userId,
      action: "creative.variants_draft",
      entityType: "ad",
      entityId: String(req.params.adId),
      changes: { draftId: { from: null, to: out.draftId }, variants: { from: null, to: input.variants.length } },
      ip: req.ip,
    });
    res.status(201).json(out);
  } catch (err) {
    throw mapped(err);
  }
});
