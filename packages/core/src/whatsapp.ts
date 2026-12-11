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
 *  - Incoming media, location, contacts and interactive replies:
 *    https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/image (and …/document,
 *    …/audio, …/video, …/sticker, …/location, …/contacts, …/interactive, …/button)
 *  - Media upload (POST /{phone-number-id}/media), media URL (GET /{media-id}, valid 5 minutes) and download with the token;
 *    types and size limits: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media
 *  - Sending images and documents: https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/image-messages ,
 *    https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/document-messages
 *  - Approved templates (GET /{waba-id}/message_templates, needs whatsapp_business_management):
 *    https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/
 *
 * A workspace can connect several numbers. Each chat belongs to the number it came in on (and replies go from it);
 * one number is the default (instant replies without a rule or campaign number, and writing to a lead first).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma, Prisma, type LeadSettings, type WhatsAppAccount, type WhatsAppConversation } from "@ashniva/db";
import { phoneKey, renderWhatsAppTemplate, templateParamCount, WHATSAPP_WINDOW_MS, type WhatsAppAttachment, type WhatsAppTemplateComponent, type WhatsAppTemplateDTO } from "@ashniva/shared";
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

export type OutgoingMessage =
  | { text: string }
  | { template: string; language: string; params?: string[] }
  /** An image or document already uploaded to Meta (uploadWhatsAppMedia) */
  | { media: { kind: "image" | "document"; id: string; caption?: string | null; filename?: string | null; mimeType?: string | null; size?: number | null } };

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
        : "media" in message
          ? {
              type: message.media.kind,
              [message.media.kind]: {
                id: message.media.id,
                ...(message.media.caption ? { caption: message.media.caption.slice(0, 1024) } : {}),
                ...(message.media.kind === "document" && message.media.filename ? { filename: message.media.filename.slice(0, 240) } : {}),
              },
            }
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

