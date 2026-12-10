"use client";

import { CHANGE_KINDS, MAX_CHANGE_REASON, MAX_CHANGE_TITLE, changeKindLabel, type ChangeKind, type ChangeLogEntryDTO, type ChangeReasonSuggestionDTO } from "@ashniva/shared";
import { Bot, Eye, EyeOff, Pencil, Plus, ScrollText, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { NoAccess } from "@/components/settings/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { clientHealthApi, clientHealthKeys, useChangeLog, useInvalidate } from "@/lib/client-health-queries";
import { longDate } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * Change log: what the agency changed for this client, pulled from the audit log, approvals and automations.
 * The team can reword a title, add a reason (or ask AI for one grounded in the numbers) and hide entries;
 * the client sees the visible ones in the portal and in client updates.
 */
export default function ChangeLogPage() {
  const { workspace, can } = useWorkspace();
  const allowed = can("tasks:manage");
  const editable = can("campaigns:edit");
  const log = useChangeLog(workspace.id, allowed);
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState<ChangeLogEntryDTO | "new" | null>(null);

  const header = (
    <PageHeader
      title="What we changed"
      description="Changes made for this client, in plain words. Visible entries show in the client portal and in client updates as “What we changed”."
      actions={
        allowed &&
        editable && (
          <Button onClick={() => setEditing("new")}>
            <Plus /> Add a change
          </Button>
        )
      }
    />
  );
  if (!allowed) {
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what="the change log" />
      </div>
    );
  }

  const all = log.data ?? [];
  const hiddenCount = all.filter((e) => e.hidden).length;
  const shown = showHidden ? all : all.filter((e) => !e.hidden);
  const days = groupByDay(shown);

  return (
    <div className="space-y-6">
      {header}
      {log.isError ? (
        <ErrorState message={log.error.message} onRetry={() => log.refetch()} />
      ) : !log.data ? (
        <div role="status" aria-busy="true" aria-label="Loading" className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : (
        <SectionCard
          flush
          title="Last 90 days"
          description={`${all.length - hiddenCount} shown to the client${hiddenCount ? `, ${hiddenCount} hidden` : ""}.`}
          action={
            hiddenCount > 0 && (
              <label className="flex items-center gap-2 text-sm font-semibold">
                <Switch checked={showHidden} onCheckedChange={setShowHidden} aria-label="Show hidden changes" />
                Show hidden
              </label>
            )
          }
        >
          {days.length === 0 ? (
            <EmptyState icon={ScrollText} title="No changes yet" description="Budget changes, pauses, launches, new creatives and approvals show up here as they happen." />
          ) : (
            <div className="divide-y border-t">
              {days.map(([day, entries]) => (
                <section key={day} aria-label={longDate(day)} className="grid gap-x-6 px-5 py-4 sm:grid-cols-[120px_1fr]">
                  <h3 className="pb-2 text-sm font-bold text-muted-foreground sm:pb-0">{longDate(day)}</h3>
                  <ul className="space-y-3">
                    {entries.map((e) => (
                      <EntryRow key={e.id} entry={e} editable={editable} workspaceId={workspace.id} onEdit={() => setEditing(e)} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </SectionCard>
      )}
      {editing && <EntryDialog workspaceId={workspace.id} entry={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function groupByDay(entries: ChangeLogEntryDTO[]): [string, ChangeLogEntryDTO[]][] {
  const map = new Map<string, ChangeLogEntryDTO[]>();
  for (const e of entries) map.set(e.day, [...(map.get(e.day) ?? []), e]);
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}

function EntryRow({ entry: e, editable, workspaceId, onEdit }: { entry: ChangeLogEntryDTO; editable: boolean; workspaceId: string; onEdit: () => void }) {
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState(false);
  async function toggleHidden() {
    setBusy(true);
    try {
      await clientHealthApi.updateChange(workspaceId, e.id, { hidden: !e.hidden });
      await invalidate(clientHealthKeys.changes(workspaceId));
      toast.success(e.hidden ? "Shown to the client" : "Hidden from the client");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className={cn("flex items-start gap-3", e.hidden && "opacity-60")}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{changeKindLabel(e.kind)}</Badge>
          {e.via && (
            <Badge variant="info">
              <Bot /> {e.via}
            </Badge>
          )}
          {e.hidden && <Badge variant="outline">Hidden</Badge>}
        </div>
        <p className="font-semibold">{e.title}</p>
        {e.edited && <p className="text-xs text-muted-foreground">Was: {e.autoTitle}</p>}
        {e.reason ? (
          <p className="text-sm">
            <span className="text-muted-foreground">Why: </span>
            {e.reason}
            {e.reasonSource === "AI" && <span className="ml-1 text-xs text-muted-foreground">(AI suggestion)</span>}
          </p>
        ) : (
          editable && <p className="text-sm text-muted-foreground">No reason yet</p>
        )}
        {e.by && <p className="text-xs text-muted-foreground">By {e.by}</p>}
      </div>
      {editable && (
        <div className="flex shrink-0 gap-1">
          <Button size="icon-sm" variant="ghost" onClick={toggleHidden} disabled={busy} aria-label={e.hidden ? `Show “${e.title}” to the client` : `Hide “${e.title}” from the client`}>
            {e.hidden ? <Eye /> : <EyeOff />}
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={onEdit} aria-label={`Edit “${e.title}”`}>
            <Pencil />
          </Button>
        </div>
      )}
    </li>
  );
}

function EntryDialog({ workspaceId, entry, onClose }: { workspaceId: string; entry: ChangeLogEntryDTO | null; onClose: () => void }) {
  const invalidate = useInvalidate();
  const [title, setTitle] = useState(entry?.title ?? "");
  const [reason, setReason] = useState(entry?.reason ?? "");
  const [kind, setKind] = useState<ChangeKind>(entry?.kind ?? "other");
  const [day, setDay] = useState("");
  const [aiText, setAiText] = useState<string | null>(entry?.reasonSource === "AI" ? entry.reason : null);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "suggest" | "delete" | null>(null);

  async function suggest() {
    if (!entry) return;
    setBusy("suggest");
    try {
      const s = await api<ChangeReasonSuggestionDTO>(`/workspaces/${workspaceId}/change-log/${entry.id}/suggest-reason`, { method: "POST", body: {} });
      setReason(s.reason);
      setAiText(s.source === "AI" ? s.reason : null);
      setHint(s.source === "AI" ? "Written by AI from the campaign's numbers. Check it before saving." : `A plain template${s.fallbackReason ? ` (${s.fallbackReason})` : ""}. Edit it if you like.`);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    try {
      const r = reason.trim() || null;
      if (entry) {
        await clientHealthApi.updateChange(workspaceId, entry.id, { title: title.trim(), reason: r, reasonFromAi: r != null && r === aiText?.trim() });
      } else {
        await clientHealthApi.addChange(workspaceId, { title: title.trim(), reason: r, kind, ...(day ? { day } : {}) });
      }
      await invalidate(clientHealthKeys.changes(workspaceId));
      toast.success(entry ? "Change saved" : "Change added");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!entry) return;
    setBusy("delete");
    try {
      await clientHealthApi.deleteChange(workspaceId, entry.id);
      await invalidate(clientHealthKeys.changes(workspaceId));
      toast.success("Change deleted");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{entry ? "Edit change" : "Add a change"}</DialogTitle>
          <DialogDescription>{entry ? "Write it the way the client would say it. The original stays in the audit log." : "For changes made outside Ashniva, like a new landing page or a call with the client."}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <FormField id="cl-title" label="What changed" hint={entry?.edited || (entry && title !== entry.autoTitle) ? `Automatic title: ${entry.autoTitle}` : undefined}>
            <Input id="cl-title" value={title} maxLength={MAX_CHANGE_TITLE} onChange={(e) => setTitle(e.target.value)} />
          </FormField>
          {!entry && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="cl-kind" label="Type">
                <Select value={kind} onValueChange={(v) => setKind(v as ChangeKind)}>
                  <SelectTrigger id="cl-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANGE_KINDS.map((k) => (
                      <SelectItem key={k.key} value={k.key}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="cl-day" label="Day" hint="Today if empty">
                <Input id="cl-day" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
              </FormField>
            </div>
          )}
          <FormField
            id="cl-reason"
            label="Why"
            hint={hint ?? `${reason.length}/${MAX_CHANGE_REASON}`}
            action={
              entry && (
                <Button size="sm" variant="ghost" onClick={suggest} loading={busy === "suggest"} disabled={!!busy}>
                  <Sparkles /> Suggest with AI
                </Button>
              )
            }
          >
            <Textarea id="cl-reason" rows={3} value={reason} maxLength={MAX_CHANGE_REASON} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Cost per lead was rising, so we moved budget to the campaign doing best." />
          </FormField>
        </div>
        <DialogFooter className="gap-2">
          {entry?.source === "manual" && (
            <Button variant="ghost" className="mr-auto text-destructive" onClick={remove} loading={busy === "delete"} disabled={!!busy}>
              <Trash2 /> Delete
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={!!busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy === "save"} disabled={!!busy || title.trim().length < 3}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
