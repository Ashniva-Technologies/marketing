/**
 * Client health and feedback (NPS).
 *
 *  - Health: the worker computes each client's (workspace's) signals once a day (results against goals and the 30 days
 *    before, spend pacing, client responsiveness, overdue invoices, feedback, overdue tasks, open onboarding, sync
 *    errors) and turns them into a 0–100 score with reasons through computeHealthScore() in @ashniva/shared, where the
 *    weights live. A drop (worse level, or 10+ points below the week's best) alerts the account owner.
 *  - Feedback: on a monthly (or every 2/3/6 months) schedule, client contacts (Client updates contacts and the
 *    workspace's Client users) get an email with one-click 0–10 links. Each link carries an HMAC-signed token whose
 *    random part is stored hashed and expires; the same survey shows in the client portal. A low score (0–6) makes a
 *    task for the account owner and an alert.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma, type Organization, type Workspace } from "@ashniva/db";
import {
  FEEDBACK_TTL_DAYS,
  HEALTH_COMPONENTS,
  LOW_FEEDBACK_SCORE,
  addDays,
  computeHealthScore,
  hasAllWorkspaceAccess,
  healthAlertReason,
  healthLevelLabel,
  npsOf,
  type ClientHealthDetailDTO,
  type ClientHealthOverviewDTO,
  type ClientHealthRowDTO,
  type ClientSuccessSettingsInput,
  type FeedbackAnswerInput,
  type FeedbackPublicDTO,
  type FeedbackResponseDTO,
  type HealthLevel,
  type HealthResult,
  type HealthSignals,
  type Role,
} from "@ashniva/shared";
import { audit } from "./audit";
import { notifyAgency, portalFor, workspaceClients } from "./client-work";
import { settingsInput } from "./client-updates";
import { sha256, randomToken } from "./crypto";
import { dayStartIn } from "./crm-sync";
import { dayIn, periodTotals } from "./digest";
import { isOrgLocked } from "./entitlements";
import { requireEnv } from "./env";
import { esc, sendMail } from "./mailer";
import { countLeads, daysInMonth, goalsFor, monthActuals, monthOf, workspaceGoalProgress } from "./workspace-goals";

type Ws = Pick<Workspace, "id" | "orgId" | "name" | "currency" | "timezone">;

export class ClientHealthError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ClientHealthError";
  }
}

const DAY_MS = 86_400_000;
const daysBetween = (a: Date, b: Date) => Math.max(0, Math.floor((b.getTime() - a.getTime()) / DAY_MS));

// ───────── Signals ─────────

/** Everything the score is computed from, read from the database as of `now`. */
export async function healthSignals(ws: Ws, now = new Date()): Promise<HealthSignals> {
  const today = dayIn(now, ws.timezone);
  const last = { from: addDays(today, -30), to: addDays(today, -1) };
  const prev = { from: addDays(today, -60), to: addDays(today, -31) };
  const since30 = new Date(now.getTime() - 30 * DAY_MS);
  const since60 = new Date(now.getTime() - 60 * DAY_MS);

  const [totals, leads, leadsPrev, progress, accounts] = await Promise.all([
    periodTotals(ws, { current: last, previous: prev }),
    countLeads(ws, last.from, last.to),
    countLeads(ws, prev.from, prev.to),
    workspaceGoalProgress(ws.id, { now }),
    prisma.adAccount.findMany({ where: { workspaceId: ws.id }, select: { id: true, lastSyncedAt: true, createdAt: true, connectionId: true, connection: { select: { status: true, syncStatus: true, lastSyncError: true } } } }),
  ]);

  // Results: the last 30 days against the 30 before, and this month's goals.
  const spend = totals?.current.spend ?? 0;
  const spendPrev = totals?.previous.spend ?? 0;
  const rev = totals?.current.conversionValue ?? 0;
  const revPrev = totals?.previous.conversionValue ?? 0;
  const judged = progress?.items.filter((i) => i.onTrack != null) ?? [];
  const results: HealthSignals["results"] = {
    leads,
    leadsPrev,
    cpl: leads > 0 ? spend / leads : null,
    cplPrev: leadsPrev > 0 ? spendPrev / leadsPrev : null,
    roas: spend > 0 && rev > 0 ? rev / spend : null,
    roasPrev: spendPrev > 0 && revPrev > 0 ? revPrev / spendPrev : null,
    spend,
    goalsOnTrack: judged.filter((i) => i.onTrack).length,
    goalsJudged: judged.length,
  };

  // Pacing: month-to-date spend against the monthly budget's pace (from the 3rd, so one day's spend can't swing it).
  let pacing: HealthSignals["pacing"] = null;
  const month = monthOf(today);
  const elapsed = Number(today.slice(8, 10)) - 1;
  if (elapsed >= 2) {
    const { goals } = await goalsFor(ws.id, month);
    if (goals.spend) {
      const a = await monthActuals(ws, month, addDays(today, -1));
      const expected = (goals.spend * elapsed) / daysInMonth(month);
      if (expected > 0) pacing = { ratio: a.spend / expected };
    }
  }

  // Responsiveness: approvals, tasks waiting on the client, portal visits and the client's last word.
  const clients = await workspaceClients(ws.orgId, ws.id);
  const clientIds = clients.map((c) => c.id);
  const live = await portalFor(ws.orgId, ws.id);
  const [decided, pendingOverdue, waiting, approvalCount, portalVisits, lastApprovalComment, lastTaskComment, lastRequest, lastAnswer] = await Promise.all([
    prisma.clientApproval.findMany({ where: { workspaceId: ws.id, decidedAt: { gte: since60 }, status: { in: ["APPROVED", "CHANGES_REQUESTED"] } }, select: { createdAt: true, decidedAt: true } }),
    prisma.clientApproval.count({ where: { workspaceId: ws.id, status: "PENDING", OR: [{ dueAt: { lt: now } }, { dueAt: null, updatedAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } }] } }),
    prisma.workTask.count({ where: { workspaceId: ws.id, status: "WAITING_CLIENT", updatedAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } } }),
    prisma.clientApproval.count({ where: { workspaceId: ws.id } }),
    live && clientIds.length ? prisma.session.count({ where: { portalOrgId: ws.orgId, userId: { in: clientIds }, createdAt: { gte: since30 } } }) : Promise.resolve(null),
    prisma.clientApprovalComment.findFirst({ where: { fromClient: true, approval: { workspaceId: ws.id } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.workTaskComment.findFirst({ where: { fromClient: true, task: { workspaceId: ws.id } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.workTask.findFirst({ where: { workspaceId: ws.id, requestedById: { not: null } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.clientFeedback.findFirst({ where: { workspaceId: ws.id, respondedAt: { not: null } }, orderBy: { respondedAt: "desc" }, select: { respondedAt: true } }),
  ]);
  const lastActivity = [lastApprovalComment?.createdAt, lastTaskComment?.createdAt, lastRequest?.createdAt, lastAnswer?.respondedAt].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
  const hasClientSide = clients.length > 0 || approvalCount > 0 || !!live;
  const responsiveness: HealthSignals["responsiveness"] = hasClientSide
    ? {
        avgApprovalWaitDays: decided.length ? decided.reduce((s, a) => s + (a.decidedAt!.getTime() - a.createdAt.getTime()) / DAY_MS, 0) / decided.length : null,
        approvalsOverdue: pendingOverdue,
        tasksWaitingOnClient: waiting,
        portalLogins30d: portalVisits,
        daysSinceClientActivity: lastActivity ? daysBetween(lastActivity, now) : null,
      }
    : null;

  // Invoices: issued ones past their due date (J7).
  const todayDate = new Date(`${today}T00:00:00Z`);
  const [issued, overdue] = await Promise.all([
    prisma.invoice.count({ where: { workspaceId: ws.id, kind: "INVOICE", status: { notIn: ["DRAFT", "VOID"] } } }),
    prisma.invoice.findMany({ where: { workspaceId: ws.id, kind: "INVOICE", OR: [{ status: "OVERDUE" }, { status: { in: ["ISSUED", "PARTLY_PAID"] }, dueDate: { lt: todayDate } }] }, select: { dueDate: true } }),
  ]);
  const invoices: HealthSignals["invoices"] = issued
    ? { overdue: overdue.length, maxDaysOverdue: overdue.reduce((m, i) => Math.max(m, i.dueDate ? daysBetween(i.dueDate, todayDate) : 0), 0) }
    : null;

  // Feedback: the last 120 days' ratings.
  const ratings = await prisma.clientFeedback.findMany({ where: { workspaceId: ws.id, score: { not: null }, respondedAt: { gte: new Date(now.getTime() - 120 * DAY_MS) } }, select: { score: true } });
  const feedback: HealthSignals["feedback"] = ratings.length ? { average: ratings.reduce((s, r) => s + r.score!, 0) / ratings.length, responses: ratings.length } : null;

  const [tasksOverdue, onboarding] = await Promise.all([
    prisma.workTask.count({ where: { workspaceId: ws.id, status: { notIn: ["DONE", "WAITING_CLIENT"] }, dueAt: { lt: now } } }),
    prisma.clientOnboarding.findUnique({ where: { workspaceId: ws.id }, select: { createdAt: true, completedAt: true } }),
  ]);

  // Connections: broken logins or failing syncs, and accounts that stopped syncing.
  let connections: HealthSignals["connections"] = null;
  if (accounts.length) {
    const brokenConnections = new Set(accounts.filter((a) => a.connection.status !== "ACTIVE" || a.connection.syncStatus === "FAILED").map((a) => a.connectionId));
    const staleCut = new Date(now.getTime() - 2 * DAY_MS);
    const stale = accounts.filter((a) => !brokenConnections.has(a.connectionId) && (a.lastSyncedAt ? a.lastSyncedAt < staleCut : a.createdAt < staleCut)).length;
    connections = { broken: brokenConnections.size, stale };
  }

  return {
    results,
    pacing,
    responsiveness,
    invoices,
    feedback,
    tasks: { overdue: tasksOverdue },
    onboarding: onboarding && !onboarding.completedAt ? { daysOpen: daysBetween(onboarding.createdAt, now) } : null,
    connections,
  };
}

// ───────── Score, history, alerts ─────────

async function successSettings(workspaceId: string) {
  return prisma.clientSuccessSettings.findUnique({ where: { workspaceId } });
}

/** Computes today's score for one client, stores it (once per local day; again = replaced) and alerts on a drop. */
export async function scoreClientHealth(ws: Ws, now = new Date(), opts: { alert?: boolean } = {}): Promise<HealthResult & { day: string; alerted: string | null }> {
  const day = dayIn(now, ws.timezone);
  const signals = await healthSignals(ws, now);
  const result = computeHealthScore(signals);
  const data = { score: result.score, level: result.level, components: result.components as never, reasons: result.reasons, signals: signals as never, createdAt: now };
  await prisma.clientHealthScore.upsert({ where: { workspaceId_day: { workspaceId: ws.id, day } }, create: { orgId: ws.orgId, workspaceId: ws.id, day, ...data }, update: data });

  let alerted: string | null = null;
  if (opts.alert !== false) {
    const recent = await prisma.clientHealthScore.findMany({ where: { workspaceId: ws.id, day: { lt: day, gte: addDays(day, -8) } }, orderBy: { day: "asc" }, select: { score: true, level: true } });
    const settings = await successSettings(ws.id);
    alerted = healthAlertReason({ score: result.score, level: result.level }, recent.map((r) => ({ score: r.score, level: r.level as HealthLevel })), settings?.lastAlertAt ?? null, now);
    if (alerted) {
      await notifyAgency({
        orgId: ws.orgId,
        workspaceId: ws.id,
        type: "health_drop",
        title: `${ws.name}'s health ${alerted}`,
        body: [`Score ${result.score}/100 (${healthLevelLabel(result.level)}).`, ...result.reasons.slice(0, 3)].join("\n"),
        link: `/w/${ws.id}/health`,
        ctaLabel: "See why",
        userIds: settings?.ownerId ? [settings.ownerId] : undefined,
      });
      await prisma.clientSuccessSettings.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, orgId: ws.orgId, lastAlertAt: now }, update: { lastAlertAt: now } });
    }
  }
  return { ...result, day, alerted };
}

/** The worker's daily pass: every live client without a score for its local today (from 5:00), up to `limit` a run. */
export async function scoreDueClients(now = new Date(), limit = 300): Promise<{ scored: number; alerts: number; failed: number }> {
  const workspaces = await prisma.workspace.findMany({ where: { archivedAt: null }, include: { org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } }, orderBy: { createdAt: "asc" } });
  let scored = 0;
  let alerts = 0;
  let failed = 0;
  for (const w of workspaces) {
    if (scored >= limit) break;
    if (isOrgLocked(w.org, now)) continue;
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: w.timezone, hour: "2-digit", hourCycle: "h23" }).format(now));
    if (hour < 5) continue;
    const day = dayIn(now, w.timezone);
    if (await prisma.clientHealthScore.findUnique({ where: { workspaceId_day: { workspaceId: w.id, day } }, select: { id: true } })) continue;
    try {
      const r = await scoreClientHealth(w, now);
      scored++;
      if (r.alerted) alerts++;
    } catch (err) {
      failed++;
      console.error("[client health] score failed", w.id, err);
    }
  }
  return { scored, alerts, failed };
}

