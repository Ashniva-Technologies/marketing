/**
 * White-label client portal (the client's side), served on an agency's verified domain only.
 * The host picks the organization (see lib/portal-host.ts); sessions started here are bound to
 * this host and organization and are refused everywhere else, and main-app sessions are refused here.
 * A client sees only workspaces the agency turned on for the portal and that their membership can open,
 * and only the dashboard cards the agency picked for each workspace.
 */
import { audit, getFile, hashPassword, isOrgLocked, keyFromUrl, leadStatusEventData, notify, stageColumns, queueLeadConversions, randomToken, sendMail, sha256, verifyPassword } from "@ashniva/core";
import { prisma, type ClientPortal, type Membership, type Organization, type Workspace } from "@ashniva/db";
import {
  canHidePoweredBy,
  hasAllWorkspaceAccess,
  maskContact,
  maskName,
  planHasFeature,
  portalLoginSchema,
  portalMagicLinkSchema,
  portalMagicTokenSchema,
  portalRangeQuery,
  siteLeadFeedbackSchema,
  type LeadRoiResponse,
  type PlanId,
  type PortalInfoDTO,
  type PortalMeDTO,
  type PortalSiteDTO,
  type PortalSummaryDTO,
  type PortalWidget,
  type SiteSharedLeadDTO,
  isQualifiedStage,
} from "@ashniva/shared";
import { portalBillingRouter } from "./portal-billing.routes"; // Client billing
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { HttpError, notFound, parse, unauthorized } from "../lib/errors";
import { logger } from "../lib/logger";
import { normalizeHost, portalOrigin } from "../lib/portal-host";
import { ACCESS_COOKIE, clearSessionCookies, endSession, rotateSession, startSession, verifyAccess } from "../lib/session";
import { leadRoiRouter } from "./lead-roi.routes";
import { portalWorkRouter } from "./portal-work.routes";
import { portalGoalsRouter } from "./portal-goals.routes"; // Client updates: monthly goals
import { portalMediaPlanRouter } from "./portal-media-plan.routes"; // Media plan
import { portalClientHealthRouter } from "./portal-client-health.routes"; // Feedback (NPS), change log, meeting decks
import { portalDashboardsRouter } from "./portal-dashboards.routes";
import { siteAnalyticsRouter } from "./site-analytics.routes";
import { SHARED_REPORTS } from "./site-share.routes";

export const portalRouter = Router();

const MAGIC_TTL_MS = 15 * 60 * 1000;
const DEFAULT_COLOR = "#e8704e";

const limiter = (limit: number, windowMs = 15 * 60 * 1000) =>
  rateLimit({
    windowMs,
    limit,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many attempts. Please wait a few minutes and try again." } },
  });
/** Sign-in: 100 tries per address per 15 minutes, and 10 per email address on this portal. */
const authLimiter = limiter(100);
const perEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => `${req.portal?.host ?? ""}|${String((req.body as { email?: unknown } | undefined)?.email ?? "").trim().toLowerCase()}`,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many attempts. Please wait a few minutes and try again." } },
});
const readLimiter = limiter(300, 60_000);
const askLimiter = limiter(120, 60_000);

// Equalizes login timing for unknown emails.
const DUMMY_HASH = await hashPassword(randomToken(16));

declare global {
  namespace Express {
    interface Request {
      portalCtx?: PortalCtx;
    }
  }
}

export interface PortalCtx {
  org: Organization;
  portal: ClientPortal;
  host: string;
}

const unavailable = () => new HttpError(404, "PORTAL_UNAVAILABLE", "This client portal isn't available.");

/** The portal of this request's host, when it is turned on and the plan includes it. */
async function loadPortal(req: Request, _res: Response, next: NextFunction) {
  if (!req.portal) throw unavailable();
  const org = await prisma.organization.findUnique({ where: { id: req.portal.orgId }, include: { clientPortal: true } });
  if (!org?.clientPortal?.enabled || !planHasFeature(org.plan as PlanId, "white_label") || isOrgLocked(org)) throw unavailable();
  const { clientPortal, ...rest } = org;
  req.portalCtx = { org: rest, portal: clientPortal, host: req.portal.host };
  next();
}

