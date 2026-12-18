"use client";

import type { DashboardDoc, StudioResult } from "@ashniva/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, FileX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { EmptyState } from "@/components/app/states";
import { PortalFrame } from "@/components/portal/portal-nav";
import { StaticGrid } from "@/components/studio/viewer";
import { DataContext, type DataHook } from "@/components/studio/widgets/widget-frame";
import { MetaProvider, ViewerFooter, WidgetToolsContext, type WidgetTools } from "@/components/studio/widgets/widget-tools";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { portalApi } from "@/lib/portal-api";
import { cn } from "@/lib/utils";

interface Detail { id: string; name: string; description: string | null; doc: DashboardDoc; range: { from: string; to: string }; workspaceName: string }

/** One shared dashboard, as published: the agency's date range, no filters of the client's own. */
export default function PortalDashboardPage() {
  const { id } = useParams<{ id: string }>();
  return <PortalFrame>{(ws) => <View key={ws.id} workspaceId={ws.id} id={id} />}</PortalFrame>;
}

function View({ workspaceId, id }: { workspaceId: string; id: string }) {
  const dash = useQuery({ queryKey: ["portal", workspaceId, "dashboard", id], queryFn: () => portalApi<Detail>(`/w/${workspaceId}/dashboards/${id}`), retry: false });
  const [pageId, setPageId] = useState<string | null>(null);
  const useData: DataHook = (widget, page) =>
    useQuery({
      queryKey: ["portal", workspaceId, "dashboard", id, widget.id, page],
      queryFn: () => portalApi<StudioResult>(`/w/${workspaceId}/dashboards/${id}/widgets/${widget.id}/data`, { query: { page } }),
      placeholderData: keepPreviousData,
      staleTime: 60_000,
    });
  const tools: WidgetTools = { menu: true, csvUrl: (w) => `/api/portal/w/${workspaceId}/dashboards/${id}/widgets/${w}/csv` };
  if (dash.isError) return <EmptyState icon={FileX} title="This dashboard isn't available" description="Your agency may have stopped sharing it." />;
  if (!dash.data) return <Skeleton className="h-64 w-full" />;
  const d = dash.data;
  const page = d.doc.pages.find((p) => p.id === pageId) ?? d.doc.pages[0]!;
  return (
    <DataContext.Provider value={useData}>
     <WidgetToolsContext.Provider value={tools}>
      <MetaProvider>
      <div className="space-y-4">
        <Link href="/dashboards" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All dashboards</Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="type-page-title">{d.name}</h1>
            <p className="text-sm text-muted-foreground">{d.workspaceName} · {d.range.from} to {d.range.to}</p>
          </div>
          <Button asChild variant="outline" size="sm"><a href={`/api/portal/w/${workspaceId}/dashboards/${id}/pdf`}><Download /> Download PDF</a></Button>
        </div>
        {d.doc.pages.length > 1 && (
          <div role="tablist" className="flex gap-1 overflow-x-auto border-b">
            {d.doc.pages.map((p) => (
              <button key={p.id} role="tab" aria-selected={p.id === page.id} onClick={() => setPageId(p.id)} className={cn("whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", p.id === page.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{p.title}</button>
            ))}
          </div>
        )}
        <StaticGrid widgets={page.widgets} />
        <ViewerFooter />
      </div>
      </MetaProvider>
     </WidgetToolsContext.Provider>
    </DataContext.Provider>
  );
}
