"use client";

import {
  WHATSAPP_DOCUMENT_MAX_BYTES,
  WHATSAPP_IMAGE_MAX_BYTES,
  WHATSAPP_SEND_DOCUMENT_TYPES,
  WHATSAPP_SEND_IMAGE_TYPES,
  type WhatsAppAccountDTO,
  type WhatsAppAttachment,
  type WhatsAppConversationDTO,
  type WhatsAppMessageDTO,
} from "@ashniva/shared";
import { ArrowLeft, Check, CheckCheck, Clock, Contact, FileText, MapPin, Megaphone, MessageCircle, Paperclip, RefreshCw, Search, Send, TriangleAlert, UserRound } from "lucide-react";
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
import { useLeadDetail, useWhatsAppAccounts, useWhatsAppConversations, useWhatsAppMessages, useWhatsAppSend, useWhatsAppTemplates } from "@/lib/lead-automation-queries";
import { cn } from "@/lib/utils";

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const who = (c: WhatsAppConversationDTO) => c.leadName?.trim() || c.profileName?.trim() || `+${c.waId}`;
const numberName = (a: WhatsAppAccountDTO) => a.label?.trim() || (a.displayPhone ? (a.displayPhone.startsWith("+") ? a.displayPhone : `+${a.displayPhone}`) : a.phoneNumberId) || "Number";
const fieldCls = "h-9 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/25";
const SEND_TYPES = [...WHATSAPP_SEND_IMAGE_TYPES, ...WHATSAPP_SEND_DOCUMENT_TYPES].join(",");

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
  const accounts = useWhatsAppAccounts(workspace.id);
  const connected = !!accounts.data?.length;
  const several = (accounts.data?.length ?? 0) > 1;
  const [search, setSearch] = useState("");
  const [number, setNumber] = useState("");
  const list = useWhatsAppConversations(workspace.id, { search: search.trim() || undefined, accountId: number || undefined }, connected);
  const forLead = useWhatsAppConversations(workspace.id, { leadId: leadId ?? undefined }, !!leadId && connected);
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
      {accounts.isError ? (
        <Card><ErrorState message="Couldn't load WhatsApp." onRetry={() => accounts.refetch()} /></Card>
      ) : !accounts.data ? (
        <Card><LoadingState variant="table" rows={4} /></Card>
      ) : !connected ? (
        <Card>
          <EmptyState icon={MessageCircle} title="WhatsApp isn't connected" description="Connect your WhatsApp Business number to see chats here, reply to leads and get leads from click-to-WhatsApp ads." />
          <div className="flex justify-center pb-6"><Button asChild><Link href={`/w/${workspace.id}/leads/routing`}>Connect WhatsApp</Link></Button></div>
        </Card>
      ) : (
        <div className="grid min-h-[560px] gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
          <Card className="gap-0 overflow-hidden py-0">
            <div className="space-y-2 border-b p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, number, message…" aria-label="Search chats" className="pl-9" />
              </div>
              {several && (
                <select aria-label="Number" className={cn(fieldCls, "w-full")} value={number} onChange={(e) => { setNumber(e.target.value); setPicked(null); }}>
                  <option value="">All numbers</option>
                  {accounts.data.map((a) => <option key={a.id} value={a.id!}>{numberName(a)}{a.isDefault ? " (default)" : ""}</option>)}
                </select>
              )}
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
                      {several && !number && <span className="col-span-2 truncate text-xs text-muted-foreground">On {c.accountLabel}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {selected ? (
            <Thread key={selected.id} conversation={selected} />
          ) : leadId && forLead.data && forLead.data.length === 0 ? (
            <StartChat leadId={leadId} accounts={accounts.data} />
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
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would call a returned value as the cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count]);

  const file = useRef<HTMLInputElement>(null);
  const reply = () =>
    send.reply.mutate({ conversationId: c.id, text }, { onSuccess: () => setText(""), onError: (err) => toast.error("Couldn't send", { description: errorMessage(err) }) });
  const attach = (f: File | undefined) => {
    if (!f) return;
    const isImage = (WHATSAPP_SEND_IMAGE_TYPES as readonly string[]).includes(f.type);
    if (!isImage && !(WHATSAPP_SEND_DOCUMENT_TYPES as readonly string[]).includes(f.type)) return void toast.error("Send a JPG or PNG image, or a PDF, Word, Excel, PowerPoint or text file.");
    if (f.size > (isImage ? WHATSAPP_IMAGE_MAX_BYTES : WHATSAPP_DOCUMENT_MAX_BYTES)) return void toast.error(isImage ? "Images can be up to 5 MB." : "Documents can be up to 25 MB.");
    // The text in the box goes as the caption.
    send.media.mutate(
      { conversationId: c.id, file: f, caption: text.slice(0, 1024) },
      { onSuccess: () => { setText(""); toast.success(isImage ? "Image sent" : "Document sent"); }, onError: (err) => toast.error("Couldn't send the file", { description: errorMessage(err) }) },
    );
  };

  return (
    <Card className="flex min-h-0 flex-col gap-0 overflow-hidden py-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="min-w-0">
          <div className="truncate font-bold">{who(c)}</div>
          <div className="text-[0.8125rem] text-muted-foreground">+{c.waId} · on {c.accountLabel}{c.ad?.headline ? ` · ad: ${c.ad.headline}` : ""}</div>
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
                {m.attachment && <Attachment a={m.attachment} url={m.mediaUrl} />}
                {showText(m) && <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text ?? `[${m.type}]`}</div>}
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
              <input ref={file} type="file" accept={SEND_TYPES} className="hidden" aria-label="Choose a file" onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} />
              <Button variant="ghost" size="icon" aria-label="Send an image or document (the text becomes its caption)" title="Image or document" disabled={send.media.isPending} onClick={() => file.current?.click()}><Paperclip /></Button>
              <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4096} placeholder="Write a reply…" aria-label="Reply"
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) reply(); }} />
              <Button onClick={reply} disabled={!text.trim() || send.reply.isPending} aria-label="Send"><Send /></Button>
            </div>
          ) : (
            <TemplateForm accountId={c.accountId} pending={send.reply.isPending} onSend={(t, done) => send.reply.mutate({ conversationId: c.id, ...t }, { onSuccess: done, onError: (err) => toast.error("Couldn't send", { description: errorMessage(err) }) })} />
          )}
        </div>
      )}
    </Card>
  );
}

