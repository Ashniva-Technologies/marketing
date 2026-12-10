"use client";

import type { WhatsAppConversationDTO, WhatsAppMessageDTO } from "@ashniva/shared";
import { ArrowLeft, Check, CheckCheck, Clock, Megaphone, MessageCircle, Search, Send, TriangleAlert, UserRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api";
import { useLeadDetail, useWhatsAppAccount, useWhatsAppConversations, useWhatsAppMessages, useWhatsAppSend } from "@/lib/lead-automation-queries";
import { cn } from "@/lib/utils";

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const who = (c: WhatsAppConversationDTO) => c.leadName?.trim() || c.profileName?.trim() || `+${c.waId}`;

export default function WhatsAppInboxPage() {
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}

function Inbox() {
  const { workspace } = useWorkspace();
  const params = useSearchParams();
  const leadId = params.get("lead");
  const account = useWhatsAppAccount(workspace.id);
  const [search, setSearch] = useState("");
  const list = useWhatsAppConversations(workspace.id, { search: search.trim() || undefined }, !!account.data?.connected);
  const forLead = useWhatsAppConversations(workspace.id, { leadId: leadId ?? undefined }, !!leadId && !!account.data?.connected);
  const [picked, setPicked] = useState<string | null>(null);
  const selectedId = picked ?? forLead.data?.[0]?.id ?? (leadId ? null : (list.data?.[0]?.id ?? null));
  const selected = list.data?.find((c) => c.id === selectedId) ?? forLead.data?.find((c) => c.id === selectedId) ?? null;

  return (
    <div className="space-y-5">
      <PageHeader title="WhatsApp inbox" description="Chats with leads and people who tapped a click-to-WhatsApp ad. Free replies within 24 hours of their last message; an approved template after that.">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 w-fit text-muted-foreground hover:text-foreground">
          <Link href={`/w/${workspace.id}/leads`}><ArrowLeft /> Leads</Link>
        </Button>
      </PageHeader>
      {account.isError ? (
        <Card><ErrorState message="Couldn't load WhatsApp." onRetry={() => account.refetch()} /></Card>
      ) : !account.data ? (
        <Card><LoadingState variant="table" rows={4} /></Card>
      ) : !account.data.connected ? (
        <Card>
          <EmptyState icon={MessageCircle} title="WhatsApp isn't connected" description="Connect your WhatsApp Business number to see chats here, reply to leads and get leads from click-to-WhatsApp ads." />
          <div className="flex justify-center pb-6"><Button asChild><Link href={`/w/${workspace.id}/leads/routing`}>Connect WhatsApp</Link></Button></div>
        </Card>
      ) : (
        <div className="grid min-h-[560px] gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
          <Card className="gap-0 overflow-hidden py-0">
            <div className="relative border-b p-3">
              <Search className="pointer-events-none absolute top-1/2 left-6 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, number, message…" aria-label="Search chats" className="pl-9" />
            </div>
            {list.isError ? (
              <ErrorState message="Couldn't load chats." onRetry={() => list.refetch()} />
            ) : !list.data ? (
              <LoadingState variant="table" rows={5} />
            ) : list.data.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">{search ? "No chats match." : "No chats yet. They show up when someone messages your number."}</p>
            ) : (
              <ul className="max-h-[620px] divide-y overflow-y-auto" aria-label="Chats">
                {list.data.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setPicked(c.id)} aria-current={c.id === selectedId}
                      className={cn("grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-4 py-3 text-left transition-colors hover:bg-sunken/60", c.id === selectedId && "bg-primary-soft/60")}>
                      <span className="truncate font-semibold">{who(c)}</span>
                      <span className="text-xs text-muted-foreground">{time(c.lastMessageAt)}</span>
                      <span className="truncate text-[0.8125rem] text-muted-foreground">{c.lastMessageText ?? "—"}</span>
                      <span className="flex justify-end">{c.unread > 0 && <Badge variant="solid" className="h-5 px-1.5">{c.unread}</Badge>}</span>
                      {c.ad && <span className="col-span-2 flex items-center gap-1 truncate text-xs text-violet"><Megaphone className="size-3" aria-hidden />{c.ad.campaignName ?? c.ad.headline ?? "From an ad"}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {selected ? (
            <Thread key={selected.id} conversation={selected} />
          ) : leadId && forLead.data && forLead.data.length === 0 ? (
            <StartChat leadId={leadId} />
          ) : (
            <Card className="flex items-center justify-center"><p className="text-sm text-muted-foreground">Pick a chat.</p></Card>
          )}
        </div>
      )}
    </div>
  );
}

function StatusIcon({ m }: { m: WhatsAppMessageDTO }) {
  if (m.status === "failed") return <TriangleAlert className="size-3.5 text-destructive" aria-label="Failed" />;
  if (m.status === "read") return <CheckCheck className="size-3.5 text-info" aria-label="Read" />;
  if (m.status === "delivered") return <CheckCheck className="size-3.5" aria-label="Delivered" />;
  if (m.status === "sent") return <Check className="size-3.5" aria-label="Sent" />;
  return <Clock className="size-3.5" aria-label={m.status} />;
}

function Thread({ conversation: c }: { conversation: WhatsAppConversationDTO }) {
  const { workspace, can } = useWorkspace();
  const messages = useWhatsAppMessages(workspace.id, c.id);
  const send = useWhatsAppSend(workspace.id);
  const canReply = can("leads:manage");
  // The server only sends the time while the window is open (and refuses a free reply after it closes).
  const open = !!c.windowOpenUntil;
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const count = messages.data?.length ?? 0;
  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [count]);

  const reply = () =>
    send.reply.mutate({ conversationId: c.id, text }, { onSuccess: () => setText(""), onError: (err) => toast.error("Couldn't send", { description: errorMessage(err) }) });

  return (
    <Card className="flex min-h-0 flex-col gap-0 overflow-hidden py-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="min-w-0">
          <div className="truncate font-bold">{who(c)}</div>
          <div className="text-[0.8125rem] text-muted-foreground">+{c.waId}{c.ad?.headline ? ` · ad: ${c.ad.headline}` : ""}</div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={open ? "success" : "secondary"} dot>{open ? `Free reply until ${time(c.windowOpenUntil!)}` : "Template only"}</Badge>
          {c.leadId && <Button asChild size="sm" variant="outline"><Link href={`/w/${workspace.id}/leads?platform=META&lead=${c.leadId}`}><UserRound /> Lead</Link></Button>}
        </div>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto bg-sunken/40 px-5 py-4" style={{ maxHeight: 520 }}>
        {messages.isError ? (
          <ErrorState message="Couldn't load messages." onRetry={() => messages.refetch()} />
        ) : !messages.data ? (
          <LoadingState variant="table" rows={3} />
        ) : (
          messages.data.map((m) => (
            <div key={m.id} className={cn("flex", m.direction === "out" ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[78%] rounded-2xl px-3.5 py-2 text-sm shadow-soft-1", m.direction === "out" ? "rounded-br-md bg-primary-soft text-foreground" : "rounded-bl-md bg-card")}>
                {m.templateName && <div className="mb-0.5 text-xs font-semibold text-muted-foreground">Template · {m.templateName}{m.auto ? " · instant reply" : ""}</div>}
                <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text ?? `[${m.type}]`}</div>
                <div className="mt-1 flex items-center justify-end gap-1 text-[0.6875rem] text-muted-foreground">
                  {m.sentBy && <span>{m.sentBy} ·</span>}
                  {time(m.createdAt)}
                  {m.direction === "out" && <StatusIcon m={m} />}
                </div>
                {m.error && <div className="mt-1 text-xs text-destructive">{m.error}</div>}
              </div>
            </div>
          ))
        )}
        <div ref={end} />
      </div>
      {canReply && (
        <div className="border-t p-3">
          {open ? (
            <div className="flex items-end gap-2">
              <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4096} placeholder="Write a reply…" aria-label="Reply"
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) reply(); }} />
              <Button onClick={reply} disabled={!text.trim() || send.reply.isPending} aria-label="Send"><Send /></Button>
            </div>
          ) : (
            <TemplateForm pending={send.reply.isPending} onSend={(t, done) => send.reply.mutate({ conversationId: c.id, ...t }, { onSuccess: done, onError: (err) => toast.error("Couldn't send", { description: errorMessage(err) }) })} />
          )}
        </div>
      )}
    </Card>
  );
}

