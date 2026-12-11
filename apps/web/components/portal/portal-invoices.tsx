"use client";

import { INVOICE_STATUS_LABELS, money, upiLink, type InvoiceStatus, type PortalInvoicesDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";
import { portalApi } from "@/lib/portal-api";

const VARIANT: Record<InvoiceStatus, "secondary" | "info" | "warning" | "success" | "destructive" | "outline"> = {
  DRAFT: "secondary",
  ISSUED: "info",
  PARTLY_PAID: "warning",
  PAID: "success",
  OVERDUE: "destructive",
  VOID: "outline",
};
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

/** The client's invoices and how to pay them. Hidden unless the agency shows invoices in the portal. */
export function PortalInvoices({ workspaceId }: { workspaceId: string }) {
  const q = useQuery({ queryKey: ["portal", workspaceId, "invoices"], queryFn: () => portalApi<PortalInvoicesDTO>(`/w/${workspaceId}/invoices`), retry: false });
  const d = q.data;
  if (!d?.enabled || d.invoices.length === 0) return null;
  const due = d.invoices.filter((i) => i.kind === "INVOICE" && i.balance > 0);
  const owed = due.reduce((s, i) => s + i.balance, 0);
  const currency = due[0]?.currency ?? d.invoices[0]!.currency;
  const upi = d.payTo?.upiId && due.length === 1 ? upiLink({ upiId: d.payTo.upiId, payee: d.payee ?? "", amount: due[0]!.balance, note: due[0]!.number ?? "", currency }) : null;
  return (
    <SectionCard rise flush title="Invoices" description={owed > 0 ? `${money(owed, currency, { decimals: 2 })} due` : "All paid. Thank you!"}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-5 py-2 font-semibold">Number</th>
              <th className="px-3 py-2 font-semibold">Date</th>
              <th className="px-3 py-2 font-semibold">Due</th>
              <th className="px-3 py-2 text-right font-semibold">Amount</th>
              <th className="px-3 py-2 text-right font-semibold">Balance</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {d.invoices.map((i) => (
              <tr key={i.id}>
                <td className="px-5 py-2.5 font-medium">
                  {i.kind === "CREDIT_NOTE" ? "Credit note " : ""}
                  {i.number}
                </td>
                <td className="px-3 py-2.5">{day(i.issueDate)}</td>
                <td className="px-3 py-2.5">{i.kind === "INVOICE" ? day(i.dueDate) : "—"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{money(i.kind === "CREDIT_NOTE" ? -i.total : i.total, i.currency, { decimals: 2 })}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{i.kind === "INVOICE" && i.status !== "VOID" ? money(i.balance, i.currency, { decimals: 2 }) : "—"}</td>
                <td className="px-3 py-2.5">
                  <Badge variant={VARIANT[i.status]}>{INVOICE_STATUS_LABELS[i.status]}</Badge>
                </td>
                <td className="px-5 py-2.5 text-right">
                  <Button variant="ghost" size="sm" asChild>
                    <a href={`/api/portal/w/${workspaceId}/invoices/${i.id}/pdf`} aria-label={`Download ${i.number}`}>
                      <Download />
                      PDF
                    </a>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.payTo && (d.payTo.upiId || d.payTo.bank) && (
        <div className="grid gap-3 border-t px-5 py-4 text-sm sm:grid-cols-2">
          {d.payTo.upiId && (
            <div>
              <div className="text-xs font-semibold text-muted-foreground">Pay by UPI</div>
              <div className="font-semibold">{d.payTo.upiId}</div>
              {upi && (
                <a href={upi} className="text-primary underline-offset-4 hover:underline sm:hidden">
                  Open in your UPI app
                </a>
              )}
            </div>
          )}
          {d.payTo.bank && (
            <div>
              <div className="text-xs font-semibold text-muted-foreground">Bank transfer</div>
              <div>{d.payTo.bank.accountName}</div>
              <div>
                A/c {d.payTo.bank.accountNumber} · IFSC {d.payTo.bank.ifsc}
              </div>
              <div className="text-muted-foreground">
                {d.payTo.bank.bankName}
                {d.payTo.bank.branch ? `, ${d.payTo.bank.branch}` : ""}
              </div>
            </div>
          )}
          <p className="text-xs text-muted-foreground sm:col-span-2">Payments go straight to {d.payee ?? "your agency"}. Please share the payment reference with them.</p>
        </div>
      )}
    </SectionCard>
  );
}
