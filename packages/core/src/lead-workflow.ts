/**
 * The one way a lead's status, note or value changes: by a person in the app (PATCH /leads/:id) or by a CRM sync.
 * Both go through changeLead, so the audit log, the conversions sent to Meta / Google (stage events and late values)
 * and the predicted-value bookkeeping are the same whoever made the change.
 */
import { num, prisma, type Lead, type LeadStatus, type Prisma } from "@ashniva/db";
import { audit } from "./audit";
import { queueLeadConversions, queueLeadValueUpdate } from "./conversions";
import { closeOpenFollowUps } from "./lead-follow-ups";
import { queueCrmWriteBack, queueSourceWriteBack, type CrmWriteField } from "./crm-queue";
import { markFirstContact } from "./lead-routing";
import { settlePredictedConversions } from "./predicted-conversions";
import { planStatusChange, type FieldEvent, type StatusPatch } from "./lead-status";

export { LeadChangeError } from "./lead-status";
export type { StatusPatch } from "./lead-status";

export interface LeadChangeInput extends Omit<StatusPatch, "status"> {
  /** One of the five stages. The finer sales / operation fields below win over it when both are sent. */
  status?: LeadStatus;
  /** undefined keeps it; "" or null clears it */
  note?: string | null;
  /** undefined keeps it; null clears it */
  value?: number | null;
}

export interface LeadChangeActor {
  orgId: string;
  /** The member who made it; null for a CRM */
  userId?: string | null;
  ip?: string | null;
  /** Set for changes that came from a CRM: its name, shown in the audit log */
  via?: string;
  /** The CRM connection the change came from: it is not written back there (other CRMs still hear of it) */
  crmConnectionId?: string;
  /** When the change really happened (a CRM's modified time); defaults to now */
  at?: Date;
  /** What kind of actor this is, for the lead's status timeline. Defaults to USER with a userId, CRM with a via/crmConnectionId, SYSTEM otherwise. */
  kind?: LeadActorKind;
  /** The status word the sender used, exactly as received */
  externalStatus?: string | null;
}

export type LeadActorKind = "USER" | "CRM" | "SOURCE" | "API" | "PORTAL" | "AI" | "OFFLINE_SALE" | "SYSTEM" | "BACKFILL";

/** What a caller changes about the side effects. The defaults are the app's own behaviour. */
export interface LeadChangeOptions {
  /** "all" (default): linked CRMs and the source CRM hear of it. "none": nobody does (the change came in through an API that does not echo back). */
  writeBack?: "all" | "none";
  /** Count the change as the first contact. "status" (default) leaves it to the caller, "crm" and "api" mark it when the stage moved off New. */
  markContact?: false | "crm";
  /** Closed Lost without a valid reason: "strict" refuses it (people in the app), "flag" (default) accepts it and marks it "Needs lost reason" (CRMs, webhooks, portal) */
  lostReason?: "strict" | "flag";
}

function actorKindOf(actor: LeadChangeActor): LeadActorKind {
  if (actor.kind) return actor.kind;
  if (actor.userId) return "USER";
  if (actor.crmConnectionId || actor.via) return "CRM";
  return "SYSTEM";
}

/** The row for one stage change on a lead's timeline. Run inside the transaction that changes the lead. */
export function leadStatusEventData(lead: Pick<Lead, "id" | "workspaceId">, from: LeadStatus, to: LeadStatus, actor: Pick<LeadChangeActor, "userId" | "via" | "kind" | "at" | "crmConnectionId" | "externalStatus">): Prisma.LeadStatusEventUncheckedCreateInput {
  return {
    workspaceId: lead.workspaceId,
    leadId: lead.id,
    at: actor.at ?? new Date(),
    actorKind: actorKindOf(actor as LeadChangeActor),
    actorId: actor.userId ?? actor.crmConnectionId ?? null,
    via: actor.via ?? null,
    field: "stage",
    fromValue: from,
    toValue: to,
    stageFrom: from,
    stageTo: to,
    externalStatus: actor.externalStatus ?? null,
  };
}

/** A timeline row for one field of the status model. Run inside the transaction that changes the lead. */
export function leadFieldEventData(lead: Pick<Lead, "id" | "workspaceId">, event: FieldEvent, stageFrom: LeadStatus, stageTo: LeadStatus, actor: Pick<LeadChangeActor, "userId" | "via" | "kind" | "at" | "crmConnectionId" | "externalStatus">): Prisma.LeadStatusEventUncheckedCreateInput {
  const base = leadStatusEventData(lead, stageFrom, stageTo, actor);
  return { ...base, field: event.field, fromValue: event.from, toValue: event.to, lostReason: event.lostReason ?? null, remarks: event.remarks ?? null };
}

export type LeadChanges = Record<string, { from: unknown; to: unknown }>;

