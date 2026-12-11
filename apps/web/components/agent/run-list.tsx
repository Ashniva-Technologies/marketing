"use client";

import type { AgentRunListItem, AgentRunStatus } from "@ashniva/shared";
import { History } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

export const RUN_STATUS: Record<AgentRunStatus, { label: string; variant: "default" | "secondary" | "success" | "warning" | "destructive" | "info" | "violet" }> = {
  ASKING: { label: "Sawaal", variant: "info" },
  PLANNED: { label: "Plan ready", variant: "violet" },
  BUILDING: { label: "Ban raha hai", variant: "default" },
  REVIEW: { label: "Review", variant: "warning" },
  LAUNCHING: { label: "Launch ho raha hai", variant: "default" },
  DONE: { label: "Ho gaya", variant: "success" },
  FAILED: { label: "Ruk gaya", variant: "destructive" },
  CANCELLED: { label: "Band", variant: "secondary" },
};

/** Previous runs, newest first; each opens on the agent page (?run=<id>). */
export function RunList({
  runs,
  loading,
  currentId,
  hrefFor,
  className,
}: {
  runs: AgentRunListItem[] | undefined;
  loading?: boolean;
  currentId?: string | null;
  hrefFor: (id: string) => string;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-2", className)} aria-label="Purane runs">
      <h3 className="inline-flex items-center gap-1.5 text-sm font-bold">
        <History className="size-4 text-muted-foreground" aria-hidden /> Purane runs
      </h3>
      {loading ? (
        <div className="flex flex-col gap-1.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-11 rounded-xl" />
          ))}
        </div>
      ) : !runs?.length ? (
        <p className="text-[0.8125rem] text-muted-foreground">Abhi koi run nahi. Pehla brief likho!</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {runs.map((r) => {
            const s = RUN_STATUS[r.status] ?? { label: r.status, variant: "secondary" as const };
            return (
              <li key={r.id}>
                <Link
                  href={hrefFor(r.id)}
                  aria-current={r.id === currentId ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors hover:border-primary/50",
                    r.id === currentId ? "border-primary/60 bg-primary-soft/50" : "bg-card",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.title || "Bina naam ka run"}</span>
                    <span className="text-xs text-muted-foreground">{timeAgo(r.createdAt)}</span>
                  </span>
                  <Badge variant={s.variant}>{s.label}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
