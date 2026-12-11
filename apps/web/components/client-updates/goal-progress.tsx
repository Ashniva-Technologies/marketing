import type { GoalProgressDTO } from "@ashniva/shared";
import { cn } from "@/lib/utils";

const monthName = (month: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

/**
 * The month's goals as rows: actual against target, a bar for the totals (leads, revenue, spend) with a tick at
 * where the month's pace says it should be, and a word on whether it is on track. Used in settings and the portal.
 */
export function GoalProgressList({ progress, className }: { progress: GoalProgressDTO; className?: string }) {
  const pace = Math.min(100, Math.round((progress.daysElapsed / progress.daysInMonth) * 100));
  return (
    <div className={cn("space-y-4", className)}>
      <p className="text-xs text-muted-foreground">
        {monthName(progress.month)} · day {progress.daysElapsed} of {progress.daysInMonth}
      </p>
      <ul className="space-y-4">
        {progress.items.map((g) => {
          const total = g.key === "leads" || g.key === "revenue" || g.key === "spend";
          const width = Math.max(0, Math.min(100, g.pct ?? 0));
          const tone = g.onTrack == null ? "text-muted-foreground" : g.onTrack ? "text-success" : "text-warning";
          const word =
            g.onTrack == null
              ? "No data yet"
              : g.key === "spend"
                ? g.onTrack
                  ? "Within budget pace"
                  : "Spending ahead of pace"
                : g.key === "cpl"
                  ? g.onTrack
                    ? "Under the goal"
                    : "Above the goal"
                  : g.key === "roas"
                    ? g.onTrack
                      ? "At or above the goal"
                      : "Below the goal"
                    : g.onTrack
                      ? "On track"
                      : "Behind pace";
          return (
            <li key={g.key}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold">{g.label}</span>
                <span className="text-sm tabular-nums">
                  <b>{g.actualDisplay}</b>
                  <span className="text-muted-foreground"> / {g.targetDisplay}</span>
                </span>
              </div>
              {total && (
                <div className="relative mt-2 h-1.5 rounded-full bg-sunken" role="progressbar" aria-label={`${g.label} goal`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={width}>
                  <div className={cn("h-1.5 rounded-full transition-[width] duration-500", g.onTrack === false ? "bg-warning" : "bg-primary")} style={{ width: `${width}%` }} />
                  <span className="absolute -top-1 h-3.5 w-px bg-foreground/40" style={{ left: `${pace}%` }} aria-hidden />
                </div>
              )}
              <p className={cn("mt-1 text-xs", tone)}>
                {word}
                {total && g.pct != null ? ` · ${g.pct}% of the goal` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
