/**
 * Two-way CRM sync: connecting (LeadSquared keys, HubSpot sign-in), pushing new leads with dedupe, pulling stage and
 * value changes through the same path as a manual change (so conversions go out), latest-change-wins conflicts,
 * pausing after repeated failures, and webhook checks. No CRM is ever called: fetch is mocked.
 */
import { createHmac } from "node:crypto";
import { CRM_PAUSE_AFTER, CRM_WRITE_MAX_TRIES, listCrmStages, pullCrmChanges, pushLeadsToCrm, resetLeadSquaredCache, runCrmSync } from "@ashniva/core";
import { DEFAULT_CONVERSION_MAPPINGS } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser, type OrgOptions } from "../helpers/factories";

interface Call {
  method: string;
  url: string;
  body: string;
  headers: Record<string, string>;
}

const HOST = "api-in21.leadsquared.com";
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A fake LeadSquared and HubSpot: routes by URL, records every call. */
function mockCrm(opts: { existing?: Record<string, string>; modified?: () => { Attribute: string; Value: string | null }[][]; fail?: (c: Call) => { status: number; body: unknown } | null } = {}) {
  const calls: Call[] = [];
  let created = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? init.body : init?.body instanceof URLSearchParams ? init.body.toString() : "";
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const call = { method, url, body, headers };
    calls.push(call);
    const failed = opts.fail?.(call);
    if (failed) return reply(failed.status, failed.body);
    // LeadSquared
    if (url.includes("/LeadsMetaData.Get")) {
      return reply(200, [
        { SchemaName: "EmailAddress", DisplayName: "Email" },
        { SchemaName: "FirstName" },
        { SchemaName: "LastName" },
        { SchemaName: "Phone" },
        { SchemaName: "Source" },
        { SchemaName: "SourceCampaign" },
        { SchemaName: "mx_Ashniva_Lead_Id" },
        { SchemaName: "mx_Deal_Value" },
        { SchemaName: "ProspectStage", Options: [{ Value: "Prospect", Text: "Prospect" }, { Value: "Opportunity", Text: "Opportunity" }, { Value: "Customer", Text: "Customer" }, { Value: "Not Interested", Text: "Not Interested" }] },
      ]);
    }
    if (url.includes("/Leads.GetByEmailaddress")) {
      const email = new URL(url).searchParams.get("emailaddress") ?? "";
      const id = opts.existing?.[email.toLowerCase()];
      return reply(200, id ? [{ ProspectID: id }] : []);
    }
    if (url.includes("/Lead.CreateOrUpdate")) return reply(200, { Status: "Success", Message: { Id: `lsq-new-${++created}` } });
    if (url.includes("/Lead.Update")) return reply(200, { Status: "Success", Message: { AffectedRows: 1 } });
    if (url.includes("/CreateNote")) return reply(200, { Status: "Success", Message: { Id: "note-1" } });
    if (url.includes("/Leads.RecentlyModified")) {
      const leads = opts.modified?.() ?? [];
      return reply(200, { RecordCount: leads.length, Leads: JSON.parse(body).Paging.PageIndex === 1 ? leads.map((l) => ({ LeadPropertyList: l })) : [] });
    }
    // HubSpot
    if (url === "https://api.hubapi.com/oauth/2026-03/token") return reply(200, { access_token: "hs-access", refresh_token: "hs-refresh", expires_in: 1800 });
    if (url === "https://api.hubapi.com/oauth/2026-03/token/introspect") return reply(200, { active: true, hub_id: 4455, hub_domain: "acme.hubspot.com", token_use: "access_token" });
    if (url.includes("/oauth/v1/")) return reply(410, { message: "v1 OAuth is gone" });
    if (url === "https://api.hubapi.com/crm/v3/properties/contacts" && method === "GET") return reply(200, { results: [{ name: "email" }] });
    if (url === "https://api.hubapi.com/crm/v3/properties/contacts" && method === "POST") return reply(201, { name: JSON.parse(body).name });
    if (url === "https://api.hubapi.com/crm/v3/properties/contacts/lifecyclestage") return reply(200, { options: [{ label: "Lead", value: "lead" }, { label: "Customer", value: "customer" }] });
    if (url === "https://api.hubapi.com/crm/v3/properties/contacts/hs_lead_status") return reply(200, { options: [{ label: "Unqualified", value: "UNQUALIFIED" }] });
    if (url === "https://api.hubapi.com/crm/v3/pipelines/deals") return reply(200, { results: [{ id: "default", label: "Sales", stages: [{ id: "closedwon", label: "Closed won" }] }] });
    return reply(404, { message: `Not mocked: ${method} ${url}` });
  });
  return calls;
}

const lsqRow = (id: string, stage: string, modified: Date, extra: Record<string, string | null> = {}) =>
  Object.entries({ ProspectID: id, ProspectStage: stage, ModifiedOn: modified.toISOString().slice(0, 19).replace("T", " "), ...extra }).map(([Attribute, Value]) => ({ Attribute, Value }));

beforeEach(async () => {
  await resetDb();
  resetLeadSquaredCache();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.HUBSPOT_CLIENT_ID;
  delete process.env.HUBSPOT_CLIENT_SECRET;
});

