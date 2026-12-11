"use client";

import { CHANNEL_LABELS, type HeatmapAdFilter, type SiteHeatmapSourcesDTO } from "@ashniva/shared";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

const CLICK_ID_LABELS: Record<string, string> = { gclid: "Google Ads click", fbclid: "Meta ads click", msclkid: "Microsoft Ads click", ttclid: "TikTok ads click", li_fat_id: "LinkedIn ads click" };
const SEP = "\u0001";

/** Per-ad heatmap: pick one campaign/ad, or a click id type or channel, to see only those visitors' clicks and scrolling. */
export function HeatmapAdFilterControls({ sources, filter, onFilter }: { sources?: SiteHeatmapSourcesDTO; filter: HeatmapAdFilter; onFilter: (f: HeatmapAdFilter) => void }) {
  if (!sources) return null;
  const adValue = filter.campaign || filter.ad ? `${filter.campaign ?? ""}${SEP}${filter.ad ?? ""}` : "";
  const known = sources.ads.some((a) => `${a.campaign ?? ""}${SEP}${a.ad ?? ""}` === adValue);
  const active = !!(filter.campaign || filter.ad || filter.source);
  const select = "h-10 max-w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm font-medium";
  return (
    <>
      <select
        aria-label="Campaign or ad"
        value={adValue}
        onChange={(e) => {
          const [campaign, ad] = e.target.value ? e.target.value.split(SEP) : ["", ""];
          onFilter({ ...filter, campaign: campaign || undefined, ad: ad || undefined });
        }}
        className={select}
      >
        <option value="">All campaigns and ads</option>
        {!known && adValue && <option value={adValue}>{[filter.campaign, filter.ad].filter(Boolean).join(" · ")}</option>}
        {sources.ads.map((a) => {
          const v = `${a.campaign ?? ""}${SEP}${a.ad ?? ""}`;
          return <option key={v} value={v}>{[a.campaign ?? "(no campaign)", a.ad].filter(Boolean).join(" · ")} · {a.sessions} visits</option>;
        })}
      </select>
      <select aria-label="Ad platform or channel" value={filter.source ?? ""} onChange={(e) => onFilter({ ...filter, source: e.target.value || undefined })} className={select}>
        <option value="">All sources</option>
        {sources.clickIds.map((c) => <option key={c.type} value={c.type}>{CLICK_ID_LABELS[c.type] ?? c.type} · {c.sessions}</option>)}
        {sources.channels.map((c) => <option key={c.channel} value={c.channel}>{CHANNEL_LABELS[c.channel]} · {c.sessions}</option>)}
      </select>
      {active && <Button variant="ghost" size="sm" onClick={() => onFilter({})}><X />Clear</Button>}
    </>
  );
}
