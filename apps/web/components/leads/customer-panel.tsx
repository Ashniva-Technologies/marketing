"use client";

import { LEAD_STATUS_LABELS, opsStatusDef, salesStatusDef, type LeadDTO } from "@ashniva/shared";
import { UserRound } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { useRelatedLeads } from "@/lib/queries";

const nice = (v: string) => v.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Who this lead is: the CRM's lead number and reference ids, how the enquiry relates to earlier ones, and the customer's other enquiries. */
export function CustomerPanel({ workspaceId, lead, timezone }: { workspaceId: string; lead: LeadDTO; timezone: string }) {
  const related = useRelatedLeads(workspaceId, lead.id);
  const others = related.data?.leads ?? [];
  const facts: [string, string][] = [
    ["Lead no.", lead.leadNo],
    ["Customer ID", lead.customerId],
    ["Patient ID", lead.patientId],
    ["Booking ID", lead.bookingId],
    ["Deployments", lead.deploymentIds?.join(", ")],
    ["Renewals", lead.renewalIds?.join(", ")],
    ["Invoices", lead.invoiceNos?.join(", ")],
    ["Customer type", lead.customerType && nice(lead.customerType)],
    ["Lead type", lead.leadType && nice(lead.leadType)],
    ["Requirement", lead.requirementType && nice(lead.requirementType)],
    ["Original source", lead.originalSource && nice(lead.originalSource)],
  ].filter((f): f is [string, string] => !!f[1]);
  if (!facts.length && !others.length) return null;
  return (
    <section className="space-y-2.5" aria-label="Customer">
      <div className="flex items-center gap-2 text-[0.8125rem] font-semibold text-muted-foreground">
        <UserRound className="size-4" aria-hidden /> Customer
      </div>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="font-medium [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {others.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs text-muted-foreground">Other enquiries from this customer</div>
          <ul className="space-y-1">
            {others.map((o) => {
              const fine = opsStatusDef(o.opsStatus)?.label ?? salesStatusDef(o.salesStatus)?.label ?? LEAD_STATUS_LABELS[o.status];
              return (
                <li key={o.id} className="flex items-center gap-2 text-sm">
                  <Link className="font-medium underline-offset-2 hover:underline" href={`/w/${workspaceId}/leads?lead=${o.id}`}>
                    {o.leadNo ?? o.name ?? "Lead"}
                  </Link>
                  <Badge variant="outline">{fine}</Badge>
                  {o.isPrevious && <span className="text-xs text-muted-foreground">came before this one</span>}
                  <span className="ml-auto text-xs text-muted-foreground">{new Date(o.createdTime).toLocaleDateString("en-IN", { timeZone: timezone, day: "numeric", month: "short", year: "numeric" })}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
