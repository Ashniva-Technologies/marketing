"use client";

import type { AgentQuestion, AgentRunDto } from "@ashniva/shared";
import { Ban, MessageSquarePlus, Sparkles } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgentController, useAgentRuns, type AgentController } from "@/lib/campaign-agent-queries";
import { AgentChat } from "./agent-chat";
import { AgentMotion } from "./agent-motion";
import { AgentStepper } from "./agent-stepper";
import { agentHref, taraMood } from "./agent-ui";
import { BriefFacts } from "./brief-facts";
import { BuildProgress } from "./build-progress";
import { LaunchPanel } from "./launch-panel";
import { PlanCard } from "./plan-card";
import { ReviewBoard } from "./review-board";
import { RunList } from "./run-list";
import { TaraAvatar } from "./tara-avatar";

/** The full agent page: chat on the left, the live board (brief → plan → build → review → launch) on the right. */
export function AgentWorkspace() {
  const { workspace, org, can } = useWorkspace();
  const ws = workspace.id;
  const canEdit = can("campaigns:edit") && !org.locked;
  const router = useRouter();
  const params = useSearchParams();
  const urlRun = params.get("run");
  const [runId, setRunId] = useState(urlRun);
  const [seenUrlRun, setSeenUrlRun] = useState(urlRun);
  if (urlRun !== seenUrlRun) {
    setSeenUrlRun(urlRun);
    setRunId(urlRun);
  }
  const ctl = useAgentController(ws, runId, {
    onCreated: (id) => {
      setRunId(id);
      router.replace(agentHref(ws, id), { scroll: false });
    },
  });
  const runs = useAgentRuns(ws);
  const [editingPlan, setEditingPlan] = useState(false);
  const board = useRef<HTMLElement>(null);
  const run = ctl.run;

  const startNew = () => {
    setRunId(null);
    setEditingPlan(false);
    router.replace(agentHref(ws), { scroll: false });
  };
  const showBoard = () => board.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <AgentMotion>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3 animate-rise">
          <div className="flex items-center gap-3.5">
            <TaraAvatar size="lg" mood={taraMood(run, ctl.pendingAction !== null)} />
            <div className="min-w-0">
              <h1 className="type-page-title">Ashniva · AI Campaign Agent</h1>
              <p className="mt-0.5 text-[0.9375rem] text-muted-foreground">Batao kya chalana hai — Ashniva har platform par campaign, ad set aur ads bana degi.</p>
            </div>
          </div>
          <AgentStepper run={run} />
        </header>

        <div className="flex flex-col gap-4.5 lg:flex-row lg:items-start">
          <section
            aria-label="Chat"
            className="surface-card flex h-[min(720px,calc(100svh-9rem))] min-h-[480px] w-full min-w-0 flex-col overflow-hidden rounded-[20px] lg:sticky lg:top-20 lg:h-[calc(100svh-11rem)] lg:max-w-[470px] lg:flex-[1_1_400px]"
          >
            <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
              <span className="truncate text-sm font-bold">{run?.title || "Naya brief"}</span>
              {runId && (
                <Button size="xs" variant="ghost" onClick={startNew}>
                  <MessageSquarePlus /> Naya run
                </Button>
              )}
            </div>
            {runId && ctl.query.isPending ? (
              <div className="flex flex-col gap-3 p-4">
                <Skeleton className="h-16 w-3/4 rounded-2xl" />
                <Skeleton className="ml-auto h-12 w-2/3 rounded-2xl" />
                <Skeleton className="h-24 w-4/5 rounded-2xl" />
              </div>
            ) : (
              <AgentChat
                key={runId ?? "new"}
                run={runId ? run : null}
                canEdit={canEdit}
                pendingAction={ctl.pendingAction}
                pendingText={ctl.pendingText}
                onSend={ctl.send}
                onAnswer={ctl.answer}
                onApprovePlan={ctl.build}
                onEditPlan={() => {
                  setEditingPlan(true);
                  showBoard();
                }}
                onLaunch={() => ctl.launch()}
                onRetry={ctl.retry}
                onShowBoard={showBoard}
                error={ctl.error}
              />
            )}
          </section>

          <section
            ref={board}
            aria-label="Live board"
            aria-busy={ctl.pendingAction !== null || run?.status === "BUILDING"}
            className="surface-card relative min-h-[480px] min-w-0 scroll-mt-20 overflow-hidden rounded-[20px] p-5 sm:p-5.5 lg:min-h-[720px] lg:flex-[999_1_560px]"
          >
            {runId && ctl.query.isError ? (
              <ErrorState message={ctl.query.error.message} onRetry={() => ctl.query.refetch()} />
            ) : runId && !run ? (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-6 w-56" />
                <Skeleton className="h-40 rounded-2xl" />
                <Skeleton className="h-24 rounded-2xl" />
              </div>
            ) : (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={run ? `${run.id}:${boardStage(run)}` : "empty"}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  className="flex flex-col gap-6"
                >
                  {run ? (
                    <Board
                      run={run}
                      ctl={ctl}
                      canEdit={canEdit}
                      workspaceId={ws}
                      currency={run.brief.currency ?? workspace.currency}
                      brand={workspace.name}
                      editingPlan={editingPlan}
                      setEditingPlan={setEditingPlan}
                    />
                  ) : (
                    <Welcome canEdit={canEdit} />
                  )}
                  <RunList runs={runs.data} loading={runs.isPending} currentId={runId} hrefFor={(id) => agentHref(ws, id)} className="border-t pt-5" />
                </motion.div>
              </AnimatePresence>
            )}
          </section>
        </div>
      </div>
    </AgentMotion>
  );
}

