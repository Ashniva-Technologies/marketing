/**
 * Google offline conversions and Customer Match through the Data Manager API (REST v1), the path Google requires for
 * new implementations: offline conversion uploads since June 15 2026, Customer Match since April 1 2026.
 *  - conversions:  POST https://datamanager.googleapis.com/v1/events:ingest
 *    https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/send-events
 *    https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/upgrade
 *  - lists:        POST https://datamanager.googleapis.com/v1/audienceMembers:ingest and audienceMembers:remove
 *    https://developers.google.com/data-manager/api/devguides/audiences/send-audience-members
 *  - errors:       google.rpc.Status, fast fail (one bad record fails the whole request)
 *    https://developers.google.com/data-manager/api/devguides/concepts/understand-errors
 *  - status:       GET  https://datamanager.googleapis.com/v1/requestStatus:retrieve?requestId=…
 *    https://developers.google.com/data-manager/api/devguides/diagnostics
 *    https://developers.google.com/data-manager/api/reference/rest/v1/requestStatus/retrieve
 * Scope: https://www.googleapis.com/auth/datamanager (asked for only when a workspace uses this API).
 *
 * A destination is the account that owns the conversion action or list (operatingAccount, the Google Ads customer id
 * without dashes), the account the signed-in Google user belongs to (loginAccount: the manager when the account sits
 * under one, else the account itself), and the conversion action or user list id (productDestinationId).
 *
 * Consent is sent only when the business confirmed it (both granted); otherwise the request carries none, so nothing
 * is claimed on anyone's behalf.
 */
import { ConnectorError } from "../errors";
import { codeFromStatus, requestJson } from "../http";
import type { AudienceMember, AudienceUploadResult, ConversionPayload, ConversionResult, DataManagerRequestState, DataManagerRequestStatus } from "../types";

const BASE = "https://datamanager.googleapis.com/v1";
/** Events per events:ingest request (Google's limit is 2,000). */
export const DATA_MANAGER_EVENT_BATCH = 2_000;
/** Members per audienceMembers request (Google's limit is 10,000). */
export const DATA_MANAGER_MEMBER_BATCH = 10_000;

export interface DataManagerTarget {
  /** Google Ads customer id that owns the conversion action or list */
  customerId: string;
  /** Manager account the sign-in reaches it through, if any */
  loginCustomerId?: string;
  /** Conversion action id or user list id */
  productDestinationId: string;
}

const account = (accountId: string) => ({ accountType: "GOOGLE_ADS", accountId: accountId.replace(/-/g, "") });

export const dataManagerDestination = (t: DataManagerTarget) => ({
  operatingAccount: account(t.customerId),
  loginAccount: account(t.loginCustomerId || t.customerId),
  productDestinationId: t.productDestinationId,
});

