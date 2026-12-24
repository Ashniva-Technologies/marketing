/**
 * Stores leads a CRM or website sends in. Re-sending a lead updates it, never copies it, and a
 * lead the platform sync already brought in is updated rather than added again.
 */
import { prisma, Prisma, type Lead, type LeadSource, type LeadStatus } from "@ashniva/db";
import {
  LEAD_NOTE_MAX,
  parseLeadValue,
  parseLostReason,
  parseOpsStatus,
  parsePaymentStatus,
  parseSalesStatus,
  parseServiceStatus,
  parseStatusInput,
  parseStatusTarget,
  type LeadFieldMap,
  type LeadIntakeResult,
  type LeadMapPreviewDTO,
  type LeadMapTarget,
  type ParsedStatus,
} from "@ashniva/shared";
import { CONVERSION_MAX_AGE_MS, queueLeadConversions } from "./conversions";
import { sha256 } from "./crypto";
import { markFirstContact, onLeadsArrived } from "./lead-routing";
import { leadFieldEventData } from "./lead-workflow";
import { setNextFollowUp } from "./lead-follow-ups";
import { NEW_LEAD_FIELDS, planStatusChange, type StatusPatch } from "./lead-status";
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
  // Sales / operation status model
  salesStatus: ["salesstatus"],
  opsStatus: ["opsstatus", "operationstatus", "operationsstatus"],
  serviceStatus: ["servicestatus"],
  paymentStatus: ["paymentstatus"],
  lostReason: ["lostreason"],
  lostRemarks: ["lostremarks"],
  bookingValue: ["bookingvalue"],
  paidAmount: ["paidamount"],
  refundedAmount: ["refundedamount"],
  refundPending: ["refundpending"],
  netCollections: ["netcollections"],
} as const;

/** What the CRM says about who this lead is: its own ids, and how the enquiry relates to earlier ones. */
export interface LeadRefs {
  leadNo?: string;
  customerId?: string;
  patientId?: string;
  bookingId?: string;
  deploymentIds?: string[];
  renewalIds?: string[];
  invoiceNos?: string[];
  /** The CRM's lead number of the lead this one follows */
  previousLeadNo?: string;
  customerType?: string;
  leadType?: string;
  requirementType?: string;
  preferredStaff?: string;
  originalSource?: string;
  currentSource?: string;
}

/** Milestone dates a CRM can send (ISO text). They are the sender's own times, kept instead of the time we heard of them. */
const MILESTONE_ALIASES = {
  qualifiedAt: "qualifiedat",
  forwardedAt: "forwardedat",
  bookingConfirmedAt: "bookingconfirmedat",
  deployedAt: "deployedat",
  paidAt: "paidat",
  cancelledAfterBookingAt: "cancelledafterbookingat",
  lostAt: "lostat",
} as const;

