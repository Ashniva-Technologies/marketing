/**
 * Conversions API: lead stages recorded and delivered, nothing sent unless turned on,
 * no raw contact details in what leaves, and who may change what.
 */
import { checkConversionRequests, connectors, CONVERSION_PAUSE_AFTER, deliverConversion, hashEmail, hashPhone, queueLeadValueUpdate, sha256, sweepConversions } from "@ashniva/core";
import { ConnectorError, setDemoRequestStatus, type AdPlatformConnector, type DataManagerRequestStatus } from "@ashniva/connectors";
import { DEFAULT_CONVERSION_MAPPINGS, type Platform } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser, type OrgOptions } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  setDemoRequestStatus(null);
});

async function setup(opts: { mode?: "DEMO" | "LIVE"; org?: OrgOptions } = {}) {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner, opts.org);
  const { connection } = await createConnection(org.id, { workspaceId: workspace.id, mode: opts.mode ?? "DEMO" });
  const lead = await prisma.lead.create({
    data: {
      orgId: org.id,
      workspaceId: workspace.id,
      connectionId: connection.id,
      platform: "META",
      externalId: "1203948576612345",
      name: "Riya Sharma",
      email: " Riya@Example.com ",
      phone: "+91 98765 43210",
      fields: {},
      createdTime: new Date(),
    },
  });
  const base = `/api/workspaces/${workspace.id}/conversions`;
  return { owner, org, workspace, connection, lead, base };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const body = (s: Setup, patch: Record<string, unknown> = {}) => ({
  connectionId: s.connection.id,
  datasetId: "123456789012",
  mappings: DEFAULT_CONVERSION_MAPPINGS,
  privacyAccepted: true,
  ...patch,
});

async function turnOn(s: Setup, patch: Record<string, unknown> = {}) {
  const client = await as(s.owner);
  expect((await client.put(`${s.base}/destination`).send(body(s, patch))).status).toBe(200);
  expect((await client.post(`${s.base}/toggle`).send({ enabled: true })).status).toBe(200);
  return client;
}

const move = async (s: Setup, status: string) => (await as(s.owner)).patch(`/api/workspaces/${s.workspace.id}/leads/${s.lead.id}`).send({ status });

const liveConnector = (sendConversions: AdPlatformConnector["sendConversions"]) => {
  const real = connectors().get.bind(connectors());
  vi.spyOn(connectors(), "get").mockImplementation((platform: Platform, mode) => (mode === "DEMO" ? real(platform, mode) : ({ platform, sendConversions } as AdPlatformConnector)));
};

