/**
 * Web Push without a third-party library, using node:crypto only:
 *  - VAPID (RFC 8292): an ES256 JWT that identifies this server to the push service.
 *  - Message encryption (RFC 8291) with the aes128gcm content coding (RFC 8188).
 * The browser hands us its subscription (endpoint + p256dh public key + auth secret);
 * only that browser can decrypt what we send, and the push service only sees ciphertext.
 */
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";

export const b64url = {
  encode: (buf: Uint8Array) => Buffer.from(buf).toString("base64url"),
  /** Accepts base64url or standard base64, with or without padding. */
  decode: (s: string) => Buffer.from(s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), "base64url"),
};

export interface VapidKeys {
  /** Uncompressed P-256 public key (65 bytes), base64url. Browsers get it as applicationServerKey. */
  publicKey: string;
  /** P-256 private scalar (32 bytes), base64url. Server only. */
  privateKey: string;
  /** mailto: or https: contact for the push service operator. */
  subject: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** A new VAPID key pair (run once and keep both in the environment). */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: b64url.encode(ecdh.getPublicKey()), privateKey: b64url.encode(pad32(ecdh.getPrivateKey())) };
}

function pad32(buf: Buffer) {
  return buf.length >= 32 ? buf : Buffer.concat([Buffer.alloc(32 - buf.length), buf]);
}

/** Checks the pair is a usable P-256 key pair whose private key matches the public one. */
export function validateVapidKeys(publicKey: string, privateKey: string): string | null {
  const pub = b64url.decode(publicKey);
  // A key printed without its leading zero byte (1 in 256) is still fine.
  const priv = pad32(b64url.decode(privateKey));
  if (pub.length !== 65 || pub[0] !== 0x04) return "VAPID_PUBLIC_KEY must be an uncompressed P-256 public key (65 bytes, base64url).";
  if (priv.length !== 32) return "VAPID_PRIVATE_KEY must be a 32-byte P-256 private key (base64url).";
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(priv);
    if (!ecdh.getPublicKey().equals(pub)) return "VAPID_PRIVATE_KEY does not belong to VAPID_PUBLIC_KEY.";
  } catch {
    return "VAPID_PRIVATE_KEY is not a valid P-256 private key.";
  }
  return null;
}

// ───────── VAPID (RFC 8292) ─────────

/** The signed JWT for one push service origin. `exp` must be at most 24 hours ahead. */
export function vapidJwt(audience: string, keys: Pick<VapidKeys, "publicKey" | "privateKey" | "subject">, exp = Math.floor(Date.now() / 1000) + 12 * 3600): string {
  const pub = b64url.decode(keys.publicKey);
  const key = createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: b64url.encode(pad32(b64url.decode(keys.privateKey))), x: b64url.encode(pub.subarray(1, 33)), y: b64url.encode(pub.subarray(33, 65)) },
    format: "jwk",
  });
  const header = b64url.encode(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url.encode(Buffer.from(JSON.stringify({ aud: audience, exp, sub: keys.subject })));
  const input = `${header}.${claims}`;
  // JOSE wants the raw r||s signature (64 bytes), not DER.
  const signature = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return `${input}.${b64url.encode(signature)}`;
}

/** The Authorization header value for a push to `endpoint` (vapid scheme, RFC 8292 section 3). */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, exp?: number): string {
  const audience = new URL(endpoint).origin;
  return `vapid t=${vapidJwt(audience, keys, exp)}, k=${keys.publicKey}`;
}

// ───────── Message encryption (RFC 8291 + RFC 8188 aes128gcm) ─────────

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
/** HKDF-Expand for one block (every output here is ≤ 32 bytes). */
const expand = (prk: Buffer, info: Buffer, length: number) => hmac(prk, Buffer.concat([info, Buffer.from([1])])).subarray(0, length);

export const RECORD_SIZE = 4096;
/** Largest payload that fits one record: record size − delimiter (1) − GCM tag (16) − header (86). Push services accept 4 KB bodies. */
export const MAX_PAYLOAD_BYTES = RECORD_SIZE - 1 - 16 - 86;

export interface EncryptOptions {
  /** For test vectors only: fixed server key pair (private key, base64url) and salt. */
  asPrivateKey?: string;
  salt?: Buffer;
  /** Zero bytes of padding after the delimiter (hides the payload length). */
  padding?: number;
}

export interface EncryptDetail {
  body: Buffer;
  ecdhSecret: Buffer;
  prkKey: Buffer;
  ikm: Buffer;
  prk: Buffer;
  cek: Buffer;
  nonce: Buffer;
  asPublicKey: Buffer;
}

