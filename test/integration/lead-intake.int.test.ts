/**
 * Leads a CRM sends in: a key adds only to its own workspace, a re-send updates instead of
 * copying, bad input is refused with a reason, and only owners and admins manage keys.
 */
import { connectors, syncLeads } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser, type OrgOptions } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});
afterEach(() => vi.restoreAllMocks());

async function setup(org: OrgOptions = {}) {
  const owner = await createUser();
  const made = await createOrg(owner, org);
  const base = `/api/workspaces/${made.workspace.id}`;
  return { owner, ...made, base };
}

async function source(s: Awaited<ReturnType<typeof setup>>, name = "Zoho CRM") {
  const res = await (await as(s.owner)).post(`${s.base}/lead-sources`).send({ name });
  expect(res.status).toBe(201);
  return res.body as { id: string; key: string };
}

const send = async (key: string, body: object) => (await anon()).post("/api/inbound/leads").set("Authorization", `Bearer ${key}`).send(body);

const lead = { id: "CRM-1", name: "Asha Verma", phone: "+919800000000", email: "asha@example.com", city: "Pune" };
const today = () => new Date().toISOString().slice(0, 10);

describe("sending leads in", () => {
  it("adds a lead to the key's workspace and shows it under CRM", async () => {
    const s = await setup();
    const { key } = await source(s);

    const res = await send(key, lead);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ received: 1, created: 1, updated: 0, rejected: 0 });

    const row = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(row).toMatchObject({ name: "Asha Verma", platform: null, connectionId: null, status: "NEW", fields: { city: ["Pune"] } });

    const list = await (await as(s.owner)).get(`${s.base}/leads?platform=CRM&from=${today()}&to=${today()}`);
    expect(list.body.total).toBe(1);
    expect(list.body.leads[0].platform).toBe("CRM");
    // The key itself is never stored.
    expect(JSON.stringify(await prisma.leadSource.findMany())).not.toContain(key);
  });

  it("updates on a re-send, keeping what was not sent again", async () => {
    const s = await setup();
    const { key } = await source(s);
    await send(key, lead);

    const res = await send(key, { id: "CRM-1", status: "Qualified", note: "Wants a call" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ created: 0, updated: 1 });
    const rows = await prisma.lead.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "QUALIFIED", note: "Wants a call", name: "Asha Verma", email: "asha@example.com" });
  });

  it("recognises a lead sent without an id by its contact detail", async () => {
    const s = await setup();
    const { key } = await source(s);
    await send(key, { email: "Asha@Example.com", name: "Asha" });
    await send(key, { email: "asha@example.com", name: "Asha Verma" });
    expect(await prisma.lead.count()).toBe(1);
  });

  it("accepts a batch, a form post and a key in the address", async () => {
    const s = await setup();
    const { key } = await source(s);
    expect((await send(key, { leads: [{ id: "a" }, { id: "b" }] })).body.created).toBe(2);
    const form = await (await anon()).post(`/api/inbound/leads/${key}`).type("form").send({ full_name: "Ravi", mobile: "9811111111" });
    expect(form.status).toBe(201);
    expect(await prisma.lead.findFirst({ where: { name: "Ravi" } })).toMatchObject({ phone: "9811111111" });
    expect((await (await anon()).get(`/api/inbound/leads/${key}`)).body.status).toBe("ok");
    expect(await prisma.lead.count()).toBe(3);
  });

  it("refuses bad leads with a reason and keeps the good ones in a batch", async () => {
    const s = await setup();
    const { key, id } = await source(s);
    const all = await send(key, { name: "No contact" });
    expect(all.status).toBe(422);
    const mixed = await send(key, { leads: [{ id: "ok" }, { id: "bad", status: "maybe" }] });
    expect(mixed.body).toMatchObject({ created: 1, rejected: 1 });
    expect(mixed.body.results[1].message).toContain("Unknown status");

    const log = await (await as(s.owner)).get(`${s.base}/lead-sources/${id}/requests`);
    expect(log.body.map((r: { outcome: string }) => r.outcome).sort()).toEqual(["CREATED", "REJECTED", "REJECTED"]);
  });

  it("refuses a wrong or removed key, and a plan without API access", async () => {
    const s = await setup();
    const { key, id } = await source(s);
    expect((await send("lk_live_wrong", lead)).status).toBe(401);
    expect((await (await as(s.owner)).delete(`${s.base}/lead-sources/${id}`)).status).toBe(204);
    expect((await send(key, lead)).status).toBe(401);
    expect(await prisma.lead.count()).toBe(0);

    const other = await source(s, "Second");
    await prisma.organization.update({ where: { id: s.org.id }, data: { plan: "STARTER" } });
    expect((await send(other.key, lead)).status).toBe(402);
  });

  it("never touches another workspace's lead", async () => {
    const s = await setup();
    const second = await prisma.workspace.create({ data: { orgId: s.org.id, name: "Client B", slug: "client-b" } });
    const mine = await source(s);
    const theirs = (await (await as(s.owner)).post(`/api/workspaces/${second.id}/lead-sources`).send({ name: "B CRM" })).body;
    await send(mine.key, { id: "CRM-1", metaLeadId: "1234567890", name: "Mine" });

    const res = await send(theirs.key, { id: "x", metaLeadId: "1234567890", status: "lost" });
    expect(res.status).toBe(422);
    expect(await prisma.lead.findFirstOrThrow()).toMatchObject({ workspaceId: s.workspace.id, status: "NEW", platform: "META" });

    // The same id from two clients stays two separate leads.
    await send(theirs.key, { id: "CRM-1", name: "Theirs" });
    expect(await prisma.lead.count()).toBe(2);
  });

  it("updates a synced Meta lead instead of adding a copy", async () => {
    const s = await setup();
    const { connection } = await createConnection(s.org.id, { workspaceId: s.workspace.id, mode: "DEMO" });
    await prisma.lead.create({
      data: { orgId: s.org.id, workspaceId: s.workspace.id, connectionId: connection.id, platform: "META", externalId: "99887766554433", fields: {}, createdTime: new Date() },
    });
    const { key } = await source(s);
    const res = await send(key, { id: "CRM-9", metaLeadId: "99887766554433", status: "won" });
    expect(res.body.updated).toBe(1);
    expect(await prisma.lead.findMany()).toMatchObject([{ status: "WON", connectionId: connection.id }]);
  });
});

