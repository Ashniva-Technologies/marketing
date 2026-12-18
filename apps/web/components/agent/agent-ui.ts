import { PLATFORM_INFO, type Platform } from "@ashniva/shared";

/** Each platform's colour on Ashniva's screens (theme chart tokens, so dark mode follows). */
const COLOR: Partial<Record<Platform, string>> = { META: "var(--chart-1)", GOOGLE: "var(--chart-2)" };
const FALLBACK = ["var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

export const platformColor = (p: Platform, i = 0) => COLOR[p] ?? FALLBACK[i % FALLBACK.length]!;
/** Short name: "Meta", "Google" (the catalog says "Meta Ads"). */
export const platformName = (p: Platform) => (PLATFORM_INFO[p]?.name ?? p).replace(/ Ads$/, "");

/** "/din" for a daily budget, "kul" (in total) otherwise. */
export const periodLabel = (period: "DAILY" | "TOTAL" | undefined) => (period === "DAILY" ? "daily" : "total");

/** Link to an agent-built draft in the normal campaign builder. */
export const builderHref = (workspaceId: string, draftId: string) => `/w/${workspaceId}/campaigns/new?draft=${encodeURIComponent(draftId)}`;
export const agentHref = (workspaceId: string, runId?: string | null) => `/w/${workspaceId}/agent${runId ? `?run=${encodeURIComponent(runId)}` : ""}`;

/** Ashniva's face for a run: thinking while busy, happy once something launched, sorry when it failed. */
export function taraMood(run: { status: string; launch?: { ok: boolean }[] | null } | null | undefined, busy = false): "idle" | "thinking" | "happy" | "sorry" {
  if (busy || run?.status === "BUILDING" || run?.status === "LAUNCHING") return "thinking";
  if (run?.status === "FAILED") return "sorry";
  if (run?.status === "DONE" && run.launch?.some((r) => r.ok)) return "happy";
  return "idle";
}
