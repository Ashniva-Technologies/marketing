/**
 * Speed to lead, lead quality and the WhatsApp inbox: routing rules and members, SLA metrics, assignment,
 * spam labels and WhatsApp chats.
 */
import type {
  LeadDTO,
  LeadQuality,
  LeadRoutingResponse,
  LeadSettingsInput,
  LeadSpeedResponse,
  RoutingMemberInput,
  RoutingRuleDTO,
  RoutingRuleInput,
  WhatsAppAccountDTO,
  WhatsAppAccountInput,
  WhatsAppConversationDTO,
  WhatsAppMessageDTO,
  WhatsAppReplyInput,
  WhatsAppTemplateDTO,
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiUpload } from "./api";
import { useDateRange } from "./date-range";

const ws = (id: string) => `/workspaces/${id}`;

export function useLeadRouting(workspaceId: string) {
  return useQuery({ queryKey: ["lead-routing", workspaceId], queryFn: () => api<LeadRoutingResponse>(`${ws(workspaceId)}/lead-routing`) });
}

export function useLeadRoutingMutations(workspaceId: string) {
  const qc = useQueryClient();
  const key = ["lead-routing", workspaceId];
  const put = (data: LeadRoutingResponse) => qc.setQueryData(key, data);
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  return {
    settings: useMutation({ mutationFn: (body: LeadSettingsInput) => api<LeadRoutingResponse>(`${ws(workspaceId)}/lead-settings`, { method: "PUT", body }), onSuccess: put }),
    addRule: useMutation({ mutationFn: (body: RoutingRuleInput) => api<RoutingRuleDTO>(`${ws(workspaceId)}/lead-routing/rules`, { method: "POST", body }), onSuccess: refresh }),
    updateRule: useMutation({
      mutationFn: ({ id, ...body }: Partial<RoutingRuleInput> & { id: string }) => api<RoutingRuleDTO>(`${ws(workspaceId)}/lead-routing/rules/${id}`, { method: "PATCH", body }),
      onSuccess: refresh,
    }),
    removeRule: useMutation({ mutationFn: (id: string) => api(`${ws(workspaceId)}/lead-routing/rules/${id}`, { method: "DELETE" }), onSuccess: refresh }),
    order: useMutation({ mutationFn: (ids: string[]) => api<LeadRoutingResponse>(`${ws(workspaceId)}/lead-routing/rules/order`, { method: "POST", body: { ids } }), onSuccess: put }),
    member: useMutation({
      mutationFn: ({ userId, ...body }: RoutingMemberInput & { userId: string }) => api<LeadRoutingResponse>(`${ws(workspaceId)}/lead-routing/members/${userId}`, { method: "PUT", body }),
      onSuccess: put,
    }),
  };
}

/** Speed-to-lead metrics for the chosen dates. */
export function useLeadSpeed(workspaceId: string, enabled = true) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["lead-speed", workspaceId, from, to],
    queryFn: () => api<LeadSpeedResponse>(`${ws(workspaceId)}/lead-speed`, { query: { from, to } }),
    enabled: ready && enabled,
    placeholderData: keepPreviousData,
  });
}

/** One lead by id, for a link that opens a lead the list doesn't show. */
export function useLeadDetail(workspaceId: string, leadId: string | null) {
  return useQuery({ queryKey: ["leads", workspaceId, "detail", leadId], queryFn: () => api<LeadDTO>(`${ws(workspaceId)}/leads/${leadId}/detail`), enabled: !!leadId });
}

/** Assign, relabel or mark a lead contacted; the lead lists and metrics refresh after. */
export function useLeadActions(workspaceId: string) {
  const qc = useQueryClient();
  const refresh = () => Promise.all(["leads", "lead-speed", "lead-roi"].map((k) => qc.invalidateQueries({ queryKey: [k, workspaceId] })));
  return {
    assign: useMutation({
      mutationFn: ({ id, ...body }: { id: string; userId?: string | null; auto?: true }) => api<{ assignedToId: string | null }>(`${ws(workspaceId)}/leads/${id}/assign`, { method: "PATCH", body }),
      onSuccess: refresh,
    }),
    quality: useMutation({
      mutationFn: ({ id, quality }: { id: string; quality: LeadQuality | "auto" }) =>
        api<{ quality: LeadQuality; qualityScore: number | null; qualityReasons: string[]; qualityOverride: boolean }>(`${ws(workspaceId)}/leads/${id}/quality`, { method: "PATCH", body: { quality } }),
      onSuccess: refresh,
    }),
    contacted: useMutation({
      mutationFn: ({ id, via }: { id: string; via: "call" | "manual" }) => api<{ firstContactedAt: string; firstContactVia: string }>(`${ws(workspaceId)}/leads/${id}/contacted`, { method: "POST", body: { via } }),
      onSuccess: refresh,
    }),
  };
}

