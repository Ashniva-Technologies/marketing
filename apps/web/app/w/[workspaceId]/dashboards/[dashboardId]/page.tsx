"use client";

import { Collab } from "@/components/studio/collab";
import { Pencil } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { ScheduleDialog } from "@/components/studio/schedule-dialog";
import { ShareDialog } from "@/components/studio/share-dialog";
import { DashboardViewer } from "@/components/studio/viewer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useDashboard } from "@/lib/studio-queries";

export default function DashboardPage() {
  const { dashboardId } = useParams<{ dashboardId: string }>();
  const { workspace, org, can } = useWorkspace();
  const canShare = can("dashboards:share");
  const wantPublished = useSearchParams().get("v") === "published";
  const pathname = usePathname();
  const dash = useDashboard(workspace.id, dashboardId, wantPublished ? "published" : "auto");
  if (dash.isError) return <Card><ErrorState message={dash.error.message} onRetry={() => dash.refetch()} /></Card>;
  if (!dash.data) return <LoadingState variant="cards" rows={4} label="Loading dashboard" />;
  const d = dash.data;
  return (
    <div className="space-y-6">
      <PageHeader
        title={d.name}
        description={d.description ?? undefined}
        actions={
          <>
            {d.publishedVersion == null ? <Badge variant="outline">Draft</Badge> : d.hasUnpublishedChanges && d.canEdit ? <Badge variant="info">Unpublished changes</Badge> : null}
            {org.role !== "CLIENT" && <Collab ws={workspace.id} dash={d} canShare={canShare} />}
            {canShare && d.publishedVersion != null && <ScheduleDialog ws={workspace.id} dashboardId={d.id} />}
            {canShare && d.publishedVersion != null && <ShareDialog ws={workspace.id} dashboardId={d.id} />}
            {d.canEdit && <Button asChild variant="outline"><Link href={`/w/${workspace.id}/dashboards/${d.id}/edit`}><Pencil /> Edit</Link></Button>}
          </>
        }
      />
      {d.canEdit && d.publishedVersion != null && d.hasUnpublishedChanges && (
        <p role="status" className="rounded-lg border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          {d.viewing === "published" ? (
            <>You&apos;re viewing the published version; a newer draft exists. <Link className="font-medium text-foreground underline" href={pathname}>View the draft</Link></>
          ) : (
            <>You&apos;re viewing your draft. <Link className="font-medium text-foreground underline" href={`${pathname}?v=published`}>See what viewers see</Link></>
          )}
        </p>
      )}
      <DashboardViewer key={`${d.id}-${d.viewing}`} ws={workspace.id} dash={d} isClient={org.role === "CLIENT"} />
    </div>
  );
}
