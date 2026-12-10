/**
 * Google Ads Customer Match through the Google Ads API (REST, the version the connector is configured with):
 *  - create: POST /customers/{cid}/userLists:mutate with a crmBasedUserList (CONTACT_INFO, FIRST_PARTY)
 *  - upload: POST /customers/{cid}/offlineUserDataJobs:create (CUSTOMER_MATCH_USER_LIST),
 *            POST /{job}:addOperations (create or remove operations), then POST /{job}:run
 * Docs: https://developers.google.com/google-ads/api/docs/remarketing/audience-segments/customer-match/get-started
 * This path, not the Data Manager API, because it runs on the connector's existing adwords OAuth scope and base URL;
 * the Data Manager API needs its own scope and a new consent from every user.
 * Identifiers are already hashed: email lowercased (dots removed before @gmail.com / @googlemail.com), phone in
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
            // The longest Google allows: members stay until this app removes them.
            membershipLifeSpan: 10000,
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
          // The workspace confirmed its privacy policy covers this before the list could be created.
          consent: { adUserData: "GRANTED", adPersonalization: "GRANTED" },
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
