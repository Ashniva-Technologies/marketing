import type {
  BudgetOptimizerDTO,
  BudgetProposalDTO,
  GeoTestDTO,
  LiftStudyDTO,
  Platform,
  RegionLevel,
  RegionOptionsDTO,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

const ws = (id: string) => `/workspaces/${id}`;

export const optKeys = {
  optimizers: (w: string) => ["budget-optimizers", w] as const,
  optimizer: (w: string, id: string) => ["budget-optimizer", w, id] as const,
  campaigns: (w: string) => ["optimization-campaigns", w] as const,
  geoTests: (w: string) => ["geo-tests", w] as const,
  geoTest: (w: string, id: string) => ["geo-test", w, id] as const,
  studies: (w: string) => ["lift-studies", w] as const,
  regions: (w: string, level: RegionLevel) => ["lead-regions", w, level] as const,
};

export interface OptimizationCampaign {
  id: string;
  name: string;
  platform: Platform;
  status: string;
  dailyBudget: number | null;
  currency: string;
  account: string;
}

export const useBudgetOptimizers = (w: string) => useQuery({ queryKey: optKeys.optimizers(w), queryFn: () => api<BudgetOptimizerDTO[]>(`${ws(w)}/budget-optimizers`) });

export const useBudgetOptimizer = (w: string, id: string | null) =>
  useQuery({ queryKey: optKeys.optimizer(w, id ?? ""), queryFn: () => api<{ optimizer: BudgetOptimizerDTO; proposals: BudgetProposalDTO[] }>(`${ws(w)}/budget-optimizers/${id}`), enabled: !!id });

export const useOptimizationCampaigns = (w: string) => useQuery({ queryKey: optKeys.campaigns(w), queryFn: () => api<OptimizationCampaign[]>(`${ws(w)}/optimization/campaigns`), staleTime: 60_000 });

export const useGeoTests = (w: string) => useQuery({ queryKey: optKeys.geoTests(w), queryFn: () => api<GeoTestDTO[]>(`${ws(w)}/geo-tests`) });

export const useGeoTest = (w: string, id: string | null) => useQuery({ queryKey: optKeys.geoTest(w, id ?? ""), queryFn: () => api<GeoTestDTO>(`${ws(w)}/geo-tests/${id}`), enabled: !!id });

export const useLiftStudies = (w: string) => useQuery({ queryKey: optKeys.studies(w), queryFn: () => api<LiftStudyDTO[]>(`${ws(w)}/lift-studies`) });

export const useLeadRegions = (w: string, level: RegionLevel) => useQuery({ queryKey: optKeys.regions(w, level), queryFn: () => api<RegionOptionsDTO>(`${ws(w)}/incrementality/regions`, { query: { level } }), staleTime: 5 * 60_000 });

/** Refreshes everything the optimizer page and the approval lists show. */
export function useRefreshOptimization(w: string) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["budget-optimizers", w] }),
      qc.invalidateQueries({ queryKey: ["budget-optimizer", w] }),
      qc.invalidateQueries({ queryKey: ["rule-suggestions"] }),
      qc.invalidateQueries({ queryKey: ["campaigns"] }),
    ]);
}

export function useRefreshIncrementality(w: string) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["geo-tests", w] }),
      qc.invalidateQueries({ queryKey: ["geo-test", w] }),
      qc.invalidateQueries({ queryKey: ["lift-studies", w] }),
    ]);
}
