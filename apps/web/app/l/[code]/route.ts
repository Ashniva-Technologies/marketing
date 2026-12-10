/**
 * Short links and QR codes: /l/<code> on the app's domain or an agency's portal domain. The API counts the click
 * and answers with the redirect (only ever to the workspace's own sites); this passes it on.
 */
const API_URL = process.env.API_URL ?? "http://localhost:4100";

export async function GET(request: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0]!.trim();
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/public/l/${encodeURIComponent(code)}`, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
      headers: { "X-Short-Host": host, "User-Agent": request.headers.get("user-agent") ?? "", Accept: "text/html" },
    });
  } catch {
    return new Response("This link is not available right now. Please try again in a minute.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "30" } });
  }
  const location = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && location) {
    return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  return new Response(await res.text(), { status: res.status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
