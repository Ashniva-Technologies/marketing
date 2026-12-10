/**
 * Partial form capture: POST /api/collect/partial. The tracker sends the phone or email a visitor typed into a
 * form when they leave without sending it, and only when the site has switched this on (SiteProperty.partialCapture),
 * the visitor has agreed where the site asks for consent, and the form is one the setting covers ("ours" = our
 * landing page forms, "all" = the site's own forms too). Never password, card, OTP or other sensitive fields: the
 * tracker skips them, and only a phone number or an email address is accepted here.
 * The result is an "Abandoned form" lead (Lead.isPartial), left out of conversions and Lead ROI.
 */
import { isOrgLocked } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { EMAIL_RE, normalizePhone } from "@ashniva/shared";
import cors from "cors";
import express, { type RequestHandler } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { landingOriginAllowed, savePartialLead } from "../lib/landing";
import { originAllowed } from "./site-collect.routes";

const anyOrigin = cors({ origin: "*", methods: ["POST", "OPTIONS"], maxAge: 86_400 });
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|monitor|curl|wget|python-requests|preview/i;

const bodySchema = z.object({
  k: z.string().min(10).max(80),
  v: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/),
  p: z.string().max(300).optional().nullable(),
  f: z.string().max(60).optional().nullable(),
  em: z.string().max(200).optional().nullable(),
  ph: z.string().max(40).optional().nullable(),
  /** 1 when the form is one of our landing page forms */
  own: z.union([z.literal(0), z.literal(1)]).optional(),
});

const limiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 20,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests." } },
});

export function mountSitePartial(app: express.Express) {
  app.options("/api/collect/partial", anyOrigin as RequestHandler);
  app.post("/api/collect/partial", anyOrigin, limiter, express.text({ type: "*/*", limit: "4kb" }), async (req, res, next) => {
    try {
      let raw: unknown = null;
      try {
        raw = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      } catch {
        raw = null;
      }
      const parsed = bodySchema.safeParse(raw);
      if (!parsed.success) return void res.status(400).json({ error: { code: "BAD_REQUEST", message: "That could not be read." } });
      const b = parsed.data;
      // Everything below answers 204 alike, so nobody can probe which keys or settings exist.
      const property = await prisma.siteProperty.findUnique({ where: { publicKey: b.k }, include: { workspace: { include: { org: true } } } });
      if (!property || property.archivedAt || property.workspace.archivedAt || isOrgLocked(property.workspace.org)) return void res.status(204).end();
      if (property.partialCapture === "off" || (property.partialCapture === "ours" && b.own !== 1)) return void res.status(204).end();
      if (BOT.test(req.get("user-agent") ?? "")) return void res.status(204).end();
      const origin = req.get("origin");
      const ok = origin ? originAllowed(origin, property.domain, property.linkedDomains) || (await landingOriginAllowed(origin, property)) : false;
      if (!ok) return void res.status(204).end();
      const email = b.em && EMAIL_RE.test(b.em.trim()) ? b.em.trim().toLowerCase() : null;
      const phone = normalizePhone(b.ph);
      if (!email && !phone) return void res.status(204).end();
      await savePartialLead({
        orgId: property.orgId,
        workspaceId: property.workspaceId,
        propertyId: property.id,
        email,
        phone,
        path: (b.p ?? "/").split("?")[0]!.split("#")[0]!,
        form: b.f ?? "form",
        visitorId: b.v,
      });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });
}
