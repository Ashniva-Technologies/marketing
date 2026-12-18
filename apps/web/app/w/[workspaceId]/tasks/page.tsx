"use client";

import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  type CampaignListResponse,
  type CreativeDTO,
  type DraftDTO,
  type TaskAssigneeDTO,
  type TaskDTO,
  type TaskDetailDTO,
  type TaskPriority,
  type TaskStatus,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { CalendarClock, Eye, Inbox, ListTodo, Lock, MessageSquare, Paperclip, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { dateTime, initials, longDate, shortDate } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { cn } from "@/lib/utils";

const PRIORITY_VARIANT: Record<TaskPriority, "secondary" | "outline" | "warning" | "destructive"> = { LOW: "secondary", NORMAL: "outline", HIGH: "warning", URGENT: "destructive" };
const FILTERS = [
  { key: "all", label: "Everything" },
  { key: "me", label: "Assigned to me" },
  { key: "requests", label: "Client requests" },
] as const;

const selectCls = "h-10 w-full rounded-lg border bg-card px-3 text-sm";
/** <input type=date> value for an ISO time, and back (end of that day, local time). */
const toDateInput = (iso: string | null) => (iso ? format(new Date(iso), "yyyy-MM-dd") : "");
const fromDateInput = (v: string) => (v ? new Date(`${v}T23:59:00`).toISOString() : null);

export default function TasksPage() {
  return (
    <Suspense>
      <Tasks />
    </Suspense>
  );
}

function Tasks() {
  const { workspace, org, can } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [scope, setScope] = useState<"workspace" | "mine">("workspace");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [creating, setCreating] = useState(false);
  const qc = useQueryClient();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<TaskStatus | null>(null);
  const openId = params.get("task");
  const setOpen = (id: string | null) => router.replace(id ? `${pathname}?task=${id}` : pathname, { scroll: false });

  const board = useQuery({
    queryKey: ["tasks", workspace.id, scope, filter],
    queryFn: () =>
      scope === "mine"
        ? api<TaskDTO[]>(`/orgs/${org.id}/tasks`, { query: { scope: "mine", status: "all" } })
        : api<TaskDTO[]>(`/workspaces/${workspace.id}/tasks`, { query: { assignee: filter === "me" ? "me" : undefined, requests: filter === "requests" ? "1" : undefined } }),
    enabled: can("tasks:manage"),
  });

  /** Moves a card to another column straight away, and puts it back if the server says no. */
  async function move(id: string, status: TaskStatus) {
    const key = ["tasks", workspace.id, scope, filter];
    const before = qc.getQueryData<TaskDTO[]>(key);
    const task = before?.find((t) => t.id === id);
    if (!task || task.status === status) return;
    qc.setQueryData<TaskDTO[]>(key, before?.map((t) => (t.id === id ? { ...t, status } : t)));
    try {
      await api(`/workspaces/${task.workspaceId}/tasks/${id}`, { method: "PATCH", body: { status } });
    } catch (err) {
      qc.setQueryData(key, before);
      toastError(err);
    } finally {
      void qc.invalidateQueries({ queryKey: ["tasks"] });
    }
  }

  if (!can("tasks:manage")) return <EmptyState icon={Lock} title="Tasks are for your agency team" description="Ask an owner or admin for access." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasks"
        description="Your team's work for this client: their requests from the portal, changes they asked for, and your own to-dos."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New task
          </Button>
        }
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
          <TabsList>
            <TabsTrigger value="workspace">{workspace.name}</TabsTrigger>
            <TabsTrigger value="mine">My tasks (all clients)</TabsTrigger>
          </TabsList>
        </Tabs>
        {scope === "workspace" && (
          <div role="group" aria-label="Show" className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={cn("h-8 rounded-md px-3 text-[0.8125rem] font-semibold", filter === f.key ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground")}>
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {board.isError ? (
        <ErrorState message="Couldn't load tasks." onRetry={() => void board.refetch()} />
      ) : !board.data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {TASK_STATUSES.map((s) => (
            <Skeleton key={s.key} className="h-64 rounded-xl" />
          ))}
        </div>
      ) : board.data.length === 0 ? (
        <EmptyState icon={ListTodo} title="No tasks here" description="Client requests from the portal land here, and so do changes a client asks for on an approval." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {TASK_STATUSES.map((s) => {
            const items = board.data.filter((t) => t.status === s.key);
            return (
              <section
                key={s.key}
                aria-label={s.label}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  setOverStatus(s.key);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverStatus((cur) => (cur === s.key ? null : cur));
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain") || dragId;
                  setDragId(null);
                  setOverStatus(null);
                  if (id) void move(id, s.key);
                }}
                className={cn("flex min-w-0 flex-col gap-2 rounded-2xl bg-sunken p-2.5 transition-shadow", overStatus === s.key && dragId && "ring-2 ring-primary/50")}
              >
                <h2 className="flex items-center justify-between px-1.5 pt-1 text-sm font-bold">
                  {s.label}
                  <span className="text-xs font-semibold text-muted-foreground">{items.length}</span>
                </h2>
                {items.map((t) => (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", t.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragId(t.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverStatus(null);
                    }}
                    className={cn(dragId === t.id && "opacity-50")}
                  >
                    <TaskCard task={t} showWorkspace={scope === "mine"} onOpen={() => (t.workspaceId === workspace.id ? setOpen(t.id) : router.push(`/w/${t.workspaceId}/tasks?task=${t.id}`))} />
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {creating && <TaskDialog onClose={() => setCreating(false)} onCreated={(id) => setOpen(id)} />}
      <Sheet open={!!openId} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">{openId && <TaskDetail id={openId} onDeleted={() => setOpen(null)} />}</SheetContent>
      </Sheet>
    </div>
  );
}

function TaskCard({ task: t, onOpen, showWorkspace }: { task: TaskDTO; onOpen: () => void; showWorkspace: boolean }) {
  return (
    <button type="button" onClick={onOpen} className="surface-card lift w-full space-y-2 p-3 text-left">
      <div className="flex items-start justify-between gap-2">
        <span className="line-clamp-2 text-sm font-semibold">{t.title}</span>
        {t.assignee && (
          <Avatar className="size-6 shrink-0" title={t.assignee.name}>
            <AvatarFallback className="text-[10px]">{initials(t.assignee.name)}</AvatarFallback>
          </Avatar>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {showWorkspace && t.workspaceName && <Badge variant="secondary">{t.workspaceName}</Badge>}
        {t.priority !== "NORMAL" && <Badge variant={PRIORITY_VARIANT[t.priority]}>{t.priority.toLowerCase()}</Badge>}
        {t.requestedBy && (
          <Badge variant="info">
            <Inbox /> Request
          </Badge>
        )}
        {t.clientVisible && <Eye className="size-3.5" aria-label="Client can see it" />}
        {t.dueAt && (
          <span className={cn("inline-flex items-center gap-1", t.overdue && "font-semibold text-destructive")}>
            <CalendarClock className="size-3.5" /> {shortDate(t.dueAt)}
          </span>
        )}
        {t.comments > 0 && (
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="size-3.5" /> {t.comments}
          </span>
        )}
        {t.attachments.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <Paperclip className="size-3.5" /> {t.attachments.length}
          </span>
        )}
      </div>
    </button>
  );
}

function useAssignees() {
  const { workspace } = useWorkspace();
  return useQuery({ queryKey: ["task-assignees", workspace.id], queryFn: () => api<TaskAssigneeDTO[]>(`/workspaces/${workspace.id}/tasks/assignees`) });
}

/** Campaigns, creatives and drafts of this workspace, for linking. */
function useLinkables(enabled: boolean) {
  const { workspace } = useWorkspace();
  const to = format(new Date(), "yyyy-MM-dd");
  const from = format(subDays(new Date(), 29), "yyyy-MM-dd");
  const campaigns = useQuery({ queryKey: ["task-link-campaigns", workspace.id], queryFn: () => api<CampaignListResponse>(`/workspaces/${workspace.id}/campaigns`, { query: { from, to } }), enabled });
  const creatives = useQuery({ queryKey: ["task-link-creatives", workspace.id], queryFn: () => api<CreativeDTO[]>(`/workspaces/${workspace.id}/creatives`), enabled });
  const drafts = useQuery({ queryKey: ["task-link-drafts", workspace.id], queryFn: () => api<DraftDTO[]>(`/workspaces/${workspace.id}/drafts`), enabled });
  return {
    campaigns: campaigns.data?.campaigns.map((c) => ({ id: c.id, label: c.name })) ?? [],
    creatives: creatives.data?.map((c) => ({ id: c.id, label: c.name })) ?? [],
    drafts: drafts.data?.map((d) => ({ id: d.id, label: d.name })) ?? [],
  };
}

interface TaskForm {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  due: string;
  assigneeId: string;
  clientVisible: boolean;
  campaignId: string;
  creativeId: string;
  draftId: string;
}

function TaskFields({ form, set }: { form: TaskForm; set: (patch: Partial<TaskForm>) => void }) {
  const assignees = useAssignees();
  const links = useLinkables(true);
  const linkSelect = (key: "campaignId" | "creativeId" | "draftId", label: string, list: { id: string; label: string }[]) => (
    <FormField id={`t-${key}`} label={label}>
      <select id={`t-${key}`} className={selectCls} value={form[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">None</option>
        {list.map((i) => (
          <option key={i.id} value={i.id}>
            {i.label}
          </option>
        ))}
      </select>
    </FormField>
  );
  return (
    <div className="space-y-4">
      <FormField id="t-title" label="Title">
        <Input id="t-title" value={form.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
      </FormField>
      <FormField id="t-desc" label="Details">
        <Textarea id="t-desc" rows={3} value={form.description} maxLength={5000} onChange={(e) => set({ description: e.target.value })} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="t-status" label="Status">
          <select id="t-status" className={selectCls} value={form.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>
            {TASK_STATUSES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField id="t-priority" label="Priority">
          <select id="t-priority" className={selectCls} value={form.priority} onChange={(e) => set({ priority: e.target.value as TaskPriority })}>
            {TASK_PRIORITIES.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField id="t-assignee" label="Assignee">
          <select id="t-assignee" className={selectCls} value={form.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })}>
            <option value="">Nobody yet</option>
            {(assignees.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </FormField>
        <FormField id="t-due" label="Due date">
          <Input id="t-due" type="date" value={form.due} onChange={(e) => set({ due: e.target.value })} />
        </FormField>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
        <Label htmlFor="t-visible" className="text-sm">
          <span className="font-semibold">Client can see it</span>
          <span className="block text-xs font-normal text-muted-foreground">Shown with its status in their portal. Internal comments stay hidden.</span>
        </Label>
        <Switch id="t-visible" checked={form.clientVisible} onCheckedChange={(v) => set({ clientVisible: v })} />
      </div>
      <details className="rounded-xl border p-3">
        <summary className="cursor-pointer text-sm font-semibold">Linked items</summary>
        <div className="mt-3 grid gap-3">
          {linkSelect("campaignId", "Campaign", links.campaigns)}
          {linkSelect("creativeId", "Creative", links.creatives)}
          {linkSelect("draftId", "Campaign draft", links.drafts)}
        </div>
      </details>
    </div>
  );
}

const formBody = (f: TaskForm) => ({
  title: f.title.trim(),
  description: f.description.trim() || null,
  status: f.status,
  priority: f.priority,
  dueAt: fromDateInput(f.due),
  assigneeId: f.assigneeId || null,
  clientVisible: f.clientVisible,
  campaignId: f.campaignId || null,
  creativeId: f.creativeId || null,
  draftId: f.draftId || null,
});

function TaskDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { workspace } = useWorkspace();
  const qc = useQueryClient();
  const [form, setForm] = useState<TaskForm>({ title: "", description: "", status: "TODO", priority: "NORMAL", due: "", assigneeId: "", clientVisible: false, campaignId: "", creativeId: "", draftId: "" });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const t = await api<TaskDTO>(`/workspaces/${workspace.id}/tasks`, { method: "POST", body: formBody(form) });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      onClose();
      onCreated(t.id);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New task</DialogTitle>
          <DialogDescription>For {workspace.name}.</DialogDescription>
        </DialogHeader>
        <TaskFields form={form} set={(p) => setForm((f) => ({ ...f, ...p }))} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={!form.title.trim()}>
            Create task
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TaskDetail({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const { workspace, can } = useWorkspace();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["task", workspace.id, id], queryFn: () => api<TaskDetailDTO>(`/workspaces/${workspace.id}/tasks/${id}`) });
  const [form, setForm] = useState<TaskForm | null>(null);
  const [comment, setComment] = useState("");
  const [toClient, setToClient] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = q.data;
  const current: TaskForm | null =
    form ??
    (t
      ? {
          title: t.title,
          description: t.description ?? "",
          status: t.status,
          priority: t.priority,
          due: toDateInput(t.dueAt),
          assigneeId: t.assignee?.id ?? "",
          clientVisible: t.clientVisible,
          campaignId: t.links.find((l) => l.kind === "campaign")?.id ?? "",
          creativeId: t.links.find((l) => l.kind === "creative")?.id ?? "",
          draftId: t.links.find((l) => l.kind === "draft")?.id ?? "",
        }
      : null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["task", workspace.id, id] });
    void qc.invalidateQueries({ queryKey: ["tasks"] });
  };
  async function run(fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      await fn();
      if (done) toast.success(done);
      refresh();
      return true;
    } catch (err) {
      toastError(err);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (q.isError) return <ErrorState message="Couldn't load this task." onRetry={() => void q.refetch()} />;
  if (!t || !current) return <Skeleton className="m-5 h-64 rounded-xl" />;
  return (
    <div className="space-y-5 p-5">
      <SheetHeader className="p-0">
        <SheetTitle className="pr-8">{t.title}</SheetTitle>
        <SheetDescription>
          {TASK_STATUS_LABEL[t.status]}
          {t.requestedBy ? ` · requested by ${t.requestedBy} (client)` : t.createdBy ? ` · created by ${t.createdBy}` : ""} · {longDate(t.createdAt)}
        </SheetDescription>
      </SheetHeader>
      {t.attachments.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-sm font-bold">Files from the client</h3>
          <ul className="space-y-1">
            {t.attachments.map((f) => (
              <li key={f.id}>
                <a className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline" href={`/api/workspaces/${workspace.id}/tasks/${t.id}/attachments/${f.id}`} target="_blank" rel="noopener noreferrer">
                  <Paperclip className="size-3.5" /> {f.name} <span className="text-xs text-muted-foreground">({Math.ceil(f.size / 1024)} KB)</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {t.links.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {t.links.map((l) =>
            l.href ? (
              <Badge key={`${l.kind}-${l.id}`} variant="outline" asChild>
                <Link href={l.href}>
                  {l.kind}: {l.label}
                </Link>
              </Badge>
            ) : null,
          )}
        </div>
      )}
      <TaskFields form={current} set={(p) => setForm({ ...current, ...p })} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={!form || !current.title.trim()} loading={busy} onClick={() => void run(() => api(`/workspaces/${workspace.id}/tasks/${t.id}`, { method: "PATCH", body: formBody(current) }), "Saved").then((ok) => ok && setForm(null))}>
          Save changes
        </Button>
        {(!t.requestedBy || can("approvals:override")) && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(() => api(`/workspaces/${workspace.id}/tasks/${t.id}`, { method: "DELETE" }), "Task deleted").then((ok) => {
                if (ok) onDeleted();
              })
            }
          >
            <Trash2 /> Delete
          </Button>
        )}
      </div>
      <section className="space-y-3 border-t pt-4">
        <h3 className="text-sm font-bold">Comments</h3>
        {t.thread.length === 0 ? (
          <p className="text-sm text-muted-foreground">No comments yet.</p>
        ) : (
          <ol className="space-y-2">
            {t.thread.map((c) => (
              <li key={c.id} className={cn("rounded-xl border p-3", c.internal ? "bg-sunken" : "bg-card")}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold">{c.authorName}</span>
                  <span className="text-muted-foreground">{dateTime(c.createdAt)}</span>
                  {c.fromClient ? <Badge variant="info">Client</Badge> : c.internal ? <Badge variant="secondary">Internal</Badge> : <Badge variant="outline">Visible to client</Badge>}
                </div>
                <p className="mt-1 text-sm break-words whitespace-pre-wrap">{c.body}</p>
              </li>
            ))}
          </ol>
        )}
        <Textarea aria-label="Comment" rows={2} value={comment} maxLength={4000} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment…" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          {t.clientVisible ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={toClient} onCheckedChange={(v) => setToClient(v === true)} /> Visible to the client
            </label>
          ) : (
            <span className="text-xs text-muted-foreground">Internal: the client can&apos;t see this task.</span>
          )}
          <Button
            size="sm"
            disabled={busy || !comment.trim()}
            onClick={() =>
              void run(() => api(`/workspaces/${workspace.id}/tasks/${t.id}/comments`, { method: "POST", body: { body: comment.trim(), internal: !(t.clientVisible && toClient) } })).then((ok) => {
                if (ok) setComment("");
              })
            }
          >
            Comment
          </Button>
        </div>
      </section>
    </div>
  );
}
