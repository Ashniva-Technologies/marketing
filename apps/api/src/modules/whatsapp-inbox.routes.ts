/**
 * WhatsApp inbox (Meta's WhatsApp Cloud API).
 *
 * Public, mounted at /api/inbound/whatsapp before the JSON parser (the signature covers the exact body bytes):
 *   GET  /:token   Meta's verify request: hub.mode=subscribe, hub.verify_token, hub.challenge → the challenge
 *   POST /:token   message and status webhooks, signed with X-Hub-Signature-256 (HMAC-SHA256 of the body, app secret)
 *   https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
 *
 * Inside a workspace (mounted under /api/workspaces/:workspaceId):
 *   GET|PUT|DELETE /whatsapp/account
 *   GET  /whatsapp/conversations?search&leadId, GET /whatsapp/conversations/:id/messages
 *   POST /whatsapp/conversations/:id/messages   reply: free text within 24 hours of their last message, a template after
 *   POST /leads/:leadId/whatsapp                write to a lead first (a template, unless the chat is open)
 */
import {
  audit,
  decryptSecret,
  encryptSecret,
  handleWhatsAppWebhook,
  isOrgLocked,
  markFirstContact,
  onLeadsArrived,
  queueLeadConversions,
  randomToken,
  sendWhatsAppMessage,
  sha256,
  verifyWhatsAppSignature,
  whatsappError,
  WHATSAPP_GRAPH,
  windowOpen,
  type WhatsAppConfig,
  type WhatsAppWebhookPayload,
} from "@ashniva/core";
import { prisma, Prisma, type WhatsAppAccount } from "@ashniva/db";
import {
  callingCodeOfZone,
  metaPhoneDigits,
  WHATSAPP_WINDOW_MS,
  whatsappAccountSchema,
  whatsappReplySchema,
  type WhatsAppAccountDTO,
  type WhatsAppConversationDTO,
  type WhatsAppMessageDTO,
} from "@ashniva/shared";
import express, { Router, type Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { badRequest, conflict, HttpError, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

const TOKEN_PREFIX = "wa_live_";
const webhookPath = (token: string) => `/api/inbound/whatsapp/${token}`;

// ───────── Public webhook ─────────

export const whatsappWebhookRouter = Router();
whatsappWebhookRouter.use(
  rateLimit({ windowMs: 60_000, limit: 1200, keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""), standardHeaders: "draft-8", legacyHeaders: false }),
);

async function accountOf(req: Request) {
  const token = String(req.params.token ?? "");
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  return prisma.whatsAppAccount.findUnique({ where: { webhookTokenHash: sha256(token) }, include: { workspace: { select: { archivedAt: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } } });
}

whatsappWebhookRouter.get("/:token", async (req, res) => {
  const account = await accountOf(req);
  const mode = req.query["hub.mode"];
  const verify = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (!account || mode !== "subscribe" || typeof verify !== "string" || sha256(verify) !== account.verifyTokenHash || typeof challenge !== "string") {
    return void res.status(403).json({ error: { code: "FORBIDDEN", message: "This webhook address or verify token is wrong." } });
  }
  res.status(200).type("text/plain").send(challenge.slice(0, 200));
});

whatsappWebhookRouter.post("/:token", express.raw({ type: () => true, limit: "3mb" }), async (req, res) => {
  const account = await accountOf(req);
  if (!account) throw new HttpError(404, "NOT_FOUND", "This webhook address is wrong or was replaced.");
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
  if (!verifyWhatsAppSignature(raw, req.get("x-hub-signature-256"), decryptSecret(account.appSecretEnc))) {
    throw new HttpError(401, "UNAUTHORIZED", "The X-Hub-Signature-256 signature doesn't match the app secret.");
  }
  // Inactive plans and archived workspaces: acknowledged (so Meta stops retrying) but not stored.
  if (account.workspace.archivedAt || isOrgLocked(account.workspace.org)) return void res.status(200).json({ status: "ignored" });
  let payload: WhatsAppWebhookPayload;
  try {
    payload = JSON.parse(raw.toString("utf8")) as WhatsAppWebhookPayload;
  } catch {
    throw badRequest("The body isn't JSON.");
  }
  const { workspace: _w, ...plain } = account;
  const outcome = await handleWhatsAppWebhook(plain as WhatsAppAccount, payload);
  // New chats became leads: spam check, routing and the SLA clock (no instant reply: they wrote to us), then conversions.
  if (outcome.newLeadIds.length) {
    await onLeadsArrived(outcome.newLeadIds, { channel: "whatsapp" });
    const leads = await prisma.lead.findMany({ where: { id: { in: outcome.newLeadIds } }, select: { id: true, createdTime: true } });
    for (const l of leads) await queueLeadConversions([l.id], l.createdTime).catch((err) => console.error("[conversions] WhatsApp lead not queued", l.id, err));
  }
  res.status(200).json({ status: "ok", messages: outcome.messages, statuses: outcome.statuses, leads: outcome.newLeadIds.length });
});

// ───────── Inside a workspace ─────────

export const whatsappInboxRouter = Router({ mergeParams: true });

const accountDTO = (a: WhatsAppAccount | null, extra: { webhookPath?: string; verifyToken?: string } = {}): WhatsAppAccountDTO => ({
  connected: !!a,
  phoneNumberId: a?.phoneNumberId ?? null,
  wabaId: a?.wabaId ?? null,
  displayPhone: a?.displayPhone ?? null,
  lastWebhookAt: a?.lastWebhookAt?.toISOString() ?? null,
  lastError: a?.lastError ?? null,
  ...extra,
});

/** Asks Meta for the number, which proves the ID and token belong together. */
async function checkNumber(phoneNumberId: string, token: string): Promise<{ displayPhone: string | null }> {
  let res: Response;
  try {
    res = await fetch(`${WHATSAPP_GRAPH}/${phoneNumberId}?fields=display_phone_number,verified_name`, { headers: { Authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new HttpError(502, "WHATSAPP_UNREACHABLE", "Couldn't reach WhatsApp to check the number. Try again.");
  }
  const json = (await res.json().catch(() => null)) as { display_phone_number?: string; error?: { message?: string; code?: number } } | null;
  if (!res.ok) throw badRequest(`WhatsApp didn't accept the phone number ID and token: ${whatsappError(json?.error) ?? `it answered ${res.status}`}`);
  return { displayPhone: json?.display_phone_number?.slice(0, 30) ?? null };
}

whatsappInboxRouter.get("/whatsapp/account", requirePermission("data:view"), async (req, res) => {
  res.json(accountDTO(await prisma.whatsAppAccount.findUnique({ where: { workspaceId: req.workspace!.id } })));
});

whatsappInboxRouter.put("/whatsapp/account", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(whatsappAccountSchema, req.body);
  const current = await prisma.whatsAppAccount.findUnique({ where: { workspaceId: req.workspace!.id } });
  let phoneNumberId = input.phoneNumberId ?? current?.phoneNumberId;
  let tokenEnc = input.accessToken ? encryptSecret(input.accessToken) : current?.tokenEnc;
  if (input.fromChannelId) {
    // The number ID and token of a WhatsApp alert channel already set up in Settings → Alerts.
    const hook = await prisma.alertWebhook.findFirst({ where: { id: input.fromChannelId, orgId: req.org!.id, kind: "WHATSAPP" } });
    if (!hook?.secretEnc) throw badRequest("That WhatsApp alert channel wasn't found.");
    phoneNumberId = (JSON.parse(decryptSecret(hook.urlEnc)) as WhatsAppConfig).phoneNumberId;
    tokenEnc = hook.secretEnc;
  }
  const appSecretEnc = input.appSecret ? encryptSecret(input.appSecret) : current?.appSecretEnc;
  if (!phoneNumberId || !tokenEnc || !appSecretEnc) throw badRequest("Enter the phone number ID, the access token and the Meta app's app secret.");
  const checked = phoneNumberId !== current?.phoneNumberId || tokenEnc !== current?.tokenEnc ? await checkNumber(phoneNumberId, decryptSecret(tokenEnc)) : null;

  const rotate = !current || input.rotateWebhook;
  const token = rotate ? `${TOKEN_PREFIX}${randomToken(24)}` : null;
  const verifyToken = rotate ? randomToken(18) : null;
  const data = {
    phoneNumberId,
    tokenEnc,
    appSecretEnc,
    ...(input.wabaId !== undefined ? { wabaId: input.wabaId } : {}),
    ...(input.displayPhone !== undefined ? { displayPhone: input.displayPhone } : checked?.displayPhone ? { displayPhone: checked.displayPhone } : {}),
    ...(token && verifyToken ? { webhookTokenHash: sha256(token), verifyTokenHash: sha256(verifyToken) } : {}),
    lastError: null,
  };
  let saved: WhatsAppAccount;
  try {
    saved = current
      ? await prisma.whatsAppAccount.update({ where: { id: current.id }, data })
      : await prisma.whatsAppAccount.create({ data: { ...data, orgId: req.org!.id, workspaceId: req.workspace!.id, webhookTokenHash: sha256(token!), verifyTokenHash: sha256(verifyToken!), createdById: req.userId ?? null } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw conflict("This WhatsApp number is already connected to another workspace.");
    throw err;
  }
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: current ? "whatsapp.updated" : "whatsapp.connected", entityType: "whatsapp_account", entityId: saved.id, entityName: saved.displayPhone ?? saved.phoneNumberId, ip: req.ip });
  res.status(current ? 200 : 201).json(accountDTO(saved, token && verifyToken ? { webhookPath: webhookPath(token), verifyToken } : {}));
});

whatsappInboxRouter.delete("/whatsapp/account", requirePermission("integrations:manage"), async (req, res) => {
  const current = await prisma.whatsAppAccount.findUnique({ where: { workspaceId: req.workspace!.id } });
  if (!current) throw notFound("WhatsApp number");
  await prisma.whatsAppAccount.delete({ where: { id: current.id } });
  await prisma.leadSettings.updateMany({ where: { workspaceId: req.workspace!.id }, data: { whatsappAutoReply: false } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "whatsapp.disconnected", entityType: "whatsapp_account", entityId: current.id, entityName: current.displayPhone ?? current.phoneNumberId, ip: req.ip });
  res.status(204).end();
});

const listQuery = z.object({ search: z.string().trim().max(100).optional(), leadId: z.string().trim().min(1).max(50).optional() });

whatsappInboxRouter.get("/whatsapp/conversations", requirePermission("data:view"), async (req, res) => {
  const q = parse(listQuery, req.query);
  const digits = q.search?.replace(/\D/g, "");
  const rows = await prisma.whatsAppConversation.findMany({
    where: {
      workspaceId: req.workspace!.id,
      ...(q.leadId ? { leadId: q.leadId } : {}),
      ...(q.search ? { OR: [{ profileName: { contains: q.search, mode: "insensitive" } }, ...(digits && digits.length >= 3 ? [{ waId: { contains: digits } }] : []), { lastMessageText: { contains: q.search, mode: "insensitive" } }] } : {}),
    },
    orderBy: { lastMessageAt: "desc" },
    take: 100,
  });
  const leadIds = rows.flatMap((r) => (r.leadId ? [r.leadId] : []));
  const leads = new Map((await prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, name: true, adId: true, campaignName: true } })).map((l) => [l.id, l]));
  const body: WhatsAppConversationDTO[] = rows.map((r) => {
    const lead = r.leadId ? leads.get(r.leadId) : undefined;
    const referral = r.referral as { source_id?: string; headline?: string } | null;
    return {
      id: r.id,
      waId: r.waId,
      profileName: r.profileName,
      leadId: r.leadId,
      leadName: lead?.name ?? null,
      lastMessageAt: r.lastMessageAt.toISOString(),
      lastMessageText: r.lastMessageText,
      unread: r.unread,
      windowOpenUntil: windowOpen(r) ? new Date(r.lastInboundAt!.getTime() + WHATSAPP_WINDOW_MS).toISOString() : null,
      ad: referral ? { id: referral.source_id ?? null, headline: referral.headline ?? null, campaignName: lead?.campaignName ?? null } : null,
    };
  });
  res.json(body);
});

async function conversationOf(req: Request) {
  const c = await prisma.whatsAppConversation.findFirst({ where: { id: String(req.params.conversationId), workspaceId: req.workspace!.id }, include: { account: true } });
  if (!c) throw notFound("Conversation");
  return c;
}

whatsappInboxRouter.get("/whatsapp/conversations/:conversationId/messages", requirePermission("data:view"), async (req, res) => {
  const c = await conversationOf(req);
  const rows = await prisma.whatsAppMessage.findMany({ where: { conversationId: c.id }, orderBy: { createdAt: "desc" }, take: 200 });
  if (c.unread) await prisma.whatsAppConversation.update({ where: { id: c.id }, data: { unread: 0 } });
  const senders = [...new Set(rows.flatMap((m) => (m.sentById ? [m.sentById] : [])))];
  const names = new Map((await prisma.user.findMany({ where: { id: { in: senders } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const body: WhatsAppMessageDTO[] = rows.reverse().map((m) => ({
    id: m.id,
    direction: m.direction === "in" ? "in" : "out",
    type: m.type,
    text: m.text,
    templateName: m.templateName,
    status: m.status,
    error: m.error,
    auto: m.auto,
    sentBy: m.sentById ? (names.get(m.sentById) ?? "Former member") : null,
    createdAt: m.createdAt.toISOString(),
  }));
  res.json(body);
});

/** Sends one reply or template and records the first contact. Free text only while the person's 24-hour window is open. */
async function reply(req: Request, account: WhatsAppAccount, waId: string, open: boolean, leadId: string | null) {
  const input = parse(whatsappReplySchema, req.body);
  if ("text" in input && !open) {
    throw badRequest("It's been more than 24 hours since their last message (or they haven't written yet), so WhatsApp only allows an approved template now.");
  }
  const sent = await sendWhatsAppMessage(account, waId, "text" in input ? { text: input.text } : { template: input.template, language: input.language, params: input.params }, { sentById: req.userId, leadId });
  if (!sent.ok) throw new HttpError(502, "WHATSAPP_FAILED", `WhatsApp didn't send it: ${sent.error ?? "unknown error"}`);
  if (leadId) await markFirstContact(leadId, "whatsapp").catch((err) => console.error("[leads] first contact not saved", leadId, err));
  return sent.message;
}

whatsappInboxRouter.post("/whatsapp/conversations/:conversationId/messages", requirePermission("leads:manage"), async (req, res) => {
  const c = await conversationOf(req);
  const m = await reply(req, c.account, c.waId, windowOpen(c), c.leadId);
  res.status(201).json({ id: m.id, status: m.status, createdAt: m.createdAt.toISOString() });
});

whatsappInboxRouter.post("/leads/:leadId/whatsapp", requirePermission("leads:manage"), async (req, res) => {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id } });
  if (!lead) throw notFound("Lead");
  const account = await prisma.whatsAppAccount.findUnique({ where: { workspaceId: req.workspace!.id } });
  if (!account) throw badRequest("Connect the workspace's WhatsApp number first.");
  const existing = await prisma.whatsAppConversation.findFirst({ where: { workspaceId: req.workspace!.id, leadId: lead.id } });
  const waId = existing?.waId ?? metaPhoneDigits(lead.phone, callingCodeOfZone(req.workspace!.timezone));
  if (!waId) throw badRequest("This lead has no phone number WhatsApp can reach.");
  const m = await reply(req, account, waId, existing ? windowOpen(existing) : false, lead.id);
  const conversation = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { accountId_waId: { accountId: account.id, waId } }, select: { id: true } });
  res.status(201).json({ id: m.id, status: m.status, conversationId: conversation.id, createdAt: m.createdAt.toISOString() });
});
