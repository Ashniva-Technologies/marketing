/**
 * Meta Custom Audiences from a customer list.
 *  - create: POST /act_{ad_account_id}/customaudiences (subtype CUSTOM, customer_file_source USER_PROVIDED_ONLY)
 *  - add:    POST   /{audience_id}/users
 *  - remove: DELETE /{audience_id}/users
 * Docs: https://developers.facebook.com/docs/marketing-api/audiences/guides/custom-audiences
 * Members go as already-hashed EMAIL and PHONE columns (multi-key schema), at most 10,000 rows a request; a
 * longer list is one upload session (session_id, batch_seq, last_batch_flag) so Meta treats it as a whole.
 */
import { randomInt } from "node:crypto";
import type { RequestOptions } from "../http";
import type { AudienceMember, AudienceUploadResult } from "../types";

export const META_AUDIENCE_BATCH = 10_000;

type Call = <T>(path: string, opts: RequestOptions) => Promise<T>;

export async function metaCreateCustomerAudience(call: Call, token: string, adAccountId: string, input: { name: string; description?: string }) {
  const res = await call<{ id: string }>(`/act_${adAccountId}/customaudiences`, {
    method: "POST",
    form: true,
    body: {
      access_token: token,
      name: input.name,
      description: input.description,
      subtype: "CUSTOM",
      customer_file_source: "USER_PROVIDED_ONLY",
    },
  });
  return { id: String(res.id) };
}

export async function metaAudienceUsers(call: Call, token: string, audienceId: string, members: AudienceMember[], method: "POST" | "DELETE"): Promise<AudienceUploadResult> {
  const rows = members.filter((m) => m.email || m.phone).map((m) => [m.email ?? "", m.phone ?? ""]);
  if (!rows.length) return { received: 0, response: { batches: 0 } };
  const sessionId = randomInt(1, 2 ** 47);
  const batches = Math.ceil(rows.length / META_AUDIENCE_BATCH);
  let received = 0;
  let invalid = 0;
  for (let i = 0; i < batches; i++) {
    const data = rows.slice(i * META_AUDIENCE_BATCH, (i + 1) * META_AUDIENCE_BATCH);
    const res = await call<{ num_received?: number; num_invalid_entries?: number }>(`/${encodeURIComponent(audienceId)}/users`, {
      method,
      form: true,
      timeoutMs: 60_000,
      body: {
        access_token: token,
        payload: JSON.stringify({ schema: ["EMAIL", "PHONE"], data }),
        session: JSON.stringify({ session_id: sessionId, batch_seq: i + 1, last_batch_flag: i === batches - 1, estimated_num_total: rows.length }),
      },
    });
    received += Number(res.num_received ?? data.length);
    invalid += Number(res.num_invalid_entries ?? 0);
  }
  return { received, response: { session_id: sessionId, batches, num_received: received, num_invalid_entries: invalid } };
}
