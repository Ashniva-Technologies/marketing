"use client";

import { useParams } from "next/navigation";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { RuleEditor } from "@/components/automations/rule-editor";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useRule } from "@/lib/queries";

export default function RulePage() {
  const { ruleId } = useParams<{ ruleId: string }>();
  const { workspace } = useWorkspace();
  const rule = useRule(workspace.id, ruleId);
  if (rule.isError) return <Card><ErrorState message={rule.error.message} onRetry={() => rule.refetch()} /></Card>;
  if (!rule.data)
    return (
      <div role="status" aria-busy="true" aria-label="Loading rule" className="space-y-6">
        <div className="space-y-2.5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-full max-w-72" />
        </div>
        <Skeleton className="h-[220px] rounded-xl" />
        <Skeleton className="h-[320px] rounded-xl" />
      </div>
    );
  return <RuleEditor key={rule.data.id} rule={rule.data} />;
}