// ───────── Settings ─────────

/** The agency members who can open this workspace (account owner candidates). */
export async function workspaceTeam(orgId: string, workspaceId: string) {
  const rows = await prisma.membership.findMany({
    where: { orgId, OR: [{ role: { in: ["OWNER", "ADMIN"] } }, { role: { in: ["MANAGER", "ANALYST"] }, workspaces: { some: { workspaceId } } }] },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({ id: r.user.id, name: r.user.name }));
}

/** The next survey: `feedbackDay` at 10:00 local, `monthsAhead` months after the month of `after` (and after it). */
export function nextFeedbackAt(s: { feedbackDay: number }, timezone: string, after: Date, monthsAhead = 0): Date {
  const local = dayIn(after, timezone);
  let y = Number(local.slice(0, 4));
  let m = Number(local.slice(5, 7)) + monthsAhead;
  for (let i = 0; i < 3; i++) {
    while (m > 12) {
      m -= 12;
      y++;
    }
    const day = `${y}-${String(m).padStart(2, "0")}-${String(s.feedbackDay).padStart(2, "0")}`;
    const at = new Date(dayStartIn(day, timezone).getTime() + 10 * 3600_000);
    if (at > after) return at;
    m++;
  }
  throw new Error("No feedback date found");
}

export async function saveClientSuccessSettings(ws: Ws, input: ClientSuccessSettingsInput, userId: string | null, now = new Date()) {
  if (input.ownerId && !(await workspaceTeam(ws.orgId, ws.id)).some((m) => m.id === input.ownerId)) {
    throw new ClientHealthError(400, "The account owner must be on the agency team with access to this workspace.");
  }
  const before = await successSettings(ws.id);
  const scheduleChanged = !before || before.feedbackEnabled !== input.feedbackEnabled || before.feedbackDay !== input.feedbackDay || before.feedbackEveryMonths !== input.feedbackEveryMonths;
  const nextAt = input.feedbackEnabled ? (scheduleChanged || !before?.nextFeedbackAt ? nextFeedbackAt(input, ws.timezone, now) : before.nextFeedbackAt) : null;
  const data = { ownerId: input.ownerId, feedbackEnabled: input.feedbackEnabled, feedbackEveryMonths: input.feedbackEveryMonths, feedbackDay: input.feedbackDay, nextFeedbackAt: nextAt, updatedById: userId };
  const row = await prisma.clientSuccessSettings.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, orgId: ws.orgId, ...data }, update: data });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ["ownerId", "feedbackEnabled", "feedbackEveryMonths", "feedbackDay"] as const) {
    const a = before ? before[k] : null;
    if (a !== input[k]) changes[k] = { from: a, to: input[k] };
  }
  if (Object.keys(changes).length) await audit({ orgId: ws.orgId, workspaceId: ws.id, userId, action: "client_success.settings_updated", entityType: "workspace", entityId: ws.id, entityName: ws.name, changes });
  return row;
}

