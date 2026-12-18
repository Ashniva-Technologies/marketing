/** Playbooks, media plan and pacing, team workload: queries and mutations. */
import type {
  MediaPlanPacingDTO,
  MediaPlanResponse,
  MediaPlanLine,
  PlaybookDetailDTO,
  PlaybookSummaryDTO,
  WorkloadDTO,
  WorkloadTaskDTO,
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorMessage } from "./api";

export const opsKeys = {
  playbooks: (org: string) => ["playbooks", org] as const,
  playbook: (org: string, id: string) => ["playbooks", org, id] as const,
  sources: (org: string, ws: string) => ["playbooks", org, "sources", ws] as const,
  plan: (ws: string, month: string) => ["media-plan", ws, month] as const,
  pacing: (ws: string, month: string) => ["media-plan", ws, month, "pacing"] as const,
  workload: (org: string, weeks: number, week: string) => ["workload", org, weeks, week] as const,
  workloadTasks: (org: string, userId: string) => ["workload", org, "tasks", userId] as const,
};

// ───────── Playbooks ─────────

export interface PlaybookSourcesDTO {
  workspace: { id: string; name: string; currency: string };
  drafts: { id: string; name: string; status: string; platform: string }[];
  rules: { id: string; name: string; isActive: boolean }[];
  landingPages: { id: string; title: string; slug: string; status: string }[];
  routing: { configured: boolean; rules: number; routingEnabled: boolean; slaEnabled: boolean };
  conversions: string[];
  onboardingTemplates: { id: string; name: string; isDefault: boolean }[];
  clientUpdates: { frequency: string; enabled: boolean } | null;
  placeholders: { client_name: string | null; city: string | null; website_url: string | null; landing_url: string | null; monthly_budget: number | null };
}

export const usePlaybooks = (org: string, enabled = true, workspaceId?: string) =>
  useQuery({ queryKey: [...opsKeys.playbooks(org), "list", workspaceId ?? null], queryFn: () => api<PlaybookSummaryDTO[]>(`/orgs/${org}/playbooks`, { query: { workspaceId } }), enabled });

export const usePlaybook = (org: string, id: string | null) =>
  useQuery({ queryKey: opsKeys.playbook(org, id ?? ""), queryFn: () => api<PlaybookDetailDTO>(`/orgs/${org}/playbooks/${encodeURIComponent(id!)}`), enabled: Boolean(id) });

export const usePlaybookSources = (org: string, ws: string, enabled = true) =>
  useQuery({ queryKey: opsKeys.sources(org, ws), queryFn: () => api<PlaybookSourcesDTO>(`/orgs/${org}/playbooks/sources`, { query: { workspaceId: ws } }), enabled });

/** A playbook mutation: refreshes the library afterwards and toasts errors. */
export function usePlaybookMutation<TVars, TResult = unknown>(org: string, fn: (v: TVars) => Promise<TResult>, opts: { success?: string; onSuccess?: (r: TResult) => void; quietErrors?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: opsKeys.playbooks(org) });
      if (opts.success) toast.success(opts.success);
      opts.onSuccess?.(r);
    },
    onError: (e) => {
      if (!opts.quietErrors) toast.error(errorMessage(e));
    },
  });
}

// ───────── Media plan ─────────

export const useMediaPlan = (ws: string, month: string) =>
  useQuery({ queryKey: opsKeys.plan(ws, month), queryFn: () => api<MediaPlanResponse>(`/workspaces/${ws}/media-plan`, { query: { month } }), placeholderData: keepPreviousData });

export const useMediaPlanPacing = (ws: string, month: string, enabled: boolean) =>
  useQuery({ queryKey: opsKeys.pacing(ws, month), queryFn: () => api<MediaPlanPacingDTO>(`/workspaces/${ws}/media-plan/${month}/pacing`), enabled });

export const fetchPlanVersion = (ws: string, month: string, version: number) =>
  api<{ version: number; lines: MediaPlanLine[]; notes: string | null }>(`/workspaces/${ws}/media-plan/${month}/versions/${version}`);

export function useMediaPlanMutation<TVars, TResult = unknown>(ws: string, month: string, fn: (v: TVars) => Promise<TResult>, opts: { success?: string; onSuccess?: (r: TResult) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["media-plan", ws] });
      void qc.invalidateQueries({ queryKey: ["workspace-goals", ws] });
      void qc.invalidateQueries({ queryKey: ["approvals", ws] });
      if (opts.success) toast.success(opts.success);
      opts.onSuccess?.(r);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

// ───────── Team workload ─────────

export const useWorkload = (org: string, weeks: number, week: string, enabled = true) =>
  useQuery({ queryKey: opsKeys.workload(org, weeks, week), queryFn: () => api<WorkloadDTO>(`/orgs/${org}/workload`, { query: { weeks, week } }), placeholderData: keepPreviousData, enabled });

export const useWorkloadTasks = (org: string, userId: string | null) =>
  useQuery({ queryKey: opsKeys.workloadTasks(org, userId ?? ""), queryFn: () => api<WorkloadTaskDTO[]>(`/orgs/${org}/workload/tasks`, { query: { userId: userId! } }), enabled: Boolean(userId) });

export function useWorkloadMutation<TVars, TResult = unknown>(org: string, fn: (v: TVars) => Promise<TResult>, opts: { success?: string; onSuccess?: (r: TResult) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["workload", org] });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      if (opts.success) toast.success(opts.success);
      opts.onSuccess?.(r);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}
