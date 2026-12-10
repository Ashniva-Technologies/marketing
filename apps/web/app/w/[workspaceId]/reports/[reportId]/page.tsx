"use client";

import { useParams } from "next/navigation";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { ReportEditor } from "@/components/reports/report-editor";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadingState } from "@/components/app/states";
import { useReport } from "@/lib/queries";

export default function ReportPage() {
  const { reportId } = useParams<{ reportId: string }>();
  const { workspace } = useWorkspace();
  const report = useReport(workspace.id, reportId);
  if (report.isError) return <Card><ErrorState message={report.error.message} onRetry={() => report.refetch()} /></Card>;
  if (!report.data)
    return (
      <div className="space-y-6">
        <div className="space-y-2.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-full max-w-72" />
        </div>
        <LoadingState variant="cards" rows={4} label="Loading report" />
        <Skeleton className="h-[360px] rounded-xl" />
      </div>
    );
  return <ReportEditor key={report.data.id} report={report.data} />;
}
