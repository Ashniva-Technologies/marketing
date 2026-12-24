"use client";

import {
  LEAD_STATUS_LABELS,
  LOST_REASONS,
  OPS_STATUSES,
  PAYMENT_STATUSES,
  RESPONSIBLE_AREA_LABELS,
  SALES_STATUSES,
  SERVICE_STATUSES,
  lostReasonDef,
  opsStatusDef,
  salesStatusDef,
  type LeadDTO,
  type LeadHistoryEventDTO,
  type LeadStatus,
  type ResponsibleArea,
  type UpdateLeadInput,
} from "@ashniva/shared";
import { ArrowRight, ChevronDown, Flag, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { LostReasonDialog } from "@/components/leads/lost-reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/format";
import { useLeadHistory } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** Colour per marketing stage, shared by every badge of the leads page. */
export const STAGE_TONE: Record<LeadStatus, string> = {
  NEW: "bg-info-soft text-info",
  CONTACTED: "bg-warning-soft text-warning",
  QUALIFIED: "bg-violet-soft text-violet",
  WON: "bg-success-soft text-success",
  LOST: "bg-neutral-soft text-muted-foreground",
};

const labelOf = (list: readonly { key: string; label: string }[], key: string | null | undefined) => list.find((x) => x.key === key)?.label ?? key ?? "";

/** The finer status of a lead as words: the sales status, and the operation status once the lead is in operations. */
export const salesLabel = (key: string | null | undefined) => salesStatusDef(key)?.label ?? null;
export const opsLabel = (key: string | null | undefined) => opsStatusDef(key)?.label ?? null;

/** What the leads table shows in a workspace on the sales / operation model: sales status over the operation status. */
export function FineStatusBadges({ lead }: { lead: LeadDTO }) {
  const sales = salesLabel(lead.salesStatus) ?? "New Lead";
  const ops = opsLabel(lead.opsStatus);
  const alert = lead.opsStatus === "PROFILE_UNAVAILABLE";
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge dot className={STAGE_TONE[lead.status]}>{lead.opsStatus && lead.status === "WON" ? ops : sales}</Badge>
      {ops && !(lead.status === "WON") && (
        <Badge variant={alert ? "destructive" : "outline"} className="max-w-full">
          {alert && <TriangleAlert aria-hidden />}
          <span className="truncate">{ops}</span>
        </Badge>
      )}
      {lead.status === "LOST" && lead.lostReasonMissing && <Badge variant="warning">Needs lost reason</Badge>}
      {lead.status === "LOST" && lead.lostReason && <span className="max-w-44 truncate text-xs text-muted-foreground">{lostReasonDef(lead.lostReason)?.label}</span>}
    </div>
  );
}

function Select({ label, value, onChange, disabled, children }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[0.75rem] font-bold tracking-[0.06em] text-muted-foreground uppercase">{label}</span>
      <span className="relative inline-flex">
        <select
          aria-label={label}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border border-input bg-card pr-9 pl-3 text-sm text-foreground shadow-[inset_0_1px_2px_color-mix(in_oklch,var(--foreground)_6%,transparent)] transition-[border-color,box-shadow] duration-200 outline-none hover:border-[color-mix(in_oklch,var(--input)_60%,var(--muted-foreground))] focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      </span>
    </label>
  );
}

const date = (iso: string | null | undefined, tz: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { timeZone: tz, day: "numeric", month: "short", year: "numeric" }) : null);

const MILESTONES: { key: keyof LeadDTO; label: string }[] = [
  { key: "qualifiedAt", label: "Qualified" },
  { key: "forwardedAt", label: "Forwarded to operations" },
  { key: "bookingConfirmedAt", label: "Booking confirmed" },
  { key: "deployedAt", label: "Service started" },
  { key: "paidAt", label: "Paid" },
  { key: "cancelledAfterBookingAt", label: "Cancelled after booking" },
  { key: "lostAt", label: "Closed as lost" },
];

/**
 * The sales / operation status controls of the lead sheet: two selects, "Forward to Operations", the service and payment
 * status, and where a lost lead was lost. Closing a lead as lost opens the reason dialog first.
 */
