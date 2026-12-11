/**
 * Client onboarding: an agency's manager account (MCC) invites a client's Google Ads account, and
 * later checks whether the client accepted.
 *
 * Flow (https://developers.google.com/google-ads/api/docs/account-management/linking-manager-accounts):
 *  1. The manager calls CustomerClientLinkService.MutateCustomerClientLink with `operation.create`
 *     = { client_customer: "customers/{client}", status: PENDING }; customer_id and login-customer-id
 *     are both the manager. The result's resource name is
 *     customers/{manager}/customerClientLinks/{client}~{manager_link_id}.
 *  2. The client accepts (Google Ads → Admin → Access and security → Managers → Accept, or the
 *     invitation email; https://support.google.com/google-ads/answer/7459601).
 *  3. The manager reads customer_client_link.status (ManagerLinkStatus: PENDING, ACTIVE, REFUSED,
 *     CANCELED, INACTIVE; https://developers.google.com/google-ads/api/reference/rpc/v22/ManagerLinkStatusEnum.ManagerLinkStatus).
 * REST mapping of the RPC: POST /{version}/customers/{manager}/customerClientLinks:mutate with
 * { operation, validateOnly }, the usual Google Ads REST convention for single-operation services.
 */

export type ManagerLinkStatus = "PENDING" | "ACTIVE" | "REFUSED" | "CANCELED" | "INACTIVE" | "NONE";

export interface ManagerLinkApi {
  post<T>(path: string, body: unknown, loginCustomerId: string): Promise<T>;
  search(customerId: string, query: string, loginCustomerId: string): Promise<Record<string, any>[]>;
}

/** Google Ads customer ids are 10 digits; people paste them as 123-456-7890. */
export const googleCustomerId = (input: string) => input.replace(/[\s-]/g, "");

/** Sends the manager link invitation. Returns the link's resource name. */
export async function inviteClientLink(api: ManagerLinkApi, managerId: string, clientId: string): Promise<string | null> {
  const manager = googleCustomerId(managerId);
  const client = googleCustomerId(clientId);
  const res = await api.post<{ result?: { resourceName?: string } }>(
    `/customers/${manager}/customerClientLinks:mutate`,
    { operation: { create: { clientCustomer: `customers/${client}`, status: "PENDING" } } },
    manager,
  );
  return res.result?.resourceName ?? null;
}

/** The newest link between the manager and this client as the manager sees it; NONE when there is none. */
export async function clientLinkStatus(api: ManagerLinkApi, managerId: string, clientId: string): Promise<{ status: ManagerLinkStatus; managerLinkId: string | null }> {
  const manager = googleCustomerId(managerId);
  const client = googleCustomerId(clientId);
  if (!/^\d{10}$/.test(client)) return { status: "NONE", managerLinkId: null };
  const rows = await api.search(
    manager,
    `SELECT customer_client_link.client_customer, customer_client_link.manager_link_id, customer_client_link.status
     FROM customer_client_link
     WHERE customer_client_link.client_customer = 'customers/${client}'`,
    manager,
  );
  const links = rows
    .map((r) => r.customerClientLink as { status?: string; managerLinkId?: string | number } | undefined)
    .filter((l): l is { status?: string; managerLinkId?: string | number } => Boolean(l))
    .sort((a, b) => Number(b.managerLinkId ?? 0) - Number(a.managerLinkId ?? 0));
  const link = links.find((l) => l.status === "ACTIVE") ?? links[0];
  if (!link) return { status: "NONE", managerLinkId: null };
  const known: ManagerLinkStatus[] = ["PENDING", "ACTIVE", "REFUSED", "CANCELED", "INACTIVE"];
  const status = known.includes(link.status as ManagerLinkStatus) ? (link.status as ManagerLinkStatus) : "NONE";
  return { status, managerLinkId: link.managerLinkId != null ? String(link.managerLinkId) : null };
}
