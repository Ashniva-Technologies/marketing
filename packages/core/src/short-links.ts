/**
 * UTM link builder, short links and QR codes.
 *
 * A short link is /l/<code> on the app's own domain (SHORT_LINK_BASE_URL, else WEB_URL) or on the agency's verified
 * client-portal domain. A visit counts a click (per day) and is redirected to the page with its campaign tags. The
 * destination must be on one of the workspace's own hosts (tracked sites and their linked domains, verified landing
 * page domains, the app's landing pages) or on its explicit allowlist; this is checked when the link is saved and
 * again on every redirect, so a short link is never an open redirect.
 *
 * A QR code is a short link of kind QR with a place label (poster, flyer, hoarding): its visits are tagged
 * utm_medium=qr (unless the team picked another medium), which site analytics reads as the Offline channel, and
 * utm_content=<place>, so each placement shows apart. The code is drawn as SVG or PNG (print sizes at 300 dpi), with
 * an optional logo in the middle (error correction H).
 */
import { randomBytes } from "node:crypto";
import { prisma, Prisma, type ShortLink } from "@ashniva/db";
import {
  applyConvention,
  buildConventionUrl,
  checkConvention,
  checkUtm,
  DEFAULT_QR_OPTIONS,
  DEFAULT_UTM_CONVENTION,
  hostOfDomain,
  isAllowedRedirect,
  QR_DEFAULT_MEDIUM,
  qrPixels,
  readUtm,
  SHORT_LINK_PATH,
  type QrOptions,
  type QrPrintSize,
  type ShortLinkCreateInput,
  type ShortLinkDTO,
  type ShortLinkUpdateInput,
  type UtmAuditDTO,
  type UtmConvention,
  type UtmTags,
  type UtmTemplate,
} from "@ashniva/shared";
import QRCode from "qrcode";
import sharp from "sharp";
import { getFile } from "./storage";

export class ShortLinkError extends Error {}

/** The origin short links on the app's own domain use. */
export const shortLinkOrigin = () => (process.env.SHORT_LINK_BASE_URL || process.env.WEB_URL || "http://localhost:3100").replace(/\/$/, "");

const appHost = () => {
  try {
    return new URL(process.env.WEB_URL || "http://localhost:3100").hostname;
  } catch {
    return "localhost";
  }
};

export async function utmConventionOf(workspaceId: string): Promise<{ convention: UtmConvention; templates: UtmTemplate[]; allowedDomains: string[] }> {
  const s = await prisma.utmSettings.findUnique({ where: { workspaceId } });
  if (!s) return { convention: DEFAULT_UTM_CONVENTION, templates: [], allowedDomains: [] };
  return {
    convention: { allowedValues: (s.allowedValues ?? {}) as UtmConvention["allowedValues"], lowercase: s.lowercase, separator: s.separator as UtmConvention["separator"] },
    templates: (s.templates ?? []) as unknown as UtmTemplate[],
    allowedDomains: s.allowedDomains,
  };
}

/** Hosts a workspace's links may go to without being listed: its tracked sites (and linked domains), verified landing domains, the app's landing pages. */
export async function autoRedirectHosts(workspaceId: string): Promise<string[]> {
  const [sites, landing] = await Promise.all([
    prisma.siteProperty.findMany({ where: { workspaceId, archivedAt: null }, select: { domain: true, linkedDomains: true } }),
    prisma.landingDomain.findMany({ where: { workspaceId, verifiedAt: { not: null } }, select: { host: true } }),
  ]);
  const hosts = new Set<string>();
  for (const s of sites) for (const d of [s.domain, ...s.linkedDomains]) {
    const h = hostOfDomain(d);
    if (h) hosts.add(h);
  }
  for (const l of landing) {
    const h = hostOfDomain(l.host);
    if (h) hosts.add(h);
  }
  const app = hostOfDomain(appHost());
  if (app) hosts.add(app);
  return [...hosts];
}

