import type { ChangeLogEntryDTO, ClientHealthDetailDTO, ClientHealthOverviewDTO, MeetingDeckDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

const ws = (id: string) => `/workspaces/${id}`;

export const clientHealthKeys = {
  overview: (org: string) => ["client-health-overview", org] as const,
  detail: (w: string) => ["client-health", w] as const,
  changes: (w: string) => ["change-log", w] as const,
  decks: (w: string) => ["meeting-decks", w] as const,
};

/** The agency-wide table: every client the member can see, worst first. */
export const useClientHealthOverview = (orgId: string, enabled = true) =>
  useQuery({ queryKey: clientHealthKeys.overview(orgId), queryFn: () => api<ClientHealthOverviewDTO>(`/orgs/${orgId}/client-health`), enabled });

export const useClientHealth = (w: string, enabled = true) =>
  useQuery({ queryKey: clientHealthKeys.detail(w), queryFn: () => api<ClientHealthDetailDTO>(`${ws(w)}/client-health`), enabled });

/** Every entry, hidden ones included (the page filters them). */
export const useChangeLog = (w: string, enabled = true) =>
  useQuery({ queryKey: clientHealthKeys.changes(w), queryFn: () => api<ChangeLogEntryDTO[]>(`${ws(w)}/change-log`), enabled });

/** Polled every 5 s while a deck is being made. */
export const useMeetingDecks = (w: string, enabled = true) =>
  useQuery({
    queryKey: clientHealthKeys.decks(w),
    queryFn: () => api<MeetingDeckDTO[]>(`${ws(w)}/meeting-decks`),
    enabled,
    refetchInterval: (q) => (q.state.data?.some((d) => d.status === "queued" || d.status === "generating") ? 5000 : false),
  });

export const deckDownloadUrl = (w: string, deckId: string, format: "pptx" | "pdf") => `/api${ws(w)}/meeting-decks/${deckId}/download?format=${format}`;

export const clientHealthApi = {
  refresh: (w: string) => api<ClientHealthDetailDTO>(`${ws(w)}/client-health/refresh`, { method: "POST", body: {} }),
  saveSettings: (w: string, body: unknown) => api<ClientHealthDetailDTO>(`${ws(w)}/client-health/settings`, { method: "PUT", body }),
  sendSurvey: (w: string) => api<{ round: string; sent: number; alreadyAnswered: number }>(`${ws(w)}/client-health/feedback/send`, { method: "POST", body: {} }),
  addChange: (w: string, body: unknown) => api<ChangeLogEntryDTO>(`${ws(w)}/change-log`, { method: "POST", body }),
  updateChange: (w: string, id: string, body: unknown) => api<ChangeLogEntryDTO>(`${ws(w)}/change-log/${id}`, { method: "PATCH", body }),
  deleteChange: (w: string, id: string) => api(`${ws(w)}/change-log/${id}`, { method: "DELETE" }),
  createDeck: (w: string, body: unknown) => api<MeetingDeckDTO>(`${ws(w)}/meeting-decks`, { method: "POST", body }),
  shareDeck: (w: string, id: string, sharedInPortal: boolean) => api<MeetingDeckDTO>(`${ws(w)}/meeting-decks/${id}`, { method: "PATCH", body: { sharedInPortal } }),
  deleteDeck: (w: string, id: string) => api(`${ws(w)}/meeting-decks/${id}`, { method: "DELETE" }),
};

export function useInvalidate() {
  const qc = useQueryClient();
  return (key: readonly unknown[]) => qc.invalidateQueries({ queryKey: key });
}