async function setup(org: OrgOptions = {}) {
  const owner = await createUser();
  const created = await createOrg(owner, org);
  const base = `/api/workspaces/${created.workspace.id}`;
  return { owner, ...created, base };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function connectLsq(s: Setup) {
  const res = await (await as(s.owner)).post(`${s.base}/crm/leadsquared`).send({ host: HOST, accessKey: "u$r1234567890abcdef", secretKey: "secret-1234567890" });
  expect(res.status).toBe(201);
  return { res, conn: await prisma.crmConnection.findUniqueOrThrow({ where: { id: res.body.connection.id } }) };
}

const newLead = (s: Setup, data: { email?: string; phone?: string; name?: string } = {}) =>
  prisma.lead.create({
    data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:${Math.random()}`, platform: "META", name: data.name ?? "Riya Sharma", email: data.email ?? null, phone: data.phone ?? null, campaignName: "Diwali Sale", fields: { utm_source: ["facebook"], utm_campaign: ["diwali"] }, createdTime: new Date() },
  });

describe("connecting", () => {
  it("checks LeadSquared keys, stores them encrypted, suggests a stage mapping and shows the webhook secret once", async () => {
    const s = await setup();
    const calls = mockCrm();
    const { res, conn } = await connectLsq(s);
    expect(calls[0]!.headers["x-lsq-accesskey"]).toBe("u$r1234567890abcdef");
    expect(calls[0]!.url).toBe(`https://${HOST}/v2/LeadManagement.svc/LeadsMetaData.Get?excludeOptionSets=1`);
    expect(res.body.webhookSecret).toMatch(/^[\w-]{20,}$/);
    expect(res.body.connection.webhook.url).toBe(`http://localhost:3100/api/inbound/crm/leadsquared/${conn.webhookKey}`);
    expect(conn.credentialsEnc).not.toContain("secret-1234567890");
    expect(conn.stageMap).toMatchObject({ "lead:ProspectStage:Customer": "WON", "lead:ProspectStage:Opportunity": "QUALIFIED", "lead:ProspectStage:Not Interested": "LOST" });

    const overview = await (await as(s.owner)).get(`${s.base}/crm`);
    expect(overview.status).toBe(200);
    expect(JSON.stringify(overview.body)).not.toContain("secret-1234567890");
    expect(JSON.stringify(overview.body)).not.toContain(res.body.webhookSecret);
  });

  it("rejects keys LeadSquared doesn't accept and unknown regions", async () => {
    const s = await setup();
    mockCrm({ fail: (c) => (c.url.includes("LeadsMetaData") ? { status: 401, body: { Status: "Error", ExceptionMessage: "Invalid keys" } } : null) });
    const client = await as(s.owner);
    expect((await client.post(`${s.base}/crm/leadsquared`).send({ host: HOST, accessKey: "u$r1234567890abcdef", secretKey: "wrong-secret-123" })).status).toBe(400);
    expect((await client.post(`${s.base}/crm/leadsquared`).send({ host: "evil.example.com", accessKey: "u$r1234567890abcdef", secretKey: "secret-1234567890" })).status).toBe(422);
    expect(await prisma.crmConnection.count()).toBe(0);
  });

  it("is for owners and admins on Growth and up", async () => {
    const s = await setup({ plan: "STARTER" });
    expect((await (await as(s.owner)).get(`${s.base}/crm`)).status).toBe(402);
    const t = await setup();
    const analyst = await createUser();
    await addMember(t.org.id, analyst, "ANALYST", [t.workspace.id]);
    expect((await (await as(analyst)).get(`${t.base}/crm`)).status).toBe(403);
  });

  it("connects HubSpot through its sign-in, then sets up our contact fields and stages", async () => {
    process.env.HUBSPOT_CLIENT_ID = "hs-client";
    process.env.HUBSPOT_CLIENT_SECRET = "hs-secret";
    const s = await setup();
    const calls = mockCrm();
    const client = await as(s.owner);
    const start = await client.post(`${s.base}/crm/hubspot/authorize`);
    expect(start.status).toBe(200);
    const url = new URL(start.body.url);
    expect(url.origin + url.pathname).toBe("https://app.hubspot.com/oauth/authorize");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3100/api/oauth/crm/hubspot/callback");

    const back = await client.get(`/api/oauth/crm/hubspot/callback?code=abc&state=${encodeURIComponent(url.searchParams.get("state")!)}`);
    expect(back.status).toBe(302);
    expect(back.headers.location).toBe(`http://localhost:3100/w/${s.workspace.id}/integrations?crm_connected=HubSpot`);
    const conn = await prisma.crmConnection.findFirstOrThrow();
    expect(conn).toMatchObject({ provider: "HUBSPOT", externalAccountId: "4455", status: "ACTIVE" });
    expect(conn.stageMap).toMatchObject({ "lead:lifecyclestage:customer": "WON", "deal:dealstage:closedwon": "WON", "lead:hs_lead_status:UNQUALIFIED": "LOST" });
    expect(calls.filter((c) => c.method === "POST" && c.url.endsWith("/crm/v3/properties/contacts")).map((c) => JSON.parse(c.body).name)).toContain("ashniva_lead_id");
    // The current (dated) token endpoints, form-encoded, never the deprecated v1.
    const exchange = calls.find((c) => c.url === "https://api.hubapi.com/oauth/2026-03/token")!;
    expect(exchange.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(exchange.body))).toEqual({ grant_type: "authorization_code", code: "abc", redirect_uri: "http://localhost:3100/api/oauth/crm/hubspot/callback", client_id: "hs-client", client_secret: "hs-secret" });
    const introspect = calls.find((c) => c.url.endsWith("/oauth/2026-03/token/introspect"))!;
    expect(Object.fromEntries(new URLSearchParams(introspect.body))).toMatchObject({ token: "hs-access", token_type_hint: "access_token" });
    expect(calls.some((c) => c.url.includes("/oauth/v1/"))).toBe(false);
    expect(conn.externalAccountName).toBe("acme.hubspot.com");

    // An expiring token is refreshed at the same endpoint.
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { tokenExpiresAt: new Date(Date.now() + 60_000) } });
    calls.length = 0;
    await listCrmStages(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }));
    const refresh = calls.find((c) => c.url === "https://api.hubapi.com/oauth/2026-03/token")!;
    expect(Object.fromEntries(new URLSearchParams(refresh.body))).toEqual({ grant_type: "refresh_token", refresh_token: "hs-refresh", client_id: "hs-client", client_secret: "hs-secret" });
    expect((await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } })).tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 20 * 60_000);

    // A sign-in finished by someone else doesn't connect anything.
    const other = await createUser();
    await addMember(s.org.id, other, "ADMIN");
    const again = await client.post(`${s.base}/crm/hubspot/authorize`);
    const theirs = await (await as(other)).get(`/api/oauth/crm/hubspot/callback?code=x&state=${encodeURIComponent(new URL(again.body.url).searchParams.get("state")!)}`);
    expect(theirs.headers.location).toContain("crm_error=");
  });
});

