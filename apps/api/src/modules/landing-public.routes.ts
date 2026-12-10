/**
 * Landing pages, public side (no sign-in). Mounted at /api/public/pages. The web app serves pages at
 * /p/<site>/<page> (and on verified custom domains) by fetching /render here.
 *   GET  /render?site=&slug=     the page's HTML (custom domains: site "~" and the X-Landing-Host header)
 *   POST /submit                 a form: honeypot, time-to-submit, rate limits, phone code, then a lead
 *   POST /otp/send, /otp/verify  phone verification codes
 */
import { randomBytes } from "node:crypto";
import { ingestLeads, isOrgLocked, randomToken, sha256 } from "@ashniva/core";
import { prisma, type LandingPage } from "@ashniva/db";
import {
  EMAIL_RE,
  LANDING_LEAD_SOURCE,
  LANDING_TRACKING_PARAMS,
  OTP_LENGTH,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_MINUTES,
  landingContentSchema,
  landingSubmitSchema,
  normalizePhone,
  otpSendSchema,
  otpVerifySchema,
  type ConsentModeSetting,
  type LandingContent,
  type LandingFormBlock,
} from "@ashniva/shared";
import express, { Router, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { HttpError, badRequest, parse } from "../lib/errors";
import { checkRenderToken, contactWhere, hashIp, hashOtp, issueRenderToken, landingLeadSource, pageUrl, supersedePartialLeads } from "../lib/landing";
import { landingCsp, renderLandingPage } from "../lib/landing-render";
import { OtpSendError, smsSender, whatsappSender, type OtpSender } from "../lib/otp-providers";
import { config } from "../config";

export const landingPublicRouter = Router();
landingPublicRouter.use(express.json({ limit: "64kb" }));

const limit = (windowMs: number, max: number, message: string) =>
  rateLimit({
    windowMs,
    limit: max,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message } },
  });

// ───────── Finding a published page ─────────

type Found = { page: LandingPage; content: LandingContent; siteSlug: string; canonical: string; base: string };

async function findPublished(site: string, slug: string, host: string | null): Promise<Found | null> {
  if (site === "~") {
    if (!host) return null;
    const domain = await prisma.landingDomain.findUnique({ where: { host: host.toLowerCase().replace(/:\d+$/, "") } });
    if (!domain?.verifiedAt) return null;
    const page =
      slug === "~" || slug === ""
        ? domain.homePageId
          ? await prisma.landingPage.findFirst({ where: { id: domain.homePageId, workspaceId: domain.workspaceId, status: "published" } })
          : null
        : await prisma.landingPage.findFirst({ where: { workspaceId: domain.workspaceId, slug, status: "published" } });
    if (!page) return null;
    const ls = await prisma.landingSite.findUnique({ where: { workspaceId: page.workspaceId } });
    const base = `https://${domain.host}`;
    return withContent(page, ls?.slug ?? "", `${base}/${page.id === domain.homePageId && (slug === "~" || slug === "") ? "" : page.slug}`, base);
  }
  const ls = await prisma.landingSite.findUnique({ where: { slug: site } });
  if (!ls) return null;
  const page = await prisma.landingPage.findFirst({ where: { workspaceId: ls.workspaceId, slug, status: "published" } });
  if (!page) return null;
  return withContent(page, ls.slug, pageUrl(ls.slug, page.slug), config().WEB_URL);
}

function withContent(page: LandingPage, siteSlug: string, canonical: string, base: string): Found | null {
  const parsed = landingContentSchema.safeParse(page.published);
  return parsed.success ? { page, content: parsed.data, siteSlug, canonical, base } : null;
}

const notFoundHtml = (res: Response) =>
  res
    .status(404)
    .type("html")
    .set("Cache-Control", "public, max-age=30")
    .set("X-Robots-Tag", "noindex")
    .send('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page not found</title></head><body style="font:16px system-ui;padding:48px;text-align:center"><h1>Page not found</h1><p>This page does not exist or is no longer published.</p></body></html>');

/** For the web app's host mapping: is this host a verified landing pages domain? */
landingPublicRouter.get("/host", async (req, res) => {
  const host = typeof req.query.h === "string" ? req.query.h.toLowerCase().replace(/:\d+$/, "").slice(0, 253) : "";
  const domain = host ? await prisma.landingDomain.findUnique({ where: { host }, select: { verifiedAt: true } }) : null;
  res.set("Cache-Control", "no-store").json({ landing: !!domain?.verifiedAt });
});

