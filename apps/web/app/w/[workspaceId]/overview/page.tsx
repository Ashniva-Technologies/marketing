"use client";

import { PLATFORM_INFO, defaultLayout, isPlatformShown, cardLabel, metricInfo, isDynamicKey, withExtras, type LayoutScope, type Platform } from "@ashniva/shared";
import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { FxNote } from "@/components/campaigns/fx-note";
import { CompareBar } from "@/components/dashboard/compare-bar";
import { AiInsights } from "@/components/dashboard/ai-insights";
import { GetStarted } from "@/components/dashboard/get-started";
import { KpiCard, KpiCardSkeleton } from "@/components/dashboard/kpi-card";
import { MetricPicker } from "@/components/dashboard/metric-picker";
import { PerformanceChart } from "@/components/dashboard/performance-chart";
import { PlatformBreakdown } from "@/components/dashboard/platform-breakdown";
import { ProfitCard } from "@/components/dashboard/profit-card";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { TodayList } from "@/components/dashboard/today-list";
import { TopCampaigns } from "@/components/dashboard/top-campaigns";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { timeAgo } from "@/lib/format";
import { useCompare, useDateRange } from "@/lib/date-range";
import { useOverview, useOverviewCatalog, useOverviewLayout, useSaveOverviewLayout } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** The API sends its top six by spend; hidden platforms are dropped here too, in case any slip through. */
const TOP_CAMPAIGNS = 6;

export default function OverviewPage() {
  const { workspace } = useWorkspace();
  const [platform, setPlatform] = useState<Platform | undefined>();
  const scope: LayoutScope = platform ?? "ALL";
  const savedLayout = useOverviewLayout(workspace.id, scope);
  const saveLayout = useSaveOverviewLayout(workspace.id, scope);
  const layout = savedLayout.data ?? defaultLayout(scope);
  const catalogExtras = useOverviewCatalog(workspace.id, scope).data ?? null;
  const overview = useOverview(workspace.id, platform, undefined, layout.cards);
  const cmp = useCompare();
  const current = useDateRange();
  const compareLabel = cmp.choice === "none" ? null : cmp.choice === "year" ? "same dates last year" : "previous period";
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
              <MetricPicker scope={scope} platformName={platform ? PLATFORM_INFO[platform].name : null} layout={layout} catalog={catalogExtras} saving={saveLayout.isPending} onSave={(next) => saveLayout.mutateAsync(next)} />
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
          <CompareBar platforms={data.availablePlatforms.filter(isPlatformShown)} platform={platform} onPlatformChange={setPlatform} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-3.5">
            {layout.cards.map((metric, i) => {
              const dyn = isDynamicKey(metric);
              const info = dyn ? { label: cardLabel(scope, metric, catalogExtras), hint: "Conversions of this conversion action or category, as Google counts them." } : metricInfo(scope, metric as never);
              return (
                <KpiCard
                  key={metric}
                  metric={metric}
                  scope={scope}
                  label={info.label}
                  hint={info.hint}
                  compareLabel={compareLabel}
                  totals={withExtras(data.totals, data.extras?.totals, scope)}
                  previous={withExtras(data.previous, data.extras?.previous, scope)}
                  series={data.timeseries}
                  currency={data.currency}
                  style={{ "--i": i } as React.CSSProperties}
                />
              );
            })}
          </div>
          {platform && (
            <p className="-mt-2 text-sm text-muted-foreground">
              Showing only <strong className="font-semibold text-foreground">{PLATFORM_INFO[platform].name}</strong>. Every number on this page is for this platform.
            </p>
          )}
          <FxNote fx={data.fx} className="-mt-2" />

          <ProfitCard totals={data.totals} previous={data.previous} currency={data.currency} showPrevious={cmp.choice !== "none"} />

          <PerformanceChart scope={scope} catalog={catalogExtras} options={layout.cards} initial={layout.graph} series={data.timeseries} currency={data.currency} range={{ from: current.from, to: current.to }} compare={compareLabel ? { series: data.previousTimeseries, label: compareLabel, range: data.compareRange } : null} />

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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-3.5">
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
