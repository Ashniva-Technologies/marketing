"use client";

import type { SiteLeakDTO, SiteAttributionDTO, SiteCohortsDTO, SiteExperienceDTO, SiteFormsDTO, SiteInsightDTO, SiteOverviewDTO, SiteShareInfoDTO } from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { FileX } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/app/states";
import { ExperienceView } from "@/components/site/behaviour-views";
import { FormsView } from "@/components/site/forms-replay-views";
import { ClientLeads } from "@/components/site/client-leads";
import { AttributionView, CohortsView, InsightsCard, LeakCard } from "@/components/site/insight-views";
import { SharedMultiTouch } from "@/components/site/multitouch-views";
import { OverviewView } from "@/components/site/site-views";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "attribution", label: "Ads & leads" },
  { id: "cohorts", label: "Returning" },
  { id: "forms", label: "Forms" },
  { id: "experience", label: "Problems & speed" },
] as const;
type Tab = (typeof TABS)[number]["id"] | "leads";
const RANGES = [7, 30, 90] as const;

/** A client's read-only view of their website's numbers, opened from a link. No sign-in. */
export default function SharedSitePage() {
  const { token } = useParams<{ token: string }>();
  const [tab, setTab] = useState<Tab>("overview");
  const [days, setDays] = useState<number>(30);
  const [pick, setPick] = useState<{ path: string; form: string } | null>(null);
  const to = format(new Date(), "yyyy-MM-dd");
  const from = format(subDays(new Date(), days - 1), "yyyy-MM-dd");
  const get = <T,>(report: string, extra: object = {}) => api<T>(`/share/site/${token}/${report}`, { query: { from, to, ...extra } });

  const info = useQuery({ queryKey: ["share-info", token], queryFn: () => api<SiteShareInfoDTO>(`/share/site/${token}/info`), retry: false });
  const on = (t: Tab) => !!info.data && tab === t;
  const overview = useQuery({ queryKey: ["share", token, "overview", from, to], queryFn: () => get<SiteOverviewDTO>("overview"), enabled: on("overview") });
  const insights = useQuery({ queryKey: ["share", token, "insights", from, to], queryFn: () => get<SiteInsightDTO[]>("insights"), enabled: on("overview") });
  const attribution = useQuery({ queryKey: ["share", token, "attribution", from, to], queryFn: () => get<SiteAttributionDTO>("attribution"), enabled: on("attribution") });
  const leak = useQuery({ queryKey: ["share", token, "leak", from, to], queryFn: () => get<SiteLeakDTO>("leak"), enabled: on("attribution") });
  const cohorts = useQuery({ queryKey: ["share", token, "cohorts", from, to], queryFn: () => get<SiteCohortsDTO>("cohorts"), enabled: on("cohorts") });
  const forms = useQuery({ queryKey: ["share", token, "forms", from, to, pick], queryFn: () => get<SiteFormsDTO>("forms", pick ?? {}), enabled: on("forms") });
  const experience = useQuery({ queryKey: ["share", token, "experience", from, to], queryFn: () => get<SiteExperienceDTO>("experience"), enabled: on("experience") });

  useEffect(() => {
    if (info.data) document.title = `${info.data.name} · ${info.data.branding.name}`;
  }, [info.data]);

  if (info.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background px-5">
        <EmptyState className="surface-card w-full max-w-md" icon={FileX} title="This link isn't available" description="It may have expired or been turned off. Ask the sender for a new one." />
      </div>
    );
  }
  const b = info.data?.branding;
  const loading = <div role="status" aria-busy="true" aria-label="Loading" className="space-y-4"><Skeleton className="h-28 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>;
  const failed = <EmptyState icon={FileX} title="Couldn't load this" description="Try again in a moment." />;
  return (
    <div className="min-h-svh bg-background">
      <meta name="robots" content="noindex" />
      <header className="sticky top-0 z-30 border-b bg-card/85 backdrop-blur-md" style={b ? { borderTop: `3px solid ${b.color}` } : undefined}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          {b ? (
            b.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={b.logoUrl} alt={b.name} className="max-h-8 max-w-[180px] object-contain" />
            ) : (
              <span className="truncate text-base font-extrabold tracking-[-0.01em]" style={{ color: b.color }}>{b.name}</span>
            )
          ) : (
            <Skeleton className="h-6 w-40" />
          )}
          <div role="group" aria-label="Period" className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
            {RANGES.map((r) => (
              <button key={r} type="button" aria-pressed={days === r} onClick={() => setDays(r)} className={cn("h-8 rounded-md px-3 text-[0.8125rem] font-semibold", days === r ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground")}>{r} days</button>
            ))}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-5 py-7 sm:py-9">
        <div className="space-y-1.5">
          <p className="text-[0.8125rem] font-semibold text-muted-foreground">{info.data?.workspaceName ?? " "}</p>
          <h1 className="type-page-title">{info.data ? `${info.data.name} · ${info.data.domain}` : <Skeleton className="h-9 w-72" />}</h1>
          <p className="text-[0.9375rem] text-muted-foreground">What visitors did on the website, from the ad click to the form. Updated live.</p>
        </div>
        <nav aria-label="Reports" className="flex gap-1 overflow-x-auto rounded-xl bg-muted p-1">
          {[...TABS, ...(info.data?.allowLeadFeedback ? [{ id: "leads" as const, label: "Your leads" }] : [])].map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id} onClick={() => setTab(t.id)} className={cn("h-9 shrink-0 rounded-lg px-3.5 text-sm font-semibold", tab === t.id ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground hover:text-foreground")}>{t.label}</button>
          ))}
        </nav>
        {tab === "overview" && (
          <div className="space-y-5">
            {insights.data && insights.data.length > 0 && <InsightsCard items={insights.data} onOpen={(t) => { if (TABS.some((x) => x.id === t)) setTab(t as Tab); }} />}
            {overview.isError ? failed : overview.data ? <OverviewView data={overview.data} /> : loading}
          </div>
        )}
        {tab === "attribution" && (attribution.isError ? failed : attribution.data ? <div className="space-y-5">{leak.data && <LeakCard data={leak.data} />}<AttributionView data={attribution.data} /><SharedMultiTouch token={token} from={from} to={to} /></div> : loading)}
        {tab === "leads" && <ClientLeads token={token} />}
        {tab === "cohorts" && (cohorts.isError ? failed : cohorts.data ? <CohortsView data={cohorts.data} /> : loading)}
        {tab === "forms" && (forms.isError ? failed : forms.data ? <FormsView data={forms.data} onPick={(path, form) => setPick({ path, form })} /> : loading)}
        {tab === "experience" && (experience.isError ? failed : experience.data ? <ExperienceView data={experience.data} /> : loading)}
        <p className="pt-2 text-center text-xs text-muted-foreground">Shared by {b?.name ?? "your agency"}. Individual visitors and leads are never shown here.</p>
      </main>
    </div>
  );
}
