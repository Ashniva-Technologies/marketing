/**
 * Fake / spam lead detection. Each arriving lead is scored on its contact details (invalid or throwaway email,
 * made-up or invalid phone, test values, random-typed name), repeats of the same phone / email / IP, how the
 * matched site visit behaved (a form sent seconds after the page opened) and a country that doesn't fit.
 * Spam is hidden from the inbox, left out of Lead ROI and never sent to ad platforms as a conversion.
 * A person's label (qualityOverride) is never changed by a later check.
 */
import { prisma, type Lead } from "@ashniva/db";
import { callingCodeOfZone, normalizeEmail, phoneKey, scoreLeadQuality, type QualityVerdict } from "@ashniva/shared";
import { sha256 } from "./crypto";

/** A form sent this soon after its visit's first page view was not typed by a person. */
export const BOT_FAST_SUBMIT_MS = 3_000;
const IP_KEYS = ["ip", "ip_address", "ipaddress", "user_ip", "client_ip", "remote_ip"];

/** SHA-256 of the IP address a form passed in among its answers, if any. */
export function ipHashOf(fields: Record<string, string[]>): string | null {
  const key = Object.keys(fields).find((k) => IP_KEYS.includes(k.trim().toLowerCase().replace(/[\s-]/g, "_")));
  const ip = key ? fields[key]?.[0]?.trim() : null;
  return ip && /^[0-9a-f.:]{3,45}$/i.test(ip) ? sha256(ip.toLowerCase()) : null;
}

/** Other leads of the workspace in the window with this lead's phone, email or IP. */
async function repeatsOf(lead: Lead, ipHash: string | null, windowHours: number) {
  const since = new Date(lead.createdAt.getTime() - windowHours * 3600_000);
  const base = { workspaceId: lead.workspaceId, id: { not: lead.id }, createdAt: { gte: since, lte: lead.createdAt } };
  const email = lead.email?.trim() ? normalizeEmail(lead.email) : null;
  const key = lead.phone ? phoneKey(lead.phone) : null;
  const [byEmail, phoneRows, byIp] = await Promise.all([
    email ? prisma.lead.count({ where: { ...base, email: { equals: email, mode: "insensitive" } } }) : 0,
    key ? prisma.lead.findMany({ where: { ...base, phone: { contains: key.slice(-4) } }, select: { phone: true }, take: 200 }) : [],
    ipHash ? prisma.lead.count({ where: { ...base, ipHash } }) : 0,
  ]);
  return { email: byEmail, phone: phoneRows.filter((r) => r.phone && phoneKey(r.phone) === key).length, ip: byIp };
}

/** Why the visit this lead came from looked automated, from the tracked site's events; null when it looked human or isn't known. */
export async function botSignalOf(lead: Pick<Lead, "workspaceId" | "email" | "phone">): Promise<string | null> {
  const hashes = [lead.email ? sha256(normalizeEmail(lead.email)) : null, lead.phone && phoneKey(lead.phone) ? sha256(phoneKey(lead.phone)!) : null].filter((h): h is string => !!h);
  if (!hashes.length) return null;
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId: lead.workspaceId }, select: { id: true } });
  if (!sites.length) return null;
  const idents = await prisma.siteIdentity.findMany({
    where: { propertyId: { in: sites.map((s) => s.id) }, OR: [{ emailHash: { in: hashes } }, { phoneHash: { in: hashes } }] },
    select: { propertyId: true, visitorId: true },
    take: 10,
  });
  if (!idents.length) return null;
  const submits = await prisma.siteEvent.findMany({
    where: { OR: idents.map((i) => ({ propertyId: i.propertyId, visitorId: i.visitorId })), type: "event", name: "form_submit" },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { propertyId: true, sessionId: true, createdAt: true },
  });
  for (const s of submits) {
    const first = await prisma.siteEvent.findFirst({ where: { propertyId: s.propertyId, sessionId: s.sessionId, type: "pageview" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
    if (!first) return "Form sent without the page being viewed (bot-like)";
    const ms = s.createdAt.getTime() - first.createdAt.getTime();
    if (ms >= 0 && ms < BOT_FAST_SUBMIT_MS) return `Form sent ${Math.max(0, Math.round(ms / 100) / 10)} seconds after the page opened (bot-like)`;
  }
  return null;
}

/** Scores one lead and saves the verdict (a person's label is kept). Returns the verdict, or null when the lead is gone. */
export async function assessLeadQuality(leadId: string): Promise<(QualityVerdict & { changed: boolean }) | null> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, include: { leadSource: { select: { kind: true } }, workspace: { select: { timezone: true, leadSettings: { select: { duplicateWindowHours: true } } } } } });
  if (!lead) return null;
  const fields = (lead.fields ?? {}) as Record<string, string[]>;
  const ipHash = lead.ipHash ?? ipHashOf(fields);
  const windowHours = lead.workspace.leadSettings?.duplicateWindowHours ?? 24;
  const [repeats, botSignal] = await Promise.all([repeatsOf(lead, ipHash, windowHours), botSignalOf(lead)]);
  const verdict = scoreLeadQuality(
    { name: lead.name, email: lead.email, phone: lead.phone, fields, verifiedPhoneAt: lead.verifiedPhoneAt },
    { defaultCode: callingCodeOfZone(lead.workspace.timezone), repeats, repeatWindowHours: windowHours, botSignal, contactInCrm: lead.leadSource?.kind === "PULL" },
  );
  if (lead.qualityOverride) {
    await prisma.lead.update({ where: { id: lead.id }, data: { qualityScore: verdict.score, qualityReasons: verdict.reasons, qualityCheckedAt: new Date(), ipHash } });
    return { quality: lead.quality, score: verdict.score, reasons: verdict.reasons, changed: false };
  }
  await prisma.lead.update({
    where: { id: lead.id },
    data: { quality: verdict.quality, qualityScore: verdict.score, qualityReasons: verdict.reasons, qualityCheckedAt: new Date(), ipHash },
  });
  return { ...verdict, changed: verdict.quality !== lead.quality };
}
