"use client";

import { LEAD_QUALITY_LABELS, type LeadDTO, type LeadPlatform, type LeadQuality } from "@ashniva/shared";
import { ArrowRight, Gauge, MessageCircle, Phone, ShieldAlert, ShieldCheck, ShieldQuestion, Timer, UserRound } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import { useLeadActions, useLeadRouting, useLeadSpeed } from "@/lib/lead-automation-queries";
import { useLeadRoi } from "@/lib/queries";
import { cn } from "@/lib/utils";

const QUALITY_TONE: Record<LeadQuality, "success" | "warning" | "destructive"> = { VALID: "success", SUSPICIOUS: "warning", SPAM: "destructive" };
const QUALITY_ICON = { VALID: ShieldCheck, SUSPICIOUS: ShieldQuestion, SPAM: ShieldAlert } as const;
const VIA_LABELS: Record<string, string> = { status: "status change", call: "phone call", whatsapp: "WhatsApp reply", crm: "CRM update", manual: "marked by hand" };

/** "4 min", "2 h 5 min", "3 d". */
export function minutes(min: number | null | undefined) {
  if (min == null) return "—";
  if (min < 1) return "<1 min";
  if (min < 60) return `${Math.round(min)} min`;
  if (min < 1440) {
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  return `${Math.round(min / 1440)} d`;
}
const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);

/** The quality label in the inbox; nothing for a valid lead, to keep the list quiet. */
export function QualityBadge({ lead, always = false }: { lead: Pick<LeadDTO, "quality" | "qualityReasons">; always?: boolean }) {
  const q = lead.quality ?? "VALID";
  if (q === "VALID" && !always) return null;
  const Icon = QUALITY_ICON[q];
  return (
    <Badge variant={QUALITY_TONE[q]} title={lead.qualityReasons?.join(" · ") || undefined}>
      <Icon aria-hidden />
      {LEAD_QUALITY_LABELS[q]}
    </Badge>
  );
}

const selectCls =
  "h-9 w-full min-w-0 cursor-pointer appearance-none rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-60";

/**
 * "Follow-up" in the lead sheet: who owns the lead, the first contact and instant replies, the quality label with its
 * reasons (and a person's override), and a WhatsApp chat.
 */
