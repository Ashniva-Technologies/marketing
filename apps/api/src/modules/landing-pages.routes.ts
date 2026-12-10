/**
 * Landing pages, editor side (signed in, per workspace): pages, publishing, image uploads, custom domains,
 * A/B tests through the site's experiments, "Abandoned form" leads, and a site's privacy settings (partial form
 * capture and Google Consent Mode). The public side is landing-public.routes.ts.
 */
import { lookup, resolveTxt } from "node:dns/promises";
import http from "node:http";
import { audit, isPrivateAddress, makeKey, putFile, randomToken } from "@ashniva/core";
import { prisma, type LandingDomain, type LandingPage, type Prisma } from "@ashniva/db";
import {
  EXPERIMENT_VARIANT_KEYS,
  EXPERIMENTS_PER_SITE_MAX,
  LANDING_DOMAINS_MAX,
  LANDING_PAGES_MAX,
  PARTIAL_LEAD_SOURCE,
  consentDefaultsSnippet,
  createExperimentSchema,
  createLandingPageSchema,
  landingContentSchema,
  landingDomainSchema,
  landingExperimentSchema,
  landingSiteSlugSchema,
  sitePrivacySchema,
  starterContent,
  updateLandingPageSchema,
  type ConsentModeSetting,
  type LandingContent,
  type LandingDomainDTO,
  type LandingFormBlock,
  type LandingOverviewDTO,
  type LandingPageDTO,
  type PartialCaptureMode,
  type SitePrivacyDTO,
} from "@ashniva/shared";
import { imageSize } from "image-size";
import multer from "multer";
import { Router, type Request } from "express";
import { badRequest, conflict, notFound, parse } from "../lib/errors";
import { appHost, ensureLandingSite, forgetLandingHosts, issueRenderToken, pagePath, pageUrl } from "../lib/landing";
import { renderLandingPage } from "../lib/landing-render";
import { smsProviderName } from "../lib/otp-providers";
import { isProd } from "../config";
import { requirePermission } from "../middleware/auth";
import { forgetSiteProperty } from "./site-collect.routes";

export const landingPagesRouter = Router({ mergeParams: true });

