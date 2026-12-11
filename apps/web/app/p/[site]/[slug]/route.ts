/**
 * Public landing pages: /p/<workspace pages address>/<page> on our domain, and (rewritten by proxy.ts) the pages of
 * a verified custom domain as /p/~/<page>. No sign-in. The API renders the page; this passes it through with its
 * Content-Security-Policy, cache and robots headers.
 */
const API_URL = process.env.API_URL ?? "http://localhost:4100";
const PASS = ["content-type", "content-security-policy", "cache-control", "x-robots-tag", "x-content-type-options", "referrer-policy"];

export async function GET(request: Request, ctx: { params: Promise<{ site: string; slug: string }> }) {
  const { site, slug } = await ctx.params;
  const headers: Record<string, string> = { Accept: "text/html" };
  // Custom domain: the API looks the page up by the browser's host.
  if (site === "~") headers["X-Landing-Host"] = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0]!.trim();
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/public/pages/render?site=${encodeURIComponent(site)}&slug=${encodeURIComponent(slug)}`, { headers, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  } catch {
    return new Response("This page is not available right now. Please try again in a minute.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "30" } });
  }
  const out = new Headers();
  for (const h of PASS) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(await res.text(), { status: res.status, headers: out });
}
