"use client";

import { ArrowRight, Radio } from "lucide-react";
import { useState } from "react";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { useConversions } from "@/components/conversions/api";
import { AudiencesCard } from "@/components/conversions/audiences-card";
import { GoogleConversionsCard } from "@/components/conversions/google-card";
import { LeadScoringCard } from "@/components/conversions/lead-scoring-card";
import { ConversionsHeader, ConversionsPanel } from "@/components/conversions/panel";
import { ConversionsWizard } from "@/components/conversions/wizard";
import { UpgradeCard } from "@/components/settings/upgrade-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { KpiTileSkeleton } from "@/components/ui/kpi-tile";
import { Skeleton } from "@/components/ui/skeleton";

const DESCRIPTION = "Send lead stages back to Meta, so it finds more people like your customers.";

/** The setup wizard until sending has been turned on; the live panel after that. */
export default function ConversionsPage() {
  const { workspace, org, can } = useWorkspace();
  const overview = useConversions(workspace.id);
  const google = overview.data?.available ? overview.data.google : undefined;
  return (
    <>
      <MetaConversions />
      {google && google.accounts.length > 0 && <div className="mt-5 sm:mt-6"><GoogleConversionsCard workspaceId={workspace.id} google={google} canConfigure={can("integrations:manage") && !org.locked} /></div>}
      {overview.data?.available && <div className="mt-5 sm:mt-6"><LeadScoringCard workspaceId={workspace.id} canConfigure={can("integrations:manage") && !org.locked} canRetrain={can("leads:manage") && !org.locked} /></div>}
      {overview.data?.available && <div className="mt-5 sm:mt-6"><AudiencesCard workspaceId={workspace.id} canConfigure={can("integrations:manage") && !org.locked} canSync={can("leads:manage") && !org.locked} /></div>}
    </>
  );
}

function MetaConversions() {
  const { workspace, org, can } = useWorkspace();
  const overview = useConversions(workspace.id);
  const [view, setView] = useState<"auto" | "setup">("auto");
  const data = overview.data;
  const canConfigure = can("integrations:manage") && !org.locked;

  // Anything already sent or switched on has a history worth showing.
  const started = Boolean(data?.destination && (data.destination.enabled || data.stats.lastSentAt || data.stats.failed));

  if (data && data.available && (view === "setup" || (!started && canConfigure))) {
    return <ConversionsWizard overview={data} onDone={() => setView("auto")} />;
  }
  if (data && data.available && data.destination && started) {
    return <ConversionsPanel overview={data} onSettings={() => setView("setup")} />;
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <ConversionsHeader title="Conversions" description={DESCRIPTION} />
      {overview.isError ? (
        <Card className="animate-rise"><ErrorState message={overview.error.message} onRetry={() => overview.refetch()} /></Card>
      ) : !data ? (
        <div className="space-y-5" role="status" aria-busy="true" aria-label="Loading conversions">
          <Skeleton className="h-[164px] rounded-xl" />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-3.5">
            {Array.from({ length: 4 }).map((_, i) => <KpiTileSkeleton key={i} />)}
          </div>
        </div>
      ) : !data.available ? (
        <div className="animate-rise" style={{ "--i": 1 } as React.CSSProperties}>
          <UpgradeCard feature="conversions_api" workspaceId={workspace.id} description="Report which leads were contacted, qualified or won, straight from your server to Meta." />
        </div>
      ) : (
        <Card className="items-center gap-2 px-5 py-10 text-center animate-rise" style={{ "--i": 1 } as React.CSSProperties}>
          <span className="mb-1.5 flex size-[52px] items-center justify-center rounded-2xl bg-primary-soft text-primary-ink shadow-soft-1">
            <Radio className="size-[22px]" aria-hidden />
          </span>
          <Badge variant="secondary" dot>Off</Badge>
          <h2 className="text-base font-bold">Not set up yet</h2>
          <p className="max-w-[340px] text-sm text-muted-foreground">An owner or admin can turn on the Conversions API for this workspace.</p>
          {canConfigure && (
            <Button className="mt-2" onClick={() => setView("setup")}>
              Set up <ArrowRight className="transition-transform group-hover/button:translate-x-0.5" />
            </Button>
          )}
        </Card>
      )}
    </div>
  );
}