describe("push", () => {
  it("sends new leads with source and campaign, links existing CRM records by email, and never links one record twice", async () => {
    const s = await setup();
    const calls = mockCrm({ existing: { "known@example.com": "lsq-known" } });
    const { conn } = await connectLsq(s);
    const fresh = await newLead(s, { email: "fresh@example.com", phone: "+91 98765 43210" });
    const known = await newLead(s, { email: "Known@example.com" });
    const twin = await newLead(s, { email: "known@example.com", name: "Same person" });

    const out = await pushLeadsToCrm(conn);
    expect(out).toEqual({ created: 1, linked: 1, failed: 0 });
    const create = calls.find((c) => c.url.includes("Lead.CreateOrUpdate"))!;
    const attrs = Object.fromEntries((JSON.parse(create.body) as { Attribute: string; Value: string }[]).map((a) => [a.Attribute, a.Value]));
    expect(attrs).toMatchObject({ EmailAddress: "fresh@example.com", Phone: "+91 98765 43210", Source: "facebook", SourceCampaign: "diwali", mx_Ashniva_Lead_Id: fresh.id, FirstName: "Riya", LastName: "Sharma" });

    const links = await prisma.crmLeadLink.findMany({ orderBy: { externalId: "asc" } });
    expect(links.map((l) => [l.leadId, l.externalId])).toEqual([
      [known.id, "lsq-known"],
      [fresh.id, "lsq-new-1"],
    ]);
    expect(await prisma.crmSyncLog.findFirst({ where: { leadId: twin.id } })).toMatchObject({ outcome: "DUPLICATE" });

    // Nothing is sent twice.
    const before = calls.length;
    expect(await pushLeadsToCrm(conn)).toEqual({ created: 0, linked: 0, failed: 0 });
    expect(calls.length).toBe(before);
  });

  it("only sends leads that arrive after connecting", async () => {
    const s = await setup();
    mockCrm();
    const old = await newLead(s, { email: "old@example.com" });
    await prisma.lead.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 60_000) } });
    const { conn } = await connectLsq(s);
    expect(await pushLeadsToCrm(conn)).toEqual({ created: 0, linked: 0, failed: 0 });
  });
});

