import type { SupportConfigDTO, SupportTicketDetailDTO, SupportTicketDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiUpload } from "./api";

export const supportKeys = {
  config: ["support-config"] as const,
  tickets: ["support-tickets"] as const,
  ticket: (id: string) => ["support-ticket", id] as const,
};

export const useSupportConfig = () => useQuery({ queryKey: supportKeys.config, queryFn: () => api<SupportConfigDTO>("/support/config"), staleTime: 5 * 60_000, retry: false });

/** The person's own tickets with their live status; refreshed every 30 s while the panel is open. */
export const useSupportTickets = (enabled: boolean) =>
  useQuery({ queryKey: supportKeys.tickets, queryFn: () => api<SupportTicketDTO[]>("/support/tickets"), enabled, refetchInterval: 30_000 });

export const useSupportTicket = (id: string | null) =>
  useQuery({ queryKey: supportKeys.ticket(id ?? ""), queryFn: () => api<SupportTicketDetailDTO>(`/support/tickets/${id}`), enabled: id !== null, refetchInterval: 30_000 });

export interface NewTicketInput {
  title: string;
  description: string;
  kind: string;
  priority: string;
  context: string;
  orgId: string;
  requestId: string;
  files: File[];
}

export function useRaiseSupportTicket() {
  const qc = useQueryClient();
  return async (input: NewTicketInput) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(input)) if (k !== "files" && v) form.append(k, String(v));
    for (const f of input.files) form.append("files", f, f.name);
    const ticket = await apiUpload<SupportTicketDTO>("/support/tickets", form);
    await qc.invalidateQueries({ queryKey: supportKeys.tickets });
    return ticket;
  };
}
