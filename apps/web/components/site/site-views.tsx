"use client";

import { CHANNEL_LABELS, SITE_GOALS_MAX, SITE_SCRIPT_PATH, type SiteFunnelDTO, type SiteGoal, type SiteOverviewDTO, type SitePropertyDTO, type SiteRealtimeDTO } from "@ashniva/shared";
import { Activity, Check, Copy, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { AnimatedNumber } from "@/components/animated-number";
import { EmptyState } from "@/components/app/states";
import { CallTrackingSettings } from "@/components/site/calls-views";
import { LinkedDomainsCard } from "@/components/site/linked-domains";
import { UtmBuilder } from "@/components/site/utm-views";
import { Button } from "@/components/ui/button";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toastError } from "@/lib/forms";
import { copyText } from "@/lib/clipboard";
import { shortDate } from "@/lib/format";
import { useRunFunnel, useSiteMutations, useSiteShareMutations, useSiteShares } from "@/lib/site-queries";

const num = (v: number) => v.toLocaleString("en-IN");
const Num = ({ v }: { v: number }) => <AnimatedNumber value={v} format={num} />;
const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
const dur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const rise = (i: number) => ({ "--i": i }) as React.CSSProperties;

function Tile({ label, value, hint, i }: { label: string; value: React.ReactNode; hint?: string; i: number }) {
  return (
    <article className="surface-card lift grid min-w-0 content-start gap-1 px-4 pt-4 pb-3.5 animate-rise" style={rise(i)}>
      <div className="text-[0.8125rem] leading-snug font-semibold text-muted-foreground">{label}</div>
      <div className="type-kpi truncate">{value}</div>
      {hint && <div className="text-[0.8125rem] text-muted-foreground">{hint}</div>}
    </article>
  );
}

/** A row of horizontal bars: label, a proportional bar, and the number. */
function Bars({ rows, empty }: { rows: { label: string; value: number }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate font-medium">{r.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary transition-[width] duration-700 ease-out" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="tabular text-muted-foreground">{r.value.toLocaleString("en-IN")}</span>
        </li>
      ))}
    </ul>
  );
}

const chartConfig = { visitors: { label: "Visitors", color: "var(--chart-1)" }, pageviews: { label: "Page views", color: "var(--chart-2)" } } satisfies ChartConfig;

