/**
 * Client health (score, history, reasons, account owner), feedback (NPS) surveys, the client-facing change log and
 * meeting decks — the agency's side.
 *
 *  - clientHealthRouter: under /api/workspaces/:workspaceId (loadWorkspace has run). Health, feedback and decks need
 *    "client_health:view" (owners, admins, managers); the change log is read with "tasks:manage" (never clients) and
 *    edited with "campaigns:edit".
 *  - clientHealthOrgRouter: /api/orgs/:orgId/client-health, the agency-wide "Client health" table (managers see their
 *    assigned clients only).
 *  - feedbackPublicRouter: /api/portal/feedback/:token, the one-click survey link (no sign-in; works on the app's host
 *    and on the agency's portal domain, where the link must belong to that domain's organization).
 */
import {
  ChangeLogError,
  ClientHealthError,
  MeetingDeckError,
  addChangeLogEntry,
  answerFeedback,
  changeLogDTO,
  clientHealthDetail,
  clientHealthOverview,
  createMeetingDeck,
  deleteChangeLogEntry,
  deleteMeetingDeck,
  feedbackForToken,
  feedbackPublicDTO,
  meetingDeckFile,
  meetingDecksDTO,
  saveClientSuccessSettings,
  scoreClientHealth,
  sendFeedbackRound,
  shareMeetingDeck,
  suggestChangeReason,
  syncChangeLog,
  updateChangeLogEntry,
} from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { changeLogCreateSchema, changeLogUpdateSchema, clientSuccessSettingsSchema, deckCreateSchema, deckUpdateSchema, feedbackAnswerSchema } from "@ashniva/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { HttpError, notFound, parse } from "../lib/errors";
import { requireActivePlanForWrites, requirePermission } from "../middleware/auth";

export const clientHealthRouter = Router({ mergeParams: true });

const view = requirePermission("client_health:view");
const readLog = requirePermission("tasks:manage");
const editLog = requirePermission("campaigns:edit");

const userLimiter = (limit: number, windowMs: number, message: string) =>
  rateLimit({
    windowMs,
    limit,
    keyGenerator: (req) => req.userId ?? ipKeyGenerator(req.ip ?? ""),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message } },
  });
/** AI reason suggestions and deck generation: a few a minute per person. */
const aiLimiter = userLimiter(30, 10 * 60_000, "That's a lot of suggestions in a few minutes. Wait a little and try again.");
const deckLimiter = userLimiter(10, 10 * 60_000, "That's a lot of decks in a few minutes. Wait a little and try again.");
const surveyLimiter = userLimiter(5, 60 * 60_000, "The survey was sent a few times already. Try again in an hour.");

/** The features' own errors → their HTTP status. */
const guard = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof ClientHealthError || err instanceof ChangeLogError || err instanceof MeetingDeckError) {
      const code = err.status === 404 ? "NOT_FOUND" : err.status === 409 ? "CONFLICT" : err.status === 410 ? "GONE" : err.status === 403 ? "FORBIDDEN" : "BAD_REQUEST";
      return next(new HttpError(err.status, code, err.message));
    }
    next(err);
  }
};

const wsOf = (req: Request) => req.workspace!;

// ───────── Health ─────────

clientHealthRouter.get("/client-health", view, async (req, res) => {
  res.json(await clientHealthDetail(wsOf(req)));
});

/** Computes today's score now (the worker does it daily); no alert from a manual refresh. */
clientHealthRouter.post(
  "/client-health/refresh",
  view,
  userLimiter(20, 10 * 60_000, "The score was refreshed a lot just now. Wait a little and try again."),
  guard(async (req, res) => {
    await scoreClientHealth(wsOf(req), new Date(), { alert: false });
    res.json(await clientHealthDetail(wsOf(req)));
  }),
);

clientHealthRouter.put(
  "/client-health/settings",
  view,
  guard(async (req, res) => {
    const input = parse(clientSuccessSettingsSchema, req.body ?? {});
    await saveClientSuccessSettings(wsOf(req), input, req.userId ?? null);
    res.json(await clientHealthDetail(wsOf(req)));
  }),
);

/** Sends this month's survey now (people who already answered this month are skipped). */
clientHealthRouter.post(
  "/client-health/feedback/send",
  view,
  surveyLimiter,
  guard(async (req, res) => {
    const result = await sendFeedbackRound(wsOf(req), { userId: req.userId });
    res.json(result);
  }),
);

// ───────── Change log ─────────

clientHealthRouter.get(
  "/change-log",
  readLog,
  guard(async (req, res) => {
    const q = parse(z.object({ from: z.iso.date().optional(), to: z.iso.date().optional(), hidden: z.enum(["0", "1"]).optional() }), req.query);
    // Brings in what happened since the last look (cheap: once per source row).
    await syncChangeLog(wsOf(req));
    res.json(await changeLogDTO(wsOf(req), { from: q.from, to: q.to, includeHidden: q.hidden !== "0" }));
  }),
);

