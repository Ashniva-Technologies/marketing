"use client";

import {
  SUPPORT_FILE_TYPES,
  SUPPORT_KIND_LABELS,
  SUPPORT_KINDS,
  SUPPORT_LIMITS,
  SUPPORT_PRIORITIES,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_PROGRESS_LABELS,
  SUPPORT_STATUS_LABELS,
  type SupportProgress,
  type SupportTicketDTO,
} from "@ashniva/shared";
import { ArrowLeft, CheckCircle2, Circle, FileText, LifeBuoy, Loader2, Paperclip, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { FormField } from "@/components/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { dateTime, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { useMe } from "@/lib/queries";
import { useRaiseSupportTicket, useSupportConfig, useSupportTicket, useSupportTickets } from "@/lib/support-queries";
import { cn } from "@/lib/utils";

const PROGRESS_BADGE: Record<SupportProgress, "warning" | "info" | "success" | "secondary"> = {
  PENDING: "warning",
  IN_PROGRESS: "info",
  SOLVED: "success",
  CLOSED: "secondary",
  REMOVED: "secondary",
};

const newRequestId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Top-bar "Support" button, on every signed-in screen: opens a panel to raise a ticket (with pictures) and to
 * follow the tickets you already raised — pending, in progress or solved. Tickets are handled in Ashniva Desk.
 */
export function SupportButton({ orgId }: { orgId?: string }) {
  const [open, setOpen] = useState(false);
  const me = useMe();
  const config = useSupportConfig();
  const org = orgId ?? me.data?.orgs[0]?.id;
  if (!org) return null;
  return (
    <>
      <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground hover:text-foreground" onClick={() => setOpen(true)} aria-label="Support: raise a ticket or see your tickets">
        <LifeBuoy />
        <span className="hidden md:inline">Support</span>
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-[min(32rem,100vw)] data-[side=right]:sm:max-w-[32rem]">
          <SheetHeader className="border-b px-5 py-4">
            <SheetTitle>Support</SheetTitle>
            <SheetDescription>Something not working, or need a hand? Tell the team and follow it here.</SheetDescription>
          </SheetHeader>
          {open &&
            (config.data?.enabled === false ? (
              <p className="m-5 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{config.data.unavailableReason}</p>
            ) : (
              <SupportPanel orgId={org} />
            ))}
        </SheetContent>
      </Sheet>
    </>
  );
}

function SupportPanel({ orgId }: { orgId: string }) {
  const [tab, setTab] = useState("new");
  const [openId, setOpenId] = useState<string | null>(null);
  const tickets = useSupportTickets(true);
  const count = tickets.data?.length ?? 0;

  return (
    <Tabs value={tab} onValueChange={(v) => { setTab(v); setOpenId(null); }} className="min-h-0 flex-1 gap-0">
      <TabsList className="mx-5 mt-3 w-fit">
        <TabsTrigger value="new">New ticket</TabsTrigger>
        <TabsTrigger value="mine">My tickets{count > 0 ? ` (${count})` : ""}</TabsTrigger>
      </TabsList>
      <TabsContent value="new" className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <NewTicketForm orgId={orgId} onRaised={(t) => { setOpenId(t.id); setTab("mine"); }} />
      </TabsContent>
      <TabsContent value="mine" className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {openId ? <TicketDetail id={openId} onBack={() => setOpenId(null)} /> : <TicketList query={tickets} onOpen={setOpenId} onNew={() => setTab("new")} />}
      </TabsContent>
    </Tabs>
  );
}

function NewTicketForm({ orgId, onRaised }: { orgId: string; onRaised: (t: SupportTicketDTO) => void }) {
  const pathname = usePathname();
  const raise = useRaiseSupportTicket();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState("SUPPORT");
  const [priority, setPriority] = useState("MEDIUM");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // One id per form: a double click or a retry after a slow reply comes back as the same ticket.
  const requestId = useRef(newRequestId());
  const picker = useRef<HTMLInputElement>(null);

  function addFiles(list: File[]) {
    const next = [...files];
    let problem: string | null = null;
    for (const f of list) {
      if (!(SUPPORT_FILE_TYPES as readonly string[]).includes(f.type)) problem = `"${f.name}" is not a picture, PDF or text file.`;
      else if (next.length >= SUPPORT_LIMITS.files) problem = `You can attach up to ${SUPPORT_LIMITS.files} files.`;
      else if (next.reduce((n, x) => n + x.size, f.size) > SUPPORT_LIMITS.totalBytes) problem = "The files together must be under 8 MB.";
      else next.push(f);
    }
    setError(problem);
    setFiles(next);
  }

  // A screenshot copied to the clipboard can be pasted straight into the description.
  function onPaste(e: React.ClipboardEvent) {
    const pics = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (pics.length) {
      e.preventDefault();
      addFiles(pics.map((f, i) => (f.name && f.name !== "image.png" ? f : new File([f], `screenshot-${Date.now()}-${i}.png`, { type: f.type }))));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length < SUPPORT_LIMITS.titleMin) return setError("Give your ticket a short title.");
    if (description.trim().length < SUPPORT_LIMITS.descriptionMin) return setError("Tell us what happened.");
    setError(null);
    setSending(true);
    try {
      const ticket = await raise({ title, description, kind, priority, orgId, requestId: requestId.current, files, context: `${pathname}${document.title ? ` · ${document.title}` : ""}`.slice(0, SUPPORT_LIMITS.contextMax) });
      requestId.current = newRequestId();
      setTitle("");
      setDescription("");
      setFiles([]);
      onRaised(ticket);
    } catch (err) {
      toastError(err);
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <FormField id="support-kind" label="What is this about?">
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger id="support-kind" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{SUPPORT_KINDS.map((k) => <SelectItem key={k} value={k}>{SUPPORT_KIND_LABELS[k]}</SelectItem>)}</SelectContent>
        </Select>
      </FormField>
      <FormField id="support-title" label="Title">
        <Input id="support-title" value={title} maxLength={SUPPORT_LIMITS.titleMax} placeholder="e.g. Report is not downloading" onChange={(e) => setTitle(e.target.value)} />
      </FormField>
      <FormField id="support-description" label="What happened?" hint="Steps to see it, what you expected, and what you saw. You can paste a screenshot here.">
        <Textarea id="support-description" rows={6} value={description} maxLength={SUPPORT_LIMITS.descriptionMax} onPaste={onPaste} onChange={(e) => setDescription(e.target.value)} />
      </FormField>
      <FormField id="support-priority" label="How urgent is it?">
        <Select value={priority} onValueChange={setPriority}>
          <SelectTrigger id="support-priority" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{SUPPORT_PRIORITIES.map((p) => <SelectItem key={p} value={p}>{SUPPORT_PRIORITY_LABELS[p]}</SelectItem>)}</SelectContent>
        </Select>
      </FormField>
      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold">Pictures or files <span className="font-normal text-muted-foreground">(optional)</span></span>
          <Button type="button" variant="outline" size="sm" onClick={() => picker.current?.click()} disabled={files.length >= SUPPORT_LIMITS.files}>
            <Paperclip /> Attach
          </Button>
        </div>
        <input ref={picker} type="file" multiple hidden accept={SUPPORT_FILE_TYPES.join(",")} onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
        {files.length > 0 && (
          <ul className="grid gap-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-3 rounded-lg border bg-card p-2">
                <FilePreview file={f} />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{f.name}</span><span className="text-xs text-muted-foreground">{kb(f.size)}</span></span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X /></Button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">Up to {SUPPORT_LIMITS.files} files, 8 MB together. Pictures, PDF or text.</p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={sending}>{sending ? <><Loader2 className="animate-spin" /> Sending…</> : "Send to support"}</Button>
    </form>
  );
}

function FilePreview({ file }: { file: File }) {
  // The preview address is made when the picture appears and given back when it goes, so nothing leaks.
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      let made: string | null = null;
      try {
        made = URL.createObjectURL(file);
        img.src = made;
      } catch {
        /* no preview: the file name is still shown */
      }
      return () => {
        if (made) URL.revokeObjectURL(made);
      };
    },
    [file],
  );
  // eslint-disable-next-line @next/next/no-img-element
  if (file.type.startsWith("image/")) return <img ref={show} alt="" className="size-10 shrink-0 rounded-md border object-cover" />;
  return <span className="grid size-10 shrink-0 place-items-center rounded-md border bg-muted text-muted-foreground"><FileText className="size-4" /></span>;
}

function TicketList({ query, onOpen, onNew }: { query: ReturnType<typeof useSupportTickets>; onOpen: (id: string) => void; onNew: () => void }) {
  if (query.isPending) return <p className="text-sm text-muted-foreground" role="status">Loading your tickets…</p>;
  if (query.isError) return <p role="alert" className="text-sm text-destructive">{query.error.message} <button className="underline" onClick={() => query.refetch()}>Try again</button></p>;
  if (query.data.length === 0) {
    return (
      <div className="grid justify-items-center gap-3 rounded-xl border border-dashed p-8 text-center">
        <LifeBuoy className="size-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">You have not raised any ticket yet.</p>
        <Button size="sm" onClick={onNew}>Raise a ticket</Button>
      </div>
    );
  }
  return (
    <ul className="grid gap-2">
      {query.data.map((t) => (
        <li key={t.id}>
          <button type="button" onClick={() => onOpen(t.id)} className="grid w-full gap-1.5 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none">
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0 text-sm font-semibold">{t.title}</span>
              <Badge variant={PROGRESS_BADGE[t.progress]}>{SUPPORT_PROGRESS_LABELS[t.progress]}</Badge>
            </span>
            <span className="text-xs text-muted-foreground">{t.key} · {SUPPORT_STATUS_LABELS[t.status] ?? t.status} · {timeAgo(t.createdAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const STEPS: SupportProgress[] = ["PENDING", "IN_PROGRESS", "SOLVED"];

function TicketDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useSupportTicket(id);
  return (
    <div className="grid gap-4">
      <Button variant="ghost" size="sm" className="w-fit -ml-2 gap-1.5 text-muted-foreground" onClick={onBack}><ArrowLeft /> All tickets</Button>
      {q.isPending && <p className="text-sm text-muted-foreground" role="status">Loading…</p>}
      {q.isError && <p role="alert" className="text-sm text-destructive">{q.error.message}</p>}
      {q.data && (
        <>
          <div className="grid gap-1">
            <h3 className="text-base font-bold">{q.data.title}</h3>
            <p className="text-xs text-muted-foreground">{q.data.key} · raised {dateTime(q.data.createdAt)}</p>
          </div>
          <Progress progress={q.data.progress} status={q.data.status} />
          {!q.data.live && <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs">We could not reach the support desk just now, so this is the last status we saw. It will refresh by itself.</p>}
          {q.data.progress === "REMOVED" ? (
            <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">The support team removed this ticket, so there will be no more updates. If you still need help, raise a new one.</p>
          ) : (
            <section className="grid gap-2">
              <h4 className="text-[13px] font-semibold">Replies from the team</h4>
              {q.data.updates.length === 0 ? (
                <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">No reply yet. We will update this page as soon as the team writes back.</p>
              ) : (
                <ol className="grid gap-2">
                  {q.data.updates.map((u, i) => (
                    <li key={i} className="rounded-xl bg-muted/60 p-3">
                      <p className="text-sm whitespace-pre-wrap">{u.body}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{dateTime(u.at)}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Progress({ progress, status }: { progress: SupportProgress; status: string }) {
  if (progress === "CLOSED" || progress === "REMOVED") return <Badge variant="secondary" className="w-fit">{SUPPORT_STATUS_LABELS[status] ?? "Closed"}</Badge>;
  const at = STEPS.indexOf(progress);
  return (
    <div className="grid gap-2">
      <ol className="flex items-center gap-2" aria-label="Ticket progress">
        {STEPS.map((s, i) => (
          <li key={s} className={cn("flex flex-1 items-center gap-1.5 text-xs font-semibold", i <= at ? "text-foreground" : "text-muted-foreground")} aria-current={i === at ? "step" : undefined}>
            {i < at || progress === "SOLVED" ? <CheckCircle2 className="size-4 text-success" /> : <Circle className={cn("size-4", i === at && "text-info")} />}
            {SUPPORT_PROGRESS_LABELS[s]}
          </li>
        ))}
      </ol>
      <p className="text-sm">Now: <strong>{SUPPORT_STATUS_LABELS[status] ?? status}</strong></p>
    </div>
  );
}
