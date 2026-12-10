import type { CreateExperimentInput, ExperimentVariantKey, SiteExperimentDTO } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

const base = (ws: string, id: string) => `/workspaces/${ws}/site/properties/${id}/experiments`;

export function useSiteExperiments(ws: string, propertyId: string | undefined) {
  return useQuery({
    queryKey: ["site-experiments", ws, propertyId],
    queryFn: () => api<SiteExperimentDTO[]>(base(ws, propertyId!)),
    enabled: !!propertyId,
    refetchInterval: 60_000,
  });
}

export function useSiteExperimentMutations(ws: string, propertyId: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["site-experiments", ws, propertyId] });
  return {
    create: useMutation({ mutationFn: (body: CreateExperimentInput) => api<SiteExperimentDTO>(base(ws, propertyId), { method: "POST", body }), onSuccess: refresh }),
    move: useMutation({ mutationFn: ({ id, move }: { id: string; move: "start" | "pause" | "stop" }) => api<SiteExperimentDTO>(`${base(ws, propertyId)}/${id}/${move}`, { method: "POST" }), onSuccess: refresh }),
    winner: useMutation({ mutationFn: ({ id, key }: { id: string; key: ExperimentVariantKey }) => api<SiteExperimentDTO>(`${base(ws, propertyId)}/${id}/winner`, { method: "POST", body: { key } }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api(`${base(ws, propertyId)}/${id}`, { method: "DELETE" }), onSuccess: refresh }),
  };
}
