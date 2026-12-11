"use client";

import { Maximize2, MessageSquarePlus } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgentController } from "@/lib/campaign-agent-queries";
import { AgentChat } from "./agent-chat";
import { AgentMotion } from "./agent-motion";
import { agentHref, taraMood } from "./agent-ui";
import { TaraAvatar } from "./tara-avatar";

const storageKey = (ws: string) => `tara-run:${ws}`;

function readRun(ws: string): string | null {
  try {
    return sessionStorage.getItem(storageKey(ws));
  } catch {
    return null;
  }
}
function writeRun(ws: string, id: string | null) {
  try {
    if (id) sessionStorage.setItem(storageKey(ws), id);
    else sessionStorage.removeItem(storageKey(ws));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Floating Ashniva bubble (bottom-right) on every workspace page except the full agent page. Opens a right sheet with
 * a compact chat; the run carries over to the full page through "Poora page".
 */
export function AgentBubble() {
  const { workspace, can } = useWorkspace();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  if (!can("campaigns:edit")) return null;
  if (pathname === `/w/${workspace.id}/agent` || pathname.startsWith(`/w/${workspace.id}/agent/`)) return null;

  return (
    <AgentMotion>
      <Tooltip>
        <TooltipTrigger asChild>
          <motion.button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Ashniva se baat karo — AI Campaign Agent"
            aria-haspopup="dialog"
            aria-expanded={open}
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            className="fixed right-4 bottom-4 z-30 grid size-14 place-items-center rounded-full border border-primary/30 bg-card shadow-soft-3 outline-none focus-visible:ring-4 focus-visible:ring-ring/40 sm:right-6 sm:bottom-6 print:hidden"
          >
            <TaraAvatar size="md" />
          </motion.button>
        </TooltipTrigger>
        <TooltipContent side="left">Ashniva se campaign banwao</TooltipContent>
      </Tooltip>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-[min(30rem,100vw)] data-[side=right]:sm:max-w-[30rem]">
          {open && <BubbleChat onNavigate={() => setOpen(false)} />}
        </SheetContent>
      </Sheet>
    </AgentMotion>
  );
}

function BubbleChat({ onNavigate }: { onNavigate: () => void }) {
  const { workspace, org, can } = useWorkspace();
  const ws = workspace.id;
  const router = useRouter();
  const [runId, setRunIdState] = useState<string | null>(() => readRun(ws));
  const setRunId = (id: string | null) => {
    writeRun(ws, id);
    setRunIdState(id);
  };
  const ctl = useAgentController(ws, runId, { onCreated: setRunId });
  // A remembered run that no longer exists: start fresh instead of showing an error.
  const run = ctl.query.isError ? null : ctl.run;
  const full = agentHref(ws, run?.id ?? null);

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      onClickCapture={(e) => {
        if ((e.target as HTMLElement).closest("a[href]")) onNavigate();
      }}
    >
      <SheetHeader className="border-b px-5 pt-5 pb-3.5">
        <SheetTitle className="flex items-center gap-2.5 text-base">
          <TaraAvatar size="sm" mood={taraMood(run, ctl.pendingAction !== null)} />
          Ashniva · AI Campaign Agent
        </SheetTitle>
        <SheetDescription>Batao kya chalana hai — Ashniva Meta aur Google par campaign bana degi. Kuch bhi bina aapke approve kiye live nahi hoga.</SheetDescription>
        <div className="mt-1.5 flex items-center gap-1.5 pr-8">
          <Button size="xs" variant="outline" onClick={() => setRunId(null)} disabled={!runId}>
            <MessageSquarePlus /> Naya
          </Button>
          <Button size="xs" variant="ghost" asChild>
            <Link href={full}>
              <Maximize2 /> Poora page
            </Link>
          </Button>
        </div>
      </SheetHeader>
      <AgentChat
        key={runId ?? "new"}
        compact
        boardHref={full}
        run={run}
        canEdit={can("campaigns:edit") && !org.locked}
        pendingAction={ctl.pendingAction}
        pendingText={ctl.pendingText}
        onSend={ctl.send}
        onAnswer={ctl.answer}
        onApprovePlan={ctl.build}
        onEditPlan={() => {
          onNavigate();
          router.push(full);
        }}
        onLaunch={() => ctl.launch()}
        onRetry={ctl.retry}
        error={ctl.error}
      />
    </div>
  );
}
