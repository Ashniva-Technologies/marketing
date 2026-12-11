"use client";

import { AGENT_BRIEF_MAX, type AgentMessageDto, type AgentQuestion, type AgentRunDto } from "@ashniva/shared";
import { ArrowRight, LayoutDashboard, Loader2, Mic, Rocket, SlidersHorizontal, Wrench } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { composerMode, type AgentActionName, type AgentAnswerBody } from "@/lib/campaign-agent-queries";
import { cn } from "@/lib/utils";
import { QuestionChips } from "./question-chips";
import { TaraAvatar, TypingDots } from "./tara-avatar";

export const TARA_WELCOME = "Namaste! Main Ashniva hoon. Aapko kahan, kya aur kitne budget mein ads chalani hain? Simple bhasha mein likho — main Meta aur Google par poora campaign bana dungi.";
export const EXAMPLE_CHIPS = [
  { label: "Leads chahiye", text: "Leads chahiye — " },
  { label: "Sales badhani hai", text: "Sales badhani hai — " },
  { label: "Store visits", text: "Store visits badhani hain — " },
] as const;

const PLACEHOLDER = {
  start: "Jaise: Jaipur mein Meta aur Google par Diwali offer, ₹50,000, leads chahiye…",
  answer: "Ya apne shabdon mein jawab do…",
  plan: "Plan mein kuch badalna ho to likho…",
  locked: "Ashniva kaam kar rahi hai…",
} as const;

export interface AgentChatProps {
  run: AgentRunDto | null;
  canEdit: boolean;
  /** Narrow sheet (floating bubble): board items become links to the full page. */
  compact?: boolean;
  /** Link to the full agent page for this run (compact mode). */
  boardHref?: string;
  pendingAction: AgentActionName | null;
  /** What the person just sent, shown until the server answers. */
  pendingText: string | null;
  /** Rejects when the send failed, so the text goes back into the box. */
  onSend: (text: string) => Promise<unknown> | void;
  onAnswer: (body: AgentAnswerBody) => void;
  onApprovePlan: () => void;
  onEditPlan: () => void;
  onLaunch: () => void;
  onRetry?: () => void;
  onShowBoard?: () => void;
  /** Why the last action failed (e.g. AI not set up); Ashniva says it in the chat. */
  error?: string | null;
}

/** Ashniva's chat: messages rise in, her newest line types itself out, chips answer questions, and the plan/review/launch steps get their buttons inline. */
export function AgentChat(props: AgentChatProps) {
  const { run, canEdit, compact, pendingAction, pendingText } = props;
  const [mountedAt] = useState(() => Date.now());
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const messages = run?.messages ?? [];
  const status = run?.status ?? null;
  const busy = pendingAction !== null || status === "BUILDING" || status === "LAUNCHING";
  const lastIdx = (kind: AgentMessageDto["kind"]) => messages.findLastIndex((m) => m.kind === kind);
  const lastTaraText = messages.findLastIndex((m) => m.role === "tara");

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pendingText, busy]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn("min-h-0 flex-1 overflow-y-auto", compact ? "px-4 py-4" : "p-4.5")}>
        <ol className="flex flex-col gap-3" role="log" aria-live="polite" aria-relevant="additions" aria-label="Ashniva ke saath baat">
          {!run && (
            <Bubble role="tara">
              <p>{TARA_WELCOME}</p>
            </Bubble>
          )}
          {messages.map((m, i) => (
            <Bubble key={m.id} role={m.role} tone={m.kind === "launch" ? "success" : m.kind === "error" ? "error" : undefined}>
              <MessageBody
                {...props}
                message={m}
                animate={i === lastTaraText && i === messages.length - 1 && m.role === "tara" && Date.parse(m.createdAt) > mountedAt - 3000}
                latest={
                  m.kind === "questions" || m.kind === "plan" || m.kind === "review" || m.kind === "error" ? i === lastIdx(m.kind) : false
                }
              />
            </Bubble>
          ))}
          {pendingText && (
            <Bubble role="user" pending>
              <p className="whitespace-pre-wrap">{pendingText}</p>
            </Bubble>
          )}
          {status === "FAILED" && run?.error && messages.at(-1)?.kind !== "error" && (
            <Bubble role="tara" tone="error">
              <p>{run.error}</p>
              {props.onRetry && canEdit && (
                <Button size="sm" variant="secondary" className="mt-2.5 rounded-full" onClick={props.onRetry} disabled={pendingAction !== null}>
                  <Wrench /> Main theek kar deti hoon
                </Button>
              )}
            </Bubble>
          )}
          {props.error && !busy && (
            <Bubble role="tara" tone="error">
              <p>{props.error}</p>
            </Bubble>
          )}
          {busy && (
            <motion.li initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2.5 self-start rounded-2xl rounded-bl-md bg-background px-3.5 py-2.5 text-sm" role="status">
              <TaraAvatar size="xs" mood="thinking" float={false} />
              <TypingDots />
              <span className="text-muted-foreground">{status === "BUILDING" ? "Bana rahi hoon…" : status === "LAUNCHING" ? "Launch kar rahi hoon…" : "Soch rahi hoon…"}</span>
              {compact && status === "BUILDING" && props.boardHref && (
                <Link href={props.boardHref} className="ml-1 text-xs font-semibold text-primary-ink hover:underline">
                  Live dekho
                </Link>
              )}
            </motion.li>
          )}
        </ol>
        {!run && canEdit && !pendingText && <ExampleChips
            onPick={(t) => {
              setDraft(t);
              requestAnimationFrame(() => {
                const el = box.current;
                el?.focus();
                el?.setSelectionRange(t.length, t.length);
              });
            }}
          />}
        <div ref={bottom} />
      </div>
      <Composer {...props} draft={draft} setDraft={setDraft} box={box} />
    </div>
  );
}

