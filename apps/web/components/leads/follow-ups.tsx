"use client";

import type { LeadDTO, LeadFollowUpDTO } from "@ashniva/shared";
import { CalendarClock, Check, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toastError } from "@/lib/forms";
import { useFollowUpActions, useLeadFollowUps } from "@/lib/queries";
import { cn } from "@/lib/utils";

const stamp = (iso: string, timezone: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-IN", { timeZone: timezone, day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en-IN", { timeZone: timezone, hour: "numeric", minute: "2-digit" })}`;
};

/** Quick picks: a time later today, tomorrow morning, in three days. */
export function quickFollowUpTimes(now = new Date()): { label: string; at: Date }[] {
  const at = (days: number, hour: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const inTwoHours = new Date(now.getTime() + 2 * 3600_000);
  return [
    { label: "In 2 hours", at: inTwoHours },
    { label: "Tomorrow 10:00", at: at(1, 10) },
    { label: "In 3 days", at: at(3, 10) },
  ];
}

/** The lead's scheduled follow-ups, and a small scheduler (a quick pick or a date and time). */
export function FollowUpsPanel({ workspaceId, lead, canManage, timezone }: { workspaceId: string; lead: LeadDTO; canManage: boolean; timezone: string }) {
  const q = useLeadFollowUps(workspaceId, lead.id);
  const { schedule, finish } = useFollowUpActions(workspaceId, lead.id);
  const [when, setWhen] = useState("");
  const [note, setNote] = useState("");
  const rows: LeadFollowUpDTO[] = q.data?.followUps ?? [];
  const open = rows.filter((r) => !r.doneAt);
  const closed = rows.filter((r) => r.doneAt).slice(0, 3);
  const closedLead = lead.status === "WON" || lead.status === "LOST";

  const add = (at: Date) =>
    schedule.mutate({ dueAt: at.toISOString(), note: note.trim() || null }, { onSuccess: () => (setWhen(""), setNote("")), onError: toastError });

  return (
    <section className="space-y-2.5" aria-label="Follow-ups">
      <div className="flex items-center gap-2 text-[0.8125rem] font-semibold text-muted-foreground">
        <CalendarClock className="size-4" aria-hidden /> Follow-ups
      </div>
      {open.length === 0 && closed.length === 0 && <p className="text-xs text-muted-foreground">Nothing scheduled.</p>}
      <ul className="space-y-1.5">
        {open.map((f) => (
          <li key={f.id} className="flex items-start gap-2 rounded-lg border border-border px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className={cn("text-sm font-semibold", f.overdue && "text-destructive")}>
                {stamp(f.dueAt, timezone)}
                {f.overdue && <span className="ml-2 text-[0.6875rem] font-bold tracking-[0.06em] uppercase">Overdue</span>}
              </div>
              {f.note && <div className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{f.note}</div>}
              {f.assignedToName && <div className="text-xs text-muted-foreground">{f.assignedToName}</div>}
            </div>
            {canManage && (
              <div className="flex gap-1">
                <Button type="button" size="icon-sm" variant="ghost" aria-label="Mark done" disabled={finish.isPending} onClick={() => finish.mutate({ id: f.id }, { onError: toastError })}>
                  <Check />
                </Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label="Cancel this follow-up" disabled={finish.isPending} onClick={() => finish.mutate({ id: f.id, outcome: "CANCELLED" }, { onError: toastError })}>
                  <X />
                </Button>
              </div>
            )}
          </li>
        ))}
        {closed.map((f) => (
          <li key={f.id} className="px-3 text-xs text-muted-foreground">
            {stamp(f.dueAt, timezone)} · {f.outcome === "DONE" ? "done" : f.outcome === "CANCELLED" ? "cancelled" : f.outcome === "LEAD_WON" ? "closed with the lead (won)" : "closed with the lead (lost)"}
          </li>
        ))}
      </ul>
      {canManage && !closedLead && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {quickFollowUpTimes().map((o) => (
              <Button key={o.label} type="button" size="sm" variant="outline" disabled={schedule.isPending} onClick={() => add(o.at)}>
                {o.label}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="datetime-local" aria-label="Follow-up date and time" value={when} onChange={(e) => setWhen(e.target.value)} className="h-9 w-auto min-w-48" />
            <Input aria-label="Follow-up note" placeholder="Note (optional)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="h-9 min-w-40 flex-1" />
            <Button type="button" size="sm" disabled={!when || schedule.isPending} onClick={() => add(new Date(when))}>
              Schedule
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
