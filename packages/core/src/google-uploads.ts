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
