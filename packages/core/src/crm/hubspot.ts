/**
 * HubSpot: contacts in, lifecycle stage / lead status and deal stage + amount back. Plain fetch.
 *
 * Docs (read 10 Dec 2026):
 *  - OAuth tokens: v1 (/oauth/v1/token, /oauth/v1/access-tokens/{token}) is deprecated ("On February 16, 2027,
 *    HubSpot will deprecate v1 of the OAuth API", https://developers.hubspot.com/docs/api/oauth/tokens). Current
 *    endpoints, per the migration guide (read 10 Dec 2026):
 *    https://developers.hubspot.com/docs/api-reference/legacy/authentication/oauth-tokens/v1/migration-guide
 *    POST https://api.hubapi.com/oauth/2026-03/token, form-encoded body only (grant_type=authorization_code: code,
 *    redirect_uri, client_id, client_secret; grant_type=refresh_token: refresh_token, client_id, client_secret), "an
 *    identical response" to v1 (access_token, refresh_token, expires_in). The portal comes from
 *    POST https://api.hubapi.com/oauth/2026-03/token/introspect (form: client_id, client_secret, token,
 *    token_type_hint=access_token) → active, hub_id, hub_domain, user (fields as in
 *    https://developers.hubspot.com/docs/api-reference/auth-oauth-v3/guide); a hub_id in the token response is used as is.
 *  - Write-back (read 10 Dec 2026): PATCH /crm/v3/objects/contacts/{id} and /crm/v3/objects/deals/{id} {properties}
 *    (https://developers.hubspot.com/docs/api-reference/crm-contacts-v3/guide, …/crm-deals-v3/guide; lifecycle stage only
 *    moves forward, so hs_lead_status is preferred); owners GET /crm/v3/owners?email= → results[].id, set as
 *    hubspot_owner_id (https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owners.md); notes
 *    POST /crm/v3/objects/notes {hs_timestamp, hs_note_body} associated with type 202 (note → contact) / 214 (note → deal)
 *    (https://developers.hubspot.com/docs/api-reference/crm-notes-v3/guide,
 *    https://developers.hubspot.com/docs/guides/api/crm/associations/associations-v4).
 *  - Contacts: https://developers.hubspot.com/docs/api/crm/contacts (POST /crm/v3/objects/contacts {properties})
 *  - Search: https://developers.hubspot.com/docs/api/crm/search (filterGroups ORed, filters ANDed, limit ≤ 200,
 *    10,000 results per query, 5 requests/second; contacts use `lastmodifieddate`, deals `hs_lastmodifieddate`)
 *  - Properties: https://developers.hubspot.com/docs/api/crm/properties (POST /crm/v3/properties/contacts)
 *  - Pipelines: https://developers.hubspot.com/docs/api/crm/pipelines (GET /crm/v3/pipelines/deals, stages inside)
 *  - Associations: https://developers.hubspot.com/docs/api/crm/associations (deal → contact, batch read)
 *  - Webhook signatures (v3): https://developers.hubspot.com/docs/api/webhooks/validating-requests
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { stageKey, type CrmStageOption } from "@ashniva/shared";
import { CrmError, crmFetch, dateOrNull, maxDate, splitName, toNumber } from "./http";
import type { CrmAdapter, CrmChanges, CrmContext, CrmLeadPayload, CrmRecord, CrmTokens } from "./types";

const API = "https://api.hubapi.com";
const AUTHORIZE = "https://app.hubspot.com/oauth/authorize";
const LABEL = "HubSpot";
/**
 * Contacts read/write to push leads, read stages and write changes back; deals read/write for stage and amount; owners
 * read to set the contact owner; contact schemas for our custom properties. Connections made before write-back lack
 * deals.write and owners.read: those writes fail with a "reconnect" message until someone signs in again.
 */