// ───────── Feedback: tokens and recipients ─────────

const tokenSecret = () => createHmac("sha256", requireEnv("TOKEN_ENCRYPTION_KEY")).update("client-feedback:v1").digest();
const signPart = (rand: string) => createHmac("sha256", tokenSecret()).update(rand).digest("base64url").slice(0, 32);

/** A new link token: random part (stored hashed) and its signature. */
export function newFeedbackToken(): { token: string; hash: string } {
  const rand = randomToken(24);
  return { token: `${rand}.${signPart(rand)}`, hash: sha256(rand) };
}

/** The hash to look a token up by, when its signature is right; null for a forged or malformed token. */
export function feedbackTokenHash(token: string): string | null {
  const [rand, sig] = token.split(".");
  if (!rand || !sig || rand.length > 64) return null;
  const want = Buffer.from(signPart(rand));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return sha256(rand);
}

/** Who gets the survey: Client updates contacts with an email, and the workspace's Client users (one each per email). */
export async function feedbackRecipients(ws: Pick<Ws, "id" | "orgId">) {
  const [row, clients] = await Promise.all([prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id } }), workspaceClients(ws.orgId, ws.id)]);
  const out = new Map<string, { name: string; email: string; userId: string | null }>();
  for (const c of settingsInput(row).contacts) if (c.email) out.set(c.email.toLowerCase(), { name: c.name, email: c.email.toLowerCase(), userId: null });
  for (const u of clients) {
    const key = u.email.toLowerCase();
    out.set(key, { name: out.get(key)?.name ?? u.name, email: key, userId: u.id });
  }
  return [...out.values()];
}

