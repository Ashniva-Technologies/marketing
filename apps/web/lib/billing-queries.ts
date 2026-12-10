/** Client billing: queries and mutations (the agency billing its clients, not the product's own plan). */
import type {
  AgencyBillingDTO,
  BillingOverviewDTO,
  ClientCostDTO,
  ClientProfitDTO,
  CostRateDTO,
  InvoiceDTO,
  ProfitabilityDTO,
  TimeEntryDTO,
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorMessage } from "./api";

export const billingKeys = {
  all: (ws: string) => ["billing", ws] as const,
  invoice: (ws: string, id: string) => ["billing", ws, "invoice", id] as const,
  time: (ws: string, from: string, to: string) => ["billing", ws, "time", from, to] as const,
  costs: (ws: string) => ["billing", ws, "costs"] as const,
  profit: (ws: string, from: string, to: string) => ["billing", ws, "profit", from, to] as const,
  agency: (org: string) => ["agency-billing", org] as const,
  rates: (org: string) => ["agency-billing", org, "rates"] as const,
  profitability: (org: string, from: string, to: string) => ["agency-billing", org, "profitability", from, to] as const,
};

export const useBilling = (ws: string, enabled = true) =>
  useQuery({ queryKey: billingKeys.all(ws), queryFn: () => api<BillingOverviewDTO>(`/workspaces/${ws}/billing`), enabled });

export const useInvoice = (ws: string, id: string | null) =>
  useQuery({ queryKey: billingKeys.invoice(ws, id ?? ""), queryFn: () => api<InvoiceDTO>(`/workspaces/${ws}/billing/invoices/${id}`), enabled: Boolean(id) });

export const useTimeEntries = (ws: string, from: string, to: string) =>
  useQuery({ queryKey: billingKeys.time(ws, from, to), queryFn: () => api<TimeEntryDTO[]>(`/workspaces/${ws}/billing/time-entries`, { query: { from, to } }), placeholderData: keepPreviousData });

export const useClientCosts = (ws: string) => useQuery({ queryKey: billingKeys.costs(ws), queryFn: () => api<ClientCostDTO[]>(`/workspaces/${ws}/billing/costs`) });

export const useClientProfit = (ws: string, from: string, to: string) =>
  useQuery({ queryKey: billingKeys.profit(ws, from, to), queryFn: () => api<ClientProfitDTO>(`/workspaces/${ws}/billing/profit`, { query: { from, to } }), placeholderData: keepPreviousData });

export const useAgencyBilling = (org: string, enabled = true) =>
  useQuery({ queryKey: billingKeys.agency(org), queryFn: () => api<AgencyBillingDTO>(`/orgs/${org}/client-billing/agency`), enabled });

export const useCostRates = (org: string, enabled = true) =>
  useQuery({ queryKey: billingKeys.rates(org), queryFn: () => api<CostRateDTO[]>(`/orgs/${org}/client-billing/cost-rates`), enabled });

export const useProfitability = (org: string, from: string, to: string) =>
  useQuery({ queryKey: billingKeys.profitability(org, from, to), queryFn: () => api<ProfitabilityDTO>(`/orgs/${org}/client-billing/profitability`, { query: { from, to } }), placeholderData: keepPreviousData });

/** A billing mutation that refreshes the workspace's billing data afterwards and toasts errors. */
export function useBillingMutation<TVars, TResult = unknown>(ws: string, fn: (v: TVars) => Promise<TResult>, opts: { success?: string; onSuccess?: (r: TResult) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: billingKeys.all(ws) });
      void qc.invalidateQueries({ queryKey: ["agency-billing"] });
      if (opts.success) toast.success(opts.success);
      opts.onSuccess?.(r);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
}

/** YYYY-MM of `n` months before the current one. */
export function monthsAgo(n: number, now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1));
  return d.toISOString().slice(0, 7);
}
