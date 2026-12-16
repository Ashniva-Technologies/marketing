import type { DashboardDoc, DashboardRunDTO, DashboardTemplateDTO } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

const tkey = (ws: string) => ["dashboard-templates", ws] as const;

/** Layouts the organization saved, for the gallery. Editors only; the list is empty for anyone else. */
export const useAgencyTemplates = (ws: string, enabled = true) =>
  useQuery({ queryKey: tkey(ws), queryFn: () => api<DashboardTemplateDTO[]>(`/workspaces/${ws}/dashboard-templates`), enabled, staleTime: 30_000 });

export function useTemplateActions(ws: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: tkey(ws) });
  return {
    save: useMutation({
      mutationFn: (b: { name: string; description: string | null; doc: DashboardDoc }) => api<DashboardTemplateDTO>(`/workspaces/${ws}/dashboard-templates`, { method: "POST", body: b }),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => api<void>(`/workspaces/${ws}/dashboard-templates/${id}`, { method: "DELETE" }), onSuccess: refresh }),
    open: (id: string) => api<DashboardTemplateDTO>(`/workspaces/${ws}/dashboard-templates/${id}`),
  };
}

export const useScheduleRuns = (ws: string, id: string, enabled: boolean) =>
  useQuery({ queryKey: ["dashboard-schedule-runs", ws, id], queryFn: () => api<DashboardRunDTO[]>(`/workspaces/${ws}/dashboards/${id}/schedule/runs`), enabled });
