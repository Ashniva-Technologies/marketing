"use client";

import {
  LEAD_NOTE_MAX,
  LEAD_SORTS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  LOST_REASONS,
  OPS_STATUSES,
  RESPONSIBLE_AREAS,
  RESPONSIBLE_AREA_LABELS,
  SALES_STATUSES,
  SERVICE_STATUSES,
  CRM_LEADS,
  PLATFORMS,
  parseLeadValue,
  type LeadPlatform,
  PLATFORM_INFO,
  isPlatform,
  isPlatformShown,
  leadBilling,
  type LeadAmount,
  type LeadDTO,
  type LeadSort,
  type LeadStatus,
  type Platform,
  type UpdateLeadInput,
} from "@ashniva/shared";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Clock, Contact, Download, Mail, Phone, Search, StickyNote, TriangleAlert, X, Webhook } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AnimatedNumber } from "@/components/animated-number";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import { LeadJourney } from "@/components/site/lead-journey";
import { LeadRoi } from "./lead-roi";
import { CallCampaigns, LeadCalls } from "@/components/leads/call-tracking"; // Call tracking
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { KpiTileSkeleton } from "@/components/ui/kpi-tile";
import { SectionCard } from "@/components/ui/section-card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { LEAD_SYNC_PLATFORMS } from "@/lib/lead-sync";
import { errorMessage } from "@/lib/api";
import { useDateRange, useDateRangeStore } from "@/lib/date-range";
import { money } from "@/lib/format";
import { LeadScorePanel, ScoreNumber } from "@/components/leads/lead-score";
import { CustomerPanel } from "@/components/leads/customer-panel";
import { FollowUpsPanel } from "@/components/leads/follow-ups";
import { FineStatusBadges, LeadTimeline, STAGE_TONE, StatusModelPanel } from "@/components/leads/status-model";
import { LeadFollowUp, LeadToolCards, QualityBadge, SpeedToLead } from "@/components/leads/lead-automation";
import { useLeadDetail, useLeadRouting } from "@/lib/lead-automation-queries";
import { useLeads, useUpdateLead } from "@/lib/queries";
import { cn } from "@/lib/utils";
import {
  DEFAULT_PAGE_SIZE,
  EMPTY_FILTERS,
  PAGE_SIZES,
  SORT_LABELS,
  activeFilterCount,
  apiFilters,
  filtersFromParams,
  filtersToParams,
  rangeFromParams,
  rangeParams,
  type LeadViewFilters,
} from "./filters";

const GROUPS: { label: string; ids: Platform[] }[] = [
  { label: "Social", ids: ["META", "SNAPCHAT", "X", "LINKEDIN", "PINTEREST", "REDDIT", "QUORA"] },
  { label: "Search and shopping", ids: ["GOOGLE", "MICROSOFT", "AMAZON", "APPLE"] },
  { label: "Native", ids: ["TABOOLA", "OUTBRAIN"] },
  { label: "Audio and programmatic", ids: ["SPOTIFY", "CRITEO", "YAHOO", "TRADEDESK"] },
  { label: "Stores", ids: ["SHOPIFY"] },
];

const CRM_INFO = { name: "CRM & website", description: "Leads your CRM or website sends in with a webhook or API key." };

const SOURCES: Record<string, string> = { fb: "Facebook", ig: "Instagram", an: "Audience Network", ms: "Messenger", unknown: "Other" };
const sourceName = (s: string | null) => SOURCES[s ?? "unknown"] ?? s ?? "Other";
/** Null for missing or blank values, so fallbacks kick in for "" as well. */
const filled = (v: string | null | undefined) => (v?.trim() ? v : null);
const billed = (a: LeadAmount | null, currency: string) => (a ? money(a.amount, a.currency ?? currency) : "—");
const leadName = (l: { name: string | null; email: string | null; phone: string | null }) =>
  filled(l.name) ?? filled(l.email) ?? filled(l.phone) ?? "Unnamed lead";
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;

function when(iso: string, tz: string) {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString("en-IN", { timeZone: tz, day: "numeric", month: "short", year: "numeric" }),
    time: d.toLocaleTimeString("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" }),
  };
}

/** A KPI tile. The label's next sibling is the value (screen readers and tests read them in order). */
function Kpi({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <article className="surface-card lift grid min-w-0 content-start gap-1 px-4 pt-4 pb-3.5">
      <div className="text-[0.8125rem] leading-snug font-semibold text-muted-foreground">{label}</div>
      <div className="type-kpi truncate">{value}</div>
      {hint && <div className="line-clamp-2 text-[0.8125rem] text-muted-foreground">{hint}</div>}
    </article>
  );
}

/** A native select dressed as a Soft UI field, with its own chevron. Props go to the <select>. */
function NativeSelect({ className, wrapperClassName, children, ...props }: React.ComponentProps<"select"> & { wrapperClassName?: string }) {
  return (
    <span className={cn("relative inline-flex min-w-0", wrapperClassName)}>
      <select
        {...props}
        className={cn(
          "h-10 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border border-input bg-card pr-9 pl-3 text-base text-foreground shadow-[inset_0_1px_2px_color-mix(in_oklch,var(--foreground)_6%,transparent)] transition-[border-color,box-shadow] duration-200 outline-none hover:border-[color-mix(in_oklch,var(--input)_60%,var(--muted-foreground))] focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/25 sm:text-sm",
          className,
        )}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
    </span>
  );
}

export default function LeadsPage() {
  return (
    <Suspense>
      <Leads />
    </Suspense>
  );
}

function Leads() {
  const params = useSearchParams();
  const requested = params.get("platform");
  if (requested === CRM_LEADS) return <PlatformLeads key={requested} platform={CRM_LEADS} />;
  if (isPlatform(requested) && isPlatformShown(requested)) return <PlatformLeads key={requested} platform={requested} />;
  return <PlatformGallery />;
}