/** Which board is showing; the board cross-fades when this changes. */
function boardStage(run: AgentRunDto) {
  if (run.status === "ASKING") return "brief";
  if (run.status === "PLANNED") return "plan";
  if (run.status === "BUILDING") return "build";
  return "review";
}

function Welcome({ canEdit }: { canEdit: boolean }) {
  const steps = [
    ["Brief", "Simple bhasha mein batao: kya bechna hai, kahan, kitna budget."],
    ["Sawaal", "Ashniva sirf zaroori cheezein poochegi, chips ke saath."],
    ["Plan", "Platforms, budget split aur structure — aap badal sakte ho."],
    ["Build + Review", "Har platform par draft banenge, har choice ke saath 'kyun?'."],
    ["Launch", "Aapke approve karne par sab paused mein banega."],
  ];
  return (
    <div className="flex flex-col gap-4">
      <h2 className="type-section-title inline-flex items-center gap-2">
        <Sparkles className="size-4 text-primary" aria-hidden /> Ashniva kaise kaam karti hai
      </h2>
      <ol className="stagger grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {steps.map(([t, d], i) => (
          <li key={t} className="rounded-2xl bg-muted px-3.5 py-3">
            <div className="text-xs font-bold text-primary-ink">
              {i + 1}. {t}
            </div>
            <div className="mt-0.5 text-[0.8125rem] text-muted-foreground">{d}</div>
          </li>
        ))}
      </ol>
      {!canEdit && <p className="rounded-xl bg-warning-soft px-3 py-2 text-[0.8125rem]">Campaign banane ke liye &quot;campaigns:edit&quot; permission chahiye. Aap purane runs dekh sakte ho.</p>}
    </div>
  );
}

function Board({
  run,
  ctl,
  canEdit,
  workspaceId,
  currency,
  brand,
  editingPlan,
  setEditingPlan,
}: {
  run: AgentRunDto;
  ctl: AgentController;
  canEdit: boolean;
  workspaceId: string;
  currency: string;
  brand: string;
  editingPlan: boolean;
  setEditingPlan: (v: boolean) => void;
}) {
  const s = run.status;
  const lastQuestions = run.messages.findLast((m) => m.kind === "questions");
  const asking = s === "ASKING" && Array.isArray(lastQuestions?.data) ? (lastQuestions.data as AgentQuestion[]).map((q) => q.field) : [];
  const platforms = run.plan?.allocations.map((a) => a.platform) ?? [];
  const cancellable = canEdit && (s === "ASKING" || s === "PLANNED" || s === "REVIEW");

  return (
    <>
      {cancellable && (
        <div className="-mb-3 flex justify-end">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="xs" variant="ghost" className="text-muted-foreground" disabled={ctl.pendingAction !== null}>
                <Ban /> Run band karo
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Ye run band karein?</AlertDialogTitle>
                <AlertDialogDescription>Ashniva is run par aage kaam nahi karegi. Jo drafts ban chuke hain wo builder mein rahenge; kuch launch nahi hoga.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Rehne do</AlertDialogCancel>
                <AlertDialogAction onClick={ctl.cancel}>Band karo</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

      {s === "CANCELLED" && <p className="rounded-xl bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">Ye run band kar diya gaya. Naya brief likhkar dobara shuru karo.</p>}
      {s === "FAILED" && run.error && (
        <div className="flex flex-col gap-2 rounded-2xl border border-primary/25 bg-primary-soft px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5">
            <TaraAvatar size="sm" mood="sorry" float={false} />
            <b>Kuch gadbad ho gayi</b>
          </div>
          <p>{run.error}</p>
          {ctl.retry && canEdit && (
            <Button size="sm" variant="secondary" className="self-start rounded-full" onClick={ctl.retry} disabled={ctl.pendingAction !== null}>
              Main theek kar deti hoon
            </Button>
          )}
        </div>
      )}

      {(s === "ASKING" || (!run.plan && s !== "BUILDING")) && <BriefFacts brief={run.brief} asking={asking} currency={currency} />}

      {run.plan && (s === "PLANNED" || (s === "FAILED" && !run.review)) && (
        <PlanCard
          plan={run.plan}
          currency={currency}
          period={run.brief.budget?.period}
          canEdit={canEdit}
          active={s === "PLANNED"}
          pending={ctl.pendingAction === "build" ? "build" : ctl.pendingAction === "plan" ? "plan" : null}
          editing={editingPlan}
          onEditingChange={setEditingPlan}
          onApprove={ctl.build}
          onChange={(body) => {
            void ctl.changePlan(body).then(
              () => setEditingPlan(false),
              () => undefined,
            );
          }}
        />
      )}

      {s === "BUILDING" && <BuildProgress platforms={platforms} steps={ctl.steps} building />}

      {run.review && (s === "REVIEW" || s === "LAUNCHING" || s === "DONE" || s === "FAILED") && (
        <>
          {(s === "LAUNCHING" || s === "DONE" || run.launch?.length) && (
            <LaunchPanel review={run.review} results={run.launch} status={s} workspaceId={workspaceId} canEdit={canEdit} pending={ctl.pendingAction === "launch"} onLaunch={ctl.launch} />
          )}
          <ReviewBoard
            review={run.review}
            workspaceId={workspaceId}
            brand={brand}
            canEdit={canEdit}
            active={s === "REVIEW"}
            regenerating={ctl.regenerating}
            onRegenerate={ctl.regenerate}
          />
          {s === "REVIEW" && (
            <LaunchPanel review={run.review} results={null} status={s} workspaceId={workspaceId} canEdit={canEdit} pending={ctl.pendingAction === "launch"} onLaunch={ctl.launch} />
          )}
        </>
      )}
    </>
  );
}
