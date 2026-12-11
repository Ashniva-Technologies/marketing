"use client";

import { AlertTriangle } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { AgencyTab } from "@/components/billing/agency-details";
import { amount } from "@/components/billing/billing-ui";
import { ClientSetupTab } from "@/components/billing/client-setup";
import { InvoicesTab } from "@/components/billing/invoices";
import { AllClientsTab, ClientProfitTab } from "@/components/billing/profit";
import { CostsCard, TimeLog } from "@/components/billing/time-costs";
import { NoAccess } from "@/components/settings/no-access";
import { Button } from "@/components/ui/button";
import { KpiTile, KpiTileSkeleton } from "@/components/ui/kpi-tile";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgencyBilling, useBilling } from "@/lib/billing-queries";

const TABS = [
  ["invoices", "Invoices"],
  ["setup", "Setup & fees"],
  ["time", "Time & costs"],
  ["profit", "Profit"],
  ["clients", "All clients"],
  ["agency", "Agency details"],
] as const;
type Tab = (typeof TABS)[number][0];

/** Client billing: the agency invoicing this client (not the product's own plan, which is Settings → Plan & billing). */
export default function BillingPage() {
  return (
    <Suspense>
      <Billing />
    </Suspense>
  );
}

function Billing() {
  const { workspace, org, can } = useWorkspace();
  const allowed = can("client_billing:manage");
  const data = useBilling(workspace.id, allowed);
  const agency = useAgencyBilling(org.id, allowed);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (TABS.find(([k]) => k === params.get("tab"))?.[0] ?? "invoices") as Tab;
  const invoiceId = params.get("invoice");
  const go = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) if (v == null) q.delete(k);
    else q.set(k, v);
    router.replace(`${pathname}${q.size ? `?${q}` : ""}`, { scroll: false });
  };

  const header = <PageHeader title="Client billing" description={`Invoices, payments and profit for ${workspace.name}. Payments go straight to your account; nothing is charged through Ashniva.`} />;
  if (!allowed) {
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what="client billing" />
      </div>
    );
  }
  if (data.isError) return <div className="space-y-6">{header}<ErrorState message="Couldn't load billing." onRetry={() => data.refetch()} /></div>;
  const d = data.data;
  const currency = d?.totals.currency ?? workspace.currency;

  return (
    <div className="space-y-6">
      {header}
      <section aria-label="Totals" className="grid gap-3 sm:grid-cols-3">
        {!d ? (
          [0, 1, 2].map((i) => <KpiTileSkeleton key={i} spark={false} />)
        ) : (
          <>
            <KpiTile lift={false} label="Outstanding" value={amount(d.totals.outstanding, currency)} footnote="Issued, not yet paid" />
            <KpiTile lift={false} label="Overdue" value={<span className={d.totals.overdue > 0 ? "text-destructive" : undefined}>{amount(d.totals.overdue, currency)}</span>} footnote="Past the due date" />
            <KpiTile lift={false} label="Received this financial year" value={amount(d.totals.paidThisFy, currency)} footnote="Payments and TDS since 1 April" />
          </>
        )}
      </section>
      {d && !d.agencyReady && tab !== "agency" && (
        <div role="status" className="surface-card flex flex-wrap items-center gap-3 border-warning/40 bg-warning-soft px-4 py-3 text-sm">
          <AlertTriangle className="size-4 text-warning" aria-hidden />
          <span className="flex-1">{d.agencyProblems[0]} Invoices can be drafted, but not issued, until then.</span>
          <Button size="sm" variant="outline" onClick={() => go({ tab: "agency" })}>
            Agency details
          </Button>
        </div>
      )}
      <Segmented role="group" aria-label="Billing sections">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => go({ tab: k === "invoices" ? null : k, invoice: null })} className={segmentedItemClass}>
            {label}
          </button>
        ))}
      </Segmented>
      {!d ? (
        <Skeleton className="h-80 w-full" />
      ) : tab === "invoices" ? (
        <InvoicesTab ws={workspace.id} data={d} openId={invoiceId} onOpen={(id) => go({ invoice: id })} />
      ) : tab === "setup" ? (
        <ClientSetupTab key={d.profile?.configured ? "saved" : "new"} ws={workspace.id} data={d} />
      ) : tab === "time" ? (
        <div className="space-y-6">
          <TimeLog ws={workspace.id} orgId={org.id} all currency={agency.data?.currency ?? "INR"} />
          <CostsCard ws={workspace.id} currency={agency.data?.currency ?? "INR"} />
        </div>
      ) : tab === "profit" ? (
        <ClientProfitTab ws={workspace.id} />
      ) : tab === "clients" ? (
        <AllClientsTab orgId={org.id} />
      ) : (
        <AgencyTab ws={workspace.id} orgId={org.id} />
      )}
    </div>
  );
}