const appNameOf = (ctx: PortalCtx) => ctx.portal.appName || ctx.org.brandName || ctx.org.name;
const showsPoweredBy = (ctx: PortalCtx) => !(ctx.portal.hidePoweredBy && canHidePoweredBy(ctx.org.plan as PlanId));

// ───────── Caddy on-demand TLS "ask" (works on any host) ─────────

/** 200 only for a verified portal domain or a verified landing pages domain, so on-demand TLS never issues certificates for other names. */
portalRouter.get("/tls-ask", askLimiter, async (req, res) => {
  const domain = normalizeHost(String(req.query.domain ?? ""));
  const found = domain
    ? ((await prisma.portalDomain.findFirst({ where: { hostname: domain, verifiedAt: { not: null } }, select: { id: true } })) ??
      // Landing pages on a client's own domain (landing-pages.routes.ts) need certificates too.
      (await prisma.landingDomain.findFirst({ where: { host: domain, verifiedAt: { not: null } }, select: { id: true } })))
    : null;
  res.set("Cache-Control", "no-store");
  res.status(found ? 200 : 404).type("text/plain").send(found ? "ok" : "unknown domain");
});

portalRouter.use(readLimiter, loadPortal);
portalRouter.use((_req, res, next) => {
  res.set({ "X-Robots-Tag": "noindex", "Cache-Control": "no-store", "Referrer-Policy": "same-origin" });
  next();
});

// ───────── Branding (public) ─────────

portalRouter.get("/info", (req, res) => {
  const ctx = req.portalCtx!;
  const body: PortalInfoDTO = {
    appName: appNameOf(ctx),
    logoUrl: ctx.org.brandLogoUrl ? "/api/portal/brand/logo" : null,
    faviconUrl: ctx.portal.faviconUrl ? "/api/portal/brand/favicon" : null,
    color: ctx.org.brandColor || DEFAULT_COLOR,
    accentColor: ctx.portal.accentColor,
    supportEmail: ctx.portal.supportEmail,
    supportUrl: ctx.portal.supportUrl,
    poweredBy: showsPoweredBy(ctx),
    allowPassword: ctx.portal.allowPassword,
    allowMagicLink: ctx.portal.allowMagicLink,
  };
  res.json(body);
});

/** The installable app's manifest, in the agency's name and colours. */
portalRouter.get("/manifest.webmanifest", (req, res) => {
  const ctx = req.portalCtx!;
  const name = appNameOf(ctx);
  const icon = ctx.portal.faviconUrl ? "/api/portal/brand/favicon" : ctx.org.brandLogoUrl ? "/api/portal/brand/logo" : null;
  const iconType = (url: string | null) => (url && /\.jpe?g($|\?)/i.test(url) ? "image/jpeg" : "image/png");
  res.type("application/manifest+json").json({
    name,
    short_name: name.slice(0, 12),
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: ctx.org.brandColor || DEFAULT_COLOR,
    icons: icon
      ? [
          { src: icon, sizes: "192x192", type: iconType(ctx.portal.faviconUrl ?? ctx.org.brandLogoUrl), purpose: "any" },
          { src: icon, sizes: "512x512", type: iconType(ctx.portal.faviconUrl ?? ctx.org.brandLogoUrl), purpose: "any" },
        ]
      : [],
  });
});

