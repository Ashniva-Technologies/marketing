/**
 * Telephony providers for call tracking, behind one adapter: what their webhooks say, whether a webhook is genuine,
 * and their recordings.
 *
 * Twilio (https://www.twilio.com/docs/usage/webhooks/webhooks-security, https://www.twilio.com/docs/voice/twiml#request-parameters,
 * https://www.twilio.com/docs/voice/api/recording):
 *  - Every webhook carries X-Twilio-Signature: base64 HMAC-SHA1, keyed with the auth token, of the full URL followed by
 *    each POST parameter (sorted by name) written as name + value.
 *  - Form fields: CallSid, From, To, CallStatus, Direction, CallDuration; <Dial action> adds DialCallStatus,
 *    DialCallDuration and RecordingUrl; the recording callback sends RecordingSid, RecordingUrl, RecordingStatus.
 *  - Recording media: GET <RecordingUrl>.mp3 with HTTP Basic auth.
 *
 * Exotel (https://developer.exotel.com/docs/voice-v1/api-reference/status-callback,
 * https://developer.exotel.com/docs/app-bazaar/passthru-applet-guide, https://developer.exotel.com/docs/voice-v1/api-reference/call-details,
 * https://developer.exotel.com/docs/references/authentication):
 *  - Webhooks are not signed. They are taken on a secret address, optionally only from listed IPs, and every call is
 *    confirmed (and its details read) with the Call Details API: GET https://<host>/v1/Accounts/<sid>/Calls/<CallSid>.json,
 *    HTTP Basic auth with the API key and token. A call Exotel doesn't know is refused.
 *  - StatusCallback: CallSid, Status (completed, failed, busy, no-answer), RecordingUrl, DateUpdated, StartTime,
 *    ConversationDuration, From, To, Direction, Legs. Passthru: CallSid, CallFrom, CallTo, Direction, CurrentTime
 *    (and, after a Connect applet, DialCallStatus, DialCallDuration, RecordingUrl).
 *  - Times are wall-clock IST ("2026-12-09 10:30:00").
 *  - Recordings are private since Oct 2024: fetched with the same Basic auth.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CallProviderKind, CallStatus } from "@ashniva/shared";

export interface TelephonyCreds {
  provider: CallProviderKind;
  accountSid: string;
  apiKey: string | null;
  secret: string;
  apiHost: string | null;
}

/** One webhook, read the same way for every provider. Fields a webhook doesn't carry are undefined. */
export interface CallEvent {
  externalId: string;
  from?: string | null;
  to?: string | null;
  /** Exotel's ExoPhone id: may be the tracking number when To is the business's own phone */
  exophone?: string | null;
  outbound: boolean;
  status?: CallStatus;
  /** "dial": the outcome of the leg to the business (says more than the caller's own leg) */
  statusFrom?: "dial" | "call";
  durationSec?: number;
  startedAt?: Date | null;
  recordingUrl?: string | null;
}

const str = (v: unknown, max = 200): string | null => {
  if (Array.isArray(v)) v = v[0];
  if (typeof v === "number") return String(v);
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
};
const int = (v: unknown): number | undefined => {
  const s = str(v, 20);
  if (s === null) return undefined;
  const n = Math.round(Number(s));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 86_400) : undefined;
};

/** "2026-12-09 10:30:00" (a wall-clock time with no zone) */
const NAIVE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/;
export function parseProviderTime(v: unknown, naiveOffset: string | null, now = new Date()): Date | null {
  const s = str(v, 60);
  if (!s) return null;
  const naive = NAIVE.exec(s);
  const t = Date.parse(naive && naiveOffset ? `${naive[1]}T${naive[2]}${naiveOffset}` : s);
  if (Number.isNaN(t)) return null;
  // A clock running ahead is read as "now".
  return t > now.getTime() + 300_000 ? now : new Date(t);
}

const dialStatus = (s: string | null): CallStatus | undefined => {
  switch ((s ?? "").toLowerCase()) {
    case "completed":
    case "answered":
      return "answered";
    case "busy":
      return "busy";
    case "no-answer":
    case "canceled":
    case "cancelled":
      return "missed";
    case "failed":
      return "failed";
    default:
      return undefined;
  }
};

// ───────── Twilio ─────────

export function readTwilioEvent(body: Record<string, unknown>): CallEvent | null {
  const externalId = str(body.CallSid, 80);
  if (!externalId) return null;
  const direction = (str(body.Direction, 30) ?? "inbound").toLowerCase();
  const dial = dialStatus(str(body.DialCallStatus, 30));
  const callStatus = (str(body.CallStatus, 30) ?? "").toLowerCase();
  let status: CallStatus | undefined = dial;
  if (!status) {
    if (["queued", "initiated", "ringing"].includes(callStatus)) status = "ringing";
    else if (callStatus === "in-progress") status = "answered";
    else status = dialStatus(callStatus);
  }
  const rec = str(body.RecordingUrl, 500);
  const recStatus = (str(body.RecordingStatus, 20) ?? "completed").toLowerCase();
  return {
    externalId,
    from: str(body.From, 40),
    to: str(body.To, 40),
    outbound: direction.startsWith("outbound"),
    status,
    statusFrom: dial ? "dial" : "call",
    durationSec: int(body.DialCallDuration) ?? int(body.CallDuration),
    startedAt: parseProviderTime(body.Timestamp, null),
    recordingUrl: rec && recStatus === "completed" ? rec : undefined,
  };
}