const imageUpload = multer({ storage: multer.memoryStorage(), defParamCharset: "utf8", limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const IMAGE_KINDS: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

// ───────── Helpers ─────────

const json = (v: unknown) => v as Prisma.InputJsonValue;
const contentOf = (p: LandingPage): LandingContent => landingContentSchema.parse(p.content);

function toDTO(p: LandingPage, siteSlug: string): LandingPageDTO {
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    status: p.status === "published" ? "published" : "draft",
    propertyId: p.propertyId,
    content: contentOf(p),
    hasUnpublishedChanges: p.status === "published" && JSON.stringify(p.content) !== JSON.stringify(p.published),
    publishedAt: p.publishedAt?.toISOString() ?? null,
    submissions: p.submissions,
    url: pageUrl(siteSlug, p.slug),
    path: pagePath(siteSlug, p.slug),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

const TXT_PREFIX = "_ashniva";
const HTTP_PATH = "/.well-known/ashniva-verify.txt";

function domainDTO(d: LandingDomain): LandingDomainDTO {
  return {
    id: d.id,
    host: d.host,
    verifiedAt: d.verifiedAt?.toISOString() ?? null,
    homePageId: d.homePageId,
    lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
    lastError: d.lastError,
    cnameTarget: process.env.LANDING_CNAME_TARGET || appHost(),
    txtName: `${TXT_PREFIX}.${d.host}`,
    txtValue: `ashniva-verify=${d.token}`,
    httpPath: HTTP_PATH,
  };
}

async function pageOf(req: Request) {
  const p = await prisma.landingPage.findFirst({ where: { id: String(req.params.pageId), workspaceId: req.workspace!.id } });
  if (!p) throw notFound("Page");
  return p;
}

async function checkProperty(req: Request, propertyId: string | null | undefined) {
  if (!propertyId) return null;
  const p = await prisma.siteProperty.findFirst({ where: { id: propertyId, workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw badRequest("Pick one of this workspace's tracked sites.");
  return p;
}

async function log(req: Request, action: string, entityId: string, entityName: string) {
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: `landing.${action}`, entityType: "landing_page", entityId, entityName, ip: req.ip });
}

/** Before publishing: phone codes must be sendable. */
async function checkPublishable(req: Request, content: LandingContent) {
  for (const b of content.blocks) {
    if (b.type !== "form" || !b.data.otp.enabled) continue;
    const otp = (b as LandingFormBlock).data.otp;
    if (otp.channel === "whatsapp") {
      const hook = await prisma.alertWebhook.findFirst({ where: { id: otp.whatsappChannelId ?? "", orgId: req.org!.id, kind: "WHATSAPP", isActive: true } });
      if (!hook) throw badRequest("The WhatsApp channel for phone codes was not found. Pick another in the form settings.");
    } else if (!smsProviderName()) {
      throw badRequest("SMS codes are not set up on this server (MSG91 or Twilio). Use WhatsApp, or switch phone verification off.");
    }
  }
}

// ───────── Overview and the pages address ─────────

landingPagesRouter.get("/landing", requirePermission("data:view"), async (req, res) => {
  const site = await ensureLandingSite(req.workspace!);
  const [pages, domains, hooks] = await Promise.all([
    prisma.landingPage.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: { updatedAt: "desc" } }),
    prisma.landingDomain.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: { createdAt: "asc" } }),
    prisma.alertWebhook.findMany({ where: { orgId: req.org!.id, kind: "WHATSAPP", isActive: true }, select: { id: true, name: true } }),
  ]);
  const body: LandingOverviewDTO = { siteSlug: site.slug, pages: pages.map((p) => toDTO(p, site.slug)), domains: domains.map(domainDTO), whatsappChannels: hooks, smsProvider: smsProviderName() };
  res.json(body);
});

landingPagesRouter.patch("/landing/site", requirePermission("campaigns:edit"), async (req, res) => {
  const { slug } = parse(landingSiteSlugSchema, req.body);
  const site = await ensureLandingSite(req.workspace!);
  if (site.slug !== slug) {
    const taken = await prisma.landingSite.findUnique({ where: { slug } });
    if (taken) throw conflict("That address is taken. Try another.");
    await prisma.landingSite.update({ where: { id: site.id }, data: { slug } });
    await log(req, "address_changed", site.id, slug);
  }
  res.json({ siteSlug: slug });
});

// ───────── Pages ─────────

landingPagesRouter.post("/landing/pages", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(createLandingPageSchema, req.body);
  await checkProperty(req, input.propertyId);
  if ((await prisma.landingPage.count({ where: { workspaceId: req.workspace!.id } })) >= LANDING_PAGES_MAX) throw badRequest(`A workspace can have up to ${LANDING_PAGES_MAX} landing pages.`);
  if (await prisma.landingPage.findFirst({ where: { workspaceId: req.workspace!.id, slug: input.slug } })) throw conflict("Another page already uses that address.");
  const site = await ensureLandingSite(req.workspace!);
  const page = await prisma.landingPage.create({
    data: { orgId: req.org!.id, workspaceId: req.workspace!.id, propertyId: input.propertyId ?? null, slug: input.slug, title: input.title, content: json(starterContent(input.template, input.title)), createdById: req.userId },
  });
  await log(req, "created", page.id, page.title);
  res.status(201).json(toDTO(page, site.slug));
});

landingPagesRouter.get("/landing/pages/:pageId", requirePermission("data:view"), async (req, res) => {
  const page = await pageOf(req);
  const site = await ensureLandingSite(req.workspace!);
  res.json(toDTO(page, site.slug));
});

