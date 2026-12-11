import type { ClientUpdateDTO, ClientUpdateSettingsDTO, WorkspaceGoalsDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

const ws = (id: string) => `/workspaces/${id}`;

export const clientUpdateKeys = {
  settings: (w: string) => ["client-update-settings", w] as const,
  history: (w: string) => ["client-updates", w] as const,
  goals: (w: string) => ["workspace-goals", w] as const,
};

export const useClientUpdateSettings = (w: string, enabled = true) =>
  useQuery({ queryKey: clientUpdateKeys.settings(w), queryFn: () => api<ClientUpdateSettingsDTO>(`${ws(w)}/client-updates/settings`), enabled });

/** History and the review queue; refreshed every 30 s while open so WhatsApp delivery ticks show up. */
export const useClientUpdates = (w: string, enabled = true) =>
  useQuery({ queryKey: clientUpdateKeys.history(w), queryFn: () => api<ClientUpdateDTO[]>(`${ws(w)}/client-updates`), enabled, refetchInterval: 30_000 });

export const useWorkspaceGoals = (w: string) => useQuery({ queryKey: clientUpdateKeys.goals(w), queryFn: () => api<WorkspaceGoalsDTO>(`${ws(w)}/goals`) });

export function useRefreshClientUpdates(w: string) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: clientUpdateKeys.settings(w) }),
      qc.invalidateQueries({ queryKey: clientUpdateKeys.history(w) }),
      qc.invalidateQueries({ queryKey: clientUpdateKeys.goals(w) }),
    ]);
}
