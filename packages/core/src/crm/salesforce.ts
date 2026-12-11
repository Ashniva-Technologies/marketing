/**
 * Salesforce (REST API): leads in, lead status and the converted opportunity's stage + amount back. Plain fetch.
 *
 * Docs:
 *  - OAuth 2.0 web server flow (read 10 Dec 2026):
 *    https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_web_server_flow.htm&type=5
 *    /services/oauth2/authorize (response_type=code, client_id, redirect_uri, scope, state, code_challenge [PKCE,
 *    recommended]); POST /services/oauth2/token (grant_type=authorization_code, code, client_id, client_secret,
 *    redirect_uri, code_verifier) → access_token, refresh_token (with the refresh_token scope), instance_url, id
 *    (identity URL …/id/<orgId>/<userId>), issued_at, signature. No expires_in: a 401 means refresh.
 *  - Refresh token flow: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_refresh_token_flow.htm&type=5
 *    (a new refresh_token only with rotation turned on; never send two refreshes with the same token at once)
 *  - REST resources. developer.salesforce.com still answers our fetcher with HTTP 403 (re-tried 10 Dec 2026); what
 *    follows was confirmed from the official pages' search-indexed text, not a full read:
 *    create POST /services/data/vXX.X/sobjects/Lead/ → {id, errors, success}
 *      https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_sobject_create.htm
 *    update PATCH /services/data/vXX.X/sobjects/{SObject}/{id}, no body back (204; any 2xx is success)
 *      https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_update_fields.htm,
 *      https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/errorcodes.htm
 *    query GET /services/data/vXX.X/query?q= → {done, totalSize, records, nextRecordsUrl}
 *      https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_query.htm
 *    describe GET /services/data/vXX.X/sobjects/{SObject}/describe
 *      https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_sobject_describe.htm
 *    Task (a note on a Lead: WhoId = the lead or contact, WhatId = the opportunity; Status required)
 *      https://developer.salesforce.com/docs/atlas.en-us.api.meta/api/sforce_api_objects_task.htm
 *    v62.0 stays: still supported (Winter '27 is v68.0); nothing here needs a newer version.
 *  A converted Lead can't be edited, so write-back goes to its opportunity (stage, amount, owner) once there is one.
 * Salesforce has no signed webhooks for this (outbound messages are SOAP without an HMAC), so changes are polled
 * every 15 minutes with SystemModstamp.
 */
import { createHash, randomBytes } from "node:crypto";
import { stageKey, type CrmStageOption } from "@ashniva/shared";
import { CrmError, crmFetch, dateOrNull, maxDate, splitName, toNumber } from "./http";
import type { CrmAdapter, CrmChanges, CrmContext, CrmLeadPayload, CrmRecord, CrmTokens } from "./types";

const LABEL = "Salesforce";
export const SALESFORCE_API_VERSION = "v62.0";
/** Our custom field, used only when the Salesforce admin created it on Lead. */
export const SALESFORCE_LEAD_ID_FIELD = "Ashniva_Lead_Id__c";
const LIMIT = 500;

export const salesforceClientId = () => process.env.SALESFORCE_CLIENT_ID ?? "";
const clientSecret = () => process.env.SALESFORCE_CLIENT_SECRET ?? "";
/** https://login.salesforce.com, or https://test.salesforce.com for sandboxes */
export const salesforceLoginUrl = () => (process.env.SALESFORCE_LOGIN_URL || "https://login.salesforce.com").replace(/\/$/, "");
export const salesforceConfigured = () => Boolean(salesforceClientId() && clientSecret());

/** Tokens only ever go to a Salesforce host. */
export const isSalesforceInstance = (url: string | null | undefined) => {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" && /(^|\.)(salesforce\.com|force\.com|cloudforce\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
};

