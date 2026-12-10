"use client";

import { createSitePropertySchema, type HeatmapAdFilter } from "@ashniva/shared";
import { Globe } from "lucide-react";
import { useState } from "react";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { AiSummaryCard } from "@/components/site/ai-summary-card";
import { ExperienceView, HeatmapView } from "@/components/site/behaviour-views";
import { CallsCard } from "@/components/site/calls-views";
import { AttributionView, CohortsView, InsightsCard, LeakCard, MismatchCard } from "@/components/site/insight-views";
import { FormsView, ReplaysView } from "@/components/site/forms-replay-views";
import { WorkspaceMultiTouch } from "@/components/site/multitouch-views";
import { FunnelView, InstallView, OverviewView, RealtimeView } from "@/components/site/site-views";
import { TagYourAdsCard } from "@/components/site/utm-views";
import { ExperimentsView } from "@/components/site/experiments-views";
import { BotFilteredNote, ServerSideCard } from "@/components/site/server-side-views";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toastError } from "@/lib/forms";
import { useSiteCallsReport } from "@/lib/site-calls-queries";
import { useSiteAttribution, useSiteCohorts, useSiteExperience, useSiteForms, useSiteInsights, useSiteLeak, useSiteMismatch, useSiteUntagged, useSiteHeatmap, useSiteReplays, useSiteMutations, useSiteOverview, useSiteProperties, useSiteRealtime } from "@/lib/site-queries";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "realtime", label: "Live" },
  { id: "funnel", label: "Funnels" },
  { id: "heatmap", label: "Clicks & scroll" },
  { id: "experience", label: "Problems & speed" },
  { id: "attribution", label: "Ads & leads" },
  { id: "cohorts", label: "Returning" },
  { id: "forms", label: "Forms" },
  { id: "replay", label: "Recordings" },
  { id: "experiments", label: "Experiments" },
  { id: "install", label: "Install & goals" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function SitePage() {
  const { workspace, can } = useWorkspace();
  const sites = useSiteProperties(workspace.id);
  const [chosen, setChosen] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const property = sites.data?.find((s) => s.id === chosen) ?? sites.data?.[0];
  const overview = useSiteOverview(workspace.id, tab === "overview" ? property?.id : undefined);
  const [heatPath, setHeatPath] = useState<string | undefined>();
  const [device, setDevice] = useState("all");
  const [adFilter, setAdFilter] = useState<HeatmapAdFilter>({});
  const heatmap = useSiteHeatmap(workspace.id, tab === "heatmap" ? property?.id : undefined, heatPath, device, adFilter);
  const experience = useSiteExperience(workspace.id, tab === "experience" ? property?.id : undefined);
  const [formPick, setFormPick] = useState<{ path: string; form: string } | null>(null);
  const forms = useSiteForms(workspace.id, tab === "forms" ? property?.id : undefined, formPick);
  const replays = useSiteReplays(workspace.id, tab === "replay" ? property?.id : undefined);
  const insights = useSiteInsights(workspace.id, tab === "overview" ? property?.id : undefined);
  const leak = useSiteLeak(workspace.id, tab === "attribution" ? property?.id : undefined);
  const mismatch = useSiteMismatch(workspace.id, tab === "attribution" ? property?.id : undefined);
  const untagged = useSiteUntagged(workspace.id, tab === "attribution" ? property?.id : undefined);
  const attribution = useSiteAttribution(workspace.id, tab === "attribution" ? property?.id : undefined);
  const callsReport = useSiteCallsReport(workspace.id, tab === "attribution" ? property?.id : undefined);
  const cohorts = useSiteCohorts(workspace.id, tab === "cohorts" ? property?.id : undefined);
  const realtime = useSiteRealtime(workspace.id, tab === "realtime" ? property?.id : undefined);
  const canManage = can("integrations:manage");

  if (sites.isError) return <Card><ErrorState message={sites.error.message} onRetry={() => sites.refetch()} /></Card>;
  if (!sites.data) return <LoadingState label="Loading site analytics" />;
  if (!property) return <FirstSite workspaceId={workspace.id} canManage={canManage} />;

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Site analytics"
        description="What visitors do on your website, from the ad click to the form."
        actions={
          <>
            {sites.data.length > 1 && (
              <select aria-label="Website" value={property.id} onChange={(e) => setChosen(e.target.value)} className="h-10 rounded-lg border border-input bg-card px-3 text-sm font-medium">
                {sites.data.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.domain}</option>)}
              </select>
            )}
            {tab !== "realtime" && tab !== "install" && tab !== "experiments" && <DateRangePicker />}
          </>
        }
      />
      <Tabs value={tab} onValueChange={(v) => { setTab(v as Tab); }}>
        <div className="-mx-1 max-w-full overflow-x-auto px-1 pb-1"><TabsList className="max-w-none">{TABS.map((t) => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}</TabsList></div>
      </Tabs>
      {tab === "overview" && <AiSummaryCard key={property.id} workspaceId={workspace.id} propertyId={property.id} canEdit={can("campaigns:edit")} />}
      {tab === "overview" && insights.data && <InsightsCard items={insights.data} onOpen={(t) => setTab(t)} />}
      {tab === "attribution" && (attribution.isError ? <Card><ErrorState message={attribution.error.message} onRetry={() => attribution.refetch()} /></Card> : attribution.data ? <div className="space-y-5">{leak.data && <LeakCard data={leak.data} />}{mismatch.data && <MismatchCard data={mismatch.data} />}{untagged.data && <TagYourAdsCard data={untagged.data} />}{callsReport.data && <CallsCard data={callsReport.data} />}<AttributionView data={attribution.data} /><WorkspaceMultiTouch workspaceId={workspace.id} propertyId={property.id} /></div> : <LoadingState label="Matching leads to visits" />)}
      {tab === "cohorts" && (cohorts.isError ? <Card><ErrorState message={cohorts.error.message} onRetry={() => cohorts.refetch()} /></Card> : cohorts.data ? <CohortsView data={cohorts.data} /> : <LoadingState label="Loading visitors" />)}
      {tab === "overview" && (overview.isError ? <Card><ErrorState message={overview.error.message} onRetry={() => overview.refetch()} /></Card> : overview.data ? <OverviewView data={overview.data} /> : <LoadingState label="Loading visits" />)}
      {tab === "overview" && <BotFilteredNote workspaceId={workspace.id} propertyId={property.id} />}
      {tab === "realtime" && <RealtimeView data={realtime.data} />}
      {tab === "funnel" && <FunnelView key={property.id} workspaceId={workspace.id} property={property} canRun />}
      {tab === "heatmap" && (heatmap.isError ? <Card><ErrorState message={heatmap.error.message} onRetry={() => heatmap.refetch()} /></Card> : heatmap.data ? <HeatmapView data={heatmap.data} device={device} onDevice={setDevice} onPath={setHeatPath} domain={property.domain} adFilter={adFilter} onAdFilter={setAdFilter} /> : <LoadingState label="Loading clicks" />)}
      {tab === "experiments" && <ExperimentsView key={property.id} workspaceId={workspace.id} property={property} canManage={can("campaigns:edit")} />}
      {tab === "experience" && (experience.isError ? <Card><ErrorState message={experience.error.message} onRetry={() => experience.refetch()} /></Card> : experience.data ? <ExperienceView data={experience.data} /> : <LoadingState label="Loading problems" />)}
      {tab === "forms" && (forms.isError ? <Card><ErrorState message={forms.error.message} onRetry={() => forms.refetch()} /></Card> : forms.data ? <FormsView data={forms.data} onPick={(path, form) => setFormPick({ path, form })} /> : <LoadingState label="Loading forms" />)}
      {tab === "replay" && (replays.isError ? <Card><ErrorState message={replays.error.message} onRetry={() => replays.refetch()} /></Card> : replays.data ? <ReplaysView key={property.id} workspaceId={workspace.id} propertyId={property.id} list={replays.data} enabled={property.replayEnabled} canManage={canManage} /> : <LoadingState label="Loading recordings" />)}
      {tab === "install" && <InstallView key={property.id} workspaceId={workspace.id} property={property} canManage={canManage} onRemoved={() => { setChosen(null); setTab("overview"); }} />}
      {tab === "install" && <ServerSideCard key={`ss-${property.id}`} workspaceId={workspace.id} property={property} canManage={canManage} />}
    </div>
  );
}

function FirstSite({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const { create } = useSiteMutations(workspaceId);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const check = createSitePropertySchema.safeParse({ name, domain });
  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader title="Site analytics" description="See what visitors do on a website, and connect it to your ads and leads." />
      <Card className="mx-auto w-full max-w-xl items-center gap-3 px-6 py-9 text-center animate-rise">
        <span className="flex size-[52px] items-center justify-center rounded-2xl bg-primary-soft text-primary-ink shadow-soft-1"><Globe className="size-[22px]" aria-hidden /></span>
        <h2 className="text-base font-bold">Add the website you want to track</h2>
        {canManage ? (
          <form className="grid w-full gap-2.5 text-left" onSubmit={(e) => { e.preventDefault(); if (check.success) create.mutate(check.data, { onError: toastError }); }}>
            <Input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Acme website" />
            <Input aria-label="Website address" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="Address, e.g. acme.com" />
            <Button type="submit" disabled={!check.success || create.isPending}>Add website</Button>
          </form>
        ) : (
          <p className="max-w-[340px] text-sm text-muted-foreground">An owner or admin can add the first website for this workspace.</p>
        )}
      </Card>
    </div>
  );
}
