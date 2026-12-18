"use client";

import { ATTRIBUTION_MODEL_INFO, ATTRIBUTION_MODELS, CHANNEL_LABELS, MULTI_TOUCH_MODELS, MULTI_TOUCH_MODEL_INFO, money, type AttributionModel, type MultiTouchModel, type SiteMultiTouchDTO } from "@ashniva/shared";
import { format, parseISO } from "date-fns";
import { ArrowRight, Route } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLeadTouches, useSharedMultiTouch, useSiteMultiTouch, type MultiTouchBy } from "@/lib/site-multitouch-queries";
import { cn } from "@/lib/utils";

/** Credit is fractional under most models: whole numbers stay whole, the rest get up to two decimals. */
const credit = (v: number) => (Number.isInteger(v) ? String(v) : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const days = (v: number) => (v < 1 ? "same day" : `${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })} ${v === 1 ? "day" : "days"}`);

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-0.5 rounded-lg bg-muted p-0.5">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)} className={cn("h-8 rounded-md px-2.5 text-[0.8125rem] font-semibold", value === o.id ? "bg-card text-foreground shadow-soft-1" : "text-muted-foreground hover:text-foreground")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const MODEL_OPTIONS = MULTI_TOUCH_MODELS.map((id) => ({ id, label: MULTI_TOUCH_MODEL_INFO[id].label }));
const BY_OPTIONS = [{ id: "campaign", label: "Campaigns" }, { id: "channel", label: "Channels" }] as const;

/** Leads, qualified and won leads and won value shared across every visit before the lead, under the picked model. */
export function MultiTouchView({ data, model, by, onModel, onBy }: { data: SiteMultiTouchDTO | undefined; model: MultiTouchModel; by: MultiTouchBy; onModel: (m: MultiTouchModel) => void; onBy: (b: MultiTouchBy) => void }) {
  const t = data?.totals;
  return (
    <div className="space-y-5">
      <SectionCard rise title="Credit across every visit" description="People often visit a few times before they fill the form. Pick how the credit for each lead is shared between those visits." bodyClassName="px-0 pb-1">
        <div className="space-y-3 px-5 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="Attribution model" value={model} options={MODEL_OPTIONS} onChange={onModel} />
            <Segmented label="Group by" value={by} options={BY_OPTIONS} onChange={onBy} />
          </div>
          <p className="text-[0.8125rem] text-muted-foreground"><span className="font-semibold text-foreground">{MULTI_TOUCH_MODEL_INFO[model].label}:</span> {MULTI_TOUCH_MODEL_INFO[model].explain}</p>
          {data?.dataDriven && <DataDrivenNote info={data.dataDriven} />}
          {data && t && t.matched > 0 && (
            <dl className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
              {([
                ["Leads traced", `${t.matched} of ${t.leads}`],
                ["Visits before a lead", `${t.avgTouches} on average`],
                ["First visit to lead", days(t.avgDaysToLead)],
                ["Won value", money(t.wonValue, data.currency)],
              ] as const).map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
                  <dd className="text-base font-bold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {!data ? (
          <div className="px-5 pb-4"><Skeleton className="h-40 rounded-xl" /></div>
        ) : !data.rows.length && data.dataDriven && !data.dataDriven.ready ? null : !data.rows.length ? (
          <EmptyState icon={Route} title="Nothing to credit yet" description="Once visitors fill a form with their email or phone and the lead reaches Leads, each of their visits shares the credit here. Needs the tracking script on your website (Install tab); leads added in your CRM don't create visits." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{by === "channel" ? "Channel" : "Campaign or source"}</TableHead>
                <TableHead className="text-right">Visits before leads</TableHead>
                <TableHead className="text-right">Leads</TableHead>
                <TableHead className="text-right">Qualified</TableHead>
                <TableHead className="text-right">Won</TableHead>
                <TableHead className="text-right">Won value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((r) => (
                <TableRow key={r.label}>
                  <TableCell><div className="font-medium">{r.label}</div>{by === "campaign" && r.channel && <div className="text-xs text-muted-foreground">{CHANNEL_LABELS[r.channel]}</div>}</TableCell>
                  <TableCell className="text-right tabular">{r.touches}</TableCell>
                  <TableCell className="text-right tabular font-semibold">{credit(r.leads)}</TableCell>
                  <TableCell className="text-right tabular">{credit(r.qualified)}</TableCell>
                  <TableCell className="text-right tabular">{credit(r.won)}</TableCell>
                  <TableCell className="text-right tabular">{r.wonValue ? money(r.wonValue, data.currency) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>
      {data && data.paths.length > 0 && <PathsCard paths={data.paths} />}
    </div>
  );
}

/** What a data-driven model learned from, or why it can't be shown yet. */
function DataDrivenNote({ info }: { info: NonNullable<SiteMultiTouchDTO["dataDriven"]> }) {
  if (!info.ready) return <p className="rounded-lg bg-warning-soft px-3 py-2 text-[0.8125rem] text-warning">{info.message}</p>;
  const how = info.method === "markov" ? "removal effect" : info.method === "exact" ? "exact Shapley values" : "Shapley values estimated from random orders";
  return (
    <p className="text-xs text-muted-foreground">
      Learned from {info.converting} {info.converting === 1 ? "path" : "paths"} that ended in a lead and {info.nonConverting} that didn&apos;t, across {info.labels} {info.labels === 1 ? "source" : "sources"} ({how}).
      {info.message ? ` ${info.message}` : ""}
    </p>
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {steps.map((s, i) => (
        <span key={`${s}-${i}`} className="flex items-center gap-1">
          {i > 0 && <ArrowRight className="size-3 text-muted-foreground" aria-label="then" />}
          <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold">{s}</span>
        </span>
      ))}
    </span>
  );
}

/** The most common sequences of visits before a lead. */
function PathsCard({ paths }: { paths: SiteMultiTouchDTO["paths"] }) {
  const top = Math.max(...paths.map((p) => p.leads), 1);
  return (
    <SectionCard rise title="Paths to a lead" description="The order people came in before becoming a lead, most common first. Repeat visits from the same place in a row are shown once.">
      <ul className="divide-y">
        {paths.map((p) => (
          <li key={p.steps.join(">")} className="grid gap-1.5 py-2.5 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-4">
            <Steps steps={p.steps} />
            <div className="flex items-center gap-3 text-[0.8125rem] text-muted-foreground sm:justify-end">
              <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-muted sm:block" aria-hidden><span className="block h-full rounded-full bg-primary" style={{ width: `${(p.leads / top) * 100}%` }} /></span>
              <span className="tabular-nums"><span className="font-semibold text-foreground">{p.leads}</span> {p.leads === 1 ? "lead" : "leads"}</span>
              <span className="tabular-nums">{days(p.avgDaysToLead)} to lead</span>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

/** For the signed-in Ads & leads tab. */
export function WorkspaceMultiTouch({ workspaceId, propertyId }: { workspaceId: string; propertyId: string }) {
  const [model, setModel] = useState<MultiTouchModel>("linear");
  const [by, setBy] = useState<MultiTouchBy>("campaign");
  const q = useSiteMultiTouch(workspaceId, propertyId, model, by);
  if (q.isError) return null;
  return <MultiTouchView data={q.data} model={model} by={by} onModel={setModel} onBy={setBy} />;
}

/** For a client's share link. */
export function SharedMultiTouch({ token, from, to }: { token: string; from: string; to: string }) {
  const [model, setModel] = useState<MultiTouchModel>("linear");
  const [by, setBy] = useState<MultiTouchBy>("campaign");
  const q = useSharedMultiTouch(token, from, to, model, by, true);
  if (q.isError) return null;
  return <MultiTouchView data={q.data} model={model} by={by} onModel={setModel} onBy={setBy} />;
}

/** Every visit a lead made before becoming a lead, with the share of credit each gets. Inside the lead's journey panel. */
export function LeadTouches({ leadId }: { leadId: string }) {
  const { workspace } = useWorkspace();
  const [model, setModel] = useState<AttributionModel>("position");
  const q = useLeadTouches(workspace.id, leadId);
  if (q.isError || (q.data && !q.data.found)) return null;
  if (!q.data) return <Skeleton className="h-12 rounded-xl" />;
  const d = q.data;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-muted-foreground">{d.touches.length} {d.touches.length === 1 ? "visit" : "visits"} before the lead</div>
        <select aria-label="Credit model" value={model} onChange={(e) => setModel(e.target.value as AttributionModel)} className="h-7 rounded-md border border-input bg-card px-1.5 text-xs">
          {ATTRIBUTION_MODELS.map((id) => <option key={id} value={id}>{ATTRIBUTION_MODEL_INFO[id].label}</option>)}
        </select>
      </div>
      <Steps steps={d.path} />
      <ol className="surface-sunken divide-y">
        {d.touches.map((t, i) => (
          <li key={t.sessionId} className="flex items-center gap-2.5 px-3.5 py-2">
            <span className="w-4 shrink-0 text-xs font-semibold text-muted-foreground tabular">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[0.8125rem] font-medium">{t.label}{t.campaign && <span className="font-normal text-muted-foreground"> · {t.campaign}</span>}</div>
              <div className="text-xs text-muted-foreground">
                <time dateTime={t.at}>{format(parseISO(t.at), "d MMM, h:mm a")}</time> · {t.daysBeforeLead < 1 ? "same day as the lead" : `${days(t.daysBeforeLead)} before`}
                {t.clickIdType && <> · ad click</>}
              </div>
            </div>
            <span className="shrink-0 text-xs font-semibold tabular-nums" title={`${ATTRIBUTION_MODEL_INFO[model].label} credit`}>{Math.round(t.credit[model] * 100)}%</span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">{ATTRIBUTION_MODEL_INFO[model].explain}</p>
    </div>
  );
}
