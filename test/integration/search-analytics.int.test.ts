/**
 * GA4 + Search Console import: the read-only Google sign-in (state, permission re-check, stored encrypted), picking a
 * property and site, the sync (GA4 runReport and Search Console query with paging, a retried 429, a rate-limited
 * Search Console), the reports (organic vs paid, top queries, branded split, paid–organic overlap) and permissions.
 * Google is never called: fetch is mocked.
 */
import { decryptSecret, encryptSecret, localDay, queryGsc, runGa4Report, setGoogleApiSleep, syncSearchAnalytics } from "@ashniva/core";
import type { SearchAnalyticsReportDTO } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

const GA4 = "https://www.googleapis.com/auth/analytics.readonly";
const GSC = "https://www.googleapis.com/auth/webmasters.readonly";
const SITE = "sc-domain:acme.com";

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const today = () => localDay(new Date(), "Asia/Kolkata");
/** The one day the fake Google has data for. */
const DAY = () => addDays(today(), -2);

interface Call {
  method: string;
  url: string;
  body: string;
}

function mockGoogle(opts: { gsc429?: boolean; ga4FirstCall429?: boolean } = {}) {
  const calls: Call[] = [];
  let ga4Calls = 0;
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? init.body : init?.body instanceof URLSearchParams ? init.body.toString() : "";
    calls.push({ method, url, body });
    const day = DAY();
    const inRange = (b: { startDate: string; endDate: string }) => b.startDate <= day && day <= b.endDate;
    if (url.startsWith("https://oauth2.googleapis.com/token")) return reply(200, { access_token: "ya29.fresh", refresh_token: "1//refresh", expires_in: 3600, scope: `openid email ${GA4} ${GSC}` });
    if (url.startsWith("https://openidconnect.googleapis.com/v1/userinfo")) return reply(200, { sub: "g-77", email: "seo@example.com" });
    if (url.startsWith("https://analyticsadmin.googleapis.com/v1beta/accountSummaries")) {
      return new URL(url).searchParams.get("pageToken")
        ? reply(200, { accountSummaries: [{ displayName: "Acme", propertySummaries: [{ property: "properties/123", displayName: "acme.com" }] }] })
        : reply(200, { accountSummaries: [{ displayName: "Other", propertySummaries: [{ property: "properties/9", displayName: "other.com" }] }], nextPageToken: "p2" });
    }
    if (url === "https://analyticsadmin.googleapis.com/v1beta/properties/123") return reply(200, { displayName: "acme.com", currencyCode: "INR", timeZone: "Asia/Kolkata" });
    if (url.endsWith(":runReport")) {
      ga4Calls++;
      if (opts.ga4FirstCall429 && ga4Calls === 1) return reply(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Exhausted property tokens per hour" } });
      const b = JSON.parse(body) as { dateRanges: { startDate: string; endDate: string }[]; dimensions: { name: string }[] };
      const dims = b.dimensions.map((d) => d.name).join(",");
      const quota = { propertyQuota: { tokensPerDay: { consumed: 10, remaining: 199_000 }, tokensPerHour: { consumed: 10, remaining: 39_000 }, tokensPerProjectPerHour: { consumed: 10, remaining: 13_000 } } };
      if (!inRange(b.dateRanges[0]!)) return reply(200, { rowCount: 0, ...quota });
      const d = day.replaceAll("-", "");
      const row = (dimensions: string[], metrics: number[]) => ({ dimensionValues: dimensions.map((value) => ({ value })), metricValues: metrics.map((m) => ({ value: String(m) })) });
      if (dims.startsWith("date,sessionDefaultChannelGroup"))
        return reply(200, { rowCount: 3, rows: [row([d, "Organic Search", "google", "organic", "(organic)"], [300, 250, 200, 12, 6000]), row([d, "Paid Search", "google", "cpc", "Diwali"], [100, 90, 60, 8, 4000]), row([d, "Direct", "(direct)", "(none)", "(direct)"], [50, 45, 20, 1, 0])], ...quota });
      if (dims === "date,landingPage") return reply(200, { rowCount: 1, rows: [row([d, "/shoes"], [200, 180, 150, 10, 5000])], ...quota });
      if (dims === "date,sessionGoogleAdsQuery") return reply(200, { rowCount: 2, rows: [row([d, "Acme Shoes"], [40, 3, 1500]), row([d, "(not set)"], [5, 0, 0])], ...quota });
    }
    if (url === "https://www.googleapis.com/webmasters/v3/sites") return reply(200, { siteEntry: [{ siteUrl: SITE, permissionLevel: "siteOwner" }, { siteUrl: "https://nope.com/", permissionLevel: "siteUnverifiedUser" }] });
    if (url.includes("/searchAnalytics/query")) {
      if (opts.gsc429) return reply(429, { error: { code: 429, message: "Search Analytics load quota exceeded", errors: [{ reason: "rateLimitExceeded" }] } });
      const b = JSON.parse(body) as { startDate: string; endDate: string; dimensions: string[] };
      if (!inRange(b)) return reply(200, {});
      if (b.dimensions[0] === "date") return reply(200, { rows: [{ keys: [day], clicks: 500, impressions: 10_000, ctr: 0.05, position: 8.2 }] });
      if (b.dimensions[0] === "query")
        return reply(200, { rows: [{ keys: ["acme shoes"], clicks: 200, impressions: 1000, ctr: 0.2, position: 1.4 }, { keys: ["running shoes"], clicks: 100, impressions: 5000, ctr: 0.02, position: 9 }, { keys: ["acme"], clicks: 50, impressions: 300, ctr: 0.16, position: 1 }] });
      if (b.dimensions[0] === "page") return reply(200, { rows: [{ keys: ["https://acme.com/shoes"], clicks: 400, impressions: 8000, ctr: 0.05, position: 5 }] });
    }
    if (url.startsWith("https://oauth2.googleapis.com/revoke")) return reply(200, {});
    return reply(404, { error: { message: `unmocked ${method} ${url}` } });
  });
  return calls;
}

