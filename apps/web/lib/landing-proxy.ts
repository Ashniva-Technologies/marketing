/**
 * Landing pages on a client's own domain (e.g. offers.brand.com, a CNAME to us). A page request whose host is a
 * verified landing domain is served from /p/~/<slug> ("/" is the domain's home page); the route handler there asks
 * the API for the page with that host. Hosts of the app itself are never mapped.
 */
import { NextResponse, type NextRequest } from "next/server";
import { hostOf } from "./portal-proxy";

const API_URL = process.env.API_URL ?? "http://localhost:4100";
const TTL_MS = 30_000;
const cache = new Map<string, { landing: boolean; at: number }>();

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

/** Whether the API knows `host` as a verified landing pages domain (cached 30 s; false when the API can't be reached). */
export async function isLandingHost(host: string): Promise<boolean> {
  if (!host || appHosts().has(host)) return false;
  const hit = cache.get(host);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.landing;
  let landing = false;
  try {
    const res = await fetch(`${API_URL}/api/public/pages/host?h=${encodeURIComponent(host)}`, { signal: AbortSignal.timeout(2000), cache: "no-store" });
    landing = res.ok && ((await res.json()) as { landing?: boolean }).landing === true;
  } catch {
    landing = false;
  }
  if (cache.size > 2000) cache.clear();
  cache.set(host, { landing, at: Date.now() });
  return landing;
}

const PAGE = /^\/([a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?)?\/?$/;

/** The rewrite for a landing domain's page request, or null when the host isn't one. */
export async function landingRewrite(request: NextRequest): Promise<NextResponse | null> {
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/") || path.startsWith("/_next/") || path.startsWith("/p/")) return null;
  const m = PAGE.exec(path);
  if (!m || !(await isLandingHost(hostOf(request)))) return null;
  const url = request.nextUrl.clone();
  url.pathname = `/p/~/${m[1] ?? "~"}`;
  return NextResponse.rewrite(url);
}
