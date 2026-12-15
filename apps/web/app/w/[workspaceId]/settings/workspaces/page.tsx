"use client";

import type { ArchivedWorkspaceDTO, WorkspaceDTO, WorkspaceInput } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Check, Loader2, MoreHorizontal, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { WorkspaceForm } from "@/components/settings/workspace-form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api, errorMessage } from "@/lib/api";
import { initials, longDate } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { useWorkspaceLimit } from "@/lib/plan-limits";
import { useArchivedWorkspaces } from "@/lib/queries";

export default function WorkspacesPage() {
  return (
    <Suspense>
      <Workspaces />
    </Suspense>
  );
}

function Workspaces() {
  const { org, workspace: current, can } = useWorkspace();
  const queryClient = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const canManage = can("workspaces:manage");

  const limit = useWorkspaceLimit();
  // ?new=1 (from the workspace switcher) opens the create dialog, even when this page is already open.
  const [opened, setOpened] = useState(false);
  const creating = opened || (params.get("new") === "1" && canManage && !limit.atLimit);
  function setCreating(next: boolean) {
    setOpened(next);
    if (!next && params.get("new")) router.replace(`/w/${current.id}/settings/workspaces`);
  }
  const [editing, setEditing] = useState<WorkspaceDTO | null>(null);
  const [archiving, setArchiving] = useState<WorkspaceDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const archived = useArchivedWorkspaces(org.id, canManage);
  const [restoring, setRestoring] = useState<string | null>(null);

  async function restore(w: ArchivedWorkspaceDTO) {
    setRestoring(w.id);
    try {
      await api(`/orgs/${org.id}/workspaces/${w.id}/restore`, { method: "POST" });
      await queryClient.invalidateQueries();
      toast.success(`“${w.name}” restored`, {
        description: "Reassign its ad accounts and turn its rules and report schedules back on when you're ready.",
        action: { label: "Open", onClick: () => router.push(`/w/${w.id}/overview`) },
      });
    } catch (err) {
      toastError(err);
    } finally {
      setRestoring(null);
    }
  }

  async function create(values: WorkspaceInput) {
    const ws = await api<WorkspaceDTO>(`/orgs/${org.id}/workspaces`, { method: "POST", body: values });
    await queryClient.invalidateQueries({ queryKey: ["me"] });
    setCreating(false);
    toast.success(`Workspace “${ws.name}” created`, {
      action: { label: "Open", onClick: () => router.push(`/w/${ws.id}/overview`) },
    });
  }

  async function update(values: WorkspaceInput) {
    if (!editing) return;
    await api(`/orgs/${org.id}/workspaces/${editing.id}`, { method: "PATCH", body: values });
    await queryClient.invalidateQueries();
    setEditing(null);
    toast.success("Workspace updated");
  }

  async function archive() {
    if (!archiving) return;
    setBusy(true);
    try {
      await api(`/orgs/${org.id}/workspaces/${archiving.id}`, { method: "DELETE" });
      toast.success(`“${archiving.name}” archived`);
      const next = org.workspaces.find((w) => w.id !== archiving.id);
      setArchiving(null);
      if (archiving.id === current.id && next) router.replace(`/w/${next.id}/settings/workspaces`);
      await queryClient.invalidateQueries();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="gap-0 py-0">
        <CardHeader className="border-b pt-5 pb-4">
          <CardTitle>Workspaces</CardTitle>
          <CardDescription>One workspace per brand or client. Each has its own ad accounts, dashboards and access list.</CardDescription>
          {canManage && (
            <CardAction className="flex flex-wrap items-center justify-end gap-2">
              {limit.atLimit && (
                limit.canUpgrade ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/w/${current.id}/settings/billing`}>Upgrade plan</Link>
                  </Button>
                ) : null
              )}
              <Button size="sm" disabled={limit.atLimit} title={limit.atLimit ? `Your ${limit.planName} plan includes ${limit.limit} ${limit.limit === 1 ? "workspace" : "workspaces"}.` : undefined} onClick={() => setCreating(true)}>
                <Plus /> New workspace
              </Button>
            </CardAction>
          )}
        </CardHeader>
        {limit.atLimit && (
          <p className="border-b bg-warning-soft px-5 py-2.5 text-[0.8125rem] sm:px-6" role="status">
            Your {limit.planName} plan includes {limit.limit} {limit.limit === 1 ? "workspace" : "workspaces"}, and you are using {limit.used}.{" "}
            {limit.canUpgrade ? "Upgrade your plan to add more." : "Ask the organization owner to upgrade the plan to add more."}
          </p>
        )}
        <ul className="stagger divide-y">
          {org.workspaces.map((w) => (
            <li key={w.id} className="flex items-center gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-[color-mix(in_oklch,var(--primary-soft)_35%,var(--card))] sm:px-6">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sky-soft text-xs font-bold text-sky-ink">
                {initials(w.name)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <Link href={`/w/${w.id}/overview`} className="truncate font-semibold underline-offset-4 hover:underline">
                    {w.name}
                  </Link>
                  {w.id === current.id && (
                    <Badge variant="default" className="gap-1">
                      <Check className="size-3" /> Current
                    </Badge>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  {w.adAccountCount} ad {w.adAccountCount === 1 ? "account" : "accounts"} · {w.currency} · created{" "}
                  {longDate(w.createdAt.slice(0, 10))}
                </div>
              </div>
              {canManage && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Workspace actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setEditing(w)}>
                      <Pencil /> Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" disabled={org.workspaces.length <= 1} onSelect={() => setArchiving(w)}>
                      <Archive /> Archive
                      {org.workspaces.length <= 1 && <span className="ml-1 text-xs text-muted-foreground">(your only workspace)</span>}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          ))}
        </ul>

        <Dialog open={creating} onOpenChange={setCreating}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>New workspace</DialogTitle>
              <DialogDescription>Create a separate space for a brand or client.</DialogDescription>
            </DialogHeader>
            <WorkspaceForm submitLabel="Create workspace" onSubmit={create} onCancel={() => setCreating(false)} />
          </DialogContent>
        </Dialog>

        <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Edit workspace</DialogTitle>
              <DialogDescription>Update the name and reporting settings.</DialogDescription>
            </DialogHeader>
            {editing && (
              <WorkspaceForm
                defaultValues={{ name: editing.name, currency: editing.currency as "INR", timezone: editing.timezone }}
                submitLabel="Save changes"
                onSubmit={update}
                onCancel={() => setEditing(null)}
              />
            )}
          </DialogContent>
        </Dialog>

        <AlertDialog open={!!archiving} onOpenChange={(o) => !o && setArchiving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Archive “{archiving?.name}”?</AlertDialogTitle>
              <AlertDialogDescription>
                Its ad accounts become unassigned so you can move them to another workspace. Its automation rules are paused, scheduled
                reports stop and shared report links stop working. Campaign history is kept.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={busy}
                onClick={(e) => {
                  e.preventDefault();
                  void archive().catch((err) => toast.error(errorMessage(err)));
                }}
              >
                {busy && <Loader2 className="animate-spin" />}
                Archive
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Card>

      {canManage && archived.data && archived.data.length > 0 && (
        <Card className="gap-0 py-0">
          <CardHeader className="border-b pt-5 pb-4">
            <CardTitle>Archived workspaces</CardTitle>
            <CardDescription>
              Restored workspaces come back with their history. Rules stay paused and report schedules off until you turn them on.
            </CardDescription>
          </CardHeader>
          <ul className="divide-y">
            {archived.data.map((w) => (
              <li key={w.id} className="flex items-center gap-3 px-5 py-3.5 sm:px-6">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-input bg-sunken text-xs font-bold text-muted-foreground">
                  {initials(w.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-muted-foreground">{w.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {w.currency} · archived {longDate(w.archivedAt.slice(0, 10))}
                  </div>
                </div>
                <Button variant="outline" size="sm" loading={restoring === w.id} disabled={restoring !== null} onClick={() => void restore(w)}>
                  {restoring !== w.id && <ArchiveRestore />}
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
