/**
 * UTM link builder, short links and QR codes (workspace side), and the public redirect.
 * Workspace routes (under /api/workspaces/:workspaceId): seeing needs data:view; making and changing links and the
 * naming rules needs campaigns:edit; the redirect allowlist needs integrations:manage (it widens where links may go).
 * Public: GET /api/public/l/:code (mounted before the portal-host guard, so agency portal domains can serve their links).
 */
import {
  audit,
  auditCampaignUrls,
  autoRedirectHosts,
  createShortLink,
  makeKey,
  parseSalesCsv,
  putFile,
  qrPng,
  qrSvg,
  recordShortLinkClick,
  resolveShortLink,
  shortLinkDomains,
  shortLinkOrigin,
  ShortLinkError,
  toShortLinkDTO,
  updateShortLink,
  utmConventionOf,
} from "@ashniva/core";
import { prisma, Prisma } from "@ashniva/db";
import {
  BUILTIN_UTM_TEMPLATES,
  can,
  hostOfDomain,
  QR_PRINT_SIZES,
  SHORT_LINK_BULK_MAX,
  shortLinkCreateSchema,
  shortLinkUpdateSchema,
  utmSettingsSchema,
  type QrPrintSize,
  type Role,
  type ShortLinkBulkResultDTO,
  type ShortLinkStatsDTO,
  type UtmSettingsDTO,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { imageSize } from "image-size";
import multer from "multer";
import { z } from "zod";
import { badRequest, forbidden, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { portalOrgForHost, requestHost } from "../lib/portal-host";

export const shortLinksRouter = Router({ mergeParams: true });

const logoUpload = multer({ storage: multer.memoryStorage(), defParamCharset: "utf8", limits: { fileSize: 512 * 1024, files: 1 } });

function linkError(err: unknown): never {
  if (err instanceof ShortLinkError) throw badRequest(err.message);
  throw err;
}

async function settingsDTO(req: Request): Promise<UtmSettingsDTO> {
  const workspaceId = req.workspace!.id;
  const [s, auto, domains] = await Promise.all([utmConventionOf(workspaceId), autoRedirectHosts(workspaceId), shortLinkDomains(req.org!.id)]);
  return { convention: s.convention, templates: s.templates, builtinTemplates: BUILTIN_UTM_TEMPLATES, allowedDomains: s.allowedDomains, autoDomains: auto, shortDomains: domains, appOrigin: shortLinkOrigin() };
}

shortLinksRouter.get("/utm/settings", requirePermission("data:view"), async (req, res) => {
  res.json(await settingsDTO(req));
});

shortLinksRouter.put("/utm/settings", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(utmSettingsSchema, req.body);
  const workspaceId = req.workspace!.id;
  const before = await utmConventionOf(workspaceId);
  let allowedDomains: string[] | undefined;
  if (input.allowedDomains) {
    allowedDomains = [];
    for (const d of input.allowedDomains) {
      const h = hostOfDomain(d);
      if (!h) throw badRequest(`"${d}" is not a domain.`);
      if (!allowedDomains.includes(h)) allowedDomains.push(h);
    }
    const changed = allowedDomains.join(",") !== before.allowedDomains.join(",");
    if (changed && !can(req.membership!.role as Role, "integrations:manage")) throw forbidden("Only owners and admins can change where links may redirect.");
  }
  const data = {
    ...(input.convention ? { allowedValues: input.convention.allowedValues as Prisma.InputJsonValue, lowercase: input.convention.lowercase, separator: input.convention.separator } : {}),
    ...(input.templates ? { templates: input.templates as unknown as Prisma.InputJsonValue } : {}),
    ...(allowedDomains ? { allowedDomains } : {}),
  };
  await prisma.utmSettings.upsert({ where: { workspaceId }, create: { workspaceId, ...data }, update: data });
  const after = await utmConventionOf(workspaceId);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (JSON.stringify(before.convention) !== JSON.stringify(after.convention)) changes.convention = { from: before.convention, to: after.convention };
  if (JSON.stringify(before.templates) !== JSON.stringify(after.templates)) changes.templates = { from: before.templates.length, to: after.templates.length };
  if (before.allowedDomains.join(",") !== after.allowedDomains.join(",")) changes.allowedDomains = { from: before.allowedDomains, to: after.allowedDomains };
  if (Object.keys(changes).length) await audit({ orgId: req.org!.id, workspaceId, userId: req.userId, action: "utm.settings_changed", entityType: "utm", entityId: workspaceId, entityName: "UTM naming rules", changes, ip: req.ip });
  res.json(await settingsDTO(req));
});

/** Live ads whose final URL is missing, broken or badly tagged. */
shortLinksRouter.get("/utm/audit", requirePermission("data:view"), async (req, res) => {
  res.json(await auditCampaignUrls(req.workspace!.id));
});

// ───────── Links ─────────

shortLinksRouter.get("/links", requirePermission("data:view"), async (req, res) => {
  const q = parse(z.object({ kind: z.enum(["LINK", "QR"]).optional(), archived: z.enum(["true", "false"]).optional() }), req.query);
  const { convention } = await utmConventionOf(req.workspace!.id);
  const rows = await prisma.shortLink.findMany({
    where: { workspaceId: req.workspace!.id, ...(q.kind ? { kind: q.kind } : {}), archivedAt: q.archived === "true" ? { not: null } : null },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  res.json(rows.map((r) => toShortLinkDTO(r, convention)));
});

async function linkOf(req: Request) {
  const l = await prisma.shortLink.findFirst({ where: { id: String(req.params.linkId), workspaceId: req.workspace!.id } });
  if (!l) throw notFound("Link");
  return l;
}

const ctxOf = (req: Request) => ({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId ?? null });

shortLinksRouter.post("/links", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(shortLinkCreateSchema, req.body);
  const link = await createShortLink(ctxOf(req), input).catch(linkError);
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: link.kind === "QR" ? "qr_code.created" : "short_link.created", entityType: "short_link", entityId: link.id, entityName: link.name, changes: { target: { from: null, to: link.targetUrl } }, ip: req.ip });
  res.status(201).json(toShortLinkDTO(link, (await utmConventionOf(req.workspace!.id)).convention));
});

