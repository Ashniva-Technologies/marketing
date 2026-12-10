"use client";

import { isPlatformShown } from "@ashniva/shared";
import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FxNote } from "@/components/campaigns/fx-note";
import { AiInsights } from "@/components/dashboard/ai-insights";
import { GetStarted } from "@/components/dashboard/get-started";
import { KpiCard, KpiCardSkeleton } from "@/components/dashboard/kpi-card";
import { PerformanceChart } from "@/components/dashboard/performance-chart";
import { PlatformBreakdown } from "@/components/dashboard/platform-breakdown";
import { ProfitCard } from "@/components/dashboard/profit-card";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { TodayList } from "@/components/dashboard/today-list";
import { TopCampaigns } from "@/components/dashboard/top-campaigns";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { timeAgo } from "@/lib/format";
import { useOverview } from "@/lib/queries";
import { cn } from "@/lib/utils";

const KPIS = [
  { metric: "spend", hint: "Total amount spent across all connected ad accounts." },
  { metric: "conversionValue", hint: "Purchase value attributed by each platform's own conversion tracking." },
  { metric: "roas", hint: "Return on ad spend: revenue divided by spend." },
  { metric: "conversions", hint: "Purchases and leads reported by the ad platforms." },
  { metric: "cpa", hint: "Average cost per conversion." },
  { metric: "ctr", hint: "Click-through rate: clicks divided by impressions." },
  { metric: "cpc", hint: "Average cost per click." },
  { metric: "impressions", hint: "Number of times your ads were shown." },
] as const;

/** The API sends its top six by spend; hidden platforms are dropped here too, in case any slip through. */
const TOP_CAMPAIGNS = 6;

export default function OverviewPage() {
  const { workspace } = useWorkspace();
  const overview = useOverview(workspace.id);
  const data = overview.data;
  const empty = data && data.accounts.total === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Performance across every connected ad account in this workspace."
        actions={
          !empty && (
            <>
              {data && <SyncStatus failing={data.accounts.failing} lastSyncedAt={data.lastSyncedAt} workspaceId={workspace.id} />}
              <DateRangePicker />
            </>
          )
        }
      />

      {overview.isError ? (
        <Card>
          <ErrorState message={overview.error.message} onRetry={() => overview.refetch()} />
        </Card>
      ) : !data ? (
        <OverviewSkeleton />
      ) : empty ? (
        <GetStarted />
      ) : (
        <div className={cn("space-y-5 transition-opacity duration-300 sm:space-y-6", overview.isPlaceholderData && "opacity-60")}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,400px),1fr))] items-start gap-5 empty:hidden">
            <TodayList />
            <SetupChecklist hasCampaigns={data.topCampaigns.length > 0 || data.totals.spend > 0} />
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-3.5">
            {KPIS.map((k, i) => (
              <KpiCard
                key={k.metric}
                metric={k.metric}
                hint={k.hint}
                totals={data.totals}
                previous={data.previous}
                series={data.timeseries}
                currency={data.currency}
                style={{ "--i": i } as React.CSSProperties}
              />
            ))}
          </div>
          <FxNote fx={data.fx} className="-mt-2" />

          <ProfitCard totals={data.totals} previous={data.previous} currency={data.currency} />

          <PerformanceChart series={data.timeseries} currency={data.currency} />

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
            <PlatformBreakdown rows={data.byPlatform.filter((row) => isPlatformShown(row.platform))} currency={data.currency} />
            <TopCampaigns campaigns={data.topCampaigns.filter((campaign) => isPlatformShown(campaign.platform)).slice(0, TOP_CAMPAIGNS)} workspaceId={workspace.id} currency={data.currency} />
          </div>

          <AiInsights />
        </div>
      )}
    </div>
  );
}

function SyncStatus({ failing, lastSyncedAt, workspaceId }: { failing: number; lastSyncedAt: string | null; workspaceId: string }) {
  if (failing > 0) {
    return (
      <Link
        href={`/w/${workspaceId}/integrations`}
        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-warning-soft px-3 text-[0.8125rem] font-semibold text-warning transition-shadow hover:shadow-soft-1 focus-visible:ring-3 focus-visible:ring-ring/45 focus-visible:outline-none"
      >
        <AlertTriangle className="size-3.5" />
        {failing} {failing === 1 ? "integration needs" : "integrations need"} attention
      </Link>
    );
  }
  if (!lastSyncedAt) return null;
  return (
    <span className="inline-flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
      <span aria-hidden className="size-[7px] rounded-full bg-success" />
      Synced {timeAgo(lastSyncedAt)}
    </span>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading overview">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-3.5">
        {Array.from({ length: 8 }).map((_, i) => (
          <KpiCardSkeleton key={i} />
        ))}
      </div>
      <Skeleton className="h-[400px] rounded-xl" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <Skeleton className="h-[360px] rounded-xl" />
        <Skeleton className="h-[360px] rounded-xl" />
      </div>
    </div>
  );
}
