/**
 * Google sign-in and REST calls for data exports (Google Sheets and BigQuery), with plain fetch.
 *
 * This sign-in is separate from the Google Ads login: it asks only for the scopes an export needs
 * and never sets include_granted_scopes, so an Ads token never carries export scopes and an
 * export token never carries the Ads scope.
 *
 * APIs used:
 *  - OAuth 2.0: accounts.google.com/o/oauth2/v2/auth, oauth2.googleapis.com/token, oauth2.googleapis.com/revoke,
 *    openidconnect.googleapis.com/v1/userinfo
 *  - Sheets API v4: spreadsheets.create, spreadsheets.get, spreadsheets.batchUpdate,
 *    spreadsheets.values.batchClear, spreadsheets.values.batchUpdate
 *  - BigQuery API v2: datasets.get/insert, tables.get/insert/delete, jobs.insert (multipart upload
 *    load job and query job), jobs.get
 */
import { prisma, type DataConnection } from "@ashniva/db";
import type { ExportPurpose } from "@ashniva/shared";
import { decryptSecret, encryptSecret } from "./crypto";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const BQ = "https://bigquery.googleapis.com/bigquery/v2";
const BQ_UPLOAD = "https://bigquery.googleapis.com/upload/bigquery/v2";

/** Who the sign-in belongs to: openid + email only. */
const IDENTITY_SCOPES = ["openid", "email"];
/**
 * Sheets: `spreadsheets` to write a sheet someone picks by URL, `drive.file` to create new ones.
 * BigQuery: `bigquery`, because load and MERGE query jobs and creating tables need it
 * (`bigquery.insertdata` only allows streaming inserts).
 */
export const EXPORT_SCOPES: Record<ExportPurpose, string[]> = {
  SHEETS: ["https://www.googleapis.com/auth/spreadsheets", "https://www.googleapis.com/auth/drive.file"],
  BIGQUERY: ["https://www.googleapis.com/auth/bigquery"],
};

const clientId = () => process.env.GOOGLE_EXPORT_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
const clientSecret = () => process.env.GOOGLE_EXPORT_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";

export const googleExportConfigured = () => Boolean(clientId() && clientSecret());

/** The purposes a stored scope list covers. */
export function purposesOf(scopes: string[]): ExportPurpose[] {
  return (Object.keys(EXPORT_SCOPES) as ExportPurpose[]).filter((p) => EXPORT_SCOPES[p].every((s) => scopes.includes(s)));
}

export function googleExportAuthorizeUrl(params: { redirectUri: string; state: string; purposes: ExportPurpose[]; loginHint?: string }): string {
  const scopes = [...IDENTITY_SCOPES, ...new Set(params.purposes.flatMap((p) => EXPORT_SCOPES[p]))];
  const url = new URL(AUTHORIZE);
  url.searchParams.set("client_id", clientId());
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("access_type", "offline");
  // A refresh token every time, so a re-consent with another purpose replaces the old one cleanly.
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  if (params.loginHint) url.searchParams.set("login_hint", params.loginHint);
  return url.toString();
}

export type GoogleExportErrorKind = "AUTH" | "PERMISSION" | "NOT_FOUND" | "INVALID" | "RATE_LIMITED" | "UNAVAILABLE";

export class GoogleExportError extends Error {
  constructor(
    public readonly kind: GoogleExportErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "GoogleExportError";
  }
  /** Trying again later could help. */
  get retryable() {
    return this.kind === "RATE_LIMITED" || this.kind === "UNAVAILABLE";
  }
  /** Won't fix itself: exports pause at once instead of after several failures. */
  get stopsExport() {
    return this.kind === "AUTH" || this.kind === "PERMISSION" || this.kind === "NOT_FOUND";
  }
}

function kindOf(status: number, reason?: string): GoogleExportErrorKind {
  if (status === 401 || reason === "invalid_grant" || reason === "UNAUTHENTICATED") return "AUTH";
  if (reason === "rateLimitExceeded" || reason === "RESOURCE_EXHAUSTED" || status === 429) return "RATE_LIMITED";
  if (status === 403) return "PERMISSION";
  if (status === 404) return "NOT_FOUND";
  if (status >= 500) return "UNAVAILABLE";
  return "INVALID";
}