beforeEach(async () => {
  await resetDb();
  process.env.GOOGLE_ANALYTICS_CLIENT_ID = "ga-client.apps.googleusercontent.com";
  process.env.GOOGLE_ANALYTICS_CLIENT_SECRET = "ga-secret";
  setGoogleApiSleep(async () => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  setGoogleApiSleep(null);
  delete process.env.GOOGLE_ANALYTICS_CLIENT_ID;
  delete process.env.GOOGLE_ANALYTICS_CLIENT_SECRET;
});

async function setup() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { currency: "INR", timezone: "Asia/Kolkata" } });
  return { owner, org, workspace, base: `/api/workspaces/${workspace.id}/search-analytics` };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function connection(s: Setup) {
  return prisma.dataConnection.create({
    data: { orgId: s.org.id, kind: "GOOGLE_ANALYTICS", externalUserId: "g-77", externalUserName: "seo@example.com", accessTokenEnc: encryptSecret("ya29.stored"), refreshTokenEnc: encryptSecret("1//stored"), tokenExpiresAt: new Date(Date.now() + 3600_000), scopes: [GA4, GSC] },
  });
}

describe("Google sign-in", () => {
  it("asks for the two read-only scopes and stores the sign-in encrypted", async () => {
    const s = await setup();
    mockGoogle();
    const client = await as(s.owner);
    const auth = await client.post(`${s.base}/authorize`).send({});
    expect(auth.status).toBe(200);
    const url = new URL(auth.body.url);
    expect(url.searchParams.get("scope")).toContain(GA4);
    expect(url.searchParams.get("scope")).toContain(GSC);
    expect(url.searchParams.get("scope")).not.toContain("adwords");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/api\/oauth\/google-analytics\/callback$/);

    const back = await client.get(`/api/oauth/google-analytics/callback?code=4/abc&state=${encodeURIComponent(url.searchParams.get("state")!)}`);
    expect(back.status).toBe(302);
    expect(back.headers.location).toContain(`/w/${s.workspace.id}/reports/search?`);
    expect(back.headers.location).toContain("ga_connected=");
    const conn = await prisma.dataConnection.findFirstOrThrow({ where: { orgId: s.org.id, kind: "GOOGLE_ANALYTICS" } });
    expect(conn.externalUserName).toBe("seo@example.com");
    expect(conn.refreshTokenEnc).not.toContain("1//refresh");
    expect(decryptSecret(conn.refreshTokenEnc!)).toBe("1//refresh");
    expect(await prisma.auditLog.count({ where: { action: "data_connection.connected" } })).toBe(1);
  });

  it("refuses a callback finished by someone else, and analysts can't start one", async () => {
    const s = await setup();
    mockGoogle();
    const { url } = (await (await as(s.owner)).post(`${s.base}/authorize`).send({})).body;
    const other = await createUser();
    await addMember(s.org.id, other, "ANALYST", [s.workspace.id]);
    const back = await (await as(other)).get(`/api/oauth/google-analytics/callback?code=x&state=${encodeURIComponent(new URL(url).searchParams.get("state")!)}`);
    expect(back.headers.location).toContain("ga_error=");
    expect(await prisma.dataConnection.count()).toBe(0);
    expect((await (await as(other)).post(`${s.base}/authorize`).send({})).status).toBe(403);
  });
});

