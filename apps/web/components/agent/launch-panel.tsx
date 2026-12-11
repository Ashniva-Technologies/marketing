"use client";

import type { AgentLaunchResult, AgentReview, AgentRunStatus } from "@ashniva/shared";
import { AlertTriangle, Check, CircleAlert, ExternalLink, Loader2, Rocket, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { builderHref, platformName } from "./agent-ui";
import { Spinner } from "./build-progress";
import { Confetti } from "./confetti";
import { draftBlocked } from "./review-board";

/**
 * Safety check + launch. Before launch: a short checklist and "Paused mein launch karo" (only drafts without blocking
 * issues go). After: one card per platform with its result, a link into the builder, and a retry for failures.
 */
export function LaunchPanel({
  review,
  results,
  status,
  workspaceId,
  canEdit,
  pending,
  onLaunch,
}: {
  review: AgentReview | null;
  results: AgentLaunchResult[] | null;
  status: AgentRunStatus;
  workspaceId: string;
  canEdit: boolean;
  pending?: boolean;
  onLaunch: (draftIds?: string[]) => void;
}) {
  const drafts = review?.drafts ?? [];
  const blocked = drafts.filter(draftBlocked);
  const ready = drafts.filter((d) => !draftBlocked(d));
  const launching = status === "LAUNCHING";
  const anyOk = results?.some((r) => r.ok) ?? false;

  if (results?.length) {
    return (
      <section aria-label="Launch results" className="relative flex flex-col gap-3">
        {status === "DONE" && anyOk && <Confetti />}
        <h2 className="type-section-title">{anyOk ? "Ho gaya!" : "Launch nahi hua"}</h2>
        <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {results.map((r, i) => (
            <motion.li
              key={r.draftId}
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: i * 0.12 }}
              className={cn("flex flex-col gap-1.5 rounded-2xl px-3.5 py-3 text-sm", r.ok ? "bg-success-soft" : "bg-destructive-soft")}
            >
              <div className="flex items-center gap-1.5">
                {r.ok ? <Check className="size-4 text-success" aria-hidden /> : <CircleAlert className="size-4 text-destructive" aria-hidden />}
                <b>{platformName(r.platform)}</b>
                <span>·</span>
                {r.ok ? (
                  <span>
                    ban gaya · <span className="font-bold text-success">{r.paused ? "Paused" : "Live"}</span>
                  </span>
                ) : (
                  <span className="font-semibold">nahi bana</span>
                )}
              </div>
              {r.message && <p className="text-[0.8125rem] text-muted-foreground">{r.message}</p>}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <Link href={builderHref(workspaceId, r.draftId)} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-ink hover:underline">
                  Builder mein kholo <ExternalLink className="size-3" aria-hidden />
                </Link>
                {!r.ok && canEdit && !launching && (
                  <Button size="xs" variant="outline" className="rounded-full" disabled={pending} onClick={() => onLaunch([r.draftId])}>
                    {pending ? <Loader2 className="animate-spin" /> : <RotateCcw />} Dobara try karo
                  </Button>
                )}
              </div>
            </motion.li>
          ))}
        </ul>
        {anyOk && results.some((r) => r.ok && r.paused) && (
          <p className="text-[0.8125rem] text-muted-foreground">Abhi paused hai. Platform ka ad review hone ke baad wahan &quot;Live karo&quot; dabaana.</p>
        )}
      </section>
    );
  }

  if (launching) {
    return (
      <section aria-label="Launch" className="flex items-center gap-2.5 rounded-2xl border px-4 py-3.5 text-sm" role="status">
        <Spinner /> Platforms par bana rahi hoon… (sab paused)
      </section>
    );
  }

  if (status !== "REVIEW" || !drafts.length) return null;

  const pendingApproval = drafts.some((d) => d.approval && d.approval.status !== "APPROVED");
  const errors = drafts.some((d) => d.issues.some((x) => x.level === "error"));
  const checks: { ok: boolean; text: string }[] = [
    { ok: !errors, text: errors ? "Kuch drafts mein zaroori issue hai — builder mein theek karo" : "Validation pass" },
    ...(pendingApproval ? [{ ok: false, text: "Client approval ka intezaar hai" }] : []),
    { ok: true, text: "Sab paused banega — kuch live nahi hoga" },
    { ok: false, text: "Payment method platform par set hona chahiye" },
  ];

  return (
    <section aria-label="Launch" className="flex flex-col gap-3 rounded-2xl border px-4 py-3.5">
      <h2 className="type-section-title">Safety check</h2>
      <ul className="flex flex-col gap-1.5 text-[0.8125rem]">
        {checks.map((c) => (
          <li key={c.text} className="flex items-center gap-2">
            <span className={cn("grid size-5 shrink-0 place-items-center rounded-full", c.ok ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}>
              {c.ok ? <Check className="size-3" strokeWidth={3} aria-hidden /> : <AlertTriangle className="size-3" aria-hidden />}
            </span>
            {c.text}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Button className="rounded-full" disabled={!ready.length || pending} onClick={() => onLaunch(blocked.length ? ready.map((d) => d.draftId) : undefined)}>
            {pending ? <Loader2 className="animate-spin" /> : <Rocket />}
            Paused mein launch karo
          </Button>
          {blocked.length > 0 && ready.length > 0 && (
            <span className="text-xs text-muted-foreground">
              Sirf {ready.map((d) => platformName(d.platform)).join(", ")} jayega; baaki theek hone ke baad.
            </span>
          )}
        </div>
      )}
    </section>
  );
}
