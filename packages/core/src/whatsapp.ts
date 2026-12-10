/**
 * The workspace's WhatsApp Business number on Meta's WhatsApp Cloud API: the inbox (messages in through the webhook,
 * replies out), instant replies to new leads, and leads made from new chats, with the click-to-WhatsApp ad they came from.
 *
 * Docs:
 *  - Webhook endpoint (verify request, X-Hub-Signature-256):
 *    https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
 *  - Message webhooks and the `referral` object of click-to-WhatsApp ads (source_id, ctwa_clid, headline, ...):
 *    https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/text
 *  - Sending, and the 24-hour customer service window: https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma, Prisma, type WhatsAppAccount, type WhatsAppConversation } from "@ashniva/db";
import { phoneKey, WHATSAPP_WINDOW_MS } from "@ashniva/shared";
import { decryptSecret } from "./crypto";
import { whatsappError } from "./webhooks";

export const WHATSAPP_GRAPH = "https://graph.facebook.com/v27.0";
const TIMEOUT_MS = 10_000;

/** True when `header` (`sha256=<hex>`) is the HMAC-SHA256 of the exact body bytes with the app secret. Constant time. */
export function verifyWhatsAppSignature(rawBody: Buffer | string, header: string | undefined | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const given = header.slice(7).trim().toLowerCase();
  if (given.length !== expected.length || !/^[0-9a-f]+$/.test(given)) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export type OutgoingMessage = { text: string } | { template: string; language: string; params?: string[] };

export interface SendOutcome {
  ok: boolean;
  /** Meta's message id (wamid) */
  waMessageId: string | null;
  error: string | null;
  status: number | null;
}

/** Posts one message to Meta. Never throws. */
export async function postWhatsAppMessage(account: Pick<WhatsAppAccount, "phoneNumberId" | "tokenEnc">, to: string, message: OutgoingMessage): Promise<SendOutcome> {
  try {
    const body =
      "text" in message
        ? { type: "text", text: { preview_url: false, body: message.text } }
        : {
            type: "template",
            template: {
              name: message.template,
              language: { code: message.language },
              ...(message.params?.length ? { components: [{ type: "body", parameters: message.params.map((text) => ({ type: "text", text: text.replace(/\s*[\r\n\t]+\s*/g, " ").slice(0, 1000) })) }] } : {}),
            },
          };
    const res = await fetch(`${WHATSAPP_GRAPH}/${account.phoneNumberId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${decryptSecret(account.tokenEnc)}` },
      // With the "+", Meta reads the number as international.
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: `+${to.replace(/^\+/, "")}`, ...body }),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => null)) as { messages?: { id?: string }[]; error?: { message?: string; code?: number; error_data?: { details?: string } } } | null;
    if (!res.ok) return { ok: false, waMessageId: null, error: (whatsappError(json?.error) ?? `WhatsApp answered ${res.status}`).slice(0, 300), status: res.status };
    return { ok: true, waMessageId: json?.messages?.[0]?.id ?? null, error: null, status: res.status };
  } catch (err) {
    const message = err instanceof Error ? (err.name === "TimeoutError" ? "WhatsApp didn't answer in time." : err.message) : String(err);
    return { ok: false, waMessageId: null, error: message.slice(0, 300), status: null };
  }
}

const preview = (text: string | null) => (text ? text.replace(/\s+/g, " ").slice(0, 200) : null);

/** The chat with this number, made if new. */
export async function conversationFor(account: Pick<WhatsAppAccount, "id" | "workspaceId">, waId: string, profileName?: string | null): Promise<WhatsAppConversation> {
  return prisma.whatsAppConversation.upsert({
    where: { accountId_waId: { accountId: account.id, waId } },
    create: { accountId: account.id, workspaceId: account.workspaceId, waId, profileName: profileName ?? null, lastMessageAt: new Date(0) },
    update: profileName ? { profileName } : {},
  });
}

/** Whether a free-form message may go now (the person wrote in the last 24 hours). */
export const windowOpen = (c: Pick<WhatsAppConversation, "lastInboundAt">, now = Date.now()) => !!c.lastInboundAt && now - c.lastInboundAt.getTime() < WHATSAPP_WINDOW_MS;

/** Sends a message to a number and records it in that chat. Never throws. */
export async function sendWhatsAppMessage(
  account: WhatsAppAccount,
  waId: string,
  message: OutgoingMessage,
  opts: { sentById?: string | null; auto?: boolean; leadId?: string | null } = {},
) {
  const conversation = await conversationFor(account, waId);
  const outcome = await postWhatsAppMessage(account, waId, message);
  const text = "text" in message ? message.text : message.params?.length ? message.params.join(" · ") : null;
  const now = new Date();
  const row = await prisma.whatsAppMessage.create({
    data: {
      conversationId: conversation.id,
      waMessageId: outcome.waMessageId,
      direction: "out",
      type: "text" in message ? "text" : "template",
      text,
      templateName: "template" in message ? message.template : null,
      status: outcome.ok ? "sent" : "failed",
      error: outcome.error,
      sentById: opts.sentById ?? null,
      auto: opts.auto ?? false,
      createdAt: now,
    },
  });
  await prisma.whatsAppConversation.update({
    where: { id: conversation.id },
    data: { lastMessageAt: now, lastMessageText: preview(text ?? ("template" in message ? `Template: ${message.template}` : null)), ...(opts.leadId && !conversation.leadId ? { leadId: opts.leadId } : {}) },
  });
  if (!outcome.ok) await prisma.whatsAppAccount.update({ where: { id: account.id }, data: { lastError: outcome.error } }).catch(() => undefined);
  return { ...outcome, message: row, conversation };
}