describe("pull", () => {
  async function withConversions(s: Setup) {
    const { connection } = await createConnection(s.org.id, { workspaceId: s.workspace.id, mode: "DEMO" });
    const client = await as(s.owner);
    const conv = `${s.base}/conversions`;
    expect((await client.put(`${conv}/destination`).send({ connectionId: connection.id, datasetId: "123456789012", mappings: DEFAULT_CONVERSION_MAPPINGS, privacyAccepted: true })).status).toBe(200);
    expect((await client.post(`${conv}/toggle`).send({ enabled: true })).status).toBe(200);
  }

  it("moves the lead when its CRM stage changes, with the value, through the same path as a manual change", async () => {
    const s = await setup();
    let rows: ReturnType<typeof lsqRow>[] = [];
    mockCrm({ modified: () => rows });
    await withConversions(s);
    const { conn } = await connectLsq(s);
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { valueField: "mx_Deal_Value" } });
    const lead = await newLead(s, { email: "riya@example.com", phone: "+91 98765 43210" });
    await pushLeadsToCrm(conn);

    rows = [lsqRow("lsq-new-1", "Customer", new Date(Date.now() + 1000), { mx_Deal_Value: "25000" })];
    const out = await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }));
    expect(out).toMatchObject({ updated: 1, conflicts: 0 });
    const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(after.status).toBe("WON");
    expect(Number(after.value)).toBe(25000);
    expect(after.statusUpdatedById).toBeNull();

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: lead.id, action: "lead.status_changed" } });
    expect(audit.changes).toMatchObject({ status: { from: "NEW", to: "WON" }, source: { to: "LeadSquared" } });
    const events = await prisma.conversionEvent.findMany({ where: { leadId: lead.id } });
    expect(events.map((e) => e.stage)).toContain("WON");

    // The same change seen again changes nothing.
    expect(await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }))).toMatchObject({ updated: 0, unchanged: 1 });
  });

  it("matches a record created in the CRM to our lead by phone, and skips records it can't match", async () => {
    const s = await setup();
    let rows: ReturnType<typeof lsqRow>[] = [];
    mockCrm({ modified: () => rows });
    const { conn } = await connectLsq(s);
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { pushEnabled: false } });
    const lead = await newLead(s, { phone: "+91 98765 43210" });
    rows = [lsqRow("lsq-crm-only", "Opportunity", new Date(Date.now() + 1000), { Phone: "9876543210" }), lsqRow("lsq-stranger", "Customer", new Date(Date.now() + 1000), { Phone: "+1 555 0100" })];
    const out = await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }));
    expect(out).toMatchObject({ updated: 1, skipped: 1 });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("QUALIFIED");
    expect(await prisma.crmLeadLink.findFirst({ where: { leadId: lead.id } })).toMatchObject({ externalId: "lsq-crm-only" });
  });

  it("keeps a newer change made in the app and records the conflict", async () => {
    const s = await setup();
    let rows: ReturnType<typeof lsqRow>[] = [];
    mockCrm({ modified: () => rows });
    const { conn } = await connectLsq(s);
    const lead = await newLead(s, { email: "riya@example.com" });
    await pushLeadsToCrm(conn);
    const crmChangedAt = new Date(Date.now() - 5 * 60_000);
    expect((await (await as(s.owner)).patch(`${s.base}/leads/${lead.id}`).send({ status: "CONTACTED" })).status).toBe(200);

    rows = [lsqRow("lsq-new-1", "Not Interested", crmChangedAt)];
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { pullCursor: new Date(Date.now() - 10 * 60_000) } });
    const out = await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }));
    expect(out).toMatchObject({ updated: 0, conflicts: 1 });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("CONTACTED");
    expect(await prisma.auditLog.findFirst({ where: { entityId: lead.id, action: "lead.crm_conflict" } })).toMatchObject({ changes: expect.objectContaining({ status: { from: "CONTACTED", to: "LOST" } }) });
    expect(await prisma.crmSyncLog.findFirst({ where: { outcome: "CONFLICT" } })).not.toBeNull();
  });
});

