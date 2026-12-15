"use client";

import { isPlatform, isPlatformShown, type Platform, type Values } from "@ashniva/shared";
import { ArrowLeft, WandSparkles } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { CampaignBuilder } from "@/components/builder/campaign-builder";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NoAccess } from "@/components/settings/no-access";
import { Skeleton } from "@/components/ui/skeleton";
import { useDraft } from "@/lib/queries";

export default function NewCampaignPage() {
  return (
    <Suspense>
      <NewCampaign />
    </Suspense>
  );
}

function presetFrom(params: { get(name: string): string | null; entries(): IterableIterator<[string, string]> }): { platform: Platform; setup: Values } | null {
  const platform = params.get("platform");
  if (!isPlatform(platform) || !isPlatformShown(platform)) return null;
  const setup: Values = {};
  for (const [key, value] of params.entries()) {
    if (key === "platform" || key === "draft") continue;
    setup[key] = value;
  }
  return { platform, setup };
}

function NewCampaign() {
  const { workspace, can } = useWorkspace();
  const params = useSearchParams();
  // Read once: the builder updates ?draft= itself after the first autosave.
  const [draftId] = useState(() => params.get("draft"));
  const preset = presetFrom(params);
  const draft = useDraft(workspace.id, draftId);

  // Viewers (Analyst, Client) can look at campaigns but not build them.
  if (!can("campaigns:edit")) {
    return (
      <div className="space-y-6">
        <PageHeader title="Create campaign" description="Build a campaign on any connected platform.">
          <Link href={`/w/${workspace.id}/campaigns`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Campaigns
          </Link>
        </PageHeader>
        <NoAccess what="campaigns" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={draftId ? "Edit draft campaign" : "Create campaign"}
        description="The same options as each platform's own ads manager, with a live preview and AI help."
        actions={
          !draftId && can("campaigns:edit") ? (
            <Button asChild variant="secondary">
              <Link href={`/w/${workspace.id}/agent`}>
                <WandSparkles /> Build with AI
              </Link>
            </Button>
          ) : undefined
        }
      >
        <Link href={`/w/${workspace.id}/campaigns`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Campaigns
        </Link>
      </PageHeader>
      {draftId && draft.isError ? (
        <Card><ErrorState message={draft.error.message} /></Card>
      ) : draftId && !draft.data ? (
        <Skeleton className="h-[560px] rounded-xl" />
      ) : (
        <CampaignBuilder initial={draft.data ?? null} preset={preset} />
      )}
    </div>
  );
}
