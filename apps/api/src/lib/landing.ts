/**
 * Landing pages: shared helpers for the editor routes, the public routes and the collector.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { randomToken, sha256 } from "@ashniva/core";
import { prisma, type LeadSource, type SiteProperty, type Workspace } from "@ashniva/db";
import { LANDING_LEAD_SOURCE, LANDING_MIN_FILL_SECONDS, LANDING_PATH_PREFIX, PARTIAL_LEAD_NAME, PARTIAL_LEAD_SOURCE } from "@ashniva/shared";
import { config } from "../config";

const hmacKey = (purpose: string) => createHmac("sha256", config().TOKEN_ENCRYPTION_KEY).update(`landing:${purpose}:v1`).digest();
const sign = (purpose: string, value: string) => createHmac("sha256", hmacKey(purpose)).update(value).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ───────── Time to submit ─────────

/** `<render ms>.<signature>`: the page was rendered for this page id at that time. */
export function issueRenderToken(pageId: string, now = Date.now()) {
  return `${now}.${sign("ts", `${pageId}|${now}`).slice(0, 22)}`;
}

/** "ok", "fast" (sent sooner than a person can fill a form) or "bad" (forged, other page, or over a day old). */
export function checkRenderToken(pageId: string, token: string, now = Date.now()): "ok" | "fast" | "bad" {
  const m = /^(\d{13})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return "bad";
  const at = Number(m[1]);
  if (!same(m[2]!, sign("ts", `${pageId}|${at}`).slice(0, 22))) return "bad";
  if (at > now + 5_000 || now - at > 86_400_000) return "bad";
  return now - at < LANDING_MIN_FILL_SECONDS * 1000 ? "fast" : "ok";
}

// ───────── Codes ─────────

export const hashOtp = (otpId: string, code: string) => sign("otp", `${otpId}|${code}`);
export const hashIp = (ip: string | undefined) => sign("ip", ip ?? "").slice(0, 32);

// ───────── Addresses ─────────

/** The host the app's public pages are served on (WEB_URL). */
export const appHost = () => new URL(config().WEB_URL).hostname.toLowerCase();
export const pagePath = (siteSlug: string, slug: string) => `${LANDING_PATH_PREFIX}/${siteSlug}/${slug}`;
export const pageUrl = (siteSlug: string, slug: string) => `${config().WEB_URL.replace(/\/$/, "")}${pagePath(siteSlug, slug)}`;

