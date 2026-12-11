"use client";

import type { ApprovalSummaryDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, FileImage, FileX } from "lucide-react";
import Link from "next/link";
import { ApprovalStatusBadge, kindLabel } from "@/components/approvals/approval-view";
import { EmptyState } from "@/components/app/states";
import { PortalFrame } from "@/components/portal/portal-nav";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { longDate, timeAgo } from "@/lib/format";
import { portalApi } from "@/lib/portal-api";

/** What the agency sent the client to approve, waiting ones first. */
export default function PortalApprovalsPage() {
  return <PortalFrame>{(ws) => <ApprovalList key={ws.id} workspaceId={ws.id} name={ws.name} />}</PortalFrame>;
}

function ApprovalList({ workspaceId, name }: { workspaceId: string; name: string }) {
  const list = useQuery({ queryKey: ["portal", workspaceId, "approvals"], queryFn: () => portalApi<ApprovalSummaryDTO[]>(`/w/${workspaceId}/approvals`) });
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-[0.8125rem] font-semibold text-muted-foreground">{name}</p>
        <h1 className="type-page-title">Approvals</h1>
        <p className="text-sm text-muted-foreground">Ads, pages and changes your agency wants you to look at. Approve them or say what to change.</p>
      </div>
      {list.isError ? (
        <EmptyState icon={FileX} title="Couldn't load approvals" description="Try again in a moment." />
      ) : !list.data ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : list.data.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title="Nothing to approve" description="When your agency sends you something to approve, it shows up here and in your email." />
      ) : (
        <ul className="space-y-2">
          {list.data.map((a) => (
            <li key={a.id}>
              <Link href={`/approvals/${a.id}`} className="surface-card lift flex items-center gap-3 p-3 sm:p-4">
                {a.thumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.thumbUrl} alt="" className="size-14 shrink-0 rounded-lg border object-cover" />
                ) : (
                  <span className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <FileImage className="size-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{a.title}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {kindLabel(a.kind)} · version {a.version} · {timeAgo(a.updatedAt)}
                    {a.dueAt && a.status === "PENDING" && ` · by ${longDate(a.dueAt)}`}
                  </div>
                </div>
                {a.overdue && <Badge variant="destructive">Overdue</Badge>}
                <ApprovalStatusBadge status={a.status} client />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
