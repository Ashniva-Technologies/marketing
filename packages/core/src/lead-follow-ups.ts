/**
 * Follow-ups on a lead: a person schedules "call back Tuesday", the lead carries the soonest open one in `nextFollowUpAt`,
 * a reminder goes out once when it falls due, and a lead that is Won or Lost closes its open follow-ups.
 */
import { prisma, type LeadFollowUp } from "@ashniva/db";
import { nextFollowUpOf } from "@ashniva/shared";
import { leadLink } from "./lead-routing";
import { notify } from "./notifications";
import { isOrgLocked } from "./entitlements";

/** Keeps `leads.nextFollowUpAt` equal to the soonest open follow-up (null when none). Returns it. */
export async function syncNextFollowUp(leadId: string): Promise<Date | null> {
  const open = await prisma.leadFollowUp.findMany({ where: { leadId, doneAt: null }, select: { dueAt: true } });
  const next = nextFollowUpOf(open.map((f) => f.dueAt));
  await prisma.lead.updateMany({ where: { id: leadId }, data: { nextFollowUpAt: next } });
  return next;
}

export interface ScheduleInput {
  dueAt: Date;
  note?: string | null;
  assignedToId?: string | null;
  createdById?: string | null;
}

export class FollowUpError extends Error {
  constructor(public code: "past_due" | "lead_closed" | "not_found", message: string) {
    super(message);
  }
}

/** Schedules a follow-up. A lead already Won or Lost takes none (it would never be worked). */
export async function scheduleFollowUp(lead: { id: string; workspaceId: string; status: string; assignedToId?: string | null }, input: ScheduleInput, now = new Date()): Promise<LeadFollowUp> {
  if (lead.status === "WON" || lead.status === "LOST") throw new FollowUpError("lead_closed", "This lead is closed. Reopen it to schedule a follow-up.");
  if (Number.isNaN(input.dueAt.getTime()) || input.dueAt.getTime() < now.getTime() - 60_000) throw new FollowUpError("past_due", "Pick a time in the future.");
  // The same moment twice is the same follow-up (a CRM feed sends it on every read).
  const same = await prisma.leadFollowUp.findFirst({ where: { leadId: lead.id, doneAt: null, dueAt: input.dueAt } });
  if (same) return same;
  const row = await prisma.leadFollowUp.create({
    data: { workspaceId: lead.workspaceId, leadId: lead.id, dueAt: input.dueAt, note: input.note?.trim() || null, assignedToId: input.assignedToId ?? lead.assignedToId ?? null, createdById: input.createdById ?? null },
  });
  await syncNextFollowUp(lead.id);
  return row;
}

/** Marks a follow-up done (or cancelled). */
export async function completeFollowUp(workspaceId: string, followUpId: string, by: string | null, outcome: "DONE" | "CANCELLED" = "DONE", now = new Date()): Promise<LeadFollowUp> {
  const row = await prisma.leadFollowUp.findFirst({ where: { id: followUpId, workspaceId } });
  if (!row) throw new FollowUpError("not_found", "Follow-up not found.");
  if (row.doneAt) return row;
  const done = await prisma.leadFollowUp.update({ where: { id: row.id }, data: { doneAt: now, doneById: by, outcome } });
  await syncNextFollowUp(row.leadId);
  return done;
}

/** A lead that is Won or Lost has nothing left to follow up. */
export async function closeOpenFollowUps(leadId: string, outcome: "LEAD_WON" | "LEAD_LOST", now = new Date()): Promise<number> {
  const { count } = await prisma.leadFollowUp.updateMany({ where: { leadId, doneAt: null }, data: { doneAt: now, outcome } });
  if (count) await prisma.lead.updateMany({ where: { id: leadId }, data: { nextFollowUpAt: null } });
  return count;
}

/** Reminders for follow-ups that fell due. Each goes out once, to whoever it is assigned to (else the lead's assignee). */
export async function sendFollowUpReminders(now = new Date()) {
  const due = await prisma.leadFollowUp.findMany({
    where: { doneAt: null, reminderSentAt: null, dueAt: { lte: now }, lead: { workspace: { archivedAt: null } } },
    include: { lead: true },
    orderBy: { dueAt: "asc" },
    take: 500,
  });
  let sent = 0;
  const orgs = new Map<string, { orgId: string; locked: boolean }>();
  for (const f of due) {
    // Claimed first, so two workers never send the same reminder.
    const { count } = await prisma.leadFollowUp.updateMany({ where: { id: f.id, reminderSentAt: null, doneAt: null }, data: { reminderSentAt: now } });
    if (!count) continue;
    let org = orgs.get(f.workspaceId);
    if (!org) {
      const ws = await prisma.workspace.findUnique({ where: { id: f.workspaceId }, select: { orgId: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } });
      if (!ws) continue;
      org = { orgId: ws.orgId, locked: isOrgLocked(ws.org) };
      orgs.set(f.workspaceId, org);
    }
    if (org.locked) continue;
    const who = f.assignedToId ?? f.lead.assignedToId;
    const name = f.lead.name?.trim() || f.lead.phone?.trim() || f.lead.email?.trim() || "A lead";
    await notify({
      orgId: org.orgId,
      workspaceId: f.workspaceId,
      type: "lead_sla.follow_up_due",
      title: `Follow up with ${name}`,
      body: f.note ? f.note.slice(0, 200) : "A follow-up is due.",
      link: leadLink(f.lead),
      userIds: who ? [who] : [],
      roles: who ? undefined : ["OWNER", "ADMIN"],
    }).catch((err) => console.error("[leads] follow-up reminder failed", f.id, err));
    sent++;
  }
  return { due: due.length, sent };
}

/**
 * "The next follow-up is at this time": from the app's PATCH, a CRM feed or an inbound webhook. A time replaces nothing
 * (the same moment is the same follow-up); null cancels what is open.
 */
export async function setNextFollowUp(lead: { id: string; workspaceId: string; status: string; assignedToId?: string | null }, dueAt: Date | null, by: string | null = null, now = new Date()): Promise<void> {
  if (dueAt === null) {
    await prisma.leadFollowUp.updateMany({ where: { leadId: lead.id, doneAt: null }, data: { doneAt: now, doneById: by, outcome: "CANCELLED" } });
    await syncNextFollowUp(lead.id);
    return;
  }
  await scheduleFollowUp(lead, { dueAt, createdById: by }, now);
}
