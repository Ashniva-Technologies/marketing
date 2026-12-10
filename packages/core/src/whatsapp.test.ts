import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { ConversionPayload } from "@ashniva/connectors";
import { messageText, verifyWhatsAppSignature } from "./whatsapp";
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