describe("sync and reports", () => {
  it("links a property and site, imports them and builds the reports", async () => {
    const s = await setup();
    const conn = await connection(s);
    const calls = mockGoogle({ ga4FirstCall429: true });
    const api = await as(s.owner);

    const options = await api.get(`${s.base}/options?connectionId=${conn.id}`);
    expect(options.status).toBe(200);
    expect(options.body.properties.map((p: { property: string }) => p.property)).toEqual(["properties/9", "properties/123"]);
    expect(options.body.sites).toEqual([{ siteUrl: SITE, permissionLevel: "siteOwner" }]);

    expect((await api.put(`${s.base}/link`).send({ connectionId: conn.id, ga4Property: "properties/555", gscSiteUrl: SITE })).status).toBe(400);
    const linked = await api.put(`${s.base}/link`).send({ connectionId: conn.id, ga4Property: "properties/123", gscSiteUrl: SITE, brandTerms: ["Acme"] });
    expect(linked.status).toBe(200);
    expect(linked.body.ga4PropertyName).toBe("acme.com");
    expect(linked.body.brandTerms).toEqual(["acme"]);

    const r = await syncSearchAnalytics(s.workspace.id);
    expect(r.ok).toBe(true);
    expect(r.ga4Rows).toBeGreaterThan(0);
    expect(r.gscRows).toBeGreaterThan(0);
    // The first runReport got a 429 and was retried.
    expect(calls.filter((c) => c.url.endsWith(":runReport")).length).toBeGreaterThan(3);
    const report = calls.find((c) => c.url.endsWith(":runReport"))!;
    expect(JSON.parse(report.body).returnPropertyQuota).toBe(true);
    const gsc = calls.find((c) => c.url.includes("/searchAnalytics/query"))!;
    expect(gsc.url).toContain(encodeURIComponent(SITE));
    expect(JSON.parse(gsc.body).type).toBe("web");
    // "(not set)" Google Ads queries aren't kept.
    expect(await prisma.ga4Daily.count({ where: { kind: "adsQuery" } })).toBe(1);

    const link = await prisma.searchAnalyticsLink.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(link.syncStatus).toBe("done");
    expect(link.ga4OldestDay! < addDays(today(), -4)).toBe(true);

    const res = await api.get(`${s.base}/report?from=${addDays(today(), -7)}&to=${addDays(today(), -1)}`);
    expect(res.status).toBe(200);
    const body = res.body as SearchAnalyticsReportDTO;
    expect(body.hasGa4 && body.hasGsc).toBe(true);
    expect(body.overview!.totals.sessions).toBe(450);
    expect(body.overview!.split.find((x) => x.key === "organic")!.sessions).toBe(300);
    expect(body.overview!.split.find((x) => x.key === "paid")!.sessions).toBe(100);
    expect(body.search!.totals.clicks).toBe(500);
    expect(body.search!.topQueries[0]!.query).toBe("acme shoes");
    expect(body.search!.branded.clicks).toBe(250);
    expect(body.search!.nonBranded.clicks).toBe(100);
    expect(body.search!.hiddenClicks).toBe(150);
    const overlap = body.overlap.find((o) => o.query === "acme shoes")!;
    expect(overlap.paidSessions).toBe(40);
    expect(overlap.organicClicks).toBe(200);
    expect(overlap.branded).toBe(true);
  });

  it("waits after a Search Console rate limit and keeps what was imported", async () => {
    const s = await setup();
    const conn = await connection(s);
    mockGoogle();
    await (await as(s.owner)).put(`${s.base}/link`).send({ connectionId: conn.id, ga4Property: "properties/123", gscSiteUrl: SITE });
    vi.restoreAllMocks();
    mockGoogle({ gsc429: true });
    const r = await syncSearchAnalytics(s.workspace.id);
    expect(r.rateLimited).toBe(true);
    const link = await prisma.searchAnalyticsLink.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(link.syncStatus).toBe("rate_limited");
    expect(link.nextSyncAt!.getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
    expect(await prisma.ga4Daily.count()).toBeGreaterThan(0);
    expect((await (await as(s.owner)).post(`${s.base}/sync`)).status).toBe(400);
  });

  it("pages through GA4 and Search Console results", async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const body = JSON.parse(String(init?.body));
      calls.push(String(input));
      if (String(input).endsWith(":runReport")) {
        const offset = Number(body.offset);
        const rows = Array.from({ length: Math.max(0, Math.min(2, 5 - offset)) }, (_, i) => ({ dimensionValues: [{ value: `r${offset + i}` }], metricValues: [{ value: "1" }] }));
        return new Response(JSON.stringify({ rowCount: 5, rows }), { status: 200 });
      }
      const rows = Array.from({ length: Math.max(0, Math.min(body.rowLimit, 5 - body.startRow)) }, (_, i) => ({ keys: [`q${body.startRow + i}`], clicks: 1, impressions: 1, ctr: 1, position: 1 }));
      return new Response(JSON.stringify({ rows }), { status: 200 });
    });
    const ga = await runGa4Report("t", "properties/1", { dateRanges: [{ startDate: "2026-01-01", endDate: "2026-01-01" }], dimensions: ["date"], metrics: ["sessions"] }, { pageRows: 2 });
    expect(ga.rows.map((r) => r.dimensions[0])).toEqual(["r0", "r1", "r2", "r3", "r4"]);
    const gsc = await queryGsc("t", SITE, { startDate: "2026-01-01", endDate: "2026-01-01", dimensions: ["query"] }, { pageRows: 2 });
    expect(gsc).toHaveLength(5);
    expect(calls).toHaveLength(6);
  });
});

describe("permissions", () => {
  it("shows clients the link but not the sign-ins, and keeps them out of setup", async () => {
    const s = await setup();
    const conn = await connection(s);
    mockGoogle();
    await (await as(s.owner)).put(`${s.base}/link`).send({ connectionId: conn.id, gscSiteUrl: SITE });
    const client = await createUser();
    await addMember(s.org.id, client, "CLIENT", [s.workspace.id]);
    const c = await as(client);
    const setupRes = await c.get(`${s.base}/setup`);
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.connections).toEqual([]);
    expect(setupRes.body.link.gscSiteUrl).toBe(SITE);
    expect(setupRes.body.canEdit).toBe(false);
    expect((await c.put(`${s.base}/link`).send({ connectionId: conn.id })).status).toBe(403);
    expect((await c.get(`${s.base}/options?connectionId=${conn.id}`)).status).toBe(403);
    expect((await c.delete(`${s.base}/connections/${conn.id}`)).status).toBe(403);

    expect((await (await as(s.owner)).delete(`${s.base}/link`)).status).toBe(204);
    expect(await prisma.searchAnalyticsLink.count()).toBe(0);
  });
});
