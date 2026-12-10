"use client";

import { monthLabel, type ProfitMonth } from "@ashniva/shared";
import { PiggyBank } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState, ErrorState } from "@/components/app/states";
import { NativeSelect } from "@/components/landing/native-select";
import { KpiTile } from "@/components/ui/kpi-tile";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { monthsAgo, useClientProfit, useProfitability } from "@/lib/billing-queries";
import { cn } from "@/lib/utils";
import { amount } from "./billing-ui";

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const tone = (v: number) => (v < 0 ? "text-destructive" : v > 0 ? "text-success" : "");

function RangeSelect({ months, onChange }: { months: number; onChange: (n: number) => void }) {
  return (
    <NativeSelect aria-label="Period" className="w-40" value={months} onChange={(e) => onChange(Number(e.target.value))}>
      {[3, 6, 12].map((n) => (
        <option key={n} value={n}>
          Last {n} months
        </option>
      ))}
    </NativeSelect>
  );
}

function ProfitRow({ label, r, currency, strong }: { label: React.ReactNode; r: ProfitMonth; currency: string; strong?: boolean }) {
  const m = (n: number) => amount(n, currency);
  return (
    <TableRow className={cn(strong && "font-bold")}>
      <TableCell className="pl-5">{label}</TableCell>
      <TableCell className="text-right tabular-nums">{m(r.invoiced)}</TableCell>
      <TableCell className="text-right tabular-nums">{m(r.collected)}</TableCell>
      <TableCell className="text-right tabular-nums">
        {m(r.teamCost)}
        <span className="block text-xs font-normal text-muted-foreground">{r.hours} h</span>
      </TableCell>
      <TableCell className="text-right tabular-nums">{m(r.otherCost)}</TableCell>
      <TableCell className={cn("text-right tabular-nums", tone(r.margin))}>{m(r.margin)}</TableCell>
      <TableCell className={cn("pr-5 text-right tabular-nums", r.marginPct != null && tone(r.marginPct))}>{pct(r.marginPct)}</TableCell>
    </TableRow>
  );
}

const HEAD = (
  <TableRow>
    <TableHead className="pl-5" />
    <TableHead className="text-right">Fees invoiced</TableHead>
    <TableHead className="text-right">Collected</TableHead>
    <TableHead className="text-right">Team time</TableHead>
    <TableHead className="text-right">Other costs</TableHead>
    <TableHead className="text-right">Margin</TableHead>
    <TableHead className="pr-5 text-right">Margin %</TableHead>
  </TableRow>
);

export function ClientProfitTab({ ws }: { ws: string }) {
  const [months, setMonths] = useState(6);
  const p = useClientProfit(ws, monthsAgo(months - 1), monthsAgo(0));
  if (p.isError) return <ErrorState message="Couldn't work out profit." onRetry={() => p.refetch()} />;
  if (!p.data) return <Skeleton className="h-80 w-full" />;
  const { totals, currency } = p.data;
  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile lift={false} label="Fees invoiced" value={amount(totals.invoiced, currency)} footnote="Before GST, without ad spend passed through" />
        <KpiTile lift={false} label="Costs" value={amount(totals.teamCost + totals.otherCost, currency)} footnote={`${totals.hours} h of team time + other costs`} />
        <KpiTile lift={false} label="Margin" value={<span className={tone(totals.margin)}>{amount(totals.margin, currency)}</span>} footnote={`${pct(totals.marginPct)} of fees`} />
        <KpiTile lift={false} label="Collected" value={amount(totals.collected, currency)} footnote="Fee share of payments received" />
      </section>
      <SectionCard rise flush title="By month" description={p.data.converted ? undefined : "Some amounts couldn't be converted to your currency and are shown as invoiced."} action={<RangeSelect months={months} onChange={setMonths} />}>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>{HEAD}</TableHeader>
            <TableBody>
              {p.data.months.map((r) => (
                <ProfitRow key={r.month} label={monthLabel(r.month)} r={r} currency={currency} />
              ))}
            </TableBody>
            <TableFooter>
              <ProfitRow label="Total" r={totals} currency={currency} strong />
            </TableFooter>
          </Table>
        </div>
      </SectionCard>
    </div>
  );
}

/** Every client side by side (owners and admins). */
export function AllClientsTab({ orgId }: { orgId: string }) {
  const [months, setMonths] = useState(6);
  const p = useProfitability(orgId, monthsAgo(months - 1), monthsAgo(0));
  if (p.isError) return <ErrorState message="Couldn't load profitability." onRetry={() => p.refetch()} />;
  if (!p.data) return <Skeleton className="h-80 w-full" />;
  const { currency } = p.data;
  return (
    <SectionCard rise flush title="Profit by client" description="Fees against team time and other costs, best margin first. Outstanding is in each client's invoice currency." action={<RangeSelect months={months} onChange={setMonths} />}>
      {p.data.rows.length === 0 ? (
        <EmptyState icon={PiggyBank} title="Nothing to compare yet" description="Issue invoices and log time to see each client's margin." />
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Client</TableHead>
                <TableHead className="text-right">Fees invoiced</TableHead>
                <TableHead className="text-right">Collected</TableHead>
                <TableHead className="text-right">Team time</TableHead>
                <TableHead className="text-right">Other costs</TableHead>
                <TableHead className="text-right">Margin</TableHead>
                <TableHead className="text-right">Margin %</TableHead>
                <TableHead className="pr-5 text-right">Outstanding</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.data.rows.map((r) => (
                <TableRow key={r.workspaceId}>
                  <TableCell className="pl-5 font-semibold">
                    <Link href={`/w/${r.workspaceId}/billing?tab=profit`} className="hover:underline">
                      {r.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{amount(r.totals.invoiced, currency)}</TableCell>
                  <TableCell className="text-right tabular-nums">{amount(r.totals.collected, currency)}</TableCell>
                  <TableCell className="text-right tabular-nums">{amount(r.totals.teamCost, currency)}</TableCell>
                  <TableCell className="text-right tabular-nums">{amount(r.totals.otherCost, currency)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", tone(r.totals.margin))}>{amount(r.totals.margin, currency)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(r.totals.marginPct)}</TableCell>
                  <TableCell className="pr-5 text-right tabular-nums">{r.outstanding ? r.outstanding.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow className="font-bold">
                <TableCell className="pl-5">All clients</TableCell>
                <TableCell className="text-right tabular-nums">{amount(p.data.totals.invoiced, currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{amount(p.data.totals.collected, currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{amount(p.data.totals.teamCost, currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{amount(p.data.totals.otherCost, currency)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", tone(p.data.totals.margin))}>{amount(p.data.totals.margin, currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(p.data.totals.marginPct)}</TableCell>
                <TableCell className="pr-5" />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
    </SectionCard>
  );
}
