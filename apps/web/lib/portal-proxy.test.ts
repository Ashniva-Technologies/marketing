// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPortalHost, portalRewrite } from "./portal-proxy";

const req = (url: string, host: string) => new NextRequest(url, { headers: { host } });

describe("portal host rewrite", () => {
  let calls: string[] = [];
  beforeEach(() => {
    calls = [];
    vi.stubEnv("WEB_URL", "https://ads.example.test");
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      return new Response(null, { status: url.includes("domain=reports.agency.test") ? 200 : 404 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("serves every page of a verified portal domain from /portal", async () => {
    const res = await portalRewrite(req("https://reports.agency.test/", "reports.agency.test"));
    expect(res?.headers.get("x-middleware-rewrite")).toBe("https://reports.agency.test/portal");
    const login = await portalRewrite(req("https://reports.agency.test/login?x=1", "reports.agency.test"));
    expect(login?.headers.get("x-middleware-rewrite")).toBe("https://reports.agency.test/portal/login?x=1");
    // Main-app paths can't be reached there either: they become portal paths (a 404 page).
    const app = await portalRewrite(req("https://reports.agency.test/w/abc/overview", "reports.agency.test"));
    expect(app?.headers.get("x-middleware-rewrite")).toBe("https://reports.agency.test/portal/w/abc/overview");
  });

  it("leaves the API, build files, the service worker and the app's own host alone", async () => {
    expect(await portalRewrite(req("https://reports.agency.test/api/portal/info", "reports.agency.test"))).toBeNull();
    expect(await portalRewrite(req("https://reports.agency.test/_next/static/x.js", "reports.agency.test"))).toBeNull();
    expect(await portalRewrite(req("https://reports.agency.test/sw.js", "reports.agency.test"))).toBeNull();
    expect(await portalRewrite(req("https://ads.example.test/w/abc", "ads.example.test"))).toBeNull();
    expect(await portalRewrite(req("http://localhost:3100/", "localhost:3100"))).toBeNull();
    expect(calls).toEqual([]);
  });

  it("asks the API once per host and treats unknown hosts as the main app", async () => {
    expect(await isPortalHost("other.example")).toBe(false);
    expect(await isPortalHost("other.example")).toBe(false);
    expect(calls.filter((c) => c.includes("other.example"))).toHaveLength(1);
    expect(await portalRewrite(req("https://other.example/", "other.example"))).toBeNull();
  });
});
