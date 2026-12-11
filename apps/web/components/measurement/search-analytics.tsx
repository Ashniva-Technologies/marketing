"use client";

import { money, number, parseBrandTerms, type SearchAnalyticsReportDTO, type SearchAnalyticsSetupDTO } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BarChart3, LogIn, RefreshCw, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { CopilotChart } from "@/components/copilot/copilot-chart";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { KpiTile } from "@/components/ui/kpi-tile";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useDateRange } from "@/lib/date-range";
import { dateTime, longDate, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { useSearchOptions, useSearchReport, useSearchSetup } from "@/lib/measurement-queries";
import { WhyChangedButton } from "./root-cause";

const NONE = "__none__";
const pct = (v: number | null | undefined, d = 1) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);

function SignInNotice({ onConnection }: { onConnection: (id: string) => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const { workspace } = useWorkspace();
  useEffect(() => {
    const ok = params.get("ga_connected");
    const error = params.get("ga_error");
    const warning = params.get("ga_warning");
    const connection = params.get("connection");
    if (!ok && !error) return;
    if (ok) toast.success("Google account connected", { description: warning ?? ok });
    if (error) toast.error("Google sign-in didn't finish", { description: error });
    if (connection) onConnection(connection);
    router.replace(`/w/${workspace.id}/reports/search`);
  }, [params, router, workspace.id, onConnection]);
  return null;
}

export function SearchAnalyticsPage() {
  const { workspace } = useWorkspace();
  const setup = useSearchSetup(workspace.id);
  const range = useDateRange();
  const linked = !!setup.data?.link && (!!setup.data.link.ga4Property || !!setup.data.link.gscSiteUrl);
  const report = useSearchReport(workspace.id, range.from, range.to, linked && range.ready);
  const [pickConnection, setPickConnection] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <Suspense fallback={null}><SignInNotice onConnection={setPickConnection} /></Suspense>
      <PageHeader
        title="Search & GA4"
        description="Google Analytics 4 and Search Console next to your ads: organic vs paid, the queries and pages people find you with, branded vs non-branded search, where you pay for queries you already rank for, and GA4 against the Ashniva tracker."
        actions={<DateRangePicker />}
      >
        <Link href={`/w/${workspace.id}/reports`} className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden /> Reports
        </Link>
      </PageHeader>

      {setup.isError ? (
        <Card><ErrorState message={setup.error.message} onRetry={() => setup.refetch()} /></Card>
      ) : !setup.data ? (
        <LoadingState variant="cards" rows={2} label="Loading" />
      ) : (
        <SetupCard setup={setup.data} preselect={pickConnection} />
      )}

      {linked &&
        (report.isError ? (
          <Card><ErrorState message={report.error.message} onRetry={() => report.refetch()} /></Card>
        ) : !report.data ? (
          <LoadingState variant="cards" rows={3} label="Loading reports" />
        ) : !report.data.hasGa4 && !report.data.hasGsc ? (
          <Card>
            <EmptyState icon={BarChart3} title="No data for these dates yet" description={report.data.freshness.ga4 || report.data.freshness.gsc ? `Newest data: GA4 ${report.data.freshness.ga4 ?? "—"}, Search Console ${report.data.freshness.gsc ?? "—"} (Search Console runs 2–3 days behind).` : "The first import runs in the background and can take a few minutes; older months fill in over the next hours."} />
          </Card>
        ) : (
          <Reports r={report.data} />
        ))}
    </div>
  );
}

