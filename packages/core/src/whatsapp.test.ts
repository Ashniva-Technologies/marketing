import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { ConversionPayload } from "@ashniva/connectors";
import { messageAttachment, messageText, verifyWhatsAppSignature } from "./whatsapp";
import { applyBusinessMessaging } from "./whatsapp-conversions";

describe("X-Hub-Signature-256", () => {
  const secret = "0123456789abcdef0123456789abcdef";
  const body = Buffer.from('{"object":"whatsapp_business_account","entry":[]}');
  const sign = (b: Buffer | string, s = secret) => `sha256=${createHmac("sha256", s).update(b).digest("hex")}`;

  it("accepts the app secret's HMAC of the exact body", () => {
    expect(verifyWhatsAppSignature(body, sign(body), secret)).toBe(true);
    expect(verifyWhatsAppSignature(body, sign(body).toUpperCase().replace("SHA256=", "sha256="), secret)).toBe(true);
  });

  it("refuses a missing, malformed or wrong signature, or a changed body", () => {
    expect(verifyWhatsAppSignature(body, undefined, secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, "sha1=abc", secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, "sha256=zz", secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, sign(body, "another-secret"), secret)).toBe(false);
    expect(verifyWhatsAppSignature(Buffer.from(`${body.toString()} `), sign(body), secret)).toBe(false);
  });
});

describe("message text", () => {
  it("reads text, button replies, captions and locations", () => {
    expect(messageText({ type: "text", text: { body: "Price?" } })).toBe("Price?");
    expect(messageText({ type: "interactive", interactive: { button_reply: { title: "Call me" } } })).toBe("Call me");
    expect(messageText({ type: "image", image: { caption: "My plot" } })).toBe("My plot");
    expect(messageText({ type: "location", location: { name: "Office", address: "MG Road" } })).toBe("Office, MG Road");
    expect(messageText({ type: "sticker" })).toBe("[sticker]");
    expect(messageText({ type: "audio", audio: { id: "1", voice: true } })).toBe("Voice message");
    expect(messageText({ type: "image", image: { id: "1" } })).toBe("Photo");
    expect(messageText({ type: "contacts", contacts: [{ name: { first_name: "Ravi" } }] })).toBe("Contact: Ravi");
  });
});

describe("message attachments", () => {
  it("keeps media metadata only, and drops what doesn't match the type", () => {
    expect(messageAttachment({ type: "document", document: { id: "55", mime_type: "application/pdf", filename: "a.pdf", sha256: "x" } })).toEqual({
      kind: "media",
      mediaId: "55",
      mimeType: "application/pdf",
      size: null,
      filename: "a.pdf",
      caption: null,
    });
    expect(messageAttachment({ type: "text", image: { id: "55" } })).toBeNull();
    expect(messageAttachment({ type: "image", image: {} })).toBeNull();
    expect(messageAttachment({ type: "sticker", sticker: { id: "9", animated: true, mime_type: "image/webp" } })).toMatchObject({ kind: "media", animated: true });
  });

  it("reads locations, contacts, buttons and list replies", () => {
    expect(messageAttachment({ type: "location", location: { latitude: 1.5, longitude: 2, url: "https://maps.example/x" } })).toEqual({ kind: "location", latitude: 1.5, longitude: 2, name: null, address: null, url: "https://maps.example/x" });
    expect(messageAttachment({ type: "button", button: { text: "Yes", payload: "YES" } })).toEqual({ kind: "button", text: "Yes", payload: "YES" });
    expect(messageAttachment({ type: "interactive", interactive: { button_reply: { id: "b1", title: "Call me" } } })).toEqual({ kind: "interactive", type: "button_reply", id: "b1", title: "Call me", description: null });
    const many = Array.from({ length: 15 }, (_, i) => ({ name: { formatted_name: `P${i}` }, phones: [{ wa_id: `91${i}` }] }));
    const c = messageAttachment({ type: "contacts", contacts: many });
    expect(c?.kind === "contacts" && c.contacts).toHaveLength(10);
    expect(c?.kind === "contacts" && c.contacts[0]).toEqual({ name: "P0", phones: ["910"], emails: [], org: null });
  });
});

describe("business messaging events", () => {
  const base = (): ConversionPayload => ({
    event_name: "Lead",
    event_time: 1_700_000_000,
    event_id: "lead1-NEW",
    action_source: "system_generated",
    user_data: { em: ["hash"], ph: ["hash2"] },
    custom_data: { event_source: "crm", lead_event_source: "Ashniva Ads", value: 500, currency: "INR" },
  });

  it("matches on the click id and the WhatsApp Business Account only", () => {
    const p = base();
    const keys = ["email", "phone"];
    expect(applyBusinessMessaging(p, { ctwaClid: "ARAkLkA8", wabaId: "1029384756" }, "NEW", "Lead", keys)).toBe(true);
    expect(p).toMatchObject({
      event_name: "LeadSubmitted",
      action_source: "business_messaging",
      messaging_channel: "whatsapp",
      user_data: { ctwa_clid: "ARAkLkA8", whatsapp_business_account_id: "1029384756" },
      custom_data: { value: 500, currency: "INR" },
    });
    expect(p.user_data.em).toBeUndefined();
    expect(keys).toEqual(["ctwa_clid"]);
  });

  it("sends nothing for stages Meta takes no business messaging event for", () => {
    expect(applyBusinessMessaging(base(), { ctwaClid: "x", wabaId: "1" }, "CONTACTED", "Contacted", [])).toBe(false);
  });
});