/** fetch + JSON, with Google's error turned into a GoogleExportError. */
async function call<T>(url: string, init: RequestInit & { label: string; allow404?: boolean }): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
  } catch (err) {
    throw new GoogleExportError("UNAVAILABLE", `Couldn't reach Google ${init.label}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (res.status === 404 && init.allow404) return null;
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const b = body as { error?: string | { message?: string; status?: string; errors?: { reason?: string; message?: string }[] }; error_description?: string } | null;
    const err = typeof b?.error === "object" ? b.error : undefined;
    const reason = typeof b?.error === "string" ? b.error : err?.errors?.[0]?.reason ?? err?.status;
    const message = b?.error_description ?? err?.message ?? (typeof b?.error === "string" ? b.error : null) ?? `HTTP ${res.status}`;
    throw new GoogleExportError(kindOf(res.status, reason), `Google ${init.label}: ${message}`.slice(0, 500), res.status);
  }
  return body as T;
}

const bearer = (token: string, extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${token}`, ...extra });
const json = (token: string) => bearer(token, { "Content-Type": "application/json" });

// ───────── OAuth ─────────

export interface ExportTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date;
  scopes: string[];
}

async function token(body: Record<string, string>): Promise<ExportTokens> {
  const res = await call<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }>(TOKEN, {
    label: "sign-in",
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...body }),
  });
  return {
    accessToken: res!.access_token,
    refreshToken: res!.refresh_token,
    expiresAt: new Date(Date.now() + (res!.expires_in ?? 3600) * 1000),
    scopes: res!.scope?.split(" ").filter(Boolean) ?? [],
  };
}

export const exchangeGoogleExportCode = (code: string, redirectUri: string) => token({ code, redirect_uri: redirectUri, grant_type: "authorization_code" });

export async function googleExportUser(accessToken: string): Promise<{ id: string; email: string | null }> {
  const info = await call<{ sub: string; email?: string }>(USERINFO, { label: "account lookup", headers: bearer(accessToken) });
  return { id: info!.sub, email: info!.email ?? null };
}

export async function revokeGoogleExport(tokenValue: string) {
  await call(REVOKE, { label: "sign-out", method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: tokenValue }) });
}

const REFRESH_MARGIN_MS = 5 * 60_000;

/** A usable access token for an export sign-in, refreshed when about to expire. Marks the sign-in EXPIRED when Google refuses. */
export async function exportAccessToken(connection: DataConnection): Promise<string> {
  if (connection.status !== "ACTIVE" || !connection.accessTokenEnc) throw new GoogleExportError("AUTH", "The Google export sign-in has expired. Sign in again.");
  const fresh = connection.tokenExpiresAt && connection.tokenExpiresAt.getTime() - Date.now() > REFRESH_MARGIN_MS;
  if (fresh) return decryptSecret(connection.accessTokenEnc);
  if (!connection.refreshTokenEnc) {
    await expireConnection(connection.id, "Google didn't give a long-lived sign-in. Sign in again.");
    throw new GoogleExportError("AUTH", "The Google export sign-in has expired. Sign in again.");
  }
  try {
    const t = await token({ refresh_token: decryptSecret(connection.refreshTokenEnc), grant_type: "refresh_token" });
    await prisma.dataConnection.update({
      where: { id: connection.id },
      data: {
        accessTokenEnc: encryptSecret(t.accessToken),
        tokenExpiresAt: t.expiresAt,
        ...(t.refreshToken ? { refreshTokenEnc: encryptSecret(t.refreshToken) } : {}),
        lastError: null,
      },
    });
    return t.accessToken;
  } catch (err) {
    // Only a refused refresh token ends the sign-in (invalid_grant comes back as 400).
    if (err instanceof GoogleExportError && (err.kind === "AUTH" || err.status === 400)) {
      await expireConnection(connection.id, "Google refused the export sign-in. Sign in again.");
      throw new GoogleExportError("AUTH", "Google refused the export sign-in (it was revoked or expired). Sign in again.");
    }
    throw err;
  }
}

async function expireConnection(id: string, message: string) {
  await prisma.dataConnection.update({ where: { id }, data: { status: "EXPIRED", lastError: message } });
}

