/**
 * Settings → Client updates: contacts, channels, schedule, language, review mode and milestone alerts; a preview,
 * a test send, the review queue (edit, then send or discard) and the history with delivery status. Also the
 * workspace's monthly goals (read by anyone who can see the workspace, changed by managers and up).
 */
import {
  ClientUpdateError,
  approveClientUpdate,
  clientUpdateLink,
  clientUpdateSettingsDTO,
  clientUpdatesDTO,
  createSummary,
  deliverClientUpdate,
  discardClientUpdate,
  saveClientUpdateSettings,
  saveGoals,
  settingsInput,
  workspaceGoalsDTO,
  writeClientUpdate,
  updatePeriod,
  dayIn,
  monthOf,
  normalizeContacts,
  audit,
} from "@ashniva/core";
import { prisma } from "@ashniva/db";
import {
  clientUpdateApproveSchema,
  clientUpdateSettingsSchema,
  clientUpdateTestSchema,
  workspaceGoalsSchema,
  type ClientUpdatePreviewDTO,
} from "@ashniva/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { HttpError, parse } from "../lib/errors";
import { requireFeature, requirePermission } from "../middleware/auth";

export const clientUpdatesRouter = Router({ mergeParams: true });

const edit = requirePermission("campaigns:edit");
const plan = requireFeature("scheduled_reports");

/** Writing a summary may call the AI: a few a minute per person. */
const writeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.userId ?? ipKeyGenerator(req.ip ?? ""),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "That's a lot of previews in a few minutes. Wait a little and try again." } },
});

/** ClientUpdateError → its HTTP status. */
const guard = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof ClientUpdateError) return next(new HttpError(err.status, err.status === 404 ? "NOT_FOUND" : err.status === 409 ? "CONFLICT" : "BAD_REQUEST", err.message));
    next(err);
  }
};

const ctx = (req: Request) => ({ ws: req.workspace!, org: req.org! });

// ───────── Goals ─────────

clientUpdatesRouter.get("/goals", requirePermission("data:view"), async (req, res) => {
  res.json(await workspaceGoalsDTO(req.workspace!.id));
});

clientUpdatesRouter.put("/goals", edit, async (req, res) => {
  const input = parse(workspaceGoalsSchema, req.body ?? {});
  const { ws } = ctx(req);
  const month = monthOf(dayIn(new Date(), ws.timezone));
  await saveGoals(ws, month, input, req.userId ?? null);
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId: req.userId, action: "workspace.goals_updated", entityType: "workspace", entityId: ws.id, entityName: ws.name, changes: { goals: { from: null, to: input }, month: { from: null, to: month } }, ip: req.ip });
  res.json(await workspaceGoalsDTO(ws.id));
});

// ───────── Settings ─────────

clientUpdatesRouter.get("/client-updates/settings", edit, async (req, res) => {
  const { ws, org } = ctx(req);
  res.json(await clientUpdateSettingsDTO(ws, org));
});

clientUpdatesRouter.put(
  "/client-updates/settings",
  edit,
  plan,
  guard(async (req, res) => {
    const input = parse(clientUpdateSettingsSchema, req.body ?? {});
    const { ws, org } = ctx(req);
    await saveClientUpdateSettings(ws, input, req.userId ?? null);
    res.json(await clientUpdateSettingsDTO(ws, org));
  }),
);

// ───────── Preview, test, write now ─────────

clientUpdatesRouter.post(
  "/client-updates/preview",
  edit,
  writeLimiter,
  guard(async (req, res) => {
    const { ws, org } = ctx(req);
    const row = await prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id } });
    // The unsaved form can be previewed: language and frequency from the body when given.
    const saved = settingsInput(row);
    const body = clientUpdateSettingsSchema.partial().safeParse(req.body ?? {});
    const settings = { ...saved, ...(body.success ? body.data : {}) };
    const period = updatePeriod(settings.frequency, dayIn(new Date(), ws.timezone));
    const written = await writeClientUpdate(ws, org, period, settings.language, { userId: req.userId });
    const link = await clientUpdateLink(ws, org, settings.attachReportId);
    const out: ClientUpdatePreviewDTO = { subject: written.subject, text: written.text, shortText: written.shortText, source: written.source, fallbackReason: written.fallbackReason, facts: written.facts, link: link?.url ?? null };
    res.json(out);
  }),
);

clientUpdatesRouter.post(
  "/client-updates/test",
  edit,
  plan,
  writeLimiter,
  guard(async (req, res) => {
    const input = parse(clientUpdateTestSchema, req.body ?? {});
    const { ws, org } = ctx(req);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! }, select: { name: true, email: true } });
    const settings = settingsInput(await prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id } }));
    const [me] = normalizeContacts([{ name: user.name || "You", email: settings.channels.includes("email") || !input.whatsapp ? user.email : null, whatsapp: input.whatsapp || null }], ws.timezone);
    const update = await createSummary(ws, org, settings, { kind: "test", status: "sending", userId: req.userId });
    const done = await deliverClientUpdate(update.id, { userId: req.userId, to: [me!] });
    res.json((await clientUpdatesDTO(ws.id, { take: 50 })).find((u) => u.id === done.id));
  }),
);

/** Writes a summary of the last period now, into the review queue. */
clientUpdatesRouter.post(
  "/client-updates/generate",
  edit,
  plan,
  writeLimiter,
  guard(async (req, res) => {
    const { ws, org } = ctx(req);
    const settings = settingsInput(await prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id } }));
    const update = await createSummary(ws, org, settings, { status: "pending_review", userId: req.userId });
    res.status(201).json((await clientUpdatesDTO(ws.id, { take: 50 })).find((u) => u.id === update.id));
  }),
);

// ───────── Queue and history ─────────

clientUpdatesRouter.get("/client-updates", edit, async (req, res) => {
  res.json(await clientUpdatesDTO(req.workspace!.id, { take: 50 }));
});

clientUpdatesRouter.post(
  "/client-updates/:updateId/approve",
  edit,
  plan,
  guard(async (req, res) => {
    const input = parse(clientUpdateApproveSchema, req.body ?? {});
    const { ws } = ctx(req);
    const done = await approveClientUpdate(ws, String(req.params.updateId), input, req.userId!);
    res.json((await clientUpdatesDTO(ws.id, { take: 50 })).find((u) => u.id === done.id));
  }),
);

clientUpdatesRouter.post(
  "/client-updates/:updateId/discard",
  edit,
  guard(async (req, res) => {
    await discardClientUpdate(ctx(req).ws, String(req.params.updateId), req.userId!);
    res.status(204).end();
  }),
);
