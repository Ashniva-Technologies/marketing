"use client";

import { CHANNEL_LABELS, SITE_CALL_NUMBERS_MAX, type SiteCallsReportDTO, type SitePropertyDTO } from "@ashniva/shared";
import { Check, Copy, Phone, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { copyText } from "@/lib/clipboard";
import { toastError } from "@/lib/forms";
import { useSiteCallMutations, useSiteCallSettings } from "@/lib/site-calls-queries";

const num = (v: number) => v.toLocaleString("en-IN");

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[0.8125rem] font-semibold text-muted-foreground">{label}</div>
      <div className="type-kpi tabular-nums">{num(value)}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Visitors who tapped a phone or WhatsApp link, and calls to tracking numbers, by where they came from. */
export function CallsCard({ data }: { data: SiteCallsReportDTO }) {
  const t = data.totals;
  const empty = !t.callClicks && !t.whatsappClicks && !t.calls;
  return (
    <SectionCard rise title="Calls & WhatsApp" description="Leads that never fill in a form: taps on call and WhatsApp buttons, and phone calls to your tracking numbers, by where the visit came from.">
      {empty ? (
        <EmptyState icon={Phone} title="No calls or WhatsApp taps yet" description="Taps on phone and WhatsApp links on your site are counted automatically. Add tracking numbers in Install & goals to see which ad each phone call came from." />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Call button taps" value={t.callClicks} />
            <Stat label="WhatsApp taps" value={t.whatsappClicks} />
            <Stat label="Phone calls" value={t.calls} hint={t.calls ? `${t.answered} answered${t.unmatched ? `, ${t.unmatched} not traced to a visit` : ""}` : undefined} />
            <Stat label="In total" value={t.callClicks + t.whatsappClicks + t.calls} />
          </div>
          <Table>
            <TableHeader><TableRow><TableHead>Campaign or source</TableHead><TableHead className="text-right">Call taps</TableHead><TableHead className="text-right">WhatsApp</TableHead><TableHead className="text-right">Calls</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.rows.map((r) => (
                <TableRow key={r.label}>
                  <TableCell><div className="font-medium">{r.label}</div>{r.channel && <div className="text-xs text-muted-foreground">{CHANNEL_LABELS[r.channel]}</div>}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.callClicks)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.whatsappClicks)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.calls)}{r.calls > 0 && <span className="text-xs text-muted-foreground"> ({r.answered} answered)</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {data.pages.length > 0 && (
            <div>
              <div className="mb-1 text-sm font-semibold">Pages people tapped on</div>
              <ul className="divide-y text-sm">
                {data.pages.map((p) => (
                  <li key={p.path} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 truncate">{p.path}</span><span className="shrink-0 tabular-nums text-muted-foreground">{p.callClicks} call · {p.whatsappClicks} WhatsApp</span></li>
                ))}
              </ul>
            </div>
          )}
          {data.recent.length > 0 && (
            <div>
              <div className="mb-1 text-sm font-semibold">Latest calls</div>
              <ul className="divide-y text-sm">
                {data.recent.map((c) => (
                  <li key={c.at + (c.from ?? "")} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2">
                    <span>{c.from ?? "Hidden number"} <span className="text-muted-foreground">to {c.to ?? "—"}</span></span>
                    <span className="text-muted-foreground">{c.answered ? `Answered · ${c.durationSec}s` : "Missed"} · {c.label ?? "Not traced"} · {new Date(c.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}

/** Tracking numbers, the number they replace and the address a call-tracking provider reports calls to. */
export function CallTrackingSettings({ workspaceId, property, canManage }: { workspaceId: string; property: SitePropertyDTO; canManage: boolean }) {
  const settings = useSiteCallSettings(workspaceId, property.id);
  const { save, add, remove, webhook } = useSiteCallMutations(workspaceId, property.id);
  const [main, setMain] = useState<string | null>(null);
  const [selector, setSelector] = useState<string | null>(null);
  const [form, setForm] = useState({ number: "", label: "", matchSource: "", matchCampaign: "" });
  const [hook, setHook] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const data = settings.data;
  const mainValue = main ?? data?.mainNumber ?? "";
  const selectorValue = selector ?? data?.selector ?? "";
  const changed = !!data && (mainValue !== (data.mainNumber ?? "") || selectorValue !== (data.selector ?? ""));
  const url = hook ? `${window.location.origin}${hook}` : null;
  return (
    <SectionCard rise title="Call tracking" description="Show each visitor a phone number tied to where they came from, so a phone call can be traced to its ad. Works with any call-tracking provider that can send a call log to a web address.">
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="text-sm font-medium">The number on your website</div>
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Main phone number" className="min-w-44 flex-1" value={mainValue} disabled={!canManage} onChange={(e) => setMain(e.target.value)} placeholder="+91 80 4000 1111" />
            <Input aria-label="Where it appears (optional CSS selector)" className="min-w-44 flex-1" value={selectorValue} disabled={!canManage} onChange={(e) => setSelector(e.target.value)} placeholder="Optional: .header-phone, #call-us" />
            <Button variant="outline" disabled={!canManage || !changed || save.isPending} onClick={() => save.mutate({ mainNumber: mainValue.trim() || null, selector: selectorValue.trim() || null }, { onSuccess: () => { setMain(null); setSelector(null); toast.success("Saved"); }, onError: toastError })}>Save</Button>
          </div>
          <p className="text-[0.8125rem] text-muted-foreground">Every place this number appears, as text or as a call link, is replaced for visitors who match a tracking number. Add a selector only if the number is written differently or you want to limit where it changes.</p>
        </div>

        <div className="space-y-2">
          <div className="text-sm font-medium">Tracking numbers</div>
          {data && data.numbers.length === 0 && <p className="text-sm text-muted-foreground">No tracking numbers yet. Buy them from your call provider, then add them here.</p>}
          <ul className="divide-y">
            {data?.numbers.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{x.number}{x.label ? <span className="font-normal text-muted-foreground"> · {x.label}</span> : null}</div>
                  <div className="text-xs text-muted-foreground">{x.matchSource || x.matchCampaign ? `For ${[x.matchSource && `source “${x.matchSource}”`, x.matchCampaign && `campaigns with “${x.matchCampaign}”`].filter(Boolean).join(" and ")}` : "For everyone else"} · shown to {x.shown7d} visit{x.shown7d === 1 ? "" : "s"} this week</div>
                </div>
                {canManage && <Button variant="ghost" size="icon" aria-label={`Remove ${x.number}`} disabled={remove.isPending} onClick={() => { if (window.confirm(`Stop showing ${x.number}? Calls to it in the next hour can still be traced.`)) remove.mutate(x.id, { onError: toastError }); }}><Trash2 /></Button>}
              </li>
            ))}
          </ul>
          {canManage && (
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
              <Input aria-label="Tracking number" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} placeholder="+91 80 4000 2222" />
              <Input aria-label="Label" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Label, e.g. Google ads" />
              <Input aria-label="Source it is for" value={form.matchSource} onChange={(e) => setForm({ ...form, matchSource: e.target.value })} placeholder="Source: google, paid…" />
              <Input aria-label="Campaign it is for" value={form.matchCampaign} onChange={(e) => setForm({ ...form, matchCampaign: e.target.value })} placeholder="Campaign contains…" />
              <Button disabled={!form.number.trim() || add.isPending || (data?.numbers.length ?? 0) >= SITE_CALL_NUMBERS_MAX} onClick={() => add.mutate({ number: form.number, label: form.label || null, matchSource: form.matchSource || null, matchCampaign: form.matchCampaign || null }, { onSuccess: () => { setForm({ number: "", label: "", matchSource: "", matchCampaign: "" }); toast.success("Number added"); }, onError: toastError })}><Plus />Add</Button>
            </div>
          )}
          <p className="text-[0.8125rem] text-muted-foreground">A number with a source or campaign is shown only to those visitors. Numbers with neither are shared by everyone else, and the one shown least recently goes next. Keep at least as many numbers as visitors you expect at once.</p>
        </div>

        {canManage && (
          <div className="space-y-2">
            <div className="text-sm font-medium">Call log address</div>
            <p className="text-[0.8125rem] text-muted-foreground">Paste this into your call provider (Exotel, Knowlarity, Twilio or similar) as the webhook for call details. It accepts JSON or form posts with the caller, the number called, duration and time. Each call becomes a lead from “Phone call”, linked to the visit that saw the number.</p>
            {url ? (
              <div className="space-y-2">
                <pre className="surface-sunken overflow-x-auto p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{url}</pre>
                <Button variant="outline" size="sm" onClick={async () => { if (await copyText(url)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } else toast.error("Couldn't copy here", { description: "Select the address and copy it yourself." }); }}>{copied ? <Check className="text-success" /> : <Copy />}{copied ? "Copied" : "Copy address"}</Button>
                <p className="text-[0.8125rem] text-muted-foreground">Copy it now. For safety only a scrambled version is kept, so it cannot be shown again.</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" size="sm" disabled={webhook.isPending} onClick={() => { if (!data?.webhookReady || window.confirm("Make a new address? The old one stops working, so update your provider.")) webhook.mutate(undefined, { onSuccess: (r) => setHook(r.path), onError: toastError }); }}>{data?.webhookReady ? "Make a new address" : "Make the address"}</Button>
                <span className="text-[0.8125rem] text-muted-foreground">{data?.webhookReady ? "An address is already in use." : "Not set up yet."}</span>
              </div>
            )}
          </div>
        )}
        <ul className="list-disc space-y-1 pl-5 text-[0.8125rem] text-muted-foreground">
          <li>Taps on call links and WhatsApp links are tracked without any setup, as the events <code>call_click</code> and <code>whatsapp_click</code>. Phone calls arrive as <code>call</code>. Use any of them as a goal.</li>
          <li>A call is credited to the visit that was shown that number in the hour before it. Calls to your main number cannot be traced to a visit.</li>
        </ul>
      </div>
    </SectionCard>
  );
}
