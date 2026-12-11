import { prisma } from "@ashniva/db";
import { DEFAULT_NOTIFICATION_PREFS, notificationPrefsSchema, type NotificationDTO, type NotificationPrefsDTO } from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { parse } from "../lib/errors";

/** Current user's notifications. Mounted at /api/notifications behind requireAuth. */
export const notificationsRouter = Router();

notificationsRouter.get("/", async (req, res) => {
  const orgId = typeof req.query.orgId === "string" ? req.query.orgId : undefined;
  const workspaceId = typeof req.query.workspaceId === "string" ? req.query.workspaceId : undefined;
  // The bell shows the latest 40; the alerts page asks for more.
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 40));
  const where = { userId: req.userId!, ...(orgId ? { orgId } : {}), ...(workspaceId ? { workspaceId } : {}) };
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: limit }),
    prisma.notification.count({ where: { ...where, readAt: null } }),
  ]);
  res.json({
    unread,
    items: items.map(
      (n): NotificationDTO => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        link: n.link,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      }),
    ),
  });
});

notificationsRouter.post("/read", async (req, res) => {
  const { ids, orgId } = parse(
    z.object({ ids: z.array(z.string()).max(200).optional(), orgId: z.string().max(50).optional() }),
    req.body ?? {},
  );
  await prisma.notification.updateMany({
    // "Mark all read" in one organization's bell leaves the others' alone.
    where: { userId: req.userId!, readAt: null, ...(ids ? { id: { in: ids } } : {}), ...(orgId ? { orgId } : {}) },
    data: { readAt: new Date() },
  });
  res.status(204).end();
});

// ───────── Email preferences ─────────

const toPrefsDTO = (p: NotificationPrefsDTO | null): NotificationPrefsDTO =>
  p
    ? { ruleAlerts: p.ruleAlerts, reportCopies: p.reportCopies, lowAiBalance: p.lowAiBalance, syncFailures: p.syncFailures, spendAlerts: p.spendAlerts, anomalyAlerts: p.anomalyAlerts, deliveryAlerts: p.deliveryAlerts, digests: p.digests, clientWork: p.clientWork }
    : { ...DEFAULT_NOTIFICATION_PREFS };

notificationsRouter.get("/preferences", async (req, res) => {
  const prefs = await prisma.notificationPreference.findUnique({ where: { userId: req.userId! } });
  res.json(toPrefsDTO(prefs));
});

notificationsRouter.put("/preferences", async (req, res) => {
  const input = parse(notificationPrefsSchema, req.body);
  const prefs = await prisma.notificationPreference.upsert({
    where: { userId: req.userId! },
    create: { userId: req.userId!, ...input },
    update: input,
  });
  res.json(toPrefsDTO(prefs));
});
