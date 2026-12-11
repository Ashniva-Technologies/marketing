/**
 * The agency's side of the white-label client portal: branding, custom domains (verified by a DNS
 * TXT record), which workspaces are in the portal and which cards their clients see.
 * Mounted at /api/orgs/:orgId/portal after requireAuth and loadOrg.
 */
import { resolveTxt } from "node:dns/promises";
import { EntitlementError, assertFeature, audit, deleteFile, keyFromUrl, makeKey, putFile, randomToken } from "@ashniva/core";
import { prisma, type ClientPortal, type PortalDomain } from "@ashniva/db";
import {
  DEFAULT_PORTAL_WIDGETS,
  MAX_PORTAL_DOMAINS,
  PORTAL_TXT_VALUE_PREFIX,
  canHidePoweredBy,
  hasAllWorkspaceAccess,
  normalizeHostname,
  planHasFeature,
  portalDomainSchema,
  portalHostnameProblem,
  portalSettingsSchema,
  portalTxtName,
  portalTxtValue,
  portalWorkspaceSchema,
  type PlanId,
  type PortalAdminDTO,
  type PortalDomainDTO,
  type PortalSettingsDTO,
  type PortalWidget,
} from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { config, isProd } from "../config";
import { badRequest, conflict, notFound, parse } from "../lib/errors";
import { appHosts, forgetPortalHost } from "../lib/portal-host";
import { isPngOrJpeg, logoUpload } from "../lib/upload";
import { requireActivePlanForWrites, requirePermission } from "../middleware/auth";
import { sendPortalLink } from "./portal.routes";

export const portalAdminRouter = Router({ mergeParams: true });
portalAdminRouter.use(requirePermission("org:update"), requireActivePlanForWrites);

/** Swapped in tests so DNS checks need no network. */
export const portalDns = { resolveTxt: (name: string) => resolveTxt(name) };

const toSettings = (p: ClientPortal | null): PortalSettingsDTO => ({
  enabled: p?.enabled ?? false,
  appName: p?.appName ?? null,
  faviconUrl: p?.faviconUrl ?? null,
  accentColor: p?.accentColor ?? null,
  emailSenderName: p?.emailSenderName ?? null,
  supportEmail: p?.supportEmail ?? null,
  supportUrl: p?.supportUrl ?? null,
  hidePoweredBy: p?.hidePoweredBy ?? false,
  allowPassword: p?.allowPassword ?? true,
  allowMagicLink: p?.allowMagicLink ?? true,
});

const appHost = () => new URL(config().WEB_URL).hostname;

const toDomain = (d: PortalDomain): PortalDomainDTO => ({
  id: d.id,
  hostname: d.hostname,
  verified: !!d.verifiedAt,
  verifiedAt: d.verifiedAt?.toISOString() ?? null,
  lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
  lastError: d.lastError,
  txtName: portalTxtName(d.hostname),
  txtValue: portalTxtValue(d.verificationToken),
  cnameTarget: appHost(),
});

/** Development only: *.localhost names can be used without DNS (browsers send them to this machine). */
const isDevLocal = (hostname: string) => !isProd() && hostname.endsWith(".localhost");

