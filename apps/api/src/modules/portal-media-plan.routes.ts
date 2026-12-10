/**
 * Client portal: this month's media plan, when the agency shared it (Media plan → Share with client),
 * with spend so far per line. Mounted under /api/portal/w/:workspaceId after the portal's sign-in and workspace checks.
 */
import { portalMediaPlan } from "@ashniva/core";
import type { PortalWidget } from "@ashniva/shared";
import { Router } from "express";
import { notFound } from "../lib/errors";

export const portalMediaPlanRouter = Router({ mergeParams: true });

const SPEND_WIDGETS: PortalWidget[] = ["spend", "cpl", "leadRoi"];

/** The plan rides with the spend cards: a workspace that shows no spend shows no plan. Null when nothing is shared. */
portalMediaPlanRouter.get("/media-plan", async (req, res) => {
  if (!SPEND_WIDGETS.some((w) => req.portalWidgets?.has(w))) throw notFound("Report");
  res.json({ plan: await portalMediaPlan(req.workspace!.id) });
});
