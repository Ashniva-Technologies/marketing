/**
 * The agency's side of client approvals, requests and tasks.
 * `clientWorkRouter` is mounted under /api/workspaces/:workspaceId (after loadWorkspace);
 * `myTasksRouter` under /api/orgs/:orgId/tasks (after loadOrg) for "My tasks" across workspaces.
 * Clients (the Client role) never reach these: they see approvals and requests in the portal.
 */
import { audit, draftApprovalGate, emailClients, notifyAgency } from "@ashniva/core";
import { prisma, type Prisma } from "@ashniva/db";
import {
  ACTION_LABELS,
  TASK_STATUS_KEYS,
  approvalCommentSchema,
  approvalVersionSchema,
  can,
  hasAllWorkspaceAccess,
  isBuilderDraft,
  sendApprovalSchema,
  taskCommentSchema,
  taskCreateSchema,
  taskUpdateSchema,
  type ApprovalSnapshot,
  type ApprovalSourcesDTO,
  type DraftApprovalStateDTO,
  type RuleAction,
  type TaskAssigneeDTO,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import {
  approvalDetail,
  attachmentsOf,
  buildSnapshot,
  changesBetween,
  namesOf,
  portalReady,
  SNAPSHOT_PAGE_HEADERS,
  sendAttachment,
  snapshotPageHtml,
  toApprovalSummary,
  toTaskCommentDTO,
  toTaskDTOs,
} from "../lib/client-work";
import { badRequest, conflict, forbidden, HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const clientWorkRouter = Router({ mergeParams: true });

const audited = (req: Request, action: string, entityType: string, entityId: string, entityName: string, changes?: Record<string, { from: unknown; to: unknown }>) =>
  audit({ orgId: req.org!.id, workspaceId: req.workspace?.id ?? null, userId: req.userId, action, entityType, entityId, entityName: entityName.slice(0, 200), changes, ip: req.ip });

async function me(req: Request) {
  return prisma.user.findUniqueOrThrow({ where: { id: req.userId! }, select: { id: true, name: true } });
}

// ───────── Approvals ─────────

const listQuery = z.object({ status: z.enum(["open", "PENDING", "CHANGES_REQUESTED", "APPROVED", "CANCELLED", "all"]).default("open") });

clientWorkRouter.get("/approvals", requirePermission("tasks:manage"), async (req, res) => {
  const q = parse(listQuery, req.query);
  const status =
    q.status === "all" ? {} : q.status === "open" ? { status: { in: ["PENDING", "CHANGES_REQUESTED"] } } : { status: q.status };
  const rows = await prisma.clientApproval.findMany({
    where: { workspaceId: req.workspace!.id, ...status },
    include: { versions: { orderBy: { version: "asc" } }, _count: { select: { comments: true } } },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  const names = await namesOf(rows.flatMap((r) => [r.sentById, r.decidedById]));
  res.json({ approvals: rows.map((r) => toApprovalSummary(r, names)), portalReady: await portalReady(req.org!.id, req.workspace!.id) });
});

/** What can be sent: recent creatives, open drafts, landing pages and budget changes waiting for approval. */
clientWorkRouter.get("/approvals/sources", requirePermission("approvals:send"), async (req, res) => {
  const wsId = req.workspace!.id;
  const [creatives, drafts, pages, suggestions] = await Promise.all([
    prisma.creative.findMany({ where: { workspaceId: wsId }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, name: true, type: true, url: true } }),
    prisma.campaignDraft.findMany({ where: { workspaceId: wsId, status: { in: ["DRAFT", "FAILED"] } }, orderBy: { updatedAt: "desc" }, take: 50 }),
    prisma.landingPage.findMany({ where: { workspaceId: wsId }, orderBy: { updatedAt: "desc" }, take: 50, select: { id: true, title: true, status: true } }),
    prisma.ruleSuggestion.findMany({ where: { workspaceId: wsId, status: "PENDING" }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const body: ApprovalSourcesDTO = {
    portalReady: await portalReady(req.org!.id, wsId),
    creatives,
    drafts: drafts.filter((d) => isBuilderDraft(d.payload)).map((d) => ({ id: d.id, name: d.name, platform: (d.payload as { platform: string }).platform, updatedAt: d.updatedAt.toISOString() })),
    pages,
    budgets: suggestions
      .filter((s) => (s.actions as RuleAction[]).some((a) => a.type === "INCREASE_BUDGET" || a.type === "DECREASE_BUDGET"))
      // One row per balanced pair (its first half).
      .filter((s, i, all) => !s.pairKey || all.findIndex((x) => x.pairKey === s.pairKey) === i)
      .map((s) => ({
        id: s.id,
        campaignName: s.campaignName,
        platform: s.platform,
        summary: (s.actions as RuleAction[]).filter((a) => a.type !== "NOTIFY").map((a) => `${ACTION_LABELS[a.type] ?? a.type}${a.percent ? ` ${a.percent}%` : a.amount ? ` ${a.amount}` : ""}`).join(", ") + (s.pairKey ? " (with its paired change)" : ""),
        createdAt: s.createdAt.toISOString(),
      })),
  };
  res.json(body);
});

async function requirePortal(req: Request) {
  if (!(await portalReady(req.org!.id, req.workspace!.id))) {
    throw new HttpError(409, "PORTAL_REQUIRED", "Clients approve in the client portal. Turn it on and add this workspace first (Settings → Client portal).");
  }
}

clientWorkRouter.post("/approvals", requirePermission("approvals:send"), async (req, res) => {
  const input = parse(sendApprovalSchema, req.body);
  await requirePortal(req);
  const ws = req.workspace!;
  const { snapshot, hash, links } = await buildSnapshot(ws, input.kind, input, input.note ?? null);
  if (links.draftId) {
    const open = await prisma.clientApproval.findFirst({ where: { draftId: links.draftId, status: { in: ["PENDING", "CHANGES_REQUESTED"] } } });
    if (open) throw conflict("This draft is already with the client. Send a new version of that approval instead.");
  }
  const approval = await prisma.clientApproval.create({
    data: {
      orgId: ws.orgId,
      workspaceId: ws.id,
      kind: input.kind,
      title: input.title,
      ...links,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      sentById: req.userId,
      versions: { create: { version: 1, snapshot: snapshot as unknown as Prisma.InputJsonValue, contentHash: hash, note: input.note || null, createdById: req.userId } },
    },
  });
  await audited(req, "approval.sent", "client_approval", approval.id, approval.title, { kind: { from: null, to: input.kind }, version: { from: null, to: 1 } });
  await emailClients({
    orgId: ws.orgId,
    workspaceId: ws.id,
    subject: `Approval needed: ${approval.title}`,
    body: `Your agency sent “${approval.title}” for your approval.${input.note ? `\n\n“${input.note}”` : ""}${approval.dueAt ? `\n\nPlease answer by ${approval.dueAt.toISOString().slice(0, 10)}.` : ""}`,
    path: `/approvals/${approval.id}`,
    ctaLabel: "Review and approve",
  });
  res.status(201).json(await approvalDetail(approval.id, ws.id, req.userId));
});

clientWorkRouter.get("/approvals/:approvalId", requirePermission("tasks:manage"), async (req, res) => {
  res.json(await approvalDetail(String(req.params.approvalId), req.workspace!.id, req.userId));
});

/** A landing page version as static HTML, for the approval's preview frame. */
clientWorkRouter.get("/approvals/:approvalId/versions/:version/page", requirePermission("tasks:manage"), async (req, res) => {
  const v = await prisma.clientApprovalVersion.findFirst({ where: { version: Number(req.params.version) || 0, approval: { id: String(req.params.approvalId), workspaceId: req.workspace!.id } } });
  const html = v ? snapshotPageHtml(v.snapshot as unknown as ApprovalSnapshot) : null;
  if (!html) throw notFound("Page");
  res.set(SNAPSHOT_PAGE_HEADERS).send(html);
});

async function findApproval(req: Request) {
  const a = await prisma.clientApproval.findFirst({ where: { id: String(req.params.approvalId), workspaceId: req.workspace!.id }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!a) throw notFound("Approval");
  return a;
}

/** A new version (after changes): the item is read again (or new copy/creatives are given), the client is asked again. */
clientWorkRouter.post("/approvals/:approvalId/versions", requirePermission("approvals:send"), async (req, res) => {
  const input = parse(approvalVersionSchema, req.body);
  const a = await findApproval(req);
  if (a.status === "CANCELLED") throw conflict("This approval was withdrawn. Send a new one instead.");
  await requirePortal(req);
  const prev = a.versions[0];
  const prevSnap = prev?.snapshot as unknown as ApprovalSnapshot | undefined;
  // Linked items are read again as they are now; creatives and copy can be replaced.
  const content =
    a.kind === "CREATIVE" || a.kind === "AD_COPY"
      ? { creativeIds: input.creativeIds ?? prevSnap?.media?.map((m) => m.id) ?? [], copy: input.copy ?? prevSnap?.copy }
      : { draftId: a.draftId ?? undefined, landingPageId: a.landingPageId ?? undefined, suggestionId: a.suggestionId ?? undefined, mediaPlanId: prevSnap?.mediaPlan?.planId };
  const { snapshot, hash } = await buildSnapshot(req.workspace!, a.kind as ApprovalSnapshot["kind"], content, input.note ?? null);
  const changes = changesBetween(prev?.snapshot, snapshot);
  const version = a.version + 1;
  await prisma.$transaction([
    prisma.clientApprovalVersion.create({
      data: { approvalId: a.id, version, snapshot: snapshot as unknown as Prisma.InputJsonValue, contentHash: hash, note: input.note || null, changes: changes as unknown as Prisma.InputJsonValue, createdById: req.userId },
    }),
    prisma.clientApproval.update({
      where: { id: a.id },
      data: { version, status: "PENDING", decidedById: null, decidedAt: null, remindedAt: null, ...(input.dueAt !== undefined ? { dueAt: input.dueAt ? new Date(input.dueAt) : null } : {}) },
    }),
  ]);
  await audited(req, "approval.version_sent", "client_approval", a.id, a.title, { version: { from: a.version, to: version }, status: { from: a.status, to: "PENDING" } });
  await emailClients({
    orgId: a.orgId,
    workspaceId: a.workspaceId,
    subject: `New version to approve: ${a.title}`,
    body: `Your agency updated “${a.title}” (version ${version}).${input.note ? `\n\n“${input.note}”` : ""}${changes.length ? `\n\nWhat changed: ${changes.slice(0, 5).map((c) => c.field).join(", ")}${changes.length > 5 ? "…" : ""}.` : ""}`,
    path: `/approvals/${a.id}`,
    ctaLabel: "Review and approve",
  });
  res.status(201).json(await approvalDetail(a.id, a.workspaceId, req.userId));
});

/** The agency's reply in the approval's thread (the client sees it and gets an email). */
clientWorkRouter.post("/approvals/:approvalId/comments", requirePermission("tasks:manage"), async (req, res) => {
  const input = parse(approvalCommentSchema, req.body);
  const a = await findApproval(req);
  if (input.parentId && !(await prisma.clientApprovalComment.findFirst({ where: { id: input.parentId, approvalId: a.id, parentId: null } }))) throw badRequest("Reply to a comment of this approval.");
  const user = await me(req);
  const c = await prisma.clientApprovalComment.create({
    data: { approvalId: a.id, version: a.version, parentId: input.parentId ?? null, authorId: user.id, authorName: user.name, fromClient: false, body: input.body, pinMediaId: input.pin?.mediaId ?? null, pinX: input.pin?.x ?? null, pinY: input.pin?.y ?? null },
  });
  await prisma.clientApproval.update({ where: { id: a.id }, data: { updatedAt: new Date() } });
  await audited(req, "approval.commented", "client_approval", a.id, a.title, { comment: { from: null, to: input.body.slice(0, 200) } });
  if (a.status !== "CANCELLED") {
    await emailClients({ orgId: a.orgId, workspaceId: a.workspaceId, subject: `New comment on “${a.title}”`, body: `${user.name}: “${input.body.slice(0, 500)}”`, path: `/approvals/${a.id}`, ctaLabel: "Open" });
  }
  res.status(201).json({ id: c.id });
});

clientWorkRouter.post("/approvals/:approvalId/cancel", requirePermission("approvals:send"), async (req, res) => {
  const a = await findApproval(req);
  if (a.status === "CANCELLED") return void res.status(204).end();
  await prisma.clientApproval.update({ where: { id: a.id }, data: { status: "CANCELLED" } });
  await audited(req, "approval.cancelled", "client_approval", a.id, a.title, { status: { from: a.status, to: "CANCELLED" } });
  res.status(204).end();
});

/** A campaign draft's approval state for the builder's Publish step. */
clientWorkRouter.get("/drafts/:draftId/approval", requirePermission("campaigns:edit"), async (req, res) => {
  const d = await prisma.campaignDraft.findFirst({ where: { id: String(req.params.draftId), workspaceId: req.workspace!.id } });
  if (!d) throw notFound("Draft");
  const gate = await draftApprovalGate(d);
  let approval = null;
  if (gate.approval) {
    const full = await prisma.clientApproval.findUniqueOrThrow({ where: { id: gate.approval.id }, include: { versions: { orderBy: { version: "asc" } }, _count: { select: { comments: true } } } });
    approval = toApprovalSummary(full, await namesOf([full.sentById, full.decidedById]));
  }
  const body: DraftApprovalStateDTO = { approval, blocked: gate.blocked, stale: gate.stale, portalReady: await portalReady(req.org!.id, req.workspace!.id) };
  res.json(body);
});

// ───────── Tasks ─────────

/** Members who can be given tasks in this workspace: the agency team (never clients). */
async function assignees(orgId: string, workspaceId: string): Promise<TaskAssigneeDTO[]> {
  const rows = await prisma.membership.findMany({
    where: { orgId, role: { not: "CLIENT" } },
    include: { user: { select: { id: true, name: true } }, workspaces: { where: { workspaceId } } },
  });
  return rows
    .filter((m) => hasAllWorkspaceAccess(m.role) || m.workspaces.length > 0)
    .map((m) => ({ id: m.user.id, name: m.user.name, role: m.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

clientWorkRouter.get("/tasks/assignees", requirePermission("tasks:manage"), async (req, res) => {
  res.json(await assignees(req.org!.id, req.workspace!.id));
});

const taskQuery = z.object({
  status: z.enum([...TASK_STATUS_KEYS, "open", "all"]).default("all"),
  assignee: z.string().max(40).optional(),
  requests: z.enum(["1", "0"]).optional(),
});

clientWorkRouter.get("/tasks", requirePermission("tasks:manage"), async (req, res) => {
  const q = parse(taskQuery, req.query);
  const rows = await prisma.workTask.findMany({
    where: {
      workspaceId: req.workspace!.id,
      ...(q.status === "all" ? {} : q.status === "open" ? { status: { not: "DONE" } } : { status: q.status }),
      ...(q.assignee ? { assigneeId: q.assignee === "me" ? req.userId : q.assignee === "none" ? null : q.assignee } : {}),
      ...(q.requests === "1" ? { requestedById: { not: null } } : {}),
      // Finished tasks drop off the board after 30 days (still listed with status=DONE).
      ...(q.status === "all" ? { OR: [{ status: { not: "DONE" } }, { completedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }] } : {}),
    },
    include: { _count: { select: { comments: true } } },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    take: 500,
  });
  res.json(await toTaskDTOs(rows));
});

/** Linked items must be in this workspace; the assignee must be on the agency team with access to it. */
async function checkTaskRefs(req: Request, input: { assigneeId?: string | null; campaignId?: string | null; creativeId?: string | null; draftId?: string | null; approvalId?: string | null }) {
  const ws = req.workspace!;
  if (input.assigneeId && !(await assignees(ws.orgId, ws.id)).some((a) => a.id === input.assigneeId)) throw badRequest("Pick someone on your team who can open this workspace.");
  if (input.campaignId && !(await prisma.campaign.findFirst({ where: { id: input.campaignId, adAccount: { workspaceId: ws.id } }, select: { id: true } }))) throw badRequest("Pick a campaign from this workspace.");
  if (input.creativeId && !(await prisma.creative.findFirst({ where: { id: input.creativeId, workspaceId: ws.id }, select: { id: true } }))) throw badRequest("Pick a creative from this workspace.");
  if (input.draftId && !(await prisma.campaignDraft.findFirst({ where: { id: input.draftId, workspaceId: ws.id }, select: { id: true } }))) throw badRequest("Pick a campaign draft from this workspace.");
  if (input.approvalId && !(await prisma.clientApproval.findFirst({ where: { id: input.approvalId, workspaceId: ws.id }, select: { id: true } }))) throw badRequest("Pick an approval from this workspace.");
}

async function taskAssigned(req: Request, task: { id: string; title: string; workspaceId: string; orgId: string; assigneeId: string | null }) {
  if (!task.assigneeId || task.assigneeId === req.userId) return;
  const who = await me(req);
  await notifyAgency({
    orgId: task.orgId,
    workspaceId: task.workspaceId,
    type: "task_assigned",
    title: `${who.name} gave you a task: ${task.title}`,
    body: `In ${req.workspace!.name}.`,
    link: `/w/${task.workspaceId}/tasks?task=${task.id}`,
    ctaLabel: "Open task",
    userIds: [task.assigneeId],
  });
}

/** Tells the workspace's clients a task they can see is done (only the requester, for a request). */
async function taskDone(task: { id: string; title: string; orgId: string; workspaceId: string; requestedById: string | null; clientVisible: boolean }) {
  if (!task.clientVisible) return;
  await emailClients({
    orgId: task.orgId,
    workspaceId: task.workspaceId,
    subject: `Done: ${task.title}`,
    body: `Your agency marked “${task.title}” as done.`,
    path: `/requests?task=${task.id}`,
    ctaLabel: "See it",
    userIds: task.requestedById ? [task.requestedById] : undefined,
  });
}

clientWorkRouter.post("/tasks", requirePermission("tasks:manage"), async (req, res) => {
  const input = parse(taskCreateSchema, req.body);
  await checkTaskRefs(req, input);
  const ws = req.workspace!;
  const task = await prisma.workTask.create({
    data: {
      orgId: ws.orgId,
      workspaceId: ws.id,
      title: input.title,
      description: input.description || null,
      status: input.status,
      priority: input.priority,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      assigneeId: input.assigneeId ?? null,
      createdById: req.userId,
      clientVisible: input.clientVisible,
      campaignId: input.campaignId ?? null,
      creativeId: input.creativeId ?? null,
      draftId: input.draftId ?? null,
      approvalId: input.approvalId ?? null,
      completedAt: input.status === "DONE" ? new Date() : null,
    },
  });
  await audited(req, "task.created", "task", task.id, task.title, { status: { from: null, to: task.status }, assignee: { from: null, to: task.assigneeId } });
  await taskAssigned(req, task);
  res.status(201).json((await toTaskDTOs([task]))[0]);
});

async function findTask(req: Request) {
  const t = await prisma.workTask.findFirst({ where: { id: String(req.params.taskId), workspaceId: req.workspace!.id }, include: { _count: { select: { comments: true } } } });
  if (!t) throw notFound("Task");
  return t;
}

clientWorkRouter.get("/tasks/:taskId", requirePermission("tasks:manage"), async (req, res) => {
  const t = await findTask(req);
  const [dto] = await toTaskDTOs([t]);
  const comments = await prisma.workTaskComment.findMany({ where: { taskId: t.id }, orderBy: { createdAt: "asc" } });
  res.json({ ...dto, thread: comments.map((c) => toTaskCommentDTO(c, req.userId)) });
});

clientWorkRouter.patch("/tasks/:taskId", requirePermission("tasks:manage"), async (req, res) => {
  const input = parse(taskUpdateSchema, req.body);
  const t = await findTask(req);
  await checkTaskRefs(req, { ...input, assigneeId: input.assigneeId !== t.assigneeId ? input.assigneeId : undefined });
  const data: Prisma.WorkTaskUpdateInput = {};
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const set = <K extends keyof typeof input>(key: K, current: unknown, value: unknown = input[key]) => {
    if (input[key] === undefined || value === current) return;
    (data as Record<string, unknown>)[key] = value;
    changes[key] = { from: current, to: value };
  };
  set("title", t.title);
  set("description", t.description, input.description || null);
  set("status", t.status);
  set("priority", t.priority);
  if (input.dueAt !== undefined) {
    const due = input.dueAt ? new Date(input.dueAt) : null;
    if (due?.getTime() !== t.dueAt?.getTime()) {
      data.dueAt = due;
      // A new due date gets its own overdue reminder.
      data.overdueNotifiedAt = null;
      changes.dueAt = { from: t.dueAt, to: due };
    }
  }
  set("assigneeId", t.assigneeId, input.assigneeId ?? null);
  set("clientVisible", t.clientVisible);
  for (const k of ["campaignId", "creativeId", "draftId", "approvalId"] as const) set(k, t[k], input[k] ?? null);
  if (data.status) data.completedAt = data.status === "DONE" ? new Date() : null;
  if (Object.keys(changes).length === 0) return void res.json((await toTaskDTOs([t]))[0]);
  const updated = await prisma.workTask.update({ where: { id: t.id }, data, include: { _count: { select: { comments: true } } } });
  await audited(req, "task.updated", "task", t.id, updated.title, changes);
  if (changes.assigneeId) await taskAssigned(req, updated);
  if (changes.status && updated.status === "DONE") await taskDone(updated);
  res.json((await toTaskDTOs([updated]))[0]);
});

clientWorkRouter.delete("/tasks/:taskId", requirePermission("tasks:manage"), async (req, res) => {
  const t = await findTask(req);
  // A client's request stays on record: only owners and admins remove one.
  if (t.requestedById && !can(req.membership!.role, "approvals:override")) throw forbidden("Only owners and admins can delete a client's request. Mark it Done instead.");
  await prisma.workTask.delete({ where: { id: t.id } });
  await audited(req, "task.deleted", "task", t.id, t.title);
  res.status(204).end();
});

clientWorkRouter.post("/tasks/:taskId/comments", requirePermission("tasks:manage"), async (req, res) => {
  const input = parse(taskCommentSchema, req.body);
  const t = await findTask(req);
  // A comment on a task the client can't see is always internal.
  const internal = input.internal || !t.clientVisible;
  const user = await me(req);
  const c = await prisma.workTaskComment.create({ data: { taskId: t.id, authorId: user.id, authorName: user.name, fromClient: false, internal, body: input.body } });
  await prisma.workTask.update({ where: { id: t.id }, data: { updatedAt: new Date() } });
  await audited(req, "task.commented", "task", t.id, t.title, { comment: { from: null, to: `${internal ? "(internal) " : ""}${input.body.slice(0, 200)}` } });
  if (!internal) {
    await emailClients({
      orgId: t.orgId,
      workspaceId: t.workspaceId,
      subject: `New reply on “${t.title}”`,
      body: `${user.name}: “${input.body.slice(0, 500)}”`,
      path: `/requests?task=${t.id}`,
      ctaLabel: "Open",
      userIds: t.requestedById ? [t.requestedById] : undefined,
    });
  }
  if (t.assigneeId && t.assigneeId !== user.id) {
    await notifyAgency({ orgId: t.orgId, workspaceId: t.workspaceId, type: "task_comment", title: `${user.name} commented on “${t.title}”`, body: input.body.slice(0, 300), link: `/w/${t.workspaceId}/tasks?task=${t.id}`, userIds: [t.assigneeId] });
  }
  res.status(201).json(toTaskCommentDTO(c, req.userId));
});

/** A file a client attached to their request. */
clientWorkRouter.get("/tasks/:taskId/attachments/:n", requirePermission("tasks:manage"), async (req, res) => {
  const t = await findTask(req);
  await sendAttachment(res, attachmentsOf(t)[Number(req.params.n)]);
});

// ───────── My tasks (across workspaces) ─────────

export const myTasksRouter = Router({ mergeParams: true });

myTasksRouter.get("/", async (req, res) => {
  const m = req.membership!;
  if (!can(m.role, "tasks:manage")) throw forbidden();
  const q = parse(z.object({ status: z.enum(["open", "all"]).default("open"), scope: z.enum(["mine", "all"]).default("mine") }), req.query);
  const workspaces = await prisma.workspace.findMany({
    where: { orgId: req.org!.id, archivedAt: null, ...(hasAllWorkspaceAccess(m.role) ? {} : { members: { some: { membershipId: m.id } } }) },
    select: { id: true, name: true },
  });
  const rows = await prisma.workTask.findMany({
    where: {
      workspaceId: { in: workspaces.map((w) => w.id) },
      ...(q.scope === "mine" ? { assigneeId: req.userId } : {}),
      ...(q.status === "open" ? { status: { not: "DONE" } } : { OR: [{ status: { not: "DONE" } }, { completedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }] }),
    },
    include: { _count: { select: { comments: true } } },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    take: 500,
  });
  res.json(await toTaskDTOs(rows, new Map(workspaces.map((w) => [w.id, w.name]))));
});
