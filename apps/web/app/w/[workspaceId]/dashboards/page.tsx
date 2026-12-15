"use client";

import { planHasFeature, type DashboardSummaryDTO, type StudioSourceKey } from "@ashniva/shared";
import { Copy, LayoutPanelTop, MoreHorizontal, Plus, Archive, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { buildFromTemplate, TEMPLATES, type Template } from "@/components/studio/templates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { timeAgo } from "@/lib/format";
import { useDashboardActions, useDashboards, useStudioCatalog } from "@/lib/studio-queries";

export default function DashboardsPage() {
  const { workspace, org, can } = useWorkspace();
  const router = useRouter();
  const included = planHasFeature(org.plan, "dashboards");
  const list = useDashboards(workspace.id);
  const catalog = useStudioCatalog(workspace.id);
  const actions = useDashboardActions(workspace.id);
  const canEdit = can("dashboards:edit");
  const [pick, setPick] = useState<Template | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  if (!included) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboards" description="Build your own dashboards from ad spend, leads and ROI, and share them with clients." />
        <Card><EmptyState icon={LayoutPanelTop} title="Custom dashboards are on the Growth plan" description="Drag charts, tables and numbers onto a page, publish it, and show it to your clients." action={<Button asChild><Link href={`/w/${workspace.id}/billing`}>See plans</Link></Button>} /></Card>
      </div>
    );
  }

  const start = (t: Template) => {
    setPick(t);
    setName(t.key === "blank" ? "New dashboard" : t.name);
  };

  const create = async () => {
    if (!pick || !name.trim()) return;
    setBusy(true);
    try {
      const available = new Set<StudioSourceKey>((catalog.data?.sources ?? []).filter((s) => s.available).map((s) => s.key));
      const { pages, skipped } = buildFromTemplate(pick, available);
      const created = await actions.create.mutateAsync({ name: name.trim(), templateKey: pick.key });
      const doc = { schemaVersion: 1, theme: { palette: "brand", surface: "cards", density: "comfortable", showLogo: true }, controls: { date: { preset: "30d", compare: "previous_period" }, items: [{ id: "platform", kind: "platform", label: "Platform", default: [] }] }, calcs: [], groupings: [], pages };
      await actions.saveDraft(created.id, doc as never, 1);
      if (skipped) toast.info(`${skipped} widget${skipped === 1 ? "" : "s"} skipped: connect an ad account to use them.`);
      router.push(`/w/${workspace.id}/dashboards/${created.id}/edit`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };

  const status = (d: DashboardSummaryDTO) =>
    d.publishedVersion == null ? <Badge variant="outline">Draft</Badge> : (
      <span className="flex items-center gap-1.5"><Badge variant="success">Published v{d.publishedVersion}</Badge>{d.hasUnpublishedChanges && canEdit && <span className="text-xs text-muted-foreground">edits</span>}</span>
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboards"
        description="Charts, tables and numbers on a page you design. Publish it to show your team or your client."
        actions={canEdit && <Button onClick={() => start(TEMPLATES[0]!)}><Plus /> New dashboard</Button>}
      />

      {canEdit && (list.data?.length ?? 0) < 3 && (
        <section aria-label="Templates" className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Start from a template</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {TEMPLATES.map((t) => (
              <button key={t.key} onClick={() => start(t)} className="rounded-xl border bg-card p-4 text-left transition hover:border-primary/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                <p className="text-sm font-bold">{t.name}</p>
                <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground">{t.description}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {list.isError ? (
        <Card><ErrorState message={list.error.message} onRetry={() => list.refetch()} /></Card>
      ) : !list.data ? (
        <LoadingState variant="cards" rows={3} label="Loading dashboards" />
      ) : list.data.length === 0 ? (
        <Card><EmptyState icon={LayoutPanelTop} title="No dashboards yet" description={canEdit ? "Pick a template above or start blank." : "Your agency hasn't shared a dashboard yet."} /></Card>
      ) : (
        <Card className="overflow-hidden p-0">
          <ul className="divide-y">
            {list.data.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                <Link href={`/w/${workspace.id}/dashboards/${d.id}`} className="min-w-0 flex-1 rounded outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  <p className="truncate text-[0.9375rem] font-bold hover:text-primary">{d.name}</p>
                  {d.description && <p className="truncate text-[0.8125rem] text-muted-foreground">{d.description}</p>}
                </Link>
                <div className="hidden sm:block">{status(d)}</div>
                {d.portalVisible && <Badge variant="violet">Client portal</Badge>}
                <span className="hidden w-40 text-right text-xs text-muted-foreground md:block">{timeAgo(d.updatedAt)}{d.updatedByName ? ` · ${d.updatedByName}` : ""}</span>
                {canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${d.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => router.push(`/w/${workspace.id}/dashboards/${d.id}/edit`)}><Pencil /> Edit</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => actions.duplicate.mutate({ id: d.id }, { onSuccess: () => toast.success("Copied"), onError: (e) => toast.error(e.message) })}><Copy /> Duplicate</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => actions.archive.mutate(d.id, { onSuccess: () => toast.success("Archived"), onError: (e) => toast.error(e.message) })}><Archive /> Archive</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Dialog open={!!pick} onOpenChange={(o) => !o && !busy && setPick(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pick?.key === "blank" ? "New dashboard" : pick?.name}</DialogTitle>
            <DialogDescription>{pick?.description}</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="space-y-4">
            <label className="block space-y-1.5 text-sm font-medium">Name<Input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPick(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
