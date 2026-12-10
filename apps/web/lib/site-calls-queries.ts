import type { SiteCallNumberDTO, SiteCallSettingsDTO, SiteCallsReportDTO } from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useDateRange } from "./date-range";

const base = (ws: string, id: string) => `/workspaces/${ws}/site/properties/${id}/calls`;

export function useSiteCallsReport(ws: string, propertyId: string | undefined) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["site-calls-report", ws, propertyId, from, to],
    queryFn: () => api<SiteCallsReportDTO>(`${base(ws, propertyId!)}/report`, { query: { from, to } }),
    enabled: ready && !!propertyId,
    placeholderData: keepPreviousData,
  });
}

export function useSiteCallSettings(ws: string, propertyId: string) {
  return useQuery({ queryKey: ["site-call-settings", ws, propertyId], queryFn: () => api<SiteCallSettingsDTO>(`${base(ws, propertyId)}/settings`) });
}

export function useSiteCallMutations(ws: string, propertyId: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["site-call-settings", ws, propertyId] });
  type NewNumber = { number: string; label?: string | null; matchSource?: string | null; matchCampaign?: string | null };
  return {
    save: useMutation({ mutationFn: (body: { mainNumber: string | null; selector: string | null }) => api<SiteCallSettingsDTO>(`${base(ws, propertyId)}/settings`, { method: "PATCH", body }), onSuccess: refresh }),
    add: useMutation({ mutationFn: (body: NewNumber) => api<SiteCallNumberDTO>(`${base(ws, propertyId)}/numbers`, { method: "POST", body }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api(`${base(ws, propertyId)}/numbers/${id}`, { method: "DELETE" }), onSuccess: refresh }),
    webhook: useMutation({ mutationFn: () => api<{ token: string; path: string }>(`${base(ws, propertyId)}/webhook`, { method: "POST" }), onSuccess: refresh }),
  };
}
