"use client";

import { PLATFORM_INFO, isPlatformShown, type AuditLogDTO, type CampaignRowDTO } from "@ashniva/shared";
import { ArrowLeft, Eye, History, Pencil } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { AdPreviews } from "@/components/campaigns/ad-previews";
import { BudgetDialog } from "@/components/campaigns/budget-dialog";
import { CampaignInsights } from "@/components/campaigns/campaign-insights";
import { FatiguedAds } from "@/components/creatives/fatigued-ads";
import { useSetCampaignStatus } from "@/components/campaigns/use-campaign-actions";
import { PerformanceChart } from "@/components/dashboard/performance-chart";
import { StatusDot } from "@/components/metrics";
import { PlatformIcon } from "@/components/platform-icon";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MuteAlertsButton } from "@/components/campaigns/mute-alerts-button";
import { dateTime, humanize, initials, longDate, money, multiple, number, percent, timeAgo } from "@/lib/format";
import { useCampaign } from "@/lib/queries";
import { cn } from "@/lib/utils";

export default function CampaignDetailPage() {
  const { campaignId } = useParams<{ campaignId: string }>();
  const { workspace, can } = useWorkspace();
  const query = useCampaign(workspace.id, campaignId);
  const setStatus = useSetCampaignStatus(workspace.id);
  const [editing, setEditing] = useState<CampaignRowDTO | null>(null);
  const [tab, setTab] = useState("groups");
  const [previewAd, setPreviewAd] = useState<string | null>(null);
  const back = (
    <div className="animate-rise">
      <Button asChild variant="ghost" size="sm" className="-ml-2.5 text-muted-foreground hover:text-foreground">
        <Link href={`/w/${workspace.id}/campaigns`}>
          <ArrowLeft /> Campaigns
        </Link>
      </Button>
    </div>
  );

  if (query.isError) {
    return (
      <div className="space-y-6">
        {back}
        <Card>
          <ErrorState message={query.error.message} onRetry={() => query.refetch()} />
        </Card>
      </div>
    );
  }
  if (!query.data) return <DetailSkeleton back={back} />;

  const { campaign: c, timeseries, adGroups, ads, activity, fx } = query.data;
  if (!isPlatformShown(c.platform)) {
    return (
      <div className="space-y-6">
        {back}
        <Card>
          <EmptyState icon={Eye} title="This campaign is not available" description="It belongs to a platform that is not shown in this workspace." />
        </Card>
      </div>
    );
  }
  const terms = PLATFORM_INFO[c.platform].terms;
  // Some platforms keep the budget on each ad group instead of the campaign.
  const groupBudget = adGroups.reduce((sum, g) => sum + (g.dailyBudget ?? 0), 0);
  const perDay = (v: number) => `${money(v, c.currency, { decimals: Number.isInteger(v) ? 0 : 2 })}/day`;
  const budgetLabel = c.dailyBudget != null ? perDay(c.dailyBudget) : groupBudget > 0 ? `${perDay(groupBudget)} across ${terms.adGroup.toLowerCase()}s` : "not set";
  const editable = can("campaigns:edit") && (c.status === "ACTIVE" || c.status === "PAUSED");
  const m = c.metrics;
  // Counts follow the workspace's number style; money stays in what the account bills in.
  const ws = workspace.currency;
  const count = (v: number | null, decimals = 0) => number(v, { decimals, currency: ws });

  return (
    <div className={cn("space-y-6", query.isPlaceholderData && "opacity-70 transition-opacity")}>
      {back}

      <div className="-mt-3 flex flex-col gap-4 animate-rise xl:flex-row xl:items-end xl:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <PlatformIcon platform={c.platform} size="lg" className="mt-1 shadow-soft-1" />
          <div className="min-w-0 space-y-2">
            <h1 className="text-[clamp(1.375rem,2.6vw,1.75rem)] leading-tight font-extrabold tracking-[-0.02em] break-words">{c.name}</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
              <StatusDot status={c.status} />
              <span>{PLATFORM_INFO[c.platform].name}</span>
              <span className="text-muted-foreground/40">•</span>
              <span>{c.adAccount.name}</span>
              {c.objective && (
                <>
                  <span className="text-muted-foreground/40">•</span>
                  <span>{humanize(c.objective)}</span>
                </>
              )}
              {c.startDate && (
                <>
                  <span className="text-muted-foreground/40">•</span>
                  <span>Started {longDate(c.startDate)}</span>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {editable && (
            <label className="flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-input bg-card px-3.5 text-sm font-semibold shadow-soft-1 transition-shadow hover:shadow-soft-2">
              <Switch
                checked={c.status === "ACTIVE"}
                onCheckedChange={(on) => setStatus.mutate({ id: c.id, name: c.name, status: on ? "ACTIVE" : "PAUSED" })}
              />
              {c.status === "ACTIVE" ? "Active" : "Paused"}
            </label>
          )}
          {editable && (
            <Button variant="outline" onClick={() => setEditing(c)}>
              <Pencil /> Budget: {budgetLabel}
            </Button>
          )}
          <MuteAlertsButton campaignId={c.id} />
          <DateRangePicker />
        </div>
      </div>

      <div className="stagger grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-6">
        {[
          ["Spend", money(m.spend, c.currency), c.converted ? `≈ ${money(c.converted.spend, ws)}` : null],
          ["Impressions", count(m.impressions), null],
          ["Clicks", count(m.clicks), null],
          ["CTR", percent(m.ctr), null],
          ["Conversions", count(m.conversions, 1), null],
          ["ROAS", multiple(m.roas), null],
        ].map(([label, value, approx]) => (
          <div key={label} className="surface-card lift min-w-0 px-4 py-3.5">
            <div className="text-[0.8125rem] font-semibold text-muted-foreground">{label}</div>
            <div className="mt-0.5 truncate text-[1.375rem] leading-tight font-extrabold tracking-[-0.02em] tabular">{value}</div>
            {approx && <div className="truncate text-xs text-muted-foreground tabular" title={`In ${ws} at daily ECB rates`}>{approx}</div>}
          </div>
        ))}
      </div>
      {c.currency !== ws && (
        <p className="-mt-2 text-xs text-muted-foreground">
          This ad account bills in {c.currency}, so amounts on this page are in {c.currency}.
          {fx?.conversion === "converted" && ` Converted ${ws} figures use daily ECB rates.`}
          {fx?.conversion === "unavailable" && ` Exchange rates are unavailable right now, so there is no ${ws} equivalent.`}
        </p>
      )}

      <PerformanceChart series={timeseries} currency={c.currency} />

      <CampaignInsights campaignId={c.id} />
      <FatiguedAds campaignId={c.id} />

      <Tabs value={tab} onValueChange={setTab} className="gap-4 animate-rise">
        <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
        <TabsList>
          <TabsTrigger value="groups">
            {terms.adGroup}s <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[0.6875rem] tabular">{adGroups.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="ads">
            {terms.ad}s <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[0.6875rem] tabular">{ads.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="preview">
            <Eye className="size-3.5" /> How it looks
          </TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        </div>

        <TabsContent value="groups">
          <Card className="gap-0 overflow-hidden py-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">{terms.adGroup}</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">{terms.ad}s</TableHead>
                  <TableHead className="text-right">Spend</TableHead>
                  <TableHead className="text-right">Clicks</TableHead>
                  <TableHead className="text-right">CTR</TableHead>
                  <TableHead className="text-right">Conv.</TableHead>
                  <TableHead className="text-right">Cost / conv.</TableHead>
                  <TableHead className="pr-5 text-right">ROAS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {adGroups.map((g) => (
                  <TableRow key={g.id}>
                    <TableCell className="pl-5 font-semibold">{g.name}</TableCell>
                    <TableCell><StatusDot status={g.status} /></TableCell>
                    <TableCell className="text-right tabular">{g.adCount}</TableCell>
                    <TableCell className="text-right font-medium tabular">{money(g.metrics.spend, c.currency)}</TableCell>
                    <TableCell className="text-right tabular">{count(g.metrics.clicks)}</TableCell>
                    <TableCell className="text-right tabular">{percent(g.metrics.ctr)}</TableCell>
                    <TableCell className="text-right tabular">{count(g.metrics.conversions, 1)}</TableCell>
                    <TableCell className="text-right tabular">{money(g.metrics.cpa, c.currency, { decimals: 0 })}</TableCell>
                    <TableCell className="pr-5 text-right tabular">{multiple(g.metrics.roas)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="ads">
          <Card className="gap-0 overflow-hidden py-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">{terms.ad}</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Spend</TableHead>
                  <TableHead className="text-right">Impr.</TableHead>
                  <TableHead className="text-right">CTR</TableHead>
                  <TableHead className="text-right">Conv.</TableHead>
                  <TableHead className="text-right">ROAS</TableHead>
                  <TableHead className="pr-5"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ads.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="max-w-[420px] pl-5">
                      <div className="truncate font-semibold">{a.name}</div>
                      {a.headline && <div className="truncate text-xs text-muted-foreground">“{a.headline}”</div>}
                    </TableCell>
                    <TableCell><StatusDot status={a.status} /></TableCell>
                    <TableCell className="text-right font-medium tabular">{money(a.metrics.spend, c.currency)}</TableCell>
                    <TableCell className="text-right tabular">{count(a.metrics.impressions)}</TableCell>
                    <TableCell className="text-right tabular">{percent(a.metrics.ctr)}</TableCell>
                    <TableCell className="text-right tabular">{count(a.metrics.conversions, 1)}</TableCell>
                    <TableCell className="text-right tabular">{multiple(a.metrics.roas)}</TableCell>
                    <TableCell className="pr-5 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setPreviewAd(a.id);
                          setTab("preview");
                        }}
                      >
                        <Eye /> Preview
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="preview">
          <AdPreviews ads={ads} campaign={c} brand={workspace.name} workspaceId={workspace.id} selected={previewAd} onSelect={setPreviewAd} />
        </TabsContent>

        <TabsContent value="activity">
          <Card className="gap-0 py-2">
            {activity.length === 0 ? (
              <EmptyState icon={History} title="No changes yet" description="Status and budget changes made here will appear in this timeline." />
            ) : (
              <ActivityList items={activity} />
            )}
          </Card>
        </TabsContent>
      </Tabs>

      <BudgetDialog campaign={editing} workspaceId={workspace.id} onOpenChange={(o) => !o && setEditing(null)} />
    </div>
  );
}

const ACTION_TEXT: Record<string, string> = {
  "campaign.paused": "paused this campaign",
  "campaign.activated": "activated this campaign",
  "campaign.budget_changed": "changed the daily budget",
  "campaign.created": "created this campaign in the campaign builder",
};

function ActivityList({ items }: { items: AuditLogDTO[] }) {
  return (
    <ol className="stagger divide-y">
      {items.map((a) => {
        const budget = a.changes?.dailyBudget;
        return (
          <li key={a.id} className="flex items-start gap-3 px-5 py-3.5">
            <Avatar className="size-8">
              <AvatarFallback className="bg-sky-soft text-[0.6875rem] font-bold text-sky-ink">
                {a.actor ? initials(a.actor.name) : "—"}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 text-sm">
              <span className="font-semibold">{a.actor?.name ?? "System"}</span>{" "}
              <span className="text-muted-foreground">{ACTION_TEXT[a.action] ?? a.action}</span>
              {budget && (
                <span className="text-muted-foreground">
                  {" "}from <span className="font-medium text-foreground tabular">{String(budget.from ?? "—")}</span> to{" "}
                  <span className="font-medium text-foreground tabular">{String(budget.to)}</span>
                </span>
              )}
              <div className="text-xs text-muted-foreground" title={dateTime(a.createdAt)}>
                {timeAgo(a.createdAt)}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function DetailSkeleton({ back }: { back: React.ReactNode }) {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading campaign">
      {back}
      <div className="flex items-center gap-4">
        <Skeleton className="size-10 rounded-xl" />
        <div className="space-y-2">
          <Skeleton className="h-7 w-72 max-w-[60vw]" />
          <Skeleton className="h-4 w-56 max-w-[50vw]" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-[76px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}
