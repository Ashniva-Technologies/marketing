/**
 * Client portal: the month's goals and progress (Settings → Client updates → Goals), shown with the summary cards.
 * Mounted under /api/portal/w/:workspaceId after the portal's sign-in and workspace checks.
 */
import { workspaceGoalProgress } from "@ashniva/core";
import type { PortalWidget } from "@ashniva/shared";
import { Router } from "express";
import { notFound } from "../lib/errors";

export const portalGoalsRouter = Router({ mergeParams: true });

const SUMMARY_WIDGETS: PortalWidget[] = ["spend", "leads", "cpl", "leadRoi"];

/** Goals ride on the summary cards: a workspace that shows none of them shows no goals. Null when no goals are set. */
portalGoalsRouter.get("/goals", async (req, res) => {
  if (!SUMMARY_WIDGETS.some((w) => req.portalWidgets?.has(w))) throw notFound("Report");
  res.json({ progress: await workspaceGoalProgress(req.workspace!.id) });
});