/** Where survey links point: the agency's portal domain when live, else the app. */
async function feedbackOrigin(orgId: string, workspaceId: string) {
  const live = await portalFor(orgId, workspaceId);
  return { origin: live?.origin ?? (process.env.WEB_URL || "http://localhost:3100").replace(/\/$/, ""), live };
}

const agencyName = (org: Pick<Organization, "name" | "brandName">, portal?: { appName: string | null } | null) => portal?.appName || org.brandName || org.name;

function surveyEmailBody(opts: { name: string; agency: string; workspace: string; origin: string; token: string }) {
  const cell = (n: number) =>
    `<td style="padding:2px"><a href="${esc(`${opts.origin}/feedback/${opts.token}?score=${n}`)}" style="display:inline-block;width:30px;height:30px;line-height:30px;text-align:center;border-radius:6px;border:1px solid #dee2e6;color:#1c2333;text-decoration:none;font-weight:600;font-size:13px">${n}</a></td>`;
  return [
    `Hi ${esc(opts.name)},<br><br>`,
    `How likely are you to recommend ${esc(opts.agency)} to a friend or colleague? One click on a number is enough; you can add a comment after.`,
    `<table style="border-collapse:collapse;margin:18px 0 4px"><tr>${Array.from({ length: 11 }, (_, n) => cell(n)).join("")}</tr></table>`,
    `<table style="width:100%;font-size:11px;color:#868e96;max-width:374px"><tr><td>Not likely</td><td style="text-align:right">Very likely</td></tr></table>`,
    `<p style="color:#868e96;font-size:12px;margin-top:16px">About ${esc(opts.workspace)}. The link works for ${FEEDBACK_TTL_DAYS} days.</p>`,
  ].join("");
}

