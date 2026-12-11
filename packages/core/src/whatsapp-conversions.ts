/**
 * Click-to-WhatsApp leads go to Meta through the same conversions outbox, as Conversions API for business messaging
 * events: action_source "business_messaging", messaging_channel "whatsapp", matched on the ad click id (ctwa_clid) and
 * the WhatsApp Business Account id. https://developers.facebook.com/docs/marketing-api/conversions-api/business-messaging
 * The dataset must be the one Meta links to the WhatsApp Business Account, and its token needs
 * whatsapp_business_manage_events.
 */
import type { ConversionPayload } from "@ashniva/connectors";
import { prisma, type Lead, type LeadStatus } from "@ashniva/db";
import { businessMessagingEvent } from "@ashniva/shared";

export interface CtwaMatch {
  ctwaClid: string;
  wabaId: string;
}

/** The click id and WhatsApp Business Account to send a click-to-WhatsApp lead with; null when either is missing. */
export async function ctwaConversion(lead: Pick<Lead, "workspaceId" | "ctwaClid">): Promise<CtwaMatch | null> {
  if (!lead.ctwaClid) return null;
  // The number the ad's chat came in on; with several numbers, each can belong to a different WhatsApp Business Account.
  const chat = await prisma.whatsAppConversation.findFirst({
    where: { workspaceId: lead.workspaceId, ctwaClid: lead.ctwaClid },
    orderBy: { createdAt: "asc" },
    select: { account: { select: { wabaId: true } } },
  });
  const account = chat?.account.wabaId ? chat.account : await prisma.whatsAppAccount.findFirst({ where: { workspaceId: lead.workspaceId, wabaId: { not: null } }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { wabaId: true } });
  return account?.wabaId ? { ctwaClid: lead.ctwaClid, wabaId: account.wabaId } : null;
}

/**
 * Turns a lead's CRM event into a business messaging one, in place. Returns false when Meta takes no business
 * messaging event for this stage (e.g. Contacted), so nothing is sent for it.
 */
export function applyBusinessMessaging(payload: ConversionPayload, match: CtwaMatch, stage: LeadStatus, mappedEvent: string, matchKeys: string[]): boolean {
  const event = businessMessagingEvent(stage, mappedEvent);
  if (!event) return false;
  payload.event_name = event;
  payload.action_source = "business_messaging";
  payload.messaging_channel = "whatsapp";
  payload.user_data = { ctwa_clid: match.ctwaClid, whatsapp_business_account_id: match.wabaId };
  // The CRM fields belong to lead events; a business messaging event carries the value only.
  const { value, currency } = payload.custom_data;
  payload.custom_data = value != null ? { value, currency } : {};
  matchKeys.length = 0;
  matchKeys.push("ctwa_clid");
  return true;
}