clientHealthRouter.post(
  "/change-log",
  editLog,
  guard(async (req, res) => {
    const input = parse(changeLogCreateSchema, req.body ?? {});
    const row = await addChangeLogEntry(wsOf(req), input, req.userId ?? null);
    res.status(201).json((await changeLogDTO(wsOf(req), { includeHidden: true })).find((e) => e.id === row.id));
  }),
);

clientHealthRouter.patch(
  "/change-log/:entryId",
  editLog,
  guard(async (req, res) => {
    const input = parse(changeLogUpdateSchema, req.body ?? {});
    const row = await updateChangeLogEntry(wsOf(req), String(req.params.entryId), input, req.userId ?? null);
    res.json((await changeLogDTO(wsOf(req), { includeHidden: true })).find((e) => e.id === row.id));
  }),
);

clientHealthRouter.delete(
  "/change-log/:entryId",
  editLog,
  guard(async (req, res) => {
    await deleteChangeLogEntry(wsOf(req), String(req.params.entryId), req.userId ?? null);
    res.status(204).end();
  }),
);

/** An AI reason grounded in the campaign's numbers before and after the change (not saved until the team saves it). */
clientHealthRouter.post(
  "/change-log/:entryId/suggest-reason",
  editLog,
  aiLimiter,
  guard(async (req, res) => {
    res.json(await suggestChangeReason(wsOf(req), String(req.params.entryId), req.userId ?? null));
  }),
);

// ───────── Meeting decks ─────────

clientHealthRouter.get("/meeting-decks", view, async (req, res) => {
  res.json(await meetingDecksDTO(wsOf(req).id));
});

clientHealthRouter.post(
  "/meeting-decks",
  view,
  deckLimiter,
  guard(async (req, res) => {
    const input = parse(deckCreateSchema, req.body ?? {});
    const deck = await createMeetingDeck(wsOf(req), input, req.userId ?? null);
    res.status(202).json((await meetingDecksDTO(wsOf(req).id)).find((d) => d.id === deck.id));
  }),
);

clientHealthRouter.patch(
  "/meeting-decks/:deckId",
  view,
  guard(async (req, res) => {
    const input = parse(deckUpdateSchema, req.body ?? {});
    const deck = await shareMeetingDeck(wsOf(req), String(req.params.deckId), input.sharedInPortal, req.userId ?? null);
    res.json((await meetingDecksDTO(wsOf(req).id)).find((d) => d.id === deck.id));
  }),
);

clientHealthRouter.delete(
  "/meeting-decks/:deckId",
  view,
  guard(async (req, res) => {
    await deleteMeetingDeck(wsOf(req), String(req.params.deckId), req.userId ?? null);
    res.status(204).end();
  }),
);

clientHealthRouter.get("/meeting-decks/:deckId/download", view, async (req, res) => {
  const { format } = parse(z.object({ format: z.enum(["pptx", "pdf"]).default("pptx") }), req.query);
  const deck = await prisma.meetingDeck.findFirst({ where: { id: String(req.params.deckId), workspaceId: wsOf(req).id }, omit: { data: true } });
  if (!deck) throw notFound("Deck");
  await sendDeck(res, deck, format);
});

/** A deck file as a download (never rendered inline). Shared with the portal's download route. */
export async function sendDeck(res: Response, deck: Parameters<typeof meetingDeckFile>[0], format: "pptx" | "pdf") {
  const file = await meetingDeckFile(deck, format);
  if (!file) throw new HttpError(409, "NOT_READY", "This deck isn't ready yet.");
  res.set({
    "Content-Type": file.contentType,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=60",
  });
  res.send(file.data);
}

// ───────── Agency-wide overview ─────────

export const clientHealthOrgRouter = Router({ mergeParams: true });
clientHealthOrgRouter.use(requirePermission("client_health:view"), requireActivePlanForWrites);

clientHealthOrgRouter.get("/", async (req, res) => {
  res.json(await clientHealthOverview(req.org!.id, { id: req.membership!.id, role: req.membership!.role }));
});

// ───────── Public survey link ─────────

export const feedbackPublicRouter = Router();

const publicLimiter = (limit: number) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a minute and try again." } },
  });

const closed = () => new HttpError(404, "FEEDBACK_UNAVAILABLE", "This survey link isn't valid any more. Thank you anyway!");

async function loadFeedback(req: Request, res: Response) {
  res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" });
  const row = await feedbackForToken(String(req.params.token ?? ""));
  // On an agency's portal domain, only that agency's links open.
  if (!row || (req.portal && req.portal.orgId !== row.orgId)) throw closed();
  return row;
}

feedbackPublicRouter.get("/:token", publicLimiter(120), async (req, res) => {
  const row = await loadFeedback(req, res);
  res.json(await feedbackPublicDTO(row));
});

/** The answer (the email's one-click number lands here from the page, by POST, so link scanners can't vote). */
feedbackPublicRouter.post(
  "/:token",
  publicLimiter(30),
  guard(async (req, res) => {
    const row = await loadFeedback(req, res);
    const input = parse(feedbackAnswerSchema, req.body ?? {});
    const done = await answerFeedback(row.id, input, "email", { ip: req.ip });
    res.json(await feedbackPublicDTO({ ...row, ...done }));
  }),
);