type TemplateInput = { template: string; language: string; params: string[] };

/** Media shows its caption only; a location's or contact's text is what the card already shows. */
function showText(m: WhatsAppMessageDTO) {
  const a = m.attachment;
  if (!a) return true;
  if (a.kind === "location" || a.kind === "contacts") return false;
  if (a.kind === "media") return !!a.caption;
  return true;
}

/** What a message carries: media (streamed through the app from Meta), a location, contacts or a reply button. */
function Attachment({ a, url }: { a: WhatsAppAttachment; url: string | null }) {
  if (a.kind === "media" && url) {
    const type = a.mimeType?.split(";")[0] ?? "";
    if (type.startsWith("image/")) {
      return (
        <a href={url} target="_blank" rel="noopener noreferrer" className="mb-1 block">
          {/* eslint-disable-next-line @next/next/no-img-element -- streamed from the API, not optimisable */}
          <img src={url} alt={a.caption ?? "Photo"} loading="lazy" className="max-h-72 max-w-full rounded-lg object-contain" />
        </a>
      );
    }
    if (type.startsWith("audio/")) return <audio controls preload="none" src={url} className="mb-1 w-64 max-w-full" aria-label={a.voice ? "Voice message" : "Audio"} />;
    if (type.startsWith("video/")) return <video controls preload="none" src={url} className="mb-1 max-h-72 max-w-full rounded-lg" aria-label="Video" />;
    return (
      <a href={url} className="mb-1 flex items-center gap-2 rounded-lg border bg-card/70 px-3 py-2 text-[0.8125rem] font-semibold hover:bg-card">
        <FileText className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{a.filename ?? "Document"}</span>
        {a.size ? <span className="shrink-0 text-xs font-normal text-muted-foreground">{Math.max(1, Math.round(a.size / 1024))} KB</span> : null}
      </a>
    );
  }
  if (a.kind === "location") {
    const at = a.latitude != null && a.longitude != null ? `${a.latitude},${a.longitude}` : null;
    return (
      <div className="mb-1 flex items-start gap-2 text-[0.8125rem]">
        <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          <span className="block font-semibold">{a.name ?? "Location"}</span>
          {a.address && <span className="block text-muted-foreground">{a.address}</span>}
          {at && <a className="underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(at)}`} target="_blank" rel="noopener noreferrer">Open in Maps</a>}
        </span>
      </div>
    );
  }
  if (a.kind === "contacts") {
    return (
      <ul className="mb-1 space-y-1 text-[0.8125rem]">
        {a.contacts.map((p, i) => (
          <li key={i} className="flex items-start gap-2">
            <Contact className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span><span className="block font-semibold">{p.name ?? "Contact"}{p.org ? ` · ${p.org}` : ""}</span>{[...p.phones, ...p.emails].join(" · ")}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (a.kind === "interactive" || a.kind === "button") return <div className="mb-0.5 text-xs font-semibold text-muted-foreground">{a.kind === "button" ? "Tapped a button" : a.type === "list_reply" ? "Picked from a list" : "Tapped a reply button"}</div>;
  return null;
}

/** An approved template: picked from the number's templates (with a preview and a box per value), or typed by name. */
function TemplateForm({ accountId, onSend, pending }: { accountId: string | null; onSend: (t: TemplateInput, done: () => void) => void; pending: boolean }) {
  const { workspace } = useWorkspace();
  const templates = useWhatsAppTemplates(workspace.id, accountId);
  const list = templates.query.data?.templates ?? [];
  const [picked, setPicked] = useState("");
  const [template, setTemplate] = useState("");
  const [language, setLanguage] = useState("en");
  const [values, setValues] = useState<string[]>([]);
  const [params, setParams] = useState("");
  const chosen = list.find((t) => `${t.name}|${t.language}` === picked) ?? null;
  const preview = chosen?.body?.replace(/\{\{\s*(\d{1,2})\s*\}\}/g, (all, n: string) => values[Number(n) - 1]?.trim() || all);

  return (
    <div className="space-y-2">
      <p className="text-[0.8125rem] text-muted-foreground">More than 24 hours since their last message (or no message yet): WhatsApp allows only an approved template now.</p>
      {list.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Approved template" className={cn(fieldCls, "min-w-56 flex-1")} value={picked} onChange={(e) => { setPicked(e.target.value); setValues([]); }}>
            <option value="">Type a template name instead</option>
            {list.map((t) => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
          </select>
          <Button variant="ghost" size="icon-sm" aria-label="Load the templates again from WhatsApp" title="Load again" disabled={templates.refresh.isPending} onClick={() => templates.refresh.mutate(undefined, { onError: (err) => toast.error("Couldn't load templates", { description: errorMessage(err) }) })}><RefreshCw /></Button>
        </div>
      )}
      {chosen ? (
        <div className="space-y-2">
          <div className="rounded-lg border bg-sunken/50 px-3 py-2 text-[0.8125rem] whitespace-pre-wrap">
            {chosen.header && <div className="font-semibold">{chosen.header}</div>}
            {preview}
            {chosen.footer && <div className="mt-1 text-xs text-muted-foreground">{chosen.footer}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {Array.from({ length: chosen.params }, (_, i) => (
              <Input key={i} aria-label={`Value for {{${i + 1}}}`} placeholder={`{{${i + 1}}}`} className="w-40" value={values[i] ?? ""} onChange={(e) => setValues((v) => { const next = [...v]; next[i] = e.target.value; return next; })} />
            ))}
            <Button className="ml-auto" disabled={pending || values.filter((v) => v?.trim()).length < chosen.params} onClick={() => onSend({ template: chosen.name, language: chosen.language, params: values.slice(0, chosen.params).map((v) => v.trim()) }, () => setValues([]))}>
              <Send /> Send template
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-[1fr_100px_1fr_auto]">
          <Input aria-label="Template name" placeholder="Template name" value={template} onChange={(e) => setTemplate(e.target.value)} />
          <Input aria-label="Language" placeholder="en" value={language} onChange={(e) => setLanguage(e.target.value)} />
          <Input aria-label="Template values" placeholder="Values for {{1}}, {{2}}… (comma separated)" value={params} onChange={(e) => setParams(e.target.value)} />
          <Button disabled={!template.trim() || pending} onClick={() => onSend({ template: template.trim(), language: language.trim() || "en", params: params.split(",").map((p) => p.trim()).filter(Boolean) }, () => setParams(""))}>
            <Send /> Send template
          </Button>
        </div>
      )}
      {templates.query.data?.error && list.length === 0 && <p className="text-xs text-muted-foreground">Templates couldn&apos;t be listed: {templates.query.data.error}</p>}
    </div>
  );
}

/** A lead with no chat yet: the first message must be a template. */
function StartChat({ leadId, accounts }: { leadId: string; accounts: WhatsAppAccountDTO[] }) {
  const { workspace, can } = useWorkspace();
  const lead = useLeadDetail(workspace.id, leadId);
  const send = useWhatsAppSend(workspace.id);
  const [from, setFrom] = useState(accounts[0]?.id ?? "");
  return (
    <Card className="gap-3 p-5">
      <div className="font-bold">{lead.data ? `Start a chat with ${lead.data.name ?? lead.data.phone ?? "this lead"}` : "Start a chat"}</div>
      <p className="text-sm text-muted-foreground">{lead.data?.phone ? `To ${lead.data.phone}. ` : ""}A business can only open a WhatsApp chat with an approved template.</p>
      {accounts.length > 1 && (
        <label className="flex items-center gap-2 text-[0.8125rem]">
          From
          <select aria-label="Send from number" className={fieldCls} value={from} onChange={(e) => setFrom(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id!}>{numberName(a)}{a.isDefault ? " (default)" : ""}</option>)}
          </select>
        </label>
      )}
      {can("leads:manage") ? (
        <TemplateForm key={from} accountId={from || null} pending={send.toLead.isPending} onSend={(t, done) => send.toLead.mutate({ leadId, ...t, accountId: from || undefined }, { onSuccess: () => { toast.success("Template sent"); done(); }, onError: (err) => toast.error("Couldn't send", { description: errorMessage(err) }) })} />
      ) : (
        <p className="text-sm text-muted-foreground">You can read chats but not send.</p>
      )}
    </Card>
  );
}
