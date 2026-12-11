/**
 * WhatsApp inbox (Meta's WhatsApp Cloud API).
 *
 * Public, mounted at /api/inbound/whatsapp before the JSON parser (the signature covers the exact body bytes):
 *   GET  /:token   Meta's verify request: hub.mode=subscribe, hub.verify_token, hub.challenge → the challenge
 *   POST /:token   message and status webhooks, signed with X-Hub-Signature-256 (HMAC-SHA256 of the body, app secret)
 *   https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
 *
 * Inside a workspace (mounted under /api/workspaces/:workspaceId):
 *   GET  /whatsapp/accounts, POST /whatsapp/accounts, PATCH|DELETE /whatsapp/accounts/:accountId   the connected numbers
 *   GET|PUT|DELETE /whatsapp/account            the default number (kept for older clients)
 *   GET  /whatsapp/accounts/:accountId/templates?refresh=1   approved templates (cached)
 *   GET  /whatsapp/conversations?search&leadId&accountId, GET /whatsapp/conversations/:id/messages
 *   POST /whatsapp/conversations/:id/messages   reply: free text within 24 hours of their last message, a template after
 *   POST /whatsapp/conversations/:id/media      send an image or document (multipart "file", "caption") within 24 hours
 *   GET  /whatsapp/messages/:messageId/media    the file of a media message, fetched from Meta on demand (never stored)
 *   POST /leads/:leadId/whatsapp                write to a lead first (a template, unless the chat is open)
 */
