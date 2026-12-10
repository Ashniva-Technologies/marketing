"use client";

import { OFFLINE_MATCH_LABELS, type OfflineReportDTO } from "@ashniva/shared";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { ImportFlow } from "@/components/offline-sales/import-flow";
import { ImportHistory, OfflineSettingsCard, SheetsCard } from "@/components/offline-sales/settings-cards";
import { PlatformIcon } from "@/components/platform-icon";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { useDateRange } from "@/lib/date-range";
import { dateTime, money, multiple } from "@/lib/format";

const dash = "—";

/** Store / POS / offline sales: import, match to leads and ads, and the offline revenue they bring. */
export default function OfflineSalesPage() {
  const { workspace, can } = useWorkspace();
  const { from, to, ready } = useDateRange();
  const qc = useQueryClient();
  const report = useQuery({
    queryKey: ["offline-report", workspace.id, from, to],
    queryFn: () => api<OfflineReportDTO>(`/workspaces/${workspace.id}/offline-sales/report`, { query: { from, to } }),
    enabled: ready,
    placeholderData: keepPreviousData,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["offline-report", workspace.id] });
    void qc.invalidateQueries({ queryKey: ["offline-imports", workspace.id] });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Offline sales" description="Store, POS and phone-order sales matched to the leads and ads that brought them." actions={<DateRangePicker />} />
      {report.isError ? <ErrorState message="Couldn't load offline sales." onRetry={() => report.refetch()} /> : !report.data ? <Skeleton className="h-64 w-full" /> : <Report data={report.data} />}
      {can("leads:manage") && <ImportFlow onImported={refresh} />}
      <div className="grid gap-6 xl:grid-cols-2">
        <OfflineSettingsCard />
        <SheetsCard onImported={refresh} />
      </div>
      <ImportHistory />
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-t-2 border-foreground pt-2.5">
      <div className="text-[0.6875rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</div>
      <div className="text-2xl font-bold tracking-tight tabular-nums">{value}</div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

function Report({ data }: { data: OfflineReportDTO }) {
  const cur = data.currency;
  const t = data.totals;
  const totalSplit = data.split.reduce((s, x) => s + x.revenue, 0);
  if (t.sales === 0) {
    return <p className="surface-card p-5 text-sm text-muted-foreground">No offline sales in this range yet. Import a file below, add a Google Sheet, or send sales through the Developer API.</p>;
  }
  return (
    <>
      <section className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 xl:grid-cols-6" data-testid="offline-headline">
        <Figure label="Offline revenue" value={money(t.revenue, cur)} note={`${t.sales.toLocaleString("en-IN")} sales`} />
        <Figure label="Match rate" value={`${Math.round(t.matchRate * 100)}%`} note={`${t.matched} matched`} />
        <Figure label="Tied to ads" value={money(t.attributedRevenue, cur)} />
        <Figure label="Online revenue" value={money(t.onlineRevenue, cur)} note="Won leads + Shopify" />
        <Figure label="Offline share" value={totalSplit ? `${Math.round((t.offlineRevenue / totalSplit) * 100)}%` : dash} />
        <Figure label="Average sale" value={money(t.revenue / t.sales, cur)} />
      </section>

      <SectionCard rise title="Online vs offline" description="Revenue in the range: won leads' value (offline sales added to a lead are counted once, as offline), Shopify orders, and store sales.">
        <div className="space-y-2.5">
          {data.split.map((s) => (
            <div key={s.label} className="grid grid-cols-[12rem_1fr_7rem] items-center gap-3 text-sm">
              <span>{s.label}</span>
              <span className="h-2.5 rounded-full bg-muted">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${totalSplit ? Math.max(1, (s.revenue / totalSplit) * 100) : 0}%` }} />
              </span>
              <span className="text-right font-semibold tabular-nums">{money(s.revenue, cur)}</span>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard flush rise title="Offline revenue by campaign" description="Sales credited to the campaign their lead, ad click, website visit or coupon code came from, against the campaign's spend.">
        <div className="overflow-x-auto">
          <table className="soft-table w-full text-sm" data-testid="offline-by-campaign">
            <thead><tr><th className="pl-5!">Campaign</th><th className="text-right">Sales</th><th className="text-right">Revenue</th><th className="text-right">Spend</th><th className="pr-5! text-right">Offline ROAS</th></tr></thead>
            <tbody>
              {data.byCampaign.map((r) => (
                <tr key={r.campaignId ?? r.name}>
                  <td className="max-w-80 truncate pl-5! font-semibold"><span className="inline-flex items-center gap-2">{r.platform && <PlatformIcon platform={r.platform} className="size-4" />}{r.name}</span></td>
                  <td className="text-right tabular-nums">{r.sales}</td>
                  <td className="text-right tabular-nums">{money(r.revenue, cur)}</td>
                  <td className="text-right tabular-nums">{r.spend ? money(r.spend, cur) : dash}</td>
                  <td className="pr-5! text-right font-semibold tabular-nums">{r.roas == null ? dash : multiple(r.roas)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard flush rise title="How sales were matched" description="Strongest signal per sale: order number or click id (exact), phone / email, website visitor, coupon.">
          <table className="soft-table w-full text-sm">
            <thead><tr><th className="pl-5!">Match</th><th className="text-right">Sales</th><th className="pr-5! text-right">Revenue</th></tr></thead>
            <tbody>
              {data.byMatch.map((m) => (
                <tr key={m.matchedBy}><td className="pl-5!">{OFFLINE_MATCH_LABELS[m.matchedBy]}</td><td className="text-right tabular-nums">{m.sales}</td><td className="pr-5! text-right tabular-nums">{money(m.revenue, cur)}</td></tr>
              ))}
            </tbody>
          </table>
        </SectionCard>
        <SectionCard flush rise title="By store">
          <table className="soft-table w-full text-sm">
            <thead><tr><th className="pl-5!">Store</th><th className="text-right">Sales</th><th className="text-right">Matched</th><th className="pr-5! text-right">Revenue</th></tr></thead>
            <tbody>
              {data.byLocation.map((l) => (
                <tr key={l.location}><td className="pl-5!">{l.location}</td><td className="text-right tabular-nums">{l.sales}</td><td className="text-right tabular-nums">{l.matched}</td><td className="pr-5! text-right tabular-nums">{money(l.revenue, cur)}</td></tr>
              ))}
            </tbody>
          </table>
        </SectionCard>
      </div>

      <SectionCard flush rise title="Latest sales">
        <div className="overflow-x-auto">
          <table className="soft-table w-full text-sm">
            <thead><tr><th className="pl-5!">Date</th><th>Order</th><th className="text-right">Amount</th><th>Store</th><th>Match</th><th className="pr-5!">Lead / campaign</th></tr></thead>
            <tbody>
              {data.recent.map((s) => (
                <tr key={s.id}>
                  <td className="pl-5! whitespace-nowrap">{dateTime(s.orderedAt)}</td>
                  <td>{s.orderId}</td>
                  <td className="text-right tabular-nums">{money(s.amount, s.currency)}</td>
                  <td>{s.location ?? dash}</td>
                  <td>{s.matchedBy ? `${OFFLINE_MATCH_LABELS[s.matchedBy]} · ${s.confidence}%` : "Not matched"}</td>
                  <td className="max-w-72 truncate pr-5!">{[s.leadName, s.campaignName].filter(Boolean).join(" · ") || dash}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </>
  );
}