/**
 * Starts a survey round for one client: a request per recipient (once per round), and the email with one-click links.
 * Requests already answered are left alone; unanswered ones get a fresh link. Returns how many were emailed.
 */
export async function sendFeedbackRound(ws: Ws, opts: { now?: Date; userId?: string | null } = {}): Promise<{ round: string; sent: number; alreadyAnswered: number }> {
  const now = opts.now ?? new Date();
  const recipients = await feedbackRecipients(ws);
  if (!recipients.length) throw new ClientHealthError(400, "Add client contacts with an email (Settings → Client updates) or invite the client to the portal first.");
  const round = monthOf(dayIn(now, ws.timezone));
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: ws.orgId } });
  const { origin, live } = await feedbackOrigin(ws.orgId, ws.id);
  const agency = agencyName(org, live?.portal);
  const expiresAt = new Date(now.getTime() + FEEDBACK_TTL_DAYS * DAY_MS);
  let sent = 0;
  let alreadyAnswered = 0;
  for (const r of recipients) {
    const { token, hash } = newFeedbackToken();
    const existing = await prisma.clientFeedback.findUnique({ where: { workspaceId_round_recipientKey: { workspaceId: ws.id, round, recipientKey: r.email } } });
    if (existing?.respondedAt) {
      alreadyAnswered++;
      continue;
    }
    const row = existing
      ? await prisma.clientFeedback.update({ where: { id: existing.id }, data: { tokenHash: hash, expiresAt, userId: r.userId ?? existing.userId, name: r.name } })
      : await prisma.clientFeedback.create({ data: { orgId: ws.orgId, workspaceId: ws.id, round, recipientKey: r.email, email: r.email, name: r.name, userId: r.userId, tokenHash: hash, expiresAt } });
    try {
      await sendMail({
        to: r.email,
        subject: `How are we doing? A quick question from ${agency}`,
        heading: `How are we doing, ${esc(r.name.split(" ")[0] ?? r.name)}?`,
        body: surveyEmailBody({ name: r.name, agency, workspace: ws.name, origin, token }),
        cta: { label: "Answer the question", url: `${origin}/feedback/${token}` },
        brand: { name: agency, color: org.brandColor, logoUrl: org.brandLogoUrl ? (live ? `${live.origin}/api/portal/brand/logo` : org.brandLogoUrl) : null },
        fromName: live?.portal.emailSenderName || agency,
      });
      await prisma.clientFeedback.update({ where: { id: row.id }, data: { sentAt: now } });
      sent++;
    } catch (err) {
      console.error("[feedback] email failed", ws.id, err);
    }
  }
  await audit({ orgId: ws.orgId, workspaceId: ws.id, userId: opts.userId ?? null, action: "feedback.sent", entityType: "workspace", entityId: ws.id, entityName: ws.name, changes: { round: { from: null, to: round }, sent: { from: null, to: sent } } });
  return { round, sent, alreadyAnswered };
}

