/**
 * Public links and embeds for dashboards: /api/public/dashboards/:token. No sign-in.
 * The viewer's range and filters are clamped by what the link allows, and a password-protected link needs a pass
 * from /unlock (an HMAC-signed, expiring value) on every data request.
 */
import { queryWidgets, todayIn, renderDashboardPdf, runWidget, dashboardRange, signPass, studioToCsv, verifyPass, verifyPassword, StudioError } from "@ashniva/core";
import { prisma, type Dashboard, type DashboardShare } from "@ashniva/db";
import {
  BRAND,
  dashboardDocSchema,
  parseControls,
  planHasFeature,
  unlockSchema,
  widgetDataQuery,
  type DashboardDoc,
  type PlanId,
  type PublicDashboardDTO,
  type PublicDashboardMetaDTO,
} from "@ashniva/shared";
import { Router, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { HttpError, notFound, parse } from "../lib/errors";

export const publicDashboardsRouter = Router();

const limiter = (limit: number, windowMs: number) =>
  rateLimit({ windowMs, limit, keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""), standardHeaders: "draft-8", legacyHeaders: false, message: { error: { code: "RATE_LIMITED", message: "Too many requests. Please wait and try again." } } });
const unlockLimiter = limiter(10, 15 * 60_000);
const readLimiter = limiter(240, 60_000);
const PASS_TTL = 12 * 60 * 60_000;
const DAY = 86_400_000;

interface Loaded {
  share: DashboardShare;
  dashboard: Dashboard;
  doc: DashboardDoc;
  workspace: { id: string; name: string; currency: string; timezone: string };
  org: { id: string; plan: string; name: string | null; brandName: string | null; brandColor: string | null; brandLogoUrl: string | null; reportFooter: string | null };
}

async function load(req: Request): Promise<Loaded> {
  const token = String(req.params.token);
  const share = token.length >= 20 ? await prisma.dashboardShare.findUnique({ where: { token } }) : null;
  // One answer for unknown, revoked and expired links, so a token can't be probed for state.
  if (!share || share.revokedAt || (share.expiresAt && share.expiresAt < new Date())) throw notFound("Dashboard");
  const dashboard = await prisma.dashboard.findFirst({ where: { id: share.dashboardId, archivedAt: null } });
  if (!dashboard || dashboard.publishedVersion == null) throw notFound("Dashboard");
  const [version, workspace, org] = await Promise.all([
    prisma.dashboardVersion.findUnique({ where: { dashboardId_version: { dashboardId: dashboard.id, version: dashboard.publishedVersion } } }),
    prisma.workspace.findUniqueOrThrow({ where: { id: dashboard.workspaceId }, select: { id: true, name: true, currency: true, timezone: true } }),
    prisma.organization.findUniqueOrThrow({ where: { id: dashboard.orgId }, select: { id: true, plan: true, name: true, brandName: true, brandColor: true, brandLogoUrl: true, reportFooter: true } }),
  ]);
  if (!version) throw notFound("Dashboard");
  // A plan that no longer has dashboards, or no longer has embeds, stops the link from working.
  if (!planHasFeature(org.plan as PlanId, "dashboards")) throw notFound("Dashboard");
  if (share.kind === "embed" && !planHasFeature(org.plan as PlanId, "white_label")) throw notFound("Dashboard");
  return { share, dashboard, doc: dashboardDocSchema.parse(version.doc), workspace, org };
}

const brandingOf = (org: Loaded["org"]): PublicDashboardMetaDTO["branding"] =>
  planHasFeature(org.plan as PlanId, "white_label")
    ? { name: org.brandName || org.name || BRAND.name, color: org.brandColor || "#3b5bdb", logoUrl: org.brandLogoUrl, footer: org.reportFooter }
    : { name: org.name || BRAND.name, color: "#3b5bdb", logoUrl: null, footer: null };

/** A protected link needs a valid pass; the pass comes in the x-share-pass header (or ?p= for downloads). */
function requireUnlocked(req: Request, l: Loaded) {
  if (!l.share.passwordHash) return;
  const pass = (req.header("x-share-pass") ?? (typeof req.query.p === "string" ? req.query.p : undefined)) || undefined;
  if (!verifyPass(`dash:${l.share.id}`, pass)) throw new HttpError(401, "PASSWORD_REQUIRED", "This link needs its password.");
}

/** Embeds only work from the sites the owner listed; the browser's frame-ancestors header does the enforcing. */
function frameHeaders(res: Response, l: Loaded) {
  res.setHeader("X-Robots-Tag", "noindex");
  res.setHeader("Cache-Control", "no-store");
  if (l.share.kind === "embed" && l.share.embedOrigins.length) res.setHeader("X-Embed-Origins", l.share.embedOrigins.join(" "));
}

