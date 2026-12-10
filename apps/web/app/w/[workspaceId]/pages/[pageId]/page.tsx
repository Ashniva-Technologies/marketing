"use client";

import { useParams } from "next/navigation";
import { ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { PageEditor } from "@/components/landing/page-editor";
import { Card } from "@/components/ui/card";
import { useLanding, useLandingPage } from "@/lib/landing-queries";

export default function LandingPageEditorPage() {
  const { pageId } = useParams<{ pageId: string }>();
  const { workspace, can } = useWorkspace();
  const page = useLandingPage(workspace.id, pageId);
  const overview = useLanding(workspace.id);
  const failed = page.error ?? overview.error;
  if (failed) return <Card><ErrorState message={failed.message} onRetry={() => { page.refetch(); overview.refetch(); }} /></Card>;
  if (!page.data || !overview.data) return <LoadingState label="Loading page" />;
  return <PageEditor key={page.data.id} workspaceId={workspace.id} page={page.data} overview={overview.data} canEdit={can("campaigns:edit")} />;
}