import {
  audit,
  decryptSecret,
  encryptSecret,
  fetchWhatsAppMedia,
  handleWhatsAppWebhook,
  isOrgLocked,
  markFirstContact,
  onLeadsArrived,
  queueLeadConversions,
  randomToken,
  refreshWhatsAppTemplates,
  sendWhatsAppMessage,
  setDefaultWhatsAppAccount,
  sha256,
  templateDTO,
  uploadWhatsAppMedia,
  verifyWhatsAppSignature,
  whatsappAccountOf,
  whatsappAccountsOf,
  whatsappError,
  whatsappTemplatesOf,
  WHATSAPP_GRAPH,
  windowOpen,
  type WhatsAppConfig,
  type WhatsAppWebhookPayload,
} from "@ashniva/core";
import { prisma, Prisma, type WhatsAppAccount } from "@ashniva/db";
import {
  callingCodeOfZone,
  WHATSAPP_DOCUMENT_MAX_BYTES,
  WHATSAPP_IMAGE_MAX_BYTES,
  WHATSAPP_SEND_DOCUMENT_TYPES,
  WHATSAPP_SEND_IMAGE_TYPES,
  WHATSAPP_WINDOW_MS,
  whatsappAccountSchema,
  whatsappCaptionSchema,
  whatsappNumberLabel,
  whatsappNumberOf,
  whatsappReplySchema,
  type WhatsAppAccountDTO,
  type WhatsAppAccountInput,
  type WhatsAppAttachment,
  type WhatsAppConversationDTO,
  type WhatsAppMessageDTO,
} from "@ashniva/shared";
import express, { Router, type Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import multer from "multer";
import { z } from "zod";
import { badRequest, conflict, HttpError, notFound, parse } from "../lib/errors";
import { isPngOrJpeg } from "../lib/upload";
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
  // One Meta app calls one address for all its numbers: the workspace's other numbers are read from this call too.
  const siblings = await prisma.whatsAppAccount.findMany({ where: { workspaceId: account.workspaceId, id: { not: account.id } } });
  const outcome = await handleWhatsAppWebhook(plain as WhatsAppAccount, payload, siblings);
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

/** Numbers one workspace can connect. */
const MAX_NUMBERS = 10;
/** Media and template look-ups call Meta: a member gets this many a minute. */
const mediaLimiter = rateLimit({ windowMs: 60_000, limit: 120, keyGenerator: (req) => req.userId ?? ipKeyGenerator(req.ip ?? ""), standardHeaders: "draft-8", legacyHeaders: false });

const accountDTO = (a: WhatsAppAccount | null, extra: { webhookPath?: string; verifyToken?: string } = {}): WhatsAppAccountDTO => ({
  id: a?.id ?? null,
  label: a?.label ?? null,
  isDefault: a?.isDefault ?? false,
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

async function accountById(req: Request) {
  const a = await prisma.whatsAppAccount.findFirst({ where: { id: String(req.params.accountId), workspaceId: req.workspace!.id } });
  if (!a) throw notFound("WhatsApp number");
  return a;
}

/** Connects a number (current = null) or changes one. Returns the saved number and, when made or rotated, the webhook details. */
async function saveAccount(req: Request, current: WhatsAppAccount | null, input: WhatsAppAccountInput) {
  const ws = req.workspace!;
  const count = current ? 0 : await prisma.whatsAppAccount.count({ where: { workspaceId: ws.id } });
  if (!current && count >= MAX_NUMBERS) throw badRequest(`A workspace can connect up to ${MAX_NUMBERS} WhatsApp numbers.`);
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
    ...(input.label !== undefined ? { label: input.label || null } : {}),
    ...(input.displayPhone !== undefined ? { displayPhone: input.displayPhone } : checked?.displayPhone ? { displayPhone: checked.displayPhone } : {}),
    ...(token && verifyToken ? { webhookTokenHash: sha256(token), verifyTokenHash: sha256(verifyToken) } : {}),
    // Another number or token can see other templates.
    ...(checked ? { templates: Prisma.DbNull, templatesFetchedAt: null } : {}),
    lastError: null,
  };
  let saved: WhatsAppAccount;
  try {
    saved = current
      ? await prisma.whatsAppAccount.update({ where: { id: current.id }, data })
      : await prisma.whatsAppAccount.create({
          data: { ...data, orgId: req.org!.id, workspaceId: ws.id, isDefault: count === 0, webhookTokenHash: sha256(token!), verifyTokenHash: sha256(verifyToken!), createdById: req.userId ?? null },
        });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw conflict("This WhatsApp number is already connected (here or in another workspace).");
    throw err;
  }
  if (input.isDefault && !saved.isDefault) {
    await setDefaultWhatsAppAccount(ws.id, saved.id);
    saved = { ...saved, isDefault: true };
  }
  await audit({ orgId: req.org!.id, workspaceId: ws.id, userId: req.userId, action: current ? "whatsapp.updated" : "whatsapp.connected", entityType: "whatsapp_account", entityId: saved.id, entityName: whatsappNumberLabel(saved), ip: req.ip });
  return accountDTO(saved, token && verifyToken ? { webhookPath: webhookPath(token), verifyToken } : {});
}

/** Disconnects a number. The default moves to the oldest number left; with none left instant WhatsApp replies stop. */
async function removeAccount(req: Request, current: WhatsAppAccount) {
  const ws = req.workspace!;
  await prisma.whatsAppAccount.delete({ where: { id: current.id } });
  const next = await whatsappAccountOf(ws.id);
  if (!next) await prisma.leadSettings.updateMany({ where: { workspaceId: ws.id }, data: { whatsappAutoReply: false } });
  else if (current.isDefault || !next.isDefault) await setDefaultWhatsAppAccount(ws.id, next.id);
  // Campaigns that used the number fall back to the default.
  const settings = await prisma.leadSettings.findUnique({ where: { workspaceId: ws.id }, select: { whatsappCampaignNumbers: true } });
  const map = Array.isArray(settings?.whatsappCampaignNumbers) ? (settings.whatsappCampaignNumbers as { campaignId: string; accountId: string }[]) : [];
  if (map.some((m) => m.accountId === current.id)) {
    await prisma.leadSettings.update({ where: { workspaceId: ws.id }, data: { whatsappCampaignNumbers: map.filter((m) => m.accountId !== current.id) as Prisma.InputJsonValue } });
  }
  await audit({ orgId: req.org!.id, workspaceId: ws.id, userId: req.userId, action: "whatsapp.disconnected", entityType: "whatsapp_account", entityId: current.id, entityName: whatsappNumberLabel(current), ip: req.ip });
}

whatsappInboxRouter.get("/whatsapp/accounts", requirePermission("data:view"), async (req, res) => {
  res.json((await whatsappAccountsOf(req.workspace!.id)).map((a) => accountDTO(a)));
});

whatsappInboxRouter.post("/whatsapp/accounts", requirePermission("integrations:manage"), async (req, res) => {
  res.status(201).json(await saveAccount(req, null, parse(whatsappAccountSchema, req.body)));
});

whatsappInboxRouter.patch("/whatsapp/accounts/:accountId", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(whatsappAccountSchema, req.body);
  res.json(await saveAccount(req, await accountById(req), input));
});

whatsappInboxRouter.delete("/whatsapp/accounts/:accountId", requirePermission("integrations:manage"), async (req, res) => {
  await removeAccount(req, await accountById(req));
  res.status(204).end();
});

// The default number, for clients made when a workspace had one number.
whatsappInboxRouter.get("/whatsapp/account", requirePermission("data:view"), async (req, res) => {
  res.json(accountDTO(await whatsappAccountOf(req.workspace!.id)));
});

whatsappInboxRouter.put("/whatsapp/account", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(whatsappAccountSchema, req.body);
  const current = await whatsappAccountOf(req.workspace!.id);
  res.status(current ? 200 : 201).json(await saveAccount(req, current, input));
});

whatsappInboxRouter.delete("/whatsapp/account", requirePermission("integrations:manage"), async (req, res) => {
  const current = await whatsappAccountOf(req.workspace!.id);
  if (!current) throw notFound("WhatsApp number");
  await removeAccount(req, current);
  res.status(204).end();
});

