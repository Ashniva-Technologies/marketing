/**
 * Which organization's client portal (if any) a request's host belongs to.
 *
 * The web app forwards every /api/* request with X-Forwarded-Host set to the browser's host
 * (Next.js overwrites whatever the browser sent), and nginx/Caddy pass the real Host to it.
 * A host is a portal host only once one organization has verified it by DNS. On a portal host
 * the API serves /api/portal/* and nothing else, so the main app's endpoints (and share
 * links of other organizations) can never be reached through an agency's domain.
 */
import { prisma } from "@ashniva/db";
import { normalizeHostname } from "@ashniva/shared";
import type { NextFunction, Request, Response } from "express";
import { config, isProd } from "../config";

declare global {
  namespace Express {
    interface Request {
      /** Set on a verified portal domain: the portal's organization and host. */
      portal?: { orgId: string; host: string };
    }
  }
}

const hostOf = (url: string | undefined) => {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
};

/** Hosts of the app itself; never treated as portal domains. */
export function appHosts(): string[] {
  const extra = (process.env.APP_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([hostOf(config().WEB_URL), hostOf(config().OAUTH_REDIRECT_BASE), "localhost", "127.0.0.1", "[::1]", "::1", ...extra].filter((h): h is string => !!h))];
}

/** A host name from user input or a query string, normalized; null when it isn't one. */
export const normalizeHost = (input: string) => normalizeHostname(input);

/** The browser's host for this request: lower case, no port, no trailing dot. */
export function requestHost(req: Request): string {
  return (req.hostname || "").toLowerCase().replace(/\.$/, "");
}

/** Origin for links in portal emails: the host the browser used (with its port outside production). */
export function portalOrigin(req: Request, host: string): string {
  if (isProd()) return `https://${host}`;
  const raw = (req.get("x-forwarded-host") ?? req.get("host") ?? "").split(",")[0]!.trim().toLowerCase();
  const sameHost = raw.replace(/:\d+$/, "") === host;
  return `${req.protocol}://${sameHost ? raw : host}`;
}

const TTL_MS = 30_000;
const cache = new Map<string, { orgId: string | null; at: number }>();

/** The organization whose verified portal domain is `host`, or null. Cached for 30 seconds. */
export async function portalOrgForHost(host: string): Promise<string | null> {
  if (!host || appHosts().includes(host)) return null;
  const hit = cache.get(host);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.orgId;
  const domain = await prisma.portalDomain.findFirst({ where: { hostname: host, verifiedAt: { not: null } }, orderBy: { verifiedAt: "asc" }, select: { orgId: true } });
  const orgId = domain?.orgId ?? null;
  if (cache.size > 5000) cache.clear();
  cache.set(host, { orgId, at: Date.now() });
  return orgId;
}

/** Call after a domain is verified or removed, so this process notices at once. */
export function forgetPortalHost(host?: string) {
  if (host) cache.delete(host);
  else cache.clear();
}

/** First middleware: tags portal requests and refuses everything but the portal API on them. */
export async function portalHostGuard(req: Request, res: Response, next: NextFunction) {
  const host = requestHost(req);
  const orgId = await portalOrgForHost(host);
  if (!orgId) return next();
  req.portal = { orgId, host };
  const path = req.path;
  if (path.startsWith("/api/portal/") || path === "/api/health") return next();
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found." } });
}
