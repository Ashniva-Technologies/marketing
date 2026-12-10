/**
 * The client's side of approvals, requests and tasks, in the white-label client portal.
 * Mounted on the portal's signed-in workspace router (/api/portal/w/:workspaceId/…), so the host,
 * session and workspace checks of portal.routes.ts have already run: a client only ever reaches
 * the portal workspaces their membership can open.
 *
 * Clients see what the agency sent them (never withdrawn ones, internal ids or overrides), their
 * own requests and the tasks the agency made visible — never internal comments.
 */
import { audit, emailOptOuts, makeKey, notifyAgency, putFile } from "@ashniva/core";
import { prisma, type Prisma, type WorkTask } from "@ashniva/db";
import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  approvalCommentSchema,
  approvalDecisionSchema,
  clientRequestSchema,
  portalTaskCommentSchema,
  type ApprovalSnapshot,
  type PortalTaskDTO,
  type TaskAttachment,
  type TaskPriority,
  type TaskStatus,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { imageSize } from "image-size";
import multer from "multer";
import { z } from "zod";
import { SNAPSHOT_PAGE_HEADERS, approvalDetail, attachmentsOf, namesOf, sendAttachment, snapshotPageHtml, toApprovalSummary, toTaskCommentDTO } from "../lib/client-work";
import { badRequest, conflict, forbidden, notFound, parse } from "../lib/errors";

export const portalWorkRouter = Router({ mergeParams: true });

/** Comments, decisions and requests: 60 per 15 minutes per address. */
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many changes at once. Please wait a few minutes and try again." } },
});

const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: MAX_ATTACHMENTS, fields: 10, fieldSize: 10_000 },
});

/** Clients (the Client role) decide; agency members previewing the portal can look and comment only. */
const isClient = (req: Request) => req.membership!.role === "CLIENT";

async function viewer(req: Request) {
  return prisma.user.findUniqueOrThrow({ where: { id: req.userId! }, select: { id: true, name: true } });
}

const audited = (req: Request, action: string, entityType: string, entityId: string, entityName: string, changes?: Record<string, { from: unknown; to: unknown }>) =>
  audit({
    orgId: req.portalCtx!.org.id,
    workspaceId: req.workspace!.id,
    userId: req.userId,
    action,
    entityType,
    entityId,
    entityName: entityName.slice(0, 200),
    changes: { ...changes, via: { from: null, to: `Client portal: ${req.portalCtx!.host}` } },
    ip: req.ip,
  });

/** Counts for the portal's navigation. */
portalWorkRouter.get("/work/summary", async (req, res) => {
  const ws = req.workspace!.id;
  const [approvals, tasks] = await Promise.all([
    prisma.clientApproval.count({ where: { workspaceId: ws, status: "PENDING" } }),
    prisma.workTask.count({ where: { workspaceId: ws, clientVisible: true, status: { not: "DONE" } } }),
  ]);
  res.json({ approvalsWaiting: approvals, openTasks: tasks });
});

// ───────── Approvals ─────────

portalWorkRouter.get("/approvals", async (req, res) => {
  const q = parse(z.object({ status: z.enum(["open", "all"]).default("all") }), req.query);
  const rows = await prisma.clientApproval.findMany({
    where: { workspaceId: req.workspace!.id, status: q.status === "open" ? "PENDING" : { not: "CANCELLED" } },
    include: { versions: { orderBy: { version: "asc" } }, _count: { select: { comments: true } } },
    orderBy: [{ updatedAt: "desc" }],
    take: 200,
  });
  const names = await namesOf(rows.flatMap((r) => [r.sentById, r.decidedById]));
  // Waiting ones first.
  const order = { PENDING: 0, CHANGES_REQUESTED: 1, APPROVED: 2 } as Record<string, number>;
  rows.sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3));
  res.json(rows.map((r) => toApprovalSummary(r, names, { portal: true })));
});

portalWorkRouter.get("/approvals/:approvalId", async (req, res) => {
  res.json({ ...(await approvalDetail(String(req.params.approvalId), req.workspace!.id, req.userId, { portal: true })), canDecide: isClient(req) });
});

