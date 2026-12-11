import { createDecipheriv, createECDH, createHmac, createPublicKey, verify } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_PAYLOAD_BYTES,
  b64url,
  encryptPayload,
  encryptPayloadDetailed,
  generateVapidKeys,
  isAllowedPushEndpoint,
  sendWebPush,
  validateVapidKeys,
  vapidAuthorization,
  vapidJwt,
  webPushTransport,
} from "./web-push";

// RFC 8291 Appendix A: the worked example of an encrypted push message.
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  ecdhSecret: "kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs",
  prkKey: "Snr3JMxaHVDXHWJn5wdC52WjpCtd2EIEGBykDcZW32k",
  ikm: "S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg",
  prk: "09_eUZGrsvxChDCGRCdkLiDXrReGOEVeSCdCcPBSJSc",
  cek: "oIhVW04MRdy2XN9CiKLxTg",
  nonce: "4h_95klXJ5E_qnoN",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

/** What a browser does with the body: RFC 8291 decryption with the UA's private key. */
function decryptAsBrowser(body: Buffer, uaPrivate: string, auth: string) {
  const salt = body.subarray(0, 16);
  const idlen = body[20]!;
  const asPublic = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(b64url.decode(uaPrivate));
  const uaPublic = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(asPublic);
  const h = (k: Buffer, d: Buffer) => createHmac("sha256", k).update(d).digest();
  const ikm = h(h(b64url.decode(auth), secret), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const prk = h(salt, ikm);
  const cek = h(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = h(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const record = Buffer.concat([d.update(ciphertext.subarray(0, ciphertext.length - 16)), d.final()]);
  let end = record.length - 1;
  while (end >= 0 && record[end] === 0) end--;
  expect(record[end]).toBe(2);
  return record.subarray(0, end).toString("utf8");
}

describe("RFC 8291 encryption", () => {
  it("matches every intermediate value and the final message of Appendix A", () => {
    const d = encryptPayloadDetailed(Buffer.from(RFC.plaintext), { p256dh: RFC.uaPublic, auth: RFC.auth }, { asPrivateKey: RFC.asPrivate, salt: b64url.decode(RFC.salt) });
    expect(b64url.encode(d.asPublicKey)).toBe(RFC.asPublic);
    expect(b64url.encode(d.ecdhSecret)).toBe(RFC.ecdhSecret);
    expect(b64url.encode(d.prkKey)).toBe(RFC.prkKey);
    expect(b64url.encode(d.ikm)).toBe(RFC.ikm);
    expect(b64url.encode(d.prk)).toBe(RFC.prk);
    expect(b64url.encode(d.cek)).toBe(RFC.cek);
    expect(b64url.encode(d.nonce)).toBe(RFC.nonce);
    expect(b64url.encode(d.body)).toBe(RFC.body);
  });

  it("the RFC's message decrypts with the user agent's key", () => {
    expect(decryptAsBrowser(b64url.decode(RFC.body), RFC.uaPrivate, RFC.auth)).toBe(RFC.plaintext);
  });

  it("random keys and salt round-trip, with padding", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = b64url.encode(Buffer.from("0123456789abcdef"));
    const body = encryptPayload("héllo 👋", { p256dh: b64url.encode(ua.getPublicKey()), auth }, { padding: 7 });
    expect(body.readUInt32BE(16)).toBe(4096);
    expect(body[20]).toBe(65);
    expect(decryptAsBrowser(body, b64url.encode(ua.getPrivateKey()), auth)).toBe("héllo 👋");
    // Two sends never share a salt or server key.
    const again = encryptPayload("héllo 👋", { p256dh: b64url.encode(ua.getPublicKey()), auth });
    expect(again.subarray(0, 16).equals(body.subarray(0, 16))).toBe(false);
  });

  it("refuses bad keys and oversized payloads", () => {
    expect(() => encryptPayload("x", { p256dh: "abc", auth: RFC.auth })).toThrow(/p256dh/);
    expect(() => encryptPayload("x", { p256dh: RFC.uaPublic, auth: "abc" })).toThrow(/auth/);
    expect(() => encryptPayload("x".repeat(MAX_PAYLOAD_BYTES + 1), { p256dh: RFC.uaPublic, auth: RFC.auth })).toThrow(/too large/);
    expect(encryptPayload("x".repeat(MAX_PAYLOAD_BYTES), { p256dh: RFC.uaPublic, auth: RFC.auth }).length).toBe(4096);
  });
});

describe("VAPID (RFC 8292)", () => {
  const keys = { ...generateVapidKeys(), subject: "mailto:ops@example.test" };

  it("generates a valid P-256 pair", () => {
    expect(b64url.decode(keys.publicKey)).toHaveLength(65);
    expect(b64url.decode(keys.privateKey)).toHaveLength(32);
    expect(validateVapidKeys(keys.publicKey, keys.privateKey)).toBeNull();
    expect(validateVapidKeys(keys.publicKey, generateVapidKeys().privateKey)).toMatch(/does not belong/);
    expect(validateVapidKeys("abc", keys.privateKey)).toMatch(/PUBLIC/);
  });

  it("signs an ES256 JWT that verifies with the public key", () => {
    const jwt = vapidJwt("https://fcm.googleapis.com", keys, 1_900_000_000);
    const [h, c, s] = jwt.split(".");
    expect(JSON.parse(b64url.decode(h!).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(b64url.decode(c!).toString())).toEqual({ aud: "https://fcm.googleapis.com", exp: 1_900_000_000, sub: "mailto:ops@example.test" });
    const sig = b64url.decode(s!);
    expect(sig).toHaveLength(64);
    const pub = b64url.decode(keys.publicKey);
    const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64url.encode(pub.subarray(1, 33)), y: b64url.encode(pub.subarray(33)) }, format: "jwk" });
    expect(verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding: "ieee-p1363" }, sig)).toBe(true);
  });

  it("verifies the RFC 8291 server key pair too", () => {
    expect(validateVapidKeys(RFC.asPublic, RFC.asPrivate)).toBeNull();
  });

  it("builds the vapid Authorization header for the endpoint's origin", () => {
    const header = vapidAuthorization("https://updates.push.services.mozilla.com/wpush/v2/abc?x=1", keys);
    expect(header).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
    const claims = JSON.parse(b64url.decode(header.split(".")[1]!).toString());
    expect(claims.aud).toBe("https://updates.push.services.mozilla.com");
    expect(claims.exp - Date.now() / 1000).toBeLessThanOrEqual(24 * 3600);
    expect(header.endsWith(`k=${keys.publicKey}`)).toBe(true);
  });
});

