"use client";

import type { AgentQuestion } from "@ashniva/shared";
import { Check, Loader2 } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AgentAnswerBody } from "@/lib/campaign-agent-queries";
import { cn } from "@/lib/utils";

type Answer = { picked: string[]; text: string };

/** The answer sent for one question: chip value(s), plus typed text when the person wrote their own. */
export function answerValue(q: AgentQuestion, a: Answer | undefined): string | string[] | null {
  if (!a) return null;
  const text = a.text.trim();
  if (q.multi) {
    const all = [...a.picked, ...(text ? [text] : [])];
    return all.length ? all : null;
  }
  return text || a.picked[0] || null;
}

/**
 * Ashniva's questions with tap-to-answer chips. Single questions keep one chip; multi questions keep many.
 * When `allowText`, a small field takes the person's own answer (for single questions it replaces the chip).
 */
export function QuestionChips({
  questions,
  disabled,
  pending,
  onSubmit,
}: {
  questions: AgentQuestion[];
  disabled?: boolean;
  pending?: boolean;
  onSubmit: (body: AgentAnswerBody) => void;
}) {
  const uid = useId();
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const get = (id: string): Answer => answers[id] ?? { picked: [], text: "" };
  const set = (id: string, a: Answer) => setAnswers((all) => ({ ...all, [id]: a }));

  function toggle(q: AgentQuestion, value: string) {
    const a = get(q.id);
    if (q.multi) set(q.id, { ...a, picked: a.picked.includes(value) ? a.picked.filter((v) => v !== value) : [...a.picked, value] });
    else set(q.id, { picked: a.picked[0] === value ? [] : [value], text: "" });
  }

  const values = questions.map((q) => [q.id, answerValue(q, answers[q.id])] as const);
  const complete = values.every(([, v]) => v !== null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!complete || disabled || pending) return;
    onSubmit({ answers: Object.fromEntries(values.filter(([, v]) => v !== null)) as Record<string, string | string[]> });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3.5">
      {questions.map((q, i) => {
        const a = get(q.id);
        const labelId = `${uid}-q${i}`;
        return (
          <fieldset key={q.id} className="flex min-w-0 flex-col gap-2" disabled={disabled || pending}>
            <legend id={labelId} className="mb-2 text-sm font-bold">
              {questions.length > 1 && `${i + 1}. `}
              {q.text}
              {q.multi && <span className="ml-1.5 text-xs font-medium text-muted-foreground">(you can pick more than one)</span>}
            </legend>
            {q.choices.length > 0 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={labelId}>
                {q.choices.map((c) => {
                  const on = a.picked.includes(c.value);
                  return (
                    <button
                      key={c.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(q, c.value)}
                      className={cn(
                        "inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-[0.8125rem] font-medium transition-[background-color,border-color,color,transform] duration-200 ease-soft active:scale-[0.96] disabled:opacity-50",
                        on ? "border-primary bg-primary font-semibold text-primary-foreground" : "border-input bg-card text-foreground hover:border-primary/60",
                      )}
                    >
                      {on && <Check className="size-3.5" aria-hidden />}
                      {c.label}
                    </button>
                  );
                })}
              </div>
            )}
            {q.allowText && (
              <Input
                aria-label={`${q.text} — your own answer`}
                placeholder={q.choices.length ? "Or type your own answer…" : "Type your answer…"}
                value={a.text}
                maxLength={300}
                onChange={(e) => set(q.id, { picked: q.multi ? a.picked : [], text: e.target.value })}
                className="h-9 max-w-sm bg-card"
              />
            )}
          </fieldset>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" className="rounded-full" disabled={!complete || disabled || pending}>
          {pending && <Loader2 className="animate-spin" />}
          Send answers
        </Button>
        {!complete && !disabled && <span className="text-xs text-muted-foreground">Answer every question</span>}
      </div>
    </form>
  );
}