landingPagesRouter.patch("/landing/pages/:pageId", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(updateLandingPageSchema, req.body);
  const page = await pageOf(req);
  if (input.propertyId !== undefined) await checkProperty(req, input.propertyId);
  if (input.slug && input.slug !== page.slug && (await prisma.landingPage.findFirst({ where: { workspaceId: req.workspace!.id, slug: input.slug } }))) throw conflict("Another page already uses that address.");
  const updated = await prisma.landingPage.update({
    where: { id: page.id },
    data: {
      ...(input.title ? { title: input.title } : {}),
      ...(input.slug ? { slug: input.slug } : {}),
      ...(input.propertyId !== undefined ? { propertyId: input.propertyId || null } : {}),
      ...(input.content ? { content: json(input.content) } : {}),
    },
  });
  if (input.propertyId !== undefined) {
    forgetLandingHosts(page.propertyId);
    forgetLandingHosts(updated.propertyId);
  }
  const site = await ensureLandingSite(req.workspace!);
  res.json(toDTO(updated, site.slug));
});

landingPagesRouter.post("/landing/pages/:pageId/publish", requirePermission("campaigns:edit"), async (req, res) => {
  const page = await pageOf(req);
  const content = contentOf(page);
  if (!content.blocks.length) throw badRequest("Add at least one block before publishing.");
  await checkPublishable(req, content);
  const updated = await prisma.landingPage.update({ where: { id: page.id }, data: { status: "published", published: json(content), publishedAt: new Date() } });
  forgetLandingHosts(page.propertyId);
  await log(req, "published", page.id, page.title);
  const site = await ensureLandingSite(req.workspace!);
  res.json(toDTO(updated, site.slug));
});

landingPagesRouter.post("/landing/pages/:pageId/unpublish", requirePermission("campaigns:edit"), async (req, res) => {
  const page = await pageOf(req);
  const updated = await prisma.landingPage.update({ where: { id: page.id }, data: { status: "draft" } });
  forgetLandingHosts(page.propertyId);
  await log(req, "unpublished", page.id, page.title);
  const site = await ensureLandingSite(req.workspace!);
  res.json(toDTO(updated, site.slug));
});

landingPagesRouter.delete("/landing/pages/:pageId", requirePermission("campaigns:edit"), async (req, res) => {
  const page = await pageOf(req);
  await prisma.landingPage.delete({ where: { id: page.id } });
  await prisma.landingDomain.updateMany({ where: { workspaceId: req.workspace!.id, homePageId: page.id }, data: { homePageId: null } });
  forgetLandingHosts(page.propertyId);
  await log(req, "deleted", page.id, page.title);
  res.status(204).end();
});

/** The draft (or the content sent) as HTML for the editor's preview frame: no scripts, forms inert. */
landingPagesRouter.post("/landing/pages/:pageId/preview", requirePermission("data:view"), async (req, res) => {
  const page = await pageOf(req);
  const body = req.body as { content?: unknown } | undefined;
  const content = body?.content ? parse(landingContentSchema, body.content) : contentOf(page);
  const site = await ensureLandingSite(req.workspace!);
  const html = renderLandingPage({
    pageId: page.id,
    title: page.title,
    content,
    canonicalUrl: pageUrl(site.slug, page.slug),
    baseUrl: process.env.WEB_URL ?? "",
    nonce: "preview",
    ts: issueRenderToken(page.id),
    property: null,
    preview: true,
  });
  res.json({ html });
});

landingPagesRouter.post("/landing/uploads", requirePermission("campaigns:edit"), imageUpload.single("file"), async (req, res) => {
  const file = req.file;
  if (!file) throw badRequest("Choose an image.");
  let kind: string | undefined;
  try {
    kind = imageSize(file.buffer).type;
  } catch {
    kind = undefined;
  }
  // The bytes decide the type, not the name or the browser's claim.
  const type = kind ? IMAGE_KINDS[kind] : undefined;
  if (!type) throw badRequest("Images must be PNG, JPG, WebP or GIF.");
  const stored = await putFile(makeKey(`landing/${req.org!.id}`, `image.${kind === "jpg" ? "jpg" : kind}`), file.buffer, type);
  res.status(201).json({ url: stored.url });
});

