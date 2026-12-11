/**
 * Read-only Google Analytics 4 and Search Console access, with plain fetch.
 *
 * The sign-in reuses the Google OAuth app (GOOGLE_ANALYTICS_CLIENT_ID / _SECRET, else GOOGLE_CLIENT_ID / _SECRET) but is a
 * separate consent that asks only for `analytics.readonly` and `webmasters.readonly` (plus openid + email). It never
 * sets include_granted_scopes, so the Google Ads token never gains these scopes and this token never carries the Ads
 * scope (https://developers.google.com/identity/protocols/oauth2/web-server#incrementalAuth).
 *
 * APIs used (official references):
 *  - GA4 Admin API accountSummaries.list, properties.get
 *    https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/accountSummaries/list
 *  - GA4 Data API properties.runReport (limit ≤ 250,000 rows, offset paging, returnPropertyQuota)
 *    https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport
 *    Quotas: https://developers.google.com/analytics/devguides/reporting/data/v1/quotas (429 RESOURCE_EXHAUSTED →
 *    truncated exponential backoff; pause when tokensPerProjectPerHour runs low)
 *  - Search Console sites.list and searchAnalytics.query (rowLimit ≤ 25,000, startRow paging, ≤ 50,000 rows per day
 *    per search type) https://developers.google.com/webmaster-tools/v1/searchanalytics/query,
 *    limits https://developers.google.com/webmaster-tools/limits (1,200 queries/min per site and per user; on a
 *    short-term load limit wait 15 minutes)
 */
import { prisma, type DataConnection } from "@ashniva/db";
import { decryptSecret, encryptSecret } from "./crypto";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";
const ADMIN = "https://analyticsadmin.googleapis.com/v1beta";
const DATA = "https://analyticsdata.googleapis.com/v1beta";
const GSC = "https://www.googleapis.com/webmasters/v3";

export const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
export const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const SEARCH_ANALYTICS_SCOPES = ["openid", "email", GA4_SCOPE, GSC_SCOPE];

const clientId = () => process.env.GOOGLE_ANALYTICS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
const clientSecret = () => process.env.GOOGLE_ANALYTICS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
export const googleAnalyticsConfigured = () => Boolean(clientId() && clientSecret());

export function googleAnalyticsAuthorizeUrl(params: { redirectUri: string; state: string; loginHint?: string }): string {
  const url = new URL(AUTHORIZE);
  url.searchParams.set("client_id", clientId());
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SEARCH_ANALYTICS_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  // A refresh token every time, so signing in again replaces a revoked one cleanly.
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  if (params.loginHint) url.searchParams.set("login_hint", params.loginHint);
  return url.toString();
}

export type GoogleAnalyticsErrorKind = "AUTH" | "PERMISSION" | "NOT_FOUND" | "INVALID" | "RATE_LIMITED" | "UNAVAILABLE";

export class GoogleAnalyticsError extends Error {
  constructor(
    public readonly kind: GoogleAnalyticsErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "GoogleAnalyticsError";
  }
}

function kindOf(status: number, reason?: string): GoogleAnalyticsErrorKind {
  if (status === 401 || reason === "invalid_grant" || reason === "UNAUTHENTICATED") return "AUTH";
  if (status === 429 || reason === "RESOURCE_EXHAUSTED" || reason === "rateLimitExceeded" || reason === "quotaExceeded" || reason === "userRateLimitExceeded") return "RATE_LIMITED";
  if (status === 403) return "PERMISSION";
  if (status === 404) return "NOT_FOUND";
  if (status >= 500) return "UNAVAILABLE";
  return "INVALID";
}

let sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Tests swap the backoff wait for an instant one. */
export function setGoogleApiSleep(fn: ((ms: number) => Promise<void>) | null) {
  sleep = fn ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
}

const RETRIES = 3;

/** fetch + JSON. Rate limits and server errors are retried with truncated exponential backoff (1 s, 2 s, 4 s…, max 3 tries). */
async function call<T>(url: string, init: RequestInit & { label: string }): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      if (attempt < RETRIES - 1) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      throw new GoogleAnalyticsError("UNAVAILABLE", `Couldn't reach Google ${init.label}: ${err instanceof Error ? err.message : String(err)}`);
    }
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (res.ok) return body as T;
    const b = body as { error?: string | { message?: string; status?: string; errors?: { reason?: string }[] }; error_description?: string } | null;
    const err = typeof b?.error === "object" ? b.error : undefined;
    const reason = typeof b?.error === "string" ? b.error : (err?.errors?.[0]?.reason ?? err?.status);
    const message = b?.error_description ?? err?.message ?? (typeof b?.error === "string" ? b.error : null) ?? `HTTP ${res.status}`;
    const kind = kindOf(res.status, reason);
    if ((kind === "RATE_LIMITED" || kind === "UNAVAILABLE") && attempt < RETRIES - 1) {
      await sleep(Math.min(32_000, 1000 * 2 ** attempt + Math.floor(Math.random() * 250)));
      continue;
    }
    throw new GoogleAnalyticsError(kind, `Google ${init.label}: ${message}`.slice(0, 500), res.status);
  }
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const jsonHeaders = (token: string) => ({ ...bearer(token), "Content-Type": "application/json" });