/** A landing page version as static HTML, for the approval's preview frame. */
portalWorkRouter.get("/approvals/:approvalId/versions/:version/page", async (req, res) => {
  const v = await prisma.clientApprovalVersion.findFirst({
    where: { version: Number(req.params.version) || 0, approval: { id: String(req.params.approvalId), workspaceId: req.workspace!.id, status: { not: "CANCELLED" } } },
  });
  const html = v ? snapshotPageHtml(v.snapshot as unknown as ApprovalSnapshot) : null;
  if (!html) throw notFound("Page");
  res.set(SNAPSHOT_PAGE_HEADERS).send(html);
});

async function openApproval(req: Request) {
  const a = await prisma.clientApproval.findFirst({
    where: { id: String(req.params.approvalId), workspaceId: req.workspace!.id, status: { not: "CANCELLED" } },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  if (!a) throw notFound("Approval");
  return a;
}

/** A pin must point at an image of the version the comment is about. */
function checkPin(snapshot: ApprovalSnapshot | undefined, pin: { mediaId: string } | undefined) {
  if (pin && !snapshot?.media?.some((m) => m.id === pin.mediaId)) throw badRequest("Pin the comment on one of this version's images.");
}

portalWorkRouter.post("/approvals/:approvalId/decision", writeLimiter, async (req, res) => {
  if (!isClient(req)) throw forbidden("Only the client can approve. You're previewing the portal.");
  const input = parse(approvalDecisionSchema, req.body);
  const a = await openApproval(req);
  if (input.version !== a.version) throw conflict("Your agency sent a newer version. Look at it first, then decide.");
  if (a.status === "APPROVED") throw conflict("You already approved this version.");
  checkPin(a.versions[0]?.snapshot as unknown as ApprovalSnapshot, input.pin);
  // Only one answer per version wins, even if two clients click at once.
  const moved = await prisma.clientApproval.updateMany({
    where: { id: a.id, version: a.version, status: { in: ["PENDING", "CHANGES_REQUESTED"] } },
    data: { status: input.decision, decidedById: req.userId, decidedAt: new Date() },
  });
  if (moved.count === 0) throw conflict("This approval changed meanwhile. Reload to see the latest.");
  const user = await viewer(req);
  const body = input.comment || (input.decision === "APPROVED" ? "Approved." : "");
  await prisma.clientApprovalComment.create({
    data: { approvalId: a.id, version: a.version, authorId: user.id, authorName: user.name, fromClient: true, body, decision: input.decision, pinMediaId: input.pin?.mediaId ?? null, pinX: input.pin?.x ?? null, pinY: input.pin?.y ?? null },
  });
  await audited(req, input.decision === "APPROVED" ? "approval.approved" : "approval.changes_requested", "client_approval", a.id, a.title, {
    status: { from: a.status, to: input.decision },
    version: { from: null, to: a.version },
  });
  const link = `/w/${a.workspaceId}/approvals?approval=${a.id}`;
  if (input.decision === "APPROVED") {
    await notifyAgency({ orgId: a.orgId, workspaceId: a.workspaceId, type: "approved", title: `${user.name} approved “${a.title}”`, body: `Version ${a.version}${input.comment ? `: “${input.comment.slice(0, 300)}”` : ""}`, link, ctaLabel: "Open approval" });
  } else {
    // The requested changes become a task for whoever sent it (one open task per approval).
    const open = await prisma.workTask.findFirst({ where: { approvalId: a.id, status: { not: "DONE" } } });
    if (!open) {
      const task = await prisma.workTask.create({
        data: {
          orgId: a.orgId,
          workspaceId: a.workspaceId,
          title: `Changes requested: ${a.title}`.slice(0, 200),
          description: input.comment ?? null,
          priority: "HIGH",
          assigneeId: a.sentById,
          approvalId: a.id,
          draftId: a.draftId,
        },
      });
      await audit({ orgId: a.orgId, workspaceId: a.workspaceId, userId: req.userId, action: "task.created", entityType: "task", entityId: task.id, entityName: task.title, changes: { from: { from: null, to: "Changes requested in the client portal" } }, ip: req.ip });
    }
    await notifyAgency({ orgId: a.orgId, workspaceId: a.workspaceId, type: "changes_requested", title: `${user.name} asked for changes to “${a.title}”`, body: (input.comment ?? "").slice(0, 500), link, ctaLabel: "See the changes" });
  }
  res.json(await approvalDetail(a.id, a.workspaceId, req.userId, { portal: true }));
});

portalWorkRouter.post("/approvals/:approvalId/comments", writeLimiter, async (req, res) => {
  const input = parse(approvalCommentSchema, req.body);
  const a = await openApproval(req);
  checkPin(a.versions[0]?.snapshot as unknown as ApprovalSnapshot, input.pin);
  if (input.parentId && !(await prisma.clientApprovalComment.findFirst({ where: { id: input.parentId, approvalId: a.id, parentId: null } }))) throw badRequest("Reply to a comment of this approval.");
  const user = await viewer(req);
  const c = await prisma.clientApprovalComment.create({
    data: { approvalId: a.id, version: a.version, parentId: input.parentId ?? null, authorId: user.id, authorName: user.name, fromClient: isClient(req), body: input.body, pinMediaId: input.pin?.mediaId ?? null, pinX: input.pin?.x ?? null, pinY: input.pin?.y ?? null },
  });
  await prisma.clientApproval.update({ where: { id: a.id }, data: { updatedAt: new Date() } });
  await audited(req, "approval.commented", "client_approval", a.id, a.title, { comment: { from: null, to: input.body.slice(0, 200) } });
  if (isClient(req)) {
    await notifyAgency({ orgId: a.orgId, workspaceId: a.workspaceId, type: "client_comment", title: `${user.name} commented on “${a.title}”`, body: input.body.slice(0, 500), link: `/w/${a.workspaceId}/approvals?approval=${a.id}`, ctaLabel: "Reply" });
  }
  res.status(201).json({ id: c.id });
});

// ───────── Requests and tasks ─────────

/** Tasks a client sees: their workspace's requests and anything the agency made visible. */
const visible = (workspaceId: string) => ({ workspaceId, clientVisible: true });

async function toPortalTasks(tasks: WorkTask[], viewerId: string, withComments: boolean): Promise<PortalTaskDTO[]> {
  const names = await namesOf(tasks.map((t) => t.requestedById));
  const comments = withComments ? await prisma.workTaskComment.findMany({ where: { taskId: { in: tasks.map((t) => t.id) }, internal: false }, orderBy: { createdAt: "asc" } }) : [];
  return tasks.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status as TaskStatus,
    priority: t.priority as TaskPriority,
    dueAt: t.dueAt?.toISOString() ?? null,
    isRequest: !!t.requestedById,
    requestedBy: t.requestedById ? (names.get(t.requestedById) ?? "Former member") : null,
    attachments: attachmentsOf(t).map((f, i) => ({ id: i, name: f.name, size: f.size, contentType: f.contentType })),
    comments: comments.filter((c) => c.taskId === t.id).map((c) => toTaskCommentDTO(c, viewerId)),
    completedAt: t.completedAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));
}

