/**
 * The client's side of feedback (NPS), the change log and meeting decks, in the white-label client portal.
 * Mounted on the portal's signed-in workspace router (/api/portal/w/:workspaceId/…), so the host, session and
 * workspace checks of portal.routes.ts have already run.
 *
 *  - GET/POST /feedback: the open survey for this person (Client updates contact or Client user), answered in the portal.
 *  - GET /changes: the change log entries the agency left visible (no people, no automation internals).
 *  - GET /decks, /decks/:id/download: meeting decks the agency shared in the portal.
 */
import { answerFeedback, feedbackPublicDTO, openFeedbackFor, portalChanges, portalDecks } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { feedbackAnswerSchema, type PortalFeedbackDTO } from "@ashniva/shared";
import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { HttpError, forbidden, notFound, parse } from "../lib/errors";
import { sendDeck } from "./client-health.routes";

export const portalClientHealthRouter = Router({ mergeParams: true });

const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many changes at once. Please wait a few minutes and try again." } },
});

async function me(userId: string) {
  return prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true } });
}

portalClientHealthRouter.get("/feedback", async (req, res) => {
  const row = await openFeedbackFor(await me(req.userId!), req.workspace!.id);
  const body: PortalFeedbackDTO = { open: row ? { id: row.id, ...(await feedbackPublicDTO(row)) } : null };
  res.json(body);
});

portalClientHealthRouter.post("/feedback", writeLimiter, async (req, res) => {
  // Only the client answers; agency members previewing the portal can look.
  if (req.membership!.role !== "CLIENT") throw forbidden("Only your client can answer the survey.");
  const input = parse(feedbackAnswerSchema, req.body ?? {});
  const row = await openFeedbackFor(await me(req.userId!), req.workspace!.id);
  if (!row) throw new HttpError(404, "FEEDBACK_UNAVAILABLE", "There's no open survey right now.");
  const done = await answerFeedback(row.id, input, "portal", { ip: req.ip, userId: req.userId });
  const body: PortalFeedbackDTO = { open: { id: row.id, ...(await feedbackPublicDTO({ ...row, ...done })) } };
  res.json(body);
});

portalClientHealthRouter.get("/changes", async (req, res) => {
  res.json(await portalChanges(req.workspace!));
});

portalClientHealthRouter.get("/decks", async (req, res) => {
  res.json(await portalDecks(req.workspace!.id));
});

portalClientHealthRouter.get("/decks/:deckId/download", async (req, res) => {
  const { format } = parse(z.object({ format: z.enum(["pptx", "pdf"]).default("pdf") }), req.query);
  const deck = await prisma.meetingDeck.findFirst({ where: { id: String(req.params.deckId), workspaceId: req.workspace!.id, sharedInPortal: true, status: "ready" }, omit: { data: true } });
  if (!deck) throw notFound("Deck");
  await sendDeck(res, deck, format);
});
