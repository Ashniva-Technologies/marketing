"use client";

import { ALERT_GROUPS, alertGroupOf, type NotificationDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { FilterChip, FilterChipRow } from "@/components/soft/filter-chip";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { qk2 } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { WhyChangedButton, rcaParamsForAlert } from "@/components/measurement/root-cause";

const groupLabel = (type: string) => ALERT_GROUPS.find((g) => g.key === alertGroupOf(type))?.label ?? "Other";

/** Every alert this workspace raised for you, newest first, with what kind it was. */
export default function AlertsPage() {
  const { org, workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const [group, setGroup] = useState<string | null>(null);
  const alerts = useQuery({
    queryKey: [...qk2.notifications, "workspace", workspace.id],
    queryFn: () => api<{ unread: number; items: NotificationDTO[] }>("/notifications", { query: { orgId: org.id, workspaceId: workspace.id, limit: 200 } }),
  });

  const items = (alerts.data?.items ?? []).filter((n) => !group || alertGroupOf(n.type) === group);
  const present = ALERT_GROUPS.filter((g) => (alerts.data?.items ?? []).some((n) => alertGroupOf(n.type) === g.key));

  async function markRead(id: string) {
    await api("/notifications/read", { method: "POST", body: { ids: [id] } }).catch(() => undefined);
    void queryClient.invalidateQueries({ queryKey: qk2.notifications });
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Alerts" description="Everything alerted to you for this workspace: spend, delivery, rules, syncs and the morning summaries." />
      {alerts.isError ? (
        <Card><ErrorState message={alerts.error.message} onRetry={() => alerts.refetch()} /></Card>
      ) : !alerts.data ? (
        <Card className="gap-0 p-0"><LoadingState variant="table" rows={5} label="Loading alerts" /></Card>
      ) : alerts.data.items.length === 0 ? (
        <Card>
          <EmptyState icon={BellRing} title="No alerts yet" description="When a rule acts, spend jumps, a campaign stops delivering or a summary arrives, it is listed here." />
        </Card>
      ) : (
        <>
          <FilterChipRow className="animate-rise [--i:1]">
            <FilterChip active={group === null} onClick={() => setGroup(null)}>All</FilterChip>
            {present.map((g) => (
              <FilterChip key={g.key} active={group === g.key} onClick={() => setGroup(g.key)}>{g.label}</FilterChip>
            ))}
          </FilterChipRow>
          <Card className="gap-0 overflow-hidden p-0 animate-rise [--i:2]">
            <ul className="stagger divide-y">
              {items.map((n) => (
                <li
                  key={n.id}
                  className={cn(
                    "relative px-5 py-4 transition-colors duration-150 hover:bg-[color-mix(in_oklch,var(--primary-soft)_35%,var(--card))]",
                    !n.readAt && "bg-[color-mix(in_oklch,var(--primary-soft)_45%,var(--card))]",
                  )}
                >
                  {!n.readAt && <span aria-hidden className="absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-primary" />}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{n.title}</span>
                    <Badge variant="secondary" className="text-[10px]">{groupLabel(n.type)}</Badge>
                    {!n.readAt && <span className="size-1.5 rounded-full bg-primary" />}
                    <span className="ml-auto text-xs text-muted-foreground">{timeAgo(n.createdAt)}</span>
                  </div>
                  {n.body && <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground [overflow-wrap:anywhere]">{n.body}</p>}
                  <div className="mt-1 flex gap-3 text-[0.8125rem] *:py-1.5 sm:mt-2 sm:*:py-0">
                    {n.link && <Link href={n.link} onClick={() => !n.readAt && void markRead(n.id)} className="font-semibold text-primary underline-offset-4 hover:underline">Open</Link>}
                    {!n.readAt && <button type="button" onClick={() => void markRead(n.id)} className="font-medium text-muted-foreground transition-colors hover:text-foreground">Mark as seen</button>}
                    {(() => {
                      // KPI alerts get the root cause analysis for the days before the alert.
                      const why = rcaParamsForAlert(n.type, n.createdAt);
                      return why && <WhyChangedButton params={why} size="xs" variant="ghost" className="-my-1 ml-auto" />;
                    })()}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