// ───────── Webhook ─────────

interface Referral {
  source_url?: string;
  source_id?: string;
  source_type?: string;
  body?: string;
  headline?: string;
  media_type?: string;
  ctwa_clid?: string;
}

interface IncomingMessage {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { caption?: string; filename?: string };
  location?: { name?: string; address?: string };
  referral?: Referral;
}

interface StatusUpdate {
  id?: string;
  status?: string;
  timestamp?: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
}

interface ChangeValue {
  messaging_product?: string;
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: IncomingMessage[];
  statuses?: StatusUpdate[];
}

export interface WhatsAppWebhookPayload {
  object?: string;
  entry?: { id?: string; changes?: { field?: string; value?: ChangeValue }[] }[];
}

/** What a message says, in one line of text. */
export function messageText(m: IncomingMessage): string | null {
  const t =
    m.text?.body ??
    m.button?.text ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    m.image?.caption ??
    m.video?.caption ??
    m.document?.caption ??
    m.document?.filename ??
    (m.location ? [m.location.name, m.location.address].filter(Boolean).join(", ") || "Location" : null);
  return t ? t.slice(0, 4096) : m.type ? `[${m.type}]` : null;
}

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };
const str = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The workspace's ad that a click-to-WhatsApp referral names (source_id is the ad id), with its ad set and campaign. */
async function adOfReferral(workspaceId: string, referral: Referral) {
  const id = str(referral.source_id, 40);
  if (!id || (referral.source_type && referral.source_type !== "ad")) return null;
  return prisma.ad.findFirst({
    where: { externalId: id, adAccount: { workspaceId } },
    select: { id: true, name: true, adGroupId: true, campaignId: true, adGroup: { select: { name: true } }, campaign: { select: { name: true } } },
  });
}

export interface WebhookOutcome {
  messages: number;
  statuses: number;
  /** Leads made from new chats, for the caller to route, check and queue */
  newLeadIds: string[];
}

/** Stores what one webhook call carries for this account. Repeats of a message are stored once. */
export async function handleWhatsAppWebhook(account: WhatsAppAccount, payload: WhatsAppWebhookPayload): Promise<WebhookOutcome> {
  const out: WebhookOutcome = { messages: 0, statuses: 0, newLeadIds: [] };
  if (payload.object !== "whatsapp_business_account") return out;
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: account.workspaceId }, select: { id: true, orgId: true } });

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (change.field !== "messages" || !value) continue;
      // One app can serve several numbers: only this account's number is read here.
      if (value.metadata?.phone_number_id && value.metadata.phone_number_id !== account.phoneNumberId) continue;
      const wabaId = str(entry.id, 30);
      if ((wabaId && wabaId !== account.wabaId) || (value.metadata?.display_phone_number && !account.displayPhone)) {
        await prisma.whatsAppAccount.update({
          where: { id: account.id },
          data: { ...(wabaId && /^\d+$/.test(wabaId) ? { wabaId } : {}), ...(!account.displayPhone && value.metadata?.display_phone_number ? { displayPhone: str(value.metadata.display_phone_number, 30) } : {}) },
        });
      }
      const names = new Map((value.contacts ?? []).flatMap((c) => (c.wa_id ? [[c.wa_id, str(c.profile?.name, 120)] as const] : [])));

      for (const m of value.messages ?? []) {
        const waId = str(m.from, 20)?.replace(/\D/g, "");
        if (!waId || !m.id) continue;
        const at = m.timestamp && /^\d+$/.test(m.timestamp) ? new Date(Number(m.timestamp) * 1000) : new Date();
        const conversation = await conversationFor(account, waId, names.get(m.from!) ?? null);
        const text = messageText(m);
        try {
          await prisma.whatsAppMessage.create({
            data: { conversationId: conversation.id, waMessageId: str(m.id, 200), direction: "in", type: str(m.type, 30) ?? "unknown", text, status: "received", createdAt: at },
          });
        } catch (err) {
          // Meta sends a webhook again until it gets a 200: the message is already here.
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
          throw err;
        }
        out.messages++;
        const referral = m.referral && typeof m.referral === "object" ? m.referral : null;
        const ctwaClid = str(referral?.ctwa_clid, 500);
        await prisma.whatsAppConversation.update({
          where: { id: conversation.id },
          data: {
            lastInboundAt: conversation.lastInboundAt && conversation.lastInboundAt > at ? conversation.lastInboundAt : at,
            lastMessageAt: conversation.lastMessageAt > at ? conversation.lastMessageAt : at,
            lastMessageText: preview(text),
            unread: { increment: 1 },
            // The first ad a chat came from is the one it is credited to.
            ...(referral && !conversation.referral ? { referral: referral as unknown as Prisma.InputJsonValue, ctwaClid } : {}),
          },
        });
        const leadId = conversation.leadId ?? (await leadForChat(workspace, account, conversation, { at, text, referral, ctwaClid, name: names.get(m.from!) ?? null }));
        if (leadId && !conversation.leadId) out.newLeadIds.push(leadId);
      }

      for (const s of value.statuses ?? []) {
        const id = str(s.id, 200);
        const status = str(s.status, 20);
        if (!id || !status || !(status in STATUS_RANK)) continue;
        const row = await prisma.whatsAppMessage.findUnique({ where: { waMessageId: id }, select: { id: true, status: true, conversation: { select: { accountId: true } } } });
        // Only this account's messages; statuses never move backwards (a late "delivered" after "read").
        if (!row || row.conversation.accountId !== account.id || (STATUS_RANK[row.status] ?? 0) >= STATUS_RANK[status]!) continue;
        const e = s.errors?.[0];
        await prisma.whatsAppMessage.update({
          where: { id: row.id },
          data: { status, ...(status === "failed" ? { error: (whatsappError({ message: e?.message ?? e?.title, code: e?.code, error_data: e?.error_data }) ?? "WhatsApp couldn't deliver it.").slice(0, 300) } : {}) },
        });
        out.statuses++;
      }
    }
  }
  await prisma.whatsAppAccount.update({ where: { id: account.id }, data: { lastWebhookAt: new Date() } });
  return out;
}

