/**
 * Speed to lead. Every intake path (platform sync, CRM / website / Google lead form webhooks, phone calls, WhatsApp
 * chats) calls `onLeadsArrived` right after it saves new leads, before it queues conversions:
 *  1. the fake / spam check labels the lead (lead-quality.ts), so spam is never sent to an ad platform;
 *  2. routing rules assign it to a member (round robin among the rule's members who are in working hours,
 *     not away and under their open-lead cap);
 *  3. instant replies go out: an approved WhatsApp template and / or an email;
 *  4. the SLA clock starts. `checkLeadSla` (worker, every minute) alerts the assignee at the first step, then
 *     the assignee and the managers at each later one, until someone makes the first contact.
 * The first contact is recorded by `markFirstContact`: a status change, a logged call, a WhatsApp reply or CRM activity.
 */
import { prisma, type Lead, type LeadSettings, type Role } from "@ashniva/db";
import {
  callingCodeOfZone,
  checkEmail,
  fillReplyTemplate,
  inWorkingHours,
  leadMatchesRouting,
  messagingConsentOf,
  whatsappNumberOf,
  type FirstContactVia,
  type RoutingCondition,
  type WorkingHours,
} from "@ashniva/shared";
import { isOrgLocked } from "./entitlements";
import { assessLeadQuality } from "./lead-quality";
import { esc, sendMail } from "./mailer";
import { notify } from "./notifications";
import { sendWhatsAppMessage, whatsappAccountForLead } from "./whatsapp";
import { queueCrmWriteBack } from "./crm-queue";

/** Leads older than this on arrival (a first sync bringing in last month's leads) get no SLA clock and no instant reply. */
export const FRESH_LEAD_MS = 24 * 3600_000;
/** An SLA alert is not sent for leads that waited this much longer than the last step (the worker was down, say). */
const SLA_GRACE_MS = 24 * 3600_000;
const LEAD_ROLES: Role[] = ["OWNER", "ADMIN", "MANAGER"];

const leadName = (l: Pick<Lead, "name" | "email" | "phone">) => l.name?.trim() || l.email?.trim() || l.phone?.trim() || "Unnamed lead";
export const leadLink = (l: Pick<Lead, "workspaceId" | "platform" | "id">) => `/w/${l.workspaceId}/leads?platform=${l.platform ?? "CRM"}&lead=${l.id}`;