export const HUBSPOT_SCOPES = ["crm.objects.contacts.read", "crm.objects.contacts.write", "crm.objects.deals.read", "crm.objects.deals.write", "crm.objects.owners.read", "crm.schemas.contacts.read", "crm.schemas.contacts.write"];
/** OAuth token endpoints (the dated replacement of the deprecated v1). */
export const HUBSPOT_TOKEN_URL = `${API}/oauth/2026-03/token`;
export const HUBSPOT_INTROSPECT_URL = `${API}/oauth/2026-03/token/introspect`;
const PAGE = 100;
const MAX_PAGES = 10;

export const hubspotClientId = () => process.env.HUBSPOT_CLIENT_ID ?? "";
const clientSecret = () => process.env.HUBSPOT_CLIENT_SECRET ?? "";
export const hubspotConfigured = () => Boolean(hubspotClientId() && clientSecret());

/** Our own contact properties, created on connect (group "contactinformation"). */
export const HUBSPOT_PROPERTIES: { name: string; label: string }[] = [
  { name: "ashniva_lead_id", label: "Ashniva lead ID" },
  { name: "ashniva_source", label: "Ashniva source" },
  { name: "ashniva_campaign", label: "Ashniva campaign" },
  { name: "ashniva_utm_source", label: "UTM source (Ashniva)" },
  { name: "ashniva_utm_medium", label: "UTM medium (Ashniva)" },
  { name: "ashniva_utm_campaign", label: "UTM campaign (Ashniva)" },
  { name: "ashniva_gclid", label: "Google click ID (Ashniva)" },
  { name: "ashniva_fbclid", label: "Meta click ID (Ashniva)" },
];

export function hubspotAuthorizeUrl(redirectUri: string, state: string) {
  const url = new URL(AUTHORIZE);
  url.searchParams.set("client_id", hubspotClientId());
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", HUBSPOT_SCOPES.join(" "));
  url.searchParams.set("state", state);
  return url.toString();
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in?: number; hub_id?: number };
const tokens = (t: TokenResponse): CrmTokens => ({ accessToken: t.access_token, refreshToken: t.refresh_token ?? null, expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null });

export async function hubspotExchangeCode(code: string, redirectUri: string) {
  const t = await crmFetch<TokenResponse>(HUBSPOT_TOKEN_URL, {
    label: LABEL,
    method: "POST",
    form: { grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: hubspotClientId(), client_secret: clientSecret() },
  });
  if (!t?.access_token) throw new CrmError("AUTH", "HubSpot didn't return an access token.");
  // Introspection names the portal (hub_id) and its domain, for the account label.
  const info = await crmFetch<{ active?: boolean; hub_id?: number; hub_domain?: string; user?: string }>(HUBSPOT_INTROSPECT_URL, {
    label: LABEL,
    method: "POST",
    form: { client_id: hubspotClientId(), client_secret: clientSecret(), token: t.access_token, token_type_hint: "access_token" },
  }).catch((err: unknown) => {
    if (t.hub_id) return null;
    throw err;
  });
  if (info && info.active === false) throw new CrmError("AUTH", "HubSpot says the new access token isn't active.");
  const hubId = info?.hub_id ?? t.hub_id;
  if (!hubId) throw new CrmError("INVALID", "HubSpot didn't say which account this is.");
  return { ...tokens(t), accountId: String(hubId), accountName: info?.hub_domain ?? info?.user ?? `HubSpot ${hubId}` };
}

/**
 * v3 signature: base64 HMAC-SHA256 (client secret) of method + full URI + raw body + timestamp; requests older than
 * 5 minutes are rejected. HubSpot URL-decodes a few characters in the URI before signing; the same is done here.
 */
