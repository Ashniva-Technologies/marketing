"use client";

import {
  CREATIVE_TAXONOMY,
  type Confidence,
  type CreativeCompareDTO,
  type CreativeInsightsDTO,
  type CreativeTagRunDTO,
  type MetricEstimate,
  type TagStatsDTO,
} from "@ashniva/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Scale, Sparkles, Tags, TrendingDown, TrendingUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/ui/section-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api";
import { useDateRange } from "@/lib/date-range";
import { money, multiple, number, percent } from "@/lib/format";
import { cn } from "@/lib/utils";

export const insightsKey = (ws: string, from?: string, to?: string) => ["creative-insights", ws, from ?? "", to ?? ""] as const;

const CONFIDENCE: Record<Confidence, { label: string; variant: "success" | "info" | "secondary" | "outline" }> = {
  high: { label: "Very likely", variant: "success" },
  medium: { label: "Likely", variant: "info" },
  low: { label: "Unclear", variant: "secondary" },
  not_enough_data: { label: "Not enough data", variant: "outline" },
};

export function ConfidenceBadge({ c }: { c: Confidence }) {
  return (
    <Badge variant={CONFIDENCE[c].variant} className="h-5 px-1.5 text-[10px] font-semibold">
      {CONFIDENCE[c].label}
    </Badge>
  );
}

