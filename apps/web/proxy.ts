import { NextResponse, type NextRequest } from "next/server";
import { portalRewrite } from "./lib/portal-proxy";
import { landingRewrite } from "./lib/landing-proxy";

/** Signed-in pages of the main app. */
const GATED = (path: string) => path === "/app" || path === "/admin" || path === "/alert-action" || path === "/w" || path.startsWith("/w/");

/** A dashboard embed may be framed only by the sites its owner listed; no list, or an unknown link, means nobody. */
async function embedResponse(request: NextRequest) {
  const token = request.nextUrl.pathname.split("/")[2] ?? "";
  let origins: string[] = [];
  try {
    const r = await fetch(`${process.env.API_URL ?? "http://localhost:4100"}/api/public/dashboards/${encodeURIComponent(token)}/origins`, { cache: "no-store" });
    if (r.ok) origins = ((await r.json()) as { origins?: string[] }).origins ?? [];
  } catch {
    /* fail closed */
  }
  const res = NextResponse.next();
  res.headers.set("Content-Security-Policy", `frame-ancestors ${origins.length ? origins.join(" ") : "'none'"}`);
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("X-Content-Type-Options", "nosniff");
  return res;
}

/**
 * 1. An agency's client-portal domain gets the portal pages (see lib/portal-proxy.ts).
 * 2. Optimistic auth gate: signed-out visitors never see the app shell flash.
 *    The API still verifies every request; this only checks a session cookie exists.
 */
export async function proxy(request: NextRequest) {
  // Short links and QR codes (/l/<code>) redirect on every host, portal domains included (app/l/[code]/route.ts).
  if (request.nextUrl.pathname.startsWith("/l/")) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/embed/")) return embedResponse(request);
  const portal = await portalRewrite(request);
  if (portal) return portal;
  // Landing pages on a client's verified custom domain (see lib/landing-proxy.ts).
  const landing = await landingRewrite(request);
  if (landing) return landing;

  if (GATED(request.nextUrl.pathname)) {
    const hasSession = request.cookies.has("ash_rt") || request.cookies.has("ash_at");
    if (!hasSession) {
      const url = new URL("/login", request.url);
      url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
      return NextResponse.redirect(url);
    }
  }
  return NextResponse.next();
}

export const config = {
  // Every page (portal domains can ask for any path); not the API, build assets or image optimizer.
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico).*)"],
};