/** Sends a message to a number and records it in that chat. Never throws (but for the database). */
export async function sendWhatsAppMessage(
  account: WhatsAppAccount,
  waId: string,
  message: OutgoingMessage,
  opts: { sentById?: string | null; auto?: boolean; leadId?: string | null } = {},
) {
  const conversation = await conversationFor(account, waId);
  const outcome = await postWhatsAppMessage(account, waId, message);
  // A template is stored with its full text (from the cached approved templates), so the chat shows what they got.
  const rendered = "template" in message ? await renderTemplateFor(account, message.template, message.language, message.params ?? []).catch(() => null) : null;
  const text =
    "text" in message
      ? message.text
      : "media" in message
        ? (message.media.caption ?? null)
        : (rendered ?? (message.params?.length ? message.params.join(" · ") : null));
  const attachment: WhatsAppAttachment | null =
    "media" in message
      ? { kind: "media", mediaId: message.media.id, mimeType: message.media.mimeType ?? null, size: message.media.size ?? null, filename: message.media.filename ?? null, caption: message.media.caption ?? null }
      : null;
  const now = new Date();
  const row = await prisma.whatsAppMessage.create({
    data: {
      conversationId: conversation.id,
      waMessageId: outcome.waMessageId,
      direction: "out",
      type: "text" in message ? "text" : "media" in message ? message.media.kind : "template",
      text,
      templateName: "template" in message ? message.template : null,
      templateLanguage: "template" in message ? message.language : null,
      attachment: attachment ? (attachment as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      status: outcome.ok ? "sent" : "failed",
      error: outcome.error,
      sentById: opts.sentById ?? null,
      auto: opts.auto ?? false,
      createdAt: now,
    },
  });
  await prisma.whatsAppConversation.update({
    where: { id: conversation.id },
    data: { lastMessageAt: now, lastMessageText: preview(text ?? ("template" in message ? `Template: ${message.template}` : "media" in message ? (message.media.kind === "image" ? "Photo" : (message.media.filename ?? "Document")) : null)), ...(opts.leadId && !conversation.leadId ? { leadId: opts.leadId } : {}) },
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

interface IncomingMedia {
  id?: string;
  mime_type?: string;
  sha256?: string;
  caption?: string;
  filename?: string;
  voice?: boolean;
  animated?: boolean;
}

interface IncomingMessage {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: { type?: string; button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string; description?: string } };
  image?: IncomingMedia;
  video?: IncomingMedia;
  audio?: IncomingMedia;
  document?: IncomingMedia;
  sticker?: IncomingMedia;
  location?: { name?: string; address?: string; latitude?: number; longitude?: number; url?: string };
  contacts?: { name?: { formatted_name?: string; first_name?: string; last_name?: string }; phones?: { phone?: string; wa_id?: string }[]; emails?: { email?: string }[]; org?: { company?: string } }[];
  referral?: Referral;
}

const MEDIA_KINDS = ["image", "video", "audio", "document", "sticker"] as const;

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
  const contact = m.contacts?.[0];
  const t =
    m.text?.body ??
    m.button?.text ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    m.image?.caption ??
    m.video?.caption ??
    m.document?.caption ??
    m.document?.filename ??
    (m.location ? [m.location.name, m.location.address].filter(Boolean).join(", ") || "Location" : null) ??
    (contact ? `Contact: ${contact.name?.formatted_name || [contact.name?.first_name, contact.name?.last_name].filter(Boolean).join(" ") || contact.phones?.[0]?.phone || "shared"}` : null) ??
    (m.type === "audio" ? (m.audio?.voice ? "Voice message" : "Audio") : m.type === "image" ? "Photo" : m.type === "video" ? "Video" : null);
  return t ? t.slice(0, 4096) : m.type ? `[${m.type}]` : null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** What a message carries besides text (media metadata, a location, shared contacts, a button or list reply). */
export function messageAttachment(m: IncomingMessage): WhatsAppAttachment | null {
  for (const kind of MEDIA_KINDS) {
    const media = m[kind];
    if (m.type === kind && media && typeof media === "object" && str(media.id, 200)) {
      return {
        kind: "media",
        mediaId: str(media.id, 200)!,
        mimeType: str(media.mime_type, 100),
        size: null,
        filename: str(media.filename, 240),
        caption: str(media.caption, 1024),
        ...(media.voice ? { voice: true } : {}),
        ...(media.animated ? { animated: true } : {}),
      };
    }
  }
  if (m.type === "location" && m.location) {
    const url = str(m.location.url, 500);
    return { kind: "location", latitude: num(m.location.latitude), longitude: num(m.location.longitude), name: str(m.location.name, 200), address: str(m.location.address, 500), url: url && /^https?:\/\//i.test(url) ? url : null };
  }
  if (m.type === "contacts" && Array.isArray(m.contacts)) {
    return {
      kind: "contacts",
      contacts: m.contacts.slice(0, 10).map((c) => ({
        name: str(c.name?.formatted_name, 200) ?? str([c.name?.first_name, c.name?.last_name].filter(Boolean).join(" "), 200),
        phones: (c.phones ?? []).flatMap((p) => str(p.phone, 40) ?? str(p.wa_id, 40) ?? []).slice(0, 5),
        emails: (c.emails ?? []).flatMap((e) => str(e.email, 200) ?? []).slice(0, 5),
        org: str(c.org?.company, 200),
      })),
    };
  }
  if (m.type === "interactive" && m.interactive) {
    const r = m.interactive.button_reply ?? m.interactive.list_reply;
    return { kind: "interactive", type: str(m.interactive.type, 40) ?? (m.interactive.button_reply ? "button_reply" : "list_reply"), id: str(r?.id, 256), title: str(r?.title, 200), description: str(m.interactive.list_reply?.description, 500) };
  }
  if (m.type === "button" && m.button) return { kind: "button", text: str(m.button.text, 200), payload: str(m.button.payload, 500) };
  return null;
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

/**
 * Stores what one webhook call carries. Repeats of a message are stored once. The call came signed to `received`'s
 * address; a Meta app has one callback for all its numbers, so changes for the workspace's other connected numbers
 * (`siblings`) are stored on those, and numbers the workspace hasn't connected are skipped.
 */
export async function handleWhatsAppWebhook(received: WhatsAppAccount, payload: WhatsAppWebhookPayload, siblings: WhatsAppAccount[] = []): Promise<WebhookOutcome> {
  const out: WebhookOutcome = { messages: 0, statuses: 0, newLeadIds: [] };
  if (payload.object !== "whatsapp_business_account") return out;
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: received.workspaceId }, select: { id: true, orgId: true } });
  const byNumber = new Map([...siblings.filter((a) => a.workspaceId === received.workspaceId), received].map((a) => [a.phoneNumberId, a]));
  const touched = new Set<string>([received.id]);

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (change.field !== "messages" || !value) continue;
      const account = value.metadata?.phone_number_id ? byNumber.get(value.metadata.phone_number_id) : received;
      if (!account) continue;
      touched.add(account.id);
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
        const attachment = messageAttachment(m);
        try {
          await prisma.whatsAppMessage.create({
            data: {
              conversationId: conversation.id,
              waMessageId: str(m.id, 200),
              direction: "in",
              type: str(m.type, 30) ?? "unknown",
              text,
              attachment: attachment ? (attachment as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
              status: "received",
              createdAt: at,
            },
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
  await prisma.whatsAppAccount.updateMany({ where: { id: { in: [...touched] } }, data: { lastWebhookAt: new Date() } });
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

// ───────── Numbers ─────────

/** The workspace's connected numbers, the default first. */
export const whatsappAccountsOf = (workspaceId: string) => prisma.whatsAppAccount.findMany({ where: { workspaceId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });

/** The workspace's default WhatsApp number (or its oldest, if none is marked), if one is connected. */
export const whatsappAccountOf = (workspaceId: string) => prisma.whatsAppAccount.findFirst({ where: { workspaceId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });

/** Makes `accountId` the workspace's only default number. */
export async function setDefaultWhatsAppAccount(workspaceId: string, accountId: string) {
  await prisma.$transaction([
    prisma.whatsAppAccount.updateMany({ where: { workspaceId, isDefault: true, id: { not: accountId } }, data: { isDefault: false } }),
    prisma.whatsAppAccount.updateMany({ where: { workspaceId, id: accountId }, data: { isDefault: true } }),
  ]);
}

type CampaignNumbers = { campaignId: string; accountId: string }[];

/**
 * The number an instant reply to this lead goes from: the routing rule's number (the rule that assigned it), else
 * the campaign's number from the settings, else the default number.
 */
export async function whatsappAccountForLead(
  lead: { workspaceId: string; campaignId: string | null; routingRuleId: string | null },
  settings: Pick<LeadSettings, "whatsappCampaignNumbers"> | null,
): Promise<WhatsAppAccount | null> {
  const accounts = await whatsappAccountsOf(lead.workspaceId);
  if (!accounts.length) return null;
  const byId = new Map(accounts.map((a) => [a.id, a]));
  if (lead.routingRuleId) {
    const rule = await prisma.leadRoutingRule.findUnique({ where: { id: lead.routingRuleId }, select: { whatsappAccountId: true } });
    const a = rule?.whatsappAccountId ? byId.get(rule.whatsappAccountId) : undefined;
    if (a) return a;
  }
  if (lead.campaignId) {
    const map = (Array.isArray(settings?.whatsappCampaignNumbers) ? settings.whatsappCampaignNumbers : []) as CampaignNumbers;
    const hit = map.find((m) => m?.campaignId === lead.campaignId);
    const a = hit ? byId.get(hit.accountId) : undefined;
    if (a) return a;
  }
  return accounts[0]!;
}

// ───────── Approved templates ─────────

/** Templates are fetched again after this long, or sooner (once a minute at most) when a sent one isn't in the cache. */
export const TEMPLATE_CACHE_MS = 6 * 3600_000;
const TEMPLATE_MISS_REFETCH_MS = 60_000;
const MAX_TEMPLATE_PAGES = 10;

interface StoredTemplate {
  name: string;
  language: string;
  category: string | null;
  components: WhatsAppTemplateComponent[];
}

const storedTemplates = (a: Pick<WhatsAppAccount, "templates">): StoredTemplate[] => (Array.isArray(a.templates) ? (a.templates as unknown as StoredTemplate[]) : []);

/**
 * Fetches the number's approved templates from the WhatsApp Business Management API and caches them on the account.
 * Needs the WhatsApp Business Account id (learned from the first webhook or entered) and a token with
 * whatsapp_business_management. Never throws.
 */
export async function refreshWhatsAppTemplates(account: WhatsAppAccount): Promise<{ ok: boolean; templates: StoredTemplate[]; error: string | null }> {
  if (!account.wabaId) return { ok: false, templates: storedTemplates(account), error: "The WhatsApp Business Account ID isn't known yet (it arrives with the first webhook)." };
  const token = decryptSecret(account.tokenEnc);
  const out: StoredTemplate[] = [];
  let url: string | null = `${WHATSAPP_GRAPH}/${account.wabaId}/message_templates?${new URLSearchParams({ fields: "name,language,status,category,components", status: "APPROVED", limit: "100" })}`;
  try {
    for (let page = 0; url && page < MAX_TEMPLATE_PAGES; page++) {
      const res: Response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      const json = (await res.json().catch(() => null)) as {
        data?: { name?: string; language?: string; status?: string; category?: string; components?: { type?: string; format?: string; text?: string }[] }[];
        paging?: { next?: string };
        error?: { message?: string; code?: number };
      } | null;
      if (!res.ok || !json || !Array.isArray(json.data)) {
        const error = (whatsappError(json?.error) ?? `WhatsApp answered ${res.status}`).slice(0, 300);
        return { ok: false, templates: storedTemplates(account), error };
      }
      for (const t of json.data) {
        if (!t.name || !t.language || (t.status && t.status !== "APPROVED")) continue;
        out.push({
          name: t.name.slice(0, 512),
          language: t.language.slice(0, 20),
          category: t.category?.slice(0, 40) ?? null,
          components: (t.components ?? []).slice(0, 10).map((c) => ({ type: String(c.type ?? "").slice(0, 20), ...(c.format ? { format: String(c.format).slice(0, 20) } : {}), ...(typeof c.text === "string" ? { text: c.text.slice(0, 4096) } : {}) })),
        });
      }
      // Paging links only ever go back to the Graph API (the token is sent with them).
      const next: string | undefined = json.paging?.next;
      url = next && next.startsWith(`${new URL(WHATSAPP_GRAPH).origin}/`) ? next : null;
    }
  } catch (err) {
    const message = err instanceof Error ? (err.name === "TimeoutError" ? "WhatsApp didn't answer in time." : err.message) : String(err);
    return { ok: false, templates: storedTemplates(account), error: message.slice(0, 300) };
  }
  await prisma.whatsAppAccount.update({ where: { id: account.id }, data: { templates: out as unknown as Prisma.InputJsonValue, templatesFetchedAt: new Date() } });
  account.templates = out as unknown as Prisma.JsonValue;
  account.templatesFetchedAt = new Date();
  return { ok: true, templates: out, error: null };
}

/** The account's approved templates, from the cache while it is fresh. */
export async function whatsappTemplatesOf(account: WhatsAppAccount, opts: { refresh?: boolean; now?: number } = {}): Promise<StoredTemplate[]> {
  const age = account.templatesFetchedAt ? (opts.now ?? Date.now()) - account.templatesFetchedAt.getTime() : Infinity;
  if (opts.refresh || age > TEMPLATE_CACHE_MS) return (await refreshWhatsAppTemplates(account)).templates;
  return storedTemplates(account);
}

/** One template by name and language (or the name's only language when the exact one isn't there). */
const findTemplate = (all: StoredTemplate[], name: string, language: string) => all.find((t) => t.name === name && t.language === language) ?? (all.filter((t) => t.name === name).length === 1 ? all.find((t) => t.name === name) : undefined);

/** The full text of a template message as it was sent, or null when the template isn't known. */
export async function renderTemplateFor(account: WhatsAppAccount, name: string, language: string, params: string[], now = Date.now()): Promise<string | null> {
  if (!account.wabaId) return null;
  let found = findTemplate(await whatsappTemplatesOf(account, { now }), name, language);
  const age = account.templatesFetchedAt ? now - account.templatesFetchedAt.getTime() : Infinity;
  if (!found && age > TEMPLATE_MISS_REFETCH_MS) found = findTemplate((await refreshWhatsAppTemplates(account)).templates, name, language);
  return found ? renderWhatsAppTemplate(found.components, params) : null;
}

export function templateDTO(t: StoredTemplate): WhatsAppTemplateDTO {
  const text = (type: string) => t.components.find((c) => c.type.toUpperCase() === type && (type !== "HEADER" || (c.format ?? "TEXT").toUpperCase() === "TEXT"))?.text ?? null;
  const body = text("BODY");
  return { name: t.name, language: t.language, category: t.category, header: text("HEADER"), body, footer: text("FOOTER"), params: templateParamCount(body) };
}

// ───────── Media ─────────

/** Largest file the app streams from Meta (Meta's own caps: images 5 MB, audio / video 16 MB, documents 100 MB). */
export const WHATSAPP_MEDIA_PROXY_MAX_BYTES = 25 * 1024 * 1024;
/** Types the media route hands to the browser; anything else is refused. */
export const WHATSAPP_MEDIA_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp",
  "audio/aac", "audio/amr", "audio/mpeg", "audio/mp4", "audio/ogg",
  "video/mp4", "video/3gpp",
  "application/pdf", "text/plain", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
/** Hosts Meta serves media downloads from; the token is never sent anywhere else. */
const MEDIA_HOST = /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/i;

export type MediaFetch =
  | { ok: true; body: Buffer; mimeType: string; size: number }
  | { ok: false; status: 404 | 413 | 415 | 502; error: string };

const baseType = (t: string | null | undefined) => (t ?? "").split(";")[0]!.trim().toLowerCase();

/** Reads a response body up to `max` bytes; null when it is longer. */
async function readCapped(res: Response, max: number): Promise<Buffer | null> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Downloads one media file from Meta for the app's media route: GET /{media-id} (scoped to this number) for a
 * short-lived URL, then the file with the token. Refuses types not in WHATSAPP_MEDIA_TYPES and files over `maxBytes`.
 * The file is returned, never stored. Never throws.
 */
export async function fetchWhatsAppMedia(account: Pick<WhatsAppAccount, "phoneNumberId" | "tokenEnc">, mediaId: string, maxBytes = WHATSAPP_MEDIA_PROXY_MAX_BYTES): Promise<MediaFetch> {
  if (!/^[\w.-]{1,200}$/.test(mediaId)) return { ok: false, status: 404, error: "That file isn't available." };
  const token = decryptSecret(account.tokenEnc);
  try {
    const meta = await fetch(`${WHATSAPP_GRAPH}/${encodeURIComponent(mediaId)}?phone_number_id=${encodeURIComponent(account.phoneNumberId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const info = (await meta.json().catch(() => null)) as { url?: string; mime_type?: string; file_size?: number | string; error?: { message?: string; code?: number } } | null;
    if (!meta.ok || !info?.url) {
      // Media ids from webhooks last 7 days, uploaded ones 30.
      if (meta.status === 400 || meta.status === 404) return { ok: false, status: 404, error: "WhatsApp no longer has this file (media is kept for 7 to 30 days)." };
      return { ok: false, status: 502, error: (whatsappError(info?.error) ?? `WhatsApp answered ${meta.status}`).slice(0, 300) };
    }
    const mimeType = baseType(info.mime_type);
    if (!WHATSAPP_MEDIA_TYPES.has(mimeType)) return { ok: false, status: 415, error: "This kind of file can't be opened here." };
    const size = Number(info.file_size ?? 0);
    if (size > maxBytes) return { ok: false, status: 413, error: `The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB; open it in WhatsApp.` };
    let host: string;
    try {
      const u = new URL(info.url);
      if (u.protocol !== "https:") throw new Error("not https");
      host = u.hostname;
    } catch {
      return { ok: false, status: 502, error: "WhatsApp gave an unexpected download address." };
    }
    if (!MEDIA_HOST.test(host)) return { ok: false, status: 502, error: "WhatsApp gave an unexpected download address." };
    const file = await fetch(info.url, { headers: { Authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    if (!file.ok) return { ok: false, status: file.status === 404 ? 404 : 502, error: file.status === 404 ? "WhatsApp no longer has this file." : `WhatsApp answered ${file.status} for the file.` };
    const declared = Number(file.headers.get("content-length") ?? 0);
    if (declared > maxBytes) return { ok: false, status: 413, error: `The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB; open it in WhatsApp.` };
    const body = await readCapped(file, maxBytes);
    if (!body) return { ok: false, status: 413, error: `The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB; open it in WhatsApp.` };
    return { ok: true, body, mimeType, size: body.length };
  } catch (err) {
    const message = err instanceof Error ? (err.name === "TimeoutError" ? "WhatsApp didn't answer in time." : err.message) : String(err);
    return { ok: false, status: 502, error: message.slice(0, 300) };
  }
}

/** Uploads a file to Meta for this number (POST /{phone-number-id}/media); Meta keeps it 30 days. Never throws. */
export async function uploadWhatsAppMedia(
  account: Pick<WhatsAppAccount, "phoneNumberId" | "tokenEnc">,
  file: { buffer: Buffer; mimeType: string; filename: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", file.mimeType);
    form.append("file", new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }), file.filename);
    const res = await fetch(`${WHATSAPP_GRAPH}/${account.phoneNumberId}/media`, {
      method: "POST",
      headers: { Authorization: `Bearer ${decryptSecret(account.tokenEnc)}` },
      body: form,
      redirect: "manual",
      signal: AbortSignal.timeout(60_000),
    });
    const json = (await res.json().catch(() => null)) as { id?: string; error?: { message?: string; code?: number; error_data?: { details?: string } } } | null;
    if (!res.ok || !json?.id) return { ok: false, error: (whatsappError(json?.error) ?? `WhatsApp answered ${res.status}`).slice(0, 300) };
    return { ok: true, id: json.id };
  } catch (err) {
    const message = err instanceof Error ? (err.name === "TimeoutError" ? "WhatsApp didn't answer in time." : err.message) : String(err);
    return { ok: false, error: message.slice(0, 300) };
  }
}