export function OverviewView({ data }: { data: SiteOverviewDTO }) {
  const k = data.kpis;
  const empty = k.pageviews === 0;
  const tick = Math.max(0, Math.ceil(data.series.length / 8) - 1);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-3.5">
        <Tile i={0} label="Visitors" value={<Num v={k.visitors} />} />
        <Tile i={1} label="Sessions" value={<Num v={k.sessions} />} />
        <Tile i={2} label="Page views" value={<Num v={k.pageviews} />} />
        <Tile i={3} label="Bounce rate" value={pct(k.bounceRate)} hint="Left after one page" />
        <Tile i={4} label="Time on site" value={dur(k.avgSessionSec)} hint="Active time per session" />
        <Tile i={5} label="Goals reached" value={<Num v={k.goalConversions} />} />
      </div>
      {empty ? (
        <SectionCard rise><EmptyState icon={Activity} title="No visits in this range" description="Pick a wider date range, or open the Install tab to check the script is on the site." /></SectionCard>
      ) : (
        <>
          <SectionCard rise title="Visitors" description="People and page views per day" bodyClassName="px-2 sm:px-4">
            <ChartContainer config={chartConfig} className="aspect-auto h-[260px] w-full">
              <AreaChart data={data.series} margin={{ left: 4, right: 8, top: 8 }}>
                <defs>
                  {(["visitors", "pageviews"] as const).map((key) => (
                    <linearGradient key={key} id={`site-${key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={`var(--color-${key})`} stopOpacity={0.24} />
                      <stop offset="100%" stopColor={`var(--color-${key})`} stopOpacity={0.01} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={10} tickFormatter={shortDate} interval={tick} />
                <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} />
                <Tooltip cursor={{ stroke: "var(--border)" }} labelFormatter={(l) => shortDate(String(l))} />
                <Area type="monotone" dataKey="pageviews" stroke="var(--color-pageviews)" strokeWidth={2} fill="url(#site-pageviews)" animationDuration={800} />
                <Area type="monotone" dataKey="visitors" stroke="var(--color-visitors)" strokeWidth={2} fill="url(#site-visitors)" animationDuration={800} />
              </AreaChart>
            </ChartContainer>
          </SectionCard>
          <div className="grid gap-5 lg:grid-cols-2">
            <SectionCard rise title="Where visitors come from" description="Sessions by channel">
              <Bars rows={data.channels.map((c) => ({ label: CHANNEL_LABELS[c.channel], value: c.sessions }))} empty="No sessions yet." />
            </SectionCard>
            <SectionCard rise title="Devices" description="Sessions by device">
              <Bars rows={data.devices.map((d) => ({ label: d.device[0]!.toUpperCase() + d.device.slice(1), value: d.sessions }))} empty="No sessions yet." />
            </SectionCard>
          </div>
          <SectionCard rise title="Top pages" description="Views, plus how long people stay and how far they scroll" bodyClassName="px-0 pb-1">
            <Table>
              <TableHeader><TableRow><TableHead>Page</TableHead><TableHead className="text-right">Views</TableHead><TableHead className="text-right">Visitors</TableHead><TableHead className="text-right">Time</TableHead><TableHead className="text-right">Scroll</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.pages.map((p) => (
                  <TableRow key={p.path}>
                    <TableCell className="max-w-[260px] truncate font-medium">{p.path}</TableCell>
                    <TableCell className="text-right tabular">{p.views}</TableCell>
                    <TableCell className="text-right tabular">{p.visitors}</TableCell>
                    <TableCell className="text-right tabular">{p.avgEngagedSec == null ? "—" : dur(p.avgEngagedSec)}</TableCell>
                    <TableCell className="text-right tabular">{p.avgScrollPct == null ? "—" : `${p.avgScrollPct}%`}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </SectionCard>
          {data.campaigns.length > 0 && (
            <SectionCard rise title="Campaigns" description="Visits that came with campaign tags (UTM)" bodyClassName="px-0 pb-1">
              <Table>
                <TableHeader><TableRow><TableHead>Campaign</TableHead><TableHead>Source / medium</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Visitors</TableHead></TableRow></TableHeader>
                <TableBody>
                  {data.campaigns.map((c) => (
                    <TableRow key={`${c.source}-${c.medium}-${c.campaign}`}>
                      <TableCell className="max-w-[240px] truncate font-medium">{c.campaign}</TableCell>
                      <TableCell>{c.source} / {c.medium}</TableCell>
                      <TableCell className="text-right tabular">{c.sessions}</TableCell>
                      <TableCell className="text-right tabular">{c.visitors}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </SectionCard>
          )}
          {data.goals.length > 0 && (
            <SectionCard rise title="Goals" description="Sessions that reached each goal">
              <Bars rows={data.goals.map((g) => ({ label: `${g.name} · ${pct(g.rate)}`, value: g.conversions }))} empty="" />
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}

export function RealtimeView({ data }: { data: SiteRealtimeDTO | undefined }) {
  if (!data) return null;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,320px)_1fr]">
      <div className="space-y-5">
        <article className="surface-card grid gap-1 px-5 py-5 animate-rise">
          <div className="flex items-center gap-2 text-[0.8125rem] font-semibold text-muted-foreground"><span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-success/60" /><span className="relative inline-flex size-2.5 rounded-full bg-success" /></span>On the site right now</div>
          <div className="text-5xl font-extrabold tracking-tight tabular"><Num v={data.activeVisitors} /></div>
          <div className="text-[0.8125rem] text-muted-foreground">Active in the last 5 minutes</div>
        </article>
        <SectionCard rise title="Pages being viewed"><Bars rows={data.pages.map((p) => ({ label: p.path, value: p.visitors }))} empty="Nobody right now. Visitors show up here once the tracking script is on your website (Install tab)." /></SectionCard>
      </div>
      <SectionCard rise title="Latest activity" description="Updates every few seconds">
        {data.recent.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet. Open your website to see it appear here.</p>
        ) : (
          <ul className="divide-y">
            {data.recent.map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="w-16 shrink-0 text-xs text-muted-foreground tabular">{new Date(e.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" })}</span>
                <span className="min-w-0 flex-1 truncate">{e.type === "event" ? <><b>{e.name}</b> on {e.path}</> : <>Viewed <b>{e.path}</b></>}</span>
                {e.channel && <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-ink">{CHANNEL_LABELS[e.channel]}</span>}
                <span className="text-xs text-muted-foreground">#{e.visitor}</span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

type Step = { label: string; type: "page" | "event"; match: string };

export function FunnelView({ workspaceId, property, canRun }: { workspaceId: string; property: SitePropertyDTO; canRun: boolean }) {
  const [steps, setSteps] = useState<Step[]>([
    { label: "Landing page", type: "page", match: "/" },
    { label: "Form submitted", type: "event", match: "form_submit" },
  ]);
  const run = useRunFunnel(workspaceId, property.id);
  const result: SiteFunnelDTO | undefined = run.data;
  const set = (i: number, patch: Partial<Step>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const valid = steps.length >= 2 && steps.every((s) => s.label.trim() && s.match.trim());
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <SectionCard rise title="Steps" description={'A visit counts when it does these in order. Use a page path (it matches that page and the ones under it; "/" is the home page only) or an event name.'}>
        <div className="space-y-2.5">
          {steps.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_110px_1fr_auto]">
              <Input aria-label={`Step ${i + 1} name`} value={s.label} onChange={(e) => set(i, { label: e.target.value })} placeholder="Name" />
              <select aria-label={`Step ${i + 1} type`} value={s.type} onChange={(e) => set(i, { type: e.target.value as Step["type"] })} className="h-10 rounded-lg border border-input bg-card px-2 text-sm">
                <option value="page">Page</option>
                <option value="event">Event</option>
              </select>
              <Input aria-label={`Step ${i + 1} match`} value={s.match} onChange={(e) => set(i, { match: e.target.value })} placeholder={s.type === "page" ? "/pricing" : "form_submit"} className="col-span-2 sm:col-span-1" />
              <Button variant="ghost" size="icon" aria-label={`Remove step ${i + 1}`} disabled={steps.length <= 2} onClick={() => setSteps((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="outline" size="sm" disabled={steps.length >= 8} onClick={() => setSteps((x) => [...x, { label: "", type: "page", match: "" }])}><Plus />Add step</Button>
            <Button size="sm" disabled={!valid || !canRun || run.isPending} onClick={() => run.mutate(steps, { onError: toastError })}>Show funnel</Button>
          </div>
        </div>
      </SectionCard>
      <SectionCard rise title="Result" description="Sessions that reached each step">
        {!result ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Set the steps and press Show funnel.</p>
        ) : (
          <ol className="space-y-3">
            {result.steps.map((s, i) => (
              <li key={i} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3 text-sm"><span className="font-semibold">{i + 1}. {s.label}</span><span className="tabular text-muted-foreground">{s.sessions} · {s.ofFirstPct}%</span></div>
                <div className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out" style={{ width: `${s.ofFirstPct}%` }} /></div>
                {i > 0 && s.dropoffPct > 0 && <div className="text-xs text-destructive">{s.dropoffPct}% left before this step</div>}
              </li>
            ))}
          </ol>
        )}
      </SectionCard>
    </div>
  );
}

export function InstallView({ workspaceId, property, canManage, onRemoved }: { workspaceId: string; property: SitePropertyDTO; canManage: boolean; onRemoved: () => void }) {
  const { update, remove } = useSiteMutations(workspaceId);
  const [copied, setCopied] = useState(false);
  const [goals, setGoals] = useState<SiteGoal[]>(property.goals);
  const src = `${typeof window === "undefined" ? "" : window.location.origin}${SITE_SCRIPT_PATH}`;
  const snippet = `<script async src="${src}?k=${property.publicKey}" data-key="${property.publicKey}"></script>`;
  const changed = JSON.stringify(goals) !== JSON.stringify(property.goals);
  const setGoal = (i: number, patch: Partial<SiteGoal>) => setGoals((g) => g.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <SectionCard rise title="Add it to the website" description={`Paste this into the <head> of every page on ${property.domain}, or into Google Tag Manager as a custom HTML tag.`}>
        <div className="space-y-3">
          <pre className="surface-sunken overflow-x-auto p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{snippet}</pre>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" size="sm" onClick={async () => { if (await copyText(snippet)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } else toast.error("Couldn't copy here", { description: "Select the code and copy it yourself." }); }}>
              {copied ? <Check className="text-success" /> : <Copy />}{copied ? "Copied" : "Copy code"}
            </Button>
            <span className="text-[0.8125rem] text-muted-foreground">{property.lastEventAt ? `Receiving data · last visit ${new Date(property.lastEventAt).toLocaleString("en-IN")}` : "Waiting for the first visit…"}</span>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-[0.8125rem] text-muted-foreground">
            <li>Forms: submits are tracked automatically. Email and phone typed into a form are stored only as one-way hashes, to match the visitor with the lead. Passwords and card fields are never read. Add <code>data-ashniva-ignore</code> to a form or field to skip it.</li>
            <li>Forms: for every form the report shows which field people reach, how long they stay and where they leave. Only field names are kept, never what was typed.</li>
            <li>Own events: <code>ashniva(&quot;event&quot;, &quot;clicked_whatsapp&quot;)</code>. Cookie banner: add <code>data-require-consent</code> to the script, then call <code>ashniva(&quot;consent&quot;, true)</code> once the visitor agrees. Or add <code>data-banner</code> as well and the script shows a small accept / decline banner itself.</li>
          </ul>
        </div>
      </SectionCard>
      <SectionCard rise title="Goals" description="What counts as a win on this site.">
        <div className="space-y-2.5">
          {goals.length === 0 && <p className="text-sm text-muted-foreground">No goals yet. Try a thank-you page, or the form_submit event.</p>}
          {goals.map((g, i) => (
            <div key={g.id} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_100px_1fr_auto]">
              <Input aria-label={`Goal ${i + 1} name`} value={g.name} disabled={!canManage} onChange={(e) => setGoal(i, { name: e.target.value })} placeholder="Name" />
              <select aria-label={`Goal ${i + 1} type`} value={g.type} disabled={!canManage} onChange={(e) => setGoal(i, { type: e.target.value as SiteGoal["type"] })} className="h-10 rounded-lg border border-input bg-card px-2 text-sm">
                <option value="page">Page</option>
                <option value="event">Event</option>
              </select>
              <Input aria-label={`Goal ${i + 1} match`} value={g.match} disabled={!canManage} onChange={(e) => setGoal(i, { match: e.target.value })} placeholder={g.type === "page" ? "/thank-you" : "form_submit"} className="col-span-2 sm:col-span-1" />
              <Button variant="ghost" size="icon" aria-label={`Remove goal ${i + 1}`} disabled={!canManage} onClick={() => setGoals((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          {canManage && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="outline" size="sm" disabled={goals.length >= SITE_GOALS_MAX} onClick={() => setGoals((x) => [...x, { id: Math.random().toString(36).slice(2, 10), name: "", type: "page", match: "" }])}><Plus />Add goal</Button>
              <Button size="sm" disabled={!changed || update.isPending || goals.some((g) => !g.name.trim() || !g.match.trim())} onClick={() => update.mutate({ id: property.id, goals }, { onSuccess: () => toast.success("Goals saved"), onError: toastError })}>Save goals</Button>
            </div>
          )}
        </div>
      </SectionCard>
      <UtmBuilder title="Tag builder" compact initialUrl={`https://${property.domain}/`} />
      <ReplaySettings workspaceId={workspaceId} property={property} canManage={canManage} />
      <AutomationSettings workspaceId={workspaceId} property={property} canManage={canManage} />
      <CallTrackingSettings workspaceId={workspaceId} property={property} canManage={canManage} />
      <LinkedDomainsCard workspaceId={workspaceId} property={property} canManage={canManage} />
      {canManage && <ShareLinks workspaceId={workspaceId} property={property} />}
      {canManage && (
        <SectionCard rise title="Remove this site" description="Stops collecting visits from the script. Past data is no longer shown.">
          <Button variant="outline" disabled={remove.isPending} onClick={() => { if (window.confirm(`Stop tracking ${property.domain}?`)) remove.mutate(property.id, { onSuccess: () => { toast.success("Site removed"); onRemoved(); }, onError: toastError }); }}>Remove site</Button>
        </SectionCard>
      )}
    </div>
  );
}

function ReplaySettings({ workspaceId, property, canManage }: { workspaceId: string; property: SitePropertyDTO; canManage: boolean }) {
  const { update } = useSiteMutations(workspaceId);
  const [pct, setPct] = useState(String(property.replaySamplePct));
  const n = Number(pct);
  const valid = Number.isInteger(n) && n >= 1 && n <= 100;
  return (
    <SectionCard rise title="Session replay" description="Watch how a visit went, like a screen recording. Off until you turn it on.">
      <div className="space-y-3">
        <label className="flex items-center gap-2.5 text-sm font-medium">
          <input type="checkbox" checked={property.replayEnabled} disabled={!canManage || update.isPending} onChange={(e) => update.mutate({ id: property.id, replayEnabled: e.target.checked }, { onSuccess: () => toast.success(e.target.checked ? "Session replay is on" : "Session replay is off"), onError: toastError })} />
          Record visits on {property.domain}
        </label>
        {property.replayEnabled && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Record</span>
            <Input aria-label="Share of visits recorded" className="w-20" inputMode="numeric" value={pct} disabled={!canManage} onChange={(e) => setPct(e.target.value)} />
            <span className="text-muted-foreground">% of visits</span>
            <Button size="sm" variant="outline" disabled={!canManage || !valid || n === property.replaySamplePct || update.isPending} onClick={() => update.mutate({ id: property.id, replaySamplePct: n }, { onSuccess: () => toast.success("Saved"), onError: toastError })}>Save</Button>
          </div>
        )}
        <ul className="list-disc space-y-1 pl-5 text-[0.8125rem] text-muted-foreground">
          <li>Everything typed into a field is hidden, always. Add <code>data-ashniva-mask</code> to hide the text of any part of a page, or <code>data-ashniva-ignore</code> to leave it out completely.</li>
          <li>Recordings are deleted after 30 days. Visitors who decline consent, or send Do Not Track, are never recorded.</li>
          <li>Tell visitors about it in your privacy policy.</li>
        </ul>
      </div>
    </SectionCard>
  );
}

function AutomationSettings({ workspaceId, property, canManage }: { workspaceId: string; property: SitePropertyDTO; canManage: boolean }) {
  const { update } = useSiteMutations(workspaceId);
  const [emails, setEmails] = useState(property.weeklyEmailTo.join(", "));
  const list = emails.split(/[,\s]+/).filter(Boolean);
  return (
    <SectionCard rise title="Automatic actions" description="Let the website protect your ad money and keep your client in the loop.">
      <div className="space-y-4">
        <label className="flex items-start gap-2.5 text-sm">
          <input className="mt-1" type="checkbox" checked={property.autoPause} disabled={!canManage || update.isPending} onChange={(e) => update.mutate({ id: property.id, autoPause: e.target.checked }, { onSuccess: () => toast.success(e.target.checked ? "Ads will pause when a page breaks" : "Auto-pause is off"), onError: toastError })} />
          <span><span className="font-medium">Pause ads when their page breaks.</span> If a form stops being sent or visitors hit errors on a page, campaigns whose ads land on that exact page are paused and your team is told. Turn them back on from Campaigns once it is fixed.</span>
        </label>
        <div className="space-y-2">
          <div className="text-sm font-medium">Weekly email to your client</div>
          <p className="text-[0.8125rem] text-muted-foreground">Every Monday at 9:00 in the workspace timezone: visitors, leads, what to fix, and their report link. Separate addresses with commas (up to 5).</p>
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Client emails" className="min-w-60 flex-1" value={emails} disabled={!canManage} onChange={(e) => setEmails(e.target.value)} placeholder="client@company.com" />
            <Button variant="outline" disabled={!canManage || update.isPending || list.join(",") === property.weeklyEmailTo.join(",")} onClick={() => update.mutate({ id: property.id, weeklyEmailTo: list }, { onSuccess: () => toast.success(list.length ? "Weekly email set" : "Weekly email off"), onError: toastError })}>Save</Button>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

function ShareLinks({ workspaceId, property }: { workspaceId: string; property: SitePropertyDTO }) {
  const shares = useSiteShares(workspaceId, property.id, true);
  const { create, revoke } = useSiteShareMutations(workspaceId, property.id);
  const [name, setName] = useState("");
  const [days, setDays] = useState("");
  const [feedback, setFeedback] = useState(false);
  const urlOf = (token: string) => `${window.location.origin}/share/${token}`;
  const copy = async (token: string) => { if (await copyText(urlOf(token))) toast.success("Link copied"); else toast.error("Couldn't copy here", { description: urlOf(token) }); };
  return (
    <SectionCard rise title="Share with your client" description="A link your client opens without signing in. It shows visits, ads and leads, problems, forms and returning visitors. Never recordings, the live feed or individual leads.">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Input aria-label="Link name" className="min-w-40 flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Acme monthly view" />
          <select aria-label="Expires" value={days} onChange={(e) => setDays(e.target.value)} className="h-10 rounded-lg border border-input bg-card px-2 text-sm">
            <option value="">Never expires</option>
            <option value="30">Expires in 30 days</option>
            <option value="90">Expires in 90 days</option>
            <option value="365">Expires in a year</option>
          </select>
          <Button disabled={create.isPending} onClick={() => create.mutate({ name: name.trim() || undefined, expiresInDays: days ? Number(days) : null, allowLeadFeedback: feedback }, { onSuccess: (s) => { setName(""); void copy(s.token); }, onError: toastError })}><Plus />Create link</Button>
        </div>
        <label className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground"><input type="checkbox" checked={feedback} onChange={(e) => setFeedback(e.target.checked)} />Let the client mark leads good or bad and comment (names and contacts stay hidden)</label>
        {shares.data?.length === 0 && <p className="text-sm text-muted-foreground">No links yet.</p>}
        <ul className="divide-y">
          {shares.data?.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{s.name || "Client link"}</div>
                <div className="text-xs text-muted-foreground">{s.expiresAt ? `Expires ${shortDate(s.expiresAt)}` : "Never expires"}{s.allowLeadFeedback ? " · can mark leads" : ""} · {s.lastViewedAt ? `last opened ${new Date(s.lastViewedAt).toLocaleDateString("en-IN")}` : "not opened yet"}</div>
              </div>
              <Button variant="outline" size="sm" onClick={() => void copy(s.token)}><Copy />Copy</Button>
              <Button variant="ghost" size="sm" disabled={revoke.isPending} onClick={() => { if (window.confirm("Turn this link off? Anyone using it loses access.")) revoke.mutate(s.id, { onSuccess: () => toast.success("Link turned off"), onError: toastError }); }}><Trash2 />Turn off</Button>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  );
}