type TemplateInput = { template: string; language: string; params: string[] };

function TemplateForm({ onSend, pending }: { onSend: (t: TemplateInput, done: () => void) => void; pending: boolean }) {
  const [template, setTemplate] = useState("");
  const [language, setLanguage] = useState("en");
  const [params, setParams] = useState("");
  return (
    <div className="space-y-2">
      <p className="text-[0.8125rem] text-muted-foreground">More than 24 hours since their last message: WhatsApp allows only an approved template now.</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_100px_1fr_auto]">
        <Input aria-label="Template name" placeholder="Template name" value={template} onChange={(e) => setTemplate(e.target.value)} />
        <Input aria-label="Language" placeholder="en" value={language} onChange={(e) => setLanguage(e.target.value)} />
        <Input aria-label="Template values" placeholder="Values for {{1}}, {{2}}… (comma separated)" value={params} onChange={(e) => setParams(e.target.value)} />
        <Button disabled={!template.trim() || pending} onClick={() => onSend({ template: template.trim(), language: language.trim() || "en", params: params.split(",").map((p) => p.trim()).filter(Boolean) }, () => setParams(""))}>
          <Send /> Send template
        </Button>
      </div>
    </div>
  );
}

/** A lead with no chat yet: the first message must be a template. */
function StartChat({ leadId }: { leadId: string }) {
  const { workspace, can } = useWorkspace();
  const lead = useLeadDetail(workspace.id, leadId);
  const send = useWhatsAppSend(workspace.id);
  return (
    <Card className="gap-3 p-5">
      <div className="font-bold">{lead.data ? `Start a chat with ${lead.data.name ?? lead.data.phone ?? "this lead"}` : "Start a chat"}</div>
      <p className="text-sm text-muted-foreground">{lead.data?.phone ? `To ${lead.data.phone}. ` : ""}A business can only open a WhatsApp chat with an approved template.</p>
      {can("leads:manage") ? (
        <TemplateForm pending={send.toLead.isPending} onSend={(t, done) => send.toLead.mutate({ leadId, ...t }, { onSuccess: () => { toast.success("Template sent"); done(); }, onError: (err) => toast.error("Couldn't send", { description: errorMessage(err) }) })} />
      ) : (
        <p className="text-sm text-muted-foreground">You can read chats but not send.</p>
      )}
    </Card>
  );
}
