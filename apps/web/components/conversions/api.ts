"use client";

import type {
  ConversionDatasetDTO,
  ConversionDestinationDTO,
  ConversionDestinationInput,
  ConversionEventDetailDTO,
  ConversionEventDTO,
  ConversionGoogleDTO,
  ConversionOverviewDTO,
  ConversionStatus,
  ConversionTestResultDTO,
  GoogleUploadApi,
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";

/** How often the panel looks for new events while it is open. */
const LIVE_MS = 5_000;

const key = (workspaceId: string) => ["conversions", workspaceId] as const;
const base = (workspaceId: string) => `/workspaces/${workspaceId}/conversions`;

export const useConversions = (workspaceId: string) =>
  useQuery({
    queryKey: key(workspaceId),
    queryFn: () => api<ConversionOverviewDTO>(base(workspaceId)),
    refetchInterval: (q) => (q.state.data?.destination?.enabled ? LIVE_MS : false),
  });

export const useConversionEvents = (workspaceId: string, status: ConversionStatus | null, search: string) =>
  useQuery({
    queryKey: [...key(workspaceId), "events", status, search],
    queryFn: () => api<ConversionEventDTO[]>(`${base(workspaceId)}/events`, { query: { status, search } }),
    placeholderData: keepPreviousData,
    refetchInterval: LIVE_MS,
  });

export const useConversionEvent = (workspaceId: string, id: string | null) =>
  useQuery({
    queryKey: [...key(workspaceId), "event", id],
    queryFn: () => api<ConversionEventDetailDTO>(`${base(workspaceId)}/events/${id}`),
    enabled: Boolean(id),
    refetchInterval: (q) => (q.state.data?.status === "QUEUED" ? 2_000 : false),
  });

export const useDatasets = (workspaceId: string, connectionId: string | null) =>
  useQuery({
    queryKey: [...key(workspaceId), "datasets", connectionId],
    queryFn: () => api<ConversionDatasetDTO[]>(`${base(workspaceId)}/datasets`, { query: { connectionId } }),
    enabled: Boolean(connectionId),
    retry: false,
  });

export function useConversionActions(workspaceId: string) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: key(workspaceId) });
  const failed = (title: string) => (err: Error) => toast.error(title, { description: err.message });
  const sentAgain = (r: { queued: number }) => {
    toast.success(r.queued === 1 ? "Event queued again" : `${r.queued} events queued again`);
    void refresh();
  };

  return {
    save: useMutation({
      mutationFn: (body: ConversionDestinationInput) => api<ConversionDestinationDTO>(`${base(workspaceId)}/destination`, { method: "PUT", body }),
      onSuccess: refresh,
      onError: failed("Couldn't save the setup"),
    }),
    test: useMutation({
      mutationFn: () => api<ConversionTestResultDTO>(`${base(workspaceId)}/test`, { method: "POST" }),
      onSuccess: refresh,
      onError: failed("Couldn't send the test"),
    }),
    toggle: useMutation({
      mutationFn: (body: { enabled: boolean; backfill?: boolean }) =>
        api<{ destination: ConversionDestinationDTO; queued: number }>(`${base(workspaceId)}/toggle`, { method: "POST", body }),
      onSuccess: (r) => {
        toast.success(r.destination.enabled ? "Sending is on" : "Sending is off", {
          description: r.queued ? `${r.queued} recent leads queued` : undefined,
        });
        return refresh();
      },
      onError: failed("Couldn't change sending"),
    }),
    retry: useMutation({
      mutationFn: (id: string) => api<{ queued: number }>(`${base(workspaceId)}/events/${id}/retry`, { method: "POST" }),
      onSuccess: sentAgain,
      onError: failed("Couldn't retry"),
    }),
    retryAll: useMutation({
      mutationFn: () => api<{ queued: number }>(`${base(workspaceId)}/retry-failed`, { method: "POST" }),
      onSuccess: sentAgain,
      onError: failed("Couldn't retry"),
    }),
  };
}

export function useGoogleConversions(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      adAccountId: string;
      conversionActionId: string;
      mappings: ConversionGoogleDTO["mappings"];
      enabled: boolean;
      privacyAccepted: boolean;
      api?: GoogleUploadApi;
      consentGranted?: boolean;
    }) =>
      api<ConversionGoogleDTO>(`${base(workspaceId)}/google`, { method: "PUT", body }),
    onSuccess: () => client.invalidateQueries({ queryKey: key(workspaceId) }),
    onError: (err: Error) => toast.error("Couldn't save", { description: err.message }),
  });
}

/**
 * Signs in to Google again asking for the Data Manager API on top of the usual permissions (incremental consent: the
 * permissions granted before stay), then comes back to the Conversions page.
 */
export function useAllowDataManager(orgId: string, workspaceId: string) {
  return useMutation({
    mutationFn: () =>
      api<{ url: string }>(`/orgs/${orgId}/connections/google/authorize`, { method: "POST", body: { workspaceId, features: ["data_manager"], returnTo: "conversions" } }),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (err: Error) => toast.error("Couldn't start the Google sign-in", { description: err.message }),
  });
}