describe("when the platform sync sees a lead the CRM sent first", () => {
  it("fills in where it came from and keeps the CRM's status", async () => {
    const s = await setup();
    const { connection } = await createConnection(s.org.id, { workspaceId: s.workspace.id, mode: "DEMO" });
    const { key } = await source(s);
    await send(key, { id: "CRM-2", metaLeadId: "5566778899001", status: "contacted" });

    const connector = connectors().get("META", "DEMO");
    vi.spyOn(connector as Required<typeof connector>, "fetchLeads").mockResolvedValue([
      {
        externalId: "5566778899001", source: "fb", isOrganic: false, formId: "f1", formName: "Offer form", pageId: "p1",
        externalAdId: null, externalAdGroupId: null, externalCampaignId: null, campaignName: "Diwali", adGroupName: null, adName: null,
        fields: { full_name: ["Asha"] }, createdTime: new Date(),
      },
    ]);
    expect(await syncLeads(connection, { accessToken: "x" })).toBe(0);
    expect(await prisma.lead.findMany()).toMatchObject([{ status: "CONTACTED", connectionId: connection.id, campaignName: "Diwali", source: "fb" }]);
  });
});

describe("managing connections", () => {
  it("is for owners and admins only", async () => {
    const s = await setup();
    await source(s);
    for (const role of ["MANAGER", "ANALYST", "CLIENT"] as const) {
      const user = await createUser();
      await addMember(s.org.id, user, role, [s.workspace.id]);
      const client = await as(user);
      expect((await client.get(`${s.base}/lead-sources`)).status).toBe(403);
      expect((await client.post(`${s.base}/lead-sources`).send({ name: "Nope" })).status).toBe(403);
    }
  });

  it("lists connections without their keys", async () => {
    const s = await setup();
    const { key } = await source(s);
    await send(key, lead);
    const res = await (await as(s.owner)).get(`${s.base}/lead-sources`);
    expect(res.body).toMatchObject([{ name: "Zoho CRM", leads: 1 }]);
    expect(JSON.stringify(res.body)).not.toContain(key);
  });
});