/** Keys of the Carelix feed that restate something already read (labels, derived values) or only matter to the CRM: not kept as form answers. */
const DERIVED_KEYS = ["stage", "marketingclass", "opsoutcome", "salesstatuslabel", "opsstatuslabel", "lostreasonlabel", "lostarea", "lostreasonmissing", "kind", "updatedat", "grossinvoiced", "creditnotes", "netinvoiced", "outstandingamount", "nextfollowupat", "followupat"];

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
  /** The finer sales / operation / service / payment status and the lost reason the sender gave, as registry keys */
  fine: Pick<StatusPatch, "salesStatus" | "opsStatus" | "serviceStatus" | "paymentStatus">;
  lostReason: string | null;
  lostRemarks: string | null;
  bookingValue: number | null;
  paidAmount: number | null;
  refundedAmount: number | null;
  refundPending: number | null;
  netCollections: number | null;
  milestones: NonNullable<StatusPatch["milestones"]>;
  /** The CRM's next follow-up time (a future moment) */
  followUpAt: Date | null;
  /** The CRM's own reference ids and customer facts (kept as references; the CRM is the system of record) */
  refs: LeadRefs;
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
  const fine: IncomingLead["fine"] = {};
  const apply = (p: ParsedStatus) => {
    if (p.kind === "stage") status = p.stage;
    else if (p.kind === "sales") fine.salesStatus = p.key;
    else if (p.kind === "ops") fine.opsStatus = p.key;
    else if (p.kind === "service") fine.serviceStatus = p.key;
    else fine.paymentStatus = p.key;
  };
  if (rawStatus) {
    const word = rawStatus.trim().toLowerCase();
    const theirs = map?.statusMap?.[word] ?? Object.entries(map?.statusMap ?? {}).find(([k]) => k.toLowerCase() === word)?.[1];
    // Their word goes where the mapping says (a stage, or a finer status like "ops:PROFILE_SHARED"); else it is one of our own words.
    const parsed = theirs ? parseStatusTarget(theirs) : parseStatusInput(rawStatus);
    // With a mapping set up, a stage nobody mapped must not cost the lead: it comes in as new and the stage is left out.
    if (parsed) apply(parsed);
    else if (!map) throw new Rejected(`Unknown status "${rawStatus.slice(0, 20)}". Send one of: new, contacted, qualified, won, lost, or a sales or operation status such as not_reachable or profile_shared.`);
  }
  // Finer fields sent on their own win over the word above.
  const finer = <K extends keyof typeof fine>(name: "salesStatus" | "opsStatus" | "serviceStatus" | "paymentStatus", key: K, parse: (v: string | null) => (typeof fine)[K] | null) => {
    const raw = take(name, 60);
    if (!raw) return;
    const parsed = parse(raw);
    if (parsed) fine[key] = parsed;
    else if (!map) throw new Rejected(`Unknown ${name.replace("Status", " status")} "${raw.slice(0, 30)}". Use a key or name from the status list.`);
  };
  finer("salesStatus", "salesStatus", (v) => parseSalesStatus(v));
  finer("opsStatus", "opsStatus", (v) => parseOpsStatus(v));
  finer("serviceStatus", "serviceStatus", (v) => parseServiceStatus(v));
  finer("paymentStatus", "paymentStatus", (v) => parsePaymentStatus(v));
  const rawReason = take("lostReason", 80);
  const lostReason = rawReason ? (parseLostReason(rawReason) ?? null) : null;
  const lostRemarks = take("lostRemarks", 500);
  const moneyOf = (name: "bookingValue" | "paidAmount" | "refundedAmount" | "refundPending" | "netCollections") => {
    const raw = take(name, 40);
    const v = raw ? parseLeadValue(raw) : null;
    if (raw && v === null) throw new Rejected(`${name} must be a number of zero or more, like 12500.`);
    return v;
  };
  const bookingValue = moneyOf("bookingValue");
  const paidAmount = moneyOf("paidAmount");
  const refundedAmount = moneyOf("refundedAmount");
  const refundPending = moneyOf("refundPending");
  const netCollections = moneyOf("netCollections");
  const milestones: IncomingLead["milestones"] = {};
  for (const [key, alias] of Object.entries(MILESTONE_ALIASES) as [keyof typeof MILESTONE_ALIASES, string][]) {
    const e = entries.get(alias);
    if (!e) continue;
    used.add(alias);
    const when = typeof e.value === "string" ? new Date(e.value) : null;
    if (when && !Number.isNaN(when.getTime()) && when.getTime() <= Date.now() + 60_000) milestones[key] = when;
  }
  for (const k of DERIVED_KEYS) if (entries.has(k)) used.add(k);
  const refs: LeadRefs = {};
  const refText = (alias: string, max = 60) => {
    const e = entries.get(alias);
    if (!e) return undefined;
    used.add(alias);
    return text(e.value, max) ?? undefined;
  };
  const refList = (alias: string) => {
    const e = entries.get(alias);
    if (!e) return undefined;
    used.add(alias);
    const list = (Array.isArray(e.value) ? e.value : [e.value]).map((v) => text(v, 60)).filter((v): v is string => !!v);
    return list.length ? list.slice(0, 50) : undefined;
  };
  const set = <K extends keyof LeadRefs>(k: K, v: LeadRefs[K] | undefined) => {
    if (v !== undefined) refs[k] = v;
  };
  set("leadNo", refText("leadid") ?? refText("leadno"));
  set("customerId", refText("customerid"));
  set("patientId", refText("patientid"));
  set("bookingId", refText("bookingid"));
  set("deploymentIds", refList("deploymentids"));
  set("renewalIds", refList("renewalids"));
  set("invoiceNos", refList("invoicenos"));
  set("previousLeadNo", refText("previousleadid"));
  set("customerType", refText("customertype"));
  set("leadType", refText("leadtype"));
  set("requirementType", refText("requirementtype"));
  set("preferredStaff", refText("preferredstaff"));
  set("originalSource", refText("originalsource"));
  set("currentSource", refText("currentsource"));
  used.add("duplicateofleadid");
  const followRaw = entries.get("nextfollowupat")?.value ?? entries.get("followupat")?.value;
  const followUp = typeof followRaw === "string" ? new Date(followRaw) : null;
  const followUpAt = followUp && !Number.isNaN(followUp.getTime()) ? followUp : null;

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
  // A CRM that sends its own display words ("Not Reachable") has those kept as the status it used; else the word it sent.
  const labels = [entries.get("salesstatuslabel")?.value, entries.get("opsstatuslabel")?.value].map((v) => text(v, 40)).filter((v): v is string => !!v);
  const externalStatus = labels.length ? labels.join(" / ").slice(0, 80) : rawStatus;
  return { crmId, phoneCrmId, reference, name, email, phone, status, fine, lostReason, lostRemarks, bookingValue, paidAmount, refundedAmount, refundPending, netCollections, milestones, followUpAt, refs, externalStatus, note, source, campaignName, createdTime, metaLeadId, gclid, value, fields };
}