/**
 * The lead for a chat: an existing lead of the workspace with this phone number, or a new one made from the chat
 * (with the click-to-WhatsApp ad's campaign, ad set and ad when the referral names a synced ad).
 * Returns the id when the chat was newly linked, null when it already had one.
 */
async function leadForChat(
  workspace: { id: string; orgId: string },
  account: WhatsAppAccount,
  conversation: WhatsAppConversation,
  m: { at: Date; text: string | null; referral: Referral | null; ctwaClid: string | null; name: string | null },
): Promise<string | null> {
  const key = phoneKey(conversation.waId);
  const near = key ? await prisma.lead.findMany({ where: { workspaceId: workspace.id, phone: { contains: key.slice(-4) } }, select: { id: true, phone: true, ctwaClid: true }, orderBy: { createdAt: "desc" }, take: 100 }) : [];
  const existing = near.find((l) => l.phone && phoneKey(l.phone) === key);
  if (existing) {
    const linked = await prisma.whatsAppConversation.updateMany({ where: { id: conversation.id, leadId: null }, data: { leadId: existing.id } });
    if (linked.count && m.ctwaClid && !existing.ctwaClid) await prisma.lead.update({ where: { id: existing.id }, data: { ctwaClid: m.ctwaClid } });
    // An existing lead isn't new: nothing to route.
    return null;
  }

  const ad = m.referral ? await adOfReferral(workspace.id, m.referral) : null;
  const fields: Record<string, string[]> = {};
  if (m.text) fields["First message"] = [m.text.slice(0, 500)];
  if (m.referral?.headline) fields["Ad headline"] = [m.referral.headline.slice(0, 200)];
  if (m.referral?.source_url) fields["Ad link"] = [m.referral.source_url.slice(0, 500)];
  const lead = await prisma.lead.create({
    data: {
      orgId: workspace.orgId,
      workspaceId: workspace.id,
      // A chat from a click-to-WhatsApp ad belongs to Meta; any other chat sits with CRM & website leads.
      platform: m.referral ? "META" : null,
      externalId: `wa:${account.id}:${conversation.waId}`,
      source: "whatsapp",
      formName: m.referral ? "Click-to-WhatsApp ad" : "WhatsApp",
      campaignId: ad?.campaignId ?? null,
      adGroupId: ad?.adGroupId ?? null,
      adId: ad?.id ?? null,
      externalAdId: str(m.referral?.source_id, 40),
      campaignName: ad?.campaign?.name ?? null,
      adGroupName: ad?.adGroup?.name ?? null,
      adName: ad?.name ?? str(m.referral?.headline, 200),
      name: m.name,
      phone: `+${conversation.waId}`,
      fields,
      ctwaClid: m.ctwaClid,
      createdTime: m.at,
    },
  });
  const linked = await prisma.whatsAppConversation.updateMany({ where: { id: conversation.id, leadId: null }, data: { leadId: lead.id } });
  if (!linked.count) {
    // Another delivery of the same first message linked a lead a moment earlier.
    await prisma.lead.delete({ where: { id: lead.id } }).catch(() => undefined);
    return null;
  }
  return lead.id;
}

/** The workspace's WhatsApp number, if one is connected. */
export const whatsappAccountOf = (workspaceId: string) => prisma.whatsAppAccount.findUnique({ where: { workspaceId } });