/** Runs one SELECT in someone's BigQuery project and returns it as a table. Anything that would change data is refused. */
export async function readBqQuery(accessToken: string, projectId: string, query: string, maxRows: number): Promise<{ header: string[]; rows: string[][] }> {
  const project = encodeURIComponent(projectId);
  const plan = await call<{ statistics?: { query?: { statementType?: string } } }>(`${BQ}/projects/${project}/jobs`, {
    label: "BigQuery",
    method: "POST",
    headers: json(accessToken),
    body: JSON.stringify({ configuration: { dryRun: true, query: { query, useLegacySql: false } } }),
  });
  if (plan?.statistics?.query?.statementType !== "SELECT") throw new GoogleExportError("INVALID", "Only a single SELECT query can be used.");
  const res = await call<{ jobComplete?: boolean; pageToken?: string; schema?: { fields: { name: string; type: string }[] }; rows?: { f: { v: unknown }[] }[] }>(`${BQ}/projects/${project}/queries`, {
    label: "BigQuery",
    method: "POST",
    headers: json(accessToken),
    // At most 1 GB scanned a read, so a daily refresh can't run up a surprise bill.
    body: JSON.stringify({ query, useLegacySql: false, maxResults: maxRows + 1, maximumBytesBilled: "1000000000", timeoutMs: 45_000 }),
  });
  if (!res?.jobComplete) throw new GoogleExportError("UNAVAILABLE", "BigQuery took too long. Make the query smaller.");
  if (res.pageToken) throw new GoogleExportError("INVALID", "The result is too big. Sum it up or add a LIMIT.");
  const fields = res.schema?.fields ?? [];
  const cell = (v: unknown, type: string) => (v === null || typeof v === "object" ? "" : type === "TIMESTAMP" ? new Date(Number(v) * 1000).toISOString() : String(v));
  return { header: fields.map((f) => f.name), rows: (res.rows ?? []).map((r) => r.f.map((c, i) => cell(c.v, fields[i]!.type))) };
}

// ───────── Google Sheets ─────────

export interface SheetTab {
  title: string;
  /** Header row first; numbers stay numbers (RAW input, so text is never read as a formula). */
  values: (string | number | boolean)[][];
  /** Number format pattern per column (null = leave as is). */
  formats: (string | null)[];
}

export async function createSpreadsheet(accessToken: string, title: string, tabs: string[]): Promise<{ id: string; url: string; title: string }> {
  const res = await call<{ spreadsheetId: string; spreadsheetUrl: string; properties?: { title?: string } }>(SHEETS, {
    label: "Sheets",
    method: "POST",
    headers: json(accessToken),
    body: JSON.stringify({ properties: { title }, sheets: tabs.map((t) => ({ properties: { title: t } })) }),
  });
  return { id: res!.spreadsheetId, url: res!.spreadsheetUrl, title: res!.properties?.title ?? title };
}

export async function getSpreadsheet(accessToken: string, id: string): Promise<{ title: string; sheets: { sheetId: number; title: string }[] }> {
  const res = await call<{ properties?: { title?: string }; sheets?: { properties: { sheetId: number; title: string } }[] }>(
    `${SHEETS}/${encodeURIComponent(id)}?fields=properties.title,sheets.properties(sheetId,title)`,
    { label: "Sheets", headers: bearer(accessToken) },
  );
  return { title: res!.properties?.title ?? "Spreadsheet", sheets: (res!.sheets ?? []).map((s) => s.properties) };
}

const a1 = (title: string) => `'${title.replace(/'/g, "''")}'`;