shortLinksRouter.patch("/links/:linkId", requirePermission("campaigns:edit"), async (req, res) => {
  const link = await linkOf(req);
  const input = parse(shortLinkUpdateSchema, req.body);
  const saved = await updateShortLink(ctxOf(req), link, input).catch(linkError);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (saved.targetUrl !== link.targetUrl) changes.target = { from: link.targetUrl, to: saved.targetUrl };
  if (saved.name !== link.name) changes.name = { from: link.name, to: saved.name };
  if (Boolean(saved.archivedAt) !== Boolean(link.archivedAt)) changes.archived = { from: Boolean(link.archivedAt), to: Boolean(saved.archivedAt) };
  if (saved.location !== link.location) changes.location = { from: link.location, to: saved.location };
  if (Object.keys(changes).length) await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "short_link.updated", entityType: "short_link", entityId: link.id, entityName: saved.name, changes, ip: req.ip });
  res.json(toShortLinkDTO(saved, (await utmConventionOf(req.workspace!.id)).convention));
});

shortLinksRouter.get("/links/:linkId/stats", requirePermission("data:view"), async (req, res) => {
  const link = await linkOf(req);
  const days = await prisma.shortLinkDaily.findMany({ where: { linkId: link.id, date: { gte: new Date(Date.now() - 90 * 86_400_000) } }, orderBy: { date: "asc" } });
  res.json({ link: toShortLinkDTO(link, (await utmConventionOf(req.workspace!.id)).convention), days: days.map((d) => ({ date: d.date.toISOString().slice(0, 10), clicks: d.clicks })) } satisfies ShortLinkStatsDTO);
});

/** Bulk create from CSV text: name, destination, source, medium, campaign, content, term, kind, location, code. */
shortLinksRouter.post("/links/bulk", requirePermission("campaigns:edit"), async (req, res) => {
  const { csv } = parse(z.object({ csv: z.string().min(1, "Paste or upload the CSV.").max(900_000) }), req.body);
  let table;
  try {
    table = parseSalesCsv(csv);
  } catch (err) {
    throw badRequest(err instanceof Error ? err.message : "The CSV could not be read.");
  }
  if (table.rows.length > SHORT_LINK_BULK_MAX) throw badRequest(`At most ${SHORT_LINK_BULK_MAX} links at a time.`);
  const lower = new Map(table.headers.map((h) => [h.toLowerCase().replace(/^utm_/, ""), h]));
  if (!lower.has("destination") && !lower.has("url")) throw badRequest("The CSV needs a destination column (the page address).");
  const out: ShortLinkBulkResultDTO = { created: 0, errors: [] };
  const ctx = ctxOf(req);
  for (const [i, row] of table.rows.entries()) {
    const get = (k: string) => {
      const h = lower.get(k);
      const v = h ? row[h] : undefined;
      return typeof v === "string" && v.trim() ? v.trim() : undefined;
    };
    const parsed = shortLinkCreateSchema.safeParse({
      name: get("name") ?? get("campaign") ?? `Link ${i + 1}`,
      destination: get("destination") ?? get("url") ?? "",
      utm: { source: get("source"), medium: get("medium"), campaign: get("campaign"), content: get("content"), term: get("term") },
      kind: (get("kind") ?? "LINK").toUpperCase() === "QR" ? "QR" : "LINK",
      location: get("location") ?? null,
      ...(get("code") ? { code: get("code") } : {}),
    });
    if (!parsed.success) {
      out.errors.push({ row: i + 2, message: parsed.error.issues[0]?.message ?? "Invalid row." });
      continue;
    }
    try {
      await createShortLink(ctx, parsed.data);
      out.created++;
    } catch (err) {
      if (err instanceof ShortLinkError) out.errors.push({ row: i + 2, message: err.message });
      else throw err;
    }
  }
  if (out.created) await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "short_link.bulk_created", entityType: "short_link", entityName: `${out.created} links`, changes: { created: { from: null, to: out.created } }, ip: req.ip });
  res.json(out);
});