/** Serves the portal organization's own logo or favicon, and nobody else's. */
async function sendBrandFile(res: Response, url: string | null, key: string | null) {
  if (!url) throw notFound("File");
  const storageKey = key ?? keyFromUrl(url);
  if (storageKey) {
    const file = await getFile(storageKey);
    if (file) {
      res.set({ "Content-Type": file.contentType, "Cache-Control": "public, max-age=300", "Content-Security-Policy": "default-src 'none'" });
      return void res.send(file.data);
    }
  }
  if (/^https:\/\//i.test(url)) return void res.redirect(302, url);
  throw notFound("File");
}

portalRouter.get("/brand/logo", async (req, res) => {
  const { org } = req.portalCtx!;
  await sendBrandFile(res, org.brandLogoUrl, org.brandLogoKey);
});

portalRouter.get("/brand/favicon", async (req, res) => {
  const { portal } = req.portalCtx!;
  await sendBrandFile(res, portal.faviconUrl, portal.faviconKey);
});

// ───────── Sign-in ─────────

/** Workspaces of the org this member may see in the portal, with each one's cards. */
async function portalWorkspacesFor(membership: Pick<Membership, "id" | "role" | "orgId">) {
  const rows = await prisma.portalWorkspace.findMany({
    where: {
      orgId: membership.orgId,
      enabled: true,
      workspace: {
        orgId: membership.orgId,
        archivedAt: null,
        ...(hasAllWorkspaceAccess(membership.role) ? {} : { members: { some: { membershipId: membership.id } } }),
      },
    },
    include: { workspace: true },
    orderBy: { workspace: { name: "asc" } },
  });
  return rows.map((r) => ({ workspace: r.workspace, widgets: r.widgets as PortalWidget[] }));
}

/** A member of the portal's organization who can see at least one portal workspace, or null. */
async function eligibleMember(orgId: string, userId: string) {
  const membership = await prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId } } });
  if (!membership) return null;
  return (await portalWorkspacesFor(membership)).length > 0 ? membership : null;
}

const badLogin = () => new HttpError(401, "INVALID_CREDENTIALS", "Incorrect email or password.");

