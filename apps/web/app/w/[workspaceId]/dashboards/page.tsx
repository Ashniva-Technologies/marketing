"use client";

import { planHasFeature, PRESET_TITLES, REPORT_PRESETS, type DashboardDoc, type DashboardSummaryDTO, type ReportPreset, type StudioSourceKey, type StudioWidget } from "@ashniva/shared";
import { Archive, CalendarClock, Copy, CopyPlus, ExternalLink, LayoutPanelTop, MoreHorizontal, Pencil, Plus, Share2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, Fragment } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { ScheduleDialog } from "@/components/studio/schedule-dialog";
import { ShareDialog } from "@/components/studio/share-dialog";
import { buildFromTemplate, newId, TEMPLATES, type Template } from "@/components/studio/templates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { timeAgo } from "@/lib/format";
import { useAgencyTemplates, useTemplateActions } from "@/lib/studio-extra-queries";
import { AiBuild } from "@/components/studio/ai-build";
import { ArchivedDashboards } from "@/components/studio/archived";
import { Datasets } from "@/components/studio/datasets";
import { useDashboardActions, useDashboards, useStudioCatalog } from "@/lib/studio-queries";

/** Foldered dashboards first, folder by folder; the order inside each stays newest first. */
const byFolder = <T extends { folder: string | null }>(list: T[]) => [...list].sort((a, b) => (a.folder ? 0 : 1) - (b.folder ? 0 : 1) || (a.folder ?? "").localeCompare(b.folder ?? ""));