describe("bring in leads created in the CRM", () => {
  const lsqTime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
  const crmOnly = (id: string, stage: string, created: Date, extra: Record<string, string | null> = {}) =>
    lsqRow(id, stage, new Date(Date.now() + 1000), { CreatedOn: lsqTime(created), FirstName: "Aman", LastName: "Verma", EmailAddress: `${id}@example.com`, Phone: "+91 90000 11111", Company: "Verma Traders", Source: "Walk-in", ...extra });

  it("creates a lead for a record made in the CRM after connecting, with its stage, and never twice", async () => {
    const s = await setup();
    let rows: ReturnType<typeof lsqRow>[] = [];
    mockCrm({ modified: () => rows });
    const { conn } = await connectLsq(s);
    // The CRM gives whole seconds: a record made in the same second as connecting would read as made before it.
    rows = [crmOnly("lsq-walkin", "Opportunity", new Date(Date.now() + 1500))];
    const out = await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }));
    expect(out).toMatchObject({ imported: 1, updated: 1, skipped: 0 });

    const lead = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id, email: "lsq-walkin@example.com" } });
    expect(lead).toMatchObject({ name: "Aman Verma", phone: "+91 90000 11111", platform: null, source: "leadsquared", formName: "LeadSquared", status: "QUALIFIED" });
    expect(lead.fields).toEqual({ Company: ["Verma Traders"], "LeadSquared lead source": ["Walk-in"] });
    expect(await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } })).toMatchObject({ externalId: "lsq-walkin", imported: true });
    expect(await prisma.crmSyncLog.findFirst({ where: { connectionId: conn.id, outcome: "IMPORTED", leadId: lead.id } })).not.toBeNull();

    // It shows with the other CRM & website leads, and a later stage change in the CRM moves it like any linked lead.
    const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    const list = (await (await as(s.owner)).get(`${s.base}/leads?platform=CRM&from=${day(-2)}&to=${day(2)}`)).body as unknown;
    expect(JSON.stringify(list)).toContain(lead.id);
    rows = [crmOnly("lsq-walkin", "Customer", new Date(Date.now() + 500))];
    expect(await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }))).toMatchObject({ imported: 0, updated: 1 });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("WON");
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(1);

    // Pushing never sends it back to the CRM as a new record.
    await pushLeadsToCrm(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }));
    expect(await prisma.crmLeadLink.count({ where: { connectionId: conn.id } })).toBe(1);

    const dto = (await (await as(s.owner)).get(`${s.base}/crm`)).body as { connections: { importEnabled: boolean; importedLeads: number; linkedLeads: number }[] };
    expect(dto.connections[0]).toMatchObject({ importEnabled: true, importedLeads: 1, linkedLeads: 1 });
  });

  it("links instead of copying when the CRM record matches a lead we have, and skips old, ours and empty records", async () => {
    const s = await setup();
    let rows: ReturnType<typeof lsqRow>[] = [];
    mockCrm({ modified: () => rows });
    const { conn } = await connectLsq(s);
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { pushEnabled: false } });
    const mine = await newLead(s, { email: "lsq-match@example.com" });
    const later = new Date(Date.now() + 500);
    rows = [
      crmOnly("lsq-match", "Prospect", later),
      crmOnly("lsq-old", "Prospect", new Date(Date.now() - 3 * 86_400_000)),
      crmOnly("lsq-ours", "Prospect", later, { mx_Ashniva_Lead_Id: "deleted-lead-id" }),
      crmOnly("lsq-empty", "Prospect", later, { FirstName: null, LastName: null, EmailAddress: null, Phone: null }),
    ];
    const out = await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }));
    expect(out).toMatchObject({ imported: 0, skipped: 3 });
    expect(await prisma.crmLeadLink.findFirstOrThrow({ where: { connectionId: conn.id } })).toMatchObject({ leadId: mine.id, externalId: "lsq-match", imported: false });
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(1);
  });

  it("can be switched off, and brings in older CRM leads on request", async () => {
    const s = await setup();
    let rows: ReturnType<typeof lsqRow>[] = [];
    const calls = mockCrm({ modified: () => rows });
    const { conn } = await connectLsq(s);
    const client = await as(s.owner);
    expect((await client.patch(`${s.base}/crm/${conn.id}`).send({ importEnabled: false })).body).toMatchObject({ importEnabled: false });
    rows = [crmOnly("lsq-new", "Prospect", new Date(Date.now() + 500))];
    expect(await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }))).toMatchObject({ imported: 0, skipped: 1 });

    expect((await client.post(`${s.base}/crm/${conn.id}/import`).send({ days: 0 })).status).toBe(422);
    expect((await client.post(`${s.base}/crm/${conn.id}/import`).send({ days: 400 })).status).toBe(422);
    const res = await client.post(`${s.base}/crm/${conn.id}/import`).send({ days: 30 });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ importEnabled: true });
    const moved = await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } });
    expect(Date.now() - moved.importSince!.getTime()).toBeGreaterThan(29 * 86_400_000);
    expect(moved.pullCursor!.getTime()).toBe(moved.importSince!.getTime());
    expect(await prisma.auditLog.findFirst({ where: { action: "crm.import_started", entityId: conn.id } })).not.toBeNull();

    calls.length = 0;
    rows = [crmOnly("lsq-tenday", "Prospect", new Date(Date.now() - 10 * 86_400_000)), crmOnly("lsq-too-old", "Prospect", new Date(Date.now() - 40 * 86_400_000))];
    expect(await pullCrmChanges(moved)).toMatchObject({ imported: 1, skipped: 1 });
    // The pull asked LeadSquared for changes from the start of the chosen range.
    const asked = calls.find((c) => c.url.includes("/Leads.RecentlyModified"))!;
    expect(Date.parse(`${JSON.parse(asked.body).Parameter.FromDate.replace(" ", "T")}Z`)).toBeLessThan(Date.now() - 29 * 86_400_000);
    expect(await prisma.lead.findFirst({ where: { email: "lsq-tenday@example.com" } })).not.toBeNull();
  });
});

describe("failures", () => {
  it("pauses after repeated failures, alerts owners and admins, and resumes", async () => {
    const s = await setup();
    let down = false;
    mockCrm({ fail: (c) => (down && c.url.includes("RecentlyModified") ? { status: 503, body: { Status: "Error" } } : null) });
    const { conn } = await connectLsq(s);
    down = true;
    for (let i = 0; i < CRM_PAUSE_AFTER; i++) {
      const run = await runCrmSync(conn.id, { forcePull: true });
      expect(run.ok).toBe(false);
    }
    const paused = await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } });
    expect(paused.pausedAt).not.toBeNull();
    expect(paused.failuresInRow).toBe(CRM_PAUSE_AFTER);
    expect(await prisma.notification.findFirst({ where: { type: "crm.paused" } })).toMatchObject({ title: "LeadSquared sync is paused" });
    expect(await runCrmSync(conn.id, { forcePull: true })).toMatchObject({ ok: false, error: "Not active." });

    down = false;
    expect((await (await as(s.owner)).post(`${s.base}/crm/${conn.id}/resume`)).status).toBe(200);
    expect(await runCrmSync(conn.id, { forcePull: true })).toMatchObject({ ok: true });
    expect(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } })).toMatchObject({ pausedAt: null, failuresInRow: 0 });
  });

  it("marks the connection expired and pauses at once when the keys stop working", async () => {
    const s = await setup();
    let revoked = false;
    mockCrm({ fail: (c) => (revoked ? { status: 401, body: { Status: "Error" } } : null) });
    const { conn } = await connectLsq(s);
    revoked = true;
    resetLeadSquaredCache();
    await newLead(s, { email: "a@example.com" });
    expect(await runCrmSync(conn.id)).toMatchObject({ ok: false });
    expect(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } })).toMatchObject({ status: "EXPIRED" });
  });
});

