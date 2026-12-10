import type { SiteLeakDTO, SiteUntaggedDTO, SiteMismatchDTO, SiteShareDTO, SiteAttributionDTO, SiteCohortsDTO, SiteInsightDTO, SiteExperienceDTO, SiteFormsDTO, SiteReplayDTO, SiteReplayListItemDTO, SiteFunnelDTO, HeatmapAdFilter, SiteHeatmapWithSourcesDTO, SiteGoal, SiteJourneyDTO, SiteOverviewDTO, SitePropertyDTO, SiteRealtimeDTO } from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useDateRange } from "./date-range";

const base = (ws: string) => `/workspaces/${ws}/site`;

export function useSiteProperties(ws: string) {
  return useQuery({ queryKey: ["site-properties", ws], queryFn: () => api<SitePropertyDTO[]>(`${base(ws)}/properties`) });
}

export function useSiteOverview(ws: string, propertyId: string | undefined) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["site-overview", ws, propertyId, from, to],
    queryFn: () => api<SiteOverviewDTO>(`${base(ws)}/properties/${propertyId}/overview`, { query: { from, to } }),
    enabled: ready && !!propertyId,
    placeholderData: keepPreviousData,
  });
}

export function useSiteRealtime(ws: string, propertyId: string | undefined) {
  return useQuery({
    queryKey: ["site-realtime", ws, propertyId],
    queryFn: () => api<SiteRealtimeDTO>(`${base(ws)}/properties/${propertyId}/realtime`),
    enabled: !!propertyId,
    refetchInterval: 8000,
  });
}

export function useLeadJourney(ws: string, leadId: string | null) {
  return useQuery({ queryKey: ["lead-journey", ws, leadId], queryFn: () => api<SiteJourneyDTO>(`${base(ws)}/leads/${leadId}/journey`), enabled: !!leadId });
}

export function useRunFunnel(ws: string, propertyId: string | undefined) {
  const { from, to } = useDateRange();
  return useMutation({
    mutationFn: (steps: { label: string; type: "page" | "event"; match: string }[]) =>
      api<SiteFunnelDTO>(`${base(ws)}/properties/${propertyId}/funnel`, { method: "POST", query: { from, to }, body: { steps } }),
  });
}

export function useSiteMutations(ws: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["site-properties", ws] });
  return {
    create: useMutation({ mutationFn: (body: { name: string; domain: string }) => api<SitePropertyDTO>(`${base(ws)}/properties`, { method: "POST", body }), onSuccess: refresh }),
    update: useMutation({ mutationFn: ({ id, ...body }: { id: string; name?: string; goals?: SiteGoal[]; replayEnabled?: boolean; replaySamplePct?: number; autoPause?: boolean; weeklyEmailTo?: string[] }) => api<SitePropertyDTO>(`${base(ws)}/properties/${id}`, { method: "PATCH", body }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api(`${base(ws)}/properties/${id}`, { method: "DELETE" }), onSuccess: refresh }),
  };
}

export function useSiteHeatmap(ws: string, propertyId: string | undefined, path: string | undefined, device: string, adFilter: HeatmapAdFilter = {}) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["site-heatmap", ws, propertyId, path, device, from, to, adFilter.campaign, adFilter.ad, adFilter.source],
    // per-ad heatmap: campaign / ad / source filters are sent only when set
    queryFn: () => api<SiteHeatmapWithSourcesDTO>(`${base(ws)}/properties/${propertyId}/heatmap`, { query: { from, to, ...(path ? { path } : {}), ...(device !== "all" ? { device } : {}), ...(adFilter.campaign ? { campaign: adFilter.campaign } : {}), ...(adFilter.ad ? { ad: adFilter.ad } : {}), ...(adFilter.source ? { source: adFilter.source } : {}) } }),
    enabled: ready && !!propertyId,
    placeholderData: keepPreviousData,
  });
}

export function useSiteExperience(ws: string, propertyId: string | undefined) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["site-experience", ws, propertyId, from, to],
    queryFn: () => api<SiteExperienceDTO>(`${base(ws)}/properties/${propertyId}/experience`, { query: { from, to } }),
    enabled: ready && !!propertyId,
    placeholderData: keepPreviousData,
  });
}

export function useSiteForms(ws: string, propertyId: string | undefined, pick: { path: string; form: string } | null) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["site-forms", ws, propertyId, pick?.path, pick?.form, from, to],
    queryFn: () => api<SiteFormsDTO>(`${base(ws)}/properties/${propertyId}/forms`, { query: { from, to, ...(pick ?? {}) } }),
    enabled: ready && !!propertyId,
    placeholderData: keepPreviousData,
  });
}

export function useSiteReplays(ws: string, propertyId: string | undefined) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["site-replays", ws, propertyId, from, to],
    queryFn: () => api<SiteReplayListItemDTO[]>(`${base(ws)}/properties/${propertyId}/replays`, { query: { from, to } }),
    enabled: ready && !!propertyId,
  });
}

export function useSiteReplay(ws: string, propertyId: string | undefined, sessionId: string | null) {
  return useQuery({
    queryKey: ["site-replay", ws, propertyId, sessionId],
    queryFn: () => api<SiteReplayDTO>(`${base(ws)}/properties/${propertyId}/replays/${sessionId}`),
    enabled: !!propertyId && !!sessionId,
    staleTime: 5 * 60_000,
  });
}

export function useDeleteReplay(ws: string, propertyId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api(`${base(ws)}/properties/${propertyId}/replays/${sessionId}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["site-replays", ws, propertyId] }),
  });
}

function useRanged<T>(key: string, ws: string, propertyId: string | undefined, path: string) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: [key, ws, propertyId, from, to],
    queryFn: () => api<T>(`${base(ws)}/properties/${propertyId}/${path}`, { query: { from, to } }),
    enabled: ready && !!propertyId,
    placeholderData: keepPreviousData,
  });
}
export const useSiteAttribution = (ws: string, id: string | undefined) => useRanged<SiteAttributionDTO>("site-attribution", ws, id, "attribution");
export const useSiteCohorts = (ws: string, id: string | undefined) => useRanged<SiteCohortsDTO>("site-cohorts", ws, id, "cohorts");
export const useSiteInsights = (ws: string, id: string | undefined) => useRanged<SiteInsightDTO[]>("site-insights", ws, id, "insights");

export const useSiteLeak = (ws: string, id: string | undefined) => useRanged<SiteLeakDTO>("site-leak", ws, id, "leak");
export const useSiteMismatch = (ws: string, id: string | undefined) => useRanged<SiteMismatchDTO>("site-mismatch", ws, id, "mismatch");
export const useSiteUntagged = (ws: string, id: string | undefined) => useRanged<SiteUntaggedDTO>("site-untagged", ws, id, "untagged");

export function useSiteShares(ws: string, propertyId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ["site-shares", ws, propertyId], queryFn: () => api<SiteShareDTO[]>(`${base(ws)}/properties/${propertyId}/shares`), enabled: enabled && !!propertyId });
}

export function useSiteShareMutations(ws: string, propertyId: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["site-shares", ws, propertyId] });
  return {
    create: useMutation({ mutationFn: (body: { name?: string; expiresInDays?: number | null; allowLeadFeedback?: boolean }) => api<SiteShareDTO>(`${base(ws)}/properties/${propertyId}/shares`, { method: "POST", body }), onSuccess: refresh }),
    revoke: useMutation({ mutationFn: (id: string) => api(`${base(ws)}/properties/${propertyId}/shares/${id}`, { method: "DELETE" }), onSuccess: refresh }),
  };
}