/** Applies the change, records it in the audit log and queues what the ad platforms should hear. Returns the saved lead. */
export async function changeLead(lead: Lead, input: LeadChangeInput, actor: LeadChangeActor, options: LeadChangeOptions = {}): Promise<{ lead: Lead; changes: LeadChanges }> {
  const note = input.note === undefined ? lead.note : input.note || null;
  const changes: LeadChanges = {};
  // The status model (sales / operation / service / payment / lost reason): one pure plan says what changes and what is refused.
  const { note: _n, value: _v, ...statusInput } = input;
  const wantsStatus = Object.values(statusInput).some((v) => v !== undefined);
  const at = actor.at ?? new Date();
  const plan = wantsStatus ? planStatusChange(lead, statusInput, { at, lostReason: options.lostReason ?? "flag" }) : null;
  if (plan) Object.assign(changes, plan.changes);
  const status = plan?.stage ?? lead.status;
  if (note !== lead.note) changes.note = { from: lead.note, to: note };
  const was = lead.value == null ? null : num(lead.value);
  let value = input.value === undefined ? was : input.value == null ? null : Math.round(input.value * 100) / 100;
  // A confirmed booking's value is what the lead is worth, unless someone entered a value already: it goes to the ad platforms with Won.
  const booked = plan?.data.bookingValue ?? lead.bookingValue;
  if (status === "WON" && !value && booked != null && Number(booked) > 0 && (input.value === undefined || input.value == null)) value = Math.round(Number(booked) * 100) / 100;
  if (value !== was) changes.value = { from: was, to: value };
  if (!Object.keys(changes).length) return { lead, changes };
  const statusChanged = !!changes.status;
  const fineChanged = !!plan && (plan.fineChanged || !!plan.events.length);
  const anyStatus = statusChanged || fineChanged;

  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.lead.update({
      where: { id: lead.id },
      data: {
        ...(plan?.data ?? {}),
        status,
        note,
        value,
        statusUpdatedAt: at,
        statusUpdatedById: actor.userId ?? null,
        ...(anyStatus && actor.externalStatus ? { externalStatus: actor.externalStatus.slice(0, 80), externalStatusAt: at } : {}),
      },
    });
    for (const ev of plan?.events ?? []) await tx.leadStatusEvent.create({ data: leadFieldEventData(lead, ev, lead.status, status, actor) });
    await audit(
      {
        orgId: actor.orgId,
        workspaceId: lead.workspaceId,
        userId: actor.userId ?? null,
        action: anyStatus ? "lead.status_changed" : changes.note ? "lead.note_changed" : "lead.value_changed",
        entityType: "lead",
        entityId: lead.id,
        entityName: lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || "Unnamed lead",
        // The API hooks have always logged who it was under "via"; CRMs under "source".
        changes: actor.via ? { ...changes, [actor.kind === "API" ? "via" : "source"]: { from: null, to: actor.via } } : changes,
        ip: actor.ip ?? null,
      },
      tx,
    );
    return row;
  });
  // After the save, so a problem here can never undo or block the change.
  if (statusChanged && options.markContact === "crm" && status !== "NEW") await markFirstContact(saved.id, "crm").catch((err) => console.error("[leads] first contact not saved", saved.id, err));
  if (statusChanged) await queueLeadConversions([saved.id]).catch((err) => console.error("[conversions] status change not queued", saved.id, err));
  // A value joins the stage's event while it is still queued, or goes once on its own after it was sent (see queueLeadValueUpdate).
  if (changes.value) await queueLeadValueUpdate(saved.id).catch((err) => console.error("[conversions] value not queued", saved.id, err));
  // Won or Lost: nothing left to follow up.
  if (statusChanged && (saved.status === "WON" || saved.status === "LOST")) await closeOpenFollowUps(saved.id, saved.status === "WON" ? "LEAD_WON" : "LEAD_LOST").catch((err) => console.error("[leads] follow-ups not closed", saved.id, err));
  if (statusChanged || changes.value) await settlePredictedConversions(saved.id).catch((err) => console.error("[conversions] predicted value not settled", saved.id, err));
  // Linked CRM records hear of it too (write-back), except the CRM the change came from.
  const crmFields = (["status", "value", "note"] as const).filter((k) => (k === "status" ? anyStatus : changes[k]) && (k !== "note" || saved.note)) as CrmWriteField[];
  const writeBack = options.writeBack !== "none" && crmFields.length > 0;
  if (writeBack) await queueCrmWriteBack(saved.id, crmFields, { exceptConnectionId: actor.crmConnectionId }).catch((err) => console.error("[crm] write-back not queued", saved.id, err));
  // A lead that came from a lead source (any CRM) is written back to that CRM when the source is set up for it.
  if (writeBack) await queueSourceWriteBack(saved.id, crmFields).catch((err) => console.error("[crm] source write-back not queued", saved.id, err));
  return { lead: saved, changes };
}