describe("conversions", () => {
  it("records nothing until sending is turned on", async () => {
    const s = await setup();
    expect((await move(s, "CONTACTED")).status).toBe(200);
    await (await as(s.owner)).put(`${s.base}/destination`).send(body(s));
    expect((await move(s, "QUALIFIED")).status).toBe(200);
    expect(await prisma.conversionEvent.count()).toBe(0);
  });

  it("records a stage once, hashed, and delivers it", async () => {
    const s = await setup();
    const client = await turnOn(s);
    await move(s, "QUALIFIED");
    await move(s, "CONTACTED");
    await move(s, "QUALIFIED");

    const rows = await prisma.conversionEvent.findMany({ orderBy: { eventId: "asc" } });
    expect(rows.map((r) => r.stage).sort()).toEqual(["CONTACTED", "QUALIFIED"]);
    const row = rows.find((r) => r.stage === "QUALIFIED")!;
    expect(row.matchKeys).toEqual(["lead_id", "email", "phone"]);
    const sent = JSON.stringify(row.payload);
    expect(sent).toContain(sha256("riya@example.com"));
    expect(sent).not.toMatch(/riya|98765|Sharma/i);

    expect(await deliverConversion(row.id)).toBe("SENT");
    const list = await client.get(`${s.base}/events?status=SENT`);
    expect(list.body).toMatchObject([{ leadName: "Riya Sharma", eventName: "Qualified", simulated: true }]);
    expect((await client.get(s.base)).body.stats).toMatchObject({ sent: 1, matchLeadId: 100 });
  });

  it("normalises contact details before hashing", () => {
    expect(hashEmail("  A@B.CO ")).toBe(sha256("a@b.co"));
    expect(hashPhone("0091-98765 43210")).toBe(sha256("919876543210"));
    expect(hashPhone("n/a")).toBeNull();
    // Meta needs the country code: a local number gets the workspace's (from its time zone), others keep their own.
    expect(hashPhone("98765 43210", "Asia/Kolkata")).toBe(sha256("919876543210"));
    expect(hashPhone("098765-43210", "Asia/Kolkata")).toBe(sha256("919876543210"));
    expect(hashPhone("91 98765 43210", "Asia/Kolkata")).toBe(sha256("919876543210"));
    expect(hashPhone("+44 7911 123456", "Asia/Kolkata")).toBe(sha256("447911123456"));
    expect(hashPhone("(415) 555-0100", "America/Los_Angeles")).toBe(sha256("14155550100"));
    // No country code and none known for the workspace: nothing Meta could match.
    expect(hashPhone("98765 43210", "Antarctica/Troll")).toBeNull();
    expect(hashPhone("98765 43210")).toBeNull();
  });

  it("retries a temporary error and pauses, with an alert, on a dead login", async () => {
    const s = await setup({ mode: "LIVE" });
    const send = vi.fn().mockRejectedValueOnce(new ConnectorError("RATE_LIMITED", "Slow down")).mockRejectedValue(new ConnectorError("AUTH_EXPIRED", "Token expired"));
    liveConnector(send);
    const client = await turnOn(s);
    await move(s, "WON");
    const row = await prisma.conversionEvent.findFirstOrThrow();

    await expect(deliverConversion(row.id)).rejects.toThrow("Slow down");
    expect((await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("QUEUED");
    expect(await deliverConversion(row.id)).toBe("FAILED");

    const destination = await prisma.conversionDestination.findFirstOrThrow();
    expect(destination.pausedAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { type: "conversions.paused" } })).toBe(1);

    const retry = await client.post(`${s.base}/retry-failed`);
    expect(retry.body).toEqual({ queued: 1 });
    // Still paused: it waits instead of failing again.
    expect(await deliverConversion(row.id)).toBe("QUEUED");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("never returns a pasted token", async () => {
    const s = await setup();
    const client = await as(s.owner);
    const token = "EAAB-this-is-a-pasted-dataset-token";
    const put = await client.put(`${s.base}/destination`).send(body(s, { connectionId: null, accessToken: token }));
    expect(put.body).toMatchObject({ hasOwnToken: true });
    const got = await client.get(s.base);
    expect(JSON.stringify([put.body, got.body])).not.toContain(token);
    expect((await prisma.conversionDestination.findFirstOrThrow()).tokenEnc).not.toContain(token);
  });

  it("won't turn on without the privacy confirmation, or send with another workspace's login", async () => {
    const s = await setup();
    const client = await as(s.owner);
    await client.put(`${s.base}/destination`).send(body(s, { privacyAccepted: false }));
    expect((await client.post(`${s.base}/toggle`).send({ enabled: true })).status).toBe(400);

    const other = await createConnection(s.org.id, { workspaceId: null });
    expect((await client.put(`${s.base}/destination`).send(body(s, { connectionId: other.connection.id }))).status).toBe(400);
  });

  it("lets managers retry but not configure, and analysts only look", async () => {
    const s = await setup();
    await turnOn(s);
    const manager = await createUser();
    const analyst = await createUser();
    await addMember(s.org.id, manager, "MANAGER", [s.workspace.id]);
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);

    expect((await (await as(manager)).put(`${s.base}/destination`).send(body(s))).status).toBe(403);
    expect((await (await as(manager)).post(`${s.base}/retry-failed`)).status).toBe(200);
    expect((await (await as(analyst)).post(`${s.base}/retry-failed`)).status).toBe(403);
    expect((await (await as(analyst)).get(s.base)).status).toBe(200);
  });

  it("is not part of the Starter plan", async () => {
    const s = await setup({ org: { plan: "STARTER" } });
    const client = await as(s.owner);
    expect((await client.get(s.base)).body.available).toBe(false);
    expect((await client.put(`${s.base}/destination`).send(body(s))).status).toBe(402);
  });

  it("sends a website or CRM lead only when the same person clicked a Meta ad on the tracked site, tied to that click", async () => {
    const s = await setup();
    await turnOn(s);
    const site = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}` } });
    const crm = (email: string, phone?: string) =>
      prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:${Math.random()}`, platform: null, name: "Asha", email, phone, fields: {}, createdTime: new Date() } });
    const known = await crm(" Asha@Example.com ", "098765 43210");
    const stranger = await crm("nobody@example.com");
    await prisma.siteIdentity.create({ data: { propertyId: site.id, visitorId: "visitor0001", emailHash: sha256("asha@example.com"), phoneHash: null } });
    const at = new Date("2026-12-01T10:00:00Z");
    await prisma.siteEvent.create({ data: { propertyId: site.id, visitorId: "visitor0001", sessionId: "session0001", type: "pageview", path: "/", clickIdType: "fbclid", clickId: "IwAR123", createdAt: at } });

    const client = await as(s.owner);
    for (const lead of [known, stranger]) expect((await client.patch(`/api/workspaces/${s.workspace.id}/leads/${lead.id}`).send({ status: "QUALIFIED" })).status).toBe(200);
    const rows = await prisma.conversionEvent.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.leadId).toBe(known.id);
    const payload = rows[0]!.payload as { user_data: { fbc?: string; em?: string[] } };
    expect(payload.user_data.fbc).toBe(`fb.1.${at.getTime()}.IwAR123`);
    expect(payload.user_data.em).toEqual([hashEmail("asha@example.com")]);
    // A local number goes with the workspace's country code (Asia/Kolkata: 91), as Meta matches it.
    expect((payload.user_data as { ph?: string[] }).ph).toEqual([sha256("919876543210")]);
    expect(rows[0]!.matchKeys).toEqual(expect.arrayContaining(["email", "phone", "fbc"]));
  });

  it("sends a won lead to Google as an offline conversion, tied to the gclid the person left on the site", async () => {
    const s = await setup();
    const conn = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "GOOGLE", mode: "DEMO", externalUserId: "sample-google", accessTokenEnc: "x" } });
    const account = await prisma.adAccount.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, connectionId: conn.id, platform: "GOOGLE", externalId: "1234567890", name: "Google", currency: "INR", status: "ACTIVE" } });
    const client = await as(s.owner);
    const set = await client.put(`${s.base}/google`).send({ adAccountId: account.id, conversionActionId: "987654321", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAccepted: true });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ adAccountId: account.id, conversionActionId: "987654321", enabled: true });

    const site = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}` } });
    const crm = (email: string) => prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:${Math.random()}`, platform: null, name: "Asha", email, fields: {}, createdTime: new Date() } });
    const known = await crm("asha@example.com");
    const stranger = await crm("nobody@example.com");
    await prisma.siteIdentity.create({ data: { propertyId: site.id, visitorId: "visitor0001", emailHash: sha256("asha@example.com"), phoneHash: null } });
    await prisma.siteEvent.create({ data: { propertyId: site.id, visitorId: "visitor0001", sessionId: "session0001", type: "pageview", path: "/", clickIdType: "gclid", clickId: "Cj0KCQ-gclid" } });
    for (const lead of [known, stranger]) expect((await client.patch(`/api/workspaces/${s.workspace.id}/leads/${lead.id}`).send({ status: "QUALIFIED" })).status).toBe(200);

    const rows = await prisma.conversionEvent.findMany({ where: { destination: { platform: "GOOGLE" } } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.leadId).toBe(known.id);
    expect(rows[0]!.payload).toMatchObject({ gclid: "Cj0KCQ-gclid", user_data: {} });
    expect(rows[0]!.matchKeys).toEqual(["gclid"]);
    expect(await deliverConversion(rows[0]!.id)).toBe("SENT");
  });

  it("sends a value entered after the stage went out once to Meta, under its own event id, and never twice", async () => {
    const s = await setup();
    const client = await turnOn(s);
    const lead = `/api/workspaces/${s.workspace.id}/leads/${s.lead.id}`;
    await move(s, "WON");
    const first = await prisma.conversionEvent.findFirstOrThrow();
    expect(await deliverConversion(first.id)).toBe("SENT");

    expect((await client.patch(lead).send({ value: 5000 })).status).toBe(200);
    const late = await prisma.conversionEvent.findFirstOrThrow({ where: { eventId: `${s.lead.id}-WON-v` } });
    expect(late).toMatchObject({ status: "QUEUED", stage: "WON", eventName: first.eventName, matchKeys: first.matchKeys });
    expect(late.eventTime).toEqual(first.eventTime);
    expect(late.payload).toMatchObject({ event_id: `${s.lead.id}-WON-v`, custom_data: { value: 5000, currency: s.workspace.currency } });
    expect(await deliverConversion(late.id)).toBe("SENT");

    // A second change, or the same again, sends nothing more.
    expect((await client.patch(lead).send({ value: 6000 })).status).toBe(200);
    expect((await client.patch(lead).send({ value: null })).status).toBe(200);
    expect((await client.patch(lead).send({ value: 7000 })).status).toBe(200);
    expect(await prisma.conversionEvent.count()).toBe(2);

    // A stage first sent with the value carries it already.
    await move(s, "LOST");
    const lost = await prisma.conversionEvent.findFirstOrThrow({ where: { stage: "LOST" } });
    expect(lost.payload).toMatchObject({ custom_data: { value: 7000 } });
    expect(await deliverConversion(lost.id)).toBe("SENT");
    expect((await client.patch(lead).send({ value: 8000 })).status).toBe(200);
    expect(await prisma.conversionEvent.count()).toBe(3);
  });

  it("does not send a late value while the stage is unsent or has a fixed value", async () => {
    const s = await setup();
    const client = await turnOn(s, { mappings: { ...DEFAULT_CONVERSION_MAPPINGS, QUALIFIED: { send: true, event: "Qualified", value: 100 } } });
    const lead = `/api/workspaces/${s.workspace.id}/leads/${s.lead.id}`;
    await move(s, "CONTACTED");
    // Still queued: the value is not sent on its own.
    expect((await client.patch(lead).send({ value: 50 })).status).toBe(200);
    await move(s, "QUALIFIED");
    const fixed = await prisma.conversionEvent.findFirstOrThrow({ where: { stage: "QUALIFIED" } });
    expect(await deliverConversion(fixed.id)).toBe("SENT");
    expect((await client.patch(lead).send({ value: 900 })).status).toBe(200);
    expect(await prisma.conversionEvent.count({ where: { eventId: { endsWith: "-v" } } })).toBe(0);
  });

  it("restates a Google conversion sent without a value, once, as an adjustment of the same order", async () => {
    const s = await setup();
    const conn = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "GOOGLE", mode: "DEMO", externalUserId: "sample-google", accessTokenEnc: "x" } });
    const account = await prisma.adAccount.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, connectionId: conn.id, platform: "GOOGLE", externalId: "1234567890", name: "Google", currency: "INR", status: "ACTIVE" } });
    const client = await as(s.owner);
    expect((await client.put(`${s.base}/google`).send({ adAccountId: account.id, conversionActionId: "987654321", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAccepted: true })).status).toBe(200);
    const known = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "crm:g1", platform: null, gclid: "Cj0KCQ-form", fields: {}, createdTime: new Date() } });
    const lead = `/api/workspaces/${s.workspace.id}/leads/${known.id}`;
    expect((await client.patch(lead).send({ status: "WON" })).status).toBe(200);
    const first = await prisma.conversionEvent.findFirstOrThrow();
    expect(await deliverConversion(first.id)).toBe("SENT");

    expect((await client.patch(lead).send({ value: 25000 })).status).toBe(200);
    const late = await prisma.conversionEvent.findFirstOrThrow({ where: { eventId: `${known.id}-WON-v` } });
    expect(late).toMatchObject({ status: "QUEUED", matchKeys: ["gclid"], eventTime: first.eventTime });
    expect(late.payload).toMatchObject({ event_id: `${known.id}-WON-v`, adjust_order_id: `${known.id}-WON`, gclid: "Cj0KCQ-form", custom_data: { value: 25000, currency: s.workspace.currency } });
    expect(await deliverConversion(late.id)).toBe("SENT");

    // Once only.
    expect((await client.patch(lead).send({ value: 30000 })).status).toBe(200);
    expect(await prisma.conversionEvent.count()).toBe(2);
  });

  it("puts a value entered while the stage is still queued into that event, so it is sent once", async () => {
    const s = await setup();
    const client = await turnOn(s);
    const lead = `/api/workspaces/${s.workspace.id}/leads/${s.lead.id}`;
    await move(s, "WON");
    expect((await client.patch(lead).send({ value: 5000 })).status).toBe(200);
    const row = await prisma.conversionEvent.findFirstOrThrow();
    expect(row).toMatchObject({ status: "QUEUED" });
    expect(row.payload).toMatchObject({ event_id: `${s.lead.id}-WON`, custom_data: { value: 5000, currency: s.workspace.currency } });

    // Changed again before it went: the event carries the latest value; removed: none.
    expect((await client.patch(lead).send({ value: 5500 })).status).toBe(200);
    expect((await prisma.conversionEvent.findFirstOrThrow()).payload).toMatchObject({ custom_data: { value: 5500 } });
    expect((await client.patch(lead).send({ value: null })).status).toBe(200);
    expect((await prisma.conversionEvent.findFirstOrThrow()).payload).not.toHaveProperty("custom_data.value");
    expect((await client.patch(lead).send({ value: 6000 })).status).toBe(200);

    expect(await deliverConversion(row.id)).toBe("SENT");
    expect((await client.patch(lead).send({ value: 7000 })).status).toBe(200);
    expect(await prisma.conversionEvent.count()).toBe(1);
    expect((await prisma.conversionEvent.findFirstOrThrow()).payload).toMatchObject({ custom_data: { value: 6000 } });
  });

  it("leaves an event the worker already picked up alone and sends the value after it, never twice", async () => {
    const s = await setup();
    const client = await turnOn(s);
    await move(s, "WON");
    const row = await prisma.conversionEvent.findFirstOrThrow();
    // The worker's claim, as deliverConversion makes it, landed just before the value.
    await prisma.conversionEvent.update({ where: { id: row.id }, data: { status: "SENDING", claimedAt: new Date() } });
    expect(await queueLeadValueUpdate(s.lead.id)).toBe(0);
    await prisma.lead.update({ where: { id: s.lead.id }, data: { value: 5000 } });
    expect(await queueLeadValueUpdate(s.lead.id)).toBe(1);

    expect((await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).payload).not.toHaveProperty("custom_data.value");
    const late = await prisma.conversionEvent.findFirstOrThrow({ where: { eventId: `${s.lead.id}-WON-v` } });
    // It waits while the stage's own event is on its way…
    expect(await deliverConversion(late.id)).toBe("QUEUED");
    expect(await deliverConversion(row.id)).toBe("SENDING");
    await prisma.conversionEvent.update({ where: { id: row.id }, data: { status: "SENT", sentAt: new Date() } });
    // …and goes once it has arrived.
    expect(await deliverConversion(late.id)).toBe("SENT");
    expect((await client.patch(`/api/workspaces/${s.workspace.id}/leads/${s.lead.id}`).send({ value: 9000 })).status).toBe(200);
    const valued = (await prisma.conversionEvent.findMany()).filter((r) => (r.payload as { custom_data?: { value?: number } }).custom_data?.value != null);
    expect(valued).toHaveLength(1);
  });

  it("sends the value after the event when it is entered while the platform call is in flight", async () => {
    const s = await setup({ mode: "LIVE" });
    const client = await turnOn(s);
    const lead = `/api/workspaces/${s.workspace.id}/leads/${s.lead.id}`;
    const payloads: { event_id: string; custom_data: { value?: number } }[] = [];
    const send = vi.fn(async (_auth: unknown, _dataset: string, events: { event_id: string; custom_data: { value?: number } }[]) => {
      payloads.push(...events);
      // The team enters the value while the worker waits on Meta.
      if (payloads.length === 1) expect((await client.patch(lead).send({ value: 5000 })).status).toBe(200);
      return { received: events.length, response: {} };
    });
    liveConnector(send as unknown as AdPlatformConnector["sendConversions"]);
    await move(s, "WON");
    const row = await prisma.conversionEvent.findFirstOrThrow();
    expect(await deliverConversion(row.id)).toBe("SENT");
    const late = await prisma.conversionEvent.findFirstOrThrow({ where: { eventId: `${s.lead.id}-WON-v` } });
    expect(await deliverConversion(late.id)).toBe("SENT");
    expect(payloads.map((p) => [p.event_id, p.custom_data.value ?? null])).toEqual([
      [`${s.lead.id}-WON`, null],
      [`${s.lead.id}-WON-v`, 5000],
    ]);
  });

  it("puts a send that died with its worker back in the queue", async () => {
    const s = await setup();
    await turnOn(s);
    await move(s, "WON");
    const row = await prisma.conversionEvent.findFirstOrThrow();
    await prisma.conversionEvent.update({ where: { id: row.id }, data: { status: "SENDING", claimedAt: new Date(Date.now() - 20 * 60_000), createdAt: new Date(Date.now() - 20 * 60_000) } });
    await sweepConversions();
    expect((await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("QUEUED");
    expect(await deliverConversion(row.id)).toBe("SENT");
  });

  it("sends Google conversions through the Data Manager API by default, legacy only when picked, with consent only when confirmed", async () => {
    const s = await setup();
    const { connection: google, adAccount: account } = await createConnection(s.org.id, { workspaceId: s.workspace.id, mode: "LIVE", platform: "GOOGLE" });
    const options: unknown[] = [];
    const send = vi.fn(async (_auth: unknown, _dataset: string, events: unknown[], _code: unknown, opts: unknown) => {
      options.push(opts);
      return { received: events.length, response: {} };
    });
    liveConnector(send as unknown as AdPlatformConnector["sendConversions"]);
    const client = await as(s.owner);
    const put = (patch: Record<string, unknown> = {}) =>
      client.put(`${s.base}/google`).send({ adAccountId: account.id, conversionActionId: "987654321", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAccepted: true, ...patch });
    const won = async (n: number) => {
      const lead = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:dm${n}`, platform: null, gclid: `Cj0-${n}`, fields: {}, createdTime: new Date() } });
      expect((await client.patch(`/api/workspaces/${s.workspace.id}/leads/${lead.id}`).send({ status: "WON" })).status).toBe(200);
      return prisma.conversionEvent.findFirstOrThrow({ where: { leadId: lead.id } });
    };

    // A new workspace is on Data Manager; a sign-in without its scope can't turn sending on.
    const overview = await client.get(s.base);
    expect(overview.body.google).toMatchObject({ api: "DATA_MANAGER", consentGranted: false, accounts: [{ id: account.id, dataManagerReady: false }] });
    const refused = await put();
    expect(refused.status).toBe(400);
    expect(refused.body.error.message ?? refused.body.message).toMatch(/Data Manager/);

    // The legacy API, picked for the workspace: no consent claimed until confirmed.
    expect((await put({ api: "GOOGLE_ADS" })).body).toMatchObject({ api: "GOOGLE_ADS", enabled: true, consentGranted: false });
    expect((await prisma.workspace.findUniqueOrThrow({ where: { id: s.workspace.id } })).googleUploadApi).toBe("GOOGLE_ADS");
    expect(await deliverConversion((await won(1)).id)).toBe("SENT");
    expect(options.at(-1)).toEqual({ api: "GOOGLE_ADS", consentGranted: false });

    // Signed in again allowing Data Manager, consent confirmed.
    await prisma.platformConnection.update({ where: { id: google.id }, data: { scopes: ["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/datamanager"] } });
    expect((await put({ api: "DATA_MANAGER", consentGranted: true })).body).toMatchObject({ api: "DATA_MANAGER", consentGranted: true, accounts: [{ dataManagerReady: true }] });
    expect(await deliverConversion((await won(2)).id)).toBe("SENT");
    expect(options.at(-1)).toEqual({ api: "DATA_MANAGER", consentGranted: true });
    // Left out keeps the confirmation; false withdraws it.
    expect((await put()).body.consentGranted).toBe(true);
    expect((await put({ consentGranted: false })).body.consentGranted).toBe(false);

    // The scope gone (a sign-in without it): the send fails at once and sending pauses, without calling Google.
    await prisma.platformConnection.update({ where: { id: google.id }, data: { scopes: [] } });
    const calls = send.mock.calls.length;
    const row = await won(3);
    expect(await deliverConversion(row.id)).toBe("FAILED");
    expect(send.mock.calls.length).toBe(calls);
    expect((await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).error).toMatch(/Allow Data Manager access/);
    expect((await prisma.conversionDestination.findFirstOrThrow({ where: { platform: "GOOGLE" } })).pausedAt).not.toBeNull();
  });

  it("asks Google for the Data Manager scope only when asked, and comes back to Conversions", async () => {
    const s = await setup();
    const getAuthUrl = vi.fn((p: { state: string; features?: string[] }) => `https://accounts.example/auth?state=${p.state}`);
    vi.spyOn(connectors(), "get").mockImplementation((platform: Platform) => ({ platform, getAuthUrl }) as unknown as AdPlatformConnector);
    const client = await as(s.owner);
    const res = await client.post(`/api/orgs/${s.org.id}/connections/google/authorize`).send({ workspaceId: s.workspace.id, features: ["data_manager"], returnTo: "conversions" });
    expect(res.status).toBe(200);
    expect(getAuthUrl.mock.calls[0]![0].features).toEqual(["data_manager"]);
    const state = JSON.parse(Buffer.from(getAuthUrl.mock.calls[0]![0].state.split(".")[1]!, "base64url").toString());
    expect(state).toMatchObject({ workspaceId: s.workspace.id, platform: "GOOGLE", returnTo: "conversions" });
    expect((await client.post(`/api/orgs/${s.org.id}/connections/google/authorize`).send({ workspaceId: s.workspace.id })).status).toBe(200);
    expect(getAuthUrl.mock.calls[1]![0]).not.toHaveProperty("features");
    expect((await client.post(`/api/orgs/${s.org.id}/connections/meta/authorize`).send({ workspaceId: s.workspace.id, features: ["data_manager"] })).status).toBe(400);
  });

  describe("Data Manager request status", () => {
    const MIN = 60_000;
    /** A sample Google destination on the Data Manager API, and a way to send one won lead through it. */
    async function google() {
      const s = await setup();
      const conn = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "GOOGLE", mode: "DEMO", externalUserId: "sample-google", accessTokenEnc: "x" } });
      const account = await prisma.adAccount.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, connectionId: conn.id, platform: "GOOGLE", externalId: "1234567890", name: "Google", currency: "INR", status: "ACTIVE" } });
      const client = await as(s.owner);
      const set = await client.put(`${s.base}/google`).send({ adAccountId: account.id, conversionActionId: "987654321", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAccepted: true });
      expect(set.status).toBe(200);
      let n = 0;
      const send = async () => {
        const lead = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:g${++n}`, platform: null, gclid: `Cj0-${n}`, fields: {}, createdTime: new Date() } });
        expect((await client.patch(`/api/workspaces/${s.workspace.id}/leads/${lead.id}`).send({ status: "WON" })).status).toBe(200);
        const row = await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: lead.id, destination: { platform: "GOOGLE" } } });
        expect(await deliverConversion(row.id)).toBe("SENT");
        return prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } });
      };
      const events = async () => (await client.get(`${s.base}/events`)).body as { id: string; status: string; error: string | null; googleCheck: string | null }[];
      const destination = () => prisma.conversionDestination.findFirstOrThrow({ where: { platform: "GOOGLE" } });
      return { ...s, send, events, destination };
    }
    const after = (row: { sentAt: Date | null }, ms: number) => new Date(row.sentAt!.getTime() + ms);
    const answer = (state: DataManagerRequestStatus["state"], reason?: string) =>
      setDemoRequestStatus((_id, records) => ({
        state,
        recordCount: records,
        failedCount: state === "FAILED" || state === "PARTIAL_SUCCESS" ? records : 0,
        errors: reason ? [{ reason, recordCount: records }] : [],
        warnings: [],
      }));

    it("keeps the request id, checks it 30 minutes later, and marks the event confirmed once", async () => {
      const g = await google();
      const row = await g.send();
      expect(row).toMatchObject({ googleRequestId: expect.stringMatching(/^sample-1-/), googleRequestState: "PENDING" });
      expect((await g.events())[0]).toMatchObject({ status: "SENT", googleCheck: "PENDING" });
      // A failure count from before is cleared by Google's confirmation, not by the 200.
      await prisma.conversionDestination.updateMany({ data: { failuresInRow: 2 } });

      expect(await checkConversionRequests(after(row, 10 * MIN))).toMatchObject({ checked: 0 });
      expect(await checkConversionRequests(after(row, 31 * MIN))).toMatchObject({ checked: 1, confirmed: 1 });
      expect(await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "SENT", googleRequestState: "SUCCESS", googleStatusNextAt: null, response: { requestStatus: { state: "SUCCESS" } } });
      expect((await g.destination()).failuresInRow).toBe(0);
      expect((await g.events())[0]).toMatchObject({ status: "SENT", googleCheck: "CONFIRMED" });
      expect(await checkConversionRequests(after(row, 3 * 60 * MIN))).toMatchObject({ checked: 0 });
    });

    it("marks rejected events failed with Google's reason, pauses after repeated rejections with one alert, and two workers never check twice", async () => {
      const g = await google();
      answer("FAILED", "PROCESSING_ERROR_REASON_INVALID_GCLID");
      const rows = [];
      for (let i = 0; i < CONVERSION_PAUSE_AFTER; i++) rows.push(await g.send());
      expect((await g.destination()).failuresInRow).toBe(0);

      const now = after(rows.at(-1)!, 31 * MIN);
      const [a, b] = await Promise.all([checkConversionRequests(now), checkConversionRequests(now)]);
      expect(a.checked + b.checked).toBe(CONVERSION_PAUSE_AFTER);
      expect(a.rejected + b.rejected).toBe(CONVERSION_PAUSE_AFTER);
      const failed = await prisma.conversionEvent.findMany({ where: { id: { in: rows.map((r) => r.id) } } });
      expect(failed.every((r) => r.status === "FAILED" && r.googleRequestState === "FAILED" && r.error === "Rejected by Google: invalid gclid")).toBe(true);
      const destination = await g.destination();
      expect(destination).toMatchObject({ failuresInRow: CONVERSION_PAUSE_AFTER, pauseReason: "Rejected by Google: invalid gclid" });
      expect(destination.pausedAt).not.toBeNull();
      expect(await prisma.notification.count({ where: { type: "conversions.paused" } })).toBe(1);
      expect((await g.events())[0]).toMatchObject({ status: "FAILED", error: "Rejected by Google: invalid gclid", googleCheck: "REJECTED" });
      expect(await checkConversionRequests(after(rows.at(-1)!, 2 * 60 * MIN))).toMatchObject({ checked: 0 });
    });

    it("counts a partial success as a rejection of the event", async () => {
      const g = await google();
      answer("PARTIAL_SUCCESS", "PROCESSING_ERROR_REASON_CONVERSION_PRECEDES_EVENT");
      const row = await g.send();
      expect(await checkConversionRequests(after(row, 31 * MIN))).toMatchObject({ rejected: 1 });
      expect(await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "FAILED", googleRequestState: "PARTIAL_SUCCESS", error: "Rejected by Google: conversion precedes event" });
      expect(await g.destination()).toMatchObject({ failuresInRow: 1, pausedAt: null });
    });

    it("checks a request still processing again later, backing off", async () => {
      const g = await google();
      answer("PROCESSING");
      const row = await g.send();
      const first = after(row, 31 * MIN);
      expect(await checkConversionRequests(first)).toMatchObject({ processing: 1 });
      const waiting = await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } });
      expect(waiting).toMatchObject({ status: "SENT", googleRequestState: "PROCESSING" });
      // 1.3x the 31 minutes waited, plus up to 2 minutes of jitter.
      const wait = waiting.googleStatusNextAt!.getTime() - first.getTime();
      expect(wait).toBeGreaterThanOrEqual(40 * MIN);
      expect(wait).toBeLessThanOrEqual(43 * MIN);
      expect(await checkConversionRequests(new Date(first.getTime() + 20 * MIN))).toMatchObject({ checked: 0 });

      answer("SUCCESS");
      expect(await checkConversionRequests(waiting.googleStatusNextAt!)).toMatchObject({ confirmed: 1 });
      expect((await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).googleRequestState).toBe("SUCCESS");
    });

    it("gives up after 24 hours without an answer, without counting it as a failure", async () => {
      const g = await google();
      answer("PROCESSING");
      const row = await g.send();
      expect(await checkConversionRequests(after(row, 25 * 60 * MIN))).toMatchObject({ expired: 1 });
      expect(await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "SENT", googleRequestState: "EXPIRED", googleStatusNextAt: null });
      expect((await g.destination()).failuresInRow).toBe(0);
      expect((await g.events())[0]).toMatchObject({ googleCheck: "UNCONFIRMED" });
    });

    it("gives up at once on a request id Google doesn't know (NOT_FOUND), as unconfirmed, not failed", async () => {
      const g = await google();
      answer("NOT_FOUND");
      const row = await g.send();
      expect(await checkConversionRequests(after(row, 31 * MIN))).toMatchObject({ checked: 1, expired: 1 });
      expect(await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "SENT", googleRequestState: "EXPIRED", googleStatusNextAt: null, error: null });
      expect((await g.destination()).failuresInRow).toBe(0);
      expect((await g.events())[0]).toMatchObject({ status: "SENT", googleCheck: "UNCONFIRMED" });
      expect(await checkConversionRequests(after(row, 3 * 60 * MIN))).toMatchObject({ checked: 0 });
    });
  });
});
