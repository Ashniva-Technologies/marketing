/**
 * Phone verification (one-time codes) on landing page forms: SMS through MSG91 or Twilio Verify, WhatsApp through
 * the organization's WhatsApp channel; hashed codes, expiry, attempts, rate limits, single use, and
 * Lead.verifiedPhoneAt. Every provider call goes to a stubbed fetch.
 */
import { encryptSecret } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { AGENT, landingSetup, nextIp, oldToken, publishedPage, runPage, submit, wait, type Setup } from "../helpers/landing";

type Call = { url: string; init: { method?: string; headers?: Record<string, string>; body?: string } };
let calls: Call[] = [];
let reply: (url: string, init: Call["init"]) => { status: number; body: unknown } = () => ({ status: 200, body: { type: "success" } });

beforeEach(async () => {
  await resetDb();
  calls = [];
  reply = () => ({ status: 200, body: { type: "success" } });
  vi.stubGlobal("fetch", async (url: string, init: Call["init"] = {}) => {
    calls.push({ url: String(url), init });
    const r = reply(String(url), init);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  });
  vi.stubEnv("OTP_SMS_PROVIDER", "msg91");
  vi.stubEnv("MSG91_AUTH_KEY", "msg91-test-key");
  vi.stubEnv("MSG91_OTP_TEMPLATE_ID", "tmpl-123");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const otpForm = (otp: object) => (c: any) => {
  c.blocks[2].data.otp = { enabled: true, channel: "sms", ...otp };
  return c;
};

async function sendCode(pageId: string, phone = "+91 98765 43210", ip = nextIp()) {
  return (await anon()).post("/api/public/pages/otp/send").set("X-Forwarded-For", ip).set("User-Agent", AGENT).send({ pageId, formId: "form", phone });
}
async function verify(otpId: string, code: string, ip = nextIp()) {
  return (await anon()).post("/api/public/pages/otp/verify").set("X-Forwarded-For", ip).send({ otpId, code });
}
const msg91Code = () => new URL(calls.at(-1)!.url).searchParams.get("otp")!;

async function otpPage(s: Setup, otp: object = {}) {
  return publishedPage(s, { content: otpForm(otp) });
}

describe("SMS codes (MSG91)", () => {
  it("sends a hashed code, checks it once and marks the lead's phone as verified", async () => {
    const s = await landingSetup();
    const page = await otpPage(s);
    const sent = await sendCode(page.id);
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ message: "We sent a code by SMS.", expiresInMinutes: 10 });
    const call = calls.at(-1)!;
    const url = new URL(call.url);
    expect(url.origin + url.pathname).toBe("https://control.msg91.com/api/v5/otp");
    expect(url.searchParams.get("template_id")).toBe("tmpl-123");
    expect(url.searchParams.get("mobile")).toBe("919876543210");
    // Per MSG91's SendOTP spec: our own 6-digit code needs otp_length (default 4); otp_expiry is in minutes.
    expect(url.searchParams.get("otp_length")).toBe("6");
    expect(url.searchParams.get("otp_expiry")).toBe("10");
    expect(call.init.method).toBe("POST");
    expect(call.init.headers).toMatchObject({ authkey: "msg91-test-key" });
    const code = msg91Code();
    expect(code).toMatch(/^\d{6}$/);

    // Only a hash is stored.
    const row = await prisma.formOtp.findUniqueOrThrow({ where: { id: sent.body.otpId } });
    expect(row).toMatchObject({ phone: "919876543210", provider: "msg91", attempts: 0, verifiedAt: null });
    expect(row.codeHash).toBeTruthy();
    expect(row.codeHash).not.toContain(code);
    expect(JSON.stringify(row)).not.toContain(code);

    // A lead without the code is refused.
    const values = { name: "Asha", phone: "9876543210", consent: true };
    const noCode = await submit({ pageId: page.id, formId: "form", values, ts: await oldToken(page.id) });
    expect(noCode.status).toBe(422);
    expect(noCode.body.error.code).toBe("PHONE_NOT_VERIFIED");

    const wrong = await verify(sent.body.otpId, code === "000000" ? "111111" : "000000");
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.code).toBe("WRONG_CODE");
    const ok = await verify(sent.body.otpId, code);
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    // A checked code cannot be checked again.
    expect((await verify(sent.body.otpId, code)).status).toBe(422);

    // The token is for this number only.
    const otherNumber = await submit({ pageId: page.id, formId: "form", values: { ...values, phone: "9876500000" }, otpToken: ok.body.token, ts: await oldToken(page.id) });
    expect(otherNumber.status).toBe(422);
    const lead = await submit({ pageId: page.id, formId: "form", values, otpToken: ok.body.token, ts: await oldToken(page.id) });
    expect(lead.status).toBe(201);
    const saved = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(saved.verifiedPhoneAt).toBeInstanceOf(Date);
    expect(saved.phone).toBe("+919876543210");
    // Used once.
    const again = await submit({ pageId: page.id, formId: "form", values, otpToken: ok.body.token, ts: await oldToken(page.id) });
    expect(again.status).toBe(422);
  });

  it("expires codes and stops guessing", async () => {
    const s = await landingSetup();
    const page = await otpPage(s);
    const first = await sendCode(page.id);
    const code = msg91Code();
    for (let i = 0; i < 5; i++) expect((await verify(first.body.otpId, "999999" === code ? "888888" : "999999")).status).toBe(422);
    // Even the right code is refused after five wrong ones.
    expect((await verify(first.body.otpId, code)).status).toBe(429);

    const second = await sendCode(page.id, "+91 98765 11111");
    await prisma.formOtp.update({ where: { id: second.body.otpId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await verify(second.body.otpId, msg91Code());
    expect(expired.status).toBe(422);
    expect(expired.body.error.code).toBe("CODE_EXPIRED");
  });

  it("limits codes per number and per network", async () => {
    const s = await landingSetup();
    const page = await otpPage(s);
    for (let i = 0; i < 3; i++) expect((await sendCode(page.id, "+91 90000 00001")).status).toBe(201);
    const fourth = await sendCode(page.id, "+91 90000 00001");
    expect(fourth.status).toBe(429);
    expect(calls).toHaveLength(3);

    const ip = nextIp();
    for (let i = 0; i < 5; i++) await sendCode(page.id, `+91 9100000${String(i).padStart(4, "0")}`, ip);
    expect((await sendCode(page.id, "+91 92000 00000", ip)).status).toBe(429);
  });

  it("refuses bad numbers and forms without phone codes, and reports provider failures", async () => {
    const s = await landingSetup();
    const page = await otpPage(s);
    expect((await sendCode(page.id, "12")).status).toBe(422);
    const plain = await publishedPage(s, { slug: "plain" });
    expect((await sendCode(plain.id)).status).toBe(400);

    reply = () => ({ status: 401, body: { type: "error", message: "bad key" } });
    const failed = await sendCode(page.id);
    expect(failed.status).toBe(502);
    expect(failed.body.error.code).toBe("OTP_NOT_SENT");
    expect(await prisma.formOtp.count()).toBe(0);

    // MSG91 also refuses with HTTP 200 (e.g. a wrong template id): its "type" decides, not the status.
    reply = () => ({ status: 200, body: { type: "error", message: "The provided flow ID or template ID is invalid." } });
    const refused = await sendCode(page.id, "+91 98765 22222");
    expect(refused.status).toBe(502);
    expect(refused.body.error.code).toBe("OTP_NOT_SENT");
    expect(await prisma.formOtp.count()).toBe(0);
  });
});

describe("Twilio Verify", () => {
  it("lets Twilio make and check the code", async () => {
    vi.stubEnv("OTP_SMS_PROVIDER", "twilio");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "secret");
    vi.stubEnv("TWILIO_VERIFY_SERVICE_SID", "VAtest");
    reply = (url, init) => {
      if (url.endsWith("/Verifications")) return { status: 201, body: { status: "pending" } };
      const code = new URLSearchParams(init.body).get("Code");
      return { status: 200, body: { status: code === "424242" ? "approved" : "pending" } };
    };
    const s = await landingSetup();
    const page = await otpPage(s);
    const sent = await sendCode(page.id);
    expect(sent.status).toBe(201);
    expect(calls[0]!.url).toBe("https://verify.twilio.com/v2/Services/VAtest/Verifications");
    expect(calls[0]!.init.headers).toMatchObject({ Authorization: `Basic ${Buffer.from("ACtest:secret").toString("base64")}` });
    expect(Object.fromEntries(new URLSearchParams(calls[0]!.init.body))).toEqual({ To: "+919876543210", Channel: "sms" });
    expect((await prisma.formOtp.findUniqueOrThrow({ where: { id: sent.body.otpId } })).codeHash).toBeNull();

    expect((await verify(sent.body.otpId, "111111")).status).toBe(422);
    const ok = await verify(sent.body.otpId, "424242");
    expect(ok.status).toBe(200);
    expect(calls.at(-1)!.url).toBe("https://verify.twilio.com/v2/Services/VAtest/VerificationCheck");
    expect(Object.fromEntries(new URLSearchParams(calls.at(-1)!.init.body))).toEqual({ To: "+919876543210", Code: "424242" });
  });
});

describe("WhatsApp codes", () => {
  it("sends an authentication template through the organization's WhatsApp channel", async () => {
    const s = await landingSetup();
    const hook = await prisma.alertWebhook.create({
      data: {
        orgId: s.org.id,
        name: "WhatsApp",
        kind: "WHATSAPP",
        urlEnc: encryptSecret(JSON.stringify({ phoneNumberId: "1234567890", to: ["919000000000"], template: "alert", language: "en" })),
        urlHint: "WhatsApp",
        secretEnc: encryptSecret("wa-token"),
      },
    });
    // Publishing checks the channel exists.
    const made = await s.a.post(`${s.base}/landing/pages`).send({ title: "WA", slug: "wa", propertyId: s.site.id });
    const content = made.body.content;
    content.blocks[2].data.otp = { enabled: true, channel: "whatsapp", whatsappChannelId: "missing-channel", template: "login_code", language: "en_US" };
    await s.a.patch(`${s.base}/landing/pages/${made.body.id}`).send({ content });
    expect((await s.a.post(`${s.base}/landing/pages/${made.body.id}/publish`)).status).toBe(400);
    content.blocks[2].data.otp.whatsappChannelId = hook.id;
    await s.a.patch(`${s.base}/landing/pages/${made.body.id}`).send({ content });
    expect((await s.a.post(`${s.base}/landing/pages/${made.body.id}/publish`)).status).toBe(200);

    const sent = await sendCode(made.body.id);
    expect(sent.status).toBe(201);
    expect(sent.body.message).toBe("We sent a code to your WhatsApp.");
    const call = calls.at(-1)!;
    expect(call.url).toBe("https://graph.facebook.com/v27.0/1234567890/messages");
    expect(call.init.headers).toMatchObject({ Authorization: "Bearer wa-token" });
    const body = JSON.parse(call.init.body!);
    const code = body.template.components[0].parameters[0].text as string;
    expect(code).toMatch(/^\d{6}$/);
    expect(body).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "+919876543210",
      type: "template",
      template: {
        name: "login_code",
        language: { code: "en_US" },
        components: [
          { type: "body", parameters: [{ type: "text", text: code }] },
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
        ],
      },
    });
    expect((await verify(sent.body.otpId, code)).status).toBe(200);

    // A channel of another organization is never used.
    const other = await landingSetup();
    const page2 = await publishedPage(other, { slug: "wa2" });
    const c2 = structuredClone(page2.content);
    c2.blocks[2].data.otp = { enabled: true, channel: "whatsapp", whatsappChannelId: hook.id, template: "login_code" };
    await prisma.landingPage.update({ where: { id: page2.id }, data: { content: c2, published: c2 } });
    expect((await sendCode(page2.id)).status).toBe(503);
  });
});