portalAdminRouter.get("/", async (req, res) => {
  const org = req.org!;
  const [portal, domains, workspaces, configs, members] = await Promise.all([
    prisma.clientPortal.findUnique({ where: { orgId: org.id } }),
    prisma.portalDomain.findMany({ where: { orgId: org.id }, orderBy: { createdAt: "asc" } }),
    prisma.workspace.findMany({ where: { orgId: org.id, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.portalWorkspace.findMany({ where: { orgId: org.id } }),
    prisma.membership.findMany({ where: { orgId: org.id }, include: { user: { select: { name: true, email: true } }, workspaces: { select: { workspaceId: true } } } }),
  ]);
  const byWs = new Map(configs.map((c) => [c.workspaceId, c]));
  const enabledIds = new Set(configs.filter((c) => c.enabled).map((c) => c.workspaceId));
  const allIds = workspaces.map((w) => w.id);
  const body: PortalAdminDTO = {
    settings: toSettings(portal),
    available: planHasFeature(org.plan as PlanId, "white_label"),
    canHidePoweredBy: canHidePoweredBy(org.plan as PlanId),
    branding: { name: org.brandName || org.name, color: org.brandColor, logoUrl: org.brandLogoUrl },
    domains: domains.map(toDomain),
    workspaces: workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      enabled: byWs.get(w.id)?.enabled ?? false,
      widgets: (byWs.get(w.id)?.widgets as PortalWidget[] | undefined) ?? DEFAULT_PORTAL_WIDGETS,
    })),
    clients: members
      .map((m) => ({
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        workspaceIds: (hasAllWorkspaceAccess(m.role) ? allIds : m.workspaces.map((w) => w.workspaceId)).filter((id) => enabledIds.has(id)),
      }))
      .filter((m) => m.workspaceIds.length > 0)
      // Clients first, then the team (who can also open the portal to check it).
      .sort((a, b) => Number(b.role === "CLIENT") - Number(a.role === "CLIENT") || a.name.localeCompare(b.name)),
  };
  res.json(body);
});

portalAdminRouter.put("/settings", async (req, res) => {
  const org = req.org!;
  assertFeature(org, "white_label");
  const input = parse(portalSettingsSchema, req.body);
  if (input.hidePoweredBy && !canHidePoweredBy(org.plan as PlanId)) {
    throw new EntitlementError("FEATURE_LOCKED", "Removing “Powered by” is available on the Agency plan.");
  }
  if (!input.allowPassword && !input.allowMagicLink) throw badRequest("Keep at least one way to sign in.");
  const data = {
    enabled: input.enabled,
    appName: input.appName,
    accentColor: input.accentColor,
    emailSenderName: input.emailSenderName,
    supportEmail: input.supportEmail,
    supportUrl: input.supportUrl,
    hidePoweredBy: input.hidePoweredBy,
    allowPassword: input.allowPassword,
    allowMagicLink: input.allowMagicLink,
  };
  const portal = await prisma.clientPortal.upsert({ where: { orgId: org.id }, create: { orgId: org.id, ...data }, update: data });
  await audit({ orgId: org.id, userId: req.userId, action: "portal.updated", entityType: "organization", entityId: org.id, entityName: org.name, changes: { enabled: { from: null, to: portal.enabled } } });
  res.json(toSettings(portal));
});

const FAVICON_MAX = 512 * 1024;

portalAdminRouter.post("/favicon", logoUpload.single("file"), async (req, res) => {
  const org = req.org!;
  assertFeature(org, "white_label");
  const file = req.file;
  if (!file) throw badRequest("Choose an icon file.");
  if (!["image/png", "image/jpeg"].includes(file.mimetype) || !isPngOrJpeg(file.buffer)) throw badRequest("Icons must be PNG or JPG (a square PNG of 512×512 works best).");
  if (file.size > FAVICON_MAX) throw badRequest("Icons must be under 512 KB.");
  const before = await prisma.clientPortal.findUnique({ where: { orgId: org.id } });
  const stored = await putFile(makeKey(`branding/${org.id}`, file.originalname), file.buffer, file.mimetype);
  const portal = await prisma.clientPortal.upsert({
    where: { orgId: org.id },
    create: { orgId: org.id, faviconUrl: stored.url, faviconKey: stored.key },
    update: { faviconUrl: stored.url, faviconKey: stored.key },
  });
  const oldKey = before?.faviconKey ?? keyFromUrl(before?.faviconUrl);
  if (oldKey) await deleteFile(oldKey).catch(() => undefined);
  await audit({ orgId: org.id, userId: req.userId, action: "portal.favicon_updated", entityType: "organization", entityId: org.id, entityName: org.name });
  res.json(toSettings(portal));
});

portalAdminRouter.delete("/favicon", async (req, res) => {
  const org = req.org!;
  const before = await prisma.clientPortal.findUnique({ where: { orgId: org.id } });
  if (before?.faviconUrl) {
    await prisma.clientPortal.update({ where: { orgId: org.id }, data: { faviconUrl: null, faviconKey: null } });
    const key = before.faviconKey ?? keyFromUrl(before.faviconUrl);
    if (key) await deleteFile(key).catch(() => undefined);
  }
  res.status(204).end();
});

