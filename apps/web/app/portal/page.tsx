"use client";

import {
  money,
  number,
  type PortalMeDTO,
  type PortalSiteDTO,
  type PortalSummaryDTO,
  type SiteAttributionDTO,
  type SiteCohortsDTO,
  type SiteExperienceDTO,
  type SiteFormsDTO,
  type SiteOverviewDTO,
} from "@ashniva/shared";
import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { BarChart3, FileX, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/app/states";
import { PortalLeads } from "@/components/portal/portal-leads";
import { PortalNav, usePortalWorkspaceChoice } from "@/components/portal/portal-nav"; // Approvals and requests
import { PortalInvoices } from "@/components/portal/portal-invoices"; // Client billing
import { PortalGoals } from "@/components/portal/portal-goals"; // Client updates: monthly goals
import { PortalMediaPlan } from "@/components/portal/portal-media-plan"; // Media plan and pacing
import { PortalBrand, PortalFooter, usePortalInfo } from "@/components/portal/portal-shell";
import { ExperienceView } from "@/components/site/behaviour-views";
import { FormsView } from "@/components/site/forms-replay-views";
import { AttributionView, CohortsView } from "@/components/site/insight-views";
import { OverviewView } from "@/components/site/site-views";
import { Button } from "@/components/ui/button";
import { KpiTile, KpiTileSkeleton } from "@/components/ui/kpi-tile";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { portalApi } from "@/lib/portal-api";
import { cn } from "@/lib/utils";

const RANGES = [7, 30, 90] as const;
const REPORT_LABELS: Record<string, string> = { overview: "Overview", attribution: "Ads & leads", cohorts: "Returning", forms: "Forms", experience: "Problems & speed" };

/** The client's dashboard: only the cards the agency picked for the chosen workspace. */
export default function PortalHome() {
  const info = usePortalInfo();
  const router = useRouter();
  const me = useQuery({ queryKey: ["portal-me"], queryFn: () => portalApi<PortalMeDTO>("/me"), retry: false });
  const [workspaceId, setWorkspaceId] = usePortalWorkspaceChoice(); // Remembered across portal pages
  const [days, setDays] = useState<number>(30);
  const ws = me.data?.workspaces.find((w) => w.id === workspaceId) ?? me.data?.workspaces[0];

  useEffect(() => {
    if (me.error && "status" in me.error && (me.error as { status: number }).status === 401) router.replace("/login");
  }, [me.error, router]);

  async function signOut() {
    await portalApi("/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
  }

  const to = format(new Date(), "yyyy-MM-dd");
  const from = format(subDays(new Date(), days - 1), "yyyy-MM-dd");

  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-30 border-b bg-card/85 backdrop-blur-md" style={{ borderTop: `3px solid ${info.color}` }}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <PortalBrand />
          <div className="flex flex-wrap items-center gap-2">
            {me.data && me.data.workspaces.length > 1 && (
              <select
                aria-label="Workspace"
                className="h-9 max-w-[220px] rounded-lg border bg-card px-2.5 text-sm font-medium"
                value={ws?.id}
                onChange={(e) => setWorkspaceId(e.target.value)}
              >
                {me.data.workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            )}
            <div role="group" aria-label="Period" className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
              {RANGES.map((r) => (
                <button key={r} type="button" aria-pressed={days === r} onClick={() => setDays(r)} className={cn("h-8 rounded-md px-2.5 text-[0.8125rem] font-semibold sm:px-3", days === r ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground")}>
                  {r}d
                </button>
              ))}
            </div>
            <Button variant="ghost" size="sm" onClick={() => void signOut()} aria-label="Sign out">
              <LogOut />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
        <PortalNav workspaceId={ws?.id} /> {/* Portal sections (components/portal/portal-nav.tsx) */}
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-5 sm:py-8">
        {me.isError && (me.error as { status?: number }).status !== 401 ? (
          <EmptyState icon={FileX} title="Couldn't load your dashboard" description="Try again in a moment." />
        ) : !me.data ? (
          <div role="status" aria-busy="true" aria-label="Loading" className="grid gap-3 sm:grid-cols-3">
            <KpiTileSkeleton />
            <KpiTileSkeleton />
            <KpiTileSkeleton />
          </div>
        ) : !ws ? (
          <EmptyState icon={BarChart3} title="Nothing to show yet" description="Your agency hasn't shared a dashboard with you yet." />
        ) : (
          <Dashboard key={ws.id} ws={ws} from={from} to={to} name={me.data.user.name} />
        )}
      </main>
      <PortalFooter />
    </div>
  );
}

function Dashboard({ ws, from, to, name }: { ws: PortalMeDTO["workspaces"][number]; from: string; to: string; name: string }) {
  const w = new Set(ws.widgets);
  const wantsSummary = w.has("spend") || w.has("leads") || w.has("cpl") || w.has("leadRoi");
  const summary = useQuery({ queryKey: ["portal", ws.id, "summary", from, to], queryFn: () => portalApi<PortalSummaryDTO>(`/w/${ws.id}/summary`, { query: { from, to } }), enabled: wantsSummary });
  const s = summary.data;
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-[0.8125rem] font-semibold text-muted-foreground">Hi {name.split(" ")[0]}</p>
        <h1 className="type-page-title">{ws.name}</h1>
      </div>
      {wantsSummary && (
        <section aria-label="Results" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {!s ? (
            [0, 1, 2].map((i) => <KpiTileSkeleton key={i} spark={false} />)
          ) : (
            <>
              {s.spend != null && <KpiTile lift={false} label="Ad spend" value={money(s.spend, s.currency)} footnote={`${from} – ${to}`} />}
              {s.leads && <KpiTile lift={false} label="Leads" value={number(s.leads.total, { currency: s.currency })} footnote={`${number(s.leads.qualified)} good · ${number(s.leads.won)} won`} />}
              {w.has("cpl") && <KpiTile lift={false} label="Cost per lead" value={money(s.cpl, s.currency)} footnote="Ad spend ÷ leads" />}
              {s.leadRoi && <KpiTile lift={false} label="Revenue from leads" value={money(s.leadRoi.revenue, s.currency)} footnote={s.leadRoi.roas != null ? `${s.leadRoi.roas}× return on ad spend` : "Add lead values to see the return"} />}
            </>
          )}
        </section>
      )}
      {wantsSummary && <PortalGoals workspaceId={ws.id} />}
      {wantsSummary && <PortalMediaPlan workspaceId={ws.id} />}
      {s?.leadRoi && (
        <SectionCard rise flush title="Lead ROI by campaign" description="What each campaign spent and the leads and revenue it brought.">
          {s.leadRoi.campaigns.length === 0 ? (
            <EmptyState icon={BarChart3} title="No campaigns in this period" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="px-5 py-2 font-semibold">Campaign</th>
                    <th className="px-3 py-2 text-right font-semibold">Spend</th>
                    <th className="px-3 py-2 text-right font-semibold">Leads</th>
                    <th className="px-3 py-2 text-right font-semibold">Cost / lead</th>
                    <th className="px-3 py-2 text-right font-semibold">Won</th>
                    <th className="px-5 py-2 text-right font-semibold">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {s.leadRoi.campaigns.map((c, i) => (
                    <tr key={`${c.name}-${i}`}>
                      <td className="max-w-[260px] truncate px-5 py-2.5 font-medium">{c.name}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(c.spend, s.currency)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{number(c.leads)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(c.costPerLead, s.currency)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{number(c.won)}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums">{money(c.revenue, s.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
      {(w.has("siteSummary") || w.has("siteReports")) && <SiteReports workspaceId={ws.id} from={from} to={to} />}
      {w.has("leadFeedback") && <PortalLeads workspaceId={ws.id} />}
      <PortalInvoices workspaceId={ws.id} />
    </div>
  );
}

function SiteReports({ workspaceId, from, to }: { workspaceId: string; from: string; to: string }) {
  const sites = useQuery({ queryKey: ["portal", workspaceId, "sites"], queryFn: () => portalApi<{ sites: PortalSiteDTO[]; reports: string[] }>(`/w/${workspaceId}/sites`) });
  const [siteId, setSiteId] = useState<string | null>(null);
  const [tab, setTab] = useState("overview");
  const [pick, setPick] = useState<{ path: string; form: string } | null>(null);
  const site = sites.data?.sites.find((x) => x.id === siteId) ?? sites.data?.sites[0];
  const tabs = (sites.data?.reports ?? []).filter((r) => r in REPORT_LABELS);
  const report = useQuery({
    queryKey: ["portal", workspaceId, "site", site?.id, tab, from, to, pick],
    queryFn: () => portalApi<unknown>(`/w/${workspaceId}/sites/${site!.id}/${tab}`, { query: { from, to, ...(tab === "forms" && pick ? pick : {}) } }),
    enabled: !!site,
  });
  if (sites.isError || (sites.data && sites.data.sites.length === 0)) return null;
  const loading = <Skeleton className="h-64 rounded-xl" />;
  const d = report.data;
  return (
    <section aria-label="Website" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-[-0.01em]">Website{site ? ` · ${site.domain}` : ""}</h2>
        {sites.data && sites.data.sites.length > 1 && (
          <select aria-label="Website" className="h-9 rounded-lg border bg-card px-2.5 text-sm" value={site?.id} onChange={(e) => setSiteId(e.target.value)}>
            {sites.data.sites.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {tabs.length > 1 && (
        <nav aria-label="Website reports" className="flex gap-1 overflow-x-auto rounded-xl bg-muted p-1">
          {tabs.map((t) => (
            <button key={t} type="button" aria-current={tab === t} onClick={() => setTab(t)} className={cn("h-9 shrink-0 rounded-lg px-3.5 text-sm font-semibold", tab === t ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground hover:text-foreground")}>
              {REPORT_LABELS[t]}
            </button>
          ))}
        </nav>
      )}
      {report.isError ? (
        <EmptyState icon={FileX} title="Couldn't load this" description="Try again in a moment." />
      ) : !d ? (
        loading
      ) : tab === "overview" ? (
        <OverviewView data={d as SiteOverviewDTO} />
      ) : tab === "attribution" ? (
        <AttributionView data={d as SiteAttributionDTO} />
      ) : tab === "cohorts" ? (
        <CohortsView data={d as SiteCohortsDTO} />
      ) : tab === "forms" ? (
        <FormsView data={d as SiteFormsDTO} onPick={(path, form) => setPick({ path, form })} />
      ) : (
        <ExperienceView data={d as SiteExperienceDTO} />
      )}
    </section>
  );
}
