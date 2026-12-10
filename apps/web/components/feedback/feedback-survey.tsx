"use client";

import { MAX_FEEDBACK_COMMENT, type ApiErrorBody, type FeedbackPublicDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileX } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

const SCORES = Array.from({ length: 11 }, (_, i) => i);

/** Reads ?score=N from the email's one-click link (0–10), else null. */
export function scoreFromQuery(raw: string | null): number | null {
  if (raw == null || !/^\d{1,2}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 0 && n <= 10 ? n : null;
}

/**
 * The 0–10 "how likely are you to recommend us" question and an optional comment. Presentational: the caller
 * saves through `onAnswer` (the public link or the portal). With `initialScore` (the number clicked in the
 * email) it saves that score once on open, so one click is enough; the comment can follow.
 */
export function FeedbackSurvey({
  data,
  onAnswer,
  initialScore = null,
  readOnly = false,
  className,
}: {
  data: FeedbackPublicDTO;
  onAnswer: (body: { score: number; comment?: string | null }) => Promise<unknown>;
  initialScore?: number | null;
  /** Agency members previewing the portal can look but not answer. */
  readOnly?: boolean;
  className?: string;
}) {
  const [score, setScore] = useState<number | null>(data.score ?? initialScore);
  const [comment, setComment] = useState(data.comment ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const autoSent = useRef(false);

  async function save(body: { score: number; comment?: string | null }) {
    setSaving(true);
    setError(null);
    try {
      await onAnswer(body);
      setJustSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  // The number clicked in the email: saved once, by POST from the page (link scanners only GET).
  useEffect(() => {
    if (autoSent.current || readOnly || initialScore == null || data.score === initialScore) return;
    autoSent.current = true;
    void save({ score: initialScore });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialScore, readOnly, data.score]);

  const answered = data.respondedAt != null || justSaved;
  const firstName = data.name?.split(" ")[0];

  return (
    <div className={cn("space-y-6", className)}>
      <div className="space-y-2">
        <h1 className="type-page-title text-foreground">{firstName ? `${firstName}, how are we doing?` : "How are we doing?"}</h1>
        <p className="text-[0.9375rem] text-muted-foreground">
          How likely are you to recommend <strong className="text-foreground">{data.agency}</strong> to a friend or colleague? This is about our work on {data.workspace}.
        </p>
      </div>

      <fieldset disabled={readOnly || saving} className="space-y-2">
        <legend className="sr-only">Your rating from 0 (not at all likely) to 10 (extremely likely)</legend>
        <div role="radiogroup" aria-label="Rating" className="grid grid-cols-11 gap-1 sm:gap-1.5">
          {SCORES.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={score === n}
              aria-label={`${n}`}
              onClick={() => {
                setScore(n);
                void save({ score: n, comment: comment.trim() || null });
              }}
              className={cn(
                "flex h-11 items-center justify-center rounded-lg border bg-card text-sm font-bold tabular transition-colors outline-none hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/45 disabled:opacity-60",
                score === n && "border-primary bg-primary text-primary-foreground hover:bg-primary",
              )}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Not at all likely</span>
          <span>Extremely likely</span>
        </div>
      </fieldset>

      {score != null && !readOnly && (
        <div className="space-y-2 animate-rise">
          <label htmlFor="fb-comment" className="text-sm font-semibold">
            {score <= 6 ? "Sorry to hear that. What should we do better?" : score <= 8 ? "What would make it a 10?" : "Great to hear! What do you like most?"} <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Textarea id="fb-comment" rows={4} value={comment} maxLength={MAX_FEEDBACK_COMMENT} onChange={(e) => setComment(e.target.value)} />
          <div className="flex items-center justify-end gap-3">
            <Button onClick={() => save({ score, comment: comment.trim() || null })} loading={saving} disabled={saving}>
              {answered && (data.comment ?? "") === comment ? "Saved" : comment.trim() ? "Send comment" : "Send"}
            </Button>
          </div>
        </div>
      )}

      <div aria-live="polite">
        {error ? (
          <p className="text-sm font-semibold text-destructive">{error}</p>
        ) : answered && !saving ? (
          <p className="flex items-center gap-2 text-sm font-semibold text-success">
            <CheckCircle2 className="size-4" aria-hidden /> Thank you! Your answer is saved. You can change it until {new Date(data.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}.
          </p>
        ) : null}
      </div>
    </div>
  );
}

async function call<T>(token: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/portal/feedback/${encodeURIComponent(token)}`, {
    method: opts.method ?? "GET",
    headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? "UNKNOWN", err?.message ?? "Something went wrong. Please try again.", err?.details);
  }
  return data as T;
}

/** The survey link from the email (no sign-in), branded with the agency's colour and logo. Works on portal domains too. */
export function FeedbackLinkPage({ token }: { token: string }) {
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const key = ["feedback-public", token];
  const q = useQuery({ queryKey: key, queryFn: () => call<FeedbackPublicDTO>(token), retry: false });

  if (q.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background px-5">
        <EmptyState className="surface-card w-full max-w-md" icon={FileX} title="This survey link isn't valid any more" description={q.error.message} />
      </div>
    );
  }
  if (!q.data) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading" className="mx-auto max-w-xl space-y-4 px-5 py-12">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }
  const d = q.data;
  const style = d.color ? ({ "--primary": d.color, "--ring": d.color } as React.CSSProperties) : undefined;
  return (
    <div className="min-h-svh bg-background" style={style}>
      <header className="border-b border-border/60 bg-card/60">
        <div className="mx-auto flex max-w-xl items-center px-5 py-4">
          {d.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.logoUrl} alt={d.agency} className="max-h-8 max-w-[180px] object-contain" />
          ) : (
            <span className="text-base font-extrabold tracking-[-0.01em]" style={d.color ? { color: d.color } : undefined}>
              {d.agency}
            </span>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-xl px-5 py-10">
        <section className="surface-card p-5 animate-rise sm:p-7">
          <FeedbackSurvey
            data={d}
            initialScore={scoreFromQuery(params.get("score"))}
            onAnswer={async (body) => queryClient.setQueryData(key, await call<FeedbackPublicDTO>(token, { method: "POST", body }))}
          />
        </section>
      </main>
    </div>
  );
}