/** The lead this one is a newer copy of: sent before by this source, or already synced from Meta. */
async function existingLead(source: LeadSource, lead: IncomingLead, repeat?: { previous: Lead | null }): Promise<Lead | null> {
  const byCrmId = (crmId: string) => prisma.lead.findUnique({ where: { leadSourceId_crmId: { leadSourceId: source.id, crmId } } });
  let sent = (await byCrmId(lead.crmId)) ?? (lead.phoneCrmId ? await byCrmId(lead.phoneCrmId) : null);
  // Without an id of the sender's own, the same contact detail finds the lead it was. A customer who comes back after that lead
  // was Won or Lost is a new enquiry, linked to the earlier one; only an open lead is updated. (Workspaces on the sales / operation statuses.)
  if (sent && !lead.reference && repeat) {
    // The newest of that contact's enquiries is the one a re-send belongs to.
    const newest = await prisma.lead.findFirst({ where: { leadSourceId: source.id, OR: [{ crmId: { startsWith: `${sent.crmId}:r` } }] }, orderBy: { createdTime: "desc" } });
    if (newest) sent = newest;
  }
  if (sent && !lead.reference && repeat && (sent.status === "WON" || sent.status === "LOST") && (await usesStatusModel(source.workspaceId))) {
    repeat.previous = sent;
    return null;
  }
  if (sent || !lead.metaLeadId) return sent;
  const synced = await prisma.lead.findUnique({ where: { orgId_platform_externalId: { orgId: source.orgId, platform: "META", externalId: lead.metaLeadId } } });
  // Another client's lead in the same organization is never touched.
  if (synced && synced.workspaceId !== source.workspaceId) throw new Rejected("That metaLeadId belongs to another workspace.");
  return synced;
}

/** The CRM's reference ids and customer facts as lead columns. Only what was sent; a missing value never wipes one. */
async function refColumns(workspaceId: string, selfId: string | null, refs: LeadRefs): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const k of ["leadNo", "customerId", "patientId", "bookingId", "customerType", "leadType", "requirementType", "preferredStaff", "originalSource", "currentSource"] as const) if (refs[k]) out[k] = refs[k];
  for (const k of ["deploymentIds", "renewalIds", "invoiceNos"] as const) if (refs[k]) out[k] = refs[k];
  if (refs.previousLeadNo) {
    const prev = await prisma.lead.findFirst({ where: { workspaceId, leadNo: refs.previousLeadNo, ...(selfId ? { id: { not: selfId } } : {}) }, select: { id: true } });
    if (prev) out.previousLeadId = prev.id;
  }
  return out;
}

/** The status-model part of what a sender sent, as the plan wants it. Empty when it sent no status information at all. */
function statusPatchOf(input: IncomingLead): StatusPatch | null {
  const patch: StatusPatch = {
    ...(input.status ? { status: input.status } : {}),
    ...input.fine,
    ...(input.lostReason ? { lostReason: input.lostReason } : {}),
    ...(input.lostRemarks ? { lostRemarks: input.lostRemarks } : {}),
    ...(input.bookingValue != null ? { bookingValue: input.bookingValue } : {}),
    ...(input.paidAmount != null ? { paidAmount: input.paidAmount } : {}),
    ...(input.refundedAmount != null ? { refundedAmount: input.refundedAmount } : {}),
    ...(input.refundPending != null ? { refundPending: input.refundPending } : {}),
    ...(input.netCollections != null ? { netCollections: input.netCollections } : {}),
    ...(Object.keys(input.milestones).length ? { milestones: input.milestones } : {}),
  };
  const sentStatus = patch.status !== undefined || Object.keys(input.fine).length > 0 || patch.lostReason !== undefined || patch.lostRemarks !== undefined || patch.bookingValue !== undefined || patch.paidAmount !== undefined || patch.refundedAmount !== undefined || patch.refundPending !== undefined || patch.netCollections !== undefined;
  return sentStatus ? patch : null;
}

const usesStatusModel = async (workspaceId: string) => (await prisma.leadSettings.findUnique({ where: { workspaceId }, select: { statusModel: true } }))?.statusModel === "SALES_OPS";

