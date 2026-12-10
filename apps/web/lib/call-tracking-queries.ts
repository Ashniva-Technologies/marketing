import type {
  CallCampaignReportDTO,
  CallDTO,
  CallListDTO,
  CallProviderConnectInput,
  CallProviderDTO,
  CallSettingsInput,
  CallTrackingNumberDTO,
  CallTrackingNumberInput,
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useDateRange } from "./date-range";

const base = (ws: string) => `/workspaces/${ws}/calls`;

export interface CallFilters {
  status?: string;
  qualified?: string;
  outcome?: string;
  campaignId?: string;
  numberId?: string;
  search?: string;
  page?: number;
}

export function useCalls(ws: string, filters: CallFilters) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["calls", ws, from, to, filters],
    queryFn: () => api<CallListDTO>(base(ws), { query: { from, to, ...filters } }),
    enabled: ready,
    placeholderData: keepPreviousData,
    // A call being scored changes on its own.
    refetchInterval: (q) => (q.state.data?.calls.some((c) => c.aiStatus === "queued" || c.status === "ringing") ? 10_000 : false),
  });
}

/** A lead's calls (any date). */
export function useLeadCalls(ws: string, leadId: string) {
  const today = new Date().toISOString().slice(0, 10);
  return useQuery({
    queryKey: ["calls", ws, "lead", leadId],
    // The range is ignored for one lead's calls; the API still wants one.
    queryFn: () => api<CallListDTO>(base(ws), { query: { from: today, to: today, leadId } }),
  });
}

export function useCallCampaigns(ws: string, platform?: string, enabled = true) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["calls-by-campaign", ws, from, to, platform ?? null],
    queryFn: () => api<CallCampaignReportDTO>(`${base(ws)}/by-campaign`, { query: { from, to, platform } }),
    enabled: ready && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useCallProvider(ws: string) {
  return useQuery({ queryKey: ["call-provider", ws], queryFn: () => api<CallProviderDTO>(`${base(ws)}/provider`) });
}

export function useCallNumbers(ws: string) {
  return useQuery({ queryKey: ["call-numbers", ws], queryFn: () => api<CallTrackingNumberDTO[]>(`${base(ws)}/numbers`) });
}

export function useCallMutations(ws: string) {
  const qc = useQueryClient();
  const provider = () => qc.invalidateQueries({ queryKey: ["call-provider", ws] });
  const numbers = () => qc.invalidateQueries({ queryKey: ["call-numbers", ws] });
  return {
    connect: useMutation({ mutationFn: (body: CallProviderConnectInput) => api<CallProviderDTO>(`${base(ws)}/provider`, { method: "PUT", body }), onSuccess: provider }),
    disconnect: useMutation({ mutationFn: () => api(`${base(ws)}/provider`, { method: "DELETE" }), onSuccess: provider }),
    rotate: useMutation({ mutationFn: () => api<CallProviderDTO>(`${base(ws)}/provider/webhook`, { method: "POST" }), onSuccess: provider }),
    settings: useMutation({ mutationFn: (body: CallSettingsInput) => api<CallProviderDTO>(`${base(ws)}/settings`, { method: "PATCH", body }), onSuccess: provider }),
    addNumber: useMutation({ mutationFn: (body: CallTrackingNumberInput) => api<CallTrackingNumberDTO>(`${base(ws)}/numbers`, { method: "POST", body }), onSuccess: numbers }),
    removeNumber: useMutation({ mutationFn: (id: string) => api(`${base(ws)}/numbers/${id}`, { method: "DELETE" }), onSuccess: numbers }),
    score: useMutation({ mutationFn: (id: string) => api<CallDTO>(`${base(ws)}/${id}/score`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["calls", ws] }) }),
  };
}

/** The recording, through the API's authenticated proxy (same origin, so the session cookie goes with it). */
export const recordingSrc = (ws: string, callId: string) => `/api${base(ws)}/${callId}/recording`;
