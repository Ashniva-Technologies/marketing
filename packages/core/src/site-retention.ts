import { prisma } from "@ashniva/db";
import { SITE_EVENT_RETENTION_DAYS, SITE_REPLAY_RETENTION_DAYS } from "@ashniva/shared";

const DAY = 86_400_000;

/** Recordings are heavy, so they go after a month; the event rows behind the reports stay about thirteen months. */
export async function pruneSiteData(now = new Date()) {
  const [replays, events] = await Promise.all([
    prisma.siteReplayChunk.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - SITE_REPLAY_RETENTION_DAYS * DAY) } } }),
    prisma.siteEvent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - SITE_EVENT_RETENTION_DAYS * DAY) } } }),
  ]);
  return { replays: replays.count, events: events.count };
}