function SetupCard({ setup, preselect }: { setup: SearchAnalyticsSetupDTO; preselect: string | null }) {
  const { workspace, can } = useWorkspace();
  const qc = useQueryClient();
  const link = setup.link;
  const [connectionId, setConnectionId] = useState<string | null>(link?.connectionId ?? preselect ?? setup.connections[0]?.id ?? null);
  // A sign-in that just finished picks its account (state adjusted during render, not in an effect).
  const [seenPreselect, setSeenPreselect] = useState(preselect);
  if (preselect !== seenPreselect) {
    setSeenPreselect(preselect);
    if (preselect) setConnectionId(preselect);
  }
  const options = useSearchOptions(workspace.id, setup.canEdit ? connectionId : null);
  const [property, setProperty] = useState<string>(link?.ga4Property ?? NONE);
  const [site, setSite] = useState<string>(link?.gscSiteUrl ?? NONE);
  const [brand, setBrand] = useState((link?.brandTerms ?? []).join(", "));
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["search-analytics", workspace.id] });

  async function act(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try {
      await fn();
      if (done) toast.success(done);
      await refresh();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }
  const signIn = () =>
    act("signin", async () => {
      const { url } = await api<{ url: string }>(`/workspaces/${workspace.id}/search-analytics/authorize`, { method: "POST", body: { connectionId: connectionId ?? undefined } });
      window.location.assign(url);
    });

  if (!setup.configured && !link) {
    return (
      <Card>
        <EmptyState icon={Search} title="Google Analytics import isn't switched on" description="Your Ashniva administrator adds the Google OAuth keys (the same Google app as Google Ads works) and enables the Analytics and Search Console APIs." />
      </Card>
    );
  }

  return (
    <SectionCard
      title="Google Analytics 4 and Search Console"
      description={link?.lastSyncedAt ? `Last import ${timeAgo(link.lastSyncedAt)}. Synced daily; GA4 reaches back about 13 months, Search Console 16 months.` : "Read-only: Ashniva only reads reports. Sign in with a Google account that can see the GA4 property and the Search Console site."}
      action={
        link && (
          <div className="flex items-center gap-2">
            <Badge variant={link.syncStatus === "failed" ? "destructive" : link.syncStatus === "running" ? "info" : link.syncStatus === "rate_limited" ? "warning" : "success"} dot pulse={link.syncStatus === "running"}>
              {link.syncStatus === "running" ? "Importing" : link.syncStatus === "failed" ? "Failed" : link.syncStatus === "rate_limited" ? "Waiting for Google" : link.lastSyncedAt ? "Up to date" : "Queued"}
            </Badge>
            {setup.canEdit && (
              <Button size="sm" variant="outline" disabled={!!busy || link.syncStatus === "running"} onClick={() => void act("sync", () => api(`/workspaces/${workspace.id}/search-analytics/sync`, { method: "POST" }), "Import queued")}>
                <RefreshCw aria-hidden /> Sync now
              </Button>
            )}
          </div>
        )
      }
    >
      <div className="space-y-4">
        {link?.lastError && <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning [overflow-wrap:anywhere]">{link.lastError}</p>}
        {setup.canEdit ? (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1 space-y-1.5">
                <Label>Google account</Label>
                {setup.connections.length ? (
                  <Select value={connectionId ?? undefined} onValueChange={setConnectionId}>
                    <SelectTrigger aria-label="Google account"><SelectValue placeholder="Pick a Google account" /></SelectTrigger>
                    <SelectContent>
                      {setup.connections.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.email ?? "Google"} {c.status !== "ACTIVE" ? "(sign in again)" : !c.scopes.analytics || !c.scopes.searchConsole ? `(${c.scopes.analytics ? "GA4 only" : "Search Console only"})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-sm text-muted-foreground">No Google account connected yet.</p>
                )}
              </div>
              <Button variant={setup.connections.length ? "outline" : "default"} disabled={!!busy || !setup.configured} onClick={() => void signIn()}>
                <LogIn aria-hidden /> {setup.connections.length ? "Sign in with another account" : "Sign in with Google"}
              </Button>
              {connectionId && (
                <Button variant="ghost" size="icon" aria-label="Remove this Google sign-in" disabled={!!busy} onClick={() => confirm("Remove this Google sign-in? Workspaces using it stop importing.") && void act("remove", () => api(`/workspaces/${workspace.id}/search-analytics/connections/${connectionId}`, { method: "DELETE" }), "Google sign-in removed").then(() => setConnectionId(null))}>
                  <Trash2 aria-hidden />
                </Button>
              )}
            </div>

            {connectionId && (
              options.isError ? (
                <p className="text-sm text-destructive">{options.error.message}</p>
              ) : !options.data ? (
                <p className="text-sm text-muted-foreground" role="status">Loading properties and sites…</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>GA4 property</Label>
                    <Select value={property} onValueChange={setProperty} disabled={!options.data.scopes.analytics}>
                      <SelectTrigger aria-label="GA4 property"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Don&apos;t import GA4</SelectItem>
                        {options.data.properties.map((p) => <SelectItem key={p.property} value={p.property}>{p.name} · {p.account}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Search Console site</Label>
                    <Select value={site} onValueChange={setSite} disabled={!options.data.scopes.searchConsole}>
                      <SelectTrigger aria-label="Search Console site"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Don&apos;t import Search Console</SelectItem>
                        {options.data.sites.map((s) => <SelectItem key={s.siteUrl} value={s.siteUrl}>{s.siteUrl}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )
            )}
          </>
        ) : link ? (
          <p className="text-sm text-muted-foreground">
            {link.ga4PropertyName ? `GA4: ${link.ga4PropertyName}` : "GA4 not linked"} · {link.gscSiteUrl ? `Search Console: ${link.gscSiteUrl}` : "Search Console not linked"}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">An admin can link GA4 and Search Console here.</p>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="brand-terms">Brand terms</Label>
          <Input id="brand-terms" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="ashniva, ashniva ads" disabled={!can("campaigns:edit")} />
          <p className="text-xs text-muted-foreground">Comma separated. A search query that contains any of them counts as branded.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {setup.canEdit && connectionId && (
            <Button
              disabled={!!busy || (property === NONE && site === NONE)}
              onClick={() =>
                void act(
                  "save",
                  () => api(`/workspaces/${workspace.id}/search-analytics/link`, { method: "PUT", body: { connectionId, ga4Property: property === NONE ? null : property, gscSiteUrl: site === NONE ? null : site, brandTerms: parseBrandTerms(brand) } }),
                  "Saved. The import starts in the background.",
                )
              }
            >
              Save and import
            </Button>
          )}
          {!setup.canEdit && can("campaigns:edit") && (
            <Button variant="outline" disabled={!!busy} onClick={() => void act("brand", () => api(`/workspaces/${workspace.id}/search-analytics/brand-terms`, { method: "PUT", body: { brandTerms: parseBrandTerms(brand) } }), "Brand terms saved")}>
              Save brand terms
            </Button>
          )}
          {setup.canEdit && link && (
            <Button variant="ghost" disabled={!!busy} onClick={() => confirm("Stop importing for this workspace and delete the imported GA4 and Search Console data?") && void act("unlink", () => api(`/workspaces/${workspace.id}/search-analytics/link`, { method: "DELETE" }), "Import stopped")}>
              Stop importing
            </Button>
          )}
        </div>
        {link && (link.ga4OldestDay || link.gscOldestDay) && (
          <p className="text-xs text-muted-foreground">
            Imported so far: {link.ga4OldestDay ? `GA4 from ${longDate(link.ga4OldestDay)}` : ""}{link.ga4OldestDay && link.gscOldestDay ? " · " : ""}{link.gscOldestDay ? `Search Console from ${longDate(link.gscOldestDay)}` : ""}
            {link.nextSyncAt ? ` · continues after ${dateTime(link.nextSyncAt)}` : ""}
          </p>
        )}
      </div>
    </SectionCard>
  );
}

function Reports({ r }: { r: SearchAnalyticsReportDTO }) {
  const o = r.overview;
  const s = r.search;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {o && <KpiTile label="GA4 sessions" value={number(o.totals.sessions)} footnote={`Engaged ${pct(o.totals.engagementRate)} · key events ${number(o.totals.keyEvents, { decimals: 1 })}`} />}
        {o && <KpiTile label="Organic vs paid" value={`${pct(o.split.find((x) => x.key === "organic")?.share, 0)} / ${pct(o.split.find((x) => x.key === "paid")?.share, 0)}`} footnote="Share of sessions" />}
        {s && <KpiTile label="Search clicks" value={number(s.totals.clicks)} footnote={`${number(s.totals.impressions)} impressions · CTR ${pct(s.totals.ctr, 2)}`} />}
        {s && <KpiTile label="Average position" value={s.totals.position == null ? "—" : s.totals.position.toFixed(1)} footnote={s.brandTermsSet ? `Branded ${pct(s.branded.share, 0)} of query clicks` : "Add brand terms for the branded split"} />}
      </div>

      {o && (
        <SectionCard title="Organic vs paid" description="GA4 sessions per day by default channel group: Paid (Paid Search/Social/Video/Shopping, Display, Cross-network…), Organic (Organic Search/Social/Video/Shopping) and the rest." action={<WhyChangedButton params={{ metric: "leads", from: r.range.from, to: r.range.to }} />}>
          <CopilotChart
            spec={{
              type: "line",
              title: "Sessions per day",
              unit: "number",
              currency: null,
              x: o.daily.map((d) => d.date),
              series: [
                { key: "organic", label: "Organic", values: o.daily.map((d) => d.organic) },
                { key: "paid", label: "Paid", values: o.daily.map((d) => d.paid) },
                { key: "other", label: "Other", values: o.daily.map((d) => d.other) },
              ],
            }}
          />
          <Table className="mt-3">
            <TableHeader>
              <TableRow><TableHead>Channel group</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Key events</TableHead><TableHead className="text-right">Revenue</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {o.channels.slice(0, 12).map((c) => (
                <TableRow key={c.channelGroup}>
                  <TableCell className="font-medium">{c.channelGroup} <Badge variant={c.class === "paid" ? "info" : c.class === "organic" ? "success" : "secondary"} className="ml-1 text-[10px]">{c.class}</Badge></TableCell>
                  <TableCell className="text-right tabular">{number(c.sessions)}</TableCell>
                  <TableCell className="text-right tabular">{number(c.keyEvents, { decimals: 1 })}</TableCell>
                  <TableCell className="text-right tabular">{money(c.revenue, r.currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </SectionCard>
      )}

      {s && (
        <div className="grid gap-6 xl:grid-cols-2">
          <SectionCard title="Top search queries" description={`Google Search (web), by clicks.${s.hiddenClicks ? ` ${number(s.hiddenClicks)} clicks came from queries Google keeps private (anonymized) and aren't listed.` : ""}`} flush>
            <Table>
              <TableHeader><TableRow><TableHead>Query</TableHead><TableHead className="text-right">Clicks</TableHead><TableHead className="text-right">CTR</TableHead><TableHead className="text-right">Position</TableHead></TableRow></TableHeader>
              <TableBody>
                {s.topQueries.slice(0, 20).map((q) => (
                  <TableRow key={q.query}>
                    <TableCell className="max-w-[240px] truncate" title={q.query}>{q.query}{q.branded && <Badge variant="violet" className="ml-1.5 text-[10px]">brand</Badge>}</TableCell>
                    <TableCell className="text-right tabular">{number(q.clicks)}</TableCell>
                    <TableCell className="text-right tabular">{pct(q.ctr)}</TableCell>
                    <TableCell className="text-right tabular">{q.position.toFixed(1)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </SectionCard>
          <SectionCard title="Top pages from search" flush>
            <Table>
              <TableHeader><TableRow><TableHead>Page</TableHead><TableHead className="text-right">Clicks</TableHead><TableHead className="text-right">Impressions</TableHead><TableHead className="text-right">Position</TableHead></TableRow></TableHeader>
              <TableBody>
                {s.topPages.slice(0, 20).map((p) => (
                  <TableRow key={p.page}>
                    <TableCell className="max-w-[240px] truncate" title={p.page}>{p.page.replace(/^https?:\/\/[^/]+/, "") || "/"}</TableCell>
                    <TableCell className="text-right tabular">{number(p.clicks)}</TableCell>
                    <TableCell className="text-right tabular">{number(p.impressions)}</TableCell>
                    <TableCell className="text-right tabular">{p.position.toFixed(1)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </SectionCard>
        </div>
      )}

      {s && (
        <SectionCard title="Branded vs non-branded" description={s.brandTermsSet ? "Clicks on queries that contain one of your brand terms, against everything else." : "Add brand terms above to split branded from non-branded search."}>
          {s.brandTermsSet && (
            <div className="grid gap-3 sm:grid-cols-2">
              <KpiTile label="Branded" value={number(s.branded.clicks)} footnote={`${number(s.branded.queries)} queries · ${number(s.branded.impressions)} impressions`} lift={false} />
              <KpiTile label="Non-branded" value={number(s.nonBranded.clicks)} footnote={`${number(s.nonBranded.queries)} queries · ${number(s.nonBranded.impressions)} impressions`} lift={false} />
            </div>
          )}
        </SectionCard>
      )}

      <SectionCard title="Paid and organic overlap" description="Search queries you pay for (Google Ads queries from GA4, or the utm_term on paid visits the Ashniva tracker saw) that also bring organic clicks." flush>
        {r.overlap.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">{r.hasGsc ? "No overlap found. GA4 shows Google Ads queries only when Google Ads is linked to the property; the tracker needs utm_term={keyword} on paid links." : "Link Search Console to see the overlap."}</p>
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Query</TableHead><TableHead className="text-right">Paid visits</TableHead><TableHead className="text-right">Organic clicks</TableHead><TableHead className="text-right">Position</TableHead><TableHead>Hint</TableHead></TableRow></TableHeader>
            <TableBody>
              {r.overlap.slice(0, 30).map((x) => (
                <TableRow key={x.query}>
                  <TableCell className="max-w-[200px] truncate" title={x.query}>{x.query}{x.branded && <Badge variant="violet" className="ml-1.5 text-[10px]">brand</Badge>}</TableCell>
                  <TableCell className="text-right tabular">{number(x.paidSessions)}</TableCell>
                  <TableCell className="text-right tabular">{number(x.organicClicks)}</TableCell>
                  <TableCell className="text-right tabular">{x.position.toFixed(1)}</TableCell>
                  <TableCell className="max-w-[280px] text-xs text-muted-foreground">{x.hint ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>

      {r.tracker && (
        <SectionCard title="GA4 vs the Ashniva tracker" description={r.tracker.note}>
          {r.tracker.siteId && (
            <>
              <div className="mb-3 flex flex-wrap gap-4 text-sm">
                <span>GA4 sessions <b className="tabular">{number(r.tracker.ga4Sessions)}</b></span>
                <span>Tracker visits <b className="tabular">{number(r.tracker.trackerSessions)}</b></span>
                {r.tracker.differencePct != null && <span>Difference <b className="tabular">{r.tracker.differencePct > 0 ? "+" : ""}{(r.tracker.differencePct * 100).toFixed(1)}%</b></span>}
              </div>
              <CopilotChart spec={{ type: "line", title: "Sessions per day", unit: "number", currency: null, x: r.tracker.days.map((d) => d.date), series: [{ key: "ga4", label: "GA4", values: r.tracker.days.map((d) => d.ga4) }, { key: "tracker", label: "Ashniva tracker", values: r.tracker.days.map((d) => d.tracker) }] }} />
            </>
          )}
        </SectionCard>
      )}
    </div>
  );
}