export function StatusModelPanel({
  lead,
  canManage,
  saving,
  timezone,
  onUpdate,
}: {
  lead: LeadDTO;
  canManage: boolean;
  saving: boolean;
  timezone: string;
  onUpdate: (patch: UpdateLeadInput, done?: () => void) => void;
}) {
  const [lostFor, setLostFor] = useState<null | "sales" | "ops" | "reason">(null);
  const sales = lead.salesStatus ?? (lead.status === "NEW" ? "NEW_LEAD" : "");
  const inOps = !!lead.opsStatus;
  const forwarded = sales === "FORWARDED_TO_OPS" || inOps;
  const closed = lead.status === "LOST";
  const booked = lead.opsStatus === "BOOKING_CONFIRMED" || !!lead.bookingConfirmedAt;
  const name = lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || "this lead";
  const lostDef = lostReasonDef(lead.lostReason);
  const area = (lead.lostArea ?? (lostDef?.area as ResponsibleArea | undefined)) as ResponsibleArea | undefined;

  const chooseSales = (key: string) => {
    if (key === "CLOSED_LOST") return setLostFor("sales");
    onUpdate({ salesStatus: key });
  };
  const chooseOps = (key: string) => {
    if (key === "CLOSED_LOST") return setLostFor("ops");
    onUpdate({ opsStatus: key as UpdateLeadInput["opsStatus"] });
  };

  const stones = MILESTONES.map((m) => ({ ...m, at: date(lead[m.key] as string | null, timezone) })).filter((m) => m.at);

  return (
    <section aria-label="Sales and operation status" className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[0.8125rem] font-semibold text-muted-foreground">Status</h3>
        <div className="flex items-center gap-1.5">
          <Badge dot className={STAGE_TONE[lead.status]}>{LEAD_STATUS_LABELS[lead.status]}</Badge>
          {lead.marketingClass && <Badge variant="outline">Outcome: {lead.marketingClass}</Badge>}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Sales status" value={sales} disabled={!canManage || saving} onChange={chooseSales}>
          {!sales && <option value="">Not set</option>}
          {SALES_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>{s.label}</option>
          ))}
        </Select>
        {forwarded ? (
          <Select label="Operation status" value={lead.opsStatus ?? "NEW_OPERATION_LEAD"} disabled={!canManage || saving} onChange={chooseOps}>
            {OPS_STATUSES.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </Select>
        ) : (
          <div className="flex items-end">
            {canManage && !closed && (
              <Button variant="outline" className="w-full" disabled={saving} onClick={() => onUpdate({ salesStatus: "FORWARDED_TO_OPS" })}>
                Forward to Operations <ArrowRight />
              </Button>
            )}
          </div>
        )}
      </div>
      {inOps && opsStatusDef(lead.opsStatus)?.outcome && (
        <p className={cn("flex items-center gap-1.5 text-xs", lead.opsStatus === "PROFILE_UNAVAILABLE" ? "font-semibold text-destructive" : "text-muted-foreground")}>
          {lead.opsStatus === "PROFILE_UNAVAILABLE" && <TriangleAlert className="size-3.5" aria-hidden />}
          Operation outcome: {opsStatusDef(lead.opsStatus)!.outcome}. Same lead, same ID: forwarding does not create another one.
        </p>
      )}

      {(booked || lead.serviceStatus || lead.paymentStatus) && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Service status" value={lead.serviceStatus ?? ""} disabled={!canManage || saving} onChange={(v) => onUpdate({ serviceStatus: v || null })}>
            <option value="">Not started</option>
            {SERVICE_STATUSES.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </Select>
          <Select label="Payment status" value={lead.paymentStatus ?? ""} disabled={!canManage || saving} onChange={(v) => onUpdate({ paymentStatus: v || null })}>
            <option value="">No payment yet</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </Select>
        </div>
      )}
      {lead.netCollections != null && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-xl border bg-sunken p-3.5 text-sm" data-testid="lead-billing">
          {([["Payments received", lead.paidAmount], ["Refunds processed", lead.refundedAmount], ["Refund pending", lead.refundPending], ["Net collections", lead.netCollections]] as const).filter(([label, v]) => label !== "Refund pending" || !!v).map(([label, v]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-semibold tabular-nums">{v ? money(v, lead.currency ?? "INR") : "None"}</dd>
            </div>
          ))}
        </dl>
      )}
      {lead.cancelledAfterBookingAt && <p className="text-xs text-muted-foreground">Cancelled after booking. The lead stays Won; it is counted under cancellations, not removed.</p>}

      {closed && (lead.lostReason || lead.lostReasonMissing || lead.salesStatus === "CLOSED_LOST" || lead.opsStatus === "CLOSED_LOST") && (
        <div className={cn("rounded-xl border p-3.5", lead.lostReasonMissing ? "border-warning/40 bg-warning-soft" : "bg-sunken")}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[0.75rem] font-bold tracking-[0.06em] text-muted-foreground uppercase">Lost reason</div>
              {lead.lostReason ? (
                <>
                  <div className="mt-0.5 font-semibold">{lostDef?.label ?? lead.lostReason}</div>
                  {area && <div className="text-xs text-muted-foreground">Counted under {RESPONSIBLE_AREA_LABELS[area]}</div>}
                  {lead.lostRemarks && <p className="mt-1 text-sm [overflow-wrap:anywhere]">{lead.lostRemarks}</p>}
                </>
              ) : (
                <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold"><Flag className="size-3.5 text-warning" aria-hidden />No reason recorded</div>
              )}
            </div>
            {canManage && (
              <Button size="sm" variant="outline" disabled={saving} onClick={() => setLostFor("reason")}>
                {lead.lostReason ? "Change" : "Add reason"}
              </Button>
            )}
          </div>
        </div>
      )}

      {stones.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-xs">
          {stones.map((m) => (
            <div key={m.key} className="contents">
              <dt className="text-muted-foreground">{m.label}</dt>
              <dd className="text-right font-medium tabular-nums">{m.at}</dd>
            </div>
          ))}
        </dl>
      )}
      {lead.externalStatus && <p className="text-xs text-muted-foreground">CRM status as received: <span className="font-medium text-foreground">{lead.externalStatus}</span></p>}

      <LostReasonDialog
        key={lostFor ?? "closed"}
        open={lostFor !== null}
        leadName={name}
        initialReason={lostFor === "reason" ? lead.lostReason : null}
        initialRemarks={lostFor === "reason" ? lead.lostRemarks : null}
        busy={saving}
        confirmLabel={lostFor === "reason" ? "Save reason" : "Close as lost"}
        onCancel={() => setLostFor(null)}
        onConfirm={(reason, remarks) => {
          const patch: UpdateLeadInput = lostFor === "ops" ? { opsStatus: "CLOSED_LOST" } : lostFor === "sales" ? { salesStatus: "CLOSED_LOST" } : {};
          onUpdate({ ...patch, lostReason: reason, lostRemarks: remarks }, () => setLostFor(null));
        }}
      />
    </section>
  );
}

