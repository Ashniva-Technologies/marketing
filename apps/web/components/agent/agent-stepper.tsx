"use client";

import type { AgentRunDto } from "@ashniva/shared";
import { Check } from "lucide-react";
import { motion } from "motion/react";
import { AGENT_STEPS, stepIndex } from "@/lib/campaign-agent-queries";
import { cn } from "@/lib/utils";

/** Brief → Questions → Plan → Build → Review → Launch, driven by the run's status. */
export function AgentStepper({ run, className }: { run: Pick<AgentRunDto, "status" | "plan" | "review" | "launch"> | null; className?: string }) {
  const { current, stopped } = stepIndex(run);
  return (
    <ol className={cn("flex flex-wrap gap-1.5", className)} aria-label="Steps">
      {AGENT_STEPS.map((label, i) => {
        const done = i < current;
        const here = i === current;
        return (
          <li
            key={label}
            aria-current={here ? "step" : undefined}
            className={cn(
              "relative inline-flex cursor-default select-none items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition-colors duration-300",
              done && "bg-primary text-primary-foreground",
              here && !stopped && "bg-primary-soft text-primary-ink",
              here && stopped && "bg-destructive-soft text-destructive",
              !done && !here && "bg-muted text-muted-foreground",
            )}
          >
            {done && (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="inline-flex">
                <Check className="size-3" strokeWidth={3} aria-hidden />
              </motion.span>
            )}
            {label}
            <span className="sr-only">{done ? " (done)" : here ? (stopped ? " (stopped here)" : " (current)") : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}
