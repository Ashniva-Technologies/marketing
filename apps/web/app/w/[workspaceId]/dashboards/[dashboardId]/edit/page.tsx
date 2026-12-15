"use client";

import { useParams } from "next/navigation";
import { useEffect } from "react";
import { ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { EditorShell } from "@/components/studio/editor/editor-shell";
import { useEditor } from "@/components/studio/editor/store";
import { Card } from "@/components/ui/card";
import { useDashboard } from "@/lib/studio-queries";

export default function EditDashboardPage() {
  const { dashboardId } = useParams<{ dashboardId: string }>();
  const { workspace, can } = useWorkspace();
  const dash = useDashboard(workspace.id, dashboardId);
  // The editor store takes over the draft once, when it first loads.
  const loadedId = useEditor((st) => st.loadedId);
  useEffect(() => {
    if (dash.data && useEditor.getState().loadedId !== dash.data.id) useEditor.getState().init(dash.data.id, dash.data.doc, dash.data.revision);
  }, [dash.data]);
  const ready = dash.data !== undefined && loadedId === dash.data.id;

  if (!can("dashboards:edit")) return <Card><ErrorState message="You don't have permission to edit dashboards." /></Card>;
  if (dash.isError) return <Card><ErrorState message={dash.error.message} onRetry={() => dash.refetch()} /></Card>;
  if (!dash.data || !ready) return <LoadingState variant="cards" rows={3} label="Opening the editor" />;
  return <EditorShell ws={workspace.id} dash={dash.data} />;
}