landingPublicRouter.get("/render", async (req, res) => {
  const site = typeof req.query.site === "string" ? req.query.site.slice(0, 60) : "";
  const slug = typeof req.query.slug === "string" ? req.query.slug.slice(0, 60) : "";
  const host = req.get("x-landing-host")?.slice(0, 253) ?? null;
  const found = await findPublished(site, slug, host);
  if (!found) return void notFoundHtml(res);
  const { page, content } = found;
  const property = page.propertyId ? await prisma.siteProperty.findFirst({ where: { id: page.propertyId, archivedAt: null } }) : null;
  const nonce = randomBytes(16).toString("base64");
  const html = renderLandingPage({
    pageId: page.id,
    title: page.title,
    content,
    canonicalUrl: found.canonical,
    baseUrl: found.base,
    nonce,
    ts: issueRenderToken(page.id),
    property: property ? { publicKey: property.publicKey, consentMode: property.consentMode as ConsentModeSetting, partialCapture: property.partialCapture } : null,
  });
  res
    .status(200)
    .type("html")
    .set("Content-Security-Policy", landingCsp(nonce))
    .set("Cache-Control", "public, max-age=60")
    .set("X-Content-Type-Options", "nosniff")
    .set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (content.seo.noindex) res.set("X-Robots-Tag", "noindex, nofollow");
  res.send(html);
});

// ───────── Forms ─────────

async function formOf(pageId: string, formId: string) {
  const page = await prisma.landingPage.findFirst({ where: { id: pageId, status: "published" }, include: { workspace: { include: { org: true } } } });
  if (!page || page.workspace.archivedAt) throw new HttpError(404, "NOT_FOUND", "This form is no longer available.");
  const content = landingContentSchema.safeParse(page.published);
  const form = content.success ? content.data.blocks.find((b): b is LandingFormBlock => b.type === "form" && b.id === formId) : undefined;
  if (!form) throw new HttpError(404, "NOT_FOUND", "This form is no longer available.");
  if (isOrgLocked(page.workspace.org)) throw new HttpError(503, "UNAVAILABLE", "This form is not taking replies right now.");
  return { page, form };
}

/** Checks each answer against its field; returns the cleaned values or throws 422 with a message per field. */
export function checkAnswers(form: LandingFormBlock, values: Record<string, string | boolean>) {
  const errors: Record<string, string[]> = {};
  const out: { name: string | null; email: string | null; phone: string | null; fields: Record<string, string> } = { name: null, email: null, phone: null, fields: {} };
  for (const f of form.data.fields) {
    const raw = values[f.name];
    const str = typeof raw === "string" ? raw.replace(/\0/g, "").trim() : "";
    const fail = (m: string) => (errors[f.name] = [m]);
    if (f.type === "consent") {
      const yes = raw === true || raw === "yes" || raw === "true" || raw === "on";
      if (f.required && !yes) fail("Please tick this box to continue.");
      out.fields[f.name] = yes ? "yes" : "no";
      continue;
    }
    if (!str) {
      if (f.required) fail(`Please fill in ${f.label.toLowerCase() || f.name}.`);
      continue;
    }
    switch (f.type) {
      case "email":
        if (!EMAIL_RE.test(str) || str.length > 200) fail("Please enter a valid email address.");
        else out.email = str.toLowerCase();
        break;
      case "phone": {
        const p = normalizePhone(str);
        if (!p) fail("Please enter a valid phone number with country code.");
        else out.phone = p;
        break;
      }
      case "name":
        if (str.length > 200) fail("That name is too long.");
        else out.name = str;
        break;
      case "select":
        if (!f.options.includes(str)) fail("Please pick one of the choices.");
        else out.fields[f.name] = str;
        break;
      case "text":
      case "hidden":
        out.fields[f.name] = str.slice(0, 1000);
        break;
    }
  }
  if (Object.keys(errors).length) throw new HttpError(422, "VALIDATION_ERROR", Object.values(errors)[0]![0]!, errors);
  if (!out.email && !out.phone) throw new HttpError(422, "VALIDATION_ERROR", "Please give a phone number or email so we can reach you.");
  return out;
}

