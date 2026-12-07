/** Profit margin and the "what to do today" list. Mounted under /api/workspaces/:workspaceId after loadWorkspace. */
import { audit, buildToday } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { profitSettingsSchema, type ProfitSettingsDTO } from "@ashniva/shared";
import { Router } from "express";
import { parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const insightsRouter = Router({ mergeParams: true });

insightsRouter.get("/profit-settings", (req, res) => {
  const body: ProfitSettingsDTO = { marginPct: req.workspace!.profitMarginPct };
  res.json(body);
});

insightsRouter.put("/profit-settings", requirePermission("workspaces:manage"), async (req, res) => {
  const input = parse(profitSettingsSchema, req.body);
  const w = await prisma.workspace.update({ where: { id: req.workspace!.id }, data: { profitMarginPct: input.marginPct } });
  await audit({ orgId: w.orgId, workspaceId: w.id, userId: req.userId, action: "workspace.profit_margin_updated", entityType: "workspace", entityId: w.id, entityName: w.name });
  const body: ProfitSettingsDTO = { marginPct: w.profitMarginPct };
  res.json(body);
});

insightsRouter.get("/today", async (req, res) => {
  res.json(await buildToday(req.workspace!));
});
