"use client";

import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  TASK_PRIORITIES,
  TASK_STATUS_LABEL,
  type ApiErrorBody,
  type PortalTaskDTO,
  type TaskPriority,
  type TaskStatus,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, ChevronDown, FileX, Inbox, MessageSquare, Paperclip, Plus, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/states";
import { FormField } from "@/components/form-field";
import { PortalFrame } from "@/components/portal/portal-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api";
import { dateTime, longDate, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { portalApi } from "@/lib/portal-api";
import { cn } from "@/lib/utils";

const STATUS_VARIANT: Record<TaskStatus, "secondary" | "info" | "warning" | "success"> = { TODO: "secondary", IN_PROGRESS: "info", WAITING_CLIENT: "warning", DONE: "success" };
const CLIENT_STATUS_LABEL: Record<TaskStatus, string> = { ...TASK_STATUS_LABEL, TODO: "Received", WAITING_CLIENT: "Waiting on you" };

/** Multipart POST to the portal API (one refresh on an expired session). */
async function portalUpload<T>(path: string, form: FormData): Promise<T> {
  const send = () => fetch(`/api/portal${path}`, { method: "POST", body: form, credentials: "include" });
  let res = await send();
  if (res.status === 401 && (await fetch("/api/portal/auth/refresh", { method: "POST", credentials: "include" })).ok) res = await send();
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? "UNKNOWN", err?.message ?? "Something went wrong. Please try again.", err?.details);
  }
  return data as T;
}

export default function PortalRequestsPage() {
  return (
    <Suspense>
      <PortalFrame>{(ws) => <Requests key={ws.id} workspaceId={ws.id} name={ws.name} />}</PortalFrame>
    </Suspense>
  );
}

function Requests({ workspaceId, name }: { workspaceId: string; name: string }) {
  const params = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(params.get("task"));
  const list = useQuery({ queryKey: ["portal", workspaceId, "tasks"], queryFn: () => portalApi<PortalTaskDTO[]>(`/w/${workspaceId}/tasks`) });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[0.8125rem] font-semibold text-muted-foreground">{name}</p>
          <h1 className="type-page-title">Requests</h1>
          <p className="text-sm text-muted-foreground">Ask your agency for anything (a new campaign, a new offer, pausing an ad) and follow what they&apos;re working on for you.</p>
        </div>
        {!creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus /> New request
          </Button>
        )}
      </div>
      {creating && <NewRequest workspaceId={workspaceId} onDone={(id) => {
            setCreating(false);
            if (id) setOpenId(id);
          }} />}
      {list.isError ? (
        <EmptyState icon={FileX} title="Couldn't load requests" description="Try again in a moment." />
      ) : !list.data ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : list.data.length === 0 ? (
        !creating && <EmptyState icon={Inbox} title="No requests yet" description="Raise one and your agency gets it right away." />
      ) : (
        <ul className="space-y-2">
          {list.data.map((t) => (
            <li key={t.id}>
              <TaskRow workspaceId={workspaceId} task={t} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)} />
            </li>
          ))}
        </ul>
      )}
      <EmailChoice workspaceId={workspaceId} />
    </div>
  );
}