describe("webhooks", () => {
  it("accepts a signed HubSpot webhook for a connected portal and rejects a bad signature", async () => {
    process.env.HUBSPOT_CLIENT_SECRET = "hs-secret";
    const s = await setup();
    const conn = await prisma.crmConnection.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, provider: "HUBSPOT", externalAccountId: "4455", accessTokenEnc: null, webhookKey: "hs-key-123456" } });
    const body = JSON.stringify([{ portalId: 4455, subscriptionType: "contact.propertyChange" }]);
    const ts = String(Date.now());
    const sig = createHmac("sha256", "hs-secret").update(`POSThttp://localhost:3100/api/inbound/crm/hubspot${body}${ts}`).digest("base64");
    const http = await anon();
    const ok = await http.post("/api/inbound/crm/hubspot").set("Content-Type", "application/json").set("X-HubSpot-Request-Timestamp", ts).set("X-HubSpot-Signature-v3", sig).send(body);
    expect(ok.status).toBe(200);
    expect((await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } })).pullRequestedAt).not.toBeNull();
    const bad = await http.post("/api/inbound/crm/hubspot").set("Content-Type", "application/json").set("X-HubSpot-Request-Timestamp", ts).set("X-HubSpot-Signature-v3", "nope").send(body);
    expect(bad.status).toBe(401);
  });

  it("needs the LeadSquared webhook secret header", async () => {
    const s = await setup();
    mockCrm();
    const { res, conn } = await connectLsq(s);
    const http = await anon();
    const path = `/api/inbound/crm/leadsquared/${conn.webhookKey}`;
    expect((await http.post(path).set("Content-Type", "application/json").send("{}")).status).toBe(401);
    expect((await http.post(path).set("Content-Type", "application/json").set("X-Ashniva-Token", "wrong").send("{}")).status).toBe(401);
    expect((await http.post(path).set("Content-Type", "application/json").set("X-Ashniva-Token", res.body.webhookSecret).send("{}")).status).toBe(200);
    expect(await prisma.crmSyncLog.findFirst({ where: { direction: "webhook" } })).toMatchObject({ outcome: "RECEIVED" });
  });
});

