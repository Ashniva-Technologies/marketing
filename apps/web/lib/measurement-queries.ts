import type {
  Ga4PropertyOption,
  GscSiteOption,
  MmmOverviewDTO,
  RcaMetric,
  RcaNarrativeDTO,
  RcaResultDTO,
  SearchAnalyticsReportDTO,
  SearchAnalyticsSetupDTO,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

const ws = (id: string) => `/workspaces/${id}`;

export const measurementKeys = {
  setup: (w: string) => ["search-analytics", w, "setup"] as const,
  options: (w: string, c: string) => ["search-analytics", w, "options", c] as const,
  report: (w: string, from: string, to: string) => ["search-analytics", w, "report", from, to] as const,
  rca: (w: string, q: RcaParams) => ["root-cause", w, q] as const,
  mmm: (w: string) => ["mmm", w] as const,
};

export interface RcaParams {
  metric: RcaMetric;
  from: string;
  to: string;
  compareFrom?: string;
  compareTo?: string;
  platform?: string;
  campaignId?: string;
}

export const useSearchSetup = (w: string) =>
  useQuery({ queryKey: measurementKeys.setup(w), queryFn: () => api<SearchAnalyticsSetupDTO>(`${ws(w)}/search-analytics/setup`), refetchInterval: (q) => (q.state.data?.link?.syncStatus === "running" ? 5000 : false) });

export const useSearchOptions = (w: string, connectionId: string | null) =>
  useQuery({
    queryKey: measurementKeys.options(w, connectionId ?? ""),
    queryFn: () => api<{ properties: Ga4PropertyOption[]; sites: GscSiteOption[]; scopes: { analytics: boolean; searchConsole: boolean } }>(`${ws(w)}/search-analytics/options`, { query: { connectionId: connectionId! } }),
    enabled: !!connectionId,
    staleTime: 5 * 60_000,
  });

export const useSearchReport = (w: string, from: string, to: string, enabled = true) =>
  useQuery({ queryKey: measurementKeys.report(w, from, to), queryFn: () => api<SearchAnalyticsReportDTO>(`${ws(w)}/search-analytics/report`, { query: { from, to } }), enabled });

const rcaQuery = (q: RcaParams) => Object.fromEntries(Object.entries(q).filter(([, v]) => v != null && v !== "")) as Record<string, string>;

export const useRootCause = (w: string, q: RcaParams | null) =>
  useQuery({ queryKey: measurementKeys.rca(w, q ?? ({} as RcaParams)), queryFn: () => api<RcaResultDTO>(`${ws(w)}/root-cause`, { query: rcaQuery(q!) }), enabled: !!q, staleTime: 60_000 });

export const fetchRootCauseNarrative = (w: string, q: RcaParams) => api<{ analysis: RcaResultDTO; narrative: RcaNarrativeDTO }>(`${ws(w)}/root-cause/narrative`, { method: "POST", body: rcaQuery(q) });

export const useMmm = (w: string) =>
  useQuery({
    queryKey: measurementKeys.mmm(w),
    queryFn: () => api<MmmOverviewDTO>(`${ws(w)}/mmm`),
    refetchInterval: (q) => (q.state.data?.latest && (q.state.data.latest.status === "queued" || q.state.data.latest.status === "running") ? 4000 : false),
  });

export function useRefreshMeasurement(w: string) {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ["search-analytics", w] }), qc.invalidateQueries({ queryKey: ["mmm", w] })]);
}
