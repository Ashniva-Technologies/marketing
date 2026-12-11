/**
 * Web Push devices and push preferences of the signed-in user.
 * Mounted at /api/push after requireAuth. Push only works when the server has VAPID keys
 * (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT); GET / says whether it does.
 */
import { isAllowedPushEndpoint, sendWebPush, vapidConfig } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { PUSH_TYPE_KEYS, pushPrefsSchema, pushSubscriptionSchema, type PushPayload, type PushStatusDTO, type PushType } from "@ashniva/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { HttpError, badRequest, parse } from "../lib/errors";

export const pushRouter = Router();

/** Devices one user can have at once; the oldest is dropped past this. */
const MAX_DEVICES = 10;

const writeLimit = rateLimit({
  windowMs: 60_000,
  limit: 30,
  keyGenerator: (req) => req.userId ?? "anon",
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a minute." } },
});

async function status(userId: string, currentEndpoint?: string): Promise<PushStatusDTO> {
  const vapid = vapidConfig();
  const [pref, devices] = await Promise.all([
    prisma.pushPreference.findUnique({ where: { userId } }),
    prisma.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
  ]);
  return {
    configured: !!vapid,
    publicKey: vapid?.publicKey ?? null,
    types: ((pref?.types ?? []) as PushType[]).filter((t) => PUSH_TYPE_KEYS.includes(t)),
    devices: devices.map((d) => ({
      id: d.id,
      userAgent: d.userAgent,
      createdAt: d.createdAt.toISOString(),
      lastSuccessAt: d.lastSuccessAt?.toISOString() ?? null,
      current: d.endpoint === currentEndpoint,
    })),
  };
}

pushRouter.get("/", async (req, res) => {
  const endpoint = typeof req.query.endpoint === "string" ? req.query.endpoint : undefined;
  res.json(await status(req.userId!, endpoint));
});

/** Saves this browser's subscription. Turning push on for the first time opts into every alert type. */
pushRouter.post("/subscriptions", writeLimit, async (req, res) => {
  if (!vapidConfig()) throw new HttpError(503, "PUSH_NOT_CONFIGURED", "Push notifications aren't set up on this server yet.");
  const input = parse(pushSubscriptionSchema, req.body);
  if (!isAllowedPushEndpoint(input.endpoint)) throw badRequest("This browser's push service isn't supported.");
  const userId = req.userId!;
  const data = { userId, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: req.get("user-agent")?.slice(0, 300) ?? null, failures: 0, lastError: null };
  // The same browser signing in as someone else moves to that user.
  await prisma.pushSubscription.upsert({ where: { endpoint: input.endpoint }, create: { endpoint: input.endpoint, ...data }, update: data });
  await prisma.pushPreference.upsert({ where: { userId }, create: { userId, types: [...PUSH_TYPE_KEYS] }, update: {} });
  const extra = await prisma.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
  if (extra.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  res.status(201).json(await status(userId, input.endpoint));
});

const removeSchema = z.object({ endpoint: z.string().max(1000).optional(), id: z.string().max(100).optional() }).refine((v) => v.endpoint || v.id, "Say which device");

/** Removes a device: this browser (by endpoint) or one from the list (by id). Only the user's own. */
pushRouter.delete("/subscriptions", writeLimit, async (req, res) => {
  const input = parse(removeSchema, req.body ?? {});
  await prisma.pushSubscription.deleteMany({ where: { userId: req.userId!, ...(input.endpoint ? { endpoint: input.endpoint } : { id: input.id }) } });
  res.status(204).end();
});

pushRouter.put("/preferences", writeLimit, async (req, res) => {
  const { types } = parse(pushPrefsSchema, req.body);
  const unique = [...new Set(types)];
  await prisma.pushPreference.upsert({ where: { userId: req.userId! }, create: { userId: req.userId!, types: unique }, update: { types: unique } });
  res.json(await status(req.userId!));
});

/** Sends a test notification to every device of the user. */
pushRouter.post("/test", writeLimit, async (req, res) => {
  const vapid = vapidConfig();
  if (!vapid) throw new HttpError(503, "PUSH_NOT_CONFIGURED", "Push notifications aren't set up on this server yet.");
  const subs = await prisma.pushSubscription.findMany({ where: { userId: req.userId! } });
  if (subs.length === 0) throw badRequest("Turn on push on this device first.");
  const payload: PushPayload = { title: "Test notification", body: "Push notifications work on this device.", url: "/app", tag: "push.test" };
  let sent = 0;
  for (const s of subs) {
    const r = await sendWebPush(s, JSON.stringify(payload), vapid, { ttl: 300 });
    if (r.ok) {
      sent++;
      await prisma.pushSubscription.update({ where: { id: s.id }, data: { lastSuccessAt: new Date(), failures: 0, lastError: null } });
    } else if (r.gone) {
      await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
    } else {
      await prisma.pushSubscription.update({ where: { id: s.id }, data: { failures: { increment: 1 }, lastError: r.error?.slice(0, 300) ?? null } });
    }
  }
  res.json({ sent, devices: subs.length });
});