describe("write-back", () => {
  /** A connected LeadSquared with one pushed lead (lsq-new-1) and a value field. */
  async function linked(s: Setup, rows: { current: ReturnType<typeof lsqRow>[] }, fail?: (c: Call) => { status: number; body: unknown } | null) {
    const calls = mockCrm({ modified: () => rows.current, fail });
    const { conn } = await connectLsq(s);
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { valueField: "mx_Deal_Value" } });
    const lead = await newLead(s, { email: "riya@example.com" });
    await pushLeadsToCrm(conn);
    return { calls, conn, lead };
  }
  const attrsOf = (c: Call) => Object.fromEntries((JSON.parse(c.body) as { Attribute: string; Value: string }[]).map((a) => [a.Attribute, a.Value]));

  it("writes status (reverse stage map), value, owner and note to the CRM record, then ignores the CRM's echo of it", async () => {
    const s = await setup();
    const rows = { current: [] as ReturnType<typeof lsqRow>[] };
    const { calls, conn, lead } = await linked(s, rows);
    const client = await as(s.owner);
    expect((await client.patch(`${s.base}/leads/${lead.id}`).send({ status: "WON", value: 25000, note: "Paid the deposit" })).status).toBe(200);
    expect((await client.patch(`${s.base}/leads/${lead.id}/assign`).send({ userId: s.owner.id })).status).toBe(200);
    const queued = await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } });
    expect(queued.writeQueuedAt).not.toBeNull();
    expect(new Set(queued.writePending)).toEqual(new Set(["status", "value", "note", "owner"]));

    calls.length = 0;
    const run = await runCrmSync(conn.id);
    expect(run).toMatchObject({ ok: true, wrote: { written: 1, failed: 0 } });
    const update = calls.find((c) => c.url.includes("/Lead.Update"))!;
    expect(new URL(update.url).searchParams.get("leadId")).toBe("lsq-new-1");
    expect(attrsOf(update)).toEqual({ ProspectStage: "Customer", mx_Deal_Value: "25000", OwnerIdEmailAddress: s.owner.email.toLowerCase() });
    expect(JSON.parse(calls.find((c) => c.url.includes("/CreateNote"))!.body)).toEqual({ RelatedProspectId: "lsq-new-1", Note: "Note from Ashniva: Paid the deposit" });
    // The pull ran first (a newer CRM change would have won).
    expect(calls.findIndex((c) => c.url.includes("RecentlyModified"))).toBeLessThan(calls.findIndex((c) => c.url.includes("/Lead.Update")));
    const written = await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } });
    expect(written).toMatchObject({ writeQueuedAt: null, writePending: [], writeError: null, lastStage: "lead:ProspectStage:Customer" });
    expect(await prisma.crmSyncLog.findFirst({ where: { direction: "write", outcome: "WRITTEN" } })).toMatchObject({ leadId: lead.id });

    // LeadSquared reports the lead modified by our write: not a CRM change, nothing written back again.
    rows.current = [lsqRow("lsq-new-1", "Customer", new Date(Date.now() + 1000), { mx_Deal_Value: "25000" })];
    const pulled = await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }));
    expect(pulled).toMatchObject({ echoes: 1, updated: 0, conflicts: 0 });
    expect(await prisma.crmSyncLog.findFirst({ where: { outcome: "ECHO" } })).not.toBeNull();
    expect((await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } })).writeQueuedAt).toBeNull();

    // A real change in the CRM later is applied, and isn't written back to the CRM it came from.
    rows.current = [lsqRow("lsq-new-1", "Not Interested", new Date(Date.now() + 10 * 60_000))];
    expect(await pullCrmChanges(await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } }))).toMatchObject({ updated: 1 });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("LOST");
    expect((await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } })).writeQueuedAt).toBeNull();
  });

  it("keeps a newer CRM change instead of overwriting it (latest change wins)", async () => {
    const s = await setup();
    const rows = { current: [] as ReturnType<typeof lsqRow>[] };
    const { calls, conn, lead } = await linked(s, rows);
    expect((await (await as(s.owner)).patch(`${s.base}/leads/${lead.id}`).send({ status: "LOST" })).status).toBe(200);
    // Meanwhile someone moved it on in LeadSquared, after the app's change.
    rows.current = [lsqRow("lsq-new-1", "Customer", new Date(Date.now() + 60_000))];
    calls.length = 0;
    expect(await runCrmSync(conn.id)).toMatchObject({ ok: true, pulled: { updated: 1 }, wrote: { written: 0, conflicts: 1 } });
    expect(calls.some((c) => c.url.includes("/Lead.Update"))).toBe(false);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("WON");
    expect(await prisma.crmSyncLog.findFirst({ where: { direction: "write", outcome: "CONFLICT" } })).not.toBeNull();
  });

  it("does nothing with the switch off, and skips a status no CRM stage is mapped to", async () => {
    const s = await setup();
    const rows = { current: [] as ReturnType<typeof lsqRow>[] };
    const { calls, conn, lead } = await linked(s, rows);
    const client = await as(s.owner);
    const off = await client.patch(`${s.base}/crm/${conn.id}`).send({ writeBackEnabled: false });
    expect(off.body).toMatchObject({ writeBackEnabled: false, writeBack: { pending: 0, failed: 0 } });
    expect((await client.patch(`${s.base}/leads/${lead.id}`).send({ status: "CONTACTED" })).status).toBe(200);
    expect((await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } })).writeQueuedAt).toBeNull();

    await client.patch(`${s.base}/crm/${conn.id}`).send({ writeBackEnabled: true });
    expect((await client.patch(`${s.base}/leads/${lead.id}`).send({ status: "NEW" })).status).toBe(200);
    calls.length = 0;
    expect(await runCrmSync(conn.id)).toMatchObject({ ok: true, wrote: { skipped: 1 } });
    expect(calls.some((c) => c.url.includes("/Lead.Update"))).toBe(false);
    expect((await prisma.crmSyncLog.findFirstOrThrow({ where: { direction: "write", outcome: "SKIPPED" } })).message).toMatch(/no LeadSquared stage is mapped to NEW/);
  });

  it("retries a rejected write with a wait, gives up after the last try, and fails the run when the CRM is down", async () => {
    const s = await setup();
    const rows = { current: [] as ReturnType<typeof lsqRow>[] };
    let mode: "reject" | "down" | "ok" = "reject";
    const { conn, lead } = await linked(s, rows, (c) =>
      c.url.includes("/Lead.Update") ? (mode === "reject" ? { status: 400, body: { Status: "Error", ExceptionMessage: "Invalid stage" } } : mode === "down" ? { status: 503, body: { Status: "Error" } } : null) : null,
    );
    expect((await (await as(s.owner)).patch(`${s.base}/leads/${lead.id}`).send({ status: "WON" })).status).toBe(200);

    expect(await runCrmSync(conn.id)).toMatchObject({ ok: true, wrote: { retrying: 1 } });
    let link = await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } });
    expect(link).toMatchObject({ writeAttempts: 1, writePending: ["status"] });
    expect(link.writeError).toMatch(/Invalid stage/);
    expect(link.writeQueuedAt!.getTime()).toBeGreaterThan(Date.now());

    // Down: the change stays queued and the run counts as a failure (pausing after CRM_PAUSE_AFTER).
    mode = "down";
    await prisma.crmLeadLink.update({ where: { id: link.id }, data: { writeQueuedAt: new Date() } });
    expect(await runCrmSync(conn.id)).toMatchObject({ ok: false });
    expect((await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } })).failuresInRow).toBe(1);
    link = await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } });
    expect(link.writeQueuedAt).not.toBeNull();
    expect(link.writePending).toContain("status");

    mode = "reject";
    await prisma.crmLeadLink.update({ where: { id: link.id }, data: { writeQueuedAt: new Date(), writeAttempts: CRM_WRITE_MAX_TRIES - 1 } });
    expect(await runCrmSync(conn.id)).toMatchObject({ ok: true, wrote: { failed: 1 } });
    expect(await prisma.crmLeadLink.findFirstOrThrow({ where: { leadId: lead.id } })).toMatchObject({ writeQueuedAt: null, writeAttempts: CRM_WRITE_MAX_TRIES });
    expect(await prisma.crmSyncLog.findFirst({ where: { direction: "write", outcome: "FAILED" } })).not.toBeNull();
    expect((await (await as(s.owner)).get(`${s.base}/crm`)).body.connections[0].writeBack).toEqual({ pending: 0, failed: 1 });
  });

  it("runs one sync at a time per connection", async () => {
    const s = await setup();
    mockCrm();
    const { conn } = await connectLsq(s);
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { syncLockedUntil: new Date(Date.now() + 60_000) } });
    expect(await runCrmSync(conn.id)).toMatchObject({ ok: false, busy: true });
    expect((await (await as(s.owner)).post(`${s.base}/crm/${conn.id}/sync`)).status).toBe(400);
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { syncLockedUntil: new Date(Date.now() - 1000) } });
    expect(await runCrmSync(conn.id)).toMatchObject({ ok: true });
    expect((await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } })).syncLockedUntil).toBeNull();
  });
});