/** Twilio's signature: base64(HMAC-SHA1(authToken, url + sorted(name + value)...)). */
export function twilioSignature(authToken: string, url: string, params: Record<string, unknown>): string {
  let data = url;
  for (const k of Object.keys(params).sort()) {
    const v = params[k];
    for (const one of Array.isArray(v) ? v : [v]) data += k + (one == null ? "" : String(one));
  }
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf8")).digest("base64");
}

/** True when the header matches the signature of any of the URLs the request may have been sent to. */
export function verifyTwilioSignature(authToken: string, header: string | undefined, urls: string[], params: Record<string, unknown>): boolean {
  if (!header) return false;
  const got = Buffer.from(header);
  return urls.some((url) => {
    const want = Buffer.from(twilioSignature(authToken, url, params));
    return want.length === got.length && timingSafeEqual(want, got);
  });
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** TwiML that puts the caller through to the business, recording the conversation, with the outcome posted back to us. */
export function twilioForwardTwiml(opts: { forwardTo: string | null; record: boolean; actionUrl: string }): string {
  if (!opts.forwardTo) return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Sorry, this number is not taking calls right now.</Say><Hangup/></Response>`;
  const record = opts.record ? ` record="record-from-answer-dual" recordingStatusCallback="${xml(opts.actionUrl)}" recordingStatusCallbackEvent="completed"` : "";
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial action="${xml(opts.actionUrl)}" method="POST" timeout="30"${record}><Number>${xml(opts.forwardTo)}</Number></Dial></Response>`;
}

// ───────── Exotel ─────────

function flat(body: unknown, into: Record<string, unknown> = {}, depth = 0): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body) || depth > 2) return into;
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (v && typeof v === "object" && !Array.isArray(v)) flat(v, into, depth + 1);
    else if (!(k.toLowerCase() in into) && v !== null && v !== undefined && v !== "") into[k.toLowerCase()] = v;
  }
  return into;
}

export function readExotelEvent(body: unknown): CallEvent | null {
  const m = flat(body);
  const externalId = str(m.callsid ?? m.sid, 80);
  if (!externalId) return null;
  const direction = (str(m.direction, 30) ?? "inbound").toLowerCase();
  const dial = dialStatus(str(m.dialcallstatus, 30));
  let status: CallStatus | undefined = dial ?? dialStatus(str(m.status, 30));
  if (!status) {
    const type = (str(m.calltype, 30) ?? "").toLowerCase();
    if (type === "completed") status = "answered";
    else if (/^(call-attempt|client-hangup|incomplete|voicemail)$/.test(type)) status = "missed";
  }
  const legs = (body as { Legs?: { OnCallDuration?: unknown }[] } | null)?.Legs;
  const legDuration = Array.isArray(legs) ? Math.max(0, ...legs.slice(1).map((l) => int(l?.OnCallDuration) ?? 0)) : undefined;
  return {
    externalId,
    from: str(m.from ?? m.callfrom, 40),
    to: str(m.to ?? m.callto, 40),
    exophone: str(m.phonenumbersid ?? m.callto, 40),
    outbound: direction.startsWith("outbound"),
    status,
    statusFrom: dial ? "dial" : "call",
    durationSec: int(m.conversationduration) ?? int(m.dialcallduration) ?? (legDuration || undefined),
    startedAt: parseProviderTime(m.starttime ?? m.datecreated ?? m.currenttime, "+05:30"),
    recordingUrl: str(m.recordingurl, 500) ?? undefined,
  };
}

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

export type ExotelCheck = { found: true; event: CallEvent } | { found: false } | { found: null; error: string };

