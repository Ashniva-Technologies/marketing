/**
 * Stores leads a CRM or website sends in. Re-sending a lead updates it, never copies it, and a
 * lead the platform sync already brought in is updated rather than added again.
 */
import { prisma, Prisma, type Lead, type LeadSource, type LeadStatus } from "@ashniva/db";
import { LEAD_NOTE_MAX, LEAD_STATUSES, parseLeadValue, type LeadFieldMap, type LeadIntakeResult, type LeadMapPreviewDTO, type LeadMapTarget } from "@ashniva/shared";
import { CONVERSION_MAX_AGE_MS, queueLeadConversions } from "./conversions";
import { sha256 } from "./crypto";
import { markFirstContact, onLeadsArrived } from "./lead-routing";
import { leadStatusEventData } from "./lead-workflow";
import { NEW_LEAD_FIELDS, stageColumns } from "./lead-status";
import { pushNewLeads } from "./push-notifications";

/** Request history kept per source. */
const LOG_KEEP = 200;
const MAX_FIELDS = 50;
const MAX_VALUE = 500;

class Rejected extends Error {}

/** Keys CRMs commonly use for each value, compared without case, spaces, dashes or underscores. */
const ALIASES = {
  id: ["id", "leadid", "crmid", "externalid", "recordid"],
  name: ["name", "fullname", "leadname", "contactname"],
  firstName: ["firstname", "fname"],
  lastName: ["lastname", "lname"],
  email: ["email", "emailaddress", "mail"],
  phone: ["phone", "phonenumber", "mobile", "mobilenumber", "contactnumber"],
  status: ["status", "stage", "leadstatus"],
  note: ["note", "notes", "comment", "remarks"],
  source: ["source", "leadsource", "utmsource"],
  campaignName: ["campaign", "campaignname", "utmcampaign"],
  createdAt: ["createdat", "createdtime", "date"],
  metaLeadId: ["metaleadid", "facebookleadid", "leadgenid"],
  gclid: ["gclid"],
  value: ["value", "leadvalue", "dealvalue", "revenue", "dealamount"],
} as const;

const plain = (k: string) => k.toLowerCase().replace(/[\s_-]/g, "");

const text = (v: unknown, max = MAX_VALUE): string | null => {
  if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};

interface IncomingLead {
  crmId: string;
  phoneCrmId: string | null;
  reference: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  status: LeadStatus | null;
  /** The sender's own status word, as received (kept even when it maps to no stage) */
  externalStatus: string | null;
  note: string | null;
  source: string | null;
  campaignName: string | null;
  createdTime: Date | null;
  metaLeadId: string | null;
  gclid: string | null;
  /** What the lead is worth, in the workspace currency */
  value: number | null;
  fields: Record<string, string[]>;
}