landingPublicRouter.post(
  "/submit",
  limit(60_000, 10, "Too many tries. Please wait a minute."),
  limit(3_600_000, 60, "Too many forms sent from this network. Please try later."),
  async (req, res) => {
    const input = parse(landingSubmitSchema, req.body);
    const { page, form } = await formOf(input.pageId, input.formId);
    // Honeypot: a bot filled the hidden field. It is told all went well and nothing is stored.
    if (input.website.trim()) return void res.status(200).json({ ok: true, message: form.data.successMessage });
    const ts = checkRenderToken(page.id, input.ts);
    if (ts === "bad") throw badRequest("This page is out of date. Please reload it and send again.");
    if (ts === "fast") throw new HttpError(429, "TOO_FAST", "That was quick! Please check your answers and send again.");
    const answers = checkAnswers(form, input.values);

    let verifiedAt: Date | null = null;
    if (form.data.otp.enabled) {
      const otp = input.otpToken ? await prisma.formOtp.findUnique({ where: { tokenHash: sha256(input.otpToken) } }) : null;
      const fresh = otp?.verifiedAt && Date.now() - otp.verifiedAt.getTime() < 30 * 60_000;
      if (!otp || !fresh || otp.usedAt || otp.pageId !== page.id || otp.formId !== form.id || otp.phone !== answers.phone) {
        throw new HttpError(422, "PHONE_NOT_VERIFIED", "Please verify your phone number with the code we send you.");
      }
      // Used once: the same verification cannot vouch for another lead.
      const used = await prisma.formOtp.updateMany({ where: { id: otp.id, usedAt: null }, data: { usedAt: new Date() } });
      if (!used.count) throw new HttpError(422, "PHONE_NOT_VERIFIED", "Please verify your phone number with the code we send you.");
      verifiedAt = otp.verifiedAt;
    }

    const tracking: Record<string, string> = {};
    for (const k of LANDING_TRACKING_PARAMS) {
      const v = input.tracking[k]?.replace(/\0/g, "").trim();
      if (v) tracking[k] = v.slice(0, 200);
    }
    const source = await landingLeadSource(page.workspace);
    // The same person sending again (with or without an email this time) updates their landing page lead.
    const or = contactWhere(answers.email, answers.phone);
    const known = await prisma.lead.findFirst({ where: { leadSourceId: source.id, isPartial: false, OR: or }, select: { crmId: true }, orderBy: { createdAt: "asc" } });
    const result = await ingestLeads(source, [
      {
        ...(known?.crmId ? { id: known.crmId } : {}),
        name: answers.name,
        email: answers.email,
        phone: answers.phone ? `+${answers.phone}` : null,
        source: LANDING_LEAD_SOURCE,
        campaign: tracking.utm_campaign ?? null,
        gclid: tracking.gclid ?? null,
        // Kept as answers on the lead: the form's other fields, where it was sent from, and the visit's UTM / click ids.
        fields: { ...answers.fields, ...tracking, landing_page: page.title, landing_slug: page.slug },
      },
    ]);
    const leadId = result.results[0]?.leadId;
    if (!leadId) throw new HttpError(422, "LEAD_REJECTED", result.results[0]?.message ?? "We could not save your details. Please try again.");
    await prisma.lead.update({ where: { id: leadId }, data: { formId: page.id, formName: page.title, ...(verifiedAt ? { verifiedPhoneAt: verifiedAt } : {}) } });
    await prisma.landingPage.update({ where: { id: page.id }, data: { submissions: { increment: 1 } } });
    await supersedePartialLeads(page.workspaceId, answers.email, answers.phone);
    res.status(201).json({ ok: true, message: form.data.successMessage, ...(form.data.redirect ? { redirect: form.data.redirect } : {}) });
  },
);

// ───────── Phone codes ─────────

async function senderFor(page: LandingPage & { workspace: { orgId: string } }, form: LandingFormBlock): Promise<OtpSender> {
  const otp = form.data.otp;
  if (otp.channel === "whatsapp") {
    const hook = otp.whatsappChannelId
      ? await prisma.alertWebhook.findFirst({ where: { id: otp.whatsappChannelId, orgId: page.workspace.orgId, kind: "WHATSAPP", isActive: true } })
      : null;
    if (!hook || !otp.template) throw new HttpError(503, "OTP_UNAVAILABLE", "Phone verification is not available right now. Please try later.");
    return whatsappSender(hook, otp.template, otp.language || "en");
  }
  const sms = smsSender();
  if (!sms) throw new HttpError(503, "OTP_UNAVAILABLE", "Phone verification is not available right now. Please try later.");
  return sms;
}

