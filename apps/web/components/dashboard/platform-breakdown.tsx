"use client";

import { PLATFORM_INFO, PLATFORMS, type Platform, type PlatformBreakdown as Row } from "@ashniva/shared";
import { useState } from "react";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";
import { money, moneyCompact, multiple, number } from "@/lib/format";

/**
 * Chart colours for the spend bar. Brand colours alone collide (Meta, LinkedIn, Microsoft and
 * Taboola are all near-identical blues; X and Apple are both black), so a few are shifted to a
 * related shade. Every pair of visible platforms is at least ΔE2000 15 apart, and none is too
 * dark to see on the dark theme.
 */
export const SPEND_COLORS: Partial<Record<Platform, string>> = {
  META: "#0866FF",
  GOOGLE: "#188038",
  LINKEDIN: "#003F7F",
  MICROSOFT: "#00A4EF",
  SNAPCHAT: "#F7C600",
  PINTEREST: "#E60023",
  AMAZON: "#FF9900",
  X: "#52525B",
  APPLE: "#A1A1AA",
  SPOTIFY: "#1ED760",
  CRITEO: "#FE5000",
  TABOOLA: "#B197FC",
  OUTBRAIN: "#7C2D12",
  TRADEDESK: "#0D9488",
  YAHOO: "#6001D2",
  SHOPIFY: "#004C3F",
  REDDIT: "#FF4500",
  QUORA: "#B92B27",
};

export const spendColor = (platform: Platform) => SPEND_COLORS[platform] ?? PLATFORM_INFO[platform].color;

/** Biggest spend first; equal spend falls back to the fixed platform order, so the bar never reshuffles. */
export const sortBySpend = (rows: Row[]) =>
  [...rows].sort((a, b) => b.metrics.spend - a.metrics.spend || PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform));

/** Rows shown before "+ N more platforms". */
const SHOWN = 5;

export function PlatformBreakdown({ rows: unsorted, currency }: { rows: Row[]; currency: string }) {
  const rows = sortBySpend(unsorted);
  const total = rows.reduce((s, r) => s + r.metrics.spend, 0);
  const top = rows[0]?.metrics.spend ?? 0;
  const [expanded, setExpanded] = useState(false);
  const hidden = rows.length - SHOWN;
  const shown = expanded || hidden <= 1 ? rows : rows.slice(0, SHOWN);

  return (
    <SectionCard rise title="Spend by platform" description="Share of spend and return for the selected period">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-3.5 pb-2 text-xs font-semibold text-muted-foreground sm:gap-x-4">
        <span>Platform</span>
        <span className="w-20 text-right">Spend</span>
        <span className="hidden w-14 text-right sm:block">Conv.</span>
        <span className="w-12 text-right">ROAS</span>
      </div>
      <ul className="divide-y">
        {rows.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No spend in this period.</li>}
        {shown.map((r, i) => {
          const share = total ? r.metrics.spend / total : 0;
          return (
            <li key={r.platform} className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-x-3.5 gap-y-2 py-2.5 text-sm sm:gap-x-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <PlatformIcon platform={r.platform} size="md" />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{PLATFORM_INFO[r.platform].name}</div>
                  <div className="text-xs font-medium text-muted-foreground tabular">{(share * 100).toFixed(1)}% of spend</div>
                </div>
              </div>
              <span className="w-20 text-right font-semibold tabular" title={money(r.metrics.spend, currency)}>{moneyCompact(r.metrics.spend, currency)}</span>
              <span className="hidden w-14 text-right text-muted-foreground tabular sm:block">{number(r.metrics.conversions, { currency })}</span>
              <span className="w-12 text-right text-muted-foreground tabular">{multiple(r.metrics.roas)}</span>
              <div className="col-span-full h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
                <div
                  className="h-full rounded-full transition-[width] duration-700 ease-soft-out animate-grow-x"
                  style={{ width: `${top ? (r.metrics.spend / top) * 100 : 0}%`, background: spendColor(r.platform), "--i": i } as React.CSSProperties}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {hidden > 1 && (
        <Button variant="link" size="sm" className="mt-1 h-auto px-0" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Show fewer" : `+ ${hidden} more platforms`}
        </Button>
      )}
    </SectionCard>
  );
}
