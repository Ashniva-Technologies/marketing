/**
 * Google Ads Customer Match through the Google Ads API (REST, the version the connector is configured with):
 *  - create: POST /customers/{cid}/userLists:mutate with a crmBasedUserList (CONTACT_INFO, FIRST_PARTY)
 *  - upload: POST /customers/{cid}/offlineUserDataJobs:create (CUSTOMER_MATCH_USER_LIST),
 *            POST /{job}:addOperations (create or remove operations), then POST /{job}:run
 * Docs: https://developers.google.com/google-ads/api/docs/remarketing/audience-segments/customer-match/get-started
 * Members go through the Data Manager API by default (data-manager.ts): since April 1 2026 OfflineUserDataJobService
 * only works for Google Cloud projects with earlier Customer Match activity. This legacy upload stays for workspaces
 * that picked it. Creating the list itself (userLists:mutate) still uses the Google Ads API on both paths.
 * Identifiers are already hashed: email lowercased (for @gmail.com / @googlemail.com, dots and any "+suffix" removed from the name), phone in
 * E.164 with the "+", each SHA-256 hex.
 */
import { ConnectorError } from "../errors";
import type { RequestOptions } from "../http";
import type { AudienceMember, AudienceUploadResult } from "../types";

/** Operations per addOperations request (Google allows up to 100,000 identifiers; smaller requests fail smaller). */
export const GOOGLE_AUDIENCE_BATCH = 10_000;

type Ads = <T>(path: string, opts: RequestOptions & { loginCustomerId?: string }) => Promise<T>;

export async function googleCreateUserList(ads: Ads, customerId: string, loginCustomerId: string | undefined, input: { name: string; description?: string }) {
  const res = await ads<{ results?: { resourceName?: string }[] }>(`/customers/${customerId}/userLists:mutate`, {
    method: "POST",
    loginCustomerId,
    body: {
      operations: [
        {
          create: {
            name: input.name,
            description: input.description,
            membershipStatus: "OPEN",
            // Days a member stays without being uploaded again. 540 is Google's maximum (and default) since
            // April 7, 2025, when Customer Match lists lost the "no expiry" value 10000; every sync re-uploads members.
            membershipLifeSpan: 540,
            crmBasedUserList: { uploadKeyType: "CONTACT_INFO", dataSourceType: "FIRST_PARTY" },
          },
        },
      ],
    },
  });
  const name = res.results?.[0]?.resourceName;
  const id = name?.split("/").pop();
  if (!id) throw new ConnectorError("PLATFORM_ERROR", "Google did not return the new customer list.", res);
  return { id };
}

export async function googleUserListMembers(
  ads: Ads,
  customerId: string,
  loginCustomerId: string | undefined,
  userListId: string,
  members: AudienceMember[],
  op: "create" | "remove",
  consentGranted = false,
): Promise<AudienceUploadResult> {
  const operations = members
    .map((m) => [...(m.email ? [{ hashedEmail: m.email }] : []), ...(m.phone ? [{ hashedPhoneNumber: m.phone }] : [])])
    .filter((ids) => ids.length > 0)
    .map((userIdentifiers) => ({ [op]: { userIdentifiers } }));
  if (!operations.length) return { received: 0, response: { operations: 0 } };

  const job = await ads<{ resourceName?: string }>(`/customers/${customerId}/offlineUserDataJobs:create`, {
    method: "POST",
    loginCustomerId,
    body: {
      job: {
        type: "CUSTOMER_MATCH_USER_LIST",
        customerMatchUserListMetadata: {
          userList: `customers/${customerId}/userLists/${userListId}`,
          // Claimed only when the business confirmed these people consented; otherwise left unspecified.
          ...(consentGranted ? { consent: { adUserData: "GRANTED", adPersonalization: "GRANTED" } } : {}),
        },
      },
    },
  });
  if (!job.resourceName) throw new ConnectorError("PLATFORM_ERROR", "Google did not create the upload job.", job);

  for (let i = 0; i < operations.length; i += GOOGLE_AUDIENCE_BATCH) {
    const res = await ads<{ partialFailureError?: { message?: string } }>(`/${job.resourceName}:addOperations`, {
      method: "POST",
      loginCustomerId,
      timeoutMs: 60_000,
      body: { enablePartialFailure: true, operations: operations.slice(i, i + GOOGLE_AUDIENCE_BATCH) },
    });
    if (res.partialFailureError) throw new ConnectorError("INVALID_REQUEST", res.partialFailureError.message ?? "Google rejected part of the list.", res);
  }
  // Runs on Google's side (it can take hours); the list fills in as it does.
  const run = await ads<Record<string, unknown>>(`/${job.resourceName}:run`, { method: "POST", loginCustomerId, body: {} });
  return { received: operations.length, response: { job: job.resourceName, operations: operations.length, operation: run?.name ?? null } };
}