export function useWhatsAppAccount(workspaceId: string) {
  return useQuery({ queryKey: ["whatsapp-account", workspaceId], queryFn: () => api<WhatsAppAccountDTO>(`${ws(workspaceId)}/whatsapp/account`) });
}

/** Every connected number, the default first. */
export function useWhatsAppAccounts(workspaceId: string) {
  return useQuery({ queryKey: ["whatsapp-accounts", workspaceId], queryFn: () => api<WhatsAppAccountDTO[]>(`${ws(workspaceId)}/whatsapp/accounts`) });
}

export function useWhatsAppAccountMutations(workspaceId: string) {
  const qc = useQueryClient();
  const refresh = () => Promise.all(["whatsapp-account", "whatsapp-accounts", "lead-routing", "whatsapp-conversations"].map((k) => qc.invalidateQueries({ queryKey: [k, workspaceId] })));
  return {
    save: useMutation({ mutationFn: (body: WhatsAppAccountInput) => api<WhatsAppAccountDTO>(`${ws(workspaceId)}/whatsapp/account`, { method: "PUT", body }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: () => api(`${ws(workspaceId)}/whatsapp/account`, { method: "DELETE" }), onSuccess: refresh }),
    add: useMutation({ mutationFn: (body: WhatsAppAccountInput) => api<WhatsAppAccountDTO>(`${ws(workspaceId)}/whatsapp/accounts`, { method: "POST", body }), onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, ...body }: WhatsAppAccountInput & { id: string }) => api<WhatsAppAccountDTO>(`${ws(workspaceId)}/whatsapp/accounts/${id}`, { method: "PATCH", body }),
      onSuccess: refresh,
    }),
    disconnect: useMutation({ mutationFn: (id: string) => api(`${ws(workspaceId)}/whatsapp/accounts/${id}`, { method: "DELETE" }), onSuccess: refresh }),
  };
}

/** A number's approved templates (cached by the API); `refresh` asks Meta again. */
export function useWhatsAppTemplates(workspaceId: string, accountId: string | null) {
  const qc = useQueryClient();
  const key = ["whatsapp-templates", workspaceId, accountId];
  const url = `${ws(workspaceId)}/whatsapp/accounts/${accountId}/templates`;
  type Res = { templates: WhatsAppTemplateDTO[]; fetchedAt: string | null; error: string | null };
  return {
    query: useQuery({ queryKey: key, queryFn: () => api<Res>(url), enabled: !!accountId, staleTime: 5 * 60_000 }),
    refresh: useMutation({ mutationFn: () => api<Res>(url, { query: { refresh: 1 } }), onSuccess: (data) => qc.setQueryData(key, data) }),
  };
}

export function useWhatsAppConversations(workspaceId: string, filters: { search?: string; leadId?: string; accountId?: string } = {}, enabled = true) {
  return useQuery({
    queryKey: ["whatsapp-conversations", workspaceId, filters],
    queryFn: () => api<WhatsAppConversationDTO[]>(`${ws(workspaceId)}/whatsapp/conversations`, { query: { ...filters } }),
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });
}

export function useWhatsAppMessages(workspaceId: string, conversationId: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["whatsapp-messages", workspaceId, conversationId],
    queryFn: async () => {
      const rows = await api<WhatsAppMessageDTO[]>(`${ws(workspaceId)}/whatsapp/conversations/${conversationId}/messages`);
      // Opening a chat marks it read.
      void qc.invalidateQueries({ queryKey: ["whatsapp-conversations", workspaceId] });
      return rows;
    },
    enabled: !!conversationId,
    refetchInterval: 10_000,
  });
}

export function useWhatsAppSend(workspaceId: string) {
  const qc = useQueryClient();
  const refresh = () => Promise.all(["whatsapp-messages", "whatsapp-conversations", "leads", "lead-speed"].map((k) => qc.invalidateQueries({ queryKey: [k, workspaceId] })));
  return {
    reply: useMutation({
      mutationFn: ({ conversationId, ...body }: WhatsAppReplyInput & { conversationId: string }) => api<{ id: string }>(`${ws(workspaceId)}/whatsapp/conversations/${conversationId}/messages`, { method: "POST", body }),
      onSuccess: refresh,
    }),
    /** An image or document, sent as multipart (the JSON client can't carry a file). */
    media: useMutation({
      mutationFn: async ({ conversationId, file, caption }: { conversationId: string; file: File; caption?: string }) => {
        const form = new FormData();
        form.append("file", file);
        if (caption?.trim()) form.append("caption", caption.trim());
        return apiUpload<{ id: string }>(`${ws(workspaceId)}/whatsapp/conversations/${conversationId}/media`, form);
      },
      onSuccess: refresh,
    }),
    toLead: useMutation({
      mutationFn: ({ leadId, ...body }: WhatsAppReplyInput & { leadId: string }) => api<{ id: string; conversationId: string }>(`${ws(workspaceId)}/leads/${leadId}/whatsapp`, { method: "POST", body }),
      onSuccess: refresh,
    }),
  };
}
