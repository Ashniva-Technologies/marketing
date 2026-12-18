"use client";

import type { LeadDTO } from "@ashniva/shared";
import { ArrowDown, ArrowUp, Sparkles } from "lucide-react";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

const tone = (score: number) => (score >= 60 ? "bg-success-soft text-success" : score >= 30 ? "bg-warning-soft text-warning" : "bg-sunken text-muted-foreground");

/** The lead's predicted score as a small pill, for the inbox. Nothing until the lead is scored. */
export function ScorePill({ lead, className }: { lead: Pick<LeadDTO, "score" | "predictedValue" | "currency" | "scoreSource">; className?: string }) {
  if (lead.score == null) return null;
  const title = `Predicted score ${lead.score}/100${lead.predictedValue != null ? ` · likely worth ${money(lead.predictedValue, lead.currency)}` : ""}${lead.scoreSource === "rules" ? " (rule-based until enough leads are marked)" : ""}`;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", tone(lead.score), className)} title={title} aria-label={title}>
      <Sparkles className="size-3" aria-hidden />
      {lead.score}
      {lead.predictedValue != null && <span className="font-medium opacity-80">· {money(lead.predictedValue, lead.currency)}</span>}
    </span>
  );
}

/** Just the 0-100 score, for its own table column. */
export function ScoreNumber({ lead }: { lead: Pick<LeadDTO, "score" | "scoreSource"> }) {
  if (lead.score == null) return <span className="text-muted-foreground">—</span>;
  const title = `Predicted score ${lead.score}/100${lead.scoreSource === "rules" ? " (rule-based until enough leads are marked)" : ""}`;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", tone(lead.score))} title={title} aria-label={title}>
      <Sparkles className="size-3" aria-hidden />
      {lead.score}
    </span>
  );
}

/** "Predicted value" in the lead sheet: the score, what the lead is likely worth and the top reasons. */
export function LeadScorePanel({ lead }: { lead: LeadDTO }) {
  if (lead.score == null) return null;
  const reasons = lead.scoreReasons ?? [];
  return (
    <section className="space-y-2" aria-label="Predicted value">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[0.8125rem] font-semibold text-muted-foreground">Predicted value</div>
        <span className="text-xs text-muted-foreground">{lead.scoreSource === "model" ? "Learned from your marked leads" : "Rule-based until enough leads are marked"}</span>
      </div>
      <div className="surface-sunken space-y-3 px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="flex items-baseline gap-1">
            <span className="text-2xl font-extrabold tabular-nums">{lead.score}</span>
            <span className="text-xs text-muted-foreground">/ 100 chance of a good lead</span>
          </span>
          <span className="text-right text-sm font-semibold tabular-nums">{lead.predictedValue != null ? money(lead.predictedValue, lead.currency) : "No won values yet"}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-background" aria-hidden>
          <div className={cn("h-full rounded-full", lead.score >= 60 ? "bg-success" : lead.score >= 30 ? "bg-warning" : "bg-muted-foreground/50")} style={{ width: `${lead.score}%` }} />
        </div>
        {reasons.length > 0 && (
          <ul className="space-y-1.5">
            {reasons.map((r) => (
              <li key={r.label} className="flex items-center gap-2 text-[0.8125rem]">
                {r.impact >= 0 ? <ArrowUp className="size-3.5 shrink-0 text-success" aria-label="Raises the score" /> : <ArrowDown className="size-3.5 shrink-0 text-destructive" aria-label="Lowers the score" />}
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{r.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
