"use client";

import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { LandingOverview } from "@/components/landing/landing-overview";

export default function LandingPagesPage() {
  const { workspace, can } = useWorkspace();
  return (
    <div className="space-y-6">
      <PageHeader title="Landing pages" description="Pages and lead forms for your ads, on our domain or yours." />
      <LandingOverview workspaceId={workspace.id} canEdit={can("campaigns:edit")} />
    </div>
  );
}
