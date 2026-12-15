"use client";

import { PLANS, isUnlimited, type PlanId } from "@ashniva/shared";
import { useWorkspace } from "@/components/app/workspace-context";
import { useCatalog } from "@/lib/catalog";

/** How many workspaces the plan allows, how many exist, and whether one more can be added. */
export function useWorkspaceLimit() {
  useCatalog();
  const { org } = useWorkspace();
  const limit = PLANS[org.plan as PlanId]?.limits.workspaces ?? Number.POSITIVE_INFINITY;
  const used = org.workspaces.length;
  return {
    limit,
    used,
    atLimit: !isUnlimited(limit) && used >= limit,
    /** Only the owner can change the plan. */
    canUpgrade: org.role === "OWNER",
    planName: PLANS[org.plan as PlanId]?.name ?? "current",
  };
}
