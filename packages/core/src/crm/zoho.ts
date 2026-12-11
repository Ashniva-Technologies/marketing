/**
 * Zoho CRM (API v8): leads in, lead status and the converted deal's stage + amount back. Plain fetch.
 *
 * Docs (read 10 Dec 2026):
 *  - Authorization request: https://www.zoho.com/crm/developer/docs/api/v8/auth-request.html
 *    https://accounts.zoho.com/oauth/v2/auth (scope, client_id, response_type=code, access_type=offline, redirect_uri);
 *    the redirect carries `code`, `location` and `accounts-server` (the data center's accounts URL, used for tokens).
 *  - Refresh: https://www.zoho.com/crm/developer/docs/api/v8/refresh.html → access_token, expires_in, api_domain
 *  - Insert records: https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (POST /crm/v8/Leads {data}, Last_Name required)
 *  - Search: https://www.zoho.com/crm/developer/docs/api/v8/search-records.html (email= / phone= / criteria=, 204 when none)
 *  - Get records: https://www.zoho.com/crm/developer/docs/api/v8/get-records.html (fields required, If-Modified-Since,
 *    sort_by=Modified_Time, per_page ≤ 200, converted=both)
 *  - Field metadata: https://www.zoho.com/crm/developer/docs/api/v8/field-meta.html (pick_list_values)
 *  - Notifications (watch): https://www.zoho.com/crm/developer/docs/api/v8/notifications/enable.html — the `token` we set
 *    (≤ 50 chars) comes back in every callback; Zoho signs nothing else. Channels last at most a week.
 *  - Write-back (read 10 Dec 2026): update records PUT /crm/v8/{module}/{id} {data:[{…}]}
 *    (https://www.zoho.com/crm/developer/docs/api/v8/update-records.html); Owner is a lookup ({id}); users
 *    GET /crm/v8/users?type=ActiveUsers (no email filter, so paged and matched here;
 *    https://www.zoho.com/crm/developer/docs/api/v8/get-users.html); notes POST /crm/v8/{module}/{id}/Notes
 *    {data:[{Note_Title, Note_Content}]} (https://www.zoho.com/crm/developer/docs/api/v8/create-notes.html).
 * Header: Authorization: Zoho-oauthtoken <token>.
 */
import { stageKey, type CrmStageOption } from "@ashniva/shared";
import { CrmError, crmFetch, dateOrNull, maxDate, splitName, toNumber } from "./http";
import type { CrmAdapter, CrmChanges, CrmContext, CrmLeadPayload, CrmRecord, CrmTokens } from "./types";

const LABEL = "Zoho CRM";
const AUTHORIZE = "https://accounts.zoho.com/oauth/v2/auth";
const V = "crm/v8";
export const ZOHO_SCOPES = [
  "ZohoCRM.modules.leads.ALL",
  "ZohoCRM.modules.deals.READ",
  "ZohoCRM.modules.deals.UPDATE",
  "ZohoCRM.modules.notes.CREATE",
  "ZohoCRM.users.READ",
  "ZohoCRM.settings.fields.READ",
  "ZohoCRM.notifications.ALL",
  "ZohoCRM.org.READ",
  "ZohoSearch.securesearch.READ",
];
/** Our own field, used only when the Zoho admin created it (Leads → custom field "Ashniva Lead Id"). */
export const ZOHO_LEAD_ID_FIELD = "Ashniva_Lead_Id";
const PER_PAGE = 200;
const MAX_PAGES = 5;

export const zohoClientId = () => process.env.ZOHO_CLIENT_ID ?? "";
const clientSecret = () => process.env.ZOHO_CLIENT_SECRET ?? "";
export const zohoConfigured = () => Boolean(zohoClientId() && clientSecret());

/** Only Zoho's own data centers may receive our client secret or tokens. */
const ACCOUNTS_HOST = /^https:\/\/accounts\.zoho(cloud)?\.(com|eu|in|com\.au|jp|com\.cn|sa|ca|uk)$/;
const API_HOST = /^https:\/\/(www\.)?zohoapis(-sandbox)?\.(com|eu|in|com\.au|jp|com\.cn|sa|ca|uk)$|^https:\/\/(www\.)?zohoapis\.zohocloud\.ca$/;
export const isZohoAccountsServer = (url: string | null | undefined) => !!url && ACCOUNTS_HOST.test(url.replace(/\/$/, ""));
export const isZohoApiDomain = (url: string | null | undefined) => !!url && API_HOST.test(url.replace(/\/$/, ""));

