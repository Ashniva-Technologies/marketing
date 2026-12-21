import {
  type DashboardDTO,
  type DashboardDoc,
  type DashboardSummaryDTO,
  type DashboardVersionDTO,
  type QuerySpec,
  type StudioCatalogDTO,
  type StudioResult,
  type StudioCalc,
  type StudioGrouping,
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Controls = Record<string, string[]>;

const key = {
  list: (ws: string) => ["dashboards", ws] as const,
  one: (ws: string, id: string, v: string) => ["dashboard", ws, id, v] as const,
  catalog: (ws: string) => ["studio-catalog", ws] as const,
  versions: (ws: string, id: string) => ["dashboard-versions", ws, id] as const,
};

export const useDashboards = (ws: string, enabled = true) =>
  useQuery({ queryKey: key.list(ws), queryFn: () => api<DashboardSummaryDTO[]>(`/workspaces/${ws}/dashboards`), enabled });

export const useStudioCatalog = (ws: string) =>
  useQuery({ queryKey: key.catalog(ws), queryFn: () => api<StudioCatalogDTO>(`/workspaces/${ws}/studio/catalog`), staleTime: 60_000 });

/** `view` "published" asks for the published copy even when you could edit (used by Preview and the viewer). */
export const useDashboard = (ws: string, id: string, view: "auto" | "published" = "auto") =>
  useQuery({
    queryKey: key.one(ws, id, view),
    queryFn: () => api<DashboardDTO>(`/workspaces/${ws}/dashboards/${id}`, { query: view === "published" ? { v: "published" } : undefined }),
    // The editor owns the draft once loaded; refetching would fight with unsaved edits.
    refetchOnWindowFocus: false,
  });

export const useDashboardVersions = (ws: string, id: string, enabled: boolean) =>
  useQuery({ queryKey: key.versions(ws, id), queryFn: () => api<DashboardVersionDTO[]>(`/workspaces/${ws}/dashboards/${id}/versions`), enabled });

/** Controls travel as base64url of UTF-8 JSON (campaign names have dashes and accents btoa alone can't take). */
export const encodeControls = (c: Controls) => {
  if (!Object.keys(c).length) return undefined;
  const bytes = new TextEncoder().encode(JSON.stringify(c));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const encodePath = (path: string[] | undefined) => (path?.length ? encodeControls(path as unknown as Controls) : undefined);

/** A saved widget's numbers, for the viewer. The server looks the query up; we only say which range and controls. */
export function useWidgetData(ws: string, id: string, widgetId: string, o: { published: boolean; from: string; to: string; controls: Controls; page: number; path?: string[]; enabled?: boolean }) {
  return useQuery({
    queryKey: ["widget-data", ws, id, widgetId, o.published, o.from, o.to, JSON.stringify(o.controls), o.page, JSON.stringify(o.path ?? [])],
    queryFn: () =>
      api<StudioResult>(`/workspaces/${ws}/dashboards/${id}/widgets/${widgetId}/data`, {
        query: { v: o.published ? "published" : "draft", from: o.from, to: o.to, page: o.page, c: encodeControls(o.controls), d: encodePath(o.path) },
      }),
    placeholderData: keepPreviousData,
    enabled: o.enabled ?? true,
    staleTime: 60_000,
    retry: (n, err) => n < 1 && (err as { status?: number }).status === 429,
  });
}

/** An unsaved widget's numbers, for the editor. */
export function usePreviewData(ws: string, o: { query: QuerySpec; calcs: StudioCalc[]; groupings: StudioGrouping[]; params?: DashboardDoc["params"]; from: string; to: string; compare: "previous_period" | "previous_year" | null; controls: Controls; enabled?: boolean }) {
  return useQuery({
    queryKey: ["studio-preview", ws, JSON.stringify([o.query, o.calcs, o.groupings, o.from, o.to, o.compare, o.controls, o.params])],
    queryFn: () => api<StudioResult>(`/workspaces/${ws}/dashboards/preview`, { method: "POST", body: { query: o.query, calcs: o.calcs, groupings: o.groupings, params: o.params, from: o.from, to: o.to, compare: o.compare, controls: o.controls } }),
    placeholderData: keepPreviousData,
    enabled: o.enabled ?? true,
    staleTime: 60_000,
  });
}

export const useStudioValues = (ws: string, source: string, dim: string, q: string, enabled: boolean) =>
  useQuery({
    queryKey: ["studio-values", ws, source, dim, q],
    queryFn: () => api<{ values: string[] }>(`/workspaces/${ws}/studio/values/${source}/${dim}`, { query: { q } }),
    enabled,
    staleTime: 5 * 60_000,
  });

export function useDashboardActions(ws: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: key.list(ws) });
  return {
    create: useMutation({
      mutationFn: (b: { name: string; templateKey?: string }) => api<DashboardSummaryDTO>(`/workspaces/${ws}/dashboards`, { method: "POST", body: b }),
      onSuccess: refresh,
    }),
    saveDraft: (id: string, doc: DashboardDoc, revision: number) =>
      api<{ revision: number; savedAt: string }>(`/workspaces/${ws}/dashboards/${id}/draft`, { method: "PUT", body: { doc, revision } }),
    publish: useMutation({
      mutationFn: ({ id, note }: { id: string; note?: string }) => api<DashboardSummaryDTO>(`/workspaces/${ws}/dashboards/${id}/publish`, { method: "POST", body: { note } }),
      onSuccess: (_d, v) => {
        refresh();
        qc.invalidateQueries({ queryKey: key.versions(ws, v.id) });
        qc.invalidateQueries({ queryKey: ["dashboard", ws, v.id] });
      },
    }),
    patch: useMutation({
      mutationFn: ({ id, ...b }: { id: string; name?: string; description?: string | null; portalVisible?: boolean }) => api<DashboardSummaryDTO>(`/workspaces/${ws}/dashboards/${id}`, { method: "PATCH", body: b }),
      onSuccess: refresh,
    }),
    unarchive: useMutation({ mutationFn: (id: string) => api<DashboardSummaryDTO>(`/workspaces/${ws}/dashboards/${id}/unarchive`, { method: "POST" }), onSuccess: () => { refresh(); void qc.invalidateQueries({ queryKey: ["dashboards-archived", ws] }); } }),
    archive: useMutation({ mutationFn: (id: string) => api<void>(`/workspaces/${ws}/dashboards/${id}`, { method: "DELETE" }), onSuccess: refresh }),
    duplicate: useMutation({
      mutationFn: ({ id, targetWorkspaceId }: { id: string; targetWorkspaceId?: string }) => api<DashboardSummaryDTO & { workspaceId: string }>(`/workspaces/${ws}/dashboards/${id}/duplicate`, { method: "POST", body: { targetWorkspaceId } }),
      onSuccess: refresh,
    }),
    restore: useMutation({
      mutationFn: ({ id, version }: { id: string; version: number }) => api<{ revision: number }>(`/workspaces/${ws}/dashboards/${id}/versions/${version}/restore`, { method: "POST" }),
    }),
  };
}