// ───────── OAuth ─────────

export interface AnalyticsTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date;
  scopes: string[];
}

async function token(body: Record<string, string>): Promise<AnalyticsTokens> {
  const res = await call<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }>(TOKEN, {
    label: "sign-in",
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...body }),
  });
  return {
    accessToken: res.access_token,
    refreshToken: res.refresh_token,
    expiresAt: new Date(Date.now() + (res.expires_in ?? 3600) * 1000),
    scopes: res.scope?.split(" ").filter(Boolean) ?? [],
  };
}

export const exchangeGoogleAnalyticsCode = (code: string, redirectUri: string) => token({ code, redirect_uri: redirectUri, grant_type: "authorization_code" });

export async function googleAnalyticsUser(accessToken: string): Promise<{ id: string; email: string | null }> {
  const info = await call<{ sub: string; email?: string }>(USERINFO, { label: "account lookup", headers: bearer(accessToken) });
  return { id: info.sub, email: info.email ?? null };
}

export async function revokeGoogleAnalytics(tokenValue: string) {
  await call(REVOKE, { label: "sign-out", method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: tokenValue }) });
}

/** Which of the two read scopes a stored sign-in has. */
export const analyticsScopes = (scopes: string[]) => ({ analytics: scopes.includes(GA4_SCOPE), searchConsole: scopes.includes(GSC_SCOPE) });

/** A usable access token, refreshed when about to expire. Marks the sign-in EXPIRED when Google refuses the refresh. */
export async function analyticsAccessToken(connection: DataConnection): Promise<string> {
  if (connection.status !== "ACTIVE" || !connection.accessTokenEnc) throw new GoogleAnalyticsError("AUTH", "The Google Analytics sign-in has expired. Sign in again.");
  if (connection.tokenExpiresAt && connection.tokenExpiresAt.getTime() - Date.now() > 5 * 60_000) return decryptSecret(connection.accessTokenEnc);
  if (!connection.refreshTokenEnc) {
    await prisma.dataConnection.update({ where: { id: connection.id }, data: { status: "EXPIRED", lastError: "Google didn't give a long-lived sign-in. Sign in again." } });
    throw new GoogleAnalyticsError("AUTH", "The Google Analytics sign-in has expired. Sign in again.");
  }
  try {
    const t = await token({ refresh_token: decryptSecret(connection.refreshTokenEnc), grant_type: "refresh_token" });
    await prisma.dataConnection.update({
      where: { id: connection.id },
      data: { accessTokenEnc: encryptSecret(t.accessToken), tokenExpiresAt: t.expiresAt, ...(t.refreshToken ? { refreshTokenEnc: encryptSecret(t.refreshToken) } : {}), lastError: null },
    });
    return t.accessToken;
  } catch (err) {
    if (err instanceof GoogleAnalyticsError && (err.kind === "AUTH" || err.status === 400)) {
      await prisma.dataConnection.update({ where: { id: connection.id }, data: { status: "EXPIRED", lastError: "Google refused the sign-in (revoked or expired). Sign in again." } });
      throw new GoogleAnalyticsError("AUTH", "Google refused the Google Analytics sign-in (it was revoked or expired). Sign in again.");
    }
    throw err;
  }
}

// ───────── GA4 ─────────

export async function listGa4Properties(accessToken: string): Promise<{ property: string; name: string; account: string }[]> {
  const out: { property: string; name: string; account: string }[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 20; page++) {
    const url = new URL(`${ADMIN}/accountSummaries`);
    url.searchParams.set("pageSize", "200");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await call<{ accountSummaries?: { displayName?: string; propertySummaries?: { property: string; displayName?: string }[] }[]; nextPageToken?: string }>(url.toString(), {
      label: "Analytics",
      headers: bearer(accessToken),
    });
    for (const a of res.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) out.push({ property: p.property, name: p.displayName ?? p.property, account: a.displayName ?? "" });
    pageToken = res.nextPageToken || undefined;
    if (!pageToken) break;
  }
  return out;
}