/** Logo for the middle of a QR code: PNG or JPG, up to 512 KB. */
shortLinksRouter.post("/links/:linkId/logo", requirePermission("campaigns:edit"), logoUpload.single("file"), async (req, res) => {
  const link = await linkOf(req);
  if (link.kind !== "QR") throw badRequest("Only QR codes have a logo.");
  if (!req.file) throw badRequest("Choose an image.");
  let kind: string | undefined;
  try {
    kind = imageSize(req.file.buffer).type;
  } catch {
    kind = undefined;
  }
  if (kind !== "png" && kind !== "jpg") throw badRequest("The logo must be a PNG or JPG.");
  const stored = await putFile(makeKey(`qr/${req.org!.id}`, `logo.${kind}`), req.file.buffer, kind === "png" ? "image/png" : "image/jpeg");
  const saved = await prisma.shortLink.update({ where: { id: link.id }, data: { logoKey: stored.key, qrOptions: { ...((link.qrOptions ?? {}) as object), logo: true } } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "short_link.updated", entityType: "short_link", entityId: link.id, entityName: link.name, changes: { logo: { from: Boolean(link.logoKey), to: true } }, ip: req.ip });
  res.json(toShortLinkDTO(saved, (await utmConventionOf(req.workspace!.id)).convention));
});

const fileName = (name: string) => name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "qr-code";

shortLinksRouter.get("/links/:linkId/qr.svg", requirePermission("data:view"), async (req, res) => {
  const link = await linkOf(req);
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src data:; style-src 'unsafe-inline'");
  if (req.query.download === "1") res.setHeader("Content-Disposition", `attachment; filename="${fileName(link.name)}.svg"`);
  res.send(await qrSvg(link));
});

shortLinksRouter.get("/links/:linkId/qr.png", requirePermission("data:view"), async (req, res) => {
  const link = await linkOf(req);
  const size = parse(z.object({ size: z.enum(QR_PRINT_SIZES.map((s) => s.id) as [QrPrintSize, ...QrPrintSize[]]).default("flyer") }), req.query).size;
  res.setHeader("Content-Type", "image/png");
  if (req.query.download === "1") res.setHeader("Content-Disposition", `attachment; filename="${fileName(link.name)}-${size}.png"`);
  res.send(await qrPng(link, size));
});

// ───────── Public redirect ─────────

export const shortLinkPublicRouter = Router();

const PAGE = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;color:#222"><main style="max-width:28rem;text-align:center"><h1 style="font-size:1.25rem">${title}</h1><p>${body}</p></main></body></html>`;

shortLinkPublicRouter.get("/:code", async (req, res) => {
  // The web app's /l/<code> handler passes the browser's host; a direct call uses its own.
  const host = (req.get("x-short-host") ?? requestHost(req)).toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  const portalOrg = await portalOrgForHost(host);
  const out = await resolveShortLink(String(req.params.code), host, portalOrg);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  res.setHeader("Referrer-Policy", "no-referrer-when-downgrade");
  if (out.status !== "redirect") {
    res.status(out.status === "gone" ? 410 : 404).type("html").send(PAGE("This link isn't active", "The link may have been turned off or mistyped. Ask whoever shared it for a new one."));
    return;
  }
  if (req.method === "GET") await recordShortLinkClick(out.linkId, req.get("user-agent")).catch((err) => console.error("[links] click not counted", err));
  res.redirect(302, out.url);
});
