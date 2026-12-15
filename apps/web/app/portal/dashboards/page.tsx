"use client";

import { useQuery } from "@tanstack/react-query";
import { FileX, LayoutPanelTop } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/states";
import { PortalFrame } from "@/components/portal/portal-nav";
import { Skeleton } from "@/components/ui/skeleton";
import { portalApi } from "@/lib/portal-api";

interface Item { id: string; name: string; description: string | null; updatedAt: string }

/** The dashboards the agency has shared with this client. */
export default function PortalDashboardsPage() {
  return <PortalFrame>{(ws) => <List key={ws.id} workspaceId={ws.id} name={ws.name} />}</PortalFrame>;
}

function List({ workspaceId, name }: { workspaceId: string; name: string }) {
  const list = useQuery({ queryKey: ["portal", workspaceId, "dashboards"], queryFn: () => portalApi<Item[]>(`/w/${workspaceId}/dashboards`) });
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-[0.8125rem] font-semibold text-muted-foreground">{name}</p>
        <h1 className="type-page-title">Dashboards</h1>
      </div>
      {list.isError ? (
        <EmptyState icon={FileX} title="Couldn't load dashboards" description="Try again in a moment." />
      ) : !list.data ? (
        <Skeleton className="h-24 w-full" />
      ) : list.data.length === 0 ? (
        <EmptyState icon={LayoutPanelTop} title="No dashboards yet" description="Your agency hasn't shared a dashboard with you." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.data.map((d) => (
            <li key={d.id}>
              <Link href={`/dashboards/${d.id}`} className="surface-card block space-y-1 p-4 hover:bg-muted/40">
                <span className="font-semibold">{d.name}</span>
                {d.description && <span className="block text-sm text-muted-foreground">{d.description}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
