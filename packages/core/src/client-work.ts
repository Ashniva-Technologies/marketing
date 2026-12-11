/**
 * Client approvals, requests and tasks: notifications both ways, the campaign builder's
 * approval gate, and the worker's overdue reminders.
 *
 * The agency hears about it in the app (bell, push, email per preference, opt-in Slack/webhooks)
 * through notify() with types under "client_work.". Clients hear about it by email in the
 * agency's name, with links to the agency's own portal domain; their "clientWork" email
 * preference is respected too.
 */
import { createHash } from "node:crypto";
import { prisma, type Role } from "@ashniva/db";
import { planHasFeature, stableStringify, type PlanId } from "@ashniva/shared";
import { isOrgLocked } from "./entitlements";
import { esc, sendMail } from "./mailer";
import { emailOptOuts, notify } from "./notifications";

const AGENCY_ROLES: Role[] = ["OWNER", "ADMIN", "MANAGER"];

/** SHA-256 of a campaign draft's reviewed content (name and payload). */
export function draftContentHash(draft: { name: string; payload: unknown }) {
  return createHash("sha256").update(stableStringify({ name: draft.name, payload: draft.payload })).digest("hex");
}

export const contentHash = (value: unknown) => createHash("sha256").update(stableStringify(value)).digest("hex");

/** A portal workspace's live portal: the org's plan includes it, it's on, and a domain is verified. */
export async function portalFor(orgId: string, workspaceId: string) {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, include: { clientPortal: true } });
  if (!org?.clientPortal?.enabled || !planHasFeature(org.plan as PlanId, "white_label") || isOrgLocked(org)) return null;
  const [ws, domain] = await Promise.all([
    prisma.portalWorkspace.findUnique({ where: { workspaceId } }),
    prisma.portalDomain.findFirst({ where: { orgId, verifiedAt: { not: null } }, orderBy: { verifiedAt: "asc" } }),
  ]);
  if (!ws?.enabled || ws.orgId !== orgId || !domain) return null;
  return { org, portal: org.clientPortal, origin: portalOriginFor(domain.hostname) };
}

/** https://<domain> in production; on a development *.localhost name, the app's own scheme and port. */
export function portalOriginFor(hostname: string) {
  const web = process.env.WEB_URL || "http://localhost:3100";
  if (process.env.NODE_ENV !== "production" && hostname.endsWith(".localhost")) {
    try {
      const u = new URL(web);
      return `${u.protocol}//${hostname}${u.port ? `:${u.port}` : ""}`;
    } catch {
      // fall through
    }
  }
  return `https://${hostname}`;
}

