/**
 * Predicted lead value: the workspace model's status, its "send predicted value to ad platforms" settings and
 * "Retrain now". Scoring itself runs in the worker (lead-scoring.ts in @ashniva/core).
 */
import { audit, retrainWorkspace, scoringOverview } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { leadScoringSettingsSchema } from "@ashniva/shared";
import { Router } from "express";
import { badRequest, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

/** Mounted under /api/workspaces/:workspaceId after loadWorkspace. */
export const leadScoringRouter = Router({ mergeParams: true });

leadScoringRouter.get("/lead-scoring", requirePermission("data:view"), async (req, res) => {
  res.json(await scoringOverview(req.workspace!.id));
});

leadScoringRouter.patch("/lead-scoring", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(leadScoringSettingsSchema, req.body);
  const before = await prisma.leadScoreModel.findUnique({ where: { workspaceId: req.workspace!.id } });
  await prisma.leadScoreModel.upsert({ where: { workspaceId: req.workspace!.id }, create: { workspaceId: req.workspace!.id, ...input }, update: input });
  const changes = Object.fromEntries(
    Object.entries(input).flatMap(([k, v]) => {
      const was = before ? (before as unknown as Record<string, unknown>)[k] : undefined;
      return was === v ? [] : [[k, { from: was ?? null, to: v }]];
    }),
  );
  if (Object.keys(changes).length) {
    await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_scoring.settings_changed", entityType: "lead_scoring", entityId: req.workspace!.id, entityName: "Predicted lead value", changes, ip: req.ip });
  }
  res.json(await scoringOverview(req.workspace!.id));
});

/** Trains on this workspace's labeled leads now and rescores open leads (the worker also does this every night). */
leadScoringRouter.post("/lead-scoring/retrain", requirePermission("leads:manage"), async (req, res) => {
  const result = await retrainWorkspace(req.workspace!.id);
  if (!result) throw badRequest("Training is already running. Try again in a minute.");
  res.json(await scoringOverview(req.workspace!.id));
});
