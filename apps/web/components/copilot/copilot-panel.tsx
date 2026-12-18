"use client";

import {
  COPILOT_EXAMPLES,
  COPILOT_MESSAGE_MAX,
  type CopilotActionDTO,
  type CopilotAskResponse,
  type CopilotConversationDetailDTO,
  type CopilotConversationDTO,
  type CopilotMessageDTO,
  type CopilotStatusDTO,
} from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Check, Clock, History, Loader2, MessageSquarePlus, Sparkles, ThumbsDown, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { qk2 } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { CopilotChart } from "./copilot-chart";

const keys = {
  status: (ws: string) => ["copilot-status", ws] as const,
  list: (ws: string) => ["copilot-conversations", ws] as const,
};

/** Top-bar button that opens the AI copilot: questions about this workspace's numbers, answered from its own data. */
export function CopilotButton() {
  const { workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const status = useQuery({
    queryKey: keys.status(workspace.id),
    queryFn: () => api<CopilotStatusDTO>(`/workspaces/${workspace.id}/copilot/status`),
    staleTime: 60_000,
    retry: false,
  });
  if (!status.data) return null;
  return (
    <>
      <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground hover:text-foreground" onClick={() => setOpen(true)} aria-label="Ask the AI copilot">
        <Sparkles className="text-lilac-ink" />
        <span className="hidden md:inline">Ask AI</span>
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-[min(34rem,100vw)] data-[side=right]:sm:max-w-[34rem]">
          {open && <CopilotChat status={status.data} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function CopilotChat({ status }: { status: CopilotStatusDTO }) {
  const { workspace } = useWorkspace();
  const ws = workspace.id;
  const queryClient = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CopilotMessageDTO[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const history = useQuery({
    queryKey: keys.list(ws),
    queryFn: () => api<CopilotConversationDTO[]>(`/workspaces/${ws}/copilot/conversations`),
    enabled: showHistory && status.canUse,
  });

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, sending]);

  async function ask(text: string, skipMemory = false) {
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setDraft("");
    const pending: CopilotMessageDTO = { id: `pending-${Date.now()}`, role: "user", content: message, createdAt: new Date().toISOString() };
    setMessages((m) => [...m, pending]);
    try {
      const res = await api<CopilotAskResponse>(`/workspaces/${ws}/copilot/ask`, { method: "POST", body: { conversationId: conversationId ?? undefined, message, ...(skipMemory ? { skipMemory } : {}) } });
      setConversationId(res.conversation.id);
      setMessages((m) => [...m.filter((x) => x.id !== pending.id), res.question, res.answer]);
    } catch (err) {
      setMessages((m) => m.filter((x) => x.id !== pending.id));
      setDraft(message);
      toastError(err);
    } finally {
      setSending(false);
      void queryClient.invalidateQueries({ queryKey: keys.status(ws) });
      void queryClient.invalidateQueries({ queryKey: keys.list(ws) });
      void queryClient.invalidateQueries({ queryKey: qk2.aiStatus(ws) });
    }
  }

  /** "Didn't help": forget what the AI taught it (if that's what answered) and ask the AI again. */
  async function retry(answer: CopilotMessageDTO) {
    const asked = messages[messages.findIndex((x) => x.id === answer.id) - 1];
    if (!asked) return;
    if (answer.memoryId) await api(`/workspaces/${ws}/copilot/memory/${answer.memoryId}`, { method: "DELETE" }).catch(() => undefined);
    await ask(asked.content, true);
  }

  async function open(id: string) {
    try {
      const c = await api<CopilotConversationDetailDTO>(`/workspaces/${ws}/copilot/conversations/${id}`);
      setConversationId(c.id);
      setMessages(c.messages);
      setShowHistory(false);
    } catch (err) {
      toastError(err);
    }
  }

  async function remove(id: string) {
    try {
      await api(`/workspaces/${ws}/copilot/conversations/${id}`, { method: "DELETE" });
      if (id === conversationId) startNew();
      void queryClient.invalidateQueries({ queryKey: keys.list(ws) });
    } catch (err) {
      toastError(err);
    }
  }

  function startNew() {
    setConversationId(null);
    setMessages([]);
    setShowHistory(false);
  }

  const updateAction = (messageId: string, action: CopilotActionDTO) =>
    setMessages((m) => m.map((x) => (x.id === messageId ? { ...x, actions: (x.actions ?? []).map((a) => (a.id === action.id ? action : a)) } : x)));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="border-b px-5 pt-5 pb-4">
        <SheetTitle className="flex items-center gap-2.5 text-base">
          <span className="flex size-7 items-center justify-center rounded-[9px] bg-lilac-soft text-lilac-ink" aria-hidden>
            <Sparkles className="size-4" />
          </span>
          AI copilot
        </SheetTitle>
        <SheetDescription>Ask about {workspace.name}&apos;s numbers in English or Hinglish. It only reads data — changes wait for your approval.</SheetDescription>
        <div className="mt-2 flex items-center gap-1.5 pr-8">
          <Button size="xs" variant="outline" onClick={startNew} disabled={!messages.length}>
            <MessageSquarePlus /> New chat
          </Button>
          <Button size="xs" variant={showHistory ? "secondary" : "ghost"} onClick={() => setShowHistory((v) => !v)} disabled={!status.canUse}>
            <History /> History
          </Button>
          <span className="ml-auto text-[11px] text-muted-foreground tabular">{status.questionsLeftToday} questions left today</span>
        </div>
      </SheetHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {showHistory ? (
          <HistoryList items={history.data} loading={history.isLoading} current={conversationId} onOpen={open} onDelete={remove} />
        ) : !status.canUse ? (
          <Blocked reason={status.reason} />
        ) : messages.length === 0 ? (
          <Welcome tools={status.tools} onPick={ask} />
        ) : (
          <ol className="flex flex-col gap-5">
            {messages.map((m) =>
              m.role === "user" ? (
                <li key={m.id} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground">
                  {m.content}
                </li>
              ) : (
                <li key={m.id}>
                  <Answer message={m} canAct={status.canAct} onAction={(a) => updateAction(m.id, a)} />
                  {!!m.suggestions?.length && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground">Did you mean:</span>
                      {m.suggestions.map((q) => (
                        <button key={q} type="button" onClick={() => ask(q)} disabled={sending} className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted/60">
                          {q}
                        </button>
                      ))}
                    </div>
                  )}
                  {(m.from === "memory" || m.from === "help") && <Free message={m} canRetry={!status.aiOff && !sending} onRetry={() => retry(m)} />}
                </li>
              ),
            )}
            {sending && (
              <li className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Reading your data…
              </li>
            )}
          </ol>
        )}
        <div ref={bottom} />
      </div>

      {status.canUse && !showHistory && (
        <form
          className="border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(draft);
          }}
        >
          <div className="flex items-end gap-2 rounded-xl border bg-background p-1.5 focus-within:ring-2 focus-within:ring-ring/40">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, COPILOT_MESSAGE_MAX))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(draft);
                }
              }}
              placeholder="Is hafte Meta ka CPL kyon badha?"
              rows={1}
              className="max-h-32 min-h-9 resize-none border-0 bg-transparent px-2 py-1.5 shadow-none focus-visible:ring-0"
              aria-label="Your question"
            />
            <Button type="submit" size="icon-sm" disabled={!draft.trim() || sending} aria-label="Send">
              {sending ? <Loader2 className="animate-spin" /> : <ArrowUp />}
            </Button>
          </div>
          <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">{status.aiOff ? "AI is off: you get remembered answers and app help only." : "New questions use AI tokens; remembered ones are free. Answers can be wrong — check before acting."}</p>
        </form>
      )}
    </div>
  );
}