export function salesforcePkce() {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function salesforceAuthorizeUrl(redirectUri: string, state: string, codeChallenge: string) {
  const url = new URL(`${salesforceLoginUrl()}/services/oauth2/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", salesforceClientId());
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "api refresh_token");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

type TokenResponse = { access_token: string; refresh_token?: string; instance_url?: string; id?: string };

function tokens(t: TokenResponse | null): CrmTokens & { identity: string | null } {
  if (!t?.access_token) throw new CrmError("AUTH", "Salesforce didn't return an access token.");
  if (t.instance_url && !isSalesforceInstance(t.instance_url)) throw new CrmError("INVALID", "Salesforce returned an unexpected instance address.");
  return { accessToken: t.access_token, refreshToken: t.refresh_token ?? null, expiresAt: null, apiBase: t.instance_url ?? null, identity: t.id ?? null };
}

export async function salesforceExchangeCode(code: string, redirectUri: string, codeVerifier: string) {
  const t = tokens(
    await crmFetch<TokenResponse>(`${salesforceLoginUrl()}/services/oauth2/token`, {
      label: LABEL,
      method: "POST",
      form: { grant_type: "authorization_code", code, client_id: salesforceClientId(), client_secret: clientSecret(), redirect_uri: redirectUri, code_verifier: codeVerifier },
    }),
  );
  const orgId = /\/id\/([^/]+)\//.exec(t.identity ?? "")?.[1];
  if (!orgId || !t.apiBase) throw new CrmError("INVALID", "Salesforce didn't say which org this is.");
  const ctx: CrmContext = { accessToken: t.accessToken, apiBase: t.apiBase, valueField: null };
  const org = await query<{ Name: string }>(ctx, "SELECT Name FROM Organization LIMIT 1").catch(() => null);
  return { ...t, accountId: orgId, accountName: org?.records[0]?.Name ?? `Salesforce ${orgId}` };
}

const auth = (ctx: CrmContext) => ({ Authorization: `Bearer ${ctx.accessToken}` });
const base = (ctx: CrmContext) => {
  if (!isSalesforceInstance(ctx.apiBase)) throw new CrmError("AUTH", "Reconnect Salesforce: its instance address is missing.");
  return `${ctx.apiBase!.replace(/\/$/, "")}/services/data/${SALESFORCE_API_VERSION}`;
};

/** A SOQL string literal: backslashes and single quotes escaped. */
export const soqlString = (v: string) => `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
/** A SOQL datetime literal (no quotes, no milliseconds). */
const soqlDate = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
const safeField = (f: string | null | undefined, fallback: string) => (f && /^[A-Za-z][A-Za-z0-9_]*$/.test(f) ? f : fallback);

async function query<T>(ctx: CrmContext, soql: string) {
  const r = await crmFetch<{ records: T[]; done: boolean; nextRecordsUrl?: string }>(`${base(ctx)}/query?q=${encodeURIComponent(soql)}`, { label: LABEL, headers: auth(ctx) });
  return r ?? { records: [] as T[], done: true };
}

type Describe = { fields: { name: string; picklistValues?: { value: string; label: string; active: boolean }[] }[] };
const describeCache = new Map<string, { at: number; d: Describe }>();
async function describe(ctx: CrmContext, object: "Lead" | "Opportunity") {
  const key = `${ctx.apiBase}|${object}`;
  const hit = describeCache.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.d;
  const d = (await crmFetch<Describe>(`${base(ctx)}/sobjects/${object}/describe`, { label: LABEL, headers: auth(ctx) })) ?? { fields: [] };
  describeCache.set(key, { at: Date.now(), d });
  return d;
}
export const resetSalesforceDescribeCache = () => describeCache.clear();

const hasField = async (ctx: CrmContext, name: string) => (await describe(ctx, "Lead")).fields.some((f) => f.name === name);

export const salesforce: CrmAdapter = {
  provider: "SALESFORCE",

  async findExisting(ctx, lead) {
    const or: string[] = [];
    if (await hasField(ctx, SALESFORCE_LEAD_ID_FIELD)) or.push(`${SALESFORCE_LEAD_ID_FIELD} = ${soqlString(lead.leadId)}`);
    if (lead.email) or.push(`Email = ${soqlString(lead.email.trim())}`);
    if (lead.phone) or.push(`Phone = ${soqlString(lead.phone.trim())}`);
    if (!or.length) return null;
    const r = await query<{ Id: string }>(ctx, `SELECT Id FROM Lead WHERE ${or.join(" OR ")} ORDER BY CreatedDate ASC LIMIT 1`);
    return r.records[0]?.Id ?? null;
  },

  async createLead(ctx, lead: CrmLeadPayload) {
    const d = await describe(ctx, "Lead");
    const has = new Set(d.fields.map((f) => f.name));
    const { first, last } = splitName(lead.name, lead.email);
    const row: Record<string, unknown> = {
      LastName: (lead.lastName ?? last).slice(0, 80),
      // Company is required on Lead.
      Company: (lead.company || lead.name || lead.email || "Unknown").slice(0, 255),
      Description: lead.summary.slice(0, 32_000),
    };
    if (lead.firstName ?? first) row.FirstName = (lead.firstName ?? first)!.slice(0, 40);
    if (lead.email) row.Email = lead.email.trim();
    if (lead.phone) row.Phone = lead.phone.trim().slice(0, 40);
    if (has.has(SALESFORCE_LEAD_ID_FIELD)) row[SALESFORCE_LEAD_ID_FIELD] = lead.leadId;
    // LeadSource is a picklist: only a value the org already has.
    const sources = d.fields.find((f) => f.name === "LeadSource")?.picklistValues ?? [];
    const want = [lead.platform === "META" ? "Facebook" : lead.platform === "GOOGLE" ? "Google" : null, "Advertisement", lead.source].filter(Boolean) as string[];
    const pick = sources.find((v) => v.active && want.some((w) => v.value.toLowerCase() === w.toLowerCase()));
    if (pick) row.LeadSource = pick.value;
    try {
      const r = await crmFetch<{ id: string; success: boolean }>(`${base(ctx)}/sobjects/Lead`, { label: LABEL, method: "POST", headers: auth(ctx), json: row });
      if (!r?.id) throw new CrmError("INVALID", "Salesforce didn't return the new lead's id.");
      return { id: r.id, linked: false };
    } catch (err) {
      // Duplicate rules can block the insert and name the existing record.
      const body = err instanceof CrmError ? (err.body as { errorCode?: string; duplicateResult?: { matchResults?: { matchRecords?: { record?: { Id?: string } }[] }[] } }[] | null) : null;
      const dup = Array.isArray(body) ? body.find((e) => e.errorCode === "DUPLICATES_DETECTED")?.duplicateResult?.matchResults?.[0]?.matchRecords?.[0]?.record?.Id : undefined;
      if (dup) return { id: dup, linked: true };
      throw err;
    }
  },

  async listStages(ctx) {
    const out: CrmStageOption[] = [];
    for (const v of (await describe(ctx, "Lead")).fields.find((f) => f.name === "Status")?.picklistValues ?? []) {
      if (v.active) out.push({ key: stageKey("lead", "Status", v.value), label: v.label, object: "lead", group: "Lead status" });
    }
    for (const v of (await describe(ctx, "Opportunity")).fields.find((f) => f.name === "StageName")?.picklistValues ?? []) {
      if (v.active) out.push({ key: stageKey("deal", "StageName", v.value), label: v.label, object: "deal", group: "Opportunity stage" });
    }
    return out;
  },

  async changesSince(ctx, since): Promise<CrmChanges> {
    const withId = await hasField(ctx, SALESFORCE_LEAD_ID_FIELD);
    const leads = await query<Record<string, string | boolean | null> & { Id: string; SystemModstamp: string }>(
      ctx,
      `SELECT Id, Email, Phone, Status, ConvertedContactId, ConvertedOpportunityId, SystemModstamp, CreatedDate, FirstName, LastName, Company, LeadSource${withId ? `, ${SALESFORCE_LEAD_ID_FIELD}` : ""} FROM Lead WHERE SystemModstamp >= ${soqlDate(since)} ORDER BY SystemModstamp ASC LIMIT ${LIMIT}`,
    );
    const valueField = safeField(ctx.valueField, "Amount");
    const opps = await query<Record<string, string | number | null> & { Id: string; SystemModstamp: string }>(
      ctx,
      `SELECT Id, StageName, ${valueField}, SystemModstamp FROM Opportunity WHERE SystemModstamp >= ${soqlDate(since)} ORDER BY SystemModstamp ASC LIMIT ${LIMIT}`,
    );
    const records: CrmRecord[] = [];
    let lastLead = since;
    let lastOpp = since;
    for (const l of leads.records) {
      const modifiedAt = new Date(l.SystemModstamp);
      lastLead = maxDate([modifiedAt], lastLead);
      records.push({
        object: "lead",
        externalId: l.Id,
        contactId: (l.ConvertedContactId as string | null) ?? null,
        dealId: (l.ConvertedOpportunityId as string | null) ?? null,
        stageKeys: l.Status ? [stageKey("lead", "Status", String(l.Status))] : [],
        value: null,
        modifiedAt,
        email: (l.Email as string | null) ?? null,
        phone: (l.Phone as string | null) ?? null,
        ourLeadId: withId ? ((l[SALESFORCE_LEAD_ID_FIELD] as string | null) ?? null) : null,
        createdAt: dateOrNull(l.CreatedDate),
        firstName: (l.FirstName as string | null) ?? null,
        lastName: (l.LastName as string | null) ?? null,
        company: (l.Company as string | null) ?? null,
        source: (l.LeadSource as string | null) ?? null,
      });
    }
    for (const o of opps.records) {
      const modifiedAt = new Date(o.SystemModstamp);
      lastOpp = maxDate([modifiedAt], lastOpp);
      records.push({ object: "deal", externalId: null, dealId: o.Id, stageKeys: o.StageName ? [stageKey("deal", "StageName", String(o.StageName))] : [], value: toNumber(o[valueField]), modifiedAt });
    }
    const leadsFull = leads.records.length >= LIMIT;
    const oppsFull = opps.records.length >= LIMIT;
    const cursor = leadsFull && oppsFull ? (lastLead < lastOpp ? lastLead : lastOpp) : leadsFull ? lastLead : oppsFull ? lastOpp : maxDate([lastLead, lastOpp], since);
    return { records, cursor };
  },

  writeTargets(link) {
    const opp = link.dealId ? { object: "deal" as const, id: link.dealId } : null;
    // Converted without an opportunity: the lead is read-only and the contact has no stage; only a note fits.
    const lead = link.contactId ? null : { object: "lead" as const, id: link.externalId };
    const target = opp ?? lead;
    return {
      status: target ? { ...target, fields: [target.object === "deal" ? "StageName" : "Status"] } : null,
      value: opp,
      owner: target,
      note: opp ?? lead ?? (link.contactId ? { object: "lead" as const, id: link.contactId } : null),
    };
  },

  async updateRecord(ctx, target, update) {
    const row: Record<string, unknown> = {};
    if (update.stageKey) {
      const [, field, ...rest] = update.stageKey.split(":");
      row[field!] = rest.join(":");
    }
    if (update.value !== undefined && target.object === "deal") row[safeField(ctx.valueField, "Amount")] = update.value;
    if (update.ownerId) row.OwnerId = update.ownerId;
    if (!Object.keys(row).length) return;
    await crmFetch(`${base(ctx)}/sobjects/${target.object === "deal" ? "Opportunity" : "Lead"}/${encodeURIComponent(target.id)}`, { label: LABEL, method: "PATCH", headers: auth(ctx), json: row });
  },

  async ownerIdFor(ctx, email) {
    const r = await query<{ Id: string }>(ctx, `SELECT Id FROM User WHERE Email = ${soqlString(email.trim())} AND IsActive = true LIMIT 1`);
    return r.records[0]?.Id ?? null;
  },

  async addNote(ctx, target, text) {
    // A completed Task: WhoId for a lead or contact (an id starting 00Q / 003), WhatId for an opportunity.
    const task: Record<string, unknown> = { Subject: "Note from Ashniva", Description: text.slice(0, 32_000), Status: "Completed", ActivityDate: new Date().toISOString().slice(0, 10) };
    if (target.object === "deal") task.WhatId = target.id;
    else task.WhoId = target.id;
    await crmFetch(`${base(ctx)}/sobjects/Task`, { label: LABEL, method: "POST", headers: auth(ctx), json: task });
  },

  async refresh(refreshToken) {
    const t = tokens(
      await crmFetch<TokenResponse>(`${salesforceLoginUrl()}/services/oauth2/token`, {
        label: LABEL,
        method: "POST",
        form: { grant_type: "refresh_token", client_id: salesforceClientId(), client_secret: clientSecret(), refresh_token: refreshToken },
      }),
    );
    return { accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: null, apiBase: t.apiBase };
  },
};