/** Shared "Tag ads" action: queues AI tagging (worker), with the auto-tag switch next to it. */
export function TagControls({ data }: { data: Pick<CreativeInsightsDTO, "autoTag" | "aiBlocked" | "pending" | "adsWithSpend" | "adsTagged"> }) {
  const { workspace, can } = useWorkspace();
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: (retag: boolean) => api<CreativeTagRunDTO>(`/workspaces/${workspace.id}/creative-insights/tag`, { method: "POST", body: { retag } }),
    onSuccess: (r) => {
      toast.success(r.queued ? `${r.queued} creatives queued for AI tags. They appear here within a few minutes.` : "Everything is already tagged.");
      void qc.invalidateQueries({ queryKey: ["creative-insights", workspace.id] });
      void qc.invalidateQueries({ queryKey: ["creative-tagged-ads", workspace.id] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const auto = useMutation({
    mutationFn: (autoTag: boolean) => api<{ autoTag: boolean }>(`/workspaces/${workspace.id}/creative-insights/settings`, { method: "PUT", body: { autoTag } }),
    onSuccess: (r) => {
      toast.success(r.autoTag ? "New ads will be tagged automatically." : "Automatic tagging is off.");
      void qc.invalidateQueries({ queryKey: ["creative-insights", workspace.id] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (!can("campaigns:edit")) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2">
        <Switch id="auto-tag" checked={data.autoTag} disabled={auto.isPending} onCheckedChange={(v) => auto.mutate(v)} />
        <Label htmlFor="auto-tag" className="text-sm font-normal text-muted-foreground">
          Tag new ads automatically
        </Label>
      </div>
      <Button onClick={() => run.mutate(false)} disabled={run.isPending || Boolean(data.aiBlocked)} aria-describedby={data.aiBlocked ? "tag-blocked" : undefined}>
        {run.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Tag ads
      </Button>
      {data.aiBlocked && (
        <p id="tag-blocked" className="basis-full text-xs text-muted-foreground">
          Tagging is paused: {data.aiBlocked}
        </p>
      )}
    </div>
  );
}

function useInsights() {
  const { workspace } = useWorkspace();
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: insightsKey(workspace.id, from, to),
    queryFn: () => api<CreativeInsightsDTO>(`/workspaces/${workspace.id}/creative-insights`, { query: { from, to } }),
    enabled: ready,
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (q.state.data?.pending ? 30_000 : false),
  });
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

export function WhatWorks() {
  const q = useInsights();
  if (q.isError) return <ErrorState message="Couldn't load creative insights." onRetry={() => q.refetch()} />;
  const d = q.data;
  if (!d) return <div className="space-y-4"><Skeleton className="h-24 w-full" /><Skeleton className="h-72 w-full" /></div>;

  const tagged = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <p className="text-sm text-muted-foreground">
        {d.adsTagged} of {d.adsWithSpend} ads with spend are tagged
        {d.pending ? ` · ${d.pending} waiting for AI` : ""}
        {d.failed ? ` · ${d.failed} couldn't be read` : ""}
        {d.aiBlocked ? ` · ${d.aiBlocked}` : ""}
      </p>
      <TagControls data={d} />
    </div>
  );

  if (d.adsTagged === 0) {
    return (
      <div className="space-y-4">
        {tagged}
        <EmptyState
          icon={Tags}
          title={d.adsWithSpend ? "No ads are tagged yet" : "No ad spend in this range"}
          description={
            d.adsWithSpend
              ? "Tag ads reads each ad's picture and copy with AI (it uses AI tokens; the same creative is read once). Then this page shows which hooks, offers, formats and styles get you cheaper results."
              : "Sync your ad accounts (ad-level data) or pick a longer date range."
          }
        />
      </div>
    );
  }

  const cur = d.currency;
  const metricName = d.dimensions[0]?.tags[0]?.verdictMetric === "cpa" ? "cost per result" : "click-through rate";
  return (
    <div className="space-y-6">
      {tagged}
      <div className="grid grid-cols-2 gap-5 md:grid-cols-4">
        <Figure label="Tagged spend" value={money(d.taggedSpend, cur)} note={`of ${money(d.totalSpend, cur)}`} />
        <Figure label="CTR (spend-weighted)" value={percent(d.overall.ctr)} />
        <Figure label="Cost per result" value={money(d.overall.cpa, cur)} note={`${number(d.overall.conversions)} results`} />
        <Figure label="ROAS" value={d.overall.roas ? multiple(d.overall.roas) : "—"} note={d.overall.hookRate != null ? `Hook rate ${percent(d.overall.hookRate, 1)} (Meta video)` : undefined} />
      </div>

      <SectionCard title="What works" description={`Tags that clearly beat (or trail) your other tagged ads on ${metricName}${d.insights.some((i) => i.metric === "roas") ? " and ROAS" : ""}. Only tags with ${money(d.minSpend, cur)}+ spend and 3+ ads count.`}>
        {d.insights.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tag stands out with enough confidence yet. More ads, spend or a longer range help.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {d.insights.map((i) => (
              <li key={`${i.key}-${i.metric}`} className={cn("flex gap-3 rounded-xl border p-3", i.kind === "winner" ? "border-success/30 bg-success-soft/40" : "border-warning/30 bg-warning-soft/40")}>
                {i.kind === "winner" ? <TrendingUp className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <TrendingDown className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />}
                <div className="min-w-0 space-y-1">
                  <p className="text-sm">{i.text}</p>
                  <ConfidenceBadge c={i.confidence} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <Compare data={d} />

      {d.dimensions.map((dim) => (
        <SectionCard key={dim.key} title={dim.label} flush>
          <DimensionTable tags={dim.tags} currency={cur} />
        </SectionCard>
      ))}

      <p className="text-xs text-muted-foreground">
        How sure: each tag&apos;s ads are resampled 400 times (bootstrap over ads) and compared with your other tagged ads; the range is the 90% interval. {d.holdRateNote} {d.fxNote}
      </p>
    </div>
  );
}

const est = (e: MetricEstimate, fmt: (v: number | null) => string) => (
  <span title={e.low != null && e.high != null ? `90% range ${fmt(e.low)} – ${fmt(e.high)}` : undefined}>
    {fmt(e.value)}
    {e.lift != null && Math.abs(e.lift) >= 0.05 && (
      <span className={cn("ml-1 text-[11px]", e.lift > 0 ? "text-success" : "text-destructive")}>
        {e.lift > 0 ? "+" : "−"}
        {Math.round(Math.abs(e.lift) * 100)}%
      </span>
    )}
  </span>
);

function DimensionTable({ tags, currency }: { tags: TagStatsDTO[]; currency: string }) {
  const max = Math.max(...tags.map((t) => t.spendShare), 0.0001);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b text-left text-[11px] tracking-wide text-muted-foreground uppercase">
            <th className="px-5 py-2 font-semibold">Tag</th>
            <th className="px-3 py-2 text-right font-semibold">Ads</th>
            <th className="px-3 py-2 font-semibold">Spend</th>
            <th className="px-3 py-2 text-right font-semibold">CTR</th>
            <th className="px-3 py-2 text-right font-semibold">Cost / result</th>
            <th className="px-3 py-2 text-right font-semibold">ROAS</th>
            <th className="px-3 py-2 text-right font-semibold">Hook rate</th>
            <th className="px-5 py-2 text-right font-semibold">Verdict</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {tags.map((t) => (
            <tr key={t.key} className={cn(!t.enoughData && "text-muted-foreground")}>
              <td className="px-5 py-2.5 font-medium">{t.label}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{t.ads}</td>
              <td className="px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${(t.spendShare / max) * 100}%` }} />
                  </div>
                  <span className="tabular-nums">{money(t.spend, currency)}</span>
                </div>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">{est(t.ctr, (v) => percent(v))}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{est(t.cpa, (v) => money(v, currency))}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{t.conversionValue > 0 ? est(t.roas, (v) => multiple(v)) : "—"}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{t.hookRate.value != null ? est(t.hookRate, (v) => percent(v, 1)) : "—"}</td>
              <td className="px-5 py-2.5 text-right">
                <span className="inline-flex items-center gap-1.5">
                  {t.verdict === "better" && <span className="text-xs font-semibold text-success">Better</span>}
                  {t.verdict === "worse" && <span className="text-xs font-semibold text-warning">Worse</span>}
                  {t.verdict === "same" && <span className="text-xs text-muted-foreground">No clear difference</span>}
                  {t.confidence !== "low" && <ConfidenceBadge c={t.confidence} />}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Compare({ data }: { data: CreativeInsightsDTO }) {
  const { workspace } = useWorkspace();
  const { from, to } = useDateRange();
  const options = data.dimensions.flatMap((d) => d.tags.map((t) => ({ key: t.key, label: `${d.label}: ${t.label}` })));
  const [a, setA] = useState<string>("");
  const [b, setB] = useState<string>("others");
  const q = useQuery({
    queryKey: ["creative-compare", workspace.id, from, to, a, b],
    queryFn: () => api<CreativeCompareDTO>(`/workspaces/${workspace.id}/creative-insights/compare`, { query: { from, to, a, b: b === "others" ? undefined : b } }),
    enabled: Boolean(a),
  });
  if (options.length < 2) return null;
  const dimOf = (k: string) => CREATIVE_TAXONOMY.find((d) => d.key === k.split(":")[0])?.label;
  return (
    <SectionCard title="Compare two tags" description="Pick a tag and compare it with another one, or with all other tagged ads.">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={a} onValueChange={setA}>
          <SelectTrigger className="w-64" aria-label="First tag"><SelectValue placeholder="Pick a tag" /></SelectTrigger>
          <SelectContent>{options.map((o) => <SelectItem key={o.key} value={o.key}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
        <Scale className="size-4 text-muted-foreground" aria-hidden />
        <Select value={b} onValueChange={setB}>
          <SelectTrigger className="w-64" aria-label="Second tag"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="others">All other tagged ads</SelectItem>
            {options.filter((o) => o.key !== a && (!a || dimOf(o.key) === dimOf(a))).map((o) => <SelectItem key={o.key} value={o.key}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {q.data && (
        <div className="mt-4 space-y-2">
          <p className="text-sm font-medium">{q.data.text}</p>
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            {[q.data.a, q.data.b].map((s) => (
              <div key={s.key} className="rounded-xl border p-3">
                <div className="font-semibold">{s.label}</div>
                <div className="text-muted-foreground">
                  {s.ads} ads · {money(s.spend, data.currency)} · CTR {percent(s.ctr.value)} · cost/result {money(s.cpa.value, data.currency)}
                  {s.conversionValue > 0 ? ` · ROAS ${multiple(s.roas.value)}` : ""}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {q.isError && <p className="mt-3 text-sm text-destructive">{errorMessage(q.error)}</p>}
    </SectionCard>
  );
}