export function zohoAuthorizeUrl(redirectUri: string, state: string) {
  const url = new URL(AUTHORIZE);
  url.searchParams.set("scope", ZOHO_SCOPES.join(","));
  url.searchParams.set("client_id", zohoClientId());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  return url.toString();
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; api_domain?: string; error?: string };

function tokens(t: TokenResponse | null): CrmTokens {
  // Zoho answers a bad code or refresh token with 200 and { error: "invalid_code" }.
  if (!t?.access_token) throw new CrmError("AUTH", `Zoho didn't return an access token${t?.error ? ` (${t.error})` : ""}.`);
  if (t.api_domain && !isZohoApiDomain(t.api_domain)) throw new CrmError("INVALID", "Zoho returned an unexpected API address.");
  return { accessToken: t.access_token, refreshToken: t.refresh_token ?? null, expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null, apiBase: t.api_domain ?? null };
}

export async function zohoExchangeCode(code: string, redirectUri: string, accountsServer: string) {
  if (!isZohoAccountsServer(accountsServer)) throw new CrmError("INVALID", "Zoho sent an unknown accounts server.");
  const t = tokens(
    await crmFetch<TokenResponse>(`${accountsServer.replace(/\/$/, "")}/oauth/v2/token`, {
      label: LABEL,
      method: "POST",
      form: { grant_type: "authorization_code", client_id: zohoClientId(), client_secret: clientSecret(), redirect_uri: redirectUri, code },
    }),
  );
  const apiBase = t.apiBase ?? "https://www.zohoapis.com";
  const org = await crmFetch<{ org: { id: string | number; company_name?: string }[] }>(`${apiBase}/${V}/org`, { label: LABEL, headers: { Authorization: `Zoho-oauthtoken ${t.accessToken}` } });
  const o = org?.org?.[0];
  if (!o?.id) throw new CrmError("INVALID", "Zoho didn't say which organization this is.");
  return { ...t, apiBase, authBase: accountsServer.replace(/\/$/, ""), accountId: String(o.id), accountName: o.company_name ?? `Zoho ${o.id}` };
}

const auth = (ctx: CrmContext) => ({ Authorization: `Zoho-oauthtoken ${ctx.accessToken}` });
const base = (ctx: CrmContext) => {
  if (!isZohoApiDomain(ctx.apiBase)) throw new CrmError("AUTH", "Reconnect Zoho CRM: its API address is missing.");
  return `${ctx.apiBase!.replace(/\/$/, "")}/${V}`;
};

type FieldMeta = { api_name: string; pick_list_values?: { display_value: string; actual_value: string }[] };
async function fields(ctx: CrmContext, module: "Leads" | "Deals") {
  const r = await crmFetch<{ fields: FieldMeta[] }>(`${base(ctx)}/settings/fields?module=${module}`, { label: LABEL, headers: auth(ctx) });
  return r?.fields ?? [];
}

/** Zoho search criteria values escape ( ) , and \ (search-records docs). */
const criteriaValue = (v: string) => v.replace(/[\\(),]/g, (m) => `\\${m}`);

type Row = Record<string, unknown> & { id: string; Modified_Time?: string };
const lookupId = (v: unknown) => (v && typeof v === "object" && "id" in v ? String((v as { id: unknown }).id) : null);

/** Per process: which modules have our custom field (checked once an hour). */
const leadIdField = new Map<string, { has: boolean; at: number }>();
async function hasLeadIdField(ctx: CrmContext) {
  const key = ctx.apiBase ?? "";
  const hit = leadIdField.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.has;
  const has = (await fields(ctx, "Leads")).some((f) => f.api_name === ZOHO_LEAD_ID_FIELD);
  leadIdField.set(`${key}`, { has, at: Date.now() });
  return has;
}
/** Forget cached field checks (tests, reconnects). */
export const resetZohoFieldCache = () => leadIdField.clear();

async function searchOne(ctx: CrmContext, query: string) {
  const r = await crmFetch<{ data?: Row[] }>(`${base(ctx)}/Leads/search?${query}&per_page=1`, { label: LABEL, headers: auth(ctx) });
  return r?.data?.[0]?.id ? String(r.data[0].id) : null;
}