const makeCode = () => {
  const n = randomBytes(4).readUInt32BE(0) % 10 ** OTP_LENGTH;
  return String(n).padStart(OTP_LENGTH, "0");
};

landingPublicRouter.post("/otp/send", limit(10 * 60_000, 5, "Too many codes asked for. Please wait a few minutes."), async (req, res) => {
  const input = parse(otpSendSchema, req.body);
  const { page, form } = await formOf(input.pageId, input.formId);
  if (!form.data.otp.enabled) throw badRequest("This form does not use phone codes.");
  const phone = normalizePhone(input.phone);
  if (!phone) throw new HttpError(422, "VALIDATION_ERROR", "Please enter a valid phone number with country code.");
  // Per number as well as per network, so nobody can flood one person with codes.
  const [recent, today] = await Promise.all([
    prisma.formOtp.count({ where: { phone, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } }),
    prisma.formOtp.count({ where: { phone, createdAt: { gt: new Date(Date.now() - 86_400_000) } } }),
  ]);
  if (recent >= 3 || today >= 8) throw new HttpError(429, "RATE_LIMITED", "Too many codes for this number. Please try again later.");

  const sender = await senderFor(page, form);
  const row = await prisma.formOtp.create({
    data: { pageId: page.id, formId: form.id, phone, provider: sender.name, expiresAt: new Date(Date.now() + OTP_TTL_MINUTES * 60_000), ipHash: hashIp(req.ip) },
  });
  const code = sender.providerChecks ? null : makeCode();
  try {
    await sender.send(phone, code);
  } catch (err) {
    await prisma.formOtp.delete({ where: { id: row.id } }).catch(() => undefined);
    if (err instanceof OtpSendError) throw new HttpError(502, "OTP_NOT_SENT", err.message);
    throw err;
  }
  if (code) await prisma.formOtp.update({ where: { id: row.id }, data: { codeHash: hashOtp(row.id, code) } });
  res.status(201).json({ otpId: row.id, message: sender.name === "whatsapp" ? "We sent a code to your WhatsApp." : "We sent a code by SMS.", expiresInMinutes: OTP_TTL_MINUTES });
});

landingPublicRouter.post("/otp/verify", limit(10 * 60_000, 30, "Too many tries. Please wait a few minutes."), async (req, res) => {
  const input = parse(otpVerifySchema, req.body);
  const otp = await prisma.formOtp.findUnique({ where: { id: input.otpId } });
  const wrong = () => new HttpError(422, "WRONG_CODE", "That code is not right. Check it and try again.");
  if (!otp || otp.verifiedAt) throw wrong();
  if (otp.expiresAt.getTime() < Date.now()) throw new HttpError(422, "CODE_EXPIRED", "That code has expired. Ask for a new one.");
  if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(429, "TOO_MANY_TRIES", "Too many wrong codes. Ask for a new one.");
  // Counted before checking, so parallel guesses cannot get more tries.
  const counted = await prisma.formOtp.updateMany({ where: { id: otp.id, attempts: { lt: OTP_MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } } });
  if (!counted.count) throw new HttpError(429, "TOO_MANY_TRIES", "Too many wrong codes. Ask for a new one.");

  let ok = false;
  if (otp.codeHash) {
    const given = hashOtp(otp.id, input.code);
    ok = given.length === otp.codeHash.length && sha256(given) === sha256(otp.codeHash);
  } else if (otp.provider === "twilio") {
    const sms = smsSender();
    ok = sms?.name === "twilio" && sms.check ? await sms.check(otp.phone, input.code) : false;
  }
  if (!ok) throw wrong();
  const token = randomToken(24);
  const done = await prisma.formOtp.updateMany({ where: { id: otp.id, verifiedAt: null }, data: { verifiedAt: new Date(), tokenHash: sha256(token) } });
  if (!done.count) throw wrong();
  res.json({ token });
});