// ───────── A/B tests (the site's experiments) ─────────

landingPagesRouter.post("/landing/pages/:pageId/experiment", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(landingExperimentSchema, req.body);
  const page = await pageOf(req);
  if (page.status !== "published" || !page.propertyId) throw badRequest("Link the page to a tracked site and publish it before testing it.");
  const site = await ensureLandingSite(req.workspace!);
  let variant: { name: string; weight: number; redirect?: string; changes?: { selector: string; kind: "text"; value: string }[] };
  if (input.variantPageId) {
    const other = await prisma.landingPage.findFirst({ where: { id: input.variantPageId, workspaceId: req.workspace!.id, status: "published" } });
    if (!other || other.id === page.id) throw badRequest("Pick another published page as variant B.");
    if (other.propertyId !== page.propertyId) throw badRequest("Both pages must be linked to the same tracked site.");
    variant = { name: `B: ${other.title}`.slice(0, 40), weight: input.weight, redirect: pagePath(site.slug, other.slug) };
  } else {
    if (!input.changes.length) throw badRequest("Pick another page, or change a heading or button, for variant B.");
    const blocks = new Set(contentOf(page).blocks.map((b) => b.id));
    for (const c of input.changes) if (!blocks.has(c.blockId)) throw badRequest("That block is not on the page.");
    // Blocks carry data-block and data-part attributes, so these selectors always match the right element.
    variant = { name: "Variant B", weight: input.weight, changes: input.changes.map((c) => ({ selector: `[data-block="${c.blockId}"] [data-part="${c.part}"]`, kind: "text", value: c.value })) };
  }
  const checked = parse(createExperimentSchema, { name: input.name, path: pagePath(site.slug, page.slug), goal: input.goal, variants: [{ name: "Original", weight: 100 - input.weight }, variant] });
  if ((await prisma.siteExperiment.count({ where: { propertyId: page.propertyId, status: { not: "stopped" } } })) >= EXPERIMENTS_PER_SITE_MAX) throw badRequest(`A site can have ${EXPERIMENTS_PER_SITE_MAX} tests that are not stopped. Stop one you are done with.`);
  if (checked.goal.startsWith("goal:")) {
    const p = await prisma.siteProperty.findUniqueOrThrow({ where: { id: page.propertyId } });
    if (!((p.goals as { id: string }[] | null) ?? []).some((g) => g.id === checked.goal.slice(5))) throw badRequest("That goal no longer exists. Pick another.");
  }
  const x = await prisma.siteExperiment.create({
    data: {
      propertyId: page.propertyId,
      name: checked.name,
      path: checked.path,
      goal: checked.goal,
      variants: json(checked.variants.map((v, i) => ({ ...v, key: EXPERIMENT_VARIANT_KEYS[i]! }))),
      createdById: req.userId,
    },
  });
  await log(req, "experiment_created", page.id, `${page.title}: ${x.name}`);
  res.status(201).json({ id: x.id, propertyId: x.propertyId, path: x.path, status: x.status });
});

// ───────── Custom domains ─────────