/** Replaces each tab's contents with fresh rows: adds missing tabs, clears old values, writes, then formats. */
export async function writeSpreadsheet(accessToken: string, id: string, tabs: SheetTab[]) {
  const base = `${SHEETS}/${encodeURIComponent(id)}`;
  const existing = await getSpreadsheet(accessToken, id);
  const missing = tabs.filter((t) => !existing.sheets.some((s) => s.title === t.title));
  let sheetIds = new Map(existing.sheets.map((s) => [s.title, s.sheetId]));
  if (missing.length) {
    const added = await call<{ replies?: { addSheet?: { properties: { sheetId: number; title: string } } }[] }>(`${base}:batchUpdate`, {
      label: "Sheets",
      method: "POST",
      headers: json(accessToken),
      body: JSON.stringify({ requests: missing.map((t) => ({ addSheet: { properties: { title: t.title } } })) }),
    });
    for (const r of added?.replies ?? []) if (r.addSheet) sheetIds = new Map([...sheetIds, [r.addSheet.properties.title, r.addSheet.properties.sheetId]]);
  }
  await call(`${base}/values:batchClear`, { label: "Sheets", method: "POST", headers: json(accessToken), body: JSON.stringify({ ranges: tabs.map((t) => a1(t.title)) }) });
  await call(`${base}/values:batchUpdate`, {
    label: "Sheets",
    method: "POST",
    headers: json(accessToken),
    body: JSON.stringify({ valueInputOption: "RAW", data: tabs.map((t) => ({ range: `${a1(t.title)}!A1`, majorDimension: "ROWS", values: t.values })) }),
  });

  const requests: unknown[] = [];
  for (const t of tabs) {
    const sheetId = sheetIds.get(t.title);
    if (sheetId == null) continue;
    const width = t.values[0]?.length ?? 0;
    requests.push(
      { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: width },
          cell: { userEnteredFormat: { textFormat: { bold: true } } },
          fields: "userEnteredFormat.textFormat.bold",
        },
      },
    );
    t.formats.forEach((pattern, col) => {
      if (!pattern) return;
      requests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
          cell: { userEnteredFormat: { numberFormat: { type: pattern.includes("yy") ? "DATE_TIME" : "NUMBER", pattern } } },
          fields: "userEnteredFormat.numberFormat",
        },
      });
    });
    if (width) requests.push({ autoResizeDimensions: { dimensions: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: width } } });
  }
  if (requests.length) await call(`${base}:batchUpdate`, { label: "Sheets", method: "POST", headers: json(accessToken), body: JSON.stringify({ requests }) });
}

// ───────── BigQuery ─────────

export interface BqField {
  name: string;
  type: "STRING" | "INT64" | "NUMERIC" | "FLOAT64" | "BOOL" | "DATE" | "TIMESTAMP";
  mode?: "REQUIRED" | "NULLABLE";
}

export interface BqTarget {
  projectId: string;
  datasetId: string;
  location?: string | null;
}

const bqPath = (t: BqTarget) => `${BQ}/projects/${encodeURIComponent(t.projectId)}`;

/** Creates the dataset when it doesn't exist yet. Returns its location. */
export async function ensureBqDataset(accessToken: string, t: BqTarget): Promise<string | null> {
  const found = await call<{ location?: string }>(`${bqPath(t)}/datasets/${encodeURIComponent(t.datasetId)}`, { label: "BigQuery", headers: bearer(accessToken), allow404: true });
  if (found) return found.location ?? null;
  const made = await call<{ location?: string }>(`${bqPath(t)}/datasets`, {
    label: "BigQuery",
    method: "POST",
    headers: json(accessToken),
    body: JSON.stringify({ datasetReference: { projectId: t.projectId, datasetId: t.datasetId }, ...(t.location ? { location: t.location } : {}) }),
  });
  return made?.location ?? t.location ?? null;
}

/** Creates the table (daily partitioned on `partitionField`) when it doesn't exist yet. */
export async function ensureBqTable(accessToken: string, t: BqTarget, table: string, fields: BqField[], partitionField: string, description: string) {
  const url = `${bqPath(t)}/datasets/${encodeURIComponent(t.datasetId)}/tables`;
  const found = await call(`${url}/${encodeURIComponent(table)}`, { label: "BigQuery", headers: bearer(accessToken), allow404: true });
  if (found) return;
  try {
    await call(url, {
      label: "BigQuery",
      method: "POST",
      headers: json(accessToken),
      body: JSON.stringify({
        tableReference: { projectId: t.projectId, datasetId: t.datasetId, tableId: table },
        description,
        schema: { fields },
        timePartitioning: { type: "DAY", field: partitionField },
        clustering: { fields: ["workspace_id"] },
      }),
    });
  } catch (err) {
    // Another run made it first.
    if (!(err instanceof GoogleExportError && err.status === 409)) throw err;
  }
}

export async function deleteBqTable(accessToken: string, t: BqTarget, table: string) {
  await call(`${bqPath(t)}/datasets/${encodeURIComponent(t.datasetId)}/tables/${encodeURIComponent(table)}`, { label: "BigQuery", method: "DELETE", headers: bearer(accessToken), allow404: true });
}