/** The worker: surveys whose time has come (and the next date moved on first, so a slow send never repeats). */
export async function sendDueFeedback(now = new Date()): Promise<{ due: number; sent: number }> {
  const due = await prisma.clientSuccessSettings.findMany({ where: { feedbackEnabled: true, nextFeedbackAt: { lte: now }, workspace: { archivedAt: null } }, include: { workspace: { include: { org: true } } }, take: 200 });
  let sent = 0;
  for (const row of due) {
    const { workspace } = row;
    const { org, ...ws } = workspace;
    const claimed = await prisma.clientSuccessSettings.updateMany({ where: { workspaceId: ws.id, nextFeedbackAt: row.nextFeedbackAt }, data: { lastFeedbackAt: now, nextFeedbackAt: nextFeedbackAt(row, ws.timezone, now, row.feedbackEveryMonths) } });
    if (claimed.count === 0 || isOrgLocked(org, now)) continue;
    try {
      sent += (await sendFeedbackRound(ws, { now })).sent;
    } catch (err) {
      if (!(err instanceof ClientHealthError)) console.error("[feedback] round failed", ws.id, err);
    }
  }
  return { due: due.length, sent };
}

// ───────── Feedback: answers ─────────

export async function feedbackForToken(token: string, now = new Date()) {
  const hash = feedbackTokenHash(token);
  if (!hash) return null;
  const row = await prisma.clientFeedback.findUnique({ where: { tokenHash: hash }, include: { workspace: { include: { org: true } } } });
  if (!row || row.workspace.archivedAt || isOrgLocked(row.workspace.org, now)) return null;
  return row;
}
export type FeedbackRow = NonNullable<Awaited<ReturnType<typeof feedbackForToken>>>;

export async function feedbackPublicDTO(row: FeedbackRow): Promise<FeedbackPublicDTO> {
  const live = await portalFor(row.orgId, row.workspaceId);
  const org = row.workspace.org;
  return {
    agency: agencyName(org, live?.portal),
    workspace: row.workspace.name,
    name: row.name,
    color: org.brandColor,
    logoUrl: org.brandLogoUrl ? (live ? "/api/portal/brand/logo" : org.brandLogoUrl) : null,
    score: row.score,
    comment: row.comment,
    respondedAt: row.respondedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt.toISOString(),
  };
}

/**
 * Records (or changes) an answer while the request is open. A low score makes one task for the account owner
 * (or for owners/admins) and an alert. Throws 410 once the link has expired.
 */
export async function answerFeedback(feedbackId: string, input: FeedbackAnswerInput, channel: "email" | "portal", opts: { now?: Date; ip?: string | null; userId?: string | null } = {}) {
  const now = opts.now ?? new Date();
  const row = await prisma.clientFeedback.findUniqueOrThrow({ where: { id: feedbackId }, include: { workspace: true } });
  if (row.expiresAt <= now) throw new ClientHealthError(410, "This survey has closed. Thank you anyway!");
  const comment = input.comment === undefined ? row.comment : input.comment?.trim() || null;
  const updated = await prisma.clientFeedback.update({ where: { id: row.id }, data: { score: input.score, comment, respondedAt: row.respondedAt ?? now, channel } });
  const ws = row.workspace;
  await audit({
    orgId: row.orgId,
    workspaceId: row.workspaceId,
    userId: opts.userId ?? null,
    action: "feedback.received",
    entityType: "client_feedback",
    entityId: row.id,
    entityName: `${row.name ?? row.email ?? "Client"}: ${input.score}/10`,
    changes: { score: { from: row.score, to: input.score }, via: { from: null, to: channel === "portal" ? "Client portal" : "Email link" } },
    ip: opts.ip ?? null,
  });
  if (input.score <= LOW_FEEDBACK_SCORE && !row.taskId) {
    const settings = await successSettings(row.workspaceId);
    const who = row.name ?? row.email ?? "the client";
    const task = await prisma.workTask.create({
      data: {
        orgId: row.orgId,
        workspaceId: row.workspaceId,
        title: `Low feedback score ${input.score}/10 from ${who}`.slice(0, 200),
        description: [comment ? `“${comment}”` : "No comment given.", "Call the client to understand what went wrong and agree on a fix."].join("\n\n"),
        priority: input.score <= 3 ? "URGENT" : "HIGH",
        assigneeId: settings?.ownerId ?? null,
        dueAt: new Date(now.getTime() + 2 * DAY_MS),
      },
    });
    await prisma.clientFeedback.update({ where: { id: row.id }, data: { taskId: task.id } });
    await audit({ orgId: row.orgId, workspaceId: row.workspaceId, userId: null, action: "task.created", entityType: "task", entityId: task.id, entityName: task.title, changes: { from: { from: null, to: "Low feedback score" } } });
    await notifyAgency({
      orgId: row.orgId,
      workspaceId: row.workspaceId,
      type: "feedback_low",
      title: `${who} rated ${ws.name} ${input.score}/10`,
      body: comment ? `“${comment.slice(0, 400)}”` : "No comment given. A task was added to the board.",
      link: `/w/${row.workspaceId}/tasks?task=${task.id}`,
      ctaLabel: "Open the task",
      userIds: settings?.ownerId ? [settings.ownerId] : undefined,
    });
  }
  return updated;
}