/** DNS and HTTP checks, replaceable in tests. The HTTP check connects only to the public address it looked up. */
export const domainChecks = {
  async txt(name: string): Promise<string[]> {
    try {
      return (await resolveTxt(name)).map((parts) => parts.join(""));
    } catch {
      return [];
    }
  },
  async http(host: string, path: string): Promise<string> {
    const addresses = await lookup(host, { all: true }).catch(() => []);
    if (!addresses.length) throw new Error("The domain does not resolve yet.");
    if (addresses.some((a) => isPrivateAddress(a.address))) throw new Error("The domain points to a private address.");
    const target = addresses[0]!;
    return new Promise((resolve, reject) => {
      const r = http.get(
        { host, path, timeout: 5000, headers: { "User-Agent": "Ashniva-Verify/1" }, lookup: (_h, opts, cb) => (opts && (opts as { all?: boolean }).all ? (cb as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [target]) : cb(null, target.address, target.family)) },
        (resp) => {
          if (resp.statusCode !== 200) {
            resp.resume();
            return reject(new Error(`The file answered ${resp.statusCode}.`));
          }
          let body = "";
          resp.setEncoding("utf8");
          resp.on("data", (c: string) => {
            body += c;
            if (body.length > 1024) r.destroy();
          });
          resp.on("end", () => resolve(body.slice(0, 1024)));
        },
      );
      r.on("timeout", () => r.destroy(new Error("The domain did not answer in time.")));
      r.on("error", (e) => reject(e));
    });
  },
};

async function domainOf(req: Request) {
  const d = await prisma.landingDomain.findFirst({ where: { id: String(req.params.domainId), workspaceId: req.workspace!.id } });
  if (!d) throw notFound("Domain");
  return d;
}

async function checkHomePage(req: Request, homePageId: string | null | undefined) {
  if (!homePageId) return null;
  const p = await prisma.landingPage.findFirst({ where: { id: homePageId, workspaceId: req.workspace!.id } });
  if (!p) throw badRequest("Pick one of this workspace's pages.");
  return p.id;
}

landingPagesRouter.post("/landing/domains", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(landingDomainSchema, req.body);
  // Our own host and its subdomains are not a client's domain (*.localhost stays allowed for local testing).
  if (input.host === appHost() || (input.host.endsWith(`.${appHost()}`) && appHost() !== "localhost")) throw badRequest("Use your own domain.");
  if (isProd() && input.host.endsWith(".localhost")) throw badRequest("Use your own domain.");
  if ((await prisma.landingDomain.count({ where: { workspaceId: req.workspace!.id } })) >= LANDING_DOMAINS_MAX) throw badRequest(`A workspace can have up to ${LANDING_DOMAINS_MAX} domains.`);
  if (await prisma.landingDomain.findUnique({ where: { host: input.host } })) throw conflict("That domain is already added.");
  // A host is either a client portal or a landing pages domain, never both (proxy.ts tries the portal first).
  if (await prisma.portalDomain.findFirst({ where: { hostname: input.host, verifiedAt: { not: null } } })) throw conflict("That domain is already used for a client portal.");
  const d = await prisma.landingDomain.create({ data: { workspaceId: req.workspace!.id, host: input.host, token: randomToken(18), homePageId: await checkHomePage(req, input.homePageId) } });
  await log(req, "domain_added", d.id, d.host);
  res.status(201).json(domainDTO(d));
});

landingPagesRouter.patch("/landing/domains/:domainId", requirePermission("campaigns:edit"), async (req, res) => {
  const d = await domainOf(req);
  const homePageId = await checkHomePage(req, (req.body as { homePageId?: string | null } | undefined)?.homePageId ?? null);
  res.json(domainDTO(await prisma.landingDomain.update({ where: { id: d.id }, data: { homePageId } })));
});