/** A value inside the sender's JSON by a dotted path ("contact.mobile", "phones.0"). A key that itself contains a dot wins. */
export function valueAtPath(raw: unknown, path: string): unknown {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  if (path in obj) return obj[path];
  let cur: unknown = raw;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Reads one lead out of whatever shape was sent. Keys it doesn't know are kept as form answers. `map` points our fields at the sender's own. */
export function readLead(raw: unknown, map?: LeadFieldMap | null): IncomingLead {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Rejected("Each lead must be a JSON object.");
  const mapped = new Map<LeadMapTarget, unknown>();
  const mappedKeys = new Set<string>();
  for (const [target, path] of Object.entries(map?.fields ?? {}) as [LeadMapTarget, string][]) {
    const v = valueAtPath(raw, path);
    if (v === undefined || v === null || v === "") continue;
    mapped.set(target, v);
    mappedKeys.add(plain(path.split(".")[0]!));
  }
  const entries = new Map(Object.entries(raw as Record<string, unknown>).map(([k, v]) => [plain(k), { key: k, value: v }]));
  const used = new Set<string>(["fields"]);
  const take = (name: keyof typeof ALIASES, max?: number) => {
    let found: string | null = null;
    // What the person pointed at wins over the usual names.
    if (mapped.has(name as LeadMapTarget)) found = text(mapped.get(name as LeadMapTarget), max);
    for (const alias of ALIASES[name]) {
      if (!entries.has(alias)) continue;
      used.add(alias);
      found ??= text(entries.get(alias)!.value, max);
    }
    return found;
  };

  const reference = take("id", 100);
  const email = take("email", 200);
  const phone = take("phone", 40);
  const joined = [take("firstName", 100), take("lastName", 100)].filter(Boolean).join(" ");
  const name = take("name", 200) ?? (joined || null);

  const rawStatus = take("status", 40);
  let status: LeadStatus | null = null;
  if (rawStatus) {
    const theirs = map?.statusMap?.[rawStatus.trim().toLowerCase()] ?? Object.entries(map?.statusMap ?? {}).find(([k]) => k.toLowerCase() === rawStatus.trim().toLowerCase())?.[1];
    const upper = (theirs ?? rawStatus.toUpperCase()) as LeadStatus;
    // With a mapping set up, a stage nobody mapped must not cost the lead: it comes in as new and the stage is left out.
    if (!(LEAD_STATUSES as readonly string[]).includes(upper) && map) {
      status = null;
    } else if (!(LEAD_STATUSES as readonly string[]).includes(upper)) {
      throw new Rejected(`Unknown status "${rawStatus.slice(0, 20)}". Send one of: ${LEAD_STATUSES.join(", ").toLowerCase()}.`);
    } else {
      status = upper;
    }
  }

  const rawDate = take("createdAt", 40);
  let createdTime: Date | null = null;
  if (rawDate) {
    createdTime = new Date(rawDate);
    if (Number.isNaN(createdTime.getTime())) throw new Rejected('createdAt must be a date like "2026-12-08T10:30:00+05:30".');
    // A sender's clock running ahead must not put leads in the future.
    if (createdTime.getTime() > Date.now()) createdTime = new Date();
  }

  const metaLeadId = take("metaLeadId", 40);
  if (metaLeadId && !/^\d{5,30}$/.test(metaLeadId)) throw new Rejected("metaLeadId must be Meta's numeric lead id.");
  const note = take("note", LEAD_NOTE_MAX);
  const source = take("source", 20)?.toLowerCase() ?? null;
  const campaignName = take("campaignName", 200);
  const gclid = take("gclid", 200);
  const rawValue = take("value", 40);
  const value = rawValue ? parseLeadValue(rawValue) : null;
  if (rawValue && value === null) throw new Rejected("value must be a number of zero or more, like 12500.");

  const fields: Record<string, string[]> = {};
  const addField = (key: string, value: unknown) => {
    if (Object.keys(fields).length >= MAX_FIELDS) return;
    const values = (Array.isArray(value) ? value : [value]).map((v) => text(v)).filter((v): v is string => v !== null);
    const k = key.trim().slice(0, 100);
    if (k && k !== "__proto__" && values.length) fields[k] = values.slice(0, 20);
  };
  const nested = entries.get("fields")?.value;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) for (const [k, v] of Object.entries(nested)) addField(k, v);
  for (const [alias, { key, value }] of entries) if (!used.has(alias) && !mappedKeys.has(alias)) addField(key, value);

  const contact = email?.toLowerCase() ?? phone?.replace(/\D/g, "");
  if (!reference && !contact && !metaLeadId) throw new Rejected("Send at least an id, email or phone.");
  // Without an id of the sender's own, the contact detail is what makes a re-send recognisable.
  const crmId = reference ?? (contact ? `auto:${sha256(contact).slice(0, 32)}` : `meta:${metaLeadId}`);
  // A lead first sent with only a phone number must still be found once its email arrives too.
  const phoneDigits = phone?.replace(/\D/g, "");
  const phoneCrmId = !reference && email && phoneDigits ? `auto:${sha256(phoneDigits).slice(0, 32)}` : null;
  return { crmId, phoneCrmId, reference, name, email, phone, status, externalStatus: rawStatus, note, source, campaignName, createdTime, metaLeadId, gclid, value, fields };
}