/** The survey a portal user can answer now in this workspace (newest open one), or null. */
export async function openFeedbackFor(user: { id: string; email: string }, workspaceId: string, now = new Date()) {
  return prisma.clientFeedback.findFirst({
    where: { workspaceId, expiresAt: { gt: now }, OR: [{ userId: user.id }, { recipientKey: user.email.toLowerCase() }] },
    orderBy: { createdAt: "desc" },
    include: { workspace: { include: { org: true } } },
  });
}

// ───────── Overview and detail ─────────

/** Workspaces a member may see the health of (managers: their assigned ones). */
export async function visibleWorkspaces(orgId: string, membership: { id: string; role: Role }) {
  return prisma.workspace.findMany({
    where: { orgId, archivedAt: null, ...(hasAllWorkspaceAccess(membership.role) ? {} : { members: { some: { membershipId: membership.id } } }) },
    orderBy: { name: "asc" },
    select: { id: true, orgId: true, name: true, currency: true, timezone: true },
  });
}

function npsTrend(rows: { score: number | null; respondedAt: Date | null }[], now: Date) {
  const months: string[] = [];
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  for (let i = 11; i >= 0; i--) months.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  return months.map((month) => {
    const scores = rows.filter((r) => r.score != null && r.respondedAt?.toISOString().slice(0, 7) === month).map((r) => r.score!);
    return { month, nps: npsOf(scores), responses: scores.length };
  });
}

export async function clientHealthOverview(orgId: string, membership: { id: string; role: Role }, now = new Date()): Promise<ClientHealthOverviewDTO> {
  const workspaces = await visibleWorkspaces(orgId, membership);
  const ids = workspaces.map((w) => w.id);
  const since = dayIn(new Date(now.getTime() - 40 * DAY_MS), "UTC");
  const [scores, settings, feedback] = await Promise.all([
    prisma.clientHealthScore.findMany({ where: { workspaceId: { in: ids }, day: { gte: since } }, orderBy: { day: "asc" }, select: { workspaceId: true, day: true, score: true, level: true, reasons: true } }),
    prisma.clientSuccessSettings.findMany({ where: { workspaceId: { in: ids } }, select: { workspaceId: true, ownerId: true } }),
    prisma.clientFeedback.findMany({ where: { workspaceId: { in: ids }, score: { not: null }, respondedAt: { gte: new Date(now.getTime() - 366 * DAY_MS) } }, orderBy: { respondedAt: "asc" }, select: { workspaceId: true, score: true, respondedAt: true } }),
  ]);
  const ownerIds = [...new Set(settings.flatMap((s) => (s.ownerId ? [s.ownerId] : [])))];
  const owners = new Map((ownerIds.length ? await prisma.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u]));
  const ownerOf = new Map(settings.map((s) => [s.workspaceId, s.ownerId ? (owners.get(s.ownerId) ?? null) : null]));
  const recentCut = new Date(now.getTime() - 120 * DAY_MS);
  const counts: Record<HealthLevel, number> = { healthy: 0, watch: 0, at_risk: 0 };
  const clients: ClientHealthRowDTO[] = workspaces.map((w) => {
    const rows = scores.filter((s) => s.workspaceId === w.id);
    const latest = rows[rows.length - 1];
    const weekAgo = latest ? rows.filter((r) => r.day <= addDays(latest.day, -7)).pop() : undefined;
    const fb = feedback.filter((f) => f.workspaceId === w.id);
    const recent = fb.filter((f) => f.respondedAt! >= recentCut).map((f) => f.score!);
    if (latest) counts[latest.level as HealthLevel]++;
    return {
      workspaceId: w.id,
      workspaceName: w.name,
      score: latest?.score ?? null,
      level: (latest?.level as HealthLevel) ?? null,
      change7d: latest && weekAgo ? latest.score - weekAgo.score : null,
      day: latest?.day ?? null,
      topReason: latest?.reasons[0] ?? null,
      owner: ownerOf.get(w.id) ?? null,
      nps: npsOf(recent),
      lastRating: fb.length ? fb[fb.length - 1]!.score : null,
      trend: rows.slice(-30).map((r) => r.score),
    };
  });
  // Worst first; clients without a score yet at the end.
  clients.sort((a, b) => (a.score ?? 1000) - (b.score ?? 1000) || a.workspaceName.localeCompare(b.workspaceName));
  const allRecent = feedback.filter((f) => f.respondedAt! >= recentCut).map((f) => f.score!);
  return { clients, counts, npsTrend: npsTrend(feedback, now), nps: npsOf(allRecent) };
}

