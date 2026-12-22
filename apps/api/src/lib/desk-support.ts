import { config } from "../config";
import { HttpError } from "./errors";
import { logger } from "./logger";

/**
 * The link to Ashniva Desk, the support team's ticket system.
 *
 * The `ask_…` key opens ticket creation for the whole product, so it stays on this server: the browser only
 * ever talks to our own /api/support routes, which call Desk from here.
 */

export const deskEnabled = () => Boolean(config().DESK_API_URL && config().DESK_SUPPORT_KEY);

/** Our ticket kinds → Desk's ticket types. */
export const DESK_TYPE: Record<string, string> = { BUG: "BUG", SUPPORT: "SUPPORT", FEATURE: "FEATURE", BILLING: "BILLING", OTHER: "OTHER" };

export interface DeskAttachment {
  filename: string;
  contentType: string;
  /** Base64, no data-URL prefix. */
  content: string;
}

export interface DeskRaiseInput {
  title: string;
  description: string;
  type: string;
  priority: string;
  context?: string;
  externalReference: string;
  externalUserId: string;
  requesterName: string;
  requesterEmail: string;
  metadata: Record<string, string>;
  attachments: DeskAttachment[];
}

export interface DeskRaised {
  ticketId: string;
  key: string;
  status: string;
  createdAt: string;
  duplicate: boolean;
}

export interface DeskStatus {
  ticketId: string;
  key: string;
  status: string;
  priority: string;
  title: string;
  externalReference: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  updates: Array<{ at: string; body: string }>;
}

const TIMEOUT_MS = 15_000;
export const DESK_TICKET_GONE = "DESK_TICKET_GONE";

async function deskFetch(path: string, init: { method: "GET" | "POST"; body?: unknown; idempotencyKey?: string }): Promise<unknown> {
  const { DESK_API_URL, DESK_SUPPORT_KEY } = config();
  if (!DESK_API_URL || !DESK_SUPPORT_KEY) throw new HttpError(503, "SUPPORT_OFF", "Support is not set up yet. Please try again later.");
  let res: Response;
  try {
    res = await fetch(`${DESK_API_URL}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${DESK_SUPPORT_KEY}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(502, "SUPPORT_UNREACHABLE", "We could not reach the support desk. Please try again in a minute.");
  }
  if (res.ok) return res.json();
  const text = await res.json().catch(() => null) as { message?: string | string[] } | null;
  const detail = Array.isArray(text?.message) ? text.message.join(", ") : text?.message;
  if (res.status === 400 || res.status === 422) throw new HttpError(422, "SUPPORT_REJECTED", detail ?? "The support desk did not accept this ticket.");
  // Desk's own words for a ticket it no longer has. Any other 404 (a wrong DESK_API_URL, say) must not read as that.
  if (res.status === 404) throw new HttpError(404, detail === "Ticket not found" ? DESK_TICKET_GONE : "NOT_FOUND", "Ticket not found.");
  if (res.status === 429) throw new HttpError(429, "SUPPORT_BUSY", "Too many tickets just now. Please wait a minute and try again.");
  // 401/403 mean our key is wrong or support is switched off or half set up in Desk: not something the user can fix,
  // so they get a plain sentence and the real reason goes to the log for whoever runs the app.
  logger.warn({ status: res.status, reason: detail }, "Ashniva Desk refused the support request");
  throw new HttpError(502, "SUPPORT_UNAVAILABLE", "Support is not available right now. Please try again later.");
}

export async function raiseDeskTicket(input: DeskRaiseInput, idempotencyKey: string): Promise<DeskRaised> {
  const { title, description, type, priority, context, externalReference, externalUserId, requesterName, requesterEmail, metadata, attachments } = input;
  return (await deskFetch("/support/tickets", {
    method: "POST",
    idempotencyKey,
    body: { title, description, type, priority, context, externalReference, externalUserId, requesterName, requesterEmail, metadata, ...(attachments.length ? { attachments } : {}) },
  })) as DeskRaised;
}

export async function readDeskTicket(deskTicketId: string): Promise<DeskStatus> {
  return (await deskFetch(`/support/tickets/${encodeURIComponent(deskTicketId)}`, { method: "GET" })) as DeskStatus;
}
