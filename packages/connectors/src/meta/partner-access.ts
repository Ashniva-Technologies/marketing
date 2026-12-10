/**
 * Client onboarding: an agency's Business Manager asks for access to a client's ad account and Page
 * (a partner request the client approves), and later checks whether it was approved.
 *
 * https://developers.facebook.com/docs/marketing-api/business-asset-management/guides/business-to-business
 *  - POST /{agency business id}/client_ad_accounts  adaccount_id=act_{id}, permitted_tasks=['ADVERTISE','ANALYZE']
 *  - POST /{agency business id}/client_pages        page_id={id},          permitted_tasks=['ADVERTISE','ANALYZE']
 *  The ad account's / Page's admins get a notification and must accept it; the agency can't.
 *  Access to these endpoints is limited (since 8 June 2021): apps without it get an error, and the
 *  caller then falls back to the manual steps (the client adds the agency as a partner).
 * Approved ad accounts are listed on GET /{business id}/client_ad_accounts and pending ones on
 * /{business id}/pending_client_ad_accounts (Business reference, https://developers.facebook.com/docs/marketing-api/reference/business/).
 */

export interface PartnerApi {
  get<T>(path: string, query: Record<string, string | number>): Promise<T>;
  post<T>(path: string, body: Record<string, string>): Promise<T>;
}

export const PARTNER_TASKS = ["ADVERTISE", "ANALYZE"] as const;

/** "act_123", "123" or an Ads Manager address with act=123 → "123". */
export function metaAdAccountId(input: string): string {
  const s = input.trim();
  const fromUrl = s.match(/[?&]act=(\d+)/);
  if (fromUrl) return fromUrl[1]!;
  return s.replace(/^act_/i, "");
}

export async function requestClientAdAccount(api: PartnerApi, businessId: string, adAccountId: string) {
  return api.post<Record<string, unknown>>(`/${businessId}/client_ad_accounts`, {
    adaccount_id: `act_${metaAdAccountId(adAccountId)}`,
    permitted_tasks: JSON.stringify(PARTNER_TASKS),
  });
}

export async function requestClientPage(api: PartnerApi, businessId: string, pageId: string) {
  return api.post<Record<string, unknown>>(`/${businessId}/client_pages`, { page_id: pageId.trim(), permitted_tasks: JSON.stringify(PARTNER_TASKS) });
}

/** ACTIVE once the ad account is among the agency business's client ad accounts; PENDING while the request waits. */
export async function clientAdAccountStatus(api: PartnerApi, businessId: string, adAccountId: string): Promise<"ACTIVE" | "PENDING" | "NONE"> {
  const id = metaAdAccountId(adAccountId);
  type Page<T> = { data?: T[] };
  const approved = await api.get<Page<{ account_id?: string; id?: string }>>(`/${businessId}/client_ad_accounts`, { fields: "account_id", limit: 500 });
  if ((approved.data ?? []).some((a) => a.account_id === id || a.id === `act_${id}`)) return "ACTIVE";
  const pending = await api.get<Page<{ ad_account?: { account_id?: string; id?: string } }>>(`/${businessId}/pending_client_ad_accounts`, { fields: "ad_account{account_id}", limit: 500 });
  if ((pending.data ?? []).some((r) => r.ad_account?.account_id === id || r.ad_account?.id === `act_${id}`)) return "PENDING";
  return "NONE";
}