/** The workspace's pages address (/p/<slug>), made the first time it is needed from the workspace's own slug. */
export async function ensureLandingSite(workspace: Pick<Workspace, "id" | "slug">) {
  const found = await prisma.landingSite.findUnique({ where: { workspaceId: workspace.id } });
  if (found) return found;
  const base = (workspace.slug.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "pages").slice(0, 40);
  for (let i = 0; i < 6; i++) {
    const slug = i === 0 ? base : `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
    try {
      return await prisma.landingSite.create({ data: { workspaceId: workspace.id, slug } });
    } catch {
      const again = await prisma.landingSite.findUnique({ where: { workspaceId: workspace.id } });
      if (again) return again;
    }
  }
  throw new Error("Could not pick a pages address");
}

// ───────── Collector: events from our landing pages ─────────

const originCache = new Map<string, { hosts: Set<string>; expires: number }>();

/**
 * Hosts a site's events may also come from because its landing pages live there: our own pages host (while the
 * site has a published landing page) and the workspace's verified custom domains. Cached for 30 seconds.
 */
export async function landingHosts(property: Pick<SiteProperty, "id" | "workspaceId">): Promise<Set<string>> {
  const hit = originCache.get(property.id);
  if (hit && hit.expires > Date.now()) return hit.hosts;
  const [pages, domains] = await Promise.all([
    prisma.landingPage.count({ where: { propertyId: property.id, status: "published" } }),
    prisma.landingDomain.findMany({ where: { workspaceId: property.workspaceId, verifiedAt: { not: null } }, select: { host: true } }),
  ]);
  const hosts = new Set<string>();
  if (pages > 0) {
    hosts.add(appHost());
    for (const d of domains) hosts.add(d.host);
  }
  if (originCache.size > 2000) originCache.clear();
  originCache.set(property.id, { hosts, expires: Date.now() + 30_000 });
  return hosts;
}

export const forgetLandingHosts = (propertyId?: string | null) => (propertyId ? originCache.delete(propertyId) : originCache.clear());

export async function landingOriginAllowed(origin: string | undefined, property: Pick<SiteProperty, "id" | "workspaceId">): Promise<boolean> {
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return (await landingHosts(property)).has(host);
}

// ───────── A/B tests on custom domains ─────────

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

/**
 * How a site's landing page addresses map onto the workspace's verified custom domains, for A/B tests: a test of
 * /p/<site>/<slug> also runs at <domain>/<slug> (and at <domain>/ when that page is the domain's home page), and a
 * split-URL variant /p/<site>/<other> sends custom-domain visitors to /<other> on the same domain. Null when the
 * workspace has no pages address or no verified domain.
 */
export async function landingAddressMap(workspaceId: string) {
  const [site, domains] = await Promise.all([
    prisma.landingSite.findUnique({ where: { workspaceId }, select: { slug: true } }),
    prisma.landingDomain.findMany({ where: { workspaceId, verifiedAt: { not: null } }, select: { host: true, homePageId: true }, orderBy: { host: "asc" } }),
  ]);
  if (!site || !domains.length) return null;
  const homeIds = domains.map((d) => d.homePageId).filter((id): id is string => !!id);
  const homes = homeIds.length ? await prisma.landingPage.findMany({ where: { id: { in: homeIds }, workspaceId }, select: { id: true, slug: true } }) : [];
  const slugOf = new Map(homes.map((h) => [h.id, h.slug]));
  const prefix = pagePath(site.slug, "");
  const hosts = domains.map((d) => ({ host: d.host, home: d.homePageId ? (slugOf.get(d.homePageId) ?? null) : null }));

  /** The page slug of one of our /p/<site>/<slug> addresses (a path, or a full address on the app's host), else null. */
  const slugIn = (address: string): { slug: string; search: string } | null => {
    let url: URL;
    try {
      url = new URL(address, config().WEB_URL);
    } catch {
      return null;
    }
    if (url.hostname.toLowerCase() !== appHost() || !url.pathname.startsWith(prefix)) return null;
    const slug = url.pathname.slice(prefix.length).replace(/\/+$/, "");
    return SLUG_RE.test(slug) ? { slug, search: url.search } : null;
  };
  return {
    /** "<host><path>" addresses of the page at `path` on the custom domains (empty when it is not one of our pages) */
    aliases(path: string): string[] {
      const hit = slugIn(path);
      if (!hit) return [];
      return hosts.flatMap((d) => [`${d.host}/${hit.slug}`, ...(d.home === hit.slug ? [`${d.host}/`] : [])]);
    },
    /** A variant's redirect to another of our pages, as a path on whichever custom domain the visitor is on */
    redirect(address: string): string | null {
      const hit = slugIn(address);
      return hit ? `/${hit.slug}${hit.search}` : null;
    },
  };
}

// ───────── Leads ─────────

/** The workspace's "Landing page" lead source (its key is never shown; leads come in through the page's own form). */
export async function landingLeadSource(workspace: { id: string; orgId: string }): Promise<LeadSource> {
  const found = await prisma.leadSource.findFirst({ where: { workspaceId: workspace.id, kind: "LANDING", revokedAt: null } });
  if (found) return found;
  const key = `lp_internal_${randomToken(24)}`;
  return prisma.leadSource.create({ data: { orgId: workspace.orgId, workspaceId: workspace.id, name: LANDING_LEAD_SOURCE, kind: "LANDING", keyPrefix: "landing", keyHash: sha256(key) } });
}

/** Contact keys for matching a person across leads. */
export function contactWhere(email: string | null, phone: string | null) {
  const or: { email?: { equals: string; mode: "insensitive" }; phone?: { in: string[] } }[] = [];
  if (email) or.push({ email: { equals: email, mode: "insensitive" } });
  if (phone) or.push({ phone: { in: [phone, `+${phone}`, phone.slice(-10)] } });
  return or;
}

/**
 * Records (or refreshes) an "Abandoned form" lead. Skipped when the same person is already a real lead of the
 * workspace. Returns what happened.
 */
export async function savePartialLead(input: {
  orgId: string;
  workspaceId: string;
  propertyId: string;
  email: string | null;
  phone: string | null;
  path: string;
  form: string;
  visitorId: string | null;
}): Promise<"created" | "updated" | "known"> {
  const or = contactWhere(input.email, input.phone);
  if (!or.length) return "known";
  const existing = await prisma.lead.findMany({ where: { workspaceId: input.workspaceId, OR: or }, select: { id: true, isPartial: true, fields: true }, take: 5 });
  if (existing.some((l) => !l.isPartial)) return "known";
  const fields = { page: [input.path.slice(0, 300)], form: [input.form.slice(0, 60)], ...(input.visitorId ? { visitor: [input.visitorId] } : {}) };
  const partial = existing[0];
  if (partial) {
    await prisma.lead.update({
      where: { id: partial.id },
      data: { ...(input.email ? { email: input.email } : {}), ...(input.phone ? { phone: `+${input.phone}` } : {}), fields: { ...(partial.fields as object), ...fields }, createdTime: new Date() },
    });
    return "updated";
  }
  const key = sha256(`${input.email ?? ""}|${input.phone ?? ""}`).slice(0, 32);
  await prisma.lead.create({
    data: {
      orgId: input.orgId,
      workspaceId: input.workspaceId,
      externalId: `partial:${input.propertyId}:${key}`,
      source: PARTIAL_LEAD_SOURCE,
      formName: PARTIAL_LEAD_NAME,
      email: input.email,
      phone: input.phone ? `+${input.phone}` : null,
      fields,
      createdTime: new Date(),
      isPartial: true,
    },
  });
  return "created";
}

/** A real lead arrived: untouched abandoned-form leads of the same person are no longer needed. */
export async function supersedePartialLeads(workspaceId: string, email: string | null, phone: string | null) {
  const or = contactWhere(email, phone);
  if (!or.length) return 0;
  const { count } = await prisma.lead.deleteMany({ where: { workspaceId, isPartial: true, status: "NEW", note: null, OR: or } });
  return count;
}
