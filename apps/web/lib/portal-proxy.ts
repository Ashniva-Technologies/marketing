/**
 * Client portal on an agency's own domain (e.g. reports.agency.com). Every page request whose
 * host is a verified portal domain is served from /portal/*, so the main app's pages never
 * render there. The API makes the final decision (it refuses everything but /api/portal/* on a
 * portal host); this only picks which pages to show.
 */
import { NextResponse, type NextRequest } from "next/server";

const API_URL = process.env.API_URL ?? "http://localhost:4100";
const TTL_MS = 30_000;
const cache = new Map<string, { portal: boolean; at: number }>();

/** Hosts of the app itself (WEB_URL, APP_HOSTS, localhost): never a portal. */
function appHosts(): Set<string> {
  const hosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  for (const url of [process.env.WEB_URL, process.env.NEXT_PUBLIC_WEB_URL]) {
    try {
      if (url) hosts.add(new URL(url).hostname.toLowerCase());
    } catch {
      // ignore a malformed value
    }
  }
  for (const h of (process.env.APP_HOSTS ?? "").split(",")) if (h.trim()) hosts.add(h.trim().toLowerCase());
  return hosts;
}

export function hostOf(request: NextRequest): string {
  return (request.headers.get("host") ?? request.nextUrl.host).toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/** Whether the API knows `host` as a verified portal domain (cached 30 s; false when the API can't be reached). */
export async function isPortalHost(host: string): Promise<boolean> {
  if (!host || appHosts().has(host)) return false;
  const hit = cache.get(host);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.portal;
  let portal = false;
  try {
    const res = await fetch(`${API_URL}/api/portal/tls-ask?domain=${encodeURIComponent(host)}`, { signal: AbortSignal.timeout(2000), cache: "no-store" });
    portal = res.status === 200;
  } catch {
    portal = false;
  }
  if (cache.size > 2000) cache.clear();
  cache.set(host, { portal, at: Date.now() });
  return portal;
}

/** Files every host serves as they are (service worker, offline page, icons). */
const PASSTHROUGH = /^\/(?:sw\.js|offline\.html|icons\/.*|robots\.txt)$/;

/** The rewrite for a portal host's page request, or null when the host isn't a portal. */
export async function portalRewrite(request: NextRequest): Promise<NextResponse | null> {
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/") || path.startsWith("/_next/") || PASSTHROUGH.test(path)) return null;
  if (!(await isPortalHost(hostOf(request)))) return null;
  if (path === "/portal" || path.startsWith("/portal/")) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = `/portal${path === "/" ? "" : path}`;
  const res = NextResponse.rewrite(url);
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}