export function verifyHubspotSignature(input: { method: string; uri: string; rawBody: string; timestamp: string | undefined; signature: string | undefined }, secret = clientSecret(), now = Date.now()) {
  if (!secret || !input.signature || !input.timestamp) return false;
  const ts = Number(input.timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 5 * 60_000) return false;
  const uri = input.uri.replace(/%3A|%2F|%3F|%40|%21|%24|%27|%28|%29|%2A|%2C|%3B/gi, (m) => decodeURIComponent(m));
  const expected = createHmac("sha256", secret).update(`${input.method.toUpperCase()}${uri}${input.rawBody}${input.timestamp}`).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(input.signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

const auth = (ctx: CrmContext) => ({ Authorization: `Bearer ${ctx.accessToken}` });

/** Creates our contact properties that don't exist yet. Missing schema permission only loses those fields. */
export async function ensureHubspotProperties(ctx: CrmContext) {
  const existing = await crmFetch<{ results: { name: string }[] }>(`${API}/crm/v3/properties/contacts`, { label: LABEL, headers: auth(ctx) });
  const have = new Set((existing?.results ?? []).map((p) => p.name));
  for (const p of HUBSPOT_PROPERTIES.filter((x) => !have.has(x.name))) {
    try {
      await crmFetch(`${API}/crm/v3/properties/contacts`, {
        label: LABEL,
        method: "POST",
        headers: auth(ctx),
        json: { groupName: "contactinformation", name: p.name, label: p.label, type: "string", fieldType: "text" },
      });
    } catch (err) {
      if (err instanceof CrmError && err.kind === "CONFLICT") continue;
      throw err;
    }
  }
  return HUBSPOT_PROPERTIES.map((p) => p.name);
}

type SearchResult = { results: { id: string; properties: Record<string, string | null> }[]; paging?: { next?: { after: string } } };

async function search(ctx: CrmContext, object: "contacts" | "deals", body: unknown) {
  return crmFetch<SearchResult>(`${API}/crm/v3/objects/${object}/search`, { label: LABEL, method: "POST", headers: auth(ctx), json: body });
}

const set = (props: Record<string, string | null>, k: string, v: string | null | undefined) => {
  if (v) props[k] = v.slice(0, 500);
};

export const hubspot: CrmAdapter = {
  provider: "HUBSPOT",

  async findExisting(ctx, lead) {
    const groups = [{ filters: [{ propertyName: "ashniva_lead_id", operator: "EQ", value: lead.leadId }] }];
    if (lead.email) groups.push({ filters: [{ propertyName: "email", operator: "EQ", value: lead.email.trim().toLowerCase() }] });
    if (lead.phone) groups.push({ filters: [{ propertyName: "phone", operator: "EQ", value: lead.phone.trim() }] });
    try {
      const r = await search(ctx, "contacts", { filterGroups: groups, properties: ["email"], limit: 1 });
      return r?.results[0]?.id ?? null;
    } catch (err) {
      // Before our property exists HubSpot rejects a filter on it; search by email and phone only.
      if (err instanceof CrmError && err.kind === "INVALID") {
        const r = groups.length > 1 ? await search(ctx, "contacts", { filterGroups: groups.slice(1), properties: ["email"], limit: 1 }) : null;
        return r?.results[0]?.id ?? null;
      }
      throw err;
    }
  },

  async createLead(ctx, lead: CrmLeadPayload) {
    const { first, last } = splitName(lead.name, lead.email);
    const properties: Record<string, string | null> = {};
    set(properties, "email", lead.email?.trim().toLowerCase());
    set(properties, "firstname", lead.firstName ?? first);
    set(properties, "lastname", lead.lastName ?? last);
    set(properties, "phone", lead.phone);
    set(properties, "company", lead.company);
    set(properties, "ashniva_lead_id", lead.leadId);
    set(properties, "ashniva_source", lead.source);
    set(properties, "ashniva_campaign", lead.campaign);
    set(properties, "ashniva_utm_source", lead.utm.source);
    set(properties, "ashniva_utm_medium", lead.utm.medium);
    set(properties, "ashniva_utm_campaign", lead.utm.campaign);
    set(properties, "ashniva_gclid", lead.gclid);
    set(properties, "ashniva_fbclid", lead.fbclid);
    try {
      const r = await crmFetch<{ id: string }>(`${API}/crm/v3/objects/contacts`, { label: LABEL, method: "POST", headers: auth(ctx), json: { properties } });
      if (!r?.id) throw new CrmError("INVALID", "HubSpot didn't return the new contact's id.");
      return { id: r.id, linked: false };
    } catch (err) {
      // "Contact already exists. Existing ID: 123"
      const existing = err instanceof CrmError && err.kind === "CONFLICT" ? /Existing ID:\s*(\d+)/i.exec(err.message)?.[1] : undefined;
      if (existing) return { id: existing, linked: true };
      throw err;
    }
  },

  async listStages(ctx) {
    const out: CrmStageOption[] = [];
    for (const [field, group] of [["lifecyclestage", "Lifecycle stage"], ["hs_lead_status", "Lead status"]] as const) {
      const p = await crmFetch<{ options?: { label: string; value: string; hidden?: boolean }[] }>(`${API}/crm/v3/properties/contacts/${field}`, { label: LABEL, headers: auth(ctx), emptyOn: [404] });
      for (const o of p?.options ?? []) if (!o.hidden) out.push({ key: stageKey("lead", field, o.value), label: o.label, object: "lead", group });
    }
    const pipelines = await crmFetch<{ results: { id: string; label: string; stages: { id: string; label: string }[] }[] }>(`${API}/crm/v3/pipelines/deals`, { label: LABEL, headers: auth(ctx) });
    for (const p of pipelines?.results ?? []) for (const s of p.stages ?? []) out.push({ key: stageKey("deal", "dealstage", s.id), label: s.label, object: "deal", group: `Deals · ${p.label}` });
    return out;
  },

  async changesSince(ctx, since): Promise<CrmChanges> {
    const records: CrmRecord[] = [];
    const ms = String(since.getTime());
    let contactsDone = true;
    let dealsDone = true;
    let lastContact = since;
    let lastDeal = since;

    let after: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await search(ctx, "contacts", {
        filterGroups: [{ filters: [{ propertyName: "lastmodifieddate", operator: "GTE", value: ms }] }],
        sorts: [{ propertyName: "lastmodifieddate", direction: "ASCENDING" }],
        properties: ["email", "phone", "lifecyclestage", "hs_lead_status", "ashniva_lead_id", "lastmodifieddate", "createdate", "firstname", "lastname", "company", "hs_analytics_source"],
        limit: PAGE,
        ...(after ? { after } : {}),
      });
      for (const c of r?.results ?? []) {
        const p = c.properties;
        const modifiedAt = p.lastmodifieddate ? new Date(p.lastmodifieddate) : since;
        lastContact = maxDate([modifiedAt], lastContact);
        records.push({
          object: "lead",
          externalId: c.id,
          stageKeys: [p.hs_lead_status ? stageKey("lead", "hs_lead_status", p.hs_lead_status) : null, p.lifecyclestage ? stageKey("lead", "lifecyclestage", p.lifecyclestage) : null].filter((x): x is string => !!x),
          value: null,
          modifiedAt,
          email: p.email,
          phone: p.phone,
          ourLeadId: p.ashniva_lead_id,
          createdAt: dateOrNull(p.createdate),
          firstName: p.firstname ?? null,
          lastName: p.lastname ?? null,
          company: p.company ?? null,
          source: p.hs_analytics_source ?? null,
        });
      }
      after = r?.paging?.next?.after;
      if (!after) break;
      if (page === MAX_PAGES - 1) contactsDone = false;
    }

    const valueField = ctx.valueField || "amount";
    const deals: { id: string; stage: string | null; value: number | null; modifiedAt: Date }[] = [];
    after = undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await search(ctx, "deals", {
        filterGroups: [{ filters: [{ propertyName: "hs_lastmodifieddate", operator: "GTE", value: ms }] }],
        sorts: [{ propertyName: "hs_lastmodifieddate", direction: "ASCENDING" }],
        properties: ["dealstage", valueField, "hs_lastmodifieddate"],
        limit: PAGE,
        ...(after ? { after } : {}),
      });
      for (const d of r?.results ?? []) {
        const modifiedAt = d.properties.hs_lastmodifieddate ? new Date(d.properties.hs_lastmodifieddate) : since;
        lastDeal = maxDate([modifiedAt], lastDeal);
        deals.push({ id: d.id, stage: d.properties.dealstage ?? null, value: toNumber(d.properties[valueField]), modifiedAt });
      }
      after = r?.paging?.next?.after;
      if (!after) break;
      if (page === MAX_PAGES - 1) dealsDone = false;
    }
    if (deals.length) {
      // Which contacts each deal belongs to (association type deal → contact).
      const assoc = await crmFetch<{ results: { from: { id: string }; to: { toObjectId: string | number }[] }[] }>(`${API}/crm/v4/associations/deals/contacts/batch/read`, {
        label: LABEL,
        method: "POST",
        headers: auth(ctx),
        json: { inputs: deals.map((d) => ({ id: d.id })) },
      });
      const contactsOf = new Map((assoc?.results ?? []).map((a) => [String(a.from.id), a.to.map((t) => String(t.toObjectId))]));
      for (const d of deals) {
        for (const contactId of contactsOf.get(d.id) ?? []) {
          records.push({ object: "deal", externalId: contactId, dealId: d.id, stageKeys: d.stage ? [stageKey("deal", "dealstage", d.stage)] : [], value: d.value, modifiedAt: d.modifiedAt });
        }
      }
    }
    // A truncated list resumes from where it stopped; otherwise from the newest change seen.
    const cursor = !contactsDone && !dealsDone ? (lastContact < lastDeal ? lastContact : lastDeal) : !contactsDone ? lastContact : !dealsDone ? lastDeal : maxDate([lastContact, lastDeal], since);
    return { records, cursor };
  },

  writeTargets(link) {
    const contact = { object: "lead" as const, id: link.externalId };
    const deal = link.dealId ? { object: "deal" as const, id: link.dealId } : null;
    // Deal stages belong to one pipeline each, so a status goes to the contact (lead status, else lifecycle stage).
    return { status: { ...contact, fields: ["hs_lead_status", "lifecyclestage"] }, value: deal, owner: contact, note: contact };
  },

  async updateRecord(ctx, target, update) {
    const properties: Record<string, string> = {};
    if (update.stageKey) {
      const [, field, ...rest] = update.stageKey.split(":");
      properties[field!] = rest.join(":");
    }
    if (update.value !== undefined) properties[ctx.valueField || "amount"] = update.value == null ? "" : String(update.value);
    if (update.ownerId) properties.hubspot_owner_id = update.ownerId;
    if (!Object.keys(properties).length) return;
    await crmFetch(`${API}/crm/v3/objects/${target.object === "deal" ? "deals" : "contacts"}/${encodeURIComponent(target.id)}`, { label: LABEL, method: "PATCH", headers: auth(ctx), json: { properties } });
  },

  async ownerIdFor(ctx, email) {
    const r = await crmFetch<{ results?: { id: string; email?: string }[] }>(`${API}/crm/v3/owners?${new URLSearchParams({ email: email.trim().toLowerCase(), limit: "1" })}`, { label: LABEL, headers: auth(ctx) });
    // The owner's `id` (not `userId`) is what hubspot_owner_id takes.
    return r?.results?.[0]?.id ? String(r.results[0].id) : null;
  },

  async addNote(ctx, target, text) {
    await crmFetch(`${API}/crm/v3/objects/notes`, {
      label: LABEL,
      method: "POST",
      headers: auth(ctx),
      json: {
        properties: { hs_timestamp: new Date().toISOString(), hs_note_body: text.slice(0, 65_000) },
        associations: [{ to: { id: target.id }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: target.object === "deal" ? 214 : 202 }] }],
      },
    });
  },

  async refresh(refreshToken) {
    const t = await crmFetch<TokenResponse>(HUBSPOT_TOKEN_URL, {
      label: LABEL,
      method: "POST",
      form: { grant_type: "refresh_token", refresh_token: refreshToken, client_id: hubspotClientId(), client_secret: clientSecret() },
    });
    if (!t?.access_token) throw new CrmError("AUTH", "HubSpot didn't return an access token.");
    return tokens(t);
  },
};