describe("in the browser", () => {
  it("asks for the code, checks it and sends the verified form", async () => {
    const s = await landingSetup();
    const page = await otpPage(s);
    const html = (await (await anon()).get(`/api/public/pages/render?site=${page.siteSlug}&slug=${page.slug}`)).text;
    const posted: { url: string; body: any }[] = [];
    const { w, doc, errors } = await runPage(html, {
      url: `http://localhost:3100${page.path}`,
      answer: (url, body) => {
        posted.push({ url, body: body ? JSON.parse(body) : null });
        if (url.endsWith("/otp/send")) return { status: 201, body: { otpId: "otp123456", message: "We sent a code by SMS." } };
        if (url.endsWith("/otp/verify")) return JSON.parse(body).code === "123456" ? { status: 200, body: { token: "tok" } } : { status: 422, body: { error: { message: "That code is not right." } } };
        if (url.endsWith("/submit")) return { status: 201, body: { ok: true } };
        return { status: 204, body: {} };
      },
    });
    const form = doc.querySelector("form[data-lp-form]") as HTMLFormElement;
    expect((form.querySelector("[data-otp-box]") as HTMLElement).hidden).toBe(false);
    (form.querySelector("[name=phone]") as HTMLInputElement).value = "+91 98765 43210";
    (form.querySelector("[name=consent]") as HTMLInputElement).checked = true;
    form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    expect(doc.querySelector("[data-lp-error]")!.textContent).toBe("Please verify your phone number first.");

    (form.querySelector("[data-otp-send]") as HTMLButtonElement).click();
    await wait(30);
    expect(posted.find((p) => p.url.endsWith("/otp/send"))!.body).toMatchObject({ pageId: page.id, formId: "form", phone: "+91 98765 43210" });
    const code = form.querySelector("[data-otp-code]") as HTMLInputElement;
    expect(code.hidden).toBe(false);
    code.value = "000000";
    (form.querySelector("[data-otp-verify]") as HTMLButtonElement).click();
    await wait(30);
    expect(doc.querySelector("[data-otp-msg]")!.textContent).toBe("That code is not right.");
    code.value = "123456";
    (form.querySelector("[data-otp-verify]") as HTMLButtonElement).click();
    await wait(30);
    expect(doc.querySelector("[data-otp-msg]")!.textContent).toBe("Number verified.");
    form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await wait(30);
    const sub = posted.find((p) => p.url.endsWith("/submit"))!;
    expect(sub.body.otpToken).toBe("tok");
    expect(sub.body.values).not.toHaveProperty("_otp_code");
    expect(errors).toEqual([]);
  });
});