portalWorkRouter.get("/tasks", async (req, res) => {
  const rows = await prisma.workTask.findMany({
    where: { ...visible(req.workspace!.id), OR: [{ status: { not: "DONE" } }, { completedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } }] },
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });
  res.json(await toPortalTasks(rows, req.userId!, false));
});

async function visibleTask(req: Request) {
  const t = await prisma.workTask.findFirst({ where: { id: String(req.params.taskId), ...visible(req.workspace!.id) } });
  if (!t) throw notFound("Request");
  return t;
}

portalWorkRouter.get("/tasks/:taskId", async (req, res) => {
  const [dto] = await toPortalTasks([await visibleTask(req)], req.userId!, true);
  res.json(dto);
});

portalWorkRouter.get("/tasks/:taskId/attachments/:n", async (req, res) => {
  const t = await visibleTask(req);
  await sendAttachment(res, attachmentsOf(t)[Number(req.params.n)]);
});

portalWorkRouter.post("/tasks/:taskId/comments", writeLimiter, async (req, res) => {
  const input = parse(portalTaskCommentSchema, req.body);
  const t = await visibleTask(req);
  const user = await viewer(req);
  const c = await prisma.workTaskComment.create({ data: { taskId: t.id, authorId: user.id, authorName: user.name, fromClient: isClient(req), internal: false, body: input.body } });
  // A client's answer to a task that was waiting on them puts it back in the agency's court.
  const reopened = isClient(req) && t.status === "WAITING_CLIENT";
  await prisma.workTask.update({ where: { id: t.id }, data: { updatedAt: new Date(), ...(reopened ? { status: "IN_PROGRESS" } : {}) } });
  await audited(req, "task.commented", "task", t.id, t.title, { comment: { from: null, to: input.body.slice(0, 200) }, ...(reopened ? { status: { from: "WAITING_CLIENT", to: "IN_PROGRESS" } } : {}) });
  if (isClient(req)) {
    await notifyAgency({ orgId: t.orgId, workspaceId: t.workspaceId, type: "client_comment", title: `${user.name} replied on “${t.title}”`, body: input.body.slice(0, 500), link: `/w/${t.workspaceId}/tasks?task=${t.id}`, ctaLabel: "Reply", userIds: t.assigneeId ? [t.assigneeId] : undefined });
  }
  res.status(201).json(toTaskCommentDTO(c, req.userId));
});

