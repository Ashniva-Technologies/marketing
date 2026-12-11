"use client";

import { VITAL_LIMITS, vitalRating, type HeatmapAdFilter, type SiteExperienceDTO, type SiteHeatmapWithSourcesDTO, type VitalKey, type VitalRating } from "@ashniva/shared";
import { AlertTriangle, MousePointerClick, Zap } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/states";
import { HeatmapAdFilterControls } from "@/components/site/heatmap-ad-filter";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

const DEVICES = [
  { id: "all", label: "All devices" },
  { id: "desktop", label: "Desktop" },
  { id: "mobile", label: "Mobile" },
  { id: "tablet", label: "Tablet" },
] as const;

/** Page picker and device filter above the heatmap. */
export function HeatmapView({ data, device, onDevice, onPath, domain, adFilter, onAdFilter }: { data: SiteHeatmapWithSourcesDTO; device: string; onDevice: (d: string) => void; onPath: (p: string) => void; domain: string; adFilter?: HeatmapAdFilter; onAdFilter?: (f: HeatmapAdFilter) => void }) {
  const [behind, setBehind] = useState(false);
  const height = Math.max(640, data.maxY + 240);
  const peak = Math.max(1, ...data.cells.map((c) => c.n));
  const none = data.paths.length === 0;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <select aria-label="Page" value={data.path} onChange={(e) => onPath(e.target.value)} className="h-10 max-w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm font-medium">
          {data.paths.length === 0 && <option value={data.path}>{data.path}</option>}
          {data.paths.map((p) => <option key={p.path} value={p.path}>{p.path} · {p.views} views</option>)}
        </select>
        <div role="group" aria-label="Device" className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
          {DEVICES.map((d) => (
            <button key={d.id} type="button" aria-pressed={device === d.id} onClick={() => onDevice(d.id)} className={cn("h-8 rounded-md px-3 text-[0.8125rem] font-semibold transition-colors", device === d.id ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground hover:text-foreground")}>{d.label}</button>
          ))}
        </div>
        {onAdFilter && <HeatmapAdFilterControls sources={data.sources} filter={adFilter ?? {}} onFilter={onAdFilter} />}
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-[0.8125rem] text-muted-foreground"><input type="checkbox" checked={behind} onChange={(e) => setBehind(e.target.checked)} />Show the page behind</label>
      </div>
      {none ? (
        <SectionCard rise><EmptyState icon={MousePointerClick} title="No clicks recorded yet" description="Clicks appear after visitors use pages that have the script. Check the Install tab." /></SectionCard>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <SectionCard rise title="Click heatmap" description={`${data.totalClicks.toLocaleString("en-IN")} clicks on ${data.views.toLocaleString("en-IN")} views. Warmer means more clicks.`} bodyClassName="px-3 sm:px-4">
            <div className="relative w-full overflow-hidden rounded-xl border bg-sunken" style={{ height: 420 }}>
              {behind && <iframe title="The page" src={`https://${domain}${data.path}`} className="pointer-events-none absolute inset-0 size-full border-0 opacity-70" sandbox="" />}
              <div className="absolute inset-0 bg-[linear-gradient(var(--border)_1px,transparent_1px)] [background-size:100%_52px] opacity-60" aria-hidden />
              {data.cells.map((c) => {
                const heat = c.n / peak;
                return (
                  <span
                    key={`${c.x}-${c.y}`}
                    className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{
                      left: `${c.x}%`,
                      top: `${(c.y / height) * 100}%`,
                      width: 34,
                      height: 34,
                      background: `radial-gradient(circle, color-mix(in oklch, ${heat > 0.66 ? "var(--destructive)" : heat > 0.33 ? "var(--warning)" : "var(--primary)"} ${Math.round(35 + heat * 55)}%, transparent) 0%, transparent 70%)`,
                    }}
                    title={`${c.n} click${c.n === 1 ? "" : "s"}`}
                  />
                );
              })}
              <span className="absolute right-3 bottom-2 text-xs text-muted-foreground">Top of page at the top · {height}px tall</span>
            </div>
            {behind && <p className="mt-2 text-xs text-muted-foreground">Some sites refuse to be shown inside other pages. If it stays blank, that is why; the dots are still right.</p>}
          </SectionCard>
          <div className="space-y-5">
            <SectionCard rise title="How far people scroll" description={data.scroll.leaves ? `Of ${data.scroll.leaves} visits that left this page` : "No scroll data yet"}>
              <ul className="space-y-2.5">
                {([["25%", data.scroll.p25], ["50%", data.scroll.p50], ["75%", data.scroll.p75], ["Bottom", data.scroll.p100]] as const).map(([label, v]) => (
                  <li key={label} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-3 text-sm">
                    <span className="font-medium">{label}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary transition-[width] duration-700 ease-out" style={{ width: `${v}%` }} /></span>
                    <span className="tabular text-muted-foreground">{v}%</span>
                  </li>
                ))}
              </ul>
            </SectionCard>
            <SectionCard rise title="Most clicked" bodyClassName="px-0 pb-1">
              {data.elements.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">No clicks on this page.</p> : (
                <ul className="divide-y">
                  {data.elements.map((e) => (
                    <li key={e.selector} className="flex items-start gap-3 px-5 py-2.5 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{e.text ?? e.selector}</div>
                        {e.text && <div className="truncate font-mono text-xs text-muted-foreground">{e.selector}</div>}
                        {(e.rage > 0 || e.dead > 0) && <div className="text-xs text-destructive">{[e.rage ? `${e.rage} rage` : "", e.dead ? `${e.dead} dead` : ""].filter(Boolean).join(" · ")}</div>}
                      </div>
                      <span className="tabular font-semibold">{e.clicks}</span>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      )}
    </div>
  );
}

const RATING_TONE: Record<VitalRating, string> = {
  good: "bg-success-soft text-success",
  improve: "bg-warning-soft text-warning",
  poor: "bg-destructive-soft text-destructive",
  none: "bg-neutral-soft text-muted-foreground",
};
const RATING_LABEL: Record<VitalRating, string> = { good: "Good", improve: "Needs work", poor: "Poor", none: "No data" };

const fmtVital = (key: VitalKey, v: number | null) => (v == null ? "—" : key === "cls" ? String(v) : v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v}ms`);

function Vital({ k, value }: { k: VitalKey; value: number | null }) {
  const r = vitalRating(k, value);
  return <span className={cn("inline-flex min-w-[3.25rem] justify-center rounded-full px-2 py-0.5 text-xs font-bold tabular", RATING_TONE[r])}>{fmtVital(k, value)}</span>;
}

export function ExperienceView({ data }: { data: SiteExperienceDTO }) {
  const rate = data.sessions ? Math.round((data.frustratedSessions / data.sessions) * 1000) / 10 : 0;
  const overall = data.vitalsOverall;
  const VK = Object.keys(VITAL_LIMITS) as VitalKey[];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3.5">
        <article className="surface-card grid gap-1 px-4 pt-4 pb-3.5 animate-rise">
          <div className="text-[0.8125rem] font-semibold text-muted-foreground">Frustrated visits</div>
          <div className="type-kpi">{rate}%</div>
          <div className="text-[0.8125rem] text-muted-foreground">{data.frustratedSessions} of {data.sessions} had rage clicks or errors</div>
        </article>
        {VK.slice(0, 3).map((k, i) => (
          <article key={k} className="surface-card grid gap-1 px-4 pt-4 pb-3.5 animate-rise" style={{ "--i": i + 1 } as React.CSSProperties}>
            <div className="text-[0.8125rem] font-semibold text-muted-foreground">{VITAL_LIMITS[k].label}</div>
            <div className="type-kpi">{fmtVital(k, overall[k])}</div>
            <div className="text-[0.8125rem]"><span className={cn("rounded-full px-2 py-0.5 text-xs font-bold", RATING_TONE[vitalRating(k, overall[k])])}>{RATING_LABEL[vitalRating(k, overall[k])]}</span> <span className="text-muted-foreground">· typical visitor</span></div>
          </article>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {([["Rage clicks", "Clicked again and again, usually because nothing happened.", data.rage], ["Dead clicks", "Clicked something that looks clickable, but nothing changed.", data.dead]] as const).map(([title, description, rows]) => (
          <SectionCard key={title} rise title={title} description={description} bodyClassName="px-0 pb-1">
            {rows.length === 0 ? <p className="px-5 py-5 text-sm text-muted-foreground">None in this range. Good.</p> : (
              <ul className="divide-y">
                {rows.map((r) => (
                  <li key={`${r.path}-${r.selector}`} className="flex items-start gap-3 px-5 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{r.path}</div>
                      {r.selector && <div className="truncate font-mono text-xs text-muted-foreground">{r.selector}</div>}
                    </div>
                    <div className="text-right"><div className="tabular font-semibold">{r.count}</div><div className="text-xs text-muted-foreground">{r.sessions} visits</div></div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        ))}
      </div>

      <SectionCard rise title="Errors on the site" description="JavaScript errors visitors ran into" bodyClassName="px-0 pb-1">
        {data.errors.length === 0 ? <p className="px-5 py-5 text-sm text-muted-foreground">No errors in this range.</p> : (
          <Table>
            <TableHeader><TableRow><TableHead>Error</TableHead><TableHead className="text-right">Times</TableHead><TableHead className="text-right">Visits</TableHead><TableHead className="text-right">Last seen</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.errors.map((e) => (
                <TableRow key={`${e.message}-${e.file}`}>
                  <TableCell className="max-w-[360px]"><div className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden /><div className="min-w-0"><div className="truncate font-medium">{e.message}</div><div className="truncate text-xs text-muted-foreground">{[e.file, e.path].filter(Boolean).join(" · ")}</div></div></div></TableCell>
                  <TableCell className="text-right tabular">{e.count}</TableCell>
                  <TableCell className="text-right tabular">{e.sessions}</TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground">{new Date(e.lastAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>

      <SectionCard rise title="Page speed" description="What the typical visitor (75th percentile) gets, page by page" bodyClassName="px-0 pb-1" action={<Zap className="size-4 text-muted-foreground" aria-hidden />}>
        {data.vitals.length === 0 ? <p className="px-5 py-5 text-sm text-muted-foreground">Speed is measured when visitors leave a page, so it shows up after the first visits.</p> : (
          <Table>
            <TableHeader><TableRow><TableHead>Page</TableHead><TableHead className="text-right">Visits</TableHead>{VK.map((k) => <TableHead key={k} className="text-right">{k.toUpperCase()}</TableHead>)}</TableRow></TableHeader>
            <TableBody>
              {data.vitals.map((v) => (
                <TableRow key={v.path}>
                  <TableCell className="max-w-[240px] truncate font-medium">{v.path}</TableCell>
                  <TableCell className="text-right tabular">{v.samples}</TableCell>
                  {VK.map((k) => <TableCell key={k} className="text-right"><Vital k={k} value={v[k]} /></TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>
    </div>
  );
}