function Bubble({ role, tone, pending, children }: { role: "user" | "tara"; tone?: "success" | "error"; pending?: boolean; children: React.ReactNode }) {
  return (
    <motion.li
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: pending ? 0.75 : 1, y: 0 }}
      transition={{ type: "spring", stiffness: 300, damping: 28 }}
      data-role={role}
      className={cn(
        "max-w-[92%] rounded-2xl px-3.5 py-3 text-sm leading-relaxed",
        role === "user" ? "self-end rounded-br-md bg-primary text-primary-foreground" : "self-start rounded-bl-md",
        role === "tara" && !tone && "bg-background",
        tone === "success" && "bg-success-soft text-foreground",
        tone === "error" && "border border-primary/25 bg-primary-soft text-foreground",
      )}
    >
      <span className="sr-only">{role === "user" ? "Aap: " : "Ashniva: "}</span>
      {children}
    </motion.li>
  );
}

function MessageBody({ message: m, animate, latest, ...p }: AgentChatProps & { message: AgentMessageDto; animate: boolean; latest: boolean }) {
  const status = p.run?.status;
  const busy = p.pendingAction !== null;
  const text = m.text ? <p className="whitespace-pre-wrap">{animate ? <Typewriter text={m.text} /> : m.text}</p> : null;

  if (m.kind === "questions") {
    const questions = Array.isArray(m.data) ? (m.data as AgentQuestion[]) : [];
    const open = latest && status === "ASKING" && p.canEdit;
    return (
      <div className="flex flex-col gap-3">
        {text}
        {open && questions.length > 0 ? (
          <QuestionChips key={m.id} questions={questions} pending={p.pendingAction === "answer"} disabled={busy} onSubmit={p.onAnswer} />
        ) : (
          questions.length > 0 && (
            <ul className="list-inside list-disc text-[0.8125rem] text-muted-foreground">
              {questions.map((q) => (
                <li key={q.id}>{q.text}</li>
              ))}
            </ul>
          )
        )}
      </div>
    );
  }

  if (m.kind === "plan") {
    const open = latest && status === "PLANNED" && p.canEdit;
    return (
      <div className="flex flex-col gap-2.5">
        {text}
        {open && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="rounded-full" onClick={p.onApprovePlan} disabled={busy}>
              {p.pendingAction === "build" && <Loader2 className="animate-spin" />}
              Theek hai, banao
            </Button>
            {p.compact && p.boardHref ? (
              <Button size="sm" variant="secondary" className="rounded-full" asChild>
                <Link href={p.boardHref}>
                  <SlidersHorizontal /> Plan dekho / badlo
                </Link>
              </Button>
            ) : (
              <Button size="sm" variant="secondary" className="rounded-full" onClick={p.onEditPlan} disabled={busy}>
                <SlidersHorizontal /> Budget badlo
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (m.kind === "review") {
    const open = latest && status === "REVIEW" && p.canEdit;
    return (
      <div className="flex flex-col gap-2.5">
        {text}
        {open && (
          <div className="flex flex-wrap gap-2">
            {p.compact && p.boardHref ? (
              <Button size="sm" className="rounded-full" asChild>
                <Link href={p.boardHref}>
                  <LayoutDashboard /> Review board kholo
                </Link>
              </Button>
            ) : (
              <>
                <Button size="sm" className="rounded-full" onClick={p.onLaunch} disabled={busy}>
                  {p.pendingAction === "launch" ? <Loader2 className="animate-spin" /> : <Rocket />}
                  Paused mein launch karo
                </Button>
                {p.onShowBoard && (
                  <Button size="sm" variant="secondary" className="rounded-full" onClick={p.onShowBoard}>
                    Ek ad dobara likho
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  if (m.kind === "error") {
    return (
      <div className="flex flex-col gap-2.5">
        {text}
        {latest && status === "FAILED" && p.onRetry && p.canEdit && (
          <Button size="sm" variant="secondary" className="self-start rounded-full" onClick={p.onRetry} disabled={busy}>
            <Wrench /> Main theek kar deti hoon
          </Button>
        )}
      </div>
    );
  }

  if (m.kind === "launch" && p.compact && p.boardHref) {
    return (
      <div className="flex flex-col gap-2">
        {text}
        <Link href={p.boardHref} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-ink hover:underline">
          Results dekho <ArrowRight className="size-3" aria-hidden />
        </Link>
      </div>
    );
  }

  return text ?? <p className="text-muted-foreground">…</p>;
}

/** Reveals Ashniva's newest line a few letters at a time; screen readers get the whole line at once. */
export function Typewriter({ text }: { text: string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const step = Math.max(1, Math.ceil(text.length / 80));
    const id = window.setInterval(() => {
      setShown((n) => {
        const next = Math.min(text.length, n + step);
        if (next >= text.length) window.clearInterval(id);
        return next;
      });
    }, 16);
    return () => window.clearInterval(id);
  }, [text, reduce]);
  const visible = reduce ? text : text.slice(0, shown);
  return (
    <>
      <span aria-hidden>
        {visible}
        {visible.length < text.length && <span className="ml-px inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-primary" />}
      </span>
      <span className="sr-only">{text}</span>
    </>
  );
}

function ExampleChips({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Shuru karne ke liye">
      {EXAMPLE_CHIPS.map((c) => (
        <button
          key={c.label}
          type="button"
          onClick={() => onPick(c.text)}
          className="min-h-9 rounded-full border border-input bg-card px-3 text-[0.8125rem] font-medium transition-[border-color,transform] duration-200 ease-soft hover:border-primary/60 active:scale-[0.96]"
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

function Composer({
  run,
  canEdit,
  pendingAction,
  onSend,
  draft,
  setDraft,
  box,
}: AgentChatProps & { draft: string; setDraft: (v: string) => void; box: React.RefObject<HTMLTextAreaElement | null> }) {
  const uid = useId();
  const mode = composerMode(run?.status);
  const locked = !canEdit || mode === "locked";
  const sending = pendingAction !== null;

  function send() {
    const text = draft.trim();
    if (!text || locked || sending) return;
    if (mode === "start" && text.length < 3) return;
    setDraft("");
    void Promise.resolve(onSend(text)).catch(() => setDraft(text));
  }

  const placeholder = !canEdit
    ? "Campaign banane ki permission nahi hai"
    : mode === "locked" && run?.status === "REVIEW"
      ? "Board par ad chuno aur 'Dobara likho' dabao"
      : PLACEHOLDER[mode];

  return (
    <form
      className="flex items-end gap-2 border-t p-3"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label htmlFor={`${uid}-brief`} className="sr-only">
        Ashniva ko batao
      </label>
      <textarea
        ref={box}
        id={`${uid}-brief`}
        rows={1}
        value={draft}
        disabled={locked}
        maxLength={AGENT_BRIEF_MAX}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
        className="field-sizing-content max-h-36 min-h-11 min-w-0 flex-1 resize-none rounded-3xl border border-input bg-background px-4 py-2.5 text-sm leading-normal outline-none transition-[border-color,box-shadow] duration-200 ease-soft placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-70"
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="inline-flex rounded-full" aria-label="Bol kar batao — Phase 2 mein aayega">
            <Button type="button" size="icon" variant="secondary" className="size-11 rounded-full" disabled aria-hidden tabIndex={-1}>
              <Mic />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>Phase 2</TooltipContent>
      </Tooltip>
      <Button type="submit" size="icon" className="size-11 rounded-full" aria-label="Bhejo" disabled={locked || sending || !draft.trim()}>
        {sending ? <Loader2 className="animate-spin" /> : <ArrowRight />}
      </Button>
    </form>
  );
}
