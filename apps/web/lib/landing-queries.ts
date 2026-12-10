import type { LandingContent, LandingDomainDTO, LandingOverviewDTO, LandingPageDTO, SitePrivacyDTO } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiUpload } from "./api";

const base = (ws: string) => `/workspaces/${ws}/landing`;

export function useLanding(ws: string) {
  return useQuery({ queryKey: ["landing", ws], queryFn: () => api<LandingOverviewDTO>(base(ws)) });
}

export function useLandingPage(ws: string, pageId: string) {
  return useQuery({ queryKey: ["landing-page", ws, pageId], queryFn: () => api<LandingPageDTO>(`${base(ws)}/pages/${pageId}`) });
}

export interface AbandonedLead {
  id: string;
  email: string | null;
  phone: string | null;
  fields: Record<string, string[]>;
  status: string;
  createdTime: string;
}

export function useAbandoned(ws: string) {
  return useQuery({ queryKey: ["landing-abandoned", ws], queryFn: () => api<AbandonedLead[]>(`${base(ws)}/abandoned`) });
}

export function useSitePrivacy(ws: string, propertyId: string | undefined) {
  return useQuery({ queryKey: ["site-privacy", ws, propertyId], queryFn: () => api<SitePrivacyDTO>(`/workspaces/${ws}/site/properties/${propertyId}/privacy`), enabled: !!propertyId });
}

export function useLandingMutations(ws: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["landing", ws] });
  const refreshPage = (p: LandingPageDTO) => {
    qc.setQueryData(["landing-page", ws, p.id], p);
    return refresh();
  };
  return {
    create: useMutation({ mutationFn: (body: { title: string; slug: string; propertyId: string | null; template: "blank" | "lead" }) => api<LandingPageDTO>(`${base(ws)}/pages`, { method: "POST", body }), onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string; title?: string; slug?: string; propertyId?: string | null; content?: LandingContent }) => api<LandingPageDTO>(`${base(ws)}/pages/${id}`, { method: "PATCH", body }),
      onSuccess: refreshPage,
    }),
    publish: useMutation({ mutationFn: (id: string) => api<LandingPageDTO>(`${base(ws)}/pages/${id}/publish`, { method: "POST" }), onSuccess: refreshPage }),
    unpublish: useMutation({ mutationFn: (id: string) => api<LandingPageDTO>(`${base(ws)}/pages/${id}/unpublish`, { method: "POST" }), onSuccess: refreshPage }),
    remove: useMutation({ mutationFn: (id: string) => api(`${base(ws)}/pages/${id}`, { method: "DELETE" }), onSuccess: refresh }),
    preview: useMutation({ mutationFn: ({ id, content }: { id: string; content: LandingContent }) => api<{ html: string }>(`${base(ws)}/pages/${id}/preview`, { method: "POST", body: { content } }) }),
    upload: useMutation({
      mutationFn: (file: File) => {
        const form = new FormData();
        form.append("file", file);
        return apiUpload<{ url: string }>(`${base(ws)}/uploads`, form);
      },
    }),
    experiment: useMutation({
      mutationFn: ({ id, ...body }: { id: string; name: string; goal: string; weight: number; variantPageId?: string | null; changes?: { blockId: string; part: "heading" | "button"; value: string }[] }) =>
        api<{ id: string; propertyId: string; path: string }>(`${base(ws)}/pages/${id}/experiment`, { method: "POST", body }),
    }),
    startExperiment: useMutation({ mutationFn: ({ propertyId, id }: { propertyId: string; id: string }) => api(`/workspaces/${ws}/site/properties/${propertyId}/experiments/${id}/start`, { method: "POST" }) }),
    siteSlug: useMutation({ mutationFn: (slug: string) => api<{ siteSlug: string }>(`${base(ws)}/site`, { method: "PATCH", body: { slug } }), onSuccess: refresh }),
    addDomain: useMutation({ mutationFn: (body: { host: string; homePageId: string | null }) => api<LandingDomainDTO>(`${base(ws)}/domains`, { method: "POST", body }), onSuccess: refresh }),
    setHome: useMutation({ mutationFn: ({ id, homePageId }: { id: string; homePageId: string | null }) => api<LandingDomainDTO>(`${base(ws)}/domains/${id}`, { method: "PATCH", body: { homePageId } }), onSuccess: refresh }),
    verifyDomain: useMutation({ mutationFn: ({ id, method }: { id: string; method: "txt" | "http" }) => api<LandingDomainDTO>(`${base(ws)}/domains/${id}/verify`, { method: "POST", body: { method } }), onSettled: refresh }),
    removeDomain: useMutation({ mutationFn: (id: string) => api(`${base(ws)}/domains/${id}`, { method: "DELETE" }), onSuccess: refresh }),
    promote: useMutation({ mutationFn: (id: string) => api(`${base(ws)}/abandoned/${id}/promote`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["landing-abandoned", ws] }) }),
    privacy: useMutation({
      mutationFn: ({ propertyId, ...body }: { propertyId: string; partialCapture?: string; consentMode?: string }) => api<SitePrivacyDTO>(`/workspaces/${ws}/site/properties/${propertyId}/privacy`, { method: "PATCH", body }),
      onSuccess: (data, v) => qc.setQueryData(["site-privacy", ws, v.propertyId], data),
    }),
  };
}
