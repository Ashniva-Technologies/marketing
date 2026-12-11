"use client";

import type { AudienceDTO, AudiencesOverviewDTO, AudienceSyncDTO, CreateAudienceInput } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";

const key = (workspaceId: string) => ["audiences", workspaceId] as const;
const base = (workspaceId: string) => `/workspaces/${workspaceId}/audiences`;

export const useAudiences = (workspaceId: string) =>
  useQuery({ queryKey: key(workspaceId), queryFn: () => api<AudiencesOverviewDTO>(base(workspaceId)) });

export const useAudienceSyncs = (workspaceId: string, id: string | null) =>
  useQuery({
    queryKey: [...key(workspaceId), "syncs", id],
    queryFn: () => api<AudienceSyncDTO[]>(`${base(workspaceId)}/${id}/syncs`),
    enabled: Boolean(id),
  });

export function useAudienceActions(workspaceId: string) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: key(workspaceId) });
  const failed = (title: string) => (err: Error) => toast.error(title, { description: err.message });
  return {
    create: useMutation({
      mutationFn: (body: CreateAudienceInput) => api<AudienceDTO[]>(base(workspaceId), { method: "POST", body }),
      onSuccess: (rows) => {
        toast.success(rows.length === 1 ? "Audience created" : `${rows.length} audiences created`, { description: "The first sync starts in a moment." });
        return refresh();
      },
      onError: failed("Couldn't create the audience"),
    }),
    sync: useMutation({
      mutationFn: (id: string) => api<{ outcome: { status: string; added: number; removed: number; error?: string } }>(`${base(workspaceId)}/${id}/sync`, { method: "POST" }),
      onSuccess: ({ outcome }) => {
        if (outcome.status === "SUCCESS") toast.success("Audience synced", { description: `${outcome.added} added, ${outcome.removed} removed` });
        else toast.error("Sync didn't finish", { description: outcome.error });
        return refresh();
      },
      onError: failed("Couldn't sync"),
    }),
    toggle: useMutation({
      mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api<AudienceDTO>(`${base(workspaceId)}/${id}`, { method: "PATCH", body: { enabled } }),
      onSuccess: refresh,
      onError: failed("Couldn't change syncing"),
    }),
    consent: useMutation({
      mutationFn: ({ id, consentGranted }: { id: string; consentGranted: boolean }) => api<AudienceDTO>(`${base(workspaceId)}/${id}`, { method: "PATCH", body: { consentGranted } }),
      onSuccess: refresh,
      onError: failed("Couldn't save the consent confirmation"),
    }),
    remove: useMutation({
      mutationFn: (id: string) => api(`${base(workspaceId)}/${id}`, { method: "DELETE" }),
      onSuccess: () => {
        toast.success("Audience removed", { description: "The list stays on the ad platform; it is no longer kept up to date." });
        return refresh();
      },
      onError: failed("Couldn't remove"),
    }),
  };
}
