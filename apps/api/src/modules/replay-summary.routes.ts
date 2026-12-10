/**
 * AI read-outs of session recordings: one visit, and "why people leave" one page across recent visits.
 * Cached; anyone who can see the recordings can read them, managers and up can force a rewrite.
 * Mounted under the workspace router.
 */
import { ReplaySummaryError, pageLeaveSummary, replaySessionSummary, replaySummaryDTO } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { can, pageSummaryQuery, replaySummaryQuery, type ReplaySummaryDTO } from "@ashniva/shared";
import { Router, type Request } from "express";
import { HttpError, forbidden, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { aiLimiter } from "./ai.routes";

export const replaySummaryRouter = Router({ mergeParams: true });

async function siteOf(req: Request) {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null }, select: { id: true } });
  if (!p) throw notFound("Site");
  return p;
}

const who = (req: Request) => ({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId });

function checkRefresh(req: Request, refresh: boolean) {
  if (refresh && !(req.membership && can(req.membership.role, "campaigns:edit"))) throw forbidden("Only managers and above can rewrite a summary.");
}

const mapped = (err: unknown) => (err instanceof ReplaySummaryError ? new HttpError(err.status, err.status === 404 ? "NOT_FOUND" : "RATE_LIMITED", err.message) : err);

replaySummaryRouter.get("/site/properties/:propertyId/replays/:sessionId/summary", aiLimiter, requirePermission("data:view"), async (req, res) => {
  const q = parse(replaySummaryQuery, req.query);
  checkRefresh(req, q.refresh);
  const site = await siteOf(req);
  try {
    const row = await replaySessionSummary(who(req), site.id, String(req.params.sessionId), { language: q.language, refresh: q.refresh });
    res.json(replaySummaryDTO(row) satisfies ReplaySummaryDTO);
  } catch (err) {
    throw mapped(err);
  }
});

replaySummaryRouter.get("/site/properties/:propertyId/page-summary", aiLimiter, requirePermission("data:view"), async (req, res) => {
  const q = parse(pageSummaryQuery, req.query);
  checkRefresh(req, q.refresh);
  const site = await siteOf(req);
  try {
    const row = await pageLeaveSummary(who(req), site.id, q.path, { language: q.language, refresh: q.refresh });
    res.json(replaySummaryDTO(row) satisfies ReplaySummaryDTO);
  } catch (err) {
    throw mapped(err);
  }
});