// ───────── Domains ─────────

portalAdminRouter.post("/domains", async (req, res) => {
  const org = req.org!;
  assertFeature(org, "white_label");
  const { hostname: raw } = parse(portalDomainSchema, req.body);
  const hostname = normalizeHostname(raw);
  if (!hostname) throw badRequest("Enter a domain like reports.youragency.com.", { hostname: ["Enter a domain like reports.youragency.com."] });
  const problem = portalHostnameProblem(hostname, appHosts(), !isProd());
  if (problem) throw badRequest(problem, { hostname: [problem] });
  if ((await prisma.portalDomain.count({ where: { orgId: org.id } })) >= MAX_PORTAL_DOMAINS) throw badRequest(`You can add up to ${MAX_PORTAL_DOMAINS} domains.`);
  if (await prisma.portalDomain.findFirst({ where: { hostname, orgId: org.id } })) throw conflict("This domain is already added.");
  if (await prisma.portalDomain.findFirst({ where: { hostname, verifiedAt: { not: null } } })) throw conflict("This domain is already in use by another account.");
  // A host is either a portal or a landing pages domain, never both.
  if (await prisma.landingDomain.findFirst({ where: { host: hostname, verifiedAt: { not: null } } })) throw conflict("This domain is already used for landing pages.");
  const domain = await prisma.portalDomain.create({ data: { orgId: org.id, hostname, verificationToken: randomToken(18) } });
  await audit({ orgId: org.id, userId: req.userId, action: "portal.domain_added", entityType: "portal_domain", entityId: domain.id, entityName: hostname });
  res.status(201).json(toDomain(domain));
});

async function findDomain(orgId: string, id: string) {
  const d = await prisma.portalDomain.findFirst({ where: { id, orgId } });
  if (!d) throw notFound("Domain");
  return d;
}