export function LeadFollowUp({ lead, canManage, workspaceId, timezone }: { lead: LeadDTO; canManage: boolean; workspaceId: string; timezone: string }) {
  const routing = useLeadRouting(workspaceId);
  const actions = useLeadActions(workspaceId);
  const members = routing.data?.members ?? [];
  const q = lead.quality ?? "VALID";
  const at = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: timezone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const waited = lead.firstContactedAt ? (new Date(lead.firstContactedAt).getTime() - new Date(lead.slaStartAt ?? lead.createdTime).getTime()) / 60_000 : null;
  const fail = (what: string) => (err: unknown) => toast.error(`Couldn't ${what}`, { description: errorMessage(err) });

  return (
    <section className="space-y-2" aria-label="Follow-up">
      <div className="text-[0.8125rem] font-semibold text-muted-foreground">Follow-up</div>
      <div className="surface-sunken divide-y overflow-hidden text-sm">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-3.5 py-2.5">
          <span className="flex items-center gap-1.5 text-muted-foreground"><UserRound className="size-3.5" aria-hidden />Owner</span>
          {canManage ? (
            <select
              aria-label="Lead owner"
              className={selectCls}
              value={lead.assignedTo?.id ?? ""}
              disabled={actions.assign.isPending}
              onChange={(e) => {
                const v = e.target.value;
                actions.assign.mutate(v === "__auto" ? { id: lead.id, auto: true } : { id: lead.id, userId: v || null }, {
                  onSuccess: (r) => toast.success(r.assignedToId ? `Assigned to ${members.find((m) => m.userId === r.assignedToId)?.name ?? "a member"}` : "Unassigned"),
                  onError: fail("assign the lead"),
                });
              }}
            >
              <option value="">Nobody</option>
              {lead.assignedTo && !members.some((m) => m.userId === lead.assignedTo!.id) && <option value={lead.assignedTo.id}>{lead.assignedTo.name}</option>}
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}{m.away ? " (away)" : ""}</option>)}
              <option value="__auto">Run the routing rules</option>
            </select>
          ) : (
            <span className="text-right font-medium">{lead.assignedTo?.name ?? "Nobody"}</span>
          )}
        </div>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-3.5 py-2.5">
          <span className="flex items-center gap-1.5 text-muted-foreground"><Timer className="size-3.5" aria-hidden />First contact</span>
          <span className="flex flex-wrap items-center justify-end gap-2 text-right">
            {lead.firstContactedAt ? (
              <span className="font-medium">{minutes(waited)} after it came in <span className="text-muted-foreground">· {VIA_LABELS[lead.firstContactVia ?? ""] ?? lead.firstContactVia}</span></span>
            ) : (
              <>
                <span className="text-muted-foreground">Not yet</span>
                {canManage && (
                  <Button size="sm" variant="outline" disabled={actions.contacted.isPending} onClick={() => actions.contacted.mutate({ id: lead.id, via: "manual" }, { onSuccess: () => toast.success("Marked as contacted"), onError: fail("mark it contacted") })}>
                    Mark contacted
                  </Button>
                )}
              </>
            )}
          </span>
        </div>
        {(lead.whatsappAutoReplyAt || lead.emailAutoReplyAt || lead.autoReplyError) && (
          <div className="px-3.5 py-2.5 text-[0.8125rem]">
            <div className="text-muted-foreground">Instant reply</div>
            {lead.whatsappAutoReplyAt && <div>WhatsApp template sent {at(lead.whatsappAutoReplyAt)}</div>}
            {lead.emailAutoReplyAt && <div>Email sent {at(lead.emailAutoReplyAt)}</div>}
            {lead.autoReplyError && <div className="text-warning">{lead.autoReplyError}</div>}
          </div>
        )}
        <div className="space-y-2 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><QualityBadge lead={lead} always />{lead.qualityOverride && <span className="text-xs text-muted-foreground">set by hand</span>}</span>
            {canManage && (
              <select
                aria-label="Lead quality"
                className={cn(selectCls, "w-auto")}
                value={lead.qualityOverride ? q : "auto"}
                disabled={actions.quality.isPending}
                onChange={(e) =>
                  actions.quality.mutate(
                    { id: lead.id, quality: e.target.value as LeadQuality | "auto" },
                    { onSuccess: (r) => toast.success(`Marked ${LEAD_QUALITY_LABELS[r.quality].toLowerCase()}`), onError: fail("change the label") },
                  )
                }
              >
                <option value="auto">Automatic check</option>
                <option value="VALID">Valid</option>
                <option value="SUSPICIOUS">Suspicious</option>
                <option value="SPAM">Spam</option>
              </select>
            )}
          </div>
          {(lead.qualityReasons?.length ?? 0) > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-[0.8125rem] text-muted-foreground">
              {lead.qualityReasons!.map((r) => <li key={r}>{r}</li>)}
            </ul>
          )}
          {q === "SPAM" && <p className="text-xs text-muted-foreground">Spam is hidden from the list, left out of Lead ROI and not sent to ad platforms as a conversion.</p>}
          {lead.verifiedPhoneAt && <p className="text-xs text-success">Phone verified with a one-time code.</p>}
        </div>
        {lead.phone && (
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="flex items-center gap-1.5 text-muted-foreground"><MessageCircle className="size-3.5" aria-hidden />WhatsApp</span>
            <Button asChild size="sm" variant="outline"><Link href={`/w/${workspaceId}/leads/whatsapp?lead=${lead.id}`}>Open chat</Link></Button>
          </div>
        )}
      </div>
    </section>
  );
}

