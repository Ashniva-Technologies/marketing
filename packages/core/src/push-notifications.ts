/**
 * The push channel of notify(): alerts a user opted into (PUSH_TYPES) go to every
 * browser or installed app they turned push on for. Needs VAPID keys in the environment:
 * VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (mailto: or https: contact).
 */
import { prisma, type Role } from "@ashniva/db";
import { BRAND, pushTypesOf, type PushPayload } from "@ashniva/shared";
import { sendWebPush, validateVapidKeys, type VapidKeys } from "./web-push";

/** Drop a device after this many failures in a row (a gone subscription is dropped at once). */
const MAX_FAILURES = 10;

let warned = false;

/** The server's VAPID keys, or null when push isn't set up (or the keys are broken). */
export function vapidConfig(): VapidKeys | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const problem = validateVapidKeys(publicKey, privateKey);
  if (problem) {
    if (!warned) console.error(`[push] ${problem} Push notifications are off.`);
    warned = true;
    return null;
  }
  const subject = process.env.VAPID_SUBJECT?.trim() || `mailto:${BRAND.supportEmail}`;
  return { publicKey, privateKey, subject };
}

export interface PushInput {
  type: string;
  title: string;
  body?: string | null;
  /** App-relative path opened when the notification is tapped */
  link?: string | null;
  workspaceId?: string | null;
  /** Ads were paused as part of this alert, so it also reaches people who want "Ads paused". */
  adsPaused?: boolean;
}

const typesFor = (input: PushInput) => {
  const types = pushTypesOf(input.type);
  return input.adsPaused && !types.includes("adPaused") ? [...types, "adPaused" as const] : types;
};

/** Sends one push to each device of `userIds` that opted into this alert's type. Never throws. */
export async function deliverPush(userIds: string[], input: PushInput): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  const types = typesFor(input);
  if (types.length === 0 || userIds.length === 0) return result;
  const vapid = vapidConfig();
  if (!vapid) return result;
  try {
    const wanting = await prisma.pushPreference.findMany({ where: { userId: { in: userIds }, types: { hasSome: types } }, select: { userId: true } });
    if (wanting.length === 0) return result;
    const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: wanting.map((w) => w.userId) } } });
    const payload: PushPayload = {
      title: input.title.slice(0, 120),
      body: input.body?.slice(0, 300) || undefined,
      url: input.link && input.link.startsWith("/") && !input.link.startsWith("//") ? input.link : "/app",
      tag: input.type,
    };
    const json = JSON.stringify(payload);
    const urgency = types.includes("newLead") || types.includes("slaBreach") || types.includes("adPaused") ? "high" : "normal";
    await Promise.all(
      subs.map(async (s) => {
        const r = await sendWebPush(s, json, vapid, { ttl: 24 * 3600, urgency });
        if (r.ok) {
          result.sent++;
          await prisma.pushSubscription.update({ where: { id: s.id }, data: { lastSuccessAt: new Date(), failures: 0, lastError: null } }).catch(() => undefined);
        } else {
          result.failed++;
          if (r.gone || s.failures + 1 >= MAX_FAILURES) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
          else await prisma.pushSubscription.update({ where: { id: s.id }, data: { failures: { increment: 1 }, lastError: r.error?.slice(0, 300) ?? null } }).catch(() => undefined);
        }
      }),
    );
  } catch (err) {
    console.error("[push] delivery failed", err);
  }
  return result;
}

/**
 * Push only (no in-app notification or email): for frequent events such as new leads,
 * to the members who can open the workspace and have one of `roles`.
 */
export async function pushToWorkspace(input: PushInput & { orgId: string; workspaceId: string; roles?: Role[] }) {
  if (!vapidConfig() || typesFor(input).length === 0) return { sent: 0, failed: 0 };
  const roles = input.roles ?? (["OWNER", "ADMIN", "MANAGER"] as Role[]);
  const members = await prisma.membership.findMany({
    where: {
      orgId: input.orgId,
      role: { in: roles },
      OR: [{ role: { in: ["OWNER", "ADMIN"] as Role[] } }, { workspaces: { some: { workspaceId: input.workspaceId } } }],
    },
    select: { userId: true },
  });
  return deliverPush(
    members.map((m) => m.userId),
    input,
  );
}

/** "New lead" push for leads that just arrived in a workspace. Never throws. */
export async function pushNewLeads(lead: { orgId: string; workspaceId: string }, count: number, sample?: { name?: string | null; campaignName?: string | null }) {
  if (count <= 0) return;
  const who = sample?.name?.trim();
  await pushToWorkspace({
    orgId: lead.orgId,
    workspaceId: lead.workspaceId,
    type: "lead.new",
    title: count === 1 ? `New lead${who ? `: ${who}` : ""}` : `${count} new leads`,
    body: count === 1 ? (sample?.campaignName ? `From ${sample.campaignName}` : "Open it to follow up.") : "Open Leads to follow up.",
    link: `/w/${lead.workspaceId}/leads`,
  }).catch((err) => console.error("[push] new lead push failed", err));
}