export async function redirectHosts(workspaceId: string): Promise<string[]> {
  const [auto, { allowedDomains }] = await Promise.all([autoRedirectHosts(workspaceId), utmConventionOf(workspaceId)]);
  return [...new Set([...auto, ...allowedDomains])];
}

/** Verified portal domains of the org (short links can use them instead of the app's domain). */
export async function shortLinkDomains(orgId: string): Promise<string[]> {
  const rows = await prisma.portalDomain.findMany({ where: { orgId, verifiedAt: { not: null } }, select: { hostname: true } });
  return rows.map((r) => r.hostname);
}

/** The tags a link gets: QR codes default to utm_medium=qr and their place as utm_content. Cleaned the workspace's way. */
export function linkTags(input: { kind: "LINK" | "QR"; utm: UtmTags; location?: string | null }, c: UtmConvention): UtmTags {
  const tags: UtmTags = { ...input.utm };
  if (input.kind === "QR") {
    tags.medium = tags.medium?.trim() || QR_DEFAULT_MEDIUM;
    tags.source = tags.source?.trim() || "offline";
    if (!tags.content?.trim() && input.location?.trim()) tags.content = input.location;
  }
  const out: UtmTags = {};
  for (const [k, v] of Object.entries(tags) as [keyof UtmTags, string | undefined][]) if (v?.trim()) out[k] = applyConvention(v, c);
  return out;
}

const randomCode = () => {
  const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(7);
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
};

export function shortUrlOf(link: Pick<ShortLink, "code" | "domain">) {
  return `${link.domain ? `https://${link.domain}` : shortLinkOrigin()}${SHORT_LINK_PATH}${link.code}`;
}

export function toShortLinkDTO(l: ShortLink, c: UtmConvention): ShortLinkDTO {
  const utm = (l.utm ?? {}) as UtmTags;
  return {
    id: l.id,
    code: l.code,
    kind: l.kind === "QR" ? "QR" : "LINK",
    name: l.name,
    destination: l.destination,
    utm,
    targetUrl: l.targetUrl,
    shortUrl: shortUrlOf(l),
    domain: l.domain,
    location: l.location,
    qrOptions: l.kind === "QR" ? { ...DEFAULT_QR_OPTIONS, ...((l.qrOptions ?? {}) as Partial<QrOptions>) } : null,
    hasLogo: Boolean(l.logoKey),
    clicks: l.clicks,
    lastClickAt: l.lastClickAt?.toISOString() ?? null,
    archived: Boolean(l.archivedAt),
    createdAt: l.createdAt.toISOString(),
    issues: checkConvention(utm, c).filter((i) => i.code !== "required" || l.kind === "LINK"),
  };
}

interface Ctx {
  orgId: string;
  workspaceId: string;
  userId?: string | null;
}

/** Builds and checks the target address. Throws ShortLinkError with a message for the person. */
async function target(ctx: Ctx, input: { destination: string; utm: UtmTags; kind: "LINK" | "QR"; location?: string | null; domain?: string | null }) {
  const { convention } = await utmConventionOf(ctx.workspaceId);
  const destination = /^https?:\/\//i.test(input.destination) ? input.destination : `https://${input.destination}`;
  const utm = linkTags(input, convention);
  const url = buildConventionUrl(destination, utm, convention);
  if (!url) throw new ShortLinkError("Enter a full page address, like https://acme.com/offer.");
  const hosts = await redirectHosts(ctx.workspaceId);
  if (!isAllowedRedirect(url, hosts)) {
    throw new ShortLinkError("Links can only go to this workspace's own sites: a tracked site, a verified landing page domain, or a domain added under Allowed domains.");
  }
  if (input.domain) {
    const domains = await shortLinkDomains(ctx.orgId);
    if (!domains.includes(input.domain)) throw new ShortLinkError("That domain isn't a verified portal domain of your agency.");
  }
  return { destination, utm, url, convention };
}