/** Exotel's own record of a call: confirms a webhook (Exotel doesn't sign them) and is trusted over it. */
export async function exotelCallDetails(creds: TelephonyCreds, callSid: string): Promise<ExotelCheck> {
  const host = creds.apiHost || "api.exotel.com";
  const url = `https://${host}/v1/Accounts/${encodeURIComponent(creds.accountSid)}/Calls/${encodeURIComponent(callSid)}.json?details=true`;
  try {
    const res = await fetch(url, { headers: { authorization: basic(creds.apiKey ?? "", creds.secret), accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return { found: false };
    if (!res.ok) return { found: null, error: `Exotel's Call Details API answered ${res.status}.` };
    const body = (await res.json().catch(() => null)) as { Call?: Record<string, unknown> } | null;
    const call = body?.Call;
    if (!call || str(call.Sid, 80) !== callSid) return { found: false };
    const event = readExotelEvent({ ...call, CallSid: callSid });
    if (!event) return { found: false };
    // An incoming call is "completed" once Exotel's own flow picked it up: the second leg (to the business) says
    // whether anyone answered. Its own Duration counts menus and ringing; ConversationDuration is the talk time.
    const details = (call.Details ?? {}) as Record<string, unknown>;
    const leg2 = dialStatus(str(details.Leg2Status, 30));
    if (leg2) Object.assign(event, { status: leg2, statusFrom: "dial" as const });
    const talk = int(details.ConversationDuration);
    event.durationSec = talk ?? event.durationSec;
    return { found: true, event };
  } catch (err) {
    return { found: null, error: `Exotel's Call Details API could not be reached (${(err as Error).name}).` };
  }
}

/** Checks the credentials with a harmless read. */
export async function checkTelephonyCreds(creds: TelephonyCreds): Promise<{ ok: true } | { ok: false; message: string }> {
  const url =
    creds.provider === "twilio"
      ? `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(creds.accountSid)}.json`
      : `https://${creds.apiHost || "api.exotel.com"}/v1/Accounts/${encodeURIComponent(creds.accountSid)}/Calls.json?PageSize=1`;
  const auth = creds.provider === "twilio" ? basic(creds.accountSid, creds.secret) : basic(creds.apiKey ?? "", creds.secret);
  try {
    const res = await fetch(url, { headers: { authorization: auth, accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 403) return { ok: false, message: `${creds.provider === "twilio" ? "Twilio" : "Exotel"} rejected these credentials.` };
    return { ok: false, message: `${creds.provider === "twilio" ? "Twilio" : "Exotel"} answered ${res.status}. Check the account SID${creds.provider === "exotel" ? " and region" : ""}.` };
  } catch {
    return { ok: false, message: "The provider could not be reached. Try again." };
  }
}

// ───────── Recordings ─────────

const TWILIO_HOSTS = /^api\.twilio\.com$/i;
const EXOTEL_HOSTS = /(^|\.)exotel\.(com|in)$/i;
const S3_HOSTS = /(^|\.)amazonaws\.com$/i;

/**
 * Where a recording may be fetched from, and whether our credentials go with it. Only the provider's own hosts (and
 * Amazon S3, where Exotel keeps recordings) over https: a recording address can never point the server elsewhere.
 */
export function recordingRequest(creds: TelephonyCreds, recordingUrl: string): { url: string; authorization: string | null } | null {
  let u: URL;
  try {
    u = new URL(recordingUrl);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (creds.provider === "twilio") {
    if (!TWILIO_HOSTS.test(u.hostname) || !u.pathname.includes(`/Accounts/${creds.accountSid}/`)) return null;
    if (!/\.(mp3|wav)$/i.test(u.pathname)) u.pathname += ".mp3";
    return { url: u.toString(), authorization: basic(creds.accountSid, creds.secret) };
  }
  if (EXOTEL_HOSTS.test(u.hostname)) return { url: u.toString(), authorization: basic(creds.apiKey ?? "", creds.secret) };
  if (S3_HOSTS.test(u.hostname)) return { url: u.toString(), authorization: null };
  return null;
}

/** Fetches a recording (a byte range of it when asked). Throws when the address isn't one of the provider's. */
export async function fetchRecording(creds: TelephonyCreds, recordingUrl: string, range?: string | null): Promise<Response> {
  const req = recordingRequest(creds, recordingUrl);
  if (!req) throw new Error("That recording address is not one of the provider's.");
  const headers: Record<string, string> = { accept: "audio/*" };
  if (req.authorization) headers.authorization = req.authorization;
  if (range && /^bytes=\d*-\d*$/.test(range)) headers.range = range;
  return fetch(req.url, { headers, redirect: "follow", signal: AbortSignal.timeout(60_000) });
}

// ───────── Webhook source IPs (Exotel) ─────────

const ipv4 = (s: string) => {
  const p = s.split(".");
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null;
  return p.reduce((a, x) => a * 256 + Number(x), 0);
};

/** Whether an IP is in a comma-separated list of IPs and IPv4 CIDR ranges. An empty list allows any. */
export function ipAllowed(ip: string | null | undefined, list: string | null | undefined): boolean {
  const entries = (list ?? "").split(/[\s,]+/).filter(Boolean);
  if (!entries.length) return true;
  const addr = (ip ?? "").replace(/^::ffff:/i, "");
  const n = ipv4(addr);
  return entries.some((e) => {
    const [base, bits] = e.split("/");
    if (bits === undefined) return base!.toLowerCase() === addr.toLowerCase();
    const b = ipv4(base!);
    const m = Number(bits);
    if (b === null || n === null || !(m >= 0 && m <= 32)) return false;
    const size = 2 ** (32 - m);
    return Math.floor(n / size) === Math.floor(b / size);
  });
}