portalRouter.post("/auth/login", authLimiter, perEmailLimiter, async (req, res) => {
  const ctx = req.portalCtx!;
  if (!ctx.portal.allowPassword) throw new HttpError(403, "PASSWORD_LOGIN_OFF", "Sign in with an emailed link instead.");
  const input = parse(portalLoginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw badLogin();
  // Same answer as a wrong password: the portal never says who is an agency's client.
  if (!(await eligibleMember(ctx.org.id, user.id))) throw badLogin();
  await startSession(req, res, user.id, { host: ctx.host, portalOrgId: ctx.org.id });
  res.status(204).end();
});

/** Emails a one-time sign-in link for this portal (same answer whether or not the address is a client). */
portalRouter.post("/auth/magic-link", authLimiter, perEmailLimiter, async (req, res) => {
  const ctx = req.portalCtx!;
  if (!ctx.portal.allowMagicLink) throw new HttpError(403, "MAGIC_LINK_OFF", "Sign in with your password instead.");
  const { email } = parse(portalMagicLinkSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user && (await eligibleMember(ctx.org.id, user.id))) {
    await sendPortalLink(req, ctx, user);
  } else {
    logger.info({ orgId: ctx.org.id }, "Portal sign-in link asked for an address that isn't a client of this portal");
  }
  res.status(204).end();
});

/** Sends a portal sign-in link in the agency's name and colours. Used by the portal and by the agency's "Send sign-in link". */
export async function sendPortalLink(req: Request, ctx: PortalCtx, user: { id: string; name: string; email: string }, origin = portalOrigin(req, ctx.host)) {
  const token = randomToken(32);
  await prisma.portalLoginToken.create({
    data: { userId: user.id, orgId: ctx.org.id, host: ctx.host, tokenHash: sha256(token), expiresAt: new Date(Date.now() + MAGIC_TTL_MS) },
  });
  const name = appNameOf(ctx);
  const support = ctx.portal.supportEmail ? ` Questions? Write to ${ctx.portal.supportEmail}.` : "";
  await sendMail({
    to: user.email,
    subject: `Your sign-in link for ${name}`,
    heading: `Sign in to ${escapeHtml(name)}`,
    body: `Hi ${escapeHtml(user.name)}, use the button below to sign in. The link works once and expires in 15 minutes. If you didn't ask for it, you can ignore this email.${escapeHtml(support)}`,
    cta: { label: "Sign in", url: `${origin}/magic?token=${token}` },
    brand: { name, color: ctx.org.brandColor, logoUrl: ctx.org.brandLogoUrl ? `${origin}/api/portal/brand/logo` : null },
    fromName: ctx.portal.emailSenderName || name,
  }).catch((err) => logger.error({ err, orgId: ctx.org.id }, "Portal sign-in email failed"));
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

portalRouter.post("/auth/magic", authLimiter, async (req, res) => {
  const ctx = req.portalCtx!;
  const { token } = parse(portalMagicTokenSchema, req.body);
  const record = await prisma.portalLoginToken.findUnique({ where: { tokenHash: sha256(token) } });
  // A link only works on the portal (host and organization) it was made for.
  if (!record || record.usedAt || record.expiresAt < new Date() || record.orgId !== ctx.org.id || record.host !== ctx.host) {
    throw new HttpError(400, "LINK_INVALID", "This sign-in link is invalid or has expired. Ask for a new one.");
  }
  const used = await prisma.portalLoginToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count === 0) throw new HttpError(400, "LINK_INVALID", "This sign-in link is invalid or has expired. Ask for a new one.");
  if (!(await eligibleMember(ctx.org.id, record.userId))) throw new HttpError(400, "LINK_INVALID", "This sign-in link is invalid or has expired. Ask for a new one.");
  // The link reached their inbox, so it proves they own the address.
  await prisma.user.updateMany({ where: { id: record.userId, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } });
  await startSession(req, res, record.userId, { host: ctx.host, portalOrgId: ctx.org.id });
  res.status(204).end();
});

portalRouter.post("/auth/refresh", async (req, res) => {
  const ctx = req.portalCtx!;
  try {
    await rotateSession(req, res, { host: ctx.host, portalOrgId: ctx.org.id });
  } catch (err) {
    clearSessionCookies(res);
    throw err;
  }
  res.status(204).end();
});

portalRouter.post("/auth/logout", async (req, res) => {
  await endSession(req, res);
  res.status(204).end();
});

// ───────── Signed-in portal ─────────

/** A live session started on this very portal host for this organization, by a member who still has portal access. */
async function requirePortalAuth(req: Request, res: Response, next: NextFunction) {
  const ctx = req.portalCtx!;
  const token = req.cookies?.[ACCESS_COOKIE] as string | undefined;
  if (!token) throw unauthorized();
  const claims = verifyAccess(token);
  const session = await prisma.session.findUnique({ where: { id: claims.sid }, select: { userId: true, revokedAt: true, host: true, portalOrgId: true } });
  if (!session || session.userId !== claims.sub || session.revokedAt || session.host !== ctx.host || session.portalOrgId !== ctx.org.id) {
    clearSessionCookies(res);
    throw unauthorized("Your session has ended. Please sign in again.");
  }
  const membership = await prisma.membership.findUnique({ where: { userId_orgId: { userId: claims.sub, orgId: ctx.org.id } } });
  if (!membership) {
    clearSessionCookies(res);
    throw unauthorized("You no longer have access to this portal.");
  }
  req.userId = claims.sub;
  req.sessionId = claims.sid;
  req.membership = membership;
  req.org = ctx.org;
  next();
}

portalRouter.get("/me", requirePortalAuth, async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! }, select: { id: true, name: true, email: true } });
  const list = await portalWorkspacesFor(req.membership!);
  const body: PortalMeDTO = {
    user,
    workspaces: list.map(({ workspace, widgets }) => ({ id: workspace.id, name: workspace.name, currency: workspace.currency, timezone: workspace.timezone, widgets })),
  };
  res.json(body);
});

declare global {
  namespace Express {
    interface Request {
      portalWidgets?: Set<PortalWidget>;
    }
  }
}