describe("sending", () => {
  const original = webPushTransport.fetch;
  afterEach(() => {
    webPushTransport.fetch = original;
  });
  const keys = { ...generateVapidKeys(), subject: "mailto:ops@example.test" };
  const target = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: RFC.uaPublic, auth: RFC.auth };

  it("only posts to known push services over https", () => {
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(isAllowedPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=x")).toBe(true);
    expect(isAllowedPushEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(isAllowedPushEndpoint("https://169.254.169.254/latest")).toBe(false);
    expect(isAllowedPushEndpoint("https://evil.example/fcm.googleapis.com")).toBe(false);
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com.evil.example/x")).toBe(false);
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
    expect(isAllowedPushEndpoint("https://push.example.test/x", "push.example.test")).toBe(true);
  });

  it("sends an encrypted body with the right headers", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    webPushTransport.fetch = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(null, { status: 201 });
    }) as typeof fetch;
    const r = await sendWebPush(target, JSON.stringify({ title: "Hi" }), keys, { ttl: 60, urgency: "high", topic: "lead-1" });
    expect(r).toEqual({ ok: true, status: 201, gone: false });
    const headers = seen!.init.headers as Record<string, string>;
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers.TTL).toBe("60");
    expect(headers.Urgency).toBe("high");
    expect(headers.Topic).toBe("lead-1");
    expect(headers.Authorization).toMatch(/^vapid t=/);
    expect(seen!.init.redirect).toBe("manual");
  });

  it("marks 404 and 410 as gone, other errors as retryable", async () => {
    webPushTransport.fetch = (async () => new Response("expired", { status: 410 })) as unknown as typeof fetch;
    expect((await sendWebPush(target, "x", keys)).gone).toBe(true);
    webPushTransport.fetch = (async () => new Response("busy", { status: 503 })) as unknown as typeof fetch;
    const r = await sendWebPush(target, "x", keys);
    expect(r.ok).toBe(false);
    expect(r.gone).toBe(false);
    expect(r.error).toContain("503");
  });

  it("never calls an endpoint outside the allow-list", async () => {
    let called = false;
    webPushTransport.fetch = (async () => {
      called = true;
      return new Response(null, { status: 201 });
    }) as unknown as typeof fetch;
    const r = await sendWebPush({ ...target, endpoint: "https://127.0.0.1/x" }, "x", keys);
    expect(called).toBe(false);
    expect(r.gone).toBe(true);
  });
});