const grantedConsent = { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" } as const;

type RpcStatus = {
  error?: {
    code?: number;
    status?: string;
    message?: string;
    details?: {
      "@type"?: string;
      reason?: string;
      metadata?: Record<string, string>;
      fieldViolations?: { field?: string; description?: string; reason?: string }[];
    }[];
  };
};

/** google.rpc.Status → ConnectorError, in words the person fixing it can act on. */
export function mapDataManagerError(status: number, body: unknown): ConnectorError {
  const err = (body as RpcStatus | null)?.error;
  const details = err?.details ?? [];
  const info = details.find((d) => d["@type"]?.endsWith("google.rpc.ErrorInfo"));
  const violations = details.flatMap((d) => d.fieldViolations ?? []);
  const reason = info?.reason ?? "";
  const canonical = err?.status ?? "";
  const base = err?.message ?? `Google Data Manager API error (${status})`;

  if (reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT" || /insufficient authentication scopes/i.test(base)) {
    return new ConnectorError("PERMISSION_DENIED", "Your Google sign-in hasn't allowed the Data Manager API. On the Conversions page, choose \"Allow Data Manager access\" and sign in again with the same Google account.", body);
  }
  if (reason === "SERVICE_DISABLED") {
    return new ConnectorError("PERMISSION_DENIED", "The Data Manager API isn't enabled in this app's Google Cloud project. The operator needs to enable it.", body);
  }
  if (canonical === "UNAUTHENTICATED" || status === 401) return new ConnectorError("AUTH_EXPIRED", base, body);
  if (canonical === "PERMISSION_DENIED" || status === 403) {
    return new ConnectorError("PERMISSION_DENIED", `Google refused access: ${base} Check that the signed-in Google account can manage this Google Ads account.`, body);
  }
  if (canonical === "RESOURCE_EXHAUSTED" || status === 429) return new ConnectorError("RATE_LIMITED", base, body);
  if (canonical === "INVALID_ARGUMENT" || canonical === "NOT_FOUND" || canonical === "FAILED_PRECONDITION") {
    const first = violations[0];
    const why = first ? `${first.description ?? first.reason ?? "invalid value"}${first.field ? ` (${first.field})` : ""}` : base;
    return new ConnectorError("INVALID_REQUEST", `Google rejected the upload: ${why}`, body);
  }
  // UNAVAILABLE, INTERNAL, DEADLINE_EXCEEDED, UNKNOWN, ABORTED: worth retrying.
  return new ConnectorError(codeFromStatus(status), base, body);
}

type Ingest = { requestId?: string; fieldWarnings?: unknown[] };

function post(accessToken: string, path: string, body: unknown) {
  return requestJson<Ingest>(`${BASE}/${path}`, { method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, body, timeoutMs: 60_000 }, mapDataManagerError);
}

/** ISO 8601 with a UTC offset, as eventTimestamp takes it. */
const timestamp = (unix: number) => new Date(unix * 1000).toISOString();

/**
 * Offline click conversions (gclid). A late value (adjust_order_id) goes as the same transactionId again with the new
 * value: Data Manager treats a repeat transactionId in the same conversion action as an adjustment and restates the
 * value; the conversion is still counted once (the upgrade guide: restatements supported, retractions not). A
 * retraction (retract, a predicted value for a lead later lost) is therefore sent as a restatement to value 0:
 * "Unlike the Google Ads API, the Data Manager API doesn't support conversion retractions"
 * (https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/upgrade).
 */
export async function dataManagerConversions(accessToken: string, target: DataManagerTarget, events: ConversionPayload[], consentGranted: boolean): Promise<ConversionResult> {
  const out = events
    .filter((e) => (e.gclid || storeIdentifiers(e).length) && (!e.adjust_order_id || e.custom_data.value != null))
    .map((e) => ({
      ...(e.gclid ? { adIdentifiers: { gclid: e.gclid } } : { userData: { userIdentifiers: storeIdentifiers(e) } }),
      transactionId: e.adjust_order_id ?? e.event_id,
      eventTimestamp: timestamp(e.event_time),
      ...(e.custom_data.value != null ? { conversionValue: e.custom_data.value, currency: e.custom_data.currency } : {}),
      ...(e.action_source === "website" ? { eventSource: "WEB" } : e.action_source === "physical_store" ? { eventSource: "IN_STORE" } : {}),
    }));
  if (!out.length) return { received: 0, response: { skipped: "no click id" } };
  // Hashed user identifiers (offline sales without a click id) need the encoding of the hashes.
  const encoding = out.some((e) => "userData" in e) ? { encoding: "HEX" } : {};

  const requestIds: string[] = [];
  const fieldWarnings: unknown[] = [];
  for (let i = 0; i < out.length; i += DATA_MANAGER_EVENT_BATCH) {
    const res = await post(accessToken, "events:ingest", {
      destinations: [dataManagerDestination(target)],
      ...(consentGranted ? { consent: grantedConsent } : {}),
      ...encoding,
      events: out.slice(i, i + DATA_MANAGER_EVENT_BATCH),
      validateOnly: false,
    });
    if (res?.requestId) requestIds.push(res.requestId);
    fieldWarnings.push(...(res?.fieldWarnings ?? []));
  }
  return {
    received: out.length,
    response: { api: "DATA_MANAGER", requestIds, ...(fieldWarnings.length ? { fieldWarnings } : {}), ...(events.some((e) => e.adjust_order_id) ? { adjustment: true } : {}) },
  };
}

/**
 * Offline sales without a gclid are matched on the customer's hashed email and phone (SHA-256 hex, Google's
 * normalisation: email lower-cased with Gmail dots / +suffix removed, phone in E.164 with "+"), as userData
 * userIdentifiers with encoding HEX: https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/send-events
 * Only physical_store events carry these; lead and website events go on their click id alone.
 */
export function storeIdentifiers(e: ConversionPayload): ({ emailAddress: string } | { phoneNumber: string })[] {
  if (e.action_source !== "physical_store" || e.gclid) return [];
  return [...(e.user_data.em ?? []).slice(0, 1).map((emailAddress) => ({ emailAddress })), ...(e.user_data.ph ?? []).slice(0, 1).map((phoneNumber) => ({ phoneNumber }))];
}

/**
 * Customer Match members, already hashed (SHA-256, lowercase hex: email normalised, phone in E.164 with "+").
 * Adding confirms the Customer Match terms (termsOfServiceStatus ACCEPTED): the workspace confirmed its privacy
 * policy covers this before the list could be created.
 */
export async function dataManagerAudienceMembers(
  accessToken: string,
  target: DataManagerTarget,
  members: AudienceMember[],
  op: "ingest" | "remove",
  consentGranted: boolean,
): Promise<AudienceUploadResult> {
  const rows = members
    .map((m) => [...(m.email ? [{ emailAddress: m.email }] : []), ...(m.phone ? [{ phoneNumber: m.phone }] : [])])
    .filter((ids) => ids.length > 0)
    .map((userIdentifiers) => ({ userData: { userIdentifiers } }));
  if (!rows.length) return { received: 0, response: { members: 0 } };

  const requestIds: string[] = [];
  for (let i = 0; i < rows.length; i += DATA_MANAGER_MEMBER_BATCH) {
    const res = await post(accessToken, `audienceMembers:${op}`, {
      destinations: [dataManagerDestination(target)],
      audienceMembers: rows.slice(i, i + DATA_MANAGER_MEMBER_BATCH),
      encoding: "HEX",
      ...(op === "ingest"
        ? { termsOfService: { customerMatchTermsOfServiceStatus: "ACCEPTED" }, ...(consentGranted ? { consent: grantedConsent } : {}) }
        : {}),
      validateOnly: false,
    });
    if (res?.requestId) requestIds.push(res.requestId);
  }
  return { received: rows.length, response: { api: "DATA_MANAGER", members: rows.length, requestIds } };
}

type Counts = { reason?: string; recordCount?: string | number; recordIndices?: (string | number)[] }[];
type IngestionStatus = { recordCount?: string | number };
type RetrieveResponse = {
  requestStatusPerDestination?: {
    requestStatus?: string;
    errorInfo?: { errorCounts?: Counts };
    warningInfo?: { warningCounts?: Counts };
    eventsIngestionStatus?: IngestionStatus;
    audienceMembersIngestionStatus?: IngestionStatus;
    audienceMembersRemovalStatus?: IngestionStatus;
    removeAllAudienceMembersStatus?: IngestionStatus;
  }[];
};

/** int64 fields come as strings in JSON. */
const int = (v: string | number | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const byReason = (counts: Counts) => {
  const out = new Map<string, number>();
  for (const c of counts) out.set(c.reason ?? "UNKNOWN", (out.get(c.reason ?? "UNKNOWN") ?? 0) + int(c.recordCount));
  return [...out].map(([reason, recordCount]) => ({ reason, recordCount })).sort((a, b) => b.recordCount - a.recordCount);
};

/** Records rejected in one destination: a record listed under several reasons counts once when Google gives the indices. */
function rejected(counts: Counts) {
  if (counts.length && counts.every((c) => Array.isArray(c.recordIndices) && c.recordIndices.length === int(c.recordCount))) {
    return new Set(counts.flatMap((c) => c.recordIndices!.map(String))).size;
  }
  return Math.max(0, ...counts.map((c) => int(c.recordCount)));
}

/**
 * Rejected records by position in the request, with the first reason for each; null when any rejection came
 * without its indices (Google then gives a count only).
 */
function rejectedRecords(counts: Counts): { index: number; reason: string }[] | null {
  const out = new Map<number, string>();
  for (const c of counts) {
    const indices = Array.isArray(c.recordIndices) ? c.recordIndices.map((i) => Number(i)).filter((i) => Number.isInteger(i) && i >= 0) : [];
    if (indices.length < int(c.recordCount)) return null;
    for (const i of indices) if (!out.has(i)) out.set(i, c.reason ?? "UNKNOWN");
  }
  return [...out].sort((a, b) => a[0] - b[0]).map(([index, reason]) => ({ index, reason }));
}

/** The status of every destination of a request, folded into one (we send one destination per request). */
export function parseRequestStatus(body: unknown): DataManagerRequestStatus {
  const dests = (body as RetrieveResponse | null)?.requestStatusPerDestination ?? [];
  const states = dests.map((d) => d.requestStatus ?? "REQUEST_STATUS_UNKNOWN");
  const known = new Set<string>(["SUCCESS", "FAILED", "PARTIAL_SUCCESS"]);
  let state: DataManagerRequestState;
  if (states.includes("PROCESSING")) state = "PROCESSING";
  else if (!states.length || states.some((s) => !known.has(s))) state = "UNKNOWN";
  else if (states.every((s) => s === "SUCCESS")) state = "SUCCESS";
  else if (states.every((s) => s === "FAILED")) state = "FAILED";
  else state = "PARTIAL_SUCCESS";

  const records = dests.map((d) => {
    const s = d.eventsIngestionStatus ?? d.audienceMembersIngestionStatus ?? d.audienceMembersRemovalStatus ?? d.removeAllAudienceMembersStatus;
    return s?.recordCount == null ? null : int(s.recordCount);
  });
  const recordCount = records.some((r) => r != null) ? Math.max(...records.map((r) => r ?? 0)) : null;
  const errorCounts = dests.flatMap((d) => d.errorInfo?.errorCounts ?? []);
  let failedCount = Math.max(0, ...dests.map((d) => rejected(d.errorInfo?.errorCounts ?? [])));
  // FAILED means every record failed, even when Google lists no counts.
  if (state === "FAILED" && recordCount != null) failedCount = Math.max(failedCount, recordCount);
  return {
    state,
    recordCount,
    failedCount,
    errors: byReason(errorCounts),
    warnings: byReason(dests.flatMap((d) => d.warningInfo?.warningCounts ?? [])),
    // Indices are per destination; with one destination per request they are positions in what we sent.
    rejectedRecords: rejectedRecords(errorCounts),
  };
}

const notFound = (): DataManagerRequestStatus => ({ state: "NOT_FOUND", recordCount: null, failedCount: 0, errors: [], warnings: [], rejectedRecords: null });

/**
 * How Google processed a request it accepted earlier. Google's guidance: first check 30 minutes after the request,
 * then back off (x1.3, at most 60 minutes apart), for up to 24 hours. The credentials must reach the account the same
 * way the ingest request did (same login account), or Google answers PERMISSION_DENIED.
 */
export async function dataManagerRequestStatus(accessToken: string, requestId: string): Promise<DataManagerRequestStatus> {
  // NOT_FOUND: Google doesn't know the id (or no longer keeps it). Asking again won't change that, so it is an answer.
  let unknownId = false;
  try {
    const body = await requestJson<RetrieveResponse>(
      `${BASE}/requestStatus:retrieve`,
      { method: "GET", headers: { Authorization: `Bearer ${accessToken}` }, query: { requestId }, timeoutMs: 30_000 },
      (status, errBody) => {
        unknownId = status === 404 || (errBody as RpcStatus | null)?.error?.status === "NOT_FOUND";
        return mapDataManagerError(status, errBody);
      },
    );
    return parseRequestStatus(body);
  } catch (err) {
    if (unknownId) return notFound();
    throw err;
  }
}
