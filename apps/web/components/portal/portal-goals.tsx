"use client";

import type { GoalProgressDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { GoalProgressList } from "@/components/client-updates/goal-progress";
import { SectionCard } from "@/components/ui/section-card";
import { portalApi } from "@/lib/portal-api";

/** The month's goals the agency set (Settings → Client updates), with progress. Nothing when no goals are set. */
export function PortalGoals({ workspaceId }: { workspaceId: string }) {
  const goals = useQuery({ queryKey: ["portal", workspaceId, "goals"], queryFn: () => portalApi<{ progress: GoalProgressDTO | null }>(`/w/${workspaceId}/goals`) });
  const progress = goals.data?.progress;
  if (!progress?.items.length) return null;
  return (
    <SectionCard rise title="This month's goals" description="Where the month stands against the goals your agency set. The tick on each bar is where it should be by today.">
      <GoalProgressList progress={progress} className="max-w-xl" />
    </SectionCard>
  );
}