/** The lead this one is a newer copy of: sent before by this source, or already synced from Meta. */
async function existingLead(source: LeadSource, lead: IncomingLead): Promise<Lead | null> {
  const byCrmId = (crmId: string) => prisma.lead.findUnique({ where: { leadSourceId_crmId: { leadSourceId: source.id, crmId } } });
  const sent = (await byCrmId(lead.crmId)) ?? (lead.phoneCrmId ? await byCrmId(lead.phoneCrmId) : null);
  if (sent || !lead.metaLeadId) return sent;
  const synced = await prisma.lead.findUnique({ where: { orgId_platform_externalId: { orgId: source.orgId, platform: "META", externalId: lead.metaLeadId } } });
  // Another client's lead in the same organization is never touched.
  if (synced && synced.workspaceId !== source.workspaceId) throw new Rejected("That metaLeadId belongs to another workspace.");
  return synced;
}

async function storeLead(source: LeadSource, raw: unknown): Promise<{ lead: Lead; outcome: "CREATED" | "UPDATED"; stageChanged: boolean; reference: string | null }> {
  const input = readLead(raw, (source.fieldMap as LeadFieldMap | null) ?? null);
  const current = await existingLead(source, input);

  if (current) {
    const stageChanged = input.status !== null && input.status !== current.status;
    const noteChanged = input.note !== null && input.note !== current.note;
    const valueChanged = input.value !== null && input.value !== (current.value == null ? null : Number(current.value));
    const when = new Date();
    const lead = await prisma.$transaction(async (tx) => {
      const row = await tx.lead.update({
      where: { id: current.id },
      data: {
        ...(valueChanged ? { value: input.value } : {}),
        // Remember the sender's id on a synced lead, so later updates without metaLeadId still find it.
        ...(!current.leadSourceId ? { leadSourceId: source.id, crmId: input.crmId } : {}),
        // Only what was sent changes; a missing value never wipes one.
        ...(input.name ? { name: input.name } : {}),
        ...(input.email ? { email: input.email } : {}),
        ...(input.phone ? { phone: input.phone } : {}),
        ...(input.gclid ? { gclid: input.gclid } : {}),
        ...(input.campaignName && !current.connectionId ? { campaignName: input.campaignName } : {}),
        ...(Object.keys(input.fields).length ? { fields: { ...(current.fields as Record<string, string[]>), ...input.fields } } : {}),
        ...(stageChanged ? { ...stageColumns(current, input.status!, when), status: input.status! } : {}),
        // The sender's own word for the stage, whenever it sends one
        ...(input.externalStatus ? { externalStatus: input.externalStatus, externalStatusAt: when } : {}),
        ...(noteChanged ? { note: input.note } : {}),
        // A new value counts too (as it does when the team edits a lead), so exports and late conversion values pick it up.
        ...(stageChanged || noteChanged || valueChanged ? { statusUpdatedAt: when, statusUpdatedById: null } : {}),
      },
      });
      if (stageChanged) await tx.leadStatusEvent.create({ data: leadStatusEventData(current, current.status, input.status!, { via: source.name, kind: "SOURCE", crmConnectionId: undefined, userId: null, at: when, externalStatus: input.externalStatus }) });
      return row;
    });
    return { lead, outcome: "UPDATED", stageChanged, reference: input.reference };
  }

  const lead = await prisma.lead.create({
    data: {
      ...(input.externalStatus ? { externalStatus: input.externalStatus, externalStatusAt: new Date() } : {}),
      orgId: source.orgId,
      workspaceId: source.workspaceId,
      leadSourceId: source.id,
      crmId: input.crmId,
      platform: input.metaLeadId ? "META" : null,
      externalId: input.metaLeadId ?? `crm:${source.id}:${input.crmId}`,
      source: input.source,
      formName: source.name,
      campaignName: input.campaignName,
      name: input.name,
      email: input.email,
      phone: input.phone,
      gclid: input.gclid,
      value: input.value,
      fields: input.fields,
      createdTime: input.createdTime ?? new Date(),
      ...(stageColumns(NEW_LEAD_FIELDS, input.status ?? "NEW") as Record<string, unknown>),
      status: input.status ?? "NEW",
      note: input.note,
      // The first stage on the lead's timeline
      statusEvents: { create: { workspaceId: source.workspaceId, actorKind: "SOURCE", via: source.name, field: "stage", fromValue: null, toValue: input.status ?? "NEW", stageFrom: null, stageTo: input.status ?? "NEW", externalStatus: input.externalStatus } },
    },
  });
  return { lead, outcome: "CREATED", stageChanged: true, reference: input.reference };
}

