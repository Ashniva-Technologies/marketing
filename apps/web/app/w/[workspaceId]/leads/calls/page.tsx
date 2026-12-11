"use client";

import { ArrowLeft, Phone } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { CallCampaigns, CallList, CallSetup, CallsIntro } from "@/components/leads/call-tracking";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented, segmentedItemClass } from "@/components/ui/segmented";
import { useCallProvider } from "@/lib/call-tracking-queries";

export default function CallsPage() {
  return (
    <Suspense>
      <Calls />
    </Suspense>
  );
}

function Calls() {
  const { workspace, can } = useWorkspace();
  const params = useSearchParams();
  const provider = useCallProvider(workspace.id);
  const [tab, setTab] = useState<"calls" | "setup">(params.get("tab") === "setup" ? "setup" : "calls");
  const connected = provider.data?.connected;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Calls"
        description="Phone calls to your tracking numbers: where each came from, whether it was answered, the recording and the AI's read of it."
        actions={tab === "calls" && <DateRangePicker />}
      >
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 w-fit text-muted-foreground hover:text-foreground">
          <Link href={`/w/${workspace.id}/leads`}><ArrowLeft /> Leads</Link>
        </Button>
      </PageHeader>
      <Segmented className="w-fit" role="group" aria-label="Calls view">
        {(["calls", "setup"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} className={segmentedItemClass} onClick={() => setTab(t)}>
            {t === "calls" ? "Calls" : "Setup"}
          </button>
        ))}
      </Segmented>
      {tab === "setup" ? (
        <CallSetup />
      ) : provider.data && !connected ? (
        <Card>
          <EmptyState icon={Phone} title="Call tracking isn't set up" description="Connect Exotel or Twilio and add tracking numbers to see every call from your ads, with recordings and AI scores." />
          {can("integrations:manage") && <div className="flex justify-center pb-6"><Button onClick={() => setTab("setup")}>Set up call tracking</Button></div>}
        </Card>
      ) : (
        <>
          <CallList initialCallId={params.get("call")} />
          <CallCampaigns workspaceId={workspace.id} />
          <CallsIntro />
        </>
      )}
    </div>
  );
}
