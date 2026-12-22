import { prisma } from "@ashniva/db";
import {
  SUPPORT_FILE_TYPES,
  SUPPORT_LIMITS,
  raiseSupportTicketSchema,
  supportProgress,
  SUPPORT_REMOVED,
  type SupportConfigDTO,
  type SupportTicketDetailDTO,
  type SupportTicketDTO,
} from "@ashniva/shared";
import { Router } from "express";
import multer from "multer";
import { DESK_TICKET_GONE, DESK_TYPE, deskEnabled, raiseDeskTicket, readDeskTicket, type DeskStatus } from "../lib/desk-support";
import { badRequest, HttpError, notFound, parse } from "../lib/errors";

/**
 * In-app support. Mounted at /api/support behind requireAuth.
 *
 * Tickets live in Ashniva Desk. Here we send a new one over, remember whose it is (SupportTicket), and read the
 * live status back, so a person sees only their own tickets and never another user's.
 */
export const supportRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: SUPPORT_LIMITS.totalBytes, files: SUPPORT_LIMITS.files },
});

const TICKET_LIST_LIMIT = 50;

supportRouter.get("/config", (_req, res) => {
  const body: SupportConfigDTO = deskEnabled()
    ? { enabled: true, unavailableReason: null }
    : { enabled: false, unavailableReason: "Support is not switched on for this app yet. Please contact your account manager." };
  res.json(body);
});

type Row = { id: string; deskTicketId: string; deskKey: string; title: string; context: string | null; lastStatus: string; createdAt: Date };

/** Our row + what Desk says now. When Desk cannot be reached the last status we saw is shown, marked not live. */
function toDTO(row: Row, desk: DeskStatus | null): SupportTicketDTO {
  const status = desk?.status ?? row.lastStatus;
  return {
    id: row.id,
    key: row.deskKey,
    title: row.title,
    status,
    progress: supportProgress(status),
    priority: desk?.priority || null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: desk?.updatedAt ?? row.createdAt.toISOString(),
    resolvedAt: desk?.resolvedAt ?? null,
    context: row.context,
    live: desk !== null,
  };
}

async function readLive(row: Row): Promise<DeskStatus | null> {
  if (!deskEnabled()) return null;
  try {
    const desk = await readDeskTicket(row.deskTicketId);
    // Remember it, so the list still says something sensible while Desk is unreachable.
    await rememberStatus(row, desk.status);
    return desk;
  } catch (error) {
    if (!(error instanceof HttpError && error.code === DESK_TICKET_GONE)) return null;
    // Desk answered: the team deleted it. Say so rather than show the old status for ever.
    await rememberStatus(row, SUPPORT_REMOVED);
    return removed(row);
  }
}

async function rememberStatus(row: Row, status: string): Promise<void> {
  if (status === row.lastStatus) return;
  await prisma.supportTicket.update({ where: { id: row.id }, data: { lastStatus: status } }).catch(() => undefined);
}

function removed(row: Row): DeskStatus {
  const createdAt = row.createdAt.toISOString();
  return { ticketId: row.deskTicketId, key: row.deskKey, status: SUPPORT_REMOVED, priority: "", title: row.title, externalReference: null, createdAt, updatedAt: createdAt, resolvedAt: null, updates: [] };
}

supportRouter.get("/tickets", async (req, res) => {
  const rows = await prisma.supportTicket.findMany({ where: { userId: req.userId! }, orderBy: { createdAt: "desc" }, take: TICKET_LIST_LIMIT });
  const live = await Promise.all(rows.map(readLive));
  res.json(rows.map((row, i) => toDTO(row, live[i]!)));
});

supportRouter.get("/tickets/:id", async (req, res) => {
  const row = await prisma.supportTicket.findFirst({ where: { id: req.params.id as string, userId: req.userId! } });
  if (!row) throw notFound("Ticket");
  const desk = await readLive(row);
  const body: SupportTicketDetailDTO = { ...toDTO(row, desk), updates: desk?.updates ?? [] };
  res.json(body);
});

supportRouter.post("/tickets", upload.array("files", SUPPORT_LIMITS.files), async (req, res) => {
  const input = parse(raiseSupportTicketSchema, req.body);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];

  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > SUPPORT_LIMITS.totalBytes) throw badRequest("The files together are over 8 MB. Remove a picture or attach a smaller one.");
  const refused = files.find((f) => !(SUPPORT_FILE_TYPES as readonly string[]).includes(f.mimetype));
  if (refused) throw badRequest(`"${refused.originalname}" is not a picture, PDF or text file.`);

  const membership = await prisma.membership.findUnique({
    where: { userId_orgId: { userId: req.userId!, orgId: input.orgId } },
    include: { user: { select: { name: true, email: true } }, org: { select: { name: true } } },
  });
  if (!membership) throw notFound("Organization");

  const reference = `app-${req.userId}-${input.requestId}`;
  const desk = await raiseDeskTicket(
    {
      title: input.title,
      description: input.description,
      type: DESK_TYPE[input.kind] ?? "SUPPORT",
      priority: input.priority,
      context: input.context,
      externalReference: reference.slice(0, 120),
      externalUserId: req.userId!,
      requesterName: membership.user.name.slice(0, 150),
      requesterEmail: membership.user.email,
      metadata: {
        organization: membership.org.name.slice(0, 500),
        role: membership.role,
        ...(input.context ? { screen: input.context } : {}),
        browser: String(req.get("user-agent") ?? "").slice(0, 500),
      },
      attachments: files.map((f) => ({ filename: f.originalname.slice(0, 200), contentType: f.mimetype, content: f.buffer.toString("base64") })),
    },
    reference.slice(0, 200),
  );

  // A retry of the same form comes back from Desk as the same ticket, so it lands on the same row.
  const row = await prisma.supportTicket.upsert({
    where: { deskTicketId: desk.ticketId },
    create: { orgId: input.orgId, userId: req.userId!, deskTicketId: desk.ticketId, deskKey: desk.key, title: input.title, context: input.context ?? null, lastStatus: desk.status },
    update: {},
  });
  res.status(201).json(toDTO(row, null));
});