function NewRequest({ workspaceId, onDone }: { workspaceId: string; onDone: (id?: string) => void }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("NORMAL");
  const [due, setDue] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);

  function addFiles(list: FileList) {
    const next = [...files];
    for (const f of Array.from(list)) {
      if (!(ATTACHMENT_TYPES as readonly string[]).includes(f.type)) {
        toast.error(`${f.name}: attach images, PDF, TXT or CSV files.`);
        continue;
      }
      if (f.size > MAX_ATTACHMENT_BYTES) {
        toast.error(`${f.name} is larger than ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`);
        continue;
      }
      if (next.length >= MAX_ATTACHMENTS) {
        toast.error(`Attach up to ${MAX_ATTACHMENTS} files.`);
        break;
      }
      next.push(f);
    }
    setFiles(next);
  }

  async function submit() {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("title", title.trim());
      form.set("description", description.trim());
      form.set("priority", priority);
      if (due) form.set("dueAt", due);
      for (const f of files) form.append("files", f);
      const t = await portalUpload<PortalTaskDTO>(`/w/${workspaceId}/requests`, form);
      toast.success("Request sent. Your agency has been told.");
      void qc.invalidateQueries({ queryKey: ["portal", workspaceId] });
      onDone(t.id);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="surface-card space-y-4 p-4 sm:p-5" aria-label="New request">
      <FormField id="rq-title" label="What do you need?">
        <Input id="rq-title" value={title} maxLength={200} placeholder="e.g. Diwali campaign, change the offer, pause the summer ads" onChange={(e) => setTitle(e.target.value)} autoFocus />
      </FormField>
      <FormField id="rq-desc" label="Details">
        <Textarea id="rq-desc" rows={4} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} placeholder="Offer, dates, budget, anything your agency should know." />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="rq-priority" label="Priority">
          <select id="rq-priority" className="h-10 w-full rounded-lg border bg-card px-3 text-sm" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
            {TASK_PRIORITIES.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField id="rq-due" label="Needed by (optional)">
          <Input id="rq-due" type="date" value={due} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDue(e.target.value)} />
        </FormField>
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={files.length >= MAX_ATTACHMENTS}>
            <Paperclip /> Attach files
          </Button>
          <span className="text-xs text-muted-foreground">Images, PDF, TXT or CSV · up to {MAX_ATTACHMENTS} files, {MAX_ATTACHMENT_BYTES / 1024 / 1024} MB each</span>
        </div>
        <input
          ref={fileRef}
          type="file"
          hidden
          multiple
          accept={ATTACHMENT_TYPES.join(",")}
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`}>
                <Badge variant="outline">
                  {f.name}
                  <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}>
                    <X className="size-3" />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex gap-2">
        <Button onClick={submit} loading={busy} disabled={!title.trim()}>
          Send request
        </Button>
        <Button variant="ghost" onClick={() => onDone()}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function TaskRow({ workspaceId, task: t, open, onToggle }: { workspaceId: string; task: PortalTaskDTO; open: boolean; onToggle: () => void }) {
  return (
    <div className="surface-card overflow-hidden">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-3 p-3 text-left sm:p-4">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{t.title}</div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>{t.isRequest ? `Requested by ${t.requestedBy ?? "you"}` : "From your agency"}</span>
            <span>· {timeAgo(t.createdAt)}</span>
            {t.dueAt && (
              <span className="inline-flex items-center gap-1">
                · <CalendarClock className="size-3" /> {longDate(t.dueAt)}
              </span>
            )}
            {t.attachments.length > 0 && (
              <span className="inline-flex items-center gap-1">
                · <Paperclip className="size-3" /> {t.attachments.length}
              </span>
            )}
          </div>
        </div>
        <Badge variant={STATUS_VARIANT[t.status]} dot>
          {CLIENT_STATUS_LABEL[t.status]}
        </Badge>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <TaskThread workspaceId={workspaceId} id={t.id} />}
    </div>
  );
}

function TaskThread({ workspaceId, id }: { workspaceId: string; id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["portal", workspaceId, "task", id], queryFn: () => portalApi<PortalTaskDTO>(`/w/${workspaceId}/tasks/${id}`) });
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const t = q.data;
  if (!t) return <Skeleton className="m-4 h-20" />;
  return (
    <div className="space-y-3 border-t bg-sunken/50 p-3 sm:p-4">
      {t.description && <p className="text-sm whitespace-pre-wrap">{t.description}</p>}
      {t.attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {t.attachments.map((f) => (
            <li key={f.id}>
              <a className="inline-flex items-center gap-1 text-sm text-primary hover:underline" href={`/api/portal/w/${workspaceId}/tasks/${t.id}/attachments/${f.id}`} target="_blank" rel="noopener noreferrer">
                <Paperclip className="size-3.5" /> {f.name}
              </a>
            </li>
          ))}
        </ul>
      )}
      {t.comments.length > 0 && (
        <ol className="space-y-2">
          {t.comments.map((c) => (
            <li key={c.id} className={cn("rounded-xl border p-3", c.fromClient ? "bg-card" : "bg-primary-soft/40")}>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">{c.authorName}</span>
                <span className="text-muted-foreground">{dateTime(c.createdAt)}</span>
              </div>
              <p className="mt-1 text-sm break-words whitespace-pre-wrap">{c.body}</p>
            </li>
          ))}
        </ol>
      )}
      <div className="space-y-2">
        <Textarea aria-label="Reply" rows={2} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} placeholder="Reply to your agency…" />
        <Button
          size="sm"
          disabled={busy || !body.trim()}
          onClick={async () => {
            setBusy(true);
            try {
              await portalApi(`/w/${workspaceId}/tasks/${t.id}/comments`, { method: "POST", body: { body: body.trim() } });
              setBody("");
              void qc.invalidateQueries({ queryKey: ["portal", workspaceId] });
            } catch (err) {
              toastError(err);
            } finally {
              setBusy(false);
            }
          }}
        >
          <MessageSquare /> Reply
        </Button>
      </div>
    </div>
  );
}

/** The client's own choice of emails about approvals and requests. */
function EmailChoice({ workspaceId }: { workspaceId: string }) {
  const q = useQuery({ queryKey: ["portal", workspaceId, "notifications"], queryFn: () => portalApi<{ clientWork: boolean }>(`/w/${workspaceId}/notifications`) });
  const [choice, setValue] = useState<boolean | null>(null);
  const value = choice ?? q.data?.clientWork ?? null;
  if (value === null) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
      <Label htmlFor="pref-email" className="text-sm">
        <span className="font-semibold">Email me</span>
        <span className="block text-xs font-normal text-muted-foreground">When something needs my approval, or a request gets a reply or is done.</span>
      </Label>
      <Switch
        id="pref-email"
        checked={value}
        onCheckedChange={async (v) => {
          setValue(v);
          try {
            await portalApi(`/w/${workspaceId}/notifications`, { method: "PUT", body: { clientWork: v } });
          } catch (err) {
            setValue(!v);
            toastError(err);
          }
        }}
      />
    </div>
  );
}