async function getPages(ctx: CrmContext, module: "Leads" | "Deals", fieldList: string[], since: Date) {
  const rows: Row[] = [];
  let complete = true;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const q = new URLSearchParams({ fields: fieldList.join(","), sort_by: "Modified_Time", sort_order: "asc", per_page: String(PER_PAGE), page: String(page) });
    if (module === "Leads") q.set("converted", "both");
    const r = await crmFetch<{ data?: Row[]; info?: { more_records?: boolean } }>(`${base(ctx)}/${module}?${q}`, {
      label: LABEL,
      headers: { ...auth(ctx), "If-Modified-Since": since.toISOString().replace(/\.\d{3}Z$/, "+00:00") },
    });
    rows.push(...(r?.data ?? []));
    if (!r?.info?.more_records) break;
    if (page === MAX_PAGES) complete = false;
  }
  return { rows, complete };
}

type WriteResult = { data?: { code: string; status?: string; message?: string }[] };
/** Zoho answers a per-record failure with 200 / 202 / 207 and the reason inside data[0]. */
function checkWrite(r: WriteResult | null, what: string) {
  const result = r?.data?.[0];
  if (result && result.code !== "SUCCESS") throw new CrmError(result.code === "INVALID_DATA" || result.code === "MANDATORY_NOT_FOUND" ? "INVALID" : result.code === "NO_PERMISSION" ? "PERMISSION" : "INVALID", `Zoho CRM ${what}: ${result.message ?? result.code}`);
}
const zohoWriteBody = (err: unknown) => {
  if (err instanceof CrmError && err.body && typeof err.body === "object" && "data" in err.body) return err.body as WriteResult;
  throw err;
};

/** Per process: Zoho user id by email (an hour). */
const usersCache = new Map<string, { at: number; byEmail: Map<string, string> }>();
export const resetZohoUsersCache = () => usersCache.clear();

