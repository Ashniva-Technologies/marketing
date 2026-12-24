"use client";

import { PLATFORM_INFO, type LeadPlatform, type LeadRoiRow } from "@ashniva/shared";
import { Lightbulb } from "lucide-react";
import { useState } from "react";
import { ErrorState } from "@/components/app/states";
import { StatusReportPanel } from "@/components/leads/status-report";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { money, multiple } from "@/lib/format";
import { useLeadRoi } from "@/lib/queries";
import { roiInsights } from "./lead-roi-insights";

const dash = "—";

/** Lead ROI: what each campaign's spend turned into, worst first. With `platform`, only that platform's spend, campaigns and leads. */
export function LeadRoi({ workspaceId, platform }: { workspaceId: string; platform?: LeadPlatform }) {
  const roi = useLeadRoi(workspaceId, platform);
  const [groupBy, setBy] = useState<"campaign" | "platform">("campaign");
  // One platform selected: a per-platform split would be a single row, so it is not offered.
  const by = platform ? "campaign" : groupBy;
  if (roi.isError) return <SectionCard title="Lead ROI"><ErrorState message="Couldn't load Lead ROI." onRetry={() => roi.refetch()} /></SectionCard>;
  const data = roi.data;
  if (!data) return <SectionCard title="Lead ROI"><Skeleton className="h-32 w-full" /></SectionCard>;
  if (data.totals.spend === 0 && data.totals.leads === 0) return null;

  const cur = data.currency;
  const rows: LeadRoiRow[] = by === "campaign" ? data.byCampaign : data.byPlatform;
  const showProfit = data.marginPct != null;
  const insights = roiInsights(data);
  const label = (r: LeadRoiRow) => (by === "platform" && r.platform ? PLATFORM_INFO[r.platform].name : r.name);
  const t = data.totals;
  const net = data.revenueBasis === "net";
  // Some won leads have only a booked value: the total is then not all collections, and says so.
  const pure = net && !t.bookedRevenue;

  return (
    <SectionCard
      rise
      flush
      data-testid="lead-roi"
      title="Lead ROI"
      description={`What your ad spend turned into, worst first. ${!net ? "Revenue is the value of won leads" : pure ? "Revenue is net collections: payments received less refunds" : "Revenue is net collections (payments received less refunds), and the booked value of won leads that have no billing data"}${showProfit ? `; profit uses your ${data.marginPct}% margin` : ""}.`}
      action={
        !platform && <div className="flex gap-1.5" role="group" aria-label="Group by">
          {(["campaign", "platform"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} className={cn("h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold", by === k ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
              {k === "campaign" ? "Campaigns" : "Platforms"}
            </button>
          ))}
        </div>
      }
    >
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3 px-5 pb-4">
        <Stat label="Ad spend" value={money(t.spend, cur)} />
        <Stat label="Cost per good lead" value={t.costPerQualified == null ? dash : money(t.costPerQualified, cur)} />
        {data.leadsBasis === "genuine" && <Stat label="Cost per genuine lead" value={t.costPerLead == null ? dash : money(t.costPerLead, cur)} />}
        {net && <Stat label="Gross collections" value={money(t.grossCollections ?? 0, cur)} />}
        {net && <Stat label="Refunds processed" value={money(t.refunded ?? 0, cur)} sub={t.refundRatePct == null ? undefined : `${t.refundRatePct}% refund rate`} />}
        <Stat label={!net ? "Revenue" : t.bookedRevenue ? "Net collections and bookings" : "Net collections"} value={money(t.revenue, cur)} sub={net && t.bookedRevenue ? `${money(t.revenue - t.bookedRevenue, cur)} collected, ${money(t.bookedRevenue, cur)} booked by leads with no billing data` : undefined} />
        <Stat label={pure ? "Net Collection ROAS" : "True ROAS"} value={t.roas == null ? dash : multiple(t.roas)} />
      </div>
      {insights.length > 0 && (
        <ul className="space-y-1.5 px-5 pb-4 text-sm" data-testid="lead-roi-insights">
          {insights.map((line) => (
            <li key={line} className="flex items-start gap-2"><Lightbulb className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /><span>{line}</span></li>
          ))}
        </ul>
      )}
      <div className="overflow-x-auto">
        <table className="soft-table w-full text-sm">
          <thead>
            <tr>
              <th className="pl-5!">{by === "campaign" ? "Campaign" : "Platform"}</th>
              <th className="text-right">Spend</th>
              <th className="text-right">Leads</th>
              <th className="text-right">Cost per good lead</th>
              <th className="text-right">Won</th>
              {net && <th className="text-right">Refund rate</th>}
              <th className="text-right">{pure ? "Net collections" : "Revenue"}</th>
              <th className={cn("text-right", !showProfit && "pr-5!")}>{pure ? "Net Collection ROAS" : "ROAS"}</th>
              {showProfit && <th className="pr-5! text-right">Profit</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.campaignId ?? r.platform ?? r.name}>
                <td className="max-w-64 truncate pl-5! font-semibold">{label(r)}</td>
                <td className="text-right tabular-nums">{money(r.spend, cur)}</td>
                <td className="text-right tabular-nums">{r.leads}</td>
                <td className="text-right tabular-nums">{r.costPerQualified == null ? dash : money(r.costPerQualified, cur)}</td>
                <td className="text-right tabular-nums">{r.won}{r.wonWithoutValue > 0 && <span className="text-muted-foreground" title={`${r.wonWithoutValue} won without a value`}> ({r.wonWithoutValue} no value)</span>}</td>
                {net && <td className="text-right tabular-nums">{r.refundRatePct == null ? dash : `${r.refundRatePct}%`}</td>}
                <td className="text-right tabular-nums">{money(r.revenue, cur)}</td>
                <td className={cn("text-right font-semibold tabular-nums", !showProfit && "pr-5!")}>{r.roas == null ? dash : multiple(r.roas)}</td>
                {showProfit && <td className={cn("pr-5! text-right tabular-nums", r.profit != null && r.profit < 0 && "text-destructive")}>{r.profit == null ? dash : `${r.profit < 0 ? "−" : ""}${money(Math.abs(r.profit), cur)}`}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.leadsBasis === "genuine" && <p className="px-5 py-3 text-xs text-muted-foreground" data-testid="genuine-note">Costs are worked out on genuine leads: Invalid, Duplicate and Spam leads are not counted. The Leads column still shows every lead.</p>}
      {data.statusReport && <StatusReportPanel report={data.statusReport} currency={cur} />}
      {data.fx.conversion === "unavailable" && <p className="px-5 py-3 text-xs text-muted-foreground">Some ad accounts use another currency and no exchange rate was available, so spend is shown unconverted.</p>}
    </SectionCard>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="surface-sunken px-3.5 py-3">
      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
      <div className="text-lg font-bold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground tabular-nums">{sub}</div>}
    </div>
  );
}