/** Looks up _ashniva-portal.<domain> TXT and marks the domain verified when the token is there. */
portalAdminRouter.post("/domains/:domainId/verify", async (req, res) => {
  const org = req.org!;
  assertFeature(org, "white_label");
  const domain = await findDomain(org.id, String(req.params.domainId));
  const expected = portalTxtValue(domain.verificationToken);
  let error: string | null = null;
  if (!isDevLocal(domain.hostname)) {
    try {
      const records = (await portalDns.resolveTxt(portalTxtName(domain.hostname))).map((chunks) => chunks.join("").trim());
      if (!records.includes(expected)) {
        error = records.some((r) => r.startsWith(PORTAL_TXT_VALUE_PREFIX))
          ? "The TXT record has a different value. Copy the value shown here exactly."
          : "We couldn't find the TXT record yet. DNS changes can take up to an hour; try again later.";
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      error = code === "ENOTFOUND" || code === "ENODATA" ? "We couldn't find the TXT record yet. DNS changes can take up to an hour; try again later." : "The DNS lookup failed. Try again in a few minutes.";
    }
  }
  if (!error) {
    const taken = await prisma.portalDomain.findFirst({ where: { hostname: domain.hostname, verifiedAt: { not: null }, orgId: { not: org.id } } });
    if (taken) error = "This domain is already in use by another account.";
    else if (await prisma.landingDomain.findFirst({ where: { host: domain.hostname, verifiedAt: { not: null } } })) error = "This domain is already used for landing pages.";
  }
  const updated = await prisma.portalDomain.update({
    where: { id: domain.id },
    data: { lastCheckedAt: new Date(), lastError: error, ...(error ? {} : { verifiedAt: domain.verifiedAt ?? new Date() }) },
  });
  forgetPortalHost(domain.hostname);
  if (!error && !domain.verifiedAt) {
    await audit({ orgId: org.id, userId: req.userId, action: "portal.domain_verified", entityType: "portal_domain", entityId: domain.id, entityName: domain.hostname });
  }
  res.json(toDomain(updated));
});

portalAdminRouter.delete("/domains/:domainId", async (req, res) => {
  const org = req.org!;
  const domain = await findDomain(org.id, String(req.params.domainId));
  await prisma.$transaction([
    prisma.portalDomain.delete({ where: { id: domain.id } }),
    // Everyone signed in on that domain is signed out, and unused links die.
    prisma.session.updateMany({ where: { host: domain.hostname, portalOrgId: org.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.portalLoginToken.updateMany({ where: { host: domain.hostname, orgId: org.id, usedAt: null }, data: { usedAt: new Date() } }),
  ]);
  forgetPortalHost(domain.hostname);
  await audit({ orgId: org.id, userId: req.userId, action: "portal.domain_removed", entityType: "portal_domain", entityId: domain.id, entityName: domain.hostname });
  res.status(204).end();
});

// ───────── Workspaces and cards ─────────

portalAdminRouter.put("/workspaces/:workspaceId", async (req, res) => {
  const org = req.org!;
  assertFeature(org, "white_label");
  const input = parse(portalWorkspaceSchema, req.body);
  const workspace = await prisma.workspace.findFirst({ where: { id: String(req.params.workspaceId), orgId: org.id, archivedAt: null } });
  if (!workspace) throw notFound("Workspace");
  const widgets = [...new Set(input.widgets)];
  const row = await prisma.portalWorkspace.upsert({
    where: { workspaceId: workspace.id },
    create: { workspaceId: workspace.id, orgId: org.id, enabled: input.enabled, widgets },
    update: { enabled: input.enabled, widgets },
  });
  await audit({ orgId: org.id, workspaceId: workspace.id, userId: req.userId, action: "portal.workspace_updated", entityType: "workspace", entityId: workspace.id, entityName: workspace.name, changes: { enabled: { from: null, to: row.enabled }, widgets: { from: null, to: widgets } } });
  res.json({ id: workspace.id, name: workspace.name, enabled: row.enabled, widgets: row.widgets });
});

// ───────── Sign-in link for a client ─────────

const sendLinkSchema = z.object({ userId: z.string().min(1), domainId: z.string().min(1).optional() });

/** Emails a member a one-time sign-in link to the portal (on the first verified domain, or the one picked). */
portalAdminRouter.post("/send-link", async (req, res) => {
  const org = req.org!;
  assertFeature(org, "white_label");
  const input = parse(sendLinkSchema, req.body);
  const portal = await prisma.clientPortal.findUnique({ where: { orgId: org.id } });
  if (!portal?.enabled) throw badRequest("Turn the portal on first.");
  if (!portal.allowMagicLink) throw badRequest("Sign-in links are turned off for this portal.");
  const domain = await prisma.portalDomain.findFirst({
    where: { orgId: org.id, verifiedAt: { not: null }, ...(input.domainId ? { id: input.domainId } : {}) },
    orderBy: { verifiedAt: "asc" },
  });
  if (!domain) throw badRequest("Verify a domain first.");
  const membership = await prisma.membership.findUnique({ where: { userId_orgId: { userId: input.userId, orgId: org.id } }, include: { user: true, workspaces: true } });
  if (!membership) throw notFound("Member");
  const enabled = await prisma.portalWorkspace.findMany({ where: { orgId: org.id, enabled: true, workspace: { archivedAt: null } }, select: { workspaceId: true } });
  const visible = hasAllWorkspaceAccess(membership.role) ? enabled : enabled.filter((e) => membership.workspaces.some((w) => w.workspaceId === e.workspaceId));
  if (visible.length === 0) throw badRequest("This member can't see any workspace in the portal. Turn on one of their workspaces first.");
  const origin = isProd() ? `https://${domain.hostname}` : `${new URL(config().WEB_URL).protocol}//${domain.hostname}${new URL(config().WEB_URL).port ? `:${new URL(config().WEB_URL).port}` : ""}`;
  await sendPortalLink(req, { org, portal, host: domain.hostname }, membership.user, origin);
  await audit({ orgId: org.id, userId: req.userId, action: "portal.link_sent", entityType: "user", entityId: membership.userId, entityName: membership.user.email });
  res.status(204).end();
});