/** The workspace in :workspaceId, when it is in this portal and this member may see it. */
async function loadPortalWorkspace(req: Request, _res: Response, next: NextFunction) {
  const workspaceId = String(req.params.workspaceId);
  const found = (await portalWorkspacesFor(req.membership!)).find((w) => w.workspace.id === workspaceId);
  if (!found) throw notFound("Workspace");
  req.workspace = found.workspace as Workspace;
  req.portalWidgets = new Set(found.widgets);
  next();
}

const ws = Router({ mergeParams: true });
portalRouter.use("/w/:workspaceId", requirePortalAuth, loadPortalWorkspace, ws);
ws.use(portalBillingRouter); // Client billing: the client's invoices
ws.use(portalWorkRouter); // Approvals, requests and tasks (portal-work.routes.ts)
ws.use(portalDashboardsRouter); // Published dashboards shared to the portal
ws.use(portalGoalsRouter); // Monthly goals and progress (portal-goals.routes.ts)
ws.use(portalMediaPlanRouter); // Shared media plan (portal-media-plan.routes.ts)
ws.use(portalClientHealthRouter); // Feedback, change log and shared meeting decks (portal-client-health.routes.ts)

/** Runs a signed-in report handler as a read-only client of this workspace. */
function asClient(req: Request) {
  req.membership = { ...req.membership!, role: "CLIENT" } as Membership;
}

/** Spend, leads, cost per lead and Lead ROI: whichever of those cards the agency picked. */
ws.get("/summary", async (req, res, next) => {
  const w = req.portalWidgets!;
  if (!["spend", "leads", "cpl", "leadRoi"].some((k) => w.has(k as PortalWidget))) throw notFound("Report");
  const q = parse(portalRangeQuery, req.query);
  asClient(req);
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    if (res.statusCode >= 400) return json(body);
    const r = body as LeadRoiResponse;
    const shaped: PortalSummaryDTO = {
      from: r.from,
      to: r.to,
      currency: r.currency,
      spend: w.has("spend") ? r.totals.spend : null,
      leads: w.has("leads") ? { total: r.totals.leads, qualified: r.totals.qualified, won: r.totals.won } : null,
      cpl: w.has("cpl") ? r.totals.costPerLead : null,
      leadRoi: w.has("leadRoi")
        ? {
            revenue: r.totals.revenue,
            roas: r.totals.roas,
            campaigns: [...r.byCampaign]
              .sort((a, b) => b.spend - a.spend || b.leads - a.leads)
              .slice(0, 25)
              .map((c) => ({ name: c.name, platform: c.platform, spend: c.spend, leads: c.leads, won: c.won, revenue: c.revenue, costPerLead: c.costPerLead, roas: c.roas })),
          }
        : null,
    };
    return json(shaped);
  };
  req.url = `/lead-roi?from=${encodeURIComponent(q.from)}&to=${encodeURIComponent(q.to)}`;
  (leadRoiRouter as unknown as RequestHandler)(req, res, next);
});

const siteReportsFor = (w: Set<PortalWidget>): readonly string[] => (w.has("siteReports") ? SHARED_REPORTS : w.has("siteSummary") ? ["overview"] : []);

ws.get("/sites", async (req, res) => {
  if (siteReportsFor(req.portalWidgets!).length === 0) throw notFound("Report");
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId: req.workspace!.id, archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, domain: true } });
  const body: { sites: PortalSiteDTO[]; reports: readonly string[] } = { sites, reports: siteReportsFor(req.portalWidgets!) };
  res.json(body);
});

/** The website reports a client share link offers (never recordings, the live feed or a lead's details). */
ws.get("/sites/:propertyId/:report", async (req, res, next) => {
  const report = String(req.params.report);
  if (!siteReportsFor(req.portalWidgets!).includes(report)) throw notFound("Report");
  const property = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null }, select: { id: true } });
  if (!property) throw notFound("Site");
  asClient(req);
  const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  req.url = `/site/properties/${property.id}/${report}${qs}`;
  (siteAnalyticsRouter as unknown as RequestHandler)(req, res, next);
});

const SOURCE: Record<string, string> = { META: "Meta Ads", GOOGLE: "Google Ads", LINKEDIN: "LinkedIn Ads", CRM: "Website or CRM" };