/** Members who can work leads in the workspace: owners and admins, and managers assigned to it. */
export async function leadMembers(workspaceId: string, orgId: string) {
  const rows = await prisma.membership.findMany({
    where: { orgId, role: { in: LEAD_ROLES }, OR: [{ role: { in: ["OWNER", "ADMIN"] } }, { workspaces: { some: { workspaceId } } }] },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((m) => ({ userId: m.userId, role: m.role, name: m.user.name, email: m.user.email }));
}

/** Open (New or Contacted, not spam) leads assigned to each member of the workspace. */
export async function openLeadCounts(workspaceId: string) {
  const rows = await prisma.lead.groupBy({
    by: ["assignedToId"],
    where: { workspaceId, assignedToId: { not: null }, status: { in: ["NEW", "CONTACTED"] }, quality: { not: "SPAM" } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.assignedToId!, r._count._all]));
}

/** Picks a member for the lead by the workspace's rules, or null when no rule matches or nobody is free. */
export async function pickAssignee(lead: Lead, timezone: string, orgId: string, now = new Date()): Promise<{ userId: string; ruleId: string } | null> {
  const rules = await prisma.leadRoutingRule.findMany({ where: { workspaceId: lead.workspaceId, enabled: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  if (!rules.length) return null;
  const [members, settings, open] = await Promise.all([
    leadMembers(lead.workspaceId, orgId),
    prisma.leadRoutingMember.findMany({ where: { workspaceId: lead.workspaceId } }),
    openLeadCounts(lead.workspaceId),
  ]);
  const allowed = new Set(members.map((m) => m.userId));
  const prefs = new Map(settings.map((s) => [s.userId, s]));
  const free = (userId: string) => {
    const p = prefs.get(userId);
    return allowed.has(userId) && !p?.away && (p?.maxOpenLeads == null || (open.get(userId) ?? 0) < p.maxOpenLeads);
  };
  const working = (userId: string) => inWorkingHours((prefs.get(userId)?.workingHours ?? null) as WorkingHours | null, now, timezone);
  const routable = { ...lead, fields: (lead.fields ?? {}) as Record<string, string[]> };
  const phoneDefaults = callingCodeOfZone(timezone);

  for (const rule of rules) {
    if (!rule.userIds.length || !leadMatchesRouting(routable, rule.conditions as unknown as RoutingCondition[], phoneDefaults)) continue;
    const candidates = rule.userIds.filter(free);
    if (!candidates.length) continue;
    const onShift = candidates.filter(working);
    // Nobody on shift: the lead still gets an owner (the SLA alerts tell them), rather than waiting with no one.
    const pool = new Set(onShift.length ? onShift : candidates);
    // The cursor moves on atomically, so two leads at once go to two different people.
    const { cursor } = await prisma.leadRoutingRule.update({ where: { id: rule.id }, data: { cursor: { increment: 1 } }, select: { cursor: true } });
    const n = rule.userIds.length;
    for (let i = 0; i < n; i++) {
      const userId = rule.userIds[(((cursor - 1 + i) % n) + n) % n]!;
      if (pool.has(userId)) return { userId, ruleId: rule.id };
    }
  }
  return null;
}

/** Gives the lead to a member (or takes it back with null) and tells them. */
export async function assignLead(lead: Lead, userId: string | null, opts: { ruleId?: string | null; notifyAssignee?: boolean } = {}) {
  const updated = await prisma.lead.update({ where: { id: lead.id }, data: { assignedToId: userId, assignedAt: userId ? new Date() : null, routingRuleId: opts.ruleId ?? null } });
  // The new owner is set on linked CRM records too (write-back); taking a lead back leaves the CRM owner as it is.
  if (userId && userId !== lead.assignedToId) await queueCrmWriteBack(lead.id, ["owner"]).catch((err) => console.error("[crm] owner write-back not queued", lead.id, err));
  if (userId && opts.notifyAssignee !== false) {
    const settings = await prisma.leadSettings.findUnique({ where: { workspaceId: lead.workspaceId }, select: { slaEnabled: true, slaMinutes: true } });
    const by = settings?.slaEnabled && settings.slaMinutes.length ? ` Please contact them within ${settings.slaMinutes[0]} minutes.` : "";
    await notify({
      orgId: lead.orgId,
      workspaceId: lead.workspaceId,
      type: "lead_sla.assigned",
      title: `New lead for you: ${leadName(lead)}`,
      body: [lead.campaignName ? `Campaign: ${lead.campaignName}` : lead.formName ? `Form: ${lead.formName}` : null, lead.phone ? `Phone: ${lead.phone}` : null].filter(Boolean).join(" · ") + by,
      link: leadLink(lead),
      userIds: [userId],
    }).catch((err) => console.error("[leads] assignment alert failed", lead.id, err));
  }
  return updated;
}

/** Records the team's first contact with a lead. Later contacts change nothing. Returns true when this was the first. */
export async function markFirstContact(leadId: string, via: FirstContactVia, at = new Date()): Promise<boolean> {
  const { count } = await prisma.lead.updateMany({ where: { id: leadId, firstContactedAt: null }, data: { firstContactedAt: at, firstContactVia: via } });
  return count > 0;
}

type Settings = Pick<
  LeadSettings,
  "whatsappAutoReply" | "whatsappTemplate" | "whatsappLanguage" | "whatsappTemplateName" | "whatsappRequireConsent" | "emailAutoReply" | "emailSubject" | "emailBody"
> &
  Partial<Pick<LeadSettings, "whatsappCampaignNumbers">>;

/** Why the instant WhatsApp reply can't go to this lead, or null when it can (and the number to send to). */
export function whatsappReplyBlock(lead: Pick<Lead, "phone" | "fields" | "quality">, settings: Settings, timezone: string): { reason: string } | { to: string } {
  if (lead.quality !== "VALID") return { reason: "Not sent: the lead looks suspicious or spam." };
  // A valid number for its country (libphonenumber), read with the workspace's calling code when typed without one.
  const to = whatsappNumberOf(lead.phone, callingCodeOfZone(timezone));
  if (!to) return { reason: "Not sent: the lead gave no phone number WhatsApp can reach." };
  const consent = messagingConsentOf((lead.fields ?? {}) as Record<string, string[]>);
  if (consent === false) return { reason: "Not sent: the lead said no to WhatsApp messages." };
  if (settings.whatsappRequireConsent && consent !== true) return { reason: "Not sent: the form has no WhatsApp consent answer." };
  return { to };
}

/** The instant WhatsApp and email replies, each sent at most once per lead. Never throws. */
export async function sendAutoReplies(lead: Lead, settings: Settings, workspace: { name: string; timezone: string }) {
  const errors: string[] = [];
  if (settings.whatsappAutoReply && settings.whatsappTemplate) {
    const check = whatsappReplyBlock(lead, settings, workspace.timezone);
    // The routing rule's number, else the campaign's, else the default number.
    const account = await whatsappAccountForLead(lead, { whatsappCampaignNumbers: settings.whatsappCampaignNumbers ?? [] });
    if ("reason" in check) errors.push(check.reason);
    else if (!account) errors.push("Not sent: connect the workspace's WhatsApp number first.");
    else {
      // Claim first, so two arrivals of the same lead never send twice.
      const { count } = await prisma.lead.updateMany({ where: { id: lead.id, whatsappAutoReplyAt: null }, data: { whatsappAutoReplyAt: new Date() } });
      if (count) {
        const first = lead.name?.trim().split(/\s+/)[0] || "there";
        const sent = await sendWhatsAppMessage(account, check.to, { template: settings.whatsappTemplate, language: settings.whatsappLanguage, params: settings.whatsappTemplateName ? [first] : [] }, { auto: true, leadId: lead.id }).catch(
          (err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }),
        );
        if (!sent.ok) errors.push(`WhatsApp: ${sent.error ?? "not sent"}`);
      }
    }
  }
  if (settings.emailAutoReply && settings.emailSubject && settings.emailBody) {
    const email = checkEmail(lead.email);
    if (lead.quality !== "VALID") errors.push("Email not sent: the lead looks suspicious or spam.");
    else if (!email?.valid || email.disposable) errors.push("Email not sent: no valid email address.");
    else {
      const { count } = await prisma.lead.updateMany({ where: { id: lead.id, emailAutoReplyAt: null }, data: { emailAutoReplyAt: new Date() } });
      if (count) {
        const subject = fillReplyTemplate(settings.emailSubject, lead).slice(0, 150);
        await sendMail({
          to: lead.email!.trim(),
          subject,
          heading: esc(subject),
          body: esc(fillReplyTemplate(settings.emailBody, lead)).replace(/\n/g, "<br>"),
          fromName: workspace.name,
          brand: { name: workspace.name },
        }).catch((err: unknown) => errors.push(`Email: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`));
      }
    }
  }
  if (errors.length) await prisma.lead.update({ where: { id: lead.id }, data: { autoReplyError: errors.join(" ").slice(0, 500) } }).catch(() => undefined);
}

/**
 * Runs the arrival steps for newly saved leads. Never throws: a problem here must not lose or fail an intake.
 * `channel: "whatsapp"`: the lead wrote in on WhatsApp, so no instant reply goes back (the chat is in the inbox).
 */
export async function onLeadsArrived(leadIds: string[], opts: { channel?: "whatsapp"; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  for (const id of [...new Set(leadIds)]) {
    try {
      await assessLeadQuality(id);
      const lead = await prisma.lead.findUnique({
        where: { id },
        include: { workspace: { select: { name: true, timezone: true, archivedAt: true, leadSettings: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
      });
      if (!lead || lead.workspace.archivedAt || isOrgLocked(lead.workspace.org)) continue;
      const fresh = now.getTime() - lead.createdTime.getTime() < FRESH_LEAD_MS;
      if (!fresh || lead.quality === "SPAM") continue;
      const settings = lead.workspace.leadSettings;
      // The SLA clock starts on arrival (only ever once).
      await prisma.lead.updateMany({ where: { id, slaStartAt: null }, data: { slaStartAt: now } });
      if (!settings) continue;
      let current: Lead = lead;
      if (settings.routingEnabled && !lead.assignedToId) {
        const pick = await pickAssignee(lead, lead.workspace.timezone, lead.orgId, now);
        if (pick) current = await assignLead(lead, pick.userId, { ruleId: pick.ruleId });
      }
      if (opts.channel !== "whatsapp") await sendAutoReplies(current, settings, lead.workspace);
    } catch (err) {
      console.error("[leads] arrival steps failed", id, err);
    }
  }
}

/** SLA alerts for leads still waiting for a first contact. Runs every minute; each step is alerted once. */
export async function checkLeadSla(now = new Date()) {
  const all = await prisma.leadSettings.findMany({
    where: { slaEnabled: true, workspace: { archivedAt: null } },
    include: { workspace: { select: { id: true, orgId: true, timezone: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
  });
  let alerts = 0;
  for (const s of all) {
    if (isOrgLocked(s.workspace.org)) continue;
    const steps = [...new Set(s.slaMinutes)].filter((m) => m > 0).sort((a, b) => a - b);
    if (!steps.length) continue;
    const leads = await prisma.lead.findMany({
      where: {
        workspaceId: s.workspaceId,
        firstContactedAt: null,
        status: "NEW",
        quality: { not: "SPAM" },
        slaLevel: { lt: steps.length },
        slaStartAt: { lte: new Date(now.getTime() - steps[0]! * 60_000), gte: new Date(now.getTime() - steps.at(-1)! * 60_000 - SLA_GRACE_MS) },
      },
      orderBy: { slaStartAt: "asc" },
      take: 500,
    });
    const names = new Map<string, string>();
    for (const lead of leads) {
      const waited = (now.getTime() - lead.slaStartAt!.getTime()) / 60_000;
      const level = steps.filter((m) => waited >= m).length;
      if (level <= lead.slaLevel) continue;
      // Claimed by level, so two workers never send the same step.
      const { count } = await prisma.lead.updateMany({ where: { id: lead.id, slaLevel: lead.slaLevel, firstContactedAt: null }, data: { slaLevel: level } });
      if (!count) continue;
      const step = steps[level - 1]!;
      if (lead.assignedToId && !names.has(lead.assignedToId)) {
        names.set(lead.assignedToId, (await prisma.user.findUnique({ where: { id: lead.assignedToId }, select: { name: true } }))?.name ?? "a former member");
      }
      const owner = lead.assignedToId ? names.get(lead.assignedToId)! : null;
      // The first step goes to the assignee; later steps (or any step of an unassigned lead) to the managers too.
      const escalate = level > 1 || !lead.assignedToId;
      const managers = escalate ? (s.escalateToUserIds.length ? { userIds: s.escalateToUserIds } : { roles: LEAD_ROLES }) : {};
      await notify({
        orgId: s.workspace.orgId,
        workspaceId: s.workspaceId,
        type: escalate ? "lead_sla.escalated" : "lead_sla.missed",
        title: `${escalate ? "Escalation: " : ""}${leadName(lead)} not contacted in ${step} min`,
        body: `${owner ? `Assigned to ${owner}.` : "Nobody is assigned."} Waiting ${Math.floor(waited)} minutes${lead.campaignName ? ` · ${lead.campaignName}` : ""}.`,
        link: leadLink(lead),
        userIds: [...(lead.assignedToId ? [lead.assignedToId] : []), ...("userIds" in managers ? managers.userIds! : [])],
        roles: "roles" in managers ? managers.roles : undefined,
        email: escalate,
      }).catch((err) => console.error("[leads] SLA alert failed", lead.id, err));
      alerts++;
    }
  }
  return { workspaces: all.length, alerts };
}