function Welcome({ tools, onPick }: { tools: CopilotStatusDTO["tools"]; onPick: (q: string) => void }) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Try asking</h3>
        <ul className="flex flex-col divide-y rounded-xl border">
          {COPILOT_EXAMPLES.map((q) => (
            <li key={q}>
              <button type="button" onClick={() => onPick(q)} className="w-full px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-muted/60">
                {q}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">What it can read for you</h3>
        <div className="flex flex-wrap gap-1.5">
          {tools.map((t) => (
            <span key={t.name} className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">
              {t.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Blocked({ reason }: { reason: string | null }) {
  const { workspace } = useWorkspace();
  return (
    <div className="rounded-xl border bg-muted/40 p-4 text-sm">
      <p className="font-medium">The copilot isn&apos;t available right now.</p>
      <p className="mt-1 text-muted-foreground">{reason ?? "Try again later."}</p>
      <Button asChild size="sm" variant="outline" className="mt-3">
        <Link href={`/w/${workspace.id}/settings/ai`}>AI settings</Link>
      </Button>
    </div>
  );
}

function HistoryList({ items, loading, current, onOpen, onDelete }: { items?: CopilotConversationDTO[]; loading: boolean; current: string | null; onOpen: (id: string) => void; onDelete: (id: string) => void }) {
  if (loading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!items?.length) return <p className="text-sm text-muted-foreground">No earlier chats yet. They&apos;re private to you.</p>;
  return (
    <ul className="flex flex-col divide-y rounded-xl border">
      {items.map((c) => (
        <li key={c.id} className={cn("group flex items-center gap-2 px-3.5 py-2.5", c.id === current && "bg-muted/50")}>
          <button type="button" onClick={() => onOpen(c.id)} className="min-w-0 flex-1 text-left">
            <span className="block truncate text-sm font-medium">{c.title}</span>
            <span className="text-xs text-muted-foreground">{timeAgo(c.updatedAt)}</span>
          </button>
          <Button size="icon-sm" variant="ghost" className="text-muted-foreground opacity-60 group-hover:opacity-100" onClick={() => onDelete(c.id)} aria-label="Delete chat">
            <Trash2 />
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Answer({ message, canAct, onAction }: { message: CopilotMessageDTO; canAct: boolean; onAction: (a: CopilotActionDTO) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed whitespace-pre-line">{message.content}</p>
      {!!message.highlights?.length && (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
          {message.highlights.map((h) => (
            <div key={h.label} className="bg-card px-3 py-2">
              <dt className="truncate text-[11px] tracking-wide text-muted-foreground uppercase">{h.label}</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular">{h.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {message.chart && <CopilotChart spec={message.chart} />}
      {!!message.actions?.length && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Suggested — needs your approval</h4>
          {message.actions.map((a) => (
            <ActionRow key={a.id} messageId={message.id} action={a} canAct={canAct} onDone={onAction} />
          ))}
        </div>
      )}
    </div>
  );
}

function Free({ message, canRetry, onRetry }: { message: CopilotMessageDTO; canRetry: boolean; onRetry: () => void }) {
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
      <span>{message.from === "help" ? "From app help" : "From memory"} · free, no AI tokens</span>
      {canRetry && (
        <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          <ThumbsDown className="size-3" /> Didn&apos;t help, ask AI
        </button>
      )}
    </p>
  );
}

function ActionRow({ messageId, action, canAct, onDone }: { messageId: string; action: CopilotActionDTO; canAct: boolean; onDone: (a: CopilotActionDTO) => void }) {
  const { workspace } = useWorkspace();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      onDone(await api<CopilotActionDTO>(`/workspaces/${workspace.id}/copilot/actions`, { method: "POST", body: { messageId, actionId: action.id } }));
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex items-start gap-3 rounded-xl border p-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{action.label}</p>
        {action.reason && <p className="mt-0.5 text-xs text-muted-foreground">{action.reason}</p>}
      </div>
      {action.status === "proposed" ? (
        canAct ? (
          <Button size="xs" variant="outline" onClick={run} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {action.type === "create_alert" ? "Create alert" : "Send for approval"}
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">A manager can approve this</span>
        )
      ) : (
        <Link href={action.href ?? `/w/${workspace.id}/automations`} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline">
          {action.status === "created" ? <Check className="size-3.5" /> : <Clock className="size-3.5" />}
          {action.status === "created" ? "Alert created" : "Waiting in Automations"}
        </Link>
      )}
    </div>
  );
}