/** Recent leads with the name and contact hidden, for good/bad feedback. */
ws.get("/leads", async (req, res) => {
  if (!req.portalWidgets!.has("leadFeedback")) throw notFound("Report");
  const rows = await prisma.lead.findMany({
    where: { workspaceId: req.workspace!.id, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const list: SiteSharedLeadDTO[] = rows.map((l) => ({
    id: l.id,
    createdAt: l.createdAt.toISOString(),
    who: maskName(l.name),
    contact: maskContact(l.email, l.phone),
    source: SOURCE[l.platform ?? "CRM"] ?? l.platform ?? "Other",
    campaign: l.campaignName,
    rating: isQualifiedStage(l.status) ? "good" : l.status === "LOST" ? "bad" : null,
    locked: (l.status === "WON" || l.status === "LOST" || l.status === "QUALIFIED") && !!l.statusUpdatedById,
    comment: l.clientComment,
  }));
  res.json(list);
});

ws.post("/leads/:leadId/feedback", authLimiter, async (req, res) => {
  if (!req.portalWidgets!.has("leadFeedback")) throw notFound("Report");
  const org = req.portalCtx!.org;
  if (isOrgLocked(org)) throw unavailable();
  const workspace = req.workspace!;
  const input = parse(siteLeadFeedbackSchema, req.body ?? {});
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: workspace.id } });
  if (!lead) throw notFound("Lead");

  // Same rule as a client share link: the team's own decisions stand.
  const mayMove = lead.status === "NEW" || lead.status === "CONTACTED" || (!lead.statusUpdatedById && (lead.status === "QUALIFIED" || lead.status === "LOST"));
  const status = input.rating === "good" ? "QUALIFIED" : input.rating === "bad" ? "LOST" : lead.status;
  const move = input.rating !== undefined && input.rating !== null && mayMove && status !== lead.status;
  const comment = input.comment === undefined ? lead.clientComment : input.comment || null;
  if (!move && comment === lead.clientComment) return void res.status(204).end();

  await prisma.$transaction([
    prisma.lead.update({
      where: { id: lead.id },
      data: { ...(move ? { ...stageColumns(lead, status, new Date(), status === "LOST" ? { reason: "OTHER", remarks: "Client rated as bad" } : undefined), status, statusUpdatedAt: new Date(), statusUpdatedById: null } : {}), clientComment: comment, clientCommentAt: new Date() },
    }),
    ...(move ? [prisma.leadStatusEvent.create({ data: leadStatusEventData(lead, lead.status, status, { via: `Client portal: ${req.portalCtx!.host}`, kind: "PORTAL", userId: null }) })] : []),
  ]);
  await audit({
    orgId: org.id,
    workspaceId: workspace.id,
    userId: req.userId,
    action: "lead.client_feedback",
    entityType: "lead",
    entityId: lead.id,
    entityName: lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || "Unnamed lead",
    changes: {
      ...(move ? { status: { from: lead.status, to: status } } : {}),
      ...(comment !== lead.clientComment ? { clientComment: { from: lead.clientComment, to: comment } } : {}),
      via: { from: null, to: `Client portal: ${req.portalCtx!.host}` },
    },
    ip: req.ip,
  });
  if (move) await queueLeadConversions([lead.id]).catch((err) => logger.error({ err, leadId: lead.id }, "Portal feedback conversion not queued"));
  await notify({
    orgId: org.id,
    workspaceId: workspace.id,
    type: "lead.client_feedback",
    title: `Your client ${move ? `marked a lead as ${input.rating}` : "commented on a lead"}`,
    body: `${maskName(lead.name)} (${lead.campaignName ?? "no campaign"})${comment ? `: “${comment}”` : ""}`,
    link: `/w/${workspace.id}/leads`,
    ctaLabel: "Open leads",
    roles: ["OWNER", "ADMIN", "MANAGER"],
  }).catch(() => undefined);
  res.status(204).end();
});
