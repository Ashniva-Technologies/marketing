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
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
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

export function useWhatsAppAccountMutations(workspaceId: string) {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["whatsapp-account", workspaceId] }), qc.invalidateQueries({ queryKey: ["lead-routing", workspaceId] })]);
  return {
    save: useMutation({ mutationFn: (body: WhatsAppAccountInput) => api<WhatsAppAccountDTO>(`${ws(workspaceId)}/whatsapp/account`, { method: "PUT", body }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: () => api(`${ws(workspaceId)}/whatsapp/account`, { method: "DELETE" }), onSuccess: refresh }),
  };
}

export function useWhatsAppConversations(workspaceId: string, filters: { search?: string; leadId?: string } = {}, enabled = true) {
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
    toLead: useMutation({
      mutationFn: ({ leadId, ...body }: WhatsAppReplyInput & { leadId: string }) => api<{ id: string; conversationId: string }>(`${ws(workspaceId)}/leads/${leadId}/whatsapp`, { method: "POST", body }),
      onSuccess: refresh,
    }),
  };
}