function PlatformGallery() {
  const { workspace } = useWorkspace();
  const router = useRouter();
  // Only the per-platform counts are needed here, so ask for a single row.
  const leads = useLeads(workspace.id, { page: 1, pageSize: 1 });
  const counts = Object.fromEntries([...PLATFORMS, CRM_LEADS].map((platform) => [platform, 0])) as Record<LeadPlatform, number>;
  for (const row of leads.data?.byPlatform ?? []) counts[row.platform] = row.count;
  // A platform that already has leads (sample data, say) gets a card too, or they would be unreachable.
  const withCards = [...new Set([...LEAD_SYNC_PLATFORMS, ...PLATFORMS.filter((platform) => counts[platform] > 0)])].filter(isPlatformShown);
  const comingSoon = GROUPS.flatMap((group) => group.ids).filter((platform) => isPlatformShown(platform) && !withCards.includes(platform));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leads"
        description="Choose a platform. The next screen lists the people who came in from that platform."
        actions={<DateRangePicker />}
      />
      {leads.isError ? (
        <Card><ErrorState message="Couldn't load leads." onRetry={() => leads.refetch()} /></Card>
      ) : !leads.data ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3.5" role="status" aria-busy="true" aria-label="Loading leads">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-[184px] rounded-xl" />)}
        </div>
      ) : (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-muted-foreground animate-rise">Lead sync</h2>
          <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3.5">
            {withCards.map((platform) => {
              const info = PLATFORM_INFO[platform];
              const count = counts[platform];
              return (
                <button
                  key={platform}
                  type="button"
                  onClick={() => router.push(`/w/${workspace.id}/leads?platform=${platform}`)}
                  className="surface-card lift group flex h-full cursor-pointer flex-col gap-3 p-[18px] text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/45"
                >
                  <div className="flex items-start justify-between gap-3">
                    <PlatformIcon platform={platform} size="lg" />
                    <Badge variant={count ? "success" : "secondary"} dot>{count ? `${count} lead${count === 1 ? "" : "s"}` : "No leads"}</Badge>
                  </div>
                  <div className="flex-1">
                    <div className="text-base font-bold">{info.name}</div>
                    <p className="mt-1 line-clamp-2 text-[0.8125rem] leading-relaxed text-muted-foreground">{info.description}</p>
                  </div>
                  <div className="flex items-center justify-end">
                    <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary-soft px-3 text-[0.8125rem] font-semibold text-primary-ink transition-colors group-hover:bg-[color-mix(in_oklch,var(--primary-soft)_80%,var(--primary))]">
                      Open <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </div>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => router.push(`/w/${workspace.id}/leads?platform=${CRM_LEADS}`)}
              className="surface-card lift group flex h-full cursor-pointer flex-col gap-3 p-[18px] text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/45"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-sky-soft text-sky-ink"><Webhook className="size-5" aria-hidden /></span>
                <Badge variant={counts[CRM_LEADS] ? "success" : "secondary"} dot>{counts[CRM_LEADS] ? `${counts[CRM_LEADS]} lead${counts[CRM_LEADS] === 1 ? "" : "s"}` : "No leads"}</Badge>
              </div>
              <div className="flex-1">
                <div className="text-base font-bold">{CRM_INFO.name}</div>
                <p className="mt-1 line-clamp-2 text-[0.8125rem] leading-relaxed text-muted-foreground">{CRM_INFO.description}</p>
              </div>
              <div className="flex items-center justify-end">
                <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary-soft px-3 text-[0.8125rem] font-semibold text-primary-ink">
                  Open <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
                </span>
              </div>
            </button>
          </div>
        </section>
      )}
      <LeadToolCards workspaceId={workspace.id} />
      {comingSoon.length > 0 && (
        <section className="space-y-3 animate-rise" style={{ "--i": 3 } as React.CSSProperties}>
          <div>
            <h2 className="text-sm font-bold text-muted-foreground">Lead sync coming soon</h2>
            <p className="mt-1 text-[0.8125rem] text-muted-foreground">Leads from these platforms are not synced yet. Use each platform&apos;s own lead export for now.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {comingSoon.map((platform) => (
              <span key={platform} className="inline-flex h-8 items-center gap-2 rounded-full border bg-card px-3 text-[0.8125rem] font-medium text-muted-foreground shadow-soft-1">
                <PlatformIcon platform={platform} size="xs" />
                {PLATFORM_INFO[platform].name}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const STATUS_TONE = STAGE_TONE;

function StatusBadge({ status }: { status: LeadStatus }) {
  return <Badge dot className={STATUS_TONE[status]}>{LEAD_STATUS_LABELS[status]}</Badge>;
}

/** Filter selects in the toolbar: half width on phones, sized to content from small screens up. */
const filterWrap = "flex-[1_1_calc(50%-5px)] sm:max-w-64 sm:flex-none";

/** Status for people who may change it, a badge for everyone else. */
function StatusControl({ lead, canManage, onChange, label }: { lead: LeadDTO; canManage: boolean; onChange: (s: LeadStatus) => void; label: string }) {
  if (!canManage) return <StatusBadge status={lead.status} />;
  return (
    <span className="relative inline-flex">
      <select
        aria-label={label}
        value={lead.status}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onChange(e.target.value as LeadStatus)}
        className={cn(
          "h-7 cursor-pointer appearance-none rounded-full border-0 pr-7 pl-3 text-[0.8125rem] font-semibold transition-shadow duration-200 outline-none hover:shadow-[0_0_0_3px_color-mix(in_oklch,currentColor_18%,transparent)] focus-visible:ring-3 focus-visible:ring-ring/45",
          STATUS_TONE[lead.status],
        )}
      >
        {LEAD_STATUSES.map((s) => <option key={s} value={s} className="bg-popover text-popover-foreground">{LEAD_STATUS_LABELS[s]}</option>)}
      </select>
      <ChevronDown className={cn("pointer-events-none absolute top-1/2 right-2.5 size-3 -translate-y-1/2", STATUS_TONE[lead.status].split(" ")[1])} aria-hidden />
    </span>
  );
}

/** A filter menu of ad sets, ads or forms; keeps a chosen value the current answer no longer lists. */
function FacetSelect({ label, all, value, options, onChange }: { label: string; all: string; value?: string; options: { id: string; name: string }[]; onChange: (v: string | undefined) => void }) {
  if (options.length <= 1 && !value) return null;
  return (
    <NativeSelect aria-label={label} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} wrapperClassName={filterWrap}>
      <option value="">{all}</option>
      {value && !options.some((o) => o.id === value) && <option value={value}>Selected {label.toLowerCase()}</option>}
      {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </NativeSelect>
  );
}

function PlatformLeads({ platform }: { platform: LeadPlatform }) {
  const { workspace, can } = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const info = platform === CRM_LEADS ? CRM_INFO : PLATFORM_INFO[platform];
  const range = useDateRange();
  const { from, to } = range;
  const canManage = can("leads:manage");
  const [filters, setFilters] = useState<LeadViewFilters>(() => filtersFromParams(params));
  // A link to one lead (?lead=…, from an alert or the speed report) opens it, even outside the list's dates.
  const [linkLead] = useState(() => params.get("lead"));
  const [openId, setOpenId] = useState<string | null>(linkLead);
  const linked = useLeadDetail(workspace.id, openId && openId === linkLead ? linkLead : null);
  const routing = useLeadRouting(workspace.id);
  const [openSnapshot, setOpenSnapshot] = useState<LeadDTO | null>(null);
  const update = useUpdateLead(workspace.id);

  /** Any filter change goes back to page 1. */
  const set = (patch: Partial<LeadViewFilters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const { source } = filters;

  // A date range in a shared link wins over the one this browser remembers (once, after that is read).
  const [linkRange] = useState(() => rangeFromParams(params));
  const linkSettled = useRef(!linkRange);
  useEffect(() => {
    if (!range.ready || !linkRange || linkSettled.current) return;
    const store = useDateRangeStore.getState();
    if ("preset" in linkRange) store.setPreset(linkRange.preset);
    else store.setCustom(linkRange);
  }, [range.ready, linkRange]);

  // Mirror the view into the URL so it can be bookmarked or shared. Native history keeps the page
  // as it is (no navigation), and Next's useSearchParams stays in sync with it.
  const query = filtersToParams(filters, { platform, ...rangeParams(range) }).toString();
  useEffect(() => {
    if (!range.ready) return;
    if (!linkSettled.current) {
      // Wait for the link's range to reach the store, so the URL never names the remembered one.
      const matches = linkRange && ("preset" in linkRange ? range.preset === linkRange.preset : range.preset === "custom" && range.from === linkRange.from && range.to === linkRange.to);
      if (!matches) return;
      linkSettled.current = true;
    }
    if (window.location.search !== `?${query}`) window.history.replaceState(window.history.state, "", `/w/${workspace.id}/leads?${query}`);
  }, [query, range.ready, range.preset, range.from, range.to, linkRange, workspace.id]);

  const leads = useLeads(workspace.id, { platform, ...apiFilters(filters) });
  const data = leads.data;
  // bySource only counts the chosen source, so the buttons come from the same filters without it.
  const unfiltered = useLeads(workspace.id, { platform, ...apiFilters({ ...filters, source: undefined }), page: 1, pageSize: 1 }, { enabled: Boolean(source) });
  const allSources = (source ? (unfiltered.data ?? data) : data)?.bySource.map((s) => s.source) ?? [];
  const sources = [...new Set([...(platform === "META" ? ["fb", "ig"] : []), ...allSources, ...(source ? [source] : [])])];

  const exportParams = filtersToParams({ ...filters, page: 1, pageSize: DEFAULT_PAGE_SIZE }, { from, to, platform });
  const exportHref = `/api/workspaces/${workspace.id}/leads/export?${exportParams}`;

  const setStatus = (lead: LeadDTO, status: LeadStatus) => {
    if (status === lead.status) return;
    update.mutate(
      { id: lead.id, status },
      {
        onSuccess: () => toast.success(`Marked ${LEAD_STATUS_LABELS[status].toLowerCase()}`, { description: leadName(lead) }),
        onError: (err) => toast.error(`Couldn't update ${leadName(lead)}`, { description: errorMessage(err) }),
      },
    );
  };

  const salesOps = data?.statusModel === "SALES_OPS";
  /** A change to the finer statuses (sales, operation, service, payment, lost reason) from the lead sheet. */
  const patchLead = (lead: LeadDTO, patch: UpdateLeadInput, done?: () => void) =>
    update.mutate(
      { id: lead.id, ...patch },
      {
        onSuccess: () => {
          toast.success("Status updated", { description: leadName(lead) });
          done?.();
        },
        onError: (err) => toast.error(`Couldn't update ${leadName(lead)}`, { description: errorMessage(err) }),
      },
    );

  const peak = data ? Math.max(...data.byHour) : 0;
  const bestHour = data && peak > 0 ? data.byHour.indexOf(peak) : null;
  const topSource = data?.bySource[0];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const { page } = filters;
  const narrowing = activeFilterCount(filters);
  const statusTotal = data?.byStatus.reduce((a, s) => a + s.count, 0) ?? 0;
  const open = openId ? (data?.leads.find((l) => l.id === openId) ?? (openId === linkLead ? linked.data : null) ?? openSnapshot) : null;

  // Invoice columns only where a CRM actually sent amounts.
  const hasBilling = data?.leads.some((l) => { const b = leadBilling(l.fields); return b.invoiced || b.received; }) ?? false;

  const clearFilters = () => setFilters((f) => ({ ...EMPTY_FILTERS, sort: f.sort, pageSize: f.pageSize }));
  const vars = (v: Record<string, number>) => v as React.CSSProperties;

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title={`${info.name} leads`}
        description={`People who came in from ${info.name} during this date range.`}
        actions={
          <>
            <DateRangePicker />
            {can("leads:export") && (
              data?.total ? (
                <Button asChild variant="outline">
                  <a href={exportHref} download><Download /> Export CSV</a>
                </Button>
              ) : (
                <Button variant="outline" disabled><Download /> Export CSV</Button>
              )
            )}
          </>
        }
      >
        <Button variant="ghost" size="sm" className="-ml-2.5 w-fit text-muted-foreground hover:text-foreground" onClick={() => router.push(`/w/${workspace.id}/leads`)}>
          <ArrowLeft /> All platforms
        </Button>
      </PageHeader>

      {platform === "META" && data?.leadsError && (
        <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft p-4 text-sm animate-rise">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <div>
            <div className="font-bold">Leads couldn&apos;t be read from Meta</div>
            <p className="text-muted-foreground">{data.leadsError}</p>
            <Button asChild variant="link" className="h-auto p-0"><Link href={`/w/${workspace.id}/integrations`}>Go to Integrations</Link></Button>
          </div>
        </div>
      )}

      {leads.isError ? (
        <Card><ErrorState message="Couldn't load leads." onRetry={() => leads.refetch()} /></Card>
      ) : !data ? (
        <div className="space-y-5" role="status" aria-busy="true" aria-label="Loading leads">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-3.5">
            {Array.from({ length: 5 }).map((_, i) => <KpiTileSkeleton key={i} spark={false} />)}
          </div>
          <Card className="gap-0 overflow-hidden py-0"><LoadingState variant="table" rows={6} /></Card>
        </div>
      ) : (
        <>
          <div className="stagger grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-3.5">
            <Kpi label="Leads" value={<AnimatedNumber value={data.summary.total} format={(v) => String(Math.round(v))} />} hint={data.summary.total ? `${data.summary.withPhone} with phone · ${data.summary.withEmail} with email${data.summary.organic ? ` · ${data.summary.organic} organic` : ""}` : undefined} />
            <Kpi label="Est. cost per lead" value={data.summary.avgCost == null ? "—" : money(data.summary.avgCost, data.summary.currency)} hint="That day's ad spend, shared across the leads it received" />
            <Kpi
              label="Est. cost per qualified lead"
              value={data.summary.costPerQualified == null ? "—" : money(data.summary.costPerQualified, data.summary.currency)}
              hint={data.summary.qualified ? `${data.summary.qualified} Qualified or Won` : "Mark leads Qualified or Won to see this"}
            />
            <Kpi label="Busiest hour" value={bestHour == null ? "—" : hourLabel(bestHour)} hint={bestHour == null ? undefined : `${peak} leads · ${data.timezone}`} />
            <Kpi label="Top source" value={topSource ? sourceName(topSource.source) : "—"} hint={topSource ? `${topSource.count} leads` : undefined} />
          </div>

          <div className="flex flex-wrap gap-2 animate-rise" style={vars({ "--i": 3 })} role="group" aria-label="Lead status">
            <Chip pressed={!filters.status} onClick={() => set({ status: undefined })}>
              All statuses <em className="tabular">{statusTotal}</em>
            </Chip>
            {data.byStatus.map((s) => (
              <Chip key={s.status} pressed={filters.status === s.status} onClick={() => set({ status: s.status })}>
                {LEAD_STATUS_LABELS[s.status]} <em className="tabular">{s.count}</em>
              </Chip>
            ))}
          </div>

          {salesOps && (
            <div className="space-y-2.5 animate-rise" style={vars({ "--i": 3 })} role="group" aria-label="Sales and operation filters">
              <div className="flex flex-wrap items-center gap-2">
                <Chip pressed={filters.needsLostReason === "true"} onClick={() => set({ needsLostReason: filters.needsLostReason ? undefined : "true" })}>
                  Needs lost reason <em className="tabular">{data.needsLostReason ?? 0}</em>
                </Chip>
                {(["overdue", "today", "upcoming"] as const).map((f) => (
                  <Chip key={f} pressed={filters.followUp === f} onClick={() => set({ followUp: filters.followUp === f ? undefined : f })}>
                    Follow-up {f}
                  </Chip>
                ))}
                <Chip pressed={filters.opsAlert === "true"} onClick={() => set({ opsAlert: filters.opsAlert ? undefined : "true" })}>
                  Profile unavailable <em className="tabular">{data.opsAlerts ?? 0}</em>
                </Chip>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <NativeSelect aria-label="Sales status" value={filters.salesStatus ?? ""} onChange={(e) => set({ salesStatus: e.target.value || undefined })} wrapperClassName={filterWrap}>
                  <option value="">All sales statuses</option>
                  {SALES_STATUSES.map((s) => {
                    const n = data.bySales?.find((x) => x.salesStatus === s.key)?.count;
                    return <option key={s.key} value={s.key}>{s.label}{n ? ` (${n})` : ""}</option>;
                  })}
                </NativeSelect>
                <NativeSelect aria-label="Operation status" value={filters.opsStatus ?? ""} onChange={(e) => set({ opsStatus: e.target.value || undefined })} wrapperClassName={filterWrap}>
                  <option value="">All operation statuses</option>
                  {OPS_STATUSES.map((s) => {
                    const n = data.byOps?.find((x) => x.opsStatus === s.key)?.count;
                    return <option key={s.key} value={s.key}>{s.label}{n ? ` (${n})` : ""}</option>;
                  })}
                </NativeSelect>
                <NativeSelect aria-label="Lost area" value={filters.lostArea ?? ""} onChange={(e) => set({ lostArea: e.target.value || undefined, lostReason: undefined })} wrapperClassName={filterWrap}>
                  <option value="">Any lost area</option>
                  {RESPONSIBLE_AREAS.map((a) => <option key={a} value={a}>{RESPONSIBLE_AREA_LABELS[a]}</option>)}
                </NativeSelect>
                <NativeSelect aria-label="Lost reason" value={filters.lostReason ?? ""} onChange={(e) => set({ lostReason: e.target.value || undefined })} wrapperClassName={filterWrap}>
                  <option value="">Any lost reason</option>
                  {LOST_REASONS.filter((r) => !filters.lostArea || r.area === filters.lostArea).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                </NativeSelect>
                <NativeSelect aria-label="Service status" value={filters.serviceStatus ?? ""} onChange={(e) => set({ serviceStatus: e.target.value || undefined })} wrapperClassName={filterWrap}>
                  <option value="">Any service status</option>
                  {SERVICE_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </NativeSelect>
              </div>
            </div>
          )}

          {data.total > 0 && (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <SectionCard rise style={vars({ "--i": 4 })} title="When leads come in" description={`By hour of day · ${data.timezone}`}>
                <div className="grid h-[150px] grid-cols-24 items-end gap-0.5 pt-2 sm:gap-1" role="img" aria-label="Leads per hour of day">
                  {data.byHour.map((n, h) => (
                    <div key={h} className="group flex h-full flex-col justify-end" title={`${hourLabel(h)}: ${n} leads`}>
                      <div
                        className={cn(
                          "w-full rounded-t-[6px] rounded-b-[3px] transition-colors duration-200 animate-grow-y",
                          n === 0 ? "bg-sunken" : h === bestHour ? "bg-chart-1" : "bg-[color-mix(in_oklch,var(--chart-1)_30%,var(--card))] group-hover:bg-[color-mix(in_oklch,var(--chart-1)_65%,var(--card))]",
                        )}
                        style={{ height: `${peak ? Math.max((n / peak) * 100, n ? 4 : 3) : 3}%`, "--i": h } as React.CSSProperties}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex justify-between text-xs text-muted-foreground"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span></div>
              </SectionCard>
              <SectionCard rise style={vars({ "--i": 5 })} title="By source">
                <ul className="space-y-3.5">
                  {data.bySource.map((s, i) => (
                    <li key={s.source} className="text-sm">
                      <div className="flex justify-between gap-3"><span className="font-semibold">{sourceName(s.source)}</span><span className="text-muted-foreground tabular">{s.count} · {Math.round((s.count / data.total) * 100)}%</span></div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-primary animate-grow-x" style={{ width: `${(s.count / data.total) * 100}%`, "--i": i } as React.CSSProperties} /></div>
                    </li>
                  ))}
                </ul>
              </SectionCard>
            </div>
          )}

          {data.byCampaign.some((c) => c.campaignId) && (
            <SectionCard
              rise
              flush
              data-testid="lead-cost-by-campaign"
              title="Which campaigns bring leads worth following up"
              description="Cost per lead is the campaign's ad spend shared across its leads. A qualified lead is one you marked Qualified or Won."
            >
              <div className="overflow-x-auto">
                <table className="soft-table w-full text-sm">
                  <thead>
                    <tr>
                      <th className="pl-5!">Campaign</th>
                      <th className="text-right">Leads</th>
                      <th className="text-right">Qualified</th>
                      <th className="text-right">Cost per lead</th>
                      <th className="pr-5! text-right">Cost per qualified lead</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byCampaign.map((c) => (
                      <tr key={c.campaignId ?? c.name}>
                        <td className="max-w-64 truncate pl-5! font-semibold">{c.name}</td>
                        <td className="text-right tabular-nums">{c.count}</td>
                        <td className="text-right tabular-nums">{c.qualified}</td>
                        <td className="text-right tabular-nums">{c.cost == null ? "—" : money(c.cost / c.count, data.summary.currency)}</td>
                        <td className="pr-5! text-right font-semibold tabular-nums">{c.costPerQualified == null ? "—" : money(c.costPerQualified, data.summary.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          <LeadRoi workspaceId={workspace.id} platform={platform} />
          <CallCampaigns workspaceId={workspace.id} platform={platform} />

          <SpeedToLead workspaceId={workspace.id} platform={platform} />

          <div className="space-y-2.5 animate-rise" style={vars({ "--i": 6 })}>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-0 flex-[1_1_100%] sm:max-w-[360px] sm:flex-[1_1_240px]">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Search name, email, phone…" aria-label="Search leads" className="pl-9" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[undefined, ...sources].map((s) => (
                  <Button key={s ?? "all"} size="sm" className="rounded-full" variant={source === s ? "default" : "outline"} onClick={() => set({ source: s })}>{s ? sourceName(s) : "All sources"}</Button>
                ))}
              </div>
              <NativeSelect aria-label="Sort" value={filters.sort} onChange={(e) => set({ sort: e.target.value as LeadSort })} wrapperClassName="flex-[1_1_100%] sm:ml-auto sm:flex-none">
                {LEAD_SORTS.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
              </NativeSelect>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {(data.byCampaign.length > 1 || filters.campaignId) && (
                <NativeSelect aria-label="Campaign" value={filters.campaignId ?? ""} onChange={(e) => set({ campaignId: e.target.value || undefined })} wrapperClassName={filterWrap}>
                  <option value="">All campaigns</option>
                  {filters.campaignId && !data.byCampaign.some((c) => c.campaignId === filters.campaignId) && <option value={filters.campaignId}>Selected campaign</option>}
                  {data.byCampaign.filter((c) => c.campaignId).map((c) => <option key={c.campaignId} value={c.campaignId!}>{c.name}</option>)}
                </NativeSelect>
              )}
              <FacetSelect label="Ad set" all="All ad sets" value={filters.adGroupId} options={data.byAdGroup} onChange={(adGroupId) => set({ adGroupId })} />
              <FacetSelect label="Ad" all="All ads" value={filters.adId} options={data.byAd} onChange={(adId) => set({ adId })} />
              <FacetSelect label="Form" all="All forms" value={filters.formId} options={data.byForm} onChange={(formId) => set({ formId })} />
              <NativeSelect aria-label="Phone" value={filters.hasPhone ?? ""} onChange={(e) => set({ hasPhone: (e.target.value || undefined) as LeadViewFilters["hasPhone"] })} wrapperClassName={filterWrap}>
                <option value="">Any phone</option>
                <option value="true">Has phone</option>
                <option value="false">No phone</option>
              </NativeSelect>
              <NativeSelect aria-label="Email" value={filters.hasEmail ?? ""} onChange={(e) => set({ hasEmail: (e.target.value || undefined) as LeadViewFilters["hasEmail"] })} wrapperClassName={filterWrap}>
                <option value="">Any email</option>
                <option value="true">Has email</option>
                <option value="false">No email</option>
              </NativeSelect>
              <NativeSelect aria-label="Paid or organic" value={filters.origin ?? ""} onChange={(e) => set({ origin: (e.target.value || undefined) as LeadViewFilters["origin"] })} wrapperClassName={filterWrap}>
                <option value="">Paid and organic</option>
                <option value="paid">Paid (from ads)</option>
                <option value="organic">Organic</option>
              </NativeSelect>
              <NativeSelect aria-label="Quality" value={filters.quality ?? ""} onChange={(e) => set({ quality: (e.target.value || undefined) as LeadViewFilters["quality"] })} wrapperClassName={filterWrap}>
                <option value="">Valid and suspicious</option>
                <option value="VALID">Valid only</option>
                <option value="SUSPICIOUS">Suspicious only</option>
                <option value="SPAM">Spam only</option>
                <option value="all">Everything, spam too</option>
              </NativeSelect>
              {(routing.data?.members.length ?? 0) > 0 && (
                <NativeSelect aria-label="Owner" value={filters.assignee ?? ""} onChange={(e) => set({ assignee: e.target.value || undefined })} wrapperClassName={filterWrap}>
                  <option value="">Any owner</option>
                  <option value="unassigned">Nobody yet</option>
                  {routing.data!.members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                </NativeSelect>
              )}
              {narrowing > 0 && (
                <Button variant="ghost" className="text-muted-foreground animate-rise" onClick={clearFilters}>
                  <X /> Clear filters ({narrowing})
                </Button>
              )}
            </div>
          </div>

          {!filters.quality && (data.hiddenSpam ?? 0) > 0 && (
            <p className="text-[0.8125rem] text-muted-foreground">
              {data.hiddenSpam} spam lead{data.hiddenSpam === 1 ? " is" : "s are"} hidden.{" "}
              <button type="button" className="cursor-pointer font-semibold text-foreground underline-offset-2 hover:underline" onClick={() => set({ quality: "SPAM" })}>Show spam</button>
            </p>
          )}

          {data.total === 0 ? (
            <Card className="animate-rise"><EmptyState icon={Contact} title={`No leads from ${info.name}`} description={narrowing > 0 ? "No leads match these filters. Clear a filter or widen the date range." : platform === CRM_LEADS ? "Leads your CRM or website sends show up here. Create a connection under Integrations → CRM & website leads." : platform === "META" ? "Facebook and Instagram Instant Form leads show up here after a sync. Try a wider date range, or reconnect Meta if lead access was not granted." : LEAD_SYNC_PLATFORMS.includes(platform) ? `${info.name} leads for this date range show up here after they sync.` : `Lead sync for ${info.name} is coming soon. Use ${info.name}'s own lead export for now.`} /></Card>
          ) : (
            <Card className={cn("gap-0 overflow-hidden py-0 animate-rise transition-opacity duration-300", leads.isPlaceholderData && "opacity-60")} style={vars({ "--i": 7 })}>
              <Table className="stack-table">
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Lead</TableHead>
                    {hasBilling && <TableHead className="text-right">Invoiced</TableHead>}
                    {hasBilling && <TableHead className="text-right">Payment received</TableHead>}
                    <TableHead>Received</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Campaign / ad</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Lead score</TableHead>
                    <TableHead className="text-right">Likely worth</TableHead>
                    <TableHead className="pr-5 text-right">Est. cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.leads.map((l) => {
                    const t = when(l.createdTime, data.timezone);
                    return (
                      <TableRow key={l.id} className="cursor-pointer" onClick={() => { setOpenId(l.id); setOpenSnapshot(l); }}>
                        <TableCell className="stack-lead py-3 pl-5" data-label="Lead">
                          <div className="font-medium font-semibold!">{leadName(l)}</div>
                          <div className="text-[0.8125rem] text-muted-foreground [overflow-wrap:anywhere]">{[filled(l.phone), filled(l.email)].filter(Boolean).join(" · ") || "—"}</div>
                          {l.assignedTo && <div className="text-xs text-muted-foreground">Owner: {l.assignedTo.name}</div>}
                        </TableCell>
                        {hasBilling && <TableCell className="text-right tabular-nums" data-label="Invoiced">{billed(leadBilling(l.fields).invoiced, l.currency)}</TableCell>}
                        {hasBilling && <TableCell className="text-right tabular-nums" data-label="Payment received">{billed(leadBilling(l.fields).received, l.currency)}</TableCell>}
                        <TableCell className="whitespace-nowrap" data-label="Received"><div><div>{t.date}</div><div className="text-[0.8125rem] text-muted-foreground">{t.time}</div></div></TableCell>
                        <TableCell data-label="Source"><div><Badge variant="secondary">{sourceName(l.source)}</Badge>{l.isOrganic && <div className="mt-1 text-xs text-muted-foreground">Organic</div>}</div></TableCell>
                        <TableCell className="sm:max-w-72" data-label="Campaign / ad"><div className="min-w-0"><div className="truncate">{filled(l.campaignName) ?? "—"}</div><div className="truncate text-[0.8125rem] text-muted-foreground">{filled(l.adName) ?? filled(l.formName) ?? "—"}</div></div></TableCell>
                        <TableCell data-label="Status">
                          <div>
                            {salesOps ? <FineStatusBadges lead={l} /> : <StatusControl lead={l} canManage={canManage} label={`Status of ${leadName(l)}`} onChange={(s) => setStatus(l, s)} />}
                            {l.quality && l.quality !== "VALID" && <div className="mt-1"><QualityBadge lead={l} /></div>}
                            {l.note && <div className="mt-1 flex max-w-40 items-center gap-1 truncate text-xs text-muted-foreground" title={l.note}><StickyNote className="size-3 shrink-0" />{l.note}</div>}
                          </div>
                        </TableCell>
                        <TableCell data-label="Lead score"><ScoreNumber lead={l} /></TableCell>
                        <TableCell className="text-right tabular-nums" data-label="Likely worth">{l.predictedValue == null ? "—" : money(l.predictedValue, l.currency)}</TableCell>
                        <TableCell className="pr-5 text-right tabular-nums" data-label="Est. cost">{l.estCost == null ? "—" : money(l.estCost, l.currency)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t bg-sunken/50 px-4 py-3 text-[0.8125rem] text-muted-foreground">
                <span className="tabular">{data.total} leads</span>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2">
                    <span>Rows per page</span>
                    <NativeSelect aria-label="Rows per page" value={filters.pageSize} onChange={(e) => set({ pageSize: Number(e.target.value) })} className="h-8 pr-8 pl-2.5 text-[0.8125rem] sm:text-[0.8125rem]">
                      {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                    </NativeSelect>
                  </label>
                  <Button size="icon-sm" variant="outline" aria-label="Previous page" disabled={page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}><ChevronLeft /></Button>
                  <span className="tabular">Page {page} of {pages}</span>
                  <Button size="icon-sm" variant="outline" aria-label="Next page" disabled={page >= pages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}><ChevronRight /></Button>
                </div>
              </div>
            </Card>
          )}
        </>
      )}

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent className="gap-0 data-[side=right]:sm:max-w-[440px]">
          {open && data && (
            <>
              <SheetHeader className="gap-1.5 px-[22px] pt-[22px] pb-4">
                <SheetTitle>{leadName(open)}</SheetTitle>
                <SheetDescription>Lead from {info.name} · {when(open.createdTime, data.timezone).date}, {when(open.createdTime, data.timezone).time}</SheetDescription>
              </SheetHeader>
              <div className="flex-1 space-y-5 overflow-y-auto px-[22px] pb-6 text-sm">
                <div className="space-y-2 animate-rise">
                  {salesOps ? (
                    <StatusModelPanel lead={open} canManage={canManage} saving={update.isPending} timezone={data.timezone} onUpdate={(patch, done) => patchLead(open, patch, done)} />
                  ) : (
                    <>
                      <div className="text-[0.8125rem] font-semibold text-muted-foreground">Status</div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusControl lead={open} canManage={canManage} label="Lead status" onChange={(s) => setStatus(open, s)} />
                      </div>
                    </>
                  )}
                  {open.statusUpdatedAt && (
                    <span className="block text-xs text-muted-foreground">
                      Updated {when(open.statusUpdatedAt, data.timezone).date}{open.statusUpdatedBy ? ` by ${open.statusUpdatedBy.name}` : ""}
                    </span>
                  )}
                </div>
                <div className="animate-rise" style={vars({ "--i": 1 })}>
                  <LeadFollowUp lead={open} canManage={canManage} workspaceId={workspace.id} timezone={data.timezone} />
                </div>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 animate-rise" style={vars({ "--i": 1 })}>
                  <dt className="flex items-center gap-1.5 text-muted-foreground"><Phone className="size-3.5" aria-hidden />Phone</dt>
                  <dd className="text-right font-medium [overflow-wrap:anywhere]">{filled(open.phone) ?? "—"}</dd>
                  <dt className="flex items-center gap-1.5 text-muted-foreground"><Mail className="size-3.5" aria-hidden />Email</dt>
                  <dd className="text-right font-medium [overflow-wrap:anywhere]">{filled(open.email) ?? "—"}</dd>
                  <dt className="flex items-center gap-1.5 text-muted-foreground"><Clock className="size-3.5" aria-hidden />Received</dt>
                  <dd className="text-right font-medium">{when(open.createdTime, data.timezone).date}, {when(open.createdTime, data.timezone).time}</dd>
                </dl>
                {Object.keys(open.fields).length > 0 && (
                  <div className="space-y-2 animate-rise" style={vars({ "--i": 2 })}>
                    <div className="text-[0.8125rem] font-semibold text-muted-foreground">Form answers</div>
                    <dl className="surface-sunken divide-y overflow-hidden">
                      {Object.entries(open.fields).map(([k, v]) => (
                        <div key={k} className="grid grid-cols-[40%_1fr] gap-2 px-3.5 py-2.5"><dt className="text-muted-foreground">{k.replaceAll("_", " ")}</dt><dd className="font-medium [overflow-wrap:anywhere]">{v.join(", ")}</dd></div>
                      ))}
                    </dl>
                  </div>
                )}
                <div className="animate-rise" style={vars({ "--i": 2 })}>
                  <LeadValue key={`${open.id}-${open.value ?? ""}`} lead={open} canManage={canManage} saving={update.isPending} onSave={(value, done) => update.mutate({ id: open.id, value }, { onSuccess: () => { toast.success("Value saved"); done(); }, onError: (err) => toast.error("Couldn't save the value", { description: errorMessage(err) }) })} />
                </div>
                <div className="animate-rise" style={vars({ "--i": 2 })}>
                  <LeadScorePanel lead={open} />
                </div>
                <div className="animate-rise" style={vars({ "--i": 3 })}>
                  <LeadNote key={open.id} lead={open} canManage={canManage} saving={update.isPending} onSave={(note, done) => update.mutate({ id: open.id, note }, { onSuccess: () => { toast.success("Note saved"); done(); }, onError: (err) => toast.error("Couldn't save the note", { description: errorMessage(err) }) })} />
                </div>
                <div className="animate-rise" style={vars({ "--i": 3 })}>
                  <LeadCalls key={open.id} leadId={open.id} />
                </div>
                <div className="animate-rise" style={vars({ "--i": 3 })}>
                  <CustomerPanel key={open.id} workspaceId={workspace.id} lead={open} timezone={data.timezone} />
                </div>
                <div className="animate-rise" style={vars({ "--i": 3 })}>
                  <FollowUpsPanel key={open.id} workspaceId={workspace.id} lead={open} canManage={canManage} timezone={data.timezone} />
                </div>
                <div className="space-y-2 animate-rise" style={vars({ "--i": 4 })}>
                  <div className="text-[0.8125rem] font-semibold text-muted-foreground">Status history</div>
                  <LeadTimeline key={open.id} workspaceId={workspace.id} leadId={open.id} timezone={data.timezone} />
                </div>
                <div className="animate-rise" style={vars({ "--i": 4 })}>
                  <LeadJourney key={open.id} leadId={open.id} />
                </div>
                <div className="border-t pt-4 text-xs text-muted-foreground">
                  {sourceName(open.source)}{open.isOrganic ? " (organic)" : ""} · {filled(open.campaignName) ?? "Unknown campaign"} · {filled(open.adName) ?? filled(open.formName) ?? "—"}
                  {open.estCost != null && <> · est. {money(open.estCost, open.currency)}</>}
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** A status filter pill; the active one is ink-filled. */
function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[0.8125rem] font-semibold shadow-soft-1 transition-[background-color,color,transform,border-color] duration-200 ease-soft outline-none hover:-translate-y-px focus-visible:ring-3 focus-visible:ring-ring/45 active:scale-[0.97]",
        "[&>em]:rounded-full [&>em]:px-[7px] [&>em]:py-px [&>em]:text-xs [&>em]:not-italic",
        pressed
          ? "border-foreground bg-foreground text-background [&>em]:bg-[color-mix(in_oklch,var(--background)_20%,transparent)] [&>em]:text-background"
          : "border-border bg-card text-muted-foreground hover:text-foreground [&>em]:bg-sunken [&>em]:text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

/** What a lead is worth. A Won lead without one is nudged for it, since true ROAS needs it. */
function LeadValue({ lead, canManage, saving, onSave }: { lead: LeadDTO; canManage: boolean; saving: boolean; onSave: (value: number | null, done: () => void) => void }) {
  const [draft, setDraft] = useState(lead.value == null ? "" : String(lead.value));
  const { workspace } = useWorkspace();
  const nudge = lead.status === "WON" && lead.value == null;
  // A CRM lead's value belongs to the CRM: shown when it sends one, never typed here.
  if (!canManage || lead.platform === CRM_LEADS) return lead.value == null ? null : <div className="flex justify-between"><span className="text-muted-foreground">Value</span><span className="font-medium">{money(lead.value, lead.currency)}</span></div>;
  const parsed = draft.trim() === "" ? null : parseLeadValue(draft);
  const invalid = draft.trim() !== "" && parsed === null;
  const changed = parsed !== lead.value && !invalid;
  return (
    <div className={cn("space-y-1.5", nudge && "rounded-lg border border-warning/30 bg-warning-soft p-3")}>
      <label htmlFor={`value-${lead.id}`} className="text-muted-foreground">Value ({workspace.currency})</label>
      {nudge && <p className="text-xs">This lead is won. Add what it was worth so your ROAS and profit are real.</p>}
      <div className="flex items-center gap-2">
        <Input id={`value-${lead.id}`} inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. 25000" aria-invalid={invalid} />
        <Button size="sm" disabled={!changed || saving} onClick={() => onSave(parsed, () => undefined)}>Save value</Button>
      </div>
      {invalid && <p className="text-xs text-destructive">Enter a number, zero or more.</p>}
    </div>
  );
}

/** The team's note on a lead: editable for people who work leads, read-only for the rest. */
function LeadNote({ lead, canManage, saving, onSave }: { lead: LeadDTO; canManage: boolean; saving: boolean; onSave: (note: string | null, done: () => void) => void }) {
  const [draft, setDraft] = useState(lead.note ?? "");
  const saved = lead.note ?? "";
  if (!canManage) {
    return lead.note ? (
      <div>
        <div className="mb-1 text-muted-foreground">Note</div>
        <p className="rounded-lg border bg-muted/30 px-3 py-2 whitespace-pre-wrap">{lead.note}</p>
      </div>
    ) : null;
  }
  const tooLong = draft.length > LEAD_NOTE_MAX;
  const changed = draft.trim() !== saved.trim();
  return (
    <div className="space-y-1.5">
      <label htmlFor={`note-${lead.id}`} className="text-muted-foreground">Note</label>
      <Textarea id={`note-${lead.id}`} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Called on Monday, wants a quote for 3 rooms…" rows={3} aria-invalid={tooLong} />
      <div className="flex items-center justify-between gap-2">
        <span className={cn("text-xs text-muted-foreground tabular-nums", tooLong && "text-destructive")}>{draft.length.toLocaleString("en-IN")} / {LEAD_NOTE_MAX.toLocaleString("en-IN")}</span>
        <Button size="sm" disabled={!changed || tooLong || saving} onClick={() => onSave(draft.trim() || null, () => setDraft(draft.trim()))}>Save note</Button>
      </div>
    </div>
  );
}