export async function ingestLeads(source: LeadSource, items: unknown[]): Promise<LeadIntakeResult> {
  const results: LeadIntakeResult["results"] = [];
  const changed: { id: string; at: Date }[] = [];
  /** Leads whose stage the CRM moved on: CRM activity counts as the first contact */
  const contacted: string[] = [];
  for (const item of items) {
    try {
      let stored;
      try {
        stored = await storeLead(source, item);
      } catch (err) {
        // The same lead arriving twice at once: the second pass finds it and updates.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
        stored = await storeLead(source, item);
      }
      const { lead, outcome, stageChanged, reference } = stored;
      results.push({ reference, outcome, leadId: lead.id, message: null });
      if (outcome === "UPDATED" && stageChanged && lead.status !== "NEW") contacted.push(lead.id);
      if (stageChanged) {
        const at = outcome === "CREATED" ? lead.createdTime : new Date();
        if (Date.now() - at.getTime() < CONVERSION_MAX_AGE_MS) changed.push({ id: lead.id, at });
      }
    } catch (err) {
      if (!(err instanceof Rejected)) console.error("[lead-intake] failed", source.id, err);
      results.push({ reference: null, outcome: "REJECTED", leadId: null, message: err instanceof Rejected ? err.message : "Couldn't save this lead. Send it again." });
    }
  }

  await prisma.$transaction([
    prisma.leadSource.update({ where: { id: source.id }, data: { lastReceivedAt: new Date() } }),
    prisma.leadSourceRequest.createMany({ data: results.map((r) => ({ sourceId: source.id, outcome: r.outcome, reference: r.reference, message: r.message })) }),
  ]);
  const old = await prisma.leadSourceRequest.findMany({ where: { sourceId: source.id }, orderBy: { createdAt: "desc" }, skip: LOG_KEEP, select: { id: true } });
  if (old.length) await prisma.leadSourceRequest.deleteMany({ where: { id: { in: old.map((r) => r.id) } } });

  // After the save, so a problem here never loses a lead. Spam check, routing and instant replies come before
  // conversions, so spam is never sent. Neither throws.
  await onLeadsArrived(results.flatMap((r) => (r.outcome === "CREATED" && r.leadId ? [r.leadId] : [])));
  for (const id of contacted) await markFirstContact(id, "crm").catch((err) => console.error("[leads] first contact not saved", id, err));
  for (const { id, at } of changed) await queueLeadConversions([id], at).catch((err) => console.error("[conversions] CRM lead not queued", id, err));
  const fresh = results.filter((r) => r.outcome === "CREATED").length;
  if (fresh > 0) await pushNewLeads({ orgId: source.orgId, workspaceId: source.workspaceId }, fresh);

  const count = (o: string) => results.filter((r) => r.outcome === o).length;
  return { received: results.length, created: count("CREATED"), updated: count("UPDATED"), rejected: count("REJECTED"), results };
}


/** How a sample would be read with a mapping, for the "try it" box. Nothing is stored. */
export function previewLead(sample: unknown, map: LeadFieldMap | null): LeadMapPreviewDTO {
  try {
    const l = readLead(sample, map);
    return {
      ok: true,
      message: null,
      read: { name: l.name, email: l.email, phone: l.phone, status: l.status, value: l.value, note: l.note, source: l.source, campaignName: l.campaignName, reference: l.reference },
      extra: Object.keys(l.fields),
    };
  } catch (err) {
    if (err instanceof Rejected) return { ok: false, message: err.message, read: null, extra: [] };
    throw err;
  }
}