describe("Google Ads lead form webhook", () => {
  async function google(s: Awaited<ReturnType<typeof setup>>) {
    const res = await (await as(s.owner)).post(`${s.base}/lead-sources/google`).send({ name: "Google Ads lead forms" });
    expect(res.status).toBe(201);
    return res.body as { id: string; key: string; googleKey: string };
  }
  const post = async (token: string, body: object) => (await anon()).post(`/api/inbound/leads/google/${token}`).send(body);
  const payload = (googleKey: string, extra: object = {}) => ({
    lead_id: "gl-1",
    api_version: "1.0",
    form_id: 123,
    campaign_id: 456,
    gcl_id: "Cj0KCQ-test",
    google_key: googleKey,
    is_test: false,
    user_column_data: [
      { column_id: "FULL_NAME", column_name: "Full Name", string_value: "Asha Verma" },
      { column_id: "EMAIL", column_name: "User Email", string_value: "asha@example.com" },
      { column_id: "PHONE_NUMBER", column_name: "User Phone", string_value: "+919800000000" },
      { column_id: "CITY", column_name: "City", string_value: "Pune" },
    ],
    ...extra,
  });

  it("stores a lead with its gclid and answers a re-send without a copy", async () => {
    const s = await setup();
    const g = await google(s);
    const res = await post(g.key, payload(g.googleKey));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "created" });
    const row = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(row).toMatchObject({ name: "Asha Verma", email: "asha@example.com", phone: "+919800000000", gclid: "Cj0KCQ-test", source: "google" });
    expect(row.fields).toMatchObject({ City: ["Pune"], campaign_id: ["456"], form_id: ["123"] });
    expect((await post(g.key, payload(g.googleKey))).status).toBe(200);
    expect(await prisma.lead.count()).toBe(1);
    // Neither the address token nor the key is stored in the clear.
    const stored = JSON.stringify(await prisma.leadSource.findMany());
    expect(stored).not.toContain(g.key);
    expect(stored).not.toContain(g.googleKey);
  });

  it("reads work email and phone when the form has no personal ones, and keeps the submit time", async () => {
    const s = await setup();
    const g = await google(s);
    const res = await post(g.key, {
      ...payload(g.googleKey),
      lead_id: "gl-work",
      lead_submit_time: "2026-12-08T10:30:00+05:30",
      user_column_data: [
        { column_id: "FULL_NAME", string_value: "Ravi Rao" },
        { column_id: "WORK_EMAIL", string_value: "ravi@acme.com" },
        { column_id: "WORK_PHONE", string_value: "+919811111111" },
        { column_id: "PHONE_NUMBER_VERIFIED", string_value: "true" },
      ],
    });
    expect(res.status).toBe(200);
    const row = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(row).toMatchObject({ name: "Ravi Rao", email: "ravi@acme.com", phone: "+919811111111" });
    expect(row.createdTime.toISOString()).toBe("2026-12-08T05:00:00.000Z");
    expect(row.fields).toMatchObject({ PHONE_NUMBER_VERIFIED: ["true"] });
  });

  it("refuses a wrong key or address, and acknowledges a test lead without storing it", async () => {
    const s = await setup();
    const g = await google(s);
    expect((await post(g.key, payload("wrong"))).status).toBe(401);
    expect((await post(g.key, { ...payload(g.googleKey), google_key: undefined })).status).toBe(401);
    expect((await post("gw_live_nope", payload(g.googleKey))).status).toBe(401);
    const test = await post(g.key, payload(g.googleKey, { is_test: true }));
    expect(test.status).toBe(200);
    expect(await prisma.lead.count()).toBe(0);
  });

  it("rotating stops the old address and key", async () => {
    const s = await setup();
    const g = await google(s);
    const rotated = (await (await as(s.owner)).post(`${s.base}/lead-sources/${g.id}/rotate`)).body as typeof g;
    expect((await post(g.key, payload(g.googleKey))).status).toBe(401);
    expect((await post(rotated.key, payload(g.googleKey))).status).toBe(401);
    expect((await post(rotated.key, payload(rotated.googleKey))).status).toBe(200);
  });

  it("is not usable as a CRM key, and needs the plan and permission", async () => {
    const s = await setup();
    const g = await google(s);
    expect((await send(g.key, lead)).status).toBe(401);
    const member = await createUser();
    await addMember(s.org.id, member, "MANAGER", [s.workspace.id]);
    expect((await (await as(member)).post(`${s.base}/lead-sources/google`).send({ name: "x1" })).status).toBe(403);
    await prisma.organization.update({ where: { id: s.org.id }, data: { plan: "STARTER" } });
    expect((await post(g.key, payload(g.googleKey))).status).toBe(402);
  });
});
