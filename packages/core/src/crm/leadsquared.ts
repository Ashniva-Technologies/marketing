/**
 * LeadSquared: leads in (with source, campaign and medium), lead stage and a value field back. Plain fetch.
 *
 * Docs (read 10 Dec 2026):
 *  - Hosts: https://apidocs.leadsquared.com/api-host/ (https://{host}/v2/, one host per region)
 *  - Authentication: https://apidocs.leadsquared.com/authentication/ (accessKey + secretKey; headers
 *    x-LSQ-AccessKey / x-LSQ-SecretKey recommended over the query string)
 *  - Create or update: https://apidocs.leadsquared.com/create-or-update/ (POST LeadManagement.svc/Lead.CreateOrUpdate,
 *    body [{Attribute, Value}], finds an existing lead by email and phone unless SearchBy says otherwise;
 *    → {Status: "Success", Message: {Id, AffectedRows}})
 *  - By email: https://apidocs.leadsquared.com/get-a-lead-by-email-id/ (GET LeadManagement.svc/Leads.GetByEmailaddress)
 *  - Modified leads: https://apidocs.leadsquared.com/get-leads-by-date-range/ (POST LeadManagement.svc/Leads.RecentlyModified,
 *    UTC "YYYY-MM-DD HH:MM:SS", at most 5,000 per call)
 *  - Metadata: https://apidocs.leadsquared.com/meta-data/ (GET LeadManagement.svc/LeadsMetaData.Get, Options of select fields)
 *  - Webhooks: https://apidocs.leadsquared.com/webhooks/ (no signature; a custom header is the documented guard)
 *  - Write-back (read 10 Dec 2026): https://apidocs.leadsquared.com/update-a-lead/ (POST LeadManagement.svc/Lead.Update?leadId=,
 *    body [{Attribute, Value}] → {Status: "Success"}); notes https://apidocs.leadsquared.com/?p=928 (POST
 *    LeadManagement.svc/CreateNote {RelatedProspectId, Note}). The owner is set by email through OwnerIdEmailAddress,
 *    the attribute LeadSquared's lead responses carry; the update page doesn't list it, so a rejection is logged per lead.
 *  - Limits / errors: https://apidocs.leadsquared.com/rate-limits/, https://apidocs.leadsquared.com/error-handling/
 */
import { LEADSQUARED_HOST_NAMES, stageKey, type CrmStageOption } from "@ashniva/shared";
import { CrmError, crmFetch, maxDate, splitName, toNumber } from "./http";
import type { CrmAdapter, CrmChanges, CrmContext, CrmLeadPayload, CrmRecord } from "./types";

const LABEL = "LeadSquared";
/** Our custom field, used only when the LeadSquared admin created it. */
export const LEADSQUARED_LEAD_ID_FIELD = "mx_Ashniva_Lead_Id";
const PAGE_SIZE = 500;
const MAX_PAGES = 4;

const base = (ctx: CrmContext) => {
  if (!ctx.apiBase || !(LEADSQUARED_HOST_NAMES as readonly string[]).includes(ctx.apiBase)) throw new CrmError("AUTH", "Reconnect LeadSquared: its region is missing.");
  return `https://${ctx.apiBase}/v2`;
};
const auth = (ctx: CrmContext) => {
  if (!ctx.keys) throw new CrmError("AUTH", "Reconnect LeadSquared: its keys are missing.");
  return { "x-LSQ-AccessKey": ctx.keys.accessKey, "x-LSQ-SecretKey": ctx.keys.secretKey };
};

type Meta = { SchemaName: string; DisplayName?: string; Options?: { Value: string; Text?: string; Label?: string }[] }[];
const metaCache = new Map<string, { at: number; meta: Meta }>();
async function metadata(ctx: CrmContext) {
  const key = `${ctx.apiBase}|${ctx.keys?.accessKey}`;
  const hit = metaCache.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.meta;
  const meta = (await crmFetch<Meta>(`${base(ctx)}/LeadManagement.svc/LeadsMetaData.Get`, { label: LABEL, headers: auth(ctx) })) ?? [];
  metaCache.set(key, { at: Date.now(), meta });
  return meta;
}
export const resetLeadSquaredCache = () => metaCache.clear();