export async function createShortLink(ctx: Ctx, input: ShortLinkCreateInput): Promise<ShortLink> {
  const t = await target(ctx, input);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = input.code ?? randomCode();
    try {
      return await prisma.shortLink.create({
        data: {
          orgId: ctx.orgId,
          workspaceId: ctx.workspaceId,
          code,
          kind: input.kind,
          name: input.name,
          destination: t.destination,
          utm: t.utm as Prisma.InputJsonValue,
          targetUrl: t.url,
          domain: input.domain || null,
          location: input.location?.trim() || null,
          qrOptions: input.kind === "QR" ? ({ ...DEFAULT_QR_OPTIONS, ...input.qrOptions } as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          createdById: ctx.userId ?? null,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        if (input.code) throw new ShortLinkError("That short code is taken. Pick another.");
        continue;
      }
      throw err;
    }
  }
  throw new ShortLinkError("Couldn't make a unique code. Try again.");
}

export async function updateShortLink(ctx: Ctx, link: ShortLink, input: ShortLinkUpdateInput): Promise<ShortLink> {
  const kind = link.kind === "QR" ? "QR" : "LINK";
  const changesTarget = input.destination !== undefined || input.utm !== undefined || input.location !== undefined || input.domain !== undefined;
  const t = changesTarget
    ? await target(ctx, {
        destination: input.destination ?? link.destination,
        // The stored tags already carry the QR defaults; a change starts from what the person sent.
        utm: input.utm ?? ((link.utm ?? {}) as UtmTags),
        kind,
        location: input.location === undefined ? link.location : input.location,
        domain: input.domain === undefined ? link.domain : input.domain,
      })
    : null;
  return prisma.shortLink.update({
    where: { id: link.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(t ? { destination: t.destination, utm: t.utm as Prisma.InputJsonValue, targetUrl: t.url } : {}),
      ...(input.domain !== undefined ? { domain: input.domain || null } : {}),
      ...(input.location !== undefined ? { location: input.location?.trim() || null } : {}),
      ...(input.qrOptions && kind === "QR" ? { qrOptions: { ...DEFAULT_QR_OPTIONS, ...input.qrOptions } as unknown as Prisma.InputJsonValue } : {}),
      ...(input.archived !== undefined ? { archivedAt: input.archived ? (link.archivedAt ?? new Date()) : null } : {}),
    },
  });
}

/** Clicks that are not people: link previews, crawlers, uptime checks. */
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|skype|linkedin|embedly|curl|wget|python-requests|headless|monitor|pingdom/i;

export type ResolveOutcome = { status: "redirect"; url: string; linkId: string } | { status: "gone" } | { status: "not_found" };

/**
 * The address a short link sends a visitor to. `host` is the browser's host: a link on a portal domain resolves only
 * there (and on the app's domain), and a portal domain resolves only its own org's links.
 */
export async function resolveShortLink(code: string, host: string, portalOrgId: string | null): Promise<ResolveOutcome> {
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(code)) return { status: "not_found" };
  const link = await prisma.shortLink.findUnique({ where: { code } });
  if (!link) return { status: "not_found" };
  if (portalOrgId && link.orgId !== portalOrgId) return { status: "not_found" };
  if (link.domain && portalOrgId && link.domain !== host) return { status: "not_found" };
  if (link.archivedAt) return { status: "gone" };
  const ws = await prisma.workspace.findUnique({ where: { id: link.workspaceId }, select: { archivedAt: true } });
  if (!ws || ws.archivedAt) return { status: "gone" };
  // Checked again on every visit: a site removed or a domain taken off the list stops its links at once.
  if (!isAllowedRedirect(link.targetUrl, await redirectHosts(link.workspaceId))) return { status: "gone" };
  return { status: "redirect", url: link.targetUrl, linkId: link.id };
}

/** Counts one click (scan), unless it came from a bot or a link preview. */
export async function recordShortLinkClick(linkId: string, userAgent: string | undefined, at = new Date()) {
  if (!userAgent || BOT_UA.test(userAgent)) return false;
  const day = at.toISOString().slice(0, 10);
  await prisma.$transaction([
    prisma.shortLink.update({ where: { id: linkId }, data: { clicks: { increment: 1 }, lastClickAt: at } }),
    prisma.$executeRaw`INSERT INTO short_link_daily ("linkId", date, clicks) VALUES (${linkId}, ${day}::date, 1)
      ON CONFLICT ("linkId", date) DO UPDATE SET clicks = short_link_daily.clicks + 1`,
  ]);
  return true;
}

// ───────── QR codes ─────────

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The QR code of a link as SVG, with its logo in the middle when it has one and asked for it. */
export async function qrSvg(link: ShortLink): Promise<string> {
  const opts = { ...DEFAULT_QR_OPTIONS, ...((link.qrOptions ?? {}) as Partial<QrOptions>) };
  let logo: { data: Buffer; contentType: string } | null = null;
  if (opts.logo && link.logoKey) logo = await getFile(link.logoKey).catch(() => null);
  const svg = await QRCode.toString(shortUrlOf(link), {
    type: "svg",
    // A logo hides part of the code: the highest error correction keeps it readable.
    errorCorrectionLevel: logo ? "H" : opts.errorCorrection,
    margin: 4,
    color: { dark: opts.dark, light: opts.light },
  });
  if (!logo) return svg;
  const size = Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)?.[1] ?? 0);
  if (!size) return svg;
  // About a fifth of the width (H recovers up to 30% of the code), on a plain pad so the logo stays clear of modules.
  const box = Math.round(size * 0.22);
  const pos = (size - box) / 2;
  const href = `data:${logo.contentType};base64,${logo.data.toString("base64")}`;
  const overlay = `<rect x="${pos - 0.5}" y="${pos - 0.5}" width="${box + 1}" height="${box + 1}" rx="1" fill="${escapeAttr(opts.light)}"/><image x="${pos}" y="${pos}" width="${box}" height="${box}" preserveAspectRatio="xMidYMid meet" href="${escapeAttr(href)}"/>`;
  return svg.replace(/<\/svg>\s*$/, `${overlay}</svg>`);
}