interface BqJob {
  jobReference: { jobId: string; location?: string };
  status?: { state?: string; errorResult?: { message?: string; reason?: string }; errors?: { message?: string }[] };
  statistics?: { query?: { numDmlAffectedRows?: string } };
}

const jobError = (job: BqJob) => {
  const e = job.status?.errorResult;
  if (!e) return null;
  return new GoogleExportError(e.reason === "accessDenied" ? "PERMISSION" : e.reason === "notFound" ? "NOT_FOUND" : "INVALID", `Google BigQuery: ${e.message ?? "the job failed"}`.slice(0, 500));
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls a job until it is done (up to ~5 minutes) and throws its error, if any. */
async function waitForJob(accessToken: string, t: BqTarget, job: BqJob, pollMs: number): Promise<BqJob> {
  let current = job;
  for (let i = 0; i < 150 && current.status?.state !== "DONE"; i++) {
    await sleep(pollMs);
    const loc = current.jobReference.location ?? t.location;
    current = (await call<BqJob>(`${bqPath(t)}/jobs/${encodeURIComponent(current.jobReference.jobId)}${loc ? `?location=${encodeURIComponent(loc)}` : ""}`, {
      label: "BigQuery",
      headers: bearer(accessToken),
    }))!;
  }
  if (current.status?.state !== "DONE") throw new GoogleExportError("UNAVAILABLE", "Google BigQuery: the job is still running after 5 minutes.");
  const err = jobError(current);
  if (err) throw err;
  return current;
}

/** Loads newline-delimited JSON rows into `table`, replacing what it held (a load job: free, no streaming buffer). */
export async function loadBqTable(accessToken: string, t: BqTarget, table: string, fields: BqField[], rows: Record<string, unknown>[], opts: { jobId: string; pollMs?: number }) {
  const boundary = `ashniva${opts.jobId.replace(/[^A-Za-z0-9]/g, "")}`;
  const config = {
    jobReference: { projectId: t.projectId, jobId: opts.jobId, ...(t.location ? { location: t.location } : {}) },
    configuration: {
      load: {
        destinationTable: { projectId: t.projectId, datasetId: t.datasetId, tableId: table },
        sourceFormat: "NEWLINE_DELIMITED_JSON",
        writeDisposition: "WRITE_TRUNCATE",
        createDisposition: "CREATE_IF_NEEDED",
        schema: { fields },
      },
    },
  };
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(config),
    `--${boundary}`,
    "Content-Type: application/octet-stream",
    "",
    rows.map((r) => JSON.stringify(r)).join("\n"),
    `--${boundary}--`,
    "",
  ].join("\r\n");
  const job = await call<BqJob>(`${BQ_UPLOAD}/projects/${encodeURIComponent(t.projectId)}/jobs?uploadType=multipart`, {
    label: "BigQuery",
    method: "POST",
    headers: bearer(accessToken, { "Content-Type": `multipart/related; boundary=${boundary}` }),
    body,
  });
  const err = jobError(job!);
  if (err) throw err;
  await waitForJob(accessToken, t, job!, opts.pollMs ?? 2000);
}

export interface BqParam {
  name: string;
  type: "STRING" | "DATE";
  value: string;
}

/** Runs a standard-SQL query job (here: a MERGE) and waits for it. Returns the rows it changed. */
export async function runBqQuery(accessToken: string, t: BqTarget, query: string, params: BqParam[], opts: { jobId: string; pollMs?: number }): Promise<number> {
  const job = await call<BqJob>(`${bqPath(t)}/jobs`, {
    label: "BigQuery",
    method: "POST",
    headers: json(accessToken),
    body: JSON.stringify({
      jobReference: { projectId: t.projectId, jobId: opts.jobId, ...(t.location ? { location: t.location } : {}) },
      configuration: {
        query: {
          query,
          useLegacySql: false,
          parameterMode: "NAMED",
          queryParameters: params.map((p) => ({ name: p.name, parameterType: { type: p.type }, parameterValue: { value: p.value } })),
        },
      },
    }),
  });
  const err = jobError(job!);
  if (err) throw err;
  const done = await waitForJob(accessToken, t, job!, opts.pollMs ?? 2000);
  return Number(done.statistics?.query?.numDmlAffectedRows ?? 0);
}