export default function DashboardsPage() {
  const { workspace, org, can, me } = useWorkspace();
  const router = useRouter();
  const included = planHasFeature(org.plan, "dashboards");
  const list = useDashboards(workspace.id);
  const catalog = useStudioCatalog(workspace.id);
  const actions = useDashboardActions(workspace.id);
  const canEdit = can("dashboards:edit");
  const canShare = can("dashboards:share");
  const agency = useAgencyTemplates(workspace.id, canEdit && included);
  const tplActions = useTemplateActions(workspace.id);
  type Pick = { name: string; description: string | null; builtin: Template | null; agencyId: string | null };
  const asksNew = useSearchParams().get("new") === "1";
  const [pick, setPick] = useState<Pick | null>(() => (asksNew && canEdit ? { name: "New dashboard", description: TEMPLATES[0]!.description, builtin: TEMPLATES[0]!, agencyId: null } : null));
  const [preset, setPreset] = useState<ReportPreset>("30d");
  const [share, setShare] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<string | null>(null);
  const [copying, setCopying] = useState<DashboardSummaryDTO | null>(null);
  const otherWorkspaces = (me.orgs.find((o) => o.id === workspace.orgId)?.workspaces ?? []).filter((w) => w.id !== workspace.id);
  const [busy, setBusy] = useState(false);

  if (!included) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboards" description="Build your own dashboards from ad spend, leads and ROI, and share them with clients." />
        <Card><EmptyState icon={LayoutPanelTop} title="Custom dashboards are on the Growth plan" description="Drag charts, tables and numbers onto a page, publish it, and show it to your clients." action={<Button asChild><Link href={`/w/${workspace.id}/billing`}>See plans</Link></Button>} /></Card>
      </div>
    );
  }

  const available = new Set<StudioSourceKey>((catalog.data?.sources ?? []).filter((x) => x.available).map((x) => x.key));
  const start = (t: Template) => {
    setPick({ name: t.key === "blank" ? "New dashboard" : t.name, description: t.description, builtin: t, agencyId: null });
    setPreset("30d");
  };
  const startAgency = (t: { id: string; name: string; description: string | null }) => {
    setPick({ name: t.name, description: t.description, builtin: null, agencyId: t.id });
    setPreset("30d");
  };
  /** Widgets that need a source this workspace doesn't have yet are left out, and the dialog says so before creating. */
  const skippedBuiltin = pick?.builtin ? buildFromTemplate(pick.builtin, available).skipped : 0;

  const create = async () => {
    if (!pick || !pick.name.trim()) return;
    setBusy(true);
    try {
      let doc: DashboardDoc;
      let skipped = 0;
      if (pick.builtin) {
        const built = buildFromTemplate(pick.builtin, available);
        skipped = built.skipped;
        doc = { schemaVersion: 1, theme: { palette: "brand", surface: "cards", density: "comfortable", showLogo: true }, controls: { date: { preset, compare: "previous_period" }, items: [{ id: "platform", kind: "platform", label: "Platform", default: [] }] }, calcs: [], groupings: [], params: [], pages: built.pages } as DashboardDoc;
      } else {
        const t = await tplActions.open(pick.agencyId!);
        const fresh = structuredClone(t.doc!);
        fresh.pages = fresh.pages.map((p) => ({
          ...p,
          widgets: p.widgets
            .filter((w) => {
              const ok = !("query" in w) || !w.query || available.has(w.query.source);
              if (!ok) skipped++;
              return ok;
            })
            .map((w) => ({ ...w, id: newId() }) as StudioWidget),
        }));
        fresh.controls = { ...fresh.controls, date: { ...fresh.controls.date, preset } };
        doc = fresh;
      }
      const created = await actions.create.mutateAsync({ name: pick.name.trim(), templateKey: pick.builtin?.key ?? "agency" });
      await actions.saveDraft(created.id, doc, 1);
      if (skipped) toast.info(`${skipped} widget${skipped === 1 ? "" : "s"} left out: that data isn't set up in this workspace yet.`);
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
          <AiBuild ws={workspace.id} />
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

      {canEdit && (agency.data?.length ?? 0) > 0 && (
        <section aria-label="Your templates" className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your templates</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {agency.data!.map((t) => (
              <div key={t.id} className="group relative rounded-xl border bg-card p-4 transition hover:border-primary/40">
                <button onClick={() => startAgency(t)} className="block w-full text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  <p className="text-sm font-bold">{t.name}</p>
                  <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground">{t.description ?? "Saved by your team."}</p>
                </button>
                <Button variant="ghost" size="icon" className="absolute right-1 top-1 size-7 opacity-0 focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Delete template ${t.name}`} onClick={() => { if (window.confirm(`Delete the template "${t.name}"? Dashboards made from it are not affected.`)) tplActions.remove.mutate(t.id, { onSuccess: () => toast.success("Template deleted"), onError: (e) => toast.error(e.message) }); }}><Trash2 className="size-4" /></Button>
              </div>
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
            {byFolder(list.data).map((d, i, all) => (
              <Fragment key={d.id}>
              {d.folder && d.folder !== all[i - 1]?.folder && <li className="bg-muted/40 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{d.folder}</li>}
              {!d.folder && all[i - 1]?.folder && <li className="bg-muted/40 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">No folder</li>}
              <li className="flex items-center gap-3 px-4 py-3">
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
                      <DropdownMenuItem onSelect={() => router.push(`/w/${workspace.id}/dashboards/${d.id}`)}><ExternalLink /> Open</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => router.push(`/w/${workspace.id}/dashboards/${d.id}/edit`)}><Pencil /> Edit</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => actions.duplicate.mutate({ id: d.id }, { onSuccess: () => toast.success("Copied"), onError: (e) => toast.error(e.message) })}><Copy /> Duplicate</DropdownMenuItem>
                      {otherWorkspaces.length > 0 && <DropdownMenuItem onSelect={() => setCopying(d)}><CopyPlus /> Copy to workspace…</DropdownMenuItem>}
                      {canShare && (
                        <>
                          <DropdownMenuItem disabled={d.publishedVersion == null} onSelect={() => setShare(d.id)}><Share2 /> Share…</DropdownMenuItem>
                          <DropdownMenuItem disabled={d.publishedVersion == null} onSelect={() => setSchedule(d.id)}><CalendarClock /> Schedule…</DropdownMenuItem>
                        </>
                      )}
                      <DropdownMenuItem onSelect={() => actions.archive.mutate(d.id, { onSuccess: () => toast.success("Archived. You can restore it for 30 days."), onError: (e) => toast.error(e.message) })}><Archive /> Archive</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
              </Fragment>
            ))}
          </ul>
        </Card>
      )}

      {canEdit && <Datasets ws={workspace.id} />}
      {canEdit && <ArchivedDashboards ws={workspace.id} />}

      <Dialog open={!!pick} onOpenChange={(o) => !o && !busy && setPick(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pick?.builtin?.key === "blank" ? "New dashboard" : (pick?.name ?? "New dashboard")}</DialogTitle>
            <DialogDescription>{pick?.description}</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="space-y-4">
            <label className="block space-y-1.5 text-sm font-medium">Name<Input autoFocus value={pick?.name ?? ""} maxLength={80} onChange={(e) => setPick((p) => (p ? { ...p, name: e.target.value } : p))} /></label>
            <label className="block space-y-1.5 text-sm font-medium">Date range
              <select value={preset} onChange={(e) => setPreset(e.target.value as ReportPreset)} className="h-9 w-full rounded-lg border bg-card px-2.5 text-sm">
                {REPORT_PRESETS.map((r) => <option key={r} value={r}>{PRESET_TITLES[r]}</option>)}
              </select>
            </label>
            {skippedBuiltin > 0 && <p role="note" className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">{skippedBuiltin} widget{skippedBuiltin === 1 ? "" : "s"} will be left out: that data isn&apos;t set up in this workspace yet (for example, no ad account is connected or no site has the tracking code).</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPick(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy || !pick?.name.trim()}>{busy ? "Creating…" : "Create"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!copying} onOpenChange={(o) => !o && setCopying(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Copy to workspace</DialogTitle>
            <DialogDescription>Makes a draft copy of &ldquo;{copying?.name}&rdquo; in the workspace you pick. The numbers come from that workspace&apos;s own data.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-64 divide-y overflow-auto">
            {otherWorkspaces.map((w) => (
              <li key={w.id}>
                <button
                  className="flex w-full items-center justify-between py-2.5 text-left text-sm font-medium hover:text-primary"
                  disabled={actions.duplicate.isPending}
                  onClick={() => copying && actions.duplicate.mutate({ id: copying.id, targetWorkspaceId: w.id }, { onSuccess: () => { toast.success(`Copied to ${w.name}`); setCopying(null); }, onError: (e) => toast.error(e.message) })}
                >
                  {w.name}<CopyPlus className="size-4 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      {share && <ShareDialog key={share} ws={workspace.id} dashboardId={share} open onOpenChange={(o) => !o && setShare(null)} />}
      {schedule && <ScheduleDialog key={schedule} ws={workspace.id} dashboardId={schedule} open onOpenChange={(o) => !o && setSchedule(null)} />}
    </div>
  );
}
