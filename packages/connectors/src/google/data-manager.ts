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
import type { AudienceMember, AudienceUploadResult, ConversionPayload, ConversionResult } from "../types";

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
 * value; the conversion is still counted once (the upgrade guide: restatements supported, retractions not).
 */
export async function dataManagerConversions(accessToken: string, target: DataManagerTarget, events: ConversionPayload[], consentGranted: boolean): Promise<ConversionResult> {
  const out = events
    .filter((e) => e.gclid && (!e.adjust_order_id || e.custom_data.value != null))
    .map((e) => ({
      adIdentifiers: { gclid: e.gclid },
      transactionId: e.adjust_order_id ?? e.event_id,
      eventTimestamp: timestamp(e.event_time),
      ...(e.custom_data.value != null ? { conversionValue: e.custom_data.value, currency: e.custom_data.currency } : {}),
      ...(e.action_source === "website" ? { eventSource: "WEB" } : {}),
    }));
  if (!out.length) return { received: 0, response: { skipped: "no click id" } };

  const requestIds: string[] = [];
  const fieldWarnings: unknown[] = [];
  for (let i = 0; i < out.length; i += DATA_MANAGER_EVENT_BATCH) {
    const res = await post(accessToken, "events:ingest", {
      destinations: [dataManagerDestination(target)],
      ...(consentGranted ? { consent: grantedConsent } : {}),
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
