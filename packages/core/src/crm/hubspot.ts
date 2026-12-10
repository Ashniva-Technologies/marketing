/**
 * HubSpot: contacts in, lifecycle stage / lead status and deal stage + amount back. Plain fetch.
 *
 * Docs (read 10 Dec 2026):
 *  - OAuth tokens (v1, deprecated 16 Feb 2027 per HubSpot; migration guide linked there):
 *    https://developers.hubspot.com/docs/api/oauth/tokens
 *    POST https://api.hubapi.com/oauth/v1/token (form: grant_type, code | refresh_token, redirect_uri, client_id,
 *    client_secret) → access_token, refresh_token, expires_in. GET /oauth/v1/access-tokens/{token} → hub_id, hub_domain, user.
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
import { CrmError, crmFetch, maxDate, splitName, toNumber } from "./http";
import type { CrmAdapter, CrmChanges, CrmContext, CrmLeadPayload, CrmRecord, CrmTokens } from "./types";

const API = "https://api.hubapi.com";
const AUTHORIZE = "https://app.hubspot.com/oauth/authorize";
const LABEL = "HubSpot";
/** Contacts read/write to push leads and read stages, deals read for stage and amount, contact schemas for our custom properties. */
export const HUBSPOT_SCOPES = ["crm.objects.contacts.read", "crm.objects.contacts.write", "crm.objects.deals.read", "crm.schemas.contacts.read", "crm.schemas.contacts.write"];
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

type TokenResponse = { access_token: string; refresh_token?: string; expires_in?: number };
const tokens = (t: TokenResponse): CrmTokens => ({ accessToken: t.access_token, refreshToken: t.refresh_token ?? null, expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null });

export async function hubspotExchangeCode(code: string, redirectUri: string) {
  const t = await crmFetch<TokenResponse>(`${API}/oauth/v1/token`, {
    label: LABEL,
    method: "POST",
    form: { grant_type: "authorization_code", client_id: hubspotClientId(), client_secret: clientSecret(), redirect_uri: redirectUri, code },
  });
  if (!t?.access_token) throw new CrmError("AUTH", "HubSpot didn't return an access token.");
  const info = await crmFetch<{ hub_id: number; hub_domain?: string; user?: string }>(`${API}/oauth/v1/access-tokens/${encodeURIComponent(t.access_token)}`, { label: LABEL });
  if (!info?.hub_id) throw new CrmError("INVALID", "HubSpot didn't say which account this is.");
  return { ...tokens(t), accountId: String(info.hub_id), accountName: info.hub_domain ?? info.user ?? `HubSpot ${info.hub_id}` };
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
        properties: ["email", "phone", "lifecyclestage", "hs_lead_status", "ashniva_lead_id", "lastmodifieddate"],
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

  async refresh(refreshToken) {
    const t = await crmFetch<TokenResponse>(`${API}/oauth/v1/token`, {
      label: LABEL,
      method: "POST",
      form: { grant_type: "refresh_token", client_id: hubspotClientId(), client_secret: clientSecret(), refresh_token: refreshToken },
    });
    if (!t?.access_token) throw new CrmError("AUTH", "HubSpot didn't return an access token.");
    return tokens(t);
  },
};
