/**
 * Google Ads lead form extensions post each new lead to a webhook. This reads that payload into the
 * shape the CRM intake understands, so Google leads are stored, deduplicated and logged the same way.
 */
import { timingSafeEqual } from "node:crypto";
import { sha256 } from "./crypto";

/** True when `given` is the secret whose hash is `expectedHash`. Compared in constant time. */
export function googleKeyMatches(given: unknown, expectedHash: string | null): boolean {
  if (typeof given !== "string" || !given || !expectedHash) return false;
  const a = Buffer.from(sha256(given.slice(0, 200)));
  const b = Buffer.from(expectedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

const str = (v: unknown, max = 500): string | null => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) || null : null);

/**
 * Columns Google names itself; anything else is kept as a form answer under its question name.
 * Payload: https://developers.google.com/google-ads/webhook/docs/implementation
 */
const KNOWN: Record<string, string> = { FULL_NAME: "name", FIRST_NAME: "firstName", LAST_NAME: "lastName", EMAIL: "email", PHONE_NUMBER: "phone" };
/** Used only when the form has no EMAIL / PHONE_NUMBER column. */
const WORK: Record<string, string> = { WORK_EMAIL: "email", WORK_PHONE: "phone" };

export function googleLeadToIntake(body: Record<string, unknown>): Record<string, unknown> {
  const columns = Array.isArray(body.user_column_data) ? body.user_column_data : [];
  const mapped: Record<string, string> = {};
  const work: Record<string, string> = {};
  const fields: Record<string, string[]> = {};
  for (const c of columns.slice(0, 50)) {
    if (!c || typeof c !== "object") continue;
    const col = c as Record<string, unknown>;
    const id = str(col.column_id, 60)?.toUpperCase();
    const value = str(col.string_value);
    if (!value) continue;
    const known = id ? KNOWN[id] : undefined;
    if (known) mapped[known] ??= value;
    else if (id && WORK[id]) work[WORK[id]!] ??= value;
    else {
      const key = (str(col.column_name, 100) ?? id ?? "answer").slice(0, 100);
      if (key !== "__proto__") fields[key] = [...(fields[key] ?? []), value].slice(0, 20);
    }
  }
  for (const [k, v] of Object.entries(work)) mapped[k] ??= v;
  for (const k of ["campaign_id", "form_id", "adgroup_id", "creative_id", "asset_group_id"]) {
    const v = str(body[k], 100);
    if (v) fields[k] = [v];
  }
  // ISO-8601; an unreadable one is dropped rather than rejecting the lead (Google doesn't retry a 4xx).
  const rawSubmitted = str(body.lead_submit_time, 40);
  const submitted = rawSubmitted && !Number.isNaN(Date.parse(rawSubmitted)) ? rawSubmitted : null;
  return { id: str(body.lead_id, 100), ...mapped, ...(submitted ? { createdAt: submitted } : {}), gclid: str(body.gcl_id ?? body.gclid, 200), source: "google", ...(body.value != null ? { value: str(body.value, 40) } : {}), fields };
}