describe("send existing leads (backfill)", () => {
  it("sends leads from before the connection in the chosen days, links ones the CRM has, resumes after a failure and shows progress", async () => {
    const s = await setup();
    let down = false;
    let creates = 0;
    const calls = mockCrm({ existing: { "known@example.com": "lsq-known" }, fail: (c) => (c.url.includes("Lead.CreateOrUpdate") && down && ++creates > 1 ? { status: 503, body: { Status: "Error" } } : null) });
    const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000);
    const make = async (email: string, daysAgo: number) => {
      const l = await newLead(s, { email });
      return prisma.lead.update({ where: { id: l.id }, data: { createdAt: at(daysAgo) } });
    };
    const a = await make("a@example.com", 10);
    const known = await make("known@example.com", 9);
    const b = await make("b@example.com", 8);
    const c = await make("c@example.com", 7);
    const tooOld = await make("old@example.com", 200);
    const { conn } = await connectLsq(s);
    const client = await as(s.owner);

    const bad = await client.post(`${s.base}/crm/${conn.id}/backfill`).send({ from: "2026-12-10", to: "2026-01-01" });
    expect(bad.status).toBe(422);
    const today = new Date().toISOString().slice(0, 10);
    const started = await client.post(`${s.base}/crm/${conn.id}/backfill`).send({ from: at(90).toISOString().slice(0, 10), to: today });
    expect(started.status).toBe(202);
    expect(started.body.backfill).toMatchObject({ status: "RUNNING", total: 4, done: 0 });
    expect((await client.post(`${s.base}/crm/${conn.id}/backfill`).send({ from: today, to: today })).status).toBe(400);

    // LeadSquared goes down after the first new lead: the run fails, the cursor keeps what was done.
    down = true;
    await prisma.crmConnection.update({ where: { id: conn.id }, data: { pushEnabled: false } });
    expect(await runCrmSync(conn.id)).toMatchObject({ ok: false });
    let now = await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } });
    expect(now).toMatchObject({ backfillStatus: "RUNNING", backfillDone: 2, backfillCursorId: known.id });

    down = false;
    const run = await runCrmSync(conn.id);
    expect(run).toMatchObject({ ok: true, backfill: { created: 2, linked: 0, done: true } });
    now = await prisma.crmConnection.findUniqueOrThrow({ where: { id: conn.id } });
    expect(now).toMatchObject({ backfillStatus: "DONE", backfillDone: 4, backfillTotal: 4 });
    const links = await prisma.crmLeadLink.findMany({ where: { connectionId: conn.id } });
    expect(new Set(links.map((l) => l.leadId))).toEqual(new Set([a.id, known.id, b.id, c.id]));
    expect(links.find((l) => l.leadId === known.id)!.externalId).toBe("lsq-known");
    expect(links.some((l) => l.leadId === tooOld.id)).toBe(false);
    expect(calls.filter((x) => x.url.includes("Lead.CreateOrUpdate") && x.body.includes("b@example.com")).length).toBe(2);

    const log = (await client.get(`${s.base}/crm/${conn.id}/logs`)).body as { direction: string; outcome: string; message: string | null }[];
    expect(log.filter((r) => r.direction === "backfill").map((r) => r.outcome)).toEqual(expect.arrayContaining(["STARTED", "CREATED", "LINKED", "DONE"]));
    expect(log.find((r) => r.outcome === "DONE")!.message).toMatch(/3 created, 1 linked/);
    // Already sent: a second pass has nothing to do.
    expect((await client.post(`${s.base}/crm/${conn.id}/backfill`).send({ from: at(90).toISOString().slice(0, 10), to: today })).body.backfill.total).toBe(0);
  });

  it("can be stopped", async () => {
    const s = await setup();
    mockCrm();
    const l = await newLead(s, { email: "a@example.com" });
    await prisma.lead.update({ where: { id: l.id }, data: { createdAt: new Date(Date.now() - 86_400_000) } });
    const { conn } = await connectLsq(s);
    const client = await as(s.owner);
    const today = new Date().toISOString().slice(0, 10);
    await client.post(`${s.base}/crm/${conn.id}/backfill`).send({ from: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10), to: today });
    const stopped = await client.delete(`${s.base}/crm/${conn.id}/backfill`);
    expect(stopped.body.backfill).toMatchObject({ status: "CANCELLED" });
    expect(await runCrmSync(conn.id)).not.toHaveProperty("backfill");
    expect(await prisma.crmLeadLink.count()).toBe(0);
    expect(await prisma.auditLog.findFirst({ where: { action: "crm.backfill_cancelled" } })).not.toBeNull();
  });
});
