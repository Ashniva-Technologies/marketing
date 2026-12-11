/** fetch + JSON for CRM APIs, with each CRM's error turned into a CrmError the sync can act on. */

export type CrmErrorKind = "AUTH" | "PERMISSION" | "NOT_FOUND" | "INVALID" | "CONFLICT" | "RATE_LIMITED" | "UNAVAILABLE";

export class CrmError extends Error {
  constructor(
    public readonly kind: CrmErrorKind,
    message: string,
    public readonly status?: number,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "CrmError";
  }
  /** Won't fix itself by waiting: the sync pauses at once and the team is told. */
  get stopsSync() {
    return this.kind === "AUTH" || this.kind === "PERMISSION";
  }
}

export const isCrmError = (err: unknown): err is CrmError => err instanceof CrmError;

function kindOf(status: number, code?: string): CrmErrorKind {
  if (status === 401 || code === "INVALID_SESSION_ID" || code === "INVALID_TOKEN" || code === "invalid_grant" || code === "AUTHENTICATION_FAILURE") return "AUTH";
  if (status === 429 || code === "REQUEST_LIMIT_EXCEEDED" || code === "RATE_LIMIT") return "RATE_LIMITED";
  if (status === 403 || code === "OAUTH_SCOPE_MISMATCH" || code === "NO_PERMISSION") return "PERMISSION";
  if (status === 404) return "NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status >= 500) return "UNAVAILABLE";
  return "INVALID";
}

/** The message and code from the error bodies of HubSpot, Zoho, Salesforce and LeadSquared. */
function describe(body: unknown): { message?: string; code?: string } {
  if (Array.isArray(body)) {
    const first = body[0] as { message?: string; errorCode?: string } | undefined;
    return { message: first?.message, code: first?.errorCode };
  }
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    const msg = (b.message ?? b.error_description ?? b.ExceptionMessage ?? b.Message ?? (typeof b.error === "string" ? b.error : undefined)) as string | undefined;
    const code = (b.code ?? b.errorType ?? b.error ?? b.ExceptionType ?? b.category) as string | undefined;
    return { message: typeof msg === "string" ? msg : undefined, code: typeof code === "string" ? code : undefined };
  }
  return {};
}

export interface CrmRequest extends Omit<RequestInit, "body"> {
  label: string;
  /** JSON body (sent as application/json) or form fields */
  json?: unknown;
  form?: Record<string, string>;
  /** Statuses that mean "nothing here" and return null instead of throwing (e.g. 404, 204) */
  emptyOn?: number[];
  timeoutMs?: number;
}

export async function crmFetch<T>(url: string, req: CrmRequest): Promise<T | null> {
  const headers = new Headers(req.headers);
  let body: string | undefined;
  if (req.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(req.json);
  } else if (req.form) {
    headers.set("Content-Type", "application/x-www-form-urlencoded");
    body = new URLSearchParams(req.form).toString();
  }
  headers.set("Accept", "application/json");
  let res: Response;
  try {
    res = await fetch(url, { ...req, headers, body, signal: AbortSignal.timeout(req.timeoutMs ?? 30_000) });
  } catch (err) {
    throw new CrmError("UNAVAILABLE", `Couldn't reach ${req.label}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (res.status === 204 || res.status === 304 || req.emptyOn?.includes(res.status)) return null;
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  if (!res.ok) {
    const { message, code } = describe(parsed);
    throw new CrmError(kindOf(res.status, code), `${req.label}: ${message ?? `HTTP ${res.status}`}`.slice(0, 500), res.status, parsed);
  }
  return parsed as T;
}

/** Splits "Asha Rao Kumar" into first and last name; CRMs need a last name. */
export function splitName(name: string | null, email: string | null): { first: string | null; last: string } {
  const n = name?.trim().replace(/\s+/g, " ");
  if (n) {
    const i = n.lastIndexOf(" ");
    return i > 0 ? { first: n.slice(0, i), last: n.slice(i + 1) } : { first: null, last: n };
  }
  return { first: null, last: email?.split("@")[0] || "Unknown" };
}

export const toNumber = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

export const maxDate = (dates: Date[], fallback: Date) => dates.reduce((a, b) => (b > a ? b : a), fallback);
/** A CRM date (ISO text or epoch ms); null when missing or unreadable. */
export const dateOrNull = (v: unknown): Date | null => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const d = typeof v === "string" && /^\d{10,}$/.test(v) ? new Date(Number(v)) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
