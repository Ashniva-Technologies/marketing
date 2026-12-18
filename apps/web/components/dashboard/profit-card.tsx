"use client";

import { breakEvenRoas, money, multiple, profitAfterAds, type MetricSet } from "@ashniva/shared";
import { PiggyBank, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useWorkspace } from "@/components/app/workspace-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useProfitSettings } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** Profit after ads and where ROAS stands against break-even; a prompt to set the margin until it is known. */
export function ProfitCard({ totals, previous, currency, showPrevious = true }: { totals: MetricSet; previous: MetricSet; currency: string; showPrevious?: boolean }) {
  const { workspace, can } = useWorkspace();
  const settings = useProfitSettings(workspace.id);
  if (!settings.data) return <Skeleton className="h-28 rounded-xl" />;
  const margin = settings.data.marginPct;

  if (margin == null) {
    return (
      <Card className="flex-col items-start justify-between gap-4 p-5 animate-rise sm:flex-row sm:items-center" data-testid="profit-prompt">
        <div className="flex items-start gap-3.5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-lilac-soft text-lilac-ink shadow-soft-1" aria-hidden>
            <PiggyBank className="size-5" />
          </span>
          <div>
          <div className="type-section-title">See real profit, not just ROAS</div>
          <p className="mt-0.5 text-sm text-muted-foreground">Add how much of each sale you keep after product costs. We then show profit after ads and your break-even ROAS.</p>
          </div>
        </div>
        {can("workspaces:manage") && (
          <Button asChild size="sm" variant="outline"><Link href={`/w/${workspace.id}/settings/general`}>Add margin</Link></Button>
        )}
      </Card>
    );
  }

  if (totals.conversionValue <= 0) {
    return (
      <Card className="gap-1 p-5 animate-rise" data-testid="profit-card">
        <div className="type-section-title">Profit after ads</div>
        <p className="mt-0.5 text-sm text-muted-foreground">No revenue was tracked in this period, so profit can&apos;t be worked out. Make sure purchase values reach your ad platforms.</p>
      </Card>
    );
  }

  const profit = profitAfterAds(totals.spend, totals.conversionValue, margin);
  const before = showPrevious && previous.conversionValue > 0 ? profitAfterAds(previous.spend, previous.conversionValue, margin) : null;
  const breakEven = breakEvenRoas(margin);
  const good = profit >= 0;
  const fmt = (v: number) => `${v < 0 ? "−" : ""}${money(Math.abs(v), currency)}`;
  const Icon = good ? TrendingUp : TrendingDown;

  return (
    <Card className="gap-3 p-5 animate-rise" data-testid="profit-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-section-title">Profit after ads</div>
        <span className="rounded-full bg-neutral-soft px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">at a {margin}% margin</span>
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div className={cn("type-kpi flex items-center gap-2", good ? "text-success" : "text-destructive")}>
          <span className={cn("flex size-9 items-center justify-center rounded-xl", good ? "bg-success-soft" : "bg-destructive-soft")} aria-hidden>
            <Icon className="size-5" />
          </span>
          {fmt(profit)}
        </div>
        <div className="pb-1 text-sm text-muted-foreground">
          {before != null && <>Before: {fmt(before)} · </>}
          ROAS {multiple(totals.roas)} vs {multiple(breakEven)} needed to break even
        </div>
      </div>
      <p className="text-[0.8125rem] text-muted-foreground">
        {good ? "Your ads are paying for themselves and the product." : `Each ${money(1, currency)} of ads brings less margin than it costs. Look at the campaigns below break-even in “What to do today”.`}
      </p>
    </Card>
  );
}