/** Speed to lead for the chosen dates: median time to first contact, share within the first SLA step, per member and campaign. */
export function SpeedToLead({ workspaceId, platform }: { workspaceId: string; platform?: LeadPlatform }) {
  const speed = useLeadSpeed(workspaceId);
  // The same query Lead ROI uses, so the two Revenue figures always agree.
  const roi = useLeadRoi(workspaceId, platform).data;
  const d = speed.data;
  if (speed.isError) return null;
  if (!d) return <Skeleton className="h-[180px] rounded-xl" />;
  // Leads imported from a CRM's history are never timed, but their money still shows.
  if (!d.overall.leads && !roi?.totals.revenue && !roi?.received) return null;
  const table = (title: string, rows: typeof d.byMember) =>
    rows.length > 0 && (
      <div className="min-w-0">
        <div className="px-5 pb-1.5 text-xs font-bold text-muted-foreground uppercase">{title}</div>
        <table className="soft-table w-full text-sm">
          <thead>
            <tr><th className="pl-5!">Name</th><th className="text-right">Leads</th><th className="text-right">Median</th><th className="pr-5! text-right">Within {d.slaMinutes} min</th></tr>
          </thead>
          <tbody>
            {rows.slice(0, 8).map((r) => (
              <tr key={r.id ?? r.name}>
                <td className="max-w-48 truncate pl-5! font-semibold">{r.name}</td>
                <td className="text-right tabular-nums">{r.leads}</td>
                <td className="text-right tabular-nums">{minutes(r.medianMinutes)}</td>
                <td className="pr-5! text-right font-semibold tabular-nums">{pct(r.withinSla)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <SectionCard
      rise
      flush
      data-testid="speed-to-lead"
      title="Speed to lead"
      description={`How fast new leads got a first contact (a status change, call, WhatsApp reply or CRM update). Target: ${d.slaMinutes} min.`}
      action={<Button asChild size="sm" variant="outline"><Link href={`/w/${workspaceId}/leads/routing`}>Routing and SLA <ArrowRight /></Link></Button>}
    >
      <div className="grid grid-cols-2 gap-3 px-5 pb-4 sm:grid-cols-3 xl:grid-cols-6">
        {[
          ["Median first contact", minutes(d.overall.medianMinutes)],
          [`Within ${d.slaMinutes} min`, pct(d.overall.withinSla)],
          ["Contacted", `${d.overall.contacted} of ${d.overall.leads}`],
          ["Waiting now", String(d.waiting.length)],
          ["Revenue (won leads)", roi ? money(roi.totals.revenue, roi.currency) : "—"],
          ["Received", roi ? money(roi.received, roi.currency) : "—"],
        ].map(([label, value]) => (
          <div key={label} className="surface-sunken px-3.5 py-2.5">
            <div className="text-xs font-semibold text-muted-foreground">{label}</div>
            <div className="text-xl font-extrabold tabular-nums">{value}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-4 pb-4 lg:grid-cols-2">
        {table("By member", d.byMember)}
        {table("By campaign", d.byCampaign)}
      </div>
      {d.waiting.length > 0 && (
        <div className="border-t px-5 py-3 text-[0.8125rem]">
          <span className="font-semibold">Waiting longest: </span>
          {d.waiting.slice(0, 5).map((w, i) => (
            <span key={w.id}>
              {i > 0 && " · "}
              <Link className="underline-offset-2 hover:underline" href={`/w/${workspaceId}/leads?platform=${w.platform}&lead=${w.id}`}>{w.name}</Link>
              <span className="text-muted-foreground"> {minutes(w.minutes)}{w.assignedTo ? ` (${w.assignedTo})` : " (nobody)"}</span>
            </span>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

/** Cards on the Leads gallery for the WhatsApp inbox and routing settings. */
export function LeadToolCards({ workspaceId }: { workspaceId: string }) {
  const cards = [
    { href: `/w/${workspaceId}/leads/whatsapp`, icon: MessageCircle, title: "WhatsApp inbox", text: "Chats from click-to-WhatsApp ads and leads. Reply within 24 hours, or send an approved template." },
    { href: `/w/${workspaceId}/leads/routing`, icon: Gauge, title: "Routing and speed to lead", text: "Who gets each new lead, working hours, instant replies, SLA alerts and spam checks." },
    { href: `/w/${workspaceId}/leads/calls`, icon: Phone, title: "Calls", text: "Calls to your tracking numbers (Exotel, Twilio): source, recording, AI score and missed-call alerts." },
  ];
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-bold text-muted-foreground animate-rise">Follow-up</h2>
      <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3.5">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="surface-card lift group flex h-full flex-col gap-3 p-[18px] outline-none focus-visible:ring-3 focus-visible:ring-ring/45">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary-ink"><c.icon className="size-5" aria-hidden /></span>
            <div className="flex-1">
              <div className="text-base font-bold">{c.title}</div>
              <p className="mt-1 line-clamp-2 text-[0.8125rem] leading-relaxed text-muted-foreground">{c.text}</p>
            </div>
            <div className="flex justify-end">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary-soft px-3 text-[0.8125rem] font-semibold text-primary-ink">Open <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden /></span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