export const zoho: CrmAdapter = {
  provider: "ZOHO",

  async findExisting(ctx, lead) {
    if (await hasLeadIdField(ctx)) {
      const hit = await searchOne(ctx, `criteria=${encodeURIComponent(`(${ZOHO_LEAD_ID_FIELD}:equals:${criteriaValue(lead.leadId)})`)}`);
      if (hit) return hit;
    }
    if (lead.email) {
      const hit = await searchOne(ctx, `email=${encodeURIComponent(lead.email.trim())}`);
      if (hit) return hit;
    }
    if (lead.phone) return searchOne(ctx, `phone=${encodeURIComponent(lead.phone.trim())}`);
    return null;
  },

  async createLead(ctx, lead: CrmLeadPayload) {
    const meta = await fields(ctx, "Leads");
    const has = new Set(meta.map((f) => f.api_name));
    const sources = meta.find((f) => f.api_name === "Lead_Source")?.pick_list_values ?? [];
    const { first, last } = splitName(lead.name, lead.email);
    const row: Record<string, unknown> = { Last_Name: (lead.lastName ?? last).slice(0, 80) };
    if (lead.firstName ?? first) row.First_Name = (lead.firstName ?? first)!.slice(0, 40);
    if (lead.email) row.Email = lead.email.trim();
    if (lead.phone) row.Phone = lead.phone.trim();
    if (lead.company && has.has("Company")) row.Company = lead.company.slice(0, 200);
    if (has.has("Description")) row.Description = lead.summary.slice(0, 32_000);
    if (has.has(ZOHO_LEAD_ID_FIELD)) row[ZOHO_LEAD_ID_FIELD] = lead.leadId;
    // Lead_Source is a picklist: set it only to a value the org already has.
    const want = [lead.platform === "META" ? "Facebook" : lead.platform === "GOOGLE" ? "Google AdWords" : null, lead.source].filter(Boolean) as string[];
    const pick = sources.find((v) => want.some((w) => v.actual_value.toLowerCase() === w.toLowerCase() || v.display_value.toLowerCase() === w.toLowerCase()));
    if (pick) row.Lead_Source = pick.actual_value;
    const r = await crmFetch<{ data: { code: string; status: string; message?: string; details?: { id?: string; duplicate_record?: { id?: string } } }[] }>(`${base(ctx)}/Leads`, {
      label: LABEL,
      method: "POST",
      headers: auth(ctx),
      json: { data: [row], trigger: ["workflow"] },
      emptyOn: [],
    }).catch((err: unknown) => {
      // Partial failures come back as 207 or 400 with the per-record result in the body.
      if (err instanceof CrmError && err.body && typeof err.body === "object" && "data" in err.body) return err.body as { data: { code: string; status: string; message?: string; details?: { id?: string; duplicate_record?: { id?: string } } }[] };
      throw err;
    });
    const result = r?.data?.[0];
    if (result?.code === "SUCCESS" && result.details?.id) return { id: String(result.details.id), linked: false };
    const dup = result?.details?.duplicate_record?.id ?? (result?.code === "DUPLICATE_DATA" ? result.details?.id : undefined);
    if (dup) return { id: String(dup), linked: true };
    throw new CrmError("INVALID", `Zoho CRM: ${result?.message ?? result?.code ?? "the lead was not created"}`);
  },

  async listStages(ctx) {
    const out: CrmStageOption[] = [];
    for (const f of await fields(ctx, "Leads")) {
      if (f.api_name !== "Lead_Status") continue;
      for (const v of f.pick_list_values ?? []) if (v.actual_value && v.actual_value !== "-None-") out.push({ key: stageKey("lead", "Lead_Status", v.actual_value), label: v.display_value, object: "lead", group: "Lead status" });
    }
    for (const f of await fields(ctx, "Deals")) {
      if (f.api_name !== "Stage") continue;
      for (const v of f.pick_list_values ?? []) if (v.actual_value && v.actual_value !== "-None-") out.push({ key: stageKey("deal", "Stage", v.actual_value), label: v.display_value, object: "deal", group: "Deal stage" });
    }
    return out;
  },

  async changesSince(ctx, since): Promise<CrmChanges> {
    const withId = await hasLeadIdField(ctx);
    const leadFields = ["Email", "Phone", "Lead_Status", "Modified_Time", "Converted__s", "Converted_Contact", "Created_Time", "First_Name", "Last_Name", "Company", "Lead_Source", ...(withId ? [ZOHO_LEAD_ID_FIELD] : [])];
    const valueField = ctx.valueField || "Amount";
    const leads = await getPages(ctx, "Leads", leadFields, since);
    const deals = await getPages(ctx, "Deals", ["Stage", valueField, "Contact_Name", "Modified_Time"], since);
    const records: CrmRecord[] = [];
    let lastLead = since;
    let lastDeal = since;
    for (const r of leads.rows) {
      const modifiedAt = r.Modified_Time ? new Date(r.Modified_Time) : since;
      lastLead = maxDate([modifiedAt], lastLead);
      records.push({
        object: "lead",
        externalId: String(r.id),
        contactId: lookupId(r.Converted_Contact),
        stageKeys: r.Lead_Status ? [stageKey("lead", "Lead_Status", String(r.Lead_Status))] : [],
        value: null,
        modifiedAt,
        email: (r.Email as string | null) ?? null,
        phone: (r.Phone as string | null) ?? null,
        ourLeadId: withId ? ((r[ZOHO_LEAD_ID_FIELD] as string | null) ?? null) : null,
        createdAt: dateOrNull(r.Created_Time),
        firstName: (r.First_Name as string | null) ?? null,
        lastName: (r.Last_Name as string | null) ?? null,
        company: (r.Company as string | null) ?? null,
        source: (r.Lead_Source as string | null) ?? null,
      });
    }
    for (const d of deals.rows) {
      const modifiedAt = d.Modified_Time ? new Date(d.Modified_Time) : since;
      lastDeal = maxDate([modifiedAt], lastDeal);
      const contactId = lookupId(d.Contact_Name);
      if (!contactId) continue;
      records.push({ object: "deal", externalId: null, contactId, dealId: String(d.id), stageKeys: d.Stage ? [stageKey("deal", "Stage", String(d.Stage))] : [], value: toNumber(d[valueField]), modifiedAt });
    }
    const cursor = !leads.complete && !deals.complete ? (lastLead < lastDeal ? lastLead : lastDeal) : !leads.complete ? lastLead : !deals.complete ? lastDeal : maxDate([lastLead, lastDeal], since);
    return { records, cursor };
  },

  writeTargets(link) {
    // A converted lead lives on as its deal: stage, value, owner and notes go there.
    const target = link.dealId ? { object: "deal" as const, id: link.dealId } : { object: "lead" as const, id: link.externalId };
    return { status: { ...target, fields: [target.object === "deal" ? "Stage" : "Lead_Status"] }, value: link.dealId ? target : null, owner: target, note: target };
  },

  async updateRecord(ctx, target, update) {
    const row: Record<string, unknown> = { id: target.id };
    if (update.stageKey) {
      const [, field, ...rest] = update.stageKey.split(":");
      row[field!] = rest.join(":");
    }
    if (update.value !== undefined && target.object === "deal") row[ctx.valueField || "Amount"] = update.value;
    if (update.ownerId) row.Owner = { id: update.ownerId };
    if (Object.keys(row).length === 1) return;
    const module = target.object === "deal" ? "Deals" : "Leads";
    const r = await crmFetch<WriteResult>(`${base(ctx)}/${module}/${encodeURIComponent(target.id)}`, { label: LABEL, method: "PUT", headers: auth(ctx), json: { data: [row], trigger: ["workflow"] } }).catch(zohoWriteBody);
    checkWrite(r, "update");
  },

  async ownerIdFor(ctx, email) {
    const key = ctx.apiBase ?? "";
    let hit = usersCache.get(key);
    if (!hit || Date.now() - hit.at > 3600_000) {
      const byEmail = new Map<string, string>();
      for (let page = 1; page <= MAX_PAGES; page++) {
        const r = await crmFetch<{ users?: { id: string | number; email?: string }[]; info?: { more_records?: boolean } }>(`${base(ctx)}/users?type=ActiveUsers&per_page=200&page=${page}`, { label: LABEL, headers: auth(ctx) });
        for (const u of r?.users ?? []) if (u.email) byEmail.set(u.email.trim().toLowerCase(), String(u.id));
        if (!r?.info?.more_records) break;
      }
      hit = { at: Date.now(), byEmail };
      usersCache.set(key, hit);
    }
    return hit.byEmail.get(email.trim().toLowerCase()) ?? null;
  },

  async addNote(ctx, target, text) {
    const module = target.object === "deal" ? "Deals" : "Leads";
    const r = await crmFetch<WriteResult>(`${base(ctx)}/${module}/${encodeURIComponent(target.id)}/Notes`, {
      label: LABEL,
      method: "POST",
      headers: auth(ctx),
      json: { data: [{ Note_Title: "Note from Ashniva", Note_Content: text.slice(0, 30_000) }] },
    }).catch(zohoWriteBody);
    checkWrite(r, "note");
  },

  async refresh(refreshToken, authBase) {
    if (!isZohoAccountsServer(authBase)) throw new CrmError("AUTH", "Reconnect Zoho CRM: its sign-in server is unknown.");
    return tokens(
      await crmFetch<TokenResponse>(`${authBase!.replace(/\/$/, "")}/oauth/v2/token`, {
        label: LABEL,
        method: "POST",
        form: { grant_type: "refresh_token", client_id: zohoClientId(), client_secret: clientSecret(), refresh_token: refreshToken },
      }),
    );
  },
};


/** Turns on (or renews) Zoho's change notifications for Leads and Deals; they last at most a week. */
export async function zohoWatch(ctx: CrmContext, input: { channelId: string; token: string; notifyUrl: string; expiresAt: Date; renew: boolean }) {
  const body = {
    watch: [
      {
        channel_id: Number(input.channelId),
        events: ["Leads.all", "Deals.all"],
        channel_expiry: input.expiresAt.toISOString().replace(/\.\d{3}Z$/, "+00:00"),
        token: input.token,
        notify_url: input.notifyUrl,
      },
    ],
  };
  const r = await crmFetch<{ watch: { code: string; message?: string }[] }>(`${base(ctx)}/actions/watch`, { label: LABEL, method: input.renew ? "PATCH" : "POST", headers: auth(ctx), json: body });
  const res = r?.watch?.[0];
  if (res && res.code !== "SUCCESS") throw new CrmError("INVALID", `Zoho CRM notifications: ${res.message ?? res.code}`);
}
