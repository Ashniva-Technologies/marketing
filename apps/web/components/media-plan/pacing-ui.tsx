import { PACING_STATUS_LABEL, type PacingStatus } from "@ashniva/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const TONE: Record<PacingStatus, "success" | "warning" | "destructive" | "secondary" | "info"> = {
  on_track: "success",
  under: "warning",
  over: "destructive",
  too_early: "secondary",
  not_started: "secondary",
  ended: "info",
  no_budget: "secondary",
};

export function PacingBadge({ status }: { status: PacingStatus }) {
  return <Badge variant={TONE[status]}>{PACING_STATUS_LABEL[status]}</Badge>;
}

/**
 * Spend so far against the budget, with a tick where spend should be by now on an even pace.
 * The fill turns amber when under-pacing and red when over.
 */
export function PaceBar({ spent, expected, budget, status, className }: { spent: number; expected: number; budget: number; status: PacingStatus; className?: string }) {
  const pct = (n: number) => (budget > 0 ? Math.max(0, Math.min(100, (n / budget) * 100)) : 0);
  const fill = status === "over" ? "bg-destructive" : status === "under" ? "bg-warning" : "bg-primary";
  return (
    <div className={cn("relative h-2 w-full overflow-visible rounded-full bg-muted", className)} role="img" aria-label={`Spent ${Math.round(pct(spent))}% of the budget; ${Math.round(pct(expected))}% expected by now`}>
      <div className={cn("h-full rounded-full transition-[width] duration-500", fill)} style={{ width: `${pct(spent)}%` }} />
      {expected > 0 && <span aria-hidden className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground/70" style={{ left: `calc(${pct(expected)}% - 1px)` }} />}
    </div>
  );
}
