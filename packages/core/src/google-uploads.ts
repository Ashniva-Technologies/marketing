/**
 * Which Google API takes a workspace's offline conversions and Customer Match uploads, and the checks before using it.
 * Data Manager is the default (Google requires it for new implementations); the legacy Google Ads API uploads stay
 * selectable for workspaces whose Google Cloud project Google has allowlisted.
 */
import { ConnectorError, type UploadOptions } from "@ashniva/connectors";
import type { GoogleUploadApi, PlatformConnection } from "@ashniva/db";
import { GOOGLE_DATA_MANAGER_SCOPE } from "@ashniva/shared";

export const DATA_MANAGER_SCOPE_MISSING =
  "Your Google sign-in hasn't allowed the Data Manager API yet. On the Conversions page, choose \"Allow Data Manager access\" and sign in again with the same Google account.";

/** Sample logins never call Google; a live one needs the Data Manager scope on its token. */
export const hasDataManagerScope = (connection: Pick<PlatformConnection, "mode" | "scopes">) =>
  connection.mode === "DEMO" || connection.scopes.includes(GOOGLE_DATA_MANAGER_SCOPE);

/**
 * Options for a Google upload. Throws PERMISSION_DENIED (which pauses sending at once) when the Data Manager API is
 * picked but the login never allowed it: every request would fail the same way until someone signs in again.
 */
export function googleUploadOptions(api: GoogleUploadApi, consentAt: Date | null, connection: Pick<PlatformConnection, "mode" | "scopes"> | null): UploadOptions {
  if (api === "DATA_MANAGER" && connection && !hasDataManagerScope(connection)) {
    throw new ConnectorError("PERMISSION_DENIED", DATA_MANAGER_SCOPE_MISSING);
  }
  return { api, consentGranted: Boolean(consentAt) };
}

/**
 * Data Manager API requests are processed after the 200, so the worker checks them later (requestStatus:retrieve).
 * Google's guidance (https://developers.google.com/data-manager/api/devguides/diagnostics): first check 30 minutes
 * after the request, then back off by 1.3x up to 60 minutes apart, for at most 24 hours.
 */
export const DATA_MANAGER_FIRST_CHECK_MS = 30 * 60_000;

/** The Data Manager request ids an upload answered with (none for the legacy API or other platforms). */
export function dataManagerRequestIds(response: unknown): string[] {
  const r = response as { api?: unknown; requestIds?: unknown } | null;
  if (r?.api !== "DATA_MANAGER" || !Array.isArray(r.requestIds)) return [];
  return r.requestIds.filter((id): id is string => typeof id === "string" && id.length > 0);
}

/** Columns that queue the first status check of a fresh upload, or clear an earlier one when there is nothing to check. */
export const firstRequestCheck = (hasRequest: boolean, now = new Date()) =>
  hasRequest
    ? { googleRequestState: "PENDING", googleStatusCheckedAt: null, googleStatusNextAt: new Date(now.getTime() + DATA_MANAGER_FIRST_CHECK_MS) }
    : { googleRequestState: null, googleStatusCheckedAt: null, googleStatusNextAt: null };