/** True when the bytes match the type the browser claimed (images and PDFs are checked; text must not be binary). */
function looksLike(buf: Buffer, type: string) {
  if (type === "application/pdf") return buf.subarray(0, 5).toString("latin1") === "%PDF-";
  if (type.startsWith("image/")) {
    try {
      const t = imageSize(buf).type;
      return (type === "image/png" && t === "png") || (type === "image/jpeg" && t === "jpg") || (type === "image/webp" && t === "webp") || (type === "image/gif" && t === "gif");
    } catch {
      return false;
    }
  }
  return !buf.subarray(0, 8000).includes(0);
}

/** A client's request: becomes a task on the agency's board (visible to the client), with optional files. */
portalWorkRouter.post("/requests", writeLimiter, attachmentUpload.array("files", MAX_ATTACHMENTS), async (req, res) => {
  const input = parse(clientRequestSchema, req.body ?? {});
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  for (const f of files) {
    if (!(ATTACHMENT_TYPES as readonly string[]).includes(f.mimetype)) throw badRequest(`${f.originalname}: attach images (PNG, JPG, WebP, GIF), PDF, TXT or CSV files.`);
    if (!looksLike(f.buffer, f.mimetype)) throw badRequest(`${f.originalname} doesn't look like a valid ${f.mimetype.split("/")[1]?.toUpperCase()} file.`);
  }
  const ws = req.workspace!;
  const org = req.portalCtx!.org;
  const attachments: TaskAttachment[] = [];
  for (const f of files) {
    const stored = await putFile(makeKey(`requests/${org.id}`, f.originalname), f.buffer, f.mimetype);
    attachments.push({ key: stored.key, name: f.originalname.slice(0, 200), size: f.size, contentType: f.mimetype });
  }
  const due = input.dueAt ? new Date(input.dueAt.length === 10 ? `${input.dueAt}T23:59:00.000Z` : input.dueAt) : null;
  const task = await prisma.workTask.create({
    data: {
      orgId: org.id,
      workspaceId: ws.id,
      title: input.title,
      description: input.description || null,
      priority: input.priority,
      dueAt: due,
      requestedById: req.userId,
      createdById: req.userId,
      clientVisible: true,
      attachments: attachments as unknown as Prisma.InputJsonValue,
    },
  });
  const user = await viewer(req);
  await audited(req, "request.created", "task", task.id, task.title, { priority: { from: null, to: task.priority }, attachments: { from: null, to: attachments.length } });
  await notifyAgency({
    orgId: org.id,
    workspaceId: ws.id,
    type: "request",
    title: `New request from ${user.name}: ${task.title}`,
    body: `${input.priority !== "NORMAL" ? `Priority: ${input.priority.toLowerCase()}. ` : ""}${due ? `Wanted by ${due.toISOString().slice(0, 10)}. ` : ""}${(input.description ?? "").slice(0, 400)}`,
    link: `/w/${ws.id}/tasks?task=${task.id}`,
    ctaLabel: "Open request",
  });
  const [dto] = await toPortalTasks([task], req.userId!, true);
  res.status(201).json(dto);
});

// ───────── Email preference ─────────

portalWorkRouter.get("/notifications", async (req, res) => {
  const off = await emailOptOuts([req.userId!], "clientWork");
  res.json({ clientWork: !off.has(req.userId!) });
});

portalWorkRouter.put("/notifications", writeLimiter, async (req, res) => {
  const { clientWork } = parse(z.object({ clientWork: z.boolean() }), req.body);
  await prisma.notificationPreference.upsert({ where: { userId: req.userId! }, create: { userId: req.userId!, clientWork }, update: { clientWork } });
  res.json({ clientWork });
});