/** PNG at a print size (300 dpi; very large prints at 150 dpi). */
export async function qrPng(link: ShortLink, size: QrPrintSize): Promise<Buffer> {
  const px = qrPixels(size);
  const svg = await qrSvg(link);
  return sharp(Buffer.from(svg), { density: 300 }).resize(px, px, { kernel: "nearest" }).png().toBuffer();
}

// ───────── Checking live ads' addresses ─────────

/** Live ads whose final URL is missing, broken, untagged or against the naming rules. */
export async function auditCampaignUrls(workspaceId: string): Promise<UtmAuditDTO> {
  const { convention } = await utmConventionOf(workspaceId);
  const hosts = await autoRedirectHosts(workspaceId);
  const ads = await prisma.ad.findMany({
    where: { status: "ACTIVE", campaign: { adAccount: { workspaceId } } },
    select: { id: true, name: true, finalUrl: true, campaign: { select: { name: true, platform: true } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const rows: UtmAuditDTO["rows"] = [];
  for (const a of ads) {
    const problems: string[] = [];
    if (!a.finalUrl) problems.push("No final URL synced for this ad.");
    else {
      let ok = true;
      try {
        const u = new URL(a.finalUrl);
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
        if (u.protocol === "http:") problems.push("The address is not https.");
      } catch {
        ok = false;
        problems.push("The final URL is not a valid web address.");
      }
      if (ok) {
        for (const i of checkUtm(a.finalUrl)) if (i.severity === "error" || i.code !== "invalid_url") problems.push(i.message);
        const tags = readUtm(a.finalUrl);
        if (Object.keys(tags).length) for (const i of checkConvention(tags, convention)) if (i.code !== "required") problems.push(i.message);
        if (hosts.length && !isAllowedRedirect(a.finalUrl, hosts)) problems.push("The page is not on a tracked site, so visits from this ad aren't measured.");
      }
    }
    if (problems.length) rows.push({ adId: a.id, adName: a.name, campaignName: a.campaign.name, platform: a.campaign.platform, finalUrl: a.finalUrl, problems: [...new Set(problems)] });
  }
  return { adsChecked: ads.length, rows };
}
