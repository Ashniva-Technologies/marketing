"use client";

import { CHANNEL_LABELS, money, type SiteLeakDTO, type SiteMismatchDTO, type SiteAttributionDTO, type SiteCohortsDTO, type SiteInsightDTO } from "@ashniva/shared";
import { AlertTriangle, Lightbulb, Repeat, Target, Wallet } from "lucide-react";
import { EmptyState } from "@/components/app/states";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

export function InsightsCard({ items, onOpen }: { items: SiteInsightDTO[]; onOpen: (tab: SiteInsightDTO["tab"]) => void }) {
  if (!items.length) return null;
  return (
    <SectionCard rise title="What to fix next" description="Found from this period's visits. Most important first.">
      <ul className="space-y-2.5">
        {items.map((i) => (
          <li key={i.title}>
            <button type="button" onClick={() => onOpen(i.tab)} className="flex w-full items-start gap-3 rounded-lg p-2 text-left transition-colors hover:bg-muted">
              <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg", i.level === "high" ? "bg-destructive-soft text-destructive" : "bg-warning-soft text-warning")}>
                {i.level === "high" ? <AlertTriangle className="size-4" aria-hidden /> : <Lightbulb className="size-4" aria-hidden />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{i.title}</span>
                <span className="block text-[0.8125rem] text-muted-foreground">{i.detail}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

export function AttributionView({ data }: { data: SiteAttributionDTO }) {
  const t = data.totals;
  if (!data.rows.length) {
    return <SectionCard rise><EmptyState icon={Target} title="Nothing to credit yet" description="After visitors fill a form with their email or phone and that lead reaches Leads, you will see which ad or channel brought them. Needs the tracking script on your website (Install tab); leads added in your CRM don't create visits." /></SectionCard>;
  }
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3.5">
        {([["Leads in period", t.leads, ""], ["Traced to a website visit", t.matched, t.leads ? `${Math.round((t.matched / t.leads) * 100)}% of leads` : ""], ["Not traced", t.unmatched, "Phone calls, other forms, or typed a different email"]] as const).map(([label, value, note], i) => (
          <article key={label} className="surface-card grid gap-1 px-4 pt-4 pb-3.5 animate-rise" style={{ "--i": i } as React.CSSProperties}>
            <div className="text-[0.8125rem] font-semibold text-muted-foreground">{label}</div>
            <div className="type-kpi">{value}</div>
            <div className="text-[0.8125rem] text-muted-foreground">{note || " "}</div>
          </article>
        ))}
      </div>
      <SectionCard rise title="Which ads and channels brought the leads" description="First touch is what first brought the visitor. Last touch is what they came from just before becoming a lead." bodyClassName="px-0 pb-1">
        <Table>
          <TableHeader><TableRow><TableHead>Campaign or channel</TableHead><TableHead className="text-right">Visits</TableHead><TableHead className="text-right">Leads (first touch)</TableHead><TableHead className="text-right">Leads (last touch)</TableHead><TableHead className="text-right">Visit to lead</TableHead><TableHead className="text-right">Qualified</TableHead><TableHead className="text-right">Won</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.rows.map((r) => (
              <TableRow key={r.label}>
                <TableCell><div className="font-medium">{r.label}</div>{r.channel && <div className="text-xs text-muted-foreground">{CHANNEL_LABELS[r.channel]}</div>}</TableCell>
                <TableCell className="text-right tabular">{r.visits}</TableCell>
                <TableCell className="text-right tabular font-semibold">{r.firstTouchLeads}</TableCell>
                <TableCell className="text-right tabular">{r.lastTouchLeads}</TableCell>
                <TableCell className="text-right tabular">{r.visits ? pct(r.leadRate) : "—"}</TableCell>
                <TableCell className="text-right tabular">{r.qualified}</TableCell>
                <TableCell className="text-right tabular">{r.won}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}

const shade = (v: number) => `color-mix(in oklab, var(--color-primary) ${Math.round(8 + v * 80)}%, transparent)`;

export function CohortsView({ data }: { data: SiteCohortsDTO }) {
  if (!data.cohorts.length) return <SectionCard rise><EmptyState icon={Repeat} title="No visitors yet" description="Each week's new visitors and how many came back show up here." /></SectionCard>;
  return (
    <SectionCard rise title="Do visitors come back?" description="Each row is the people who first visited that week. The columns show how many returned in the weeks after." bodyClassName="px-0 pb-3">
      <div className="overflow-x-auto px-5">
        <table className="w-full min-w-[520px] border-separate border-spacing-1 text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-2 font-semibold">First visit week</th><th className="px-2 font-semibold">New</th>{Array.from({ length: data.weeks }, (_, i) => <th key={i} className="px-2 text-center font-semibold">Week {i + 1}</th>)}</tr></thead>
          <tbody>
            {data.cohorts.map((c) => (
              <tr key={c.week}>
                <td className="py-1 pr-2 whitespace-nowrap">{new Date(`${c.week}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</td>
                <td className="px-2 tabular font-semibold">{c.size}</td>
                {Array.from({ length: data.weeks }, (_, i) => {
                  const v = c.returned[i];
                  return <td key={i} className="rounded-md px-2 py-1.5 text-center text-xs tabular" style={v == null ? undefined : { background: shade(v) }}>{v == null ? "" : pct(v)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

/** What visits that hit a problem cost in ad money, in plain words for a client. */
export function LeakCard({ data }: { data: SiteLeakDTO }) {
  if (!data.spend || !data.paidVisits) {
    return <SectionCard rise title="Money lost to website problems" description="Needs ads that land on this website and some paid visits."><EmptyState icon={Wallet} title="Nothing to price yet" description="Once ads send visitors here, you will see how much of that spend went to visits that hit a problem." /></SectionCard>;
  }
  return (
    <SectionCard rise title="Money lost to website problems" description={`An estimate. Each paid visit cost about ${money(data.costPerVisit, data.currency)}.`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <div className="type-kpi">{money(data.wastedMoney, data.currency)}</div>
          <p className="text-sm text-muted-foreground">of {money(data.spend, data.currency)} spent went to {data.affectedVisits} visits that hit a problem{data.estLeadsLost > 0 ? `, about ${data.estLeadsLost} lead${data.estLeadsLost === 1 ? "" : "s"} lost` : ""}.</p>
        </div>
        <ul className="divide-y text-sm">
          {data.problems.map((p) => (
            <li key={p.key} className="flex items-center justify-between gap-3 py-2"><span>{p.label}</span><span className="tabular-nums text-muted-foreground">{p.visits} visits · {money(p.money, data.currency)}</span></li>
          ))}
        </ul>
      </div>
    </SectionCard>
  );
}

const VERDICT = { mismatch: ["Does not match", "text-destructive"], weak: ["Partly matches", "text-amber-600"], ok: ["Matches", "text-emerald-600"], unknown: ["Page not read", "text-muted-foreground"] } as const;

/** Ad promise against what the landing page says, next to how many visitors left straight away. */
export function MismatchCard({ data }: { data: SiteMismatchDTO }) {
  return (
    <SectionCard rise title="Do the ads match the page?" description="Compares each live ad's words with what the page it sends people to says: its title, description, headings and opening text. A mismatch is a common reason visitors leave at once.">
      {!data.rows.length ? (
        <EmptyState icon={Target} title="No live ads land on this website" description="Ads with a link to this website show up here." />
      ) : (
        <Table>
          <TableHeader><TableRow><TableHead>Ad</TableHead><TableHead>Page</TableHead><TableHead>Match</TableHead><TableHead className="text-right">Left at once</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.rows.map((r) => (
              <TableRow key={r.adId}>
                <TableCell className="max-w-64"><div className="truncate font-medium">{r.headline || r.adName}</div><div className="truncate text-xs text-muted-foreground">{r.campaignName}</div></TableCell>
                <TableCell className="max-w-64"><div className="truncate">{r.pageTitle || r.path}</div>{r.missing.length > 0 && r.verdict !== "ok" && <div className="text-xs text-muted-foreground">The ad promises, but the page never says: <span className="font-medium text-foreground">{r.missing.join(", ")}</span></div>}{r.source === "title" && <div className="text-xs text-muted-foreground">Page text could not be read, so only its title was checked.</div>}</TableCell>
                <TableCell><span className={cn("font-semibold", VERDICT[r.verdict][1])}>{VERDICT[r.verdict][0]}{r.score !== null ? ` · ${r.score}%` : ""}</span></TableCell>
                <TableCell className="text-right tabular-nums">{r.bouncePct === null ? "—" : `${r.bouncePct}% of ${r.paidVisits}`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </SectionCard>
  );
}