/** Checks the keys and region; the account label shown in the app. */
export async function leadSquaredVerify(ctx: CrmContext) {
  const r = await crmFetch<Meta>(`${base(ctx)}/LeadManagement.svc/LeadsMetaData.Get?excludeOptionSets=1`, { label: LABEL, headers: auth(ctx) });
  if (!Array.isArray(r)) throw new CrmError("AUTH", "LeadSquared didn't accept these keys.");
}

/** "2026-12-10 08:30:00" (UTC), the date format the API takes and returns. */
export const lsqDate = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
const parseLsqDate = (v: string | null | undefined) => (v ? new Date(`${v.trim().replace(" ", "T")}${/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? "" : "Z"}`) : null);

const props = (list: { Attribute: string; Value: string | null }[]) => Object.fromEntries(list.map((p) => [p.Attribute, p.Value]));

export const leadsquared: CrmAdapter = {
  provider: "LEADSQUARED",

  async findExisting(ctx, lead) {
    if (!lead.email) return null;
    const r = await crmFetch<{ ProspectID?: string }[]>(`${base(ctx)}/LeadManagement.svc/Leads.GetByEmailaddress?emailaddress=${encodeURIComponent(lead.email.trim())}`, { label: LABEL, headers: auth(ctx) });
    return r?.[0]?.ProspectID ?? null;
  },

  async createLead(ctx, lead: CrmLeadPayload) {
    const fields = new Set((await metadata(ctx)).map((m) => m.SchemaName));
    const { first, last } = splitName(lead.name, lead.email);
    const attrs: { Attribute: string; Value: string }[] = [];
    const add = (k: string, v: string | null | undefined) => {
      if (v && (fields.size === 0 || fields.has(k))) attrs.push({ Attribute: k, Value: v.slice(0, 500) });
    };
    add("FirstName", lead.firstName ?? first);
    add("LastName", lead.lastName ?? last);
    add("EmailAddress", lead.email?.trim());
    add("Phone", lead.phone?.trim());
    add("Company", lead.company);
    add("Source", lead.utm.source ?? lead.source);
    add("SourceCampaign", lead.utm.campaign ?? lead.campaign);
    add("SourceMedium", lead.utm.medium);
    add("SourceContent", lead.utm.content ?? lead.adName);
    add("Notes", lead.summary);
    add(LEADSQUARED_LEAD_ID_FIELD, lead.leadId);
    if (!lead.email && !lead.phone) throw new CrmError("INVALID", "LeadSquared needs an email or a phone number to add a lead.");
    const r = await crmFetch<{ Status: string; Message?: { Id?: string } }>(`${base(ctx)}/LeadManagement.svc/Lead.CreateOrUpdate?postUpdatedLead=false`, {
      label: LABEL,
      method: "POST",
      headers: auth(ctx),
      json: attrs,
    });
    if (r?.Status !== "Success" || !r.Message?.Id) throw new CrmError("INVALID", "LeadSquared didn't add the lead.");
    // CreateOrUpdate finds an existing lead by email and phone itself; it doesn't say which happened.
    return { id: r.Message.Id, linked: false };
  },

  writeTargets(link, ctx) {
    const lead = { object: "lead" as const, id: link.externalId };
    return { status: { ...lead, fields: ["ProspectStage"] }, value: ctx.valueField ? lead : null, owner: lead, note: lead };
  },

  async updateRecord(ctx, target, update) {
    const attrs: { Attribute: string; Value: string }[] = [];
    if (update.stageKey) attrs.push({ Attribute: "ProspectStage", Value: update.stageKey.split(":").slice(2).join(":") });
    if (update.value !== undefined && ctx.valueField && /^[A-Za-z0-9_]+$/.test(ctx.valueField)) attrs.push({ Attribute: ctx.valueField, Value: update.value == null ? "" : String(update.value) });
    if (update.ownerId) attrs.push({ Attribute: "OwnerIdEmailAddress", Value: update.ownerId });
    if (!attrs.length) return;
    const r = await crmFetch<{ Status: string; ExceptionMessage?: string }>(`${base(ctx)}/LeadManagement.svc/Lead.Update?${new URLSearchParams({ leadId: target.id, postUpdatedLead: "false" })}`, {
      label: LABEL,
      method: "POST",
      headers: auth(ctx),
      json: attrs,
    });
    if (r?.Status !== "Success") throw new CrmError("INVALID", `LeadSquared didn't update the lead${r?.ExceptionMessage ? `: ${r.ExceptionMessage}` : "."}`);
  },

  /** LeadSquared takes the owner by email (OwnerIdEmailAddress); it checks the user itself. */
  async ownerIdFor(_ctx, email) {
    return email.trim().toLowerCase() || null;
  },

  async addNote(ctx, target, text) {
    const r = await crmFetch<{ Status: string }>(`${base(ctx)}/LeadManagement.svc/CreateNote`, { label: LABEL, method: "POST", headers: auth(ctx), json: { RelatedProspectId: target.id, Note: text.slice(0, 8000) } });
    if (r?.Status !== "Success") throw new CrmError("INVALID", "LeadSquared didn't add the note.");
  },

  async listStages(ctx) {
    const stage = (await metadata(ctx)).find((m) => m.SchemaName === "ProspectStage");
    return (stage?.Options ?? []).filter((o) => o.Value).map((o): CrmStageOption => ({ key: stageKey("lead", "ProspectStage", o.Value), label: o.Text ?? o.Label ?? o.Value, object: "lead", group: "Lead stage" }));
  },

  async changesSince(ctx, since): Promise<CrmChanges> {
    const meta = await metadata(ctx);
    const withId = meta.some((m) => m.SchemaName === LEADSQUARED_LEAD_ID_FIELD);
    const valueField = ctx.valueField && /^[A-Za-z0-9_]+$/.test(ctx.valueField) ? ctx.valueField : null;
    const columns = ["ProspectID", "EmailAddress", "Phone", "ProspectStage", "ModifiedOn", "CreatedOn", "FirstName", "LastName", "Company", "Source", ...(withId ? [LEADSQUARED_LEAD_ID_FIELD] : []), ...(valueField ? [valueField] : [])];
    const records: CrmRecord[] = [];
    let last = since;
    let complete = true;
    const to = new Date();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const r = await crmFetch<{ RecordCount?: number; Leads?: { LeadPropertyList: { Attribute: string; Value: string | null }[] }[] }>(`${base(ctx)}/LeadManagement.svc/Leads.RecentlyModified`, {
        label: LABEL,
        method: "POST",
        headers: auth(ctx),
        json: {
          Parameter: { FromDate: lsqDate(since), ToDate: lsqDate(to) },
          Columns: { Include_CSV: columns.join(",") },
          Paging: { PageIndex: page, PageSize: PAGE_SIZE },
          Sorting: { ColumnName: "ModifiedOn", Direction: "0" },
        },
      });
      const leads = r?.Leads ?? [];
      for (const l of leads) {
        const p = props(l.LeadPropertyList ?? []);
        if (!p.ProspectID) continue;
        const modifiedAt = parseLsqDate(p.ModifiedOn) ?? since;
        last = maxDate([modifiedAt], last);
        records.push({
          object: "lead",
          externalId: p.ProspectID,
          stageKeys: p.ProspectStage ? [stageKey("lead", "ProspectStage", p.ProspectStage)] : [],
          value: valueField ? toNumber(p[valueField]) : null,
          modifiedAt,
          email: p.EmailAddress ?? null,
          phone: p.Phone ?? null,
          ourLeadId: withId ? (p[LEADSQUARED_LEAD_ID_FIELD] ?? null) : null,
          createdAt: parseLsqDate(p.CreatedOn),
          firstName: p.FirstName ?? null,
          lastName: p.LastName ?? null,
          company: p.Company ?? null,
          source: p.Source ?? null,
        });
      }
      if (leads.length < PAGE_SIZE) break;
      if (page === MAX_PAGES) complete = false;
    }
    return { records, cursor: complete ? maxDate([last], since) : last };
  },
};
