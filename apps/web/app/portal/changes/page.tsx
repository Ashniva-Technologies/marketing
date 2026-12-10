"use client";

import { changeKindLabel, type PortalChangeDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { FileX, ScrollText } from "lucide-react";
import { EmptyState } from "@/components/app/states";
import { PortalFrame } from "@/components/portal/portal-nav";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { longDate } from "@/lib/format";
import { portalApi } from "@/lib/portal-api";

/** What the agency changed in the client's campaigns, and why, newest first. */
export default function PortalChangesPage() {
  return <PortalFrame>{(ws) => <ChangeList key={ws.id} workspaceId={ws.id} name={ws.name} />}</PortalFrame>;
}

function ChangeList({ workspaceId, name }: { workspaceId: string; name: string }) {
  const list = useQuery({ queryKey: ["portal", workspaceId, "changes"], queryFn: () => portalApi<PortalChangeDTO[]>(`/w/${workspaceId}/changes`) });
  const days = new Map<string, PortalChangeDTO[]>();
  for (const c of list.data ?? []) days.set(c.day, [...(days.get(c.day) ?? []), c]);
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-[0.8125rem] font-semibold text-muted-foreground">{name}</p>
        <h1 className="type-page-title">What we changed</h1>
        <p className="text-sm text-muted-foreground">Changes your agency made to your campaigns, and the reason for each.</p>
      </div>
      {list.isError ? (
        <EmptyState icon={FileX} title="Couldn't load changes" description="Try again in a moment." />
      ) : !list.data ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : list.data.length === 0 ? (
        <EmptyState icon={ScrollText} title="No changes yet" description="When your agency changes budgets, pauses or launches campaigns or adds new ads, it shows up here." />
      ) : (
        <ol className="surface-card divide-y">
          {[...days.entries()].map(([day, items]) => (
            <li key={day} className="grid gap-x-6 gap-y-2 p-4 sm:grid-cols-[120px_1fr] sm:p-5">
              <h2 className="text-sm font-bold text-muted-foreground">{longDate(day)}</h2>
              <ul className="space-y-3">
                {items.map((c) => (
                  <li key={c.id} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{changeKindLabel(c.kind)}</Badge>
                      {c.automated && <Badge variant="info">Automatic</Badge>}
                    </div>
                    <p className="font-semibold">{c.title}</p>
                    {c.reason && (
                      <p className="text-sm">
                        <span className="text-muted-foreground">Why: </span>
                        {c.reason}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