landingPagesRouter.post("/landing/domains/:domainId/verify", requirePermission("campaigns:edit"), async (req, res) => {
  const d = await domainOf(req);
  const method = (req.body as { method?: string } | undefined)?.method === "http" ? "http" : "txt";
  const expected = `ashniva-verify=${d.token}`;
  let error: string | null = null;
  // Local testing: *.localhost names resolve to this machine without DNS, so outside production they need no proof.
  if (!isProd() && d.host.endsWith(".localhost")) error = null;
  else if (method === "txt") {
    const records = await domainChecks.txt(`${TXT_PREFIX}.${d.host}`);
    if (!records.some((r) => r.trim() === expected)) error = `No TXT record ${TXT_PREFIX}.${d.host} with ${expected} yet. DNS changes can take up to an hour.`;
  } else {
    try {
      const body = await domainChecks.http(d.host, HTTP_PATH);
      if (!body.includes(expected)) error = `http://${d.host}${HTTP_PATH} does not contain ${expected}.`;
    } catch (err) {
      error = err instanceof Error ? err.message.slice(0, 200) : "The domain could not be reached.";
    }
  }
  if (!error && (await prisma.portalDomain.findFirst({ where: { hostname: d.host, verifiedAt: { not: null } } }))) error = "That domain is already used for a client portal.";
  const updated = await prisma.landingDomain.update({
    where: { id: d.id },
    data: { lastCheckedAt: new Date(), lastError: error, ...(error ? {} : { verifiedAt: d.verifiedAt ?? new Date() }) },
  });
  if (!error) {
    forgetLandingHosts();
    await log(req, "domain_verified", d.id, d.host);
  }
  // Answered 200 either way: lastError says what is still missing.
  res.json(domainDTO(updated));
});

landingPagesRouter.delete("/landing/domains/:domainId", requirePermission("campaigns:edit"), async (req, res) => {
  const d = await domainOf(req);
  await prisma.landingDomain.delete({ where: { id: d.id } });
  forgetLandingHosts();
  await log(req, "domain_removed", d.id, d.host);
  res.status(204).end();
});

// ───────── Abandoned forms (partial leads) ─────────

landingPagesRouter.get("/landing/abandoned", requirePermission("data:view"), async (req, res) => {
  const rows = await prisma.lead.findMany({ where: { workspaceId: req.workspace!.id, isPartial: true }, orderBy: { createdTime: "desc" }, take: 200 });
  res.json(rows.map((l) => ({ id: l.id, email: l.email, phone: l.phone, source: l.source ?? PARTIAL_LEAD_SOURCE, fields: l.fields, status: l.status, createdTime: l.createdTime.toISOString() })));
});

/** Counts it as a real lead from now on (conversions and Lead ROI included). */
landingPagesRouter.post("/landing/abandoned/:leadId/promote", requirePermission("campaigns:edit"), async (req, res) => {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id, isPartial: true } });
  if (!lead) throw notFound("Lead");
  await prisma.lead.update({ where: { id: lead.id }, data: { isPartial: false } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead.partial_promoted", entityType: "lead", entityId: lead.id, entityName: lead.email ?? lead.phone ?? lead.id, ip: req.ip });
  res.json({ ok: true });
});

// ───────── A site's privacy settings: partial form capture, Google Consent Mode ─────────

async function siteOf(req: Request) {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw notFound("Site");
  return p;
}

const privacyDTO = (p: { partialCapture: string; consentMode: string }): SitePrivacyDTO => ({
  partialCapture: p.partialCapture as PartialCaptureMode,
  consentMode: p.consentMode as ConsentModeSetting,
  consentSnippet: consentDefaultsSnippet(p.consentMode as ConsentModeSetting),
});

landingPagesRouter.get("/site/properties/:propertyId/privacy", requirePermission("data:view"), async (req, res) => {
  res.json(privacyDTO(await siteOf(req)));
});

landingPagesRouter.patch("/site/properties/:propertyId/privacy", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(sitePrivacySchema, req.body);
  const p = await siteOf(req);
  const updated = await prisma.siteProperty.update({ where: { id: p.id }, data: { ...(input.partialCapture ? { partialCapture: input.partialCapture } : {}), ...(input.consentMode ? { consentMode: input.consentMode } : {}) } });
  forgetSiteProperty(p.publicKey);
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "site.privacy_updated", entityType: "site", entityId: p.id, entityName: `${p.name}: partial capture ${updated.partialCapture}, consent mode ${updated.consentMode}`, ip: req.ip });
  res.json(privacyDTO(updated));
});