async function storeLead(source: LeadSource, raw: unknown): Promise<{ lead: Lead; outcome: "CREATED" | "UPDATED"; stageChanged: boolean; reference: string | null }> {
  const input = readLead(raw, (source.fieldMap as LeadFieldMap | null) ?? null);
  const repeat: { previous: Lead | null } = { previous: null };
  const current = await existingLead(source, input, repeat);
  // The id this enquiry is stored under: a returning customer's new enquiry must not collide with the closed lead's id.
  if (repeat.previous) input.crmId = `${repeat.previous.crmId?.split(":r")[0] ?? input.crmId}:r${(await prisma.lead.count({ where: { leadSourceId: source.id, crmId: { startsWith: `${repeat.previous.crmId?.split(":r")[0] ?? input.crmId}:r` } } })) + 1}`;
  const patch = statusPatchOf(input);

  if (current) {
    const when = new Date();
    // Anything the sender said about status goes through the same plan the app uses: stage, finer statuses, lost reason, milestones.
    const plan = patch ? planStatusChange(current, patch, { at: when, lostReason: "flag" }) : null;
    const stageChanged = !!plan?.stageChanged;
    const fineChanged = !!plan && (plan.fineChanged || plan.events.length > 0);
    const noteChanged = input.note !== null && input.note !== current.note;
    const valueChanged = input.value !== null && input.value !== (current.value == null ? null : Number(current.value));
    const refCols = await refColumns(current.workspaceId, current.id, input.refs);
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
        ...(plan?.data ?? {}),
        ...refCols,
        // The sender's own word for the stage, whenever it sends one
        ...(input.externalStatus ? { externalStatus: input.externalStatus, externalStatusAt: when } : {}),
        ...(noteChanged ? { note: input.note } : {}),
        // A new value counts too (as it does when the team edits a lead), so exports and late conversion values pick it up.
        ...(stageChanged || fineChanged || noteChanged || valueChanged ? { statusUpdatedAt: when, statusUpdatedById: null } : {}),
      },
      });
      for (const ev of plan?.events ?? []) await tx.leadStatusEvent.create({ data: leadFieldEventData(current, ev, current.status, plan!.stage, { via: source.name, kind: "SOURCE", crmConnectionId: undefined, userId: null, at: when, externalStatus: input.externalStatus }) });
      return row;
    });
    if (input.followUpAt && input.followUpAt > when) await setNextFollowUp(lead, input.followUpAt).catch(() => undefined);
    return { lead, outcome: "UPDATED", stageChanged, reference: input.reference };
  }

  const plan = patch ? planStatusChange({ ...NEW_LEAD_FIELDS, status: "NEW" }, patch, { at: new Date(), lostReason: "flag" }) : null;
  const stage = plan?.stage ?? "NEW";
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
      ...((plan?.data ?? {}) as Record<string, unknown>),
      ...(await refColumns(source.workspaceId, null, input.refs)),
      ...(repeat.previous ? { previousLeadId: repeat.previous.id, customerType: input.refs.customerType ?? "EXISTING", leadType: input.refs.leadType ?? "REPEAT_REQUIREMENT" } : {}),
      status: stage,
      note: input.note,
      // The first stage on the lead's timeline, then each finer status the sender gave
      statusEvents: {
        create: [
          { workspaceId: source.workspaceId, actorKind: "SOURCE", via: source.name, field: "stage", fromValue: null, toValue: stage, stageFrom: null, stageTo: stage, externalStatus: input.externalStatus },
          ...(plan?.events ?? [])
            .filter((e) => e.field !== "stage")
            .map((e) => ({ workspaceId: source.workspaceId, actorKind: "SOURCE", via: source.name, field: e.field, fromValue: e.from, toValue: e.to, stageFrom: null, stageTo: stage, lostReason: e.lostReason ?? null, remarks: e.remarks ?? null, externalStatus: input.externalStatus })),
        ],
      },
    },
  });
  if (input.followUpAt && input.followUpAt > new Date()) await setNextFollowUp(lead, input.followUpAt).catch(() => undefined);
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
      read: { name: l.name, email: l.email, phone: l.phone, status: l.status, salesStatus: l.fine.salesStatus ?? null, opsStatus: l.fine.opsStatus ?? null, lostReason: l.lostReason, value: l.value, note: l.note, source: l.source, campaignName: l.campaignName, reference: l.reference },
      extra: Object.keys(l.fields),
    };
  } catch (err) {
    if (err instanceof Rejected) return { ok: false, message: err.message, read: null, extra: [] };
    throw err;
  }
}