/** Users with the Client role who are assigned this workspace (the people who approve in the portal). */
export async function workspaceClients(orgId: string, workspaceId: string) {
  const rows = await prisma.membership.findMany({
    where: { orgId, role: "CLIENT", workspaces: { some: { workspaceId } } },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  return rows.map((r) => r.user);
}

export interface ClientEmail {
  orgId: string;
  workspaceId: string;
  subject: string;
  /** Plain text (escaped here) */
  body: string;
  /** Portal path, e.g. /approvals/<id> */
  path: string;
  ctaLabel: string;
  /** Only these clients (default: every client of the workspace) */
  userIds?: string[];
}

/** Emails the workspace's clients in the agency's name with a link into the portal. Returns how many were emailed. */
export async function emailClients(input: ClientEmail): Promise<number> {
  const live = await portalFor(input.orgId, input.workspaceId);
  if (!live) return 0;
  let clients = await workspaceClients(input.orgId, input.workspaceId);
  if (input.userIds) clients = clients.filter((c) => input.userIds!.includes(c.id));
  const optedOut = await emailOptOuts(clients.map((c) => c.id), "clientWork");
  const to = clients.filter((c) => !optedOut.has(c.id)).map((c) => c.email);
  if (to.length === 0) return 0;
  const name = live.portal.appName || live.org.brandName || live.org.name;
  const support = live.portal.supportEmail ? `<br><br>Questions? Write to ${esc(live.portal.supportEmail)}.` : "";
  await sendMail({
    to,
    subject: input.subject,
    heading: esc(input.subject),
    body: `${esc(input.body).replace(/\n/g, "<br>")}${support}`,
    cta: { label: input.ctaLabel, url: `${live.origin}${input.path}` },
    brand: { name, color: live.org.brandColor, logoUrl: live.org.brandLogoUrl ? `${live.origin}/api/portal/brand/logo` : null },
    fromName: live.portal.emailSenderName || name,
  }).catch((err) => console.error("[client-work] client email failed", err));
  return to.length;
}

export interface AgencyNotice {
  orgId: string;
  workspaceId: string;
  /** Without the "client_work." prefix, e.g. "approved" */
  type: string;
  title: string;
  body?: string;
  link: string;
  ctaLabel?: string;
  /** Specific people (e.g. the assignee); default: owners, admins and the workspace's managers */
  userIds?: string[];
}

/** Bell, push, email (per the "clientWork" preference) and opted-in Slack/webhook channels. Never fails the caller. */
export async function notifyAgency(n: AgencyNotice) {
  await notify({
    orgId: n.orgId,
    workspaceId: n.workspaceId,
    type: `client_work.${n.type}`,
    title: n.title,
    body: n.body,
    link: n.link,
    ctaLabel: n.ctaLabel,
    ...(n.userIds?.length ? { userIds: n.userIds } : { roles: AGENCY_ROLES }),
    email: true,
    emailPref: "clientWork",
  }).catch((err) => console.error("[client-work] notify failed", err));
}

/** Whether a campaign draft may be published, given its client approvals. */
export async function draftApprovalGate(draft: { id: string; name: string; payload: unknown }) {
  const approval = await prisma.clientApproval.findFirst({
    where: { draftId: draft.id, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "desc" },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  if (!approval) return { approval: null, blocked: false, stale: false };
  if (approval.status !== "APPROVED") return { approval, blocked: true, stale: false };
  // Approved: still good only if the draft is what the client saw.
  const stale = approval.versions[0]?.contentHash !== draftContentHash(draft);
  return { approval, blocked: stale, stale };
}

const DAY = 86_400_000;

/**
 * Overdue reminders (run by the worker every 30 minutes):
 *  - tasks past their due date and not done: the assignee (or the workspace's agency team) once per due date;
 *  - approvals waiting on the client past their due date: the clients, at most once a day.
 */
export async function checkClientWorkReminders(now = new Date()) {
  const tasks = await prisma.workTask.findMany({
    where: { status: { not: "DONE" }, dueAt: { lt: now }, overdueNotifiedAt: null, workspace: { archivedAt: null } },
    include: { workspace: { select: { id: true, name: true, org: true } } },
    take: 500,
  });
  let taskReminders = 0;
  for (const t of tasks) {
    // Claim it first so two workers never send the same reminder.
    const claimed = await prisma.workTask.updateMany({ where: { id: t.id, overdueNotifiedAt: null }, data: { overdueNotifiedAt: now } });
    if (claimed.count === 0 || isOrgLocked(t.workspace.org)) continue;
    await notifyAgency({
      orgId: t.orgId,
      workspaceId: t.workspaceId,
      type: "task_overdue",
      title: `Overdue: ${t.title}`,
      body: `Due ${t.dueAt!.toISOString().slice(0, 10)} in ${t.workspace.name}.`,
      link: `/w/${t.workspaceId}/tasks?task=${t.id}`,
      ctaLabel: "Open task",
      userIds: t.assigneeId ? [t.assigneeId] : undefined,
    });
    taskReminders++;
  }

  const approvals = await prisma.clientApproval.findMany({
    where: { status: "PENDING", dueAt: { lt: now }, OR: [{ remindedAt: null }, { remindedAt: { lt: new Date(now.getTime() - DAY) } }], workspace: { archivedAt: null } },
    take: 500,
  });
  let approvalReminders = 0;
  for (const a of approvals) {
    const claimed = await prisma.clientApproval.updateMany({ where: { id: a.id, status: "PENDING", remindedAt: a.remindedAt }, data: { remindedAt: now } });
    if (claimed.count === 0) continue;
    const sent = await emailClients({
      orgId: a.orgId,
      workspaceId: a.workspaceId,
      subject: `Reminder: “${a.title}” is waiting for your approval`,
      body: `Your agency is waiting for your answer on “${a.title}” (version ${a.version}). Approve it or tell them what to change.`,
      path: `/approvals/${a.id}`,
      ctaLabel: "Review now",
    });
    if (sent) approvalReminders++;
  }
  return { tasks: taskReminders, approvals: approvalReminders };
}
