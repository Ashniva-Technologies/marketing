/**
 * Cross-domain linker: the value a tracked link to one of a site's linked domains carries, so the page it opens
 * continues the same visitor and visit.
 *
 * The token is issued by the server (collect/config) for the visitor and visit the script sent, and signed with
 * HMAC-SHA256 under a key derived from TOKEN_ENCRYPTION_KEY, over propertyId|visitor|visit|issued-ms. A browser
 * cannot make one up (the site key is public; this key is not). Shape on the link:
 *
 *   _ash=<visitor>.<visit>.<issued ms>.<sig, 16 chars base64url>.<click ms>
 *
 * The click time is added by the script when the link is followed and is NOT signed. It is only ever used to
 * refuse more: a token is accepted while the signed issue time is under 30 minutes old AND the click time is
 * within two minutes of now and not before the token was issued. Editing the click time therefore cannot make a
 * token live longer than its signed 30 minutes; it only lets an honest link that was copied or bookmarked after
 * the click lapse sooner.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { SITE_LINKER_CLICK_TTL_MS, SITE_LINKER_TOKEN_TTL_MS } from "@ashniva/shared";
import { config } from "../config";

const SKEW_MS = 10_000;
const ID = /^[A-Za-z0-9_-]{8,40}$/;
const LINKER = /^([A-Za-z0-9_-]{8,40})\.([A-Za-z0-9_-]{8,40})\.(\d{13})\.([A-Za-z0-9_-]{16})\.(\d{13})$/;

let key: Buffer | null = null;
const secret = () => (key ??= createHmac("sha256", config().TOKEN_ENCRYPTION_KEY).update("site-linker:v1").digest());
const sign = (propertyId: string, visitorId: string, sessionId: string, issuedAt: number) =>
  createHmac("sha256", secret()).update(`${propertyId}|${visitorId}|${sessionId}|${issuedAt}`).digest("base64url").slice(0, 16);

/** A signed token for this visitor and visit, or null when the ids are not well formed. */
export function issueLinker(propertyId: string, visitorId: string, sessionId: string, now = Date.now()): string | null {
  if (!ID.test(visitorId) || !ID.test(sessionId)) return null;
  return `${visitorId}.${sessionId}.${now}.${sign(propertyId, visitorId, sessionId, now)}`;
}

/** The visitor and visit a decorated link continues, when it was signed for this site, is fresh, and was clicked just now. */
export function verifyLinker(propertyId: string, raw: string | null | undefined, now = Date.now()): { visitorId: string; sessionId: string } | null {
  const m = raw ? LINKER.exec(raw) : null;
  if (!m) return null;
  const [, visitorId, sessionId, issued, sig, clicked] = m as unknown as [string, string, string, string, string, string];
  const issuedAt = Number(issued);
  const clickedAt = Number(clicked);
  if (now - issuedAt > SITE_LINKER_TOKEN_TTL_MS || issuedAt - now > SKEW_MS) return null;
  if (now - clickedAt > SITE_LINKER_CLICK_TTL_MS || clickedAt - now > SKEW_MS || clickedAt < issuedAt - SKEW_MS) return null;
  const want = Buffer.from(sign(propertyId, visitorId, sessionId, issuedAt));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return { visitorId, sessionId };
}