const feedbackDTO = (f: Awaited<ReturnType<typeof prisma.clientFeedback.findMany>>[number]): FeedbackResponseDTO => ({
  id: f.id,
  name: f.name,
  email: f.email,
  round: f.round,
  score: f.score,
  comment: f.comment,
  respondedAt: f.respondedAt?.toISOString() ?? null,
  sentAt: f.sentAt?.toISOString() ?? null,
  expiresAt: f.expiresAt.toISOString(),
  channel: f.channel,
  taskId: f.taskId,
});

export async function clientHealthDetail(ws: Ws, now = new Date()): Promise<ClientHealthDetailDTO> {
  const [history, settings, team, recipients, feedback] = await Promise.all([
    prisma.clientHealthScore.findMany({ where: { workspaceId: ws.id, day: { gte: addDays(dayIn(now, ws.timezone), -90) } }, orderBy: { day: "asc" } }),
    successSettings(ws.id),
    workspaceTeam(ws.orgId, ws.id),
    feedbackRecipients(ws),
    prisma.clientFeedback.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: "desc" }, take: 300 }),
  ]);
  const latest = history[history.length - 1];
  const answered = feedback.filter((f) => f.score != null);
  const recent = answered.filter((f) => f.respondedAt! >= new Date(now.getTime() - 120 * DAY_MS)).map((f) => f.score!);
  const rounds = [...new Set(feedback.map((f) => f.round))].sort().reverse().slice(0, 12);
  return {
    workspaceId: ws.id,
    workspaceName: ws.name,
    current: latest
      ? {
          score: latest.score,
          level: latest.level as HealthLevel,
          components: latest.components as unknown as HealthResult["components"],
          reasons: latest.reasons,
          day: latest.day,
          computedAt: latest.createdAt.toISOString(),
        }
      : null,
    history: history.map((h) => ({ day: h.day, score: h.score, level: h.level as HealthLevel })),
    settings: {
      ownerId: settings?.ownerId ?? null,
      feedbackEnabled: settings?.feedbackEnabled ?? false,
      feedbackEveryMonths: settings?.feedbackEveryMonths ?? 1,
      feedbackDay: settings?.feedbackDay ?? 5,
      nextFeedbackAt: settings?.feedbackEnabled ? (settings.nextFeedbackAt?.toISOString() ?? null) : null,
      lastFeedbackAt: settings?.lastFeedbackAt?.toISOString() ?? null,
    },
    team,
    recipients: recipients.map((r) => ({ name: r.name, email: r.email })),
    feedback: {
      nps: npsOf(recent),
      average: recent.length ? Math.round((recent.reduce((a, b) => a + b, 0) / recent.length) * 10) / 10 : null,
      responses: recent.length,
      byRound: rounds.map((round) => {
        const inRound = feedback.filter((f) => f.round === round);
        const scores = inRound.filter((f) => f.score != null).map((f) => f.score!);
        return { round, nps: npsOf(scores), average: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null, responses: scores.length, sent: inRound.filter((f) => f.sentAt).length };
      }),
      recent: feedback.slice(0, 50).map(feedbackDTO),
    },
    weights: HEALTH_COMPONENTS.map((c) => ({ key: c.key, label: c.label, weight: c.weight, description: c.description })),
  };
}

