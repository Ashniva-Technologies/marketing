/**
 * Phone verification codes for landing page forms: who sends the code.
 *
 *  - WhatsApp: the organization's WhatsApp alert channel (Meta's Cloud API number and token) sends an approved
 *    authentication template (copy code button). The code goes in the body and in the button's URL parameter.
 *    https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/authentication-templates/copy-code-button-authentication-templates
 *  - MSG91 (India): OTP API v5 with our own code. Env: MSG91_AUTH_KEY, MSG91_OTP_TEMPLATE_ID.
 *    https://docs.msg91.com/otp
 *  - Twilio Verify: Twilio makes and checks the code. Env: TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN (or
 *    TWILIO_API_KEY + TWILIO_API_SECRET) and TWILIO_VERIFY_SERVICE_SID. https://www.twilio.com/docs/verify/api
 *  - log: development only, the code is written to the API log.
 * OTP_SMS_PROVIDER (msg91 | twilio | log) picks the SMS provider; without it the first one configured is used.
 * Tests replace fetch; nothing here is called without a request from a form.
 */
import { decryptSecret, type WhatsAppConfig } from "@ashniva/core";
import { logger } from "./logger";

const TIMEOUT_MS = 10_000;
const WHATSAPP_API = "https://graph.facebook.com/v27.0";

export class OtpSendError extends Error {}

export interface OtpSender {
  name: "whatsapp" | "msg91" | "twilio" | "log";
  /** True when the provider makes and checks the code itself (we keep no hash) */
  providerChecks: boolean;
  send(to: string, code: string | null): Promise<void>;
  check?(to: string, code: string): Promise<boolean>;
}

async function call(url: string, init: RequestInit, what: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new OtpSendError(`Could not reach ${what}. Try again in a minute.`);
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    logger.warn({ status: res.status, provider: what }, "[otp] provider refused");
    throw new OtpSendError(`${what} could not send the code. Check the number and try again.`);
  }
  return body;
}

/** WhatsApp authentication template through the organization's WhatsApp alert channel. */
export function whatsappSender(hook: { urlEnc: string; secretEnc: string | null }, template: string, language: string): OtpSender {
  return {
    name: "whatsapp",
    providerChecks: false,
    async send(to, code) {
      if (!hook.secretEnc || !code) throw new OtpSendError("WhatsApp is not set up for codes.");
      const cfg = JSON.parse(decryptSecret(hook.urlEnc)) as WhatsAppConfig;
      const token = decryptSecret(hook.secretEnc);
      await call(
        `${WHATSAPP_API}/${cfg.phoneNumberId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: `+${to}`,
            type: "template",
            template: {
              name: template,
              language: { code: language },
              // The code appears twice: in the body and as the copy-code button's parameter.
              components: [
                { type: "body", parameters: [{ type: "text", text: code }] },
                { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
              ],
            },
          }),
        },
        "WhatsApp",
      );
    },
  };
}

function msg91Sender(): OtpSender {
  return {
    name: "msg91",
    providerChecks: false,
    async send(to, code) {
      const key = process.env.MSG91_AUTH_KEY;
      const template = process.env.MSG91_OTP_TEMPLATE_ID;
      if (!key || !template || !code) throw new OtpSendError("SMS is not set up.");
      const url = new URL("https://control.msg91.com/api/v5/otp");
      url.searchParams.set("template_id", template);
      url.searchParams.set("mobile", to);
      url.searchParams.set("otp", code);
      url.searchParams.set("otp_expiry", "10");
      const body = (await call(url.toString(), { method: "POST", headers: { authkey: key, "Content-Type": "application/json" }, body: "{}" }, "MSG91")) as { type?: string } | null;
      if (body && body.type === "error") throw new OtpSendError("MSG91 could not send the code. Check the number and try again.");
    },
  };
}

function twilioAuth() {
  const user = process.env.TWILIO_API_KEY || process.env.TWILIO_ACCOUNT_SID;
  const pass = process.env.TWILIO_API_SECRET || process.env.TWILIO_AUTH_TOKEN;
  return user && pass ? `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` : null;
}

function twilioSender(): OtpSender {
  const base = () => `https://verify.twilio.com/v2/Services/${encodeURIComponent(process.env.TWILIO_VERIFY_SERVICE_SID ?? "")}`;
  const post = (path: string, form: Record<string, string>) => {
    const auth = twilioAuth();
    if (!auth || !process.env.TWILIO_VERIFY_SERVICE_SID) throw new OtpSendError("SMS is not set up.");
    return call(`${base()}/${path}`, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() }, "Twilio");
  };
  return {
    name: "twilio",
    providerChecks: true,
    async send(to) {
      await post("Verifications", { To: `+${to}`, Channel: "sms" });
    },
    async check(to, code) {
      try {
        const body = (await post("VerificationCheck", { To: `+${to}`, Code: code })) as { status?: string } | null;
        return body?.status === "approved";
      } catch {
        // Twilio answers 404 once a verification has expired or was used: the code is simply wrong now.
        return false;
      }
    },
  };
}

function logSender(): OtpSender {
  return {
    name: "log",
    providerChecks: false,
    async send(to, code) {
      logger.info({ to: `+${to.slice(0, 4)}…${to.slice(-2)}`, code }, "[otp] development code (OTP_SMS_PROVIDER=log)");
    },
  };
}

/** Which SMS provider is set up, if any. "log" only outside production. */
export function smsProviderName(): "msg91" | "twilio" | "log" | null {
  const chosen = (process.env.OTP_SMS_PROVIDER ?? "").toLowerCase();
  const prod = process.env.NODE_ENV === "production";
  if (chosen === "msg91" || chosen === "twilio") return chosen;
  if (chosen === "log") return prod ? null : "log";
  if (process.env.MSG91_AUTH_KEY && process.env.MSG91_OTP_TEMPLATE_ID) return "msg91";
  if (twilioAuth() && process.env.TWILIO_VERIFY_SERVICE_SID) return "twilio";
  return prod ? null : "log";
}

export function smsSender(): OtpSender | null {
  const name = smsProviderName();
  return name === "msg91" ? msg91Sender() : name === "twilio" ? twilioSender() : name === "log" ? logSender() : null;
}
