/**
 * Fetch for the client portal (an agency's own domain). Same shape as `api`, but refreshes
 * through the portal's own endpoint and sends signed-out visitors to the portal sign-in page.
 */
import type { ApiErrorBody } from "@ashniva/shared";
import { ApiError } from "./api";

type Query = Record<string, string | number | boolean | null | undefined>;

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  refreshing ??= fetch("/api/portal/auth/refresh", { method: "POST", credentials: "include" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

const NO_REFRESH = ["/auth/"];

export async function portalApi<T = void>(path: string, opts: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; query?: Query; redirectOn401?: boolean } = {}): Promise<T> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  const url = `/api/portal${path}${params.size ? `?${params}` : ""}`;
  const send = () =>
    fetch(url, {
      method: opts.method ?? "GET",
      credentials: "include",
      headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  let res = await send();
  if (res.status === 401 && !NO_REFRESH.some((p) => path.startsWith(p))) {
    if (await refresh()) res = await send();
    else if (opts.redirectOn401 !== false && typeof window !== "undefined") {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    }
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? "UNKNOWN", err?.message ?? "Something went wrong. Please try again.", err?.details);
  }
  return data as T;
}