whatsappInboxRouter.get("/whatsapp/accounts/:accountId/templates", requirePermission("data:view"), mediaLimiter, async (req, res) => {
  const account = await accountById(req);
  const refresh = req.query.refresh === "1" || req.query.refresh === "true";
  const result = refresh ? await refreshWhatsAppTemplates(account) : { ok: true, templates: await whatsappTemplatesOf(account), error: null };
  res.json({ templates: result.templates.map(templateDTO), fetchedAt: account.templatesFetchedAt?.toISOString() ?? null, error: result.error });
});

const listQuery = z.object({ search: z.string().trim().max(100).optional(), leadId: z.string().trim().min(1).max(50).optional(), accountId: z.string().trim().min(1).max(50).optional() });

whatsappInboxRouter.get("/whatsapp/conversations", requirePermission("data:view"), async (req, res) => {
  const q = parse(listQuery, req.query);
  const digits = q.search?.replace(/\D/g, "");
  const rows = await prisma.whatsAppConversation.findMany({
    where: {
      workspaceId: req.workspace!.id,
      ...(q.leadId ? { leadId: q.leadId } : {}),
      ...(q.accountId ? { accountId: q.accountId } : {}),
      ...(q.search ? { OR: [{ profileName: { contains: q.search, mode: "insensitive" } }, ...(digits && digits.length >= 3 ? [{ waId: { contains: digits } }] : []), { lastMessageText: { contains: q.search, mode: "insensitive" } }] } : {}),
    },
    include: { account: { select: { label: true, displayPhone: true, phoneNumberId: true } } },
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
      accountId: r.accountId,
      accountLabel: whatsappNumberLabel(r.account),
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

const mediaPath = (workspaceId: string, messageId: string) => `/api/workspaces/${workspaceId}/whatsapp/messages/${messageId}/media`;

whatsappInboxRouter.get("/whatsapp/conversations/:conversationId/messages", requirePermission("data:view"), async (req, res) => {
  const c = await conversationOf(req);
  const rows = await prisma.whatsAppMessage.findMany({ where: { conversationId: c.id }, orderBy: { createdAt: "desc" }, take: 200 });
  if (c.unread) await prisma.whatsAppConversation.update({ where: { id: c.id }, data: { unread: 0 } });
  const senders = [...new Set(rows.flatMap((m) => (m.sentById ? [m.sentById] : [])))];
  const names = new Map((await prisma.user.findMany({ where: { id: { in: senders } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const body: WhatsAppMessageDTO[] = rows.reverse().map((m) => {
    const attachment = (m.attachment ?? null) as WhatsAppAttachment | null;
    return {
      id: m.id,
      direction: m.direction === "in" ? "in" : "out",
      type: m.type,
      text: m.text,
      templateName: m.templateName,
      templateLanguage: m.templateLanguage,
      attachment,
      mediaUrl: attachment?.kind === "media" ? mediaPath(req.workspace!.id, m.id) : null,
      status: m.status,
      error: m.error,
      auto: m.auto,
      sentBy: m.sentById ? (names.get(m.sentById) ?? "Former member") : null,
      createdAt: m.createdAt.toISOString(),
    };
  });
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

// ───────── Media ─────────

const mediaUpload = multer({ storage: multer.memoryStorage(), defParamCharset: "utf8", limits: { fileSize: WHATSAPP_DOCUMENT_MAX_BYTES, files: 1, fields: 5 } });

/** True when the bytes look like the document type the browser claimed (PDF, Office zip or OLE, or plain text). */
function documentLooksRight(buf: Buffer, type: string) {
  if (type === "application/pdf") return buf.subarray(0, 5).toString("latin1") === "%PDF-";
  if (type.includes("openxmlformats")) return buf.length > 4 && buf.readUInt32BE(0) === 0x504b0304;
  if (type === "text/plain") return !buf.subarray(0, 4096).includes(0);
  return buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0 && buf.readUInt32BE(4) === 0xa1b11ae1;
}

const safeName = (name: string) => name.replace(/[\u0000-\u001f\u007f"\\/]+/g, "_").slice(0, 200) || "file";

whatsappInboxRouter.post("/whatsapp/conversations/:conversationId/media", requirePermission("leads:manage"), mediaLimiter, mediaUpload.single("file"), async (req, res) => {
  const c = await conversationOf(req);
  if (!windowOpen(c)) throw badRequest("Files can only go within 24 hours of their last message. Send an approved template first.");
  const file = req.file;
  if (!file) throw badRequest("Choose an image or a document to send.");
  const { caption } = parse(whatsappCaptionSchema, req.body ?? {});
  const type = file.mimetype.toLowerCase();
  const isImage = (WHATSAPP_SEND_IMAGE_TYPES as readonly string[]).includes(type);
  const isDocument = (WHATSAPP_SEND_DOCUMENT_TYPES as readonly string[]).includes(type);
  if (!isImage && !isDocument) throw badRequest("Send a JPG or PNG image, or a PDF, Word, Excel, PowerPoint or text document.");
  if (isImage && file.size > WHATSAPP_IMAGE_MAX_BYTES) throw badRequest("WhatsApp images are up to 5 MB. Send it as a document instead.");
  if (isImage ? !isPngOrJpeg(file.buffer) : !documentLooksRight(file.buffer, type)) throw badRequest("The file doesn't match its type.");
  const filename = safeName(file.originalname);
  const uploaded = await uploadWhatsAppMedia(c.account, { buffer: file.buffer, mimeType: type, filename });
  if (!uploaded.ok) throw new HttpError(502, "WHATSAPP_FAILED", `WhatsApp didn't take the file: ${uploaded.error}`);
  const sent = await sendWhatsAppMessage(
    c.account,
    c.waId,
    { media: { kind: isImage ? "image" : "document", id: uploaded.id, caption: caption || null, filename: isImage ? null : filename, mimeType: type, size: file.size } },
    { sentById: req.userId, leadId: c.leadId },
  );
  if (!sent.ok) throw new HttpError(502, "WHATSAPP_FAILED", `WhatsApp didn't send it: ${sent.error ?? "unknown error"}`);
  if (c.leadId) await markFirstContact(c.leadId, "whatsapp").catch((err) => console.error("[leads] first contact not saved", c.leadId, err));
  res.status(201).json({ id: sent.message.id, status: sent.message.status, createdAt: sent.message.createdAt.toISOString() });
});

/**
 * The file of a media message, fetched from Meta with the number's token and handed over as is: nothing is stored,
 * the token never reaches the browser, only known types under the size cap pass, and the browser may not run it.
 */
whatsappInboxRouter.get("/whatsapp/messages/:messageId/media", requirePermission("data:view"), mediaLimiter, async (req, res) => {
  const m = await prisma.whatsAppMessage.findFirst({
    where: { id: String(req.params.messageId), conversation: { workspaceId: req.workspace!.id } },
    select: { attachment: true, conversation: { select: { account: { select: { phoneNumberId: true, tokenEnc: true } } } } },
  });
  const attachment = (m?.attachment ?? null) as WhatsAppAttachment | null;
  if (!m || attachment?.kind !== "media") throw notFound("File");
  const file = await fetchWhatsAppMedia(m.conversation.account, attachment.mediaId);
  if (!file.ok) throw new HttpError(file.status, file.status === 404 ? "NOT_FOUND" : file.status === 502 ? "WHATSAPP_FAILED" : "MEDIA_REFUSED", file.error);
  const inline = /^(image|audio|video)\//.test(file.mimeType);
  const ext = file.mimeType.split("/")[1]!.replace(/[^a-z0-9]/g, "").slice(0, 8);
  const name = attachment.filename ? safeName(attachment.filename) : `whatsapp-${attachment.mediaId.slice(-8)}.${ext}`;
  res.set({
    "Content-Type": file.mimeType,
    "Content-Length": String(file.size),
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  res.status(200).end(file.body);
});

// ───────── Writing to a lead ─────────

whatsappInboxRouter.post("/leads/:leadId/whatsapp", requirePermission("leads:manage"), async (req, res) => {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id } });
  if (!lead) throw notFound("Lead");
  const wanted = typeof req.body?.accountId === "string" ? req.body.accountId : null;
  // The number asked for, else the one the lead's latest chat is on, else the default number.
  const existing = await prisma.whatsAppConversation.findFirst({ where: { workspaceId: req.workspace!.id, leadId: lead.id, ...(wanted ? { accountId: wanted } : {}) }, orderBy: { lastMessageAt: "desc" }, include: { account: true } });
  const account = wanted ? await prisma.whatsAppAccount.findFirst({ where: { id: wanted, workspaceId: req.workspace!.id } }) : (existing?.account ?? (await whatsappAccountOf(req.workspace!.id)));
  if (!account) throw badRequest(wanted ? "That WhatsApp number isn't connected to this workspace." : "Connect the workspace's WhatsApp number first.");
  const waId = existing?.waId ?? whatsappNumberOf(lead.phone, callingCodeOfZone(req.workspace!.timezone));
  if (!waId) throw badRequest("This lead has no phone number WhatsApp can reach.");
  const m = await reply(req, account, waId, existing ? windowOpen(existing) : false, lead.id);
  const conversation = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { accountId_waId: { accountId: account.id, waId } }, select: { id: true } });
  res.status(201).json({ id: m.id, status: m.status, conversationId: conversation.id, createdAt: m.createdAt.toISOString() });
});