/** Encrypts `plaintext` for one subscription and returns the full request body plus the derived values (for tests). */
export function encryptPayloadDetailed(plaintext: Buffer, target: Pick<PushTarget, "p256dh" | "auth">, opts: EncryptOptions = {}): EncryptDetail {
  const uaPublic = b64url.decode(target.p256dh);
  const authSecret = b64url.decode(target.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) throw new Error("Invalid subscription key (p256dh).");
  if (authSecret.length !== 16) throw new Error("Invalid subscription auth secret.");
  const padding = opts.padding ?? 0;
  if (plaintext.length + padding > MAX_PAYLOAD_BYTES) throw new Error(`Push payload is too large (${plaintext.length} bytes, max ${MAX_PAYLOAD_BYTES}).`);

  const ecdh = createECDH("prime256v1");
  if (opts.asPrivateKey) ecdh.setPrivateKey(b64url.decode(opts.asPrivateKey));
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const salt = opts.salt ?? randomBytes(16);
  if (salt.length !== 16) throw new Error("Salt must be 16 bytes.");

  const ecdhSecret = ecdh.computeSecret(uaPublic);
  // RFC 8291 section 3.4: combine the ECDH secret with the auth secret.
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const prkKey = hmac(authSecret, ecdhSecret);
  const ikm = expand(prkKey, keyInfo, 32);
  // RFC 8188 section 2.2/2.3: content encryption key and nonce from the salt.
  const prk = hmac(salt, ikm);
  const cek = expand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = expand(prk, Buffer.from("Content-Encoding: nonce\0"), 12);

  // One record, so it is the last one: delimiter 0x02, then any padding zeros.
  const record = Buffer.concat([plaintext, Buffer.from([2]), Buffer.alloc(padding)]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return { body: Buffer.concat([header, asPublic, encrypted]), ecdhSecret, prkKey, ikm, prk, cek, nonce, asPublicKey: asPublic };
}

export function encryptPayload(plaintext: Buffer | string, target: Pick<PushTarget, "p256dh" | "auth">, opts?: EncryptOptions): Buffer {
  return encryptPayloadDetailed(Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext, "utf8"), target, opts).body;
}

// ───────── Sending ─────────

/**
 * Push services browsers use. We only ever POST to these, so a made-up "subscription"
 * can't make the server call an internal address (SSRF). WEB_PUSH_EXTRA_HOSTS adds more (comma-separated).
 */
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
const PUSH_HOST_SUFFIXES = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

export function isAllowedPushEndpoint(endpoint: string, extraHosts = process.env.WEB_PUSH_EXTRA_HOSTS ?? ""): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const host = url.hostname.toLowerCase();
  const extra = extraHosts
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return PUSH_HOSTS.includes(host) || extra.includes(host) || PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s));
}

export interface PushSendResult {
  ok: boolean;
  status: number;
  /** The subscription no longer exists (404/410) and should be deleted. */
  gone: boolean;
  error?: string;
}

export interface SendOptions {
  /** Seconds the push service keeps the message for an offline device. */
  ttl?: number;
  urgency?: "very-low" | "low" | "normal" | "high";
  /** Replaces an undelivered message with the same topic (≤ 32 base64url chars). */
  topic?: string;
}

/** Swapped in tests to capture requests instead of sending them. */
export const webPushTransport: { fetch: typeof fetch } = { fetch: (...args) => fetch(...args) };

export async function sendWebPush(target: PushTarget, payload: string, vapid: VapidKeys, opts: SendOptions = {}): Promise<PushSendResult> {
  if (!isAllowedPushEndpoint(target.endpoint)) return { ok: false, status: 0, gone: true, error: "Not a known push service." };
  let body: Buffer;
  try {
    body = encryptPayload(payload, target);
  } catch (err) {
    return { ok: false, status: 0, gone: true, error: (err as Error).message };
  }
  const headers: Record<string, string> = {
    Authorization: vapidAuthorization(target.endpoint, vapid),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(Math.max(0, Math.round(opts.ttl ?? 24 * 3600))),
    Urgency: opts.urgency ?? "normal",
  };
  if (opts.topic && /^[A-Za-z0-9_-]{1,32}$/.test(opts.topic)) headers.Topic = opts.topic;
  try {
    const res = await webPushTransport.fetch(target.endpoint, { method: "POST", headers, body: new Uint8Array(body), redirect: "manual", signal: AbortSignal.timeout(10_000) });
    if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status, gone: false };
    const text = (await res.text().catch(() => "")).slice(0, 200);
    return { ok: false, status: res.status, gone: res.status === 404 || res.status === 410, error: `Push service answered ${res.status}${text ? `: ${text}` : ""}` };
  } catch (err) {
    return { ok: false, status: 0, gone: false, error: (err as Error).message };
  }
}
