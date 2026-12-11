"use client";

import { AGENT_BUILD_STEPS, type AgentBuildStep, type AgentPlatform } from "@ashniva/shared";
import { AlertTriangle, Check } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { stepProgress, type BuildSteps, type StepState } from "@/lib/campaign-agent-queries";
import { cn } from "@/lib/utils";
import { platformColor, platformName } from "./agent-ui";

export const STEP_LABEL: Record<AgentBuildStep, { doing: string; done: string }> = {
  locations: { doing: "Locations dhoondh rahi hoon", done: "Locations mil gayi" },
  audience: { doing: "Audience set kar rahi hoon", done: "Audience set ho gayi" },
  copy: { doing: "Copy likh rahi hoon", done: "Ads ki copy likh di" },
  creative: { doing: "Images chun rahi hoon", done: "Images jod di" },
  checks: { doing: "Sab check kar rahi hoon", done: "Check pass" },
};

/** Spinner that matches the mockup: a muted ring with a coloured arc. */
export function Spinner({ color = "var(--primary)", className, label }: { color?: string; className?: string; label?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[18px] animate-spin", className)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <circle cx="12" cy="12" r="9" fill="none" stroke="var(--border)" strokeWidth="3" />
      <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** One card per platform: a progress bar that fills as SSE step events arrive and a ✓ that pops for each finished step. */
export function BuildProgress({ platforms, steps, building }: { platforms: AgentPlatform[]; steps: BuildSteps; building: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="type-section-title">{building ? "Bana rahi hoon…" : "Build"}</h2>
      {platforms.map((p, i) => {
        const color = platformColor(p, i);
        const progress = stepProgress(steps, p);
        const finished = progress >= 1;
        return (
          <motion.section
            key={p}
            aria-label={`${platformName(p)} build`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.2 }}
            className="rounded-2xl border px-4 py-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <b style={{ color }}>{platformName(p)}</b>
              {finished ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                  <Check className="size-4" aria-hidden /> Ready
                </span>
              ) : building ? (
                <Spinner color={color} label={`${platformName(p)} ban raha hai`} />
              ) : null}
            </div>
            <div
              className="my-2.5 h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={`${platformName(p)} progress`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
            >
              <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${progress * 100}%` }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
            </div>
            <ol className="flex flex-col">
              {AGENT_BUILD_STEPS.map((k) => {
                const s = steps[p]?.[k];
                return <StepRow key={k} step={k} state={s?.state ?? "pending"} detail={s?.detail} />;
              })}
            </ol>
          </motion.section>
        );
      })}
    </div>
  );
}

function StepRow({ step, state, detail }: { step: AgentBuildStep; state: StepState; detail?: string }) {
  const label = state === "done" || state === "warn" ? (detail ?? STEP_LABEL[step].done) : state === "active" ? (detail ?? STEP_LABEL[step].doing) : STEP_LABEL[step].doing;
  return (
    <li className={cn("flex items-center gap-2 py-[3px] text-[0.8125rem]", state === "pending" && "text-muted-foreground")} data-state={state}>
      <span className="grid size-5 shrink-0 place-items-center">
        <AnimatePresence mode="popLayout" initial={false}>
          {state === "done" ? (
            <motion.span
              key="done"
              initial={{ scale: 0 }}
              animate={{ scale: [0, 1.25, 1] }}
              transition={{ duration: 0.4 }}
              className="grid size-5 place-items-center rounded-full bg-success-soft text-success"
            >
              <Check className="size-3" strokeWidth={3} aria-hidden />
            </motion.span>
          ) : state === "warn" ? (
            <motion.span key="warn" initial={{ scale: 0 }} animate={{ scale: 1 }} className="grid size-5 place-items-center rounded-full bg-warning-soft text-warning">
              <AlertTriangle className="size-3" aria-hidden />
            </motion.span>
          ) : state === "active" ? (
            <Spinner key="active" className="size-4" />
          ) : (
            <span key="pending" className="size-2 rounded-full bg-border" />
          )}
        </AnimatePresence>
      </span>
      <span>{label}</span>
      <span className="sr-only">{state === "done" ? "(ho gaya)" : state === "warn" ? "(dhyan dein)" : state === "active" ? "(chal raha hai)" : "(baaki)"}</span>
    </li>
  );
}
