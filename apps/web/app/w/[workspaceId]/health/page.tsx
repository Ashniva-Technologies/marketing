"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { ClientHealthDetail } from "@/components/client-health/client-health-detail";
import { HealthOverview } from "@/components/client-health/health-overview";
import { NoAccess } from "@/components/settings/no-access";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";

const TABS = [
  { key: "agency", label: "All clients" },
  { key: "client", label: "This client" },
] as const;

/** Client health: the agency table (worst first, NPS trend) and this client's score, history, owner and survey. */
export default function ClientHealthPage() {
  return (
    <Suspense>
      <HealthScreen />
    </Suspense>
  );
}

function HealthScreen() {
  const { org, workspace, can } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = params.get("tab") === "client" ? "client" : "agency";
  const header = <PageHeader title="Client health" description="A 0–100 score for every client, the reasons behind it and what clients say about you." />;
  if (!can("client_health:view")) {
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what="client health" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {header}
      <Segmented role="group" aria-label="Client health views">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            onClick={() => router.replace(`${pathname}${t.key === "agency" ? "" : `?tab=${t.key}`}`, { scroll: false })}
            className={segmentedItemClass}
          >
            {t.key === "client" ? workspace.name : t.label}
          </button>
        ))}
      </Segmented>
      {tab === "agency" ? <HealthOverview orgId={org.id} /> : <ClientHealthDetail workspaceId={workspace.id} />}
    </div>
  );
}