const FIELD_LABEL: Record<string, string> = { stage: "Stage", sales: "Sales", ops: "Operation", service: "Service", payment: "Payment", lostReason: "Lost reason" };

function nice(field: string, key: string | null): string {
  if (!key) return "none";
  if (field === "stage") return LEAD_STATUS_LABELS[key as LeadStatus] ?? key;
  if (field === "sales") return labelOf(SALES_STATUSES, key);
  if (field === "ops") return labelOf(OPS_STATUSES, key);
  if (field === "service") return labelOf(SERVICE_STATUSES, key);
  if (field === "payment") return labelOf(PAYMENT_STATUSES, key);
  if (field === "lostReason") return labelOf(LOST_REASONS, key);
  return key;
}

/** The lead's status timeline, newest first: who changed what, and the sender's own word when a CRM did. */
export function LeadTimeline({ workspaceId, leadId, timezone }: { workspaceId: string; leadId: string; timezone: string }) {
  const history = useLeadHistory(workspaceId, leadId);
  const events = history.data?.events ?? [];
  if (history.isLoading) return <div className="h-16 animate-pulse rounded-lg bg-sunken" role="status" aria-label="Loading history" />;
  if (!events.length) return <p className="text-xs text-muted-foreground">No status changes recorded yet.</p>;
  return (
    <ol className="relative space-y-3 border-l border-border pl-4" aria-label="Status history">
      {events.map((e) => (
        <TimelineRow key={e.id} e={e} timezone={timezone} />
      ))}
    </ol>
  );
}

function TimelineRow({ e, timezone }: { e: LeadHistoryEventDTO; timezone: string }) {
  const at = new Date(e.at);
  return (
    <li className="relative text-sm">
      <span className={cn("absolute top-1.5 -left-[1.3125rem] size-2.5 rounded-full border-2 border-card", e.field === "stage" ? "bg-foreground" : "bg-muted-foreground/50")} aria-hidden />
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[0.6875rem] font-bold tracking-[0.06em] text-muted-foreground uppercase">{FIELD_LABEL[e.field] ?? e.field}</span>
        <span className="font-semibold">
          {e.from ? `${nice(e.field, e.from)} → ` : ""}
          {nice(e.field, e.to)}
        </span>
      </div>
      <div className="text-xs text-muted-foreground">
        {at.toLocaleDateString("en-IN", { timeZone: timezone, day: "numeric", month: "short" })}, {at.toLocaleTimeString("en-IN", { timeZone: timezone, hour: "numeric", minute: "2-digit" })}
        {e.by ? ` · ${e.by}` : ""}
        {e.actorKind === "BACKFILL" ? " · moved to the new statuses" : ""}
        {e.externalStatus ? ` · sent as "${e.externalStatus}"` : ""}
      </div>
      {e.remarks && e.field !== "stage" && <div className="mt-0.5 text-xs [overflow-wrap:anywhere]">{e.remarks}</div>}
    </li>
  );
}