/** The range this link lets the viewer see: the dashboard's own when fixed, else theirs within the lookback. */
function viewRange(l: Loaded, q: { from?: string; to?: string }) {
  if (l.share.rangePolicy !== "within") return dashboardRange(l.doc, l.workspace.timezone);
  const r = dashboardRange(l.doc, l.workspace.timezone, q);
  const today = todayIn(l.workspace.timezone);
  const earliest = new Date(Date.parse(`${today}T00:00:00Z`) - l.share.maxLookbackDays * DAY).toISOString().slice(0, 10);
  if (r.from < earliest || r.to > today) return dashboardRange(l.doc, l.workspace.timezone);
  return r;
}

const controlsFor = (l: Loaded, c: string | undefined) => (l.share.allowFilters ? parseControls(c) : {});

publicDashboardsRouter.get("/:token", readLimiter, async (req, res) => {
  const l = await load(req);
  frameHeaders(res, l);
  const meta: PublicDashboardMetaDTO = { name: l.dashboard.name, requiresPassword: Boolean(l.share.passwordHash), branding: brandingOf(l.org) };
  const q = parse(widgetDataQuery.pick({ from: true, to: true }), req.query);
  if (l.share.passwordHash) {
    const pass = req.header("x-share-pass");
    if (!verifyPass(`dash:${l.share.id}`, pass)) return void res.json(meta);
  }
  await prisma.dashboardShare.update({ where: { id: l.share.id }, data: { viewCount: { increment: 1 }, lastViewedAt: new Date() } });
  const body: PublicDashboardDTO = {
    ...meta,
    doc: l.doc,
    workspaceName: l.workspace.name,
    currency: l.workspace.currency,
    range: viewRange(l, q),
    rangePolicy: l.share.rangePolicy as "fixed" | "within",
    maxLookbackDays: l.share.maxLookbackDays,
    allowFilters: l.share.allowFilters,
  };
  res.json(body);
});

publicDashboardsRouter.post("/:token/unlock", unlockLimiter, async (req, res) => {
  const l = await load(req);
  const { password } = parse(unlockSchema, req.body);
  if (!l.share.passwordHash) return void res.json({ pass: null });
  if (!(await verifyPassword(password, l.share.passwordHash))) throw new HttpError(401, "WRONG_PASSWORD", "That password isn't right.");
  res.json({ pass: signPass(`dash:${l.share.id}`, PASS_TTL) });
});

publicDashboardsRouter.get("/:token/widgets/:widgetId/data", readLimiter, async (req, res) => {
  const l = await load(req);
  requireUnlocked(req, l);
  frameHeaders(res, l);
  const q = parse(widgetDataQuery, req.query);
  const widget = queryWidgets(l.doc).find((w) => w.id === req.params.widgetId);
  if (!widget) throw notFound("Widget");
  const r = viewRange(l, q);
  try {
    res.json(await runWidget(l.workspace, l.doc, widget, { from: r.from, to: r.to, controls: controlsFor(l, q.c), page: q.page }));
  } catch (e) {
    if (e instanceof StudioError) throw new HttpError(400, "STUDIO_ERROR", e.message);
    throw e;
  }
});

publicDashboardsRouter.get("/:token/widgets/:widgetId/csv", readLimiter, async (req, res) => {
  const l = await load(req);
  requireUnlocked(req, l);
  const q = parse(widgetDataQuery, req.query);
  const widget = queryWidgets(l.doc).find((w) => w.id === req.params.widgetId);
  if (!widget) throw notFound("Widget");
  const r = viewRange(l, q);
  const result = await runWidget(l.workspace, l.doc, widget, { from: r.from, to: r.to, controls: controlsFor(l, q.c) });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${(widget.title || "widget").replace(/[^\w.-]+/g, "_")}.csv"`);
  res.send(studioToCsv(result));
});

publicDashboardsRouter.get("/:token/pdf", limiter(20, 60_000), async (req, res) => {
  const l = await load(req);
  requireUnlocked(req, l);
  const q = parse(widgetDataQuery, req.query);
  const r = viewRange(l, q);
  const controls = controlsFor(l, q.c);
  const results = new Map<string, Awaited<ReturnType<typeof runWidget>> | null>();
  await Promise.all(
    queryWidgets(l.doc).map(async (w) => {
      results.set(w.id, await runWidget(l.workspace, l.doc, w, { from: r.from, to: r.to, controls }).catch(() => null));
    }),
  );
  const pdf = await renderDashboardPdf({ name: l.dashboard.name, workspaceName: l.workspace.name, range: r, branding: brandingOf(l.org), doc: l.doc, results });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${l.dashboard.name.replace(/[^\w.-]+/g, "_")}.pdf"`);
  res.send(pdf);
});

/** The sites allowed to frame an embed. The web app reads this to set frame-ancestors; it reveals nothing but those origins. */
publicDashboardsRouter.get("/:token/origins", readLimiter, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const l = await load(req);
    res.json({ origins: l.share.kind === "embed" ? l.share.embedOrigins.map((o) => new URL(o).origin) : [] });
  } catch {
    res.json({ origins: [] });
  }
});
