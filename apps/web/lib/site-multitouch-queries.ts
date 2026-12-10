import type { AttributionModel, SiteLeadTouchesDTO, SiteMultiTouchDTO } from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useDateRange } from "./date-range";

const base = (ws: string) => `/workspaces/${ws}/site`;
export type MultiTouchBy = SiteMultiTouchDTO["by"];

/** Leads credited to campaigns or channels under one attribution model, plus the common touch paths. */
export function useSiteMultiTouch(ws: string, propertyId: string | undefined, model: AttributionModel, by: MultiTouchBy) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["site-multitouch", ws, propertyId, model, by, from, to],
    queryFn: () => api<SiteMultiTouchDTO>(`${base(ws)}/properties/${propertyId}/multitouch`, { query: { from, to, model, by } }),
    enabled: ready && !!propertyId,
    placeholderData: keepPreviousData,
  });
}

/** The same report through a client share link. */
export function useSharedMultiTouch(token: string, from: string, to: string, model: AttributionModel, by: MultiTouchBy, enabled: boolean) {
  return useQuery({
    queryKey: ["share", token, "multitouch", model, by, from, to],
    queryFn: () => api<SiteMultiTouchDTO>(`/share/site/${token}/multitouch`, { query: { from, to, model, by } }),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useLeadTouches(ws: string, leadId: string | null) {
  return useQuery({ queryKey: ["lead-touches", ws, leadId], queryFn: () => api<SiteLeadTouchesDTO>(`${base(ws)}/leads/${leadId}/touches`), enabled: !!leadId });
}

export function useLinkedDomains(ws: string, propertyId: string) {
  return useQuery({ queryKey: ["site-linked-domains", ws, propertyId], queryFn: () => api<{ domain: string; domains: string[] }>(`${base(ws)}/properties/${propertyId}/linked-domains`) });
}

export function useSaveLinkedDomains(ws: string, propertyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (domains: string[]) => api<{ domain: string; domains: string[] }>(`${base(ws)}/properties/${propertyId}/linked-domains`, { method: "PUT", body: { domains } }),
    onSuccess: (data) => queryClient.setQueryData(["site-linked-domains", ws, propertyId], data),
  });
}