export async function getGa4Property(accessToken: string, property: string): Promise<{ name: string; currencyCode: string | null; timeZone: string | null }> {
  const res = await call<{ displayName?: string; currencyCode?: string; timeZone?: string }>(`${ADMIN}/${property}`, { label: "Analytics", headers: bearer(accessToken) });
  return { name: res.displayName ?? property, currencyCode: res.currencyCode ?? null, timeZone: res.timeZone ?? null };
}

export interface Ga4QuotaStatus {
  consumed?: number;
  remaining?: number;
}
export interface Ga4PropertyQuota {
  tokensPerDay?: Ga4QuotaStatus;
  tokensPerHour?: Ga4QuotaStatus;
  tokensPerProjectPerHour?: Ga4QuotaStatus;
}

export interface Ga4ReportRequest {
  dateRanges: { startDate: string; endDate: string }[];
  dimensions: string[];
  metrics: string[];
}

export interface Ga4ReportResult {
  rows: { dimensions: string[]; metrics: number[] }[];
  quota: Ga4PropertyQuota | null;
}

/** runReport with offset paging (up to `maxRows`). Returns the property's quota after the last page. */
export async function runGa4Report(accessToken: string, property: string, req: Ga4ReportRequest, opts: { pageRows?: number; maxRows?: number } = {}): Promise<Ga4ReportResult> {
  const pageRows = opts.pageRows ?? 100_000;
  const maxRows = opts.maxRows ?? 1_000_000;
  const rows: Ga4ReportResult["rows"] = [];
  let quota: Ga4PropertyQuota | null = null;
  for (let offset = 0; offset < maxRows; offset += pageRows) {
    const res = await call<{ rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[]; rowCount?: number; propertyQuota?: Ga4PropertyQuota }>(`${DATA}/${property}:runReport`, {
      label: "Analytics report",
      method: "POST",
      headers: jsonHeaders(accessToken),
      body: JSON.stringify({
        dateRanges: req.dateRanges,
        dimensions: req.dimensions.map((name) => ({ name })),
        metrics: req.metrics.map((name) => ({ name })),
        limit: String(pageRows),
        offset: String(offset),
        returnPropertyQuota: true,
      }),
    });
    quota = res.propertyQuota ?? quota;
    for (const r of res.rows ?? []) rows.push({ dimensions: (r.dimensionValues ?? []).map((d) => d.value ?? ""), metrics: (r.metricValues ?? []).map((m) => Number(m.value ?? 0) || 0) });
    const total = res.rowCount ?? 0;
    if (!res.rows?.length || offset + pageRows >= total) break;
  }
  return { rows, quota };
}

// ───────── Search Console ─────────

export async function listGscSites(accessToken: string): Promise<{ siteUrl: string; permissionLevel: string }[]> {
  const res = await call<{ siteEntry?: { siteUrl: string; permissionLevel?: string }[] }>(`${GSC}/sites`, { label: "Search Console", headers: bearer(accessToken) });
  return (res.siteEntry ?? []).filter((s) => s.permissionLevel !== "siteUnverifiedUser").map((s) => ({ siteUrl: s.siteUrl, permissionLevel: s.permissionLevel ?? "" }));
}

export interface GscRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

/** searchAnalytics.query with startRow paging until a short page or `maxRows`. Web search, final data. */
export async function queryGsc(accessToken: string, siteUrl: string, req: { startDate: string; endDate: string; dimensions: string[] }, opts: { pageRows?: number; maxRows?: number } = {}): Promise<GscRow[]> {
  const pageRows = Math.min(25_000, opts.pageRows ?? 25_000);
  const maxRows = opts.maxRows ?? 50_000;
  const rows: GscRow[] = [];
  for (let startRow = 0; startRow < maxRows; startRow += pageRows) {
    const rowLimit = Math.min(pageRows, maxRows - startRow);
    const res = await call<{ rows?: { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }[] }>(`${GSC}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      label: "Search Console",
      method: "POST",
      headers: jsonHeaders(accessToken),
      body: JSON.stringify({ startDate: req.startDate, endDate: req.endDate, dimensions: req.dimensions, type: "web", rowLimit, startRow }),
    });
    const page = res.rows ?? [];
    for (const r of page) rows.push({ keys: r.keys ?? [], clicks: r.clicks ?? 0, impressions: r.impressions ?? 0, ctr: r.ctr ?? 0, position: r.position ?? 0 });
    if (page.length < rowLimit) break;
  }
  return rows;
}
