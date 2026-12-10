"use client";

import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { TimeLog } from "@/components/billing/time-costs";
import { NoAccess } from "@/components/settings/no-access";
import { useAgencyBilling } from "@/lib/billing-queries";

/** Time log: hours spent on this client, for profit per client. Costs stay with owners and admins (Client billing). */
export default function TimePage() {
  const { workspace, org, can } = useWorkspace();
  const all = can("client_billing:manage");
  const agency = useAgencyBilling(org.id, all);
  const header = <PageHeader title="Time log" description={`Hours you spend on ${workspace.name}. Your agency uses them to see what each client costs to serve.`} />;
  if (!can("campaigns:edit")) {
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what="the time log" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {header}
      <TimeLog ws={workspace.id} orgId={org.id} all={all} currency={agency.data?.currency ?? "INR"} />
    </div>
  );
}
