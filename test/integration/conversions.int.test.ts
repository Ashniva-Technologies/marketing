/**
 * Conversions API: lead stages recorded and delivered, nothing sent unless turned on,
 * no raw contact details in what leaves, and who may change what.
 */
import { connectors, deliverConversion, hashEmail, hashPhone, retryConversions, sha256 } from "@ashniva/core";
import { ConnectorError, type AdPlatformConnector } from "@ashniva/connectors";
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
afterEach(() => vi.restoreAllMocks());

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
    const known = await crm(" Asha@Example.com ");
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
    expect(rows[0]!.matchKeys).toEqual(expect.arrayContaining(["email", "fbc"]));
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

  it("records a late value for Google as skipped, with the reason, and never sends it", async () => {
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
    expect(late).toMatchObject({ status: "SKIPPED", error: "Google cannot take a value after the conversion was sent.", matchKeys: [] });
    expect(await retryConversions(s.workspace.id, [late.id])).toBe(0);
    expect((await client.get(`${s.base}/events?status=SKIPPED`)).body).toHaveLength(1);
  });
});
