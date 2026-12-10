/**
 * Zapier / Make on the Developer API: key auth, REST hook subscribe / unsubscribe, event pick-up, signed delivery
 * with retries and 410 unsubscribe, polling triggers, and the create-lead / update-status actions.
 */
import { createHmac } from "node:crypto";
import { runHooksTick, sha256 } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createConnection, createOrg, createUser, createWorkspace, type OrgOptions } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

/** A public IP literal: no DNS lookup leaves the machine, and fetch is mocked. */
const TARGET = "https://93.184.216.34/hooks/catch/1/abc";

async function setup(org: OrgOptions = {}) {
  const owner = await createUser();
  const made = await createOrg(owner, org);
  const secret = `ak_live_${"k".repeat(40)}${Math.random().toString(36).slice(2, 8)}`;
  const key = await prisma.apiKey.create({ data: { orgId: made.org.id, name: "Zapier", prefix: secret.slice(0, 12), keyHash: sha256(secret) } });
  const http = await anon();
  const call = (method: "get" | "post" | "patch" | "delete", url: string) => http[method](`/api/v1${url}`).set("Authorization", `Bearer ${secret}`);
  return { owner, ...made, key, secret, call };
}

const later = (ms = 10_000) => new Date(Date.now() + ms);

function mockReceiver(status = 200) {
  const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    calls.push({ url: String(input), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: String(init?.body) });
    return new Response("ok", { status });
  });
  return { calls, spy };
}

describe("Developer API key", () => {
  it("needs a valid key on a plan with API access", async () => {
    const s = await setup();
    const http = await anon();
    expect((await http.get("/api/v1/hooks")).status).toBe(401);
    expect((await http.get("/api/v1/hooks").set("Authorization", "Bearer ak_live_nope")).status).toBe(401);
    const me = await s.call("get", "/me");
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ organization: { id: s.org.id }, key: { name: "Zapier" }, workspaces: [{ id: s.workspace.id }] });
    await prisma.apiKey.update({ where: { id: s.key.id }, data: { revokedAt: new Date() } });
    expect((await s.call("get", "/me")).status).toBe(401);
  });

  it("is refused below the Agency plan", async () => {
    const s = await setup({ plan: "STARTER" });
    expect((await s.call("get", "/hooks")).status).toBe(402);
  });
});

describe("REST hooks", () => {
  it("subscribes (secret shown once), lists and unsubscribes; validates the target and event", async () => {
    const s = await setup();
    expect((await s.call("post", "/hooks").send({ target_url: "http://93.184.216.34/x", event: "lead.created" })).status).toBe(400);
    expect((await s.call("post", "/hooks").send({ target_url: "https://10.0.0.5/x", event: "lead.created" })).status).toBe(400);
    expect((await s.call("post", "/hooks").send({ target_url: TARGET, event: "lead.deleted" })).status).toBe(422);
    expect((await s.call("post", "/hooks").send({ target_url: TARGET, event: "lead.created", workspace_id: "nope" })).status).toBe(404);

    const res = await s.call("post", "/hooks").send({ target_url: TARGET, event: "lead.created", source: "zapier" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ event: "lead.created", target: "93.184.216.34", source: "zapier", active: true });
    expect(res.body.secret).toMatch(/^whsec_/);
    const stored = await prisma.hookSubscription.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(stored.targetUrlEnc).not.toContain("93.184");

    const list = await s.call("get", "/hooks");
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].secret).toBeUndefined();

    const other = await setup();
    expect((await other.call("delete", `/hooks/${res.body.id}`)).status).toBe(404);
    expect((await s.call("delete", `/hooks/${res.body.id}`)).status).toBe(204);
    expect(await prisma.hookSubscription.count()).toBe(0);
  });

  it("delivers new leads once, signed with the subscription secret", async () => {
    const s = await setup();
    const sub = (await s.call("post", "/hooks").send({ target_url: TARGET, event: "lead.created" })).body;
    // Before the subscription: not delivered.
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "old", fields: {}, createdTime: new Date(), createdAt: new Date(Date.now() - 60_000), name: "Old" } });
    const lead = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "x1", fields: {}, createdTime: new Date(), name: "Riya", email: "riya@example.com" } });

    const { calls } = mockReceiver(200);
    const run = await runHooksTick(later());
    expect(run).toMatchObject({ created: 1, sent: 1, failed: 0 });
    expect(calls).toHaveLength(1);
    const { headers, body } = calls[0]!;
    const ts = headers["x-ashniva-timestamp"]!;
    expect(headers["x-ashniva-signature"]).toBe(`sha256=${createHmac("sha256", sub.secret).update(`${ts}.${body}`).digest("hex")}`);
    expect(headers["x-ashniva-event"]).toBe("lead.created");
    const payload = JSON.parse(body);
    expect(payload).toMatchObject({ id: `lead.created:${lead.id}`, event: "lead.created", workspace_id: s.workspace.id, data: { id: lead.id, name: "Riya", email: "riya@example.com", status: "NEW" } });

    // Nothing new: nothing sent again.
    await runHooksTick(later(20_000));
    expect(calls).toHaveLength(1);
    expect(await prisma.hookDelivery.count({ where: { status: "SENT" } })).toBe(1);
  });

  it("retries with backoff and unsubscribes on 410 Gone", async () => {
    const s = await setup();
    await s.call("post", "/hooks").send({ target_url: TARGET, event: "lead.created" });
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "x1", fields: {}, createdTime: new Date() } });

    const failing = mockReceiver(500);
    const t1 = later();
    await runHooksTick(t1);
    let d = await prisma.hookDelivery.findFirstOrThrow();
    expect(d).toMatchObject({ status: "PENDING", attempts: 1, lastStatus: 500 });
    expect(d.nextAttemptAt.getTime()).toBe(t1.getTime() + 60_000);

    // Not due yet: not retried.
    await runHooksTick(new Date(t1.getTime() + 30_000));
    expect(failing.calls).toHaveLength(1);

    failing.spy.mockRestore();
    mockReceiver(410);
    await runHooksTick(new Date(t1.getTime() + 61_000));
    d = await prisma.hookDelivery.findFirstOrThrow();
    expect(d).toMatchObject({ status: "FAILED", attempts: 2, lastStatus: 410 });
    expect(await prisma.hookSubscription.findFirstOrThrow()).toMatchObject({ active: false });
  });

  it("gives up after the last retry", async () => {
    const s = await setup();
    await s.call("post", "/hooks").send({ target_url: TARGET, event: "lead.created" });
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "x1", fields: {}, createdTime: new Date() } });
    mockReceiver(503);
    let t = later().getTime();
    for (let i = 0; i < 6; i++) {
      await runHooksTick(new Date(t));
      t += 7 * 3_600_000;
    }
    expect(await prisma.hookDelivery.findFirstOrThrow()).toMatchObject({ status: "FAILED", attempts: 6 });
  });

  it("a revoked key switches its subscriptions off; workspace subscriptions only see that workspace", async () => {
    const s = await setup();
    const other = await createWorkspace(s.org.id);
    await s.call("post", "/hooks").send({ target_url: TARGET, event: "lead.created", workspace_id: s.workspace.id });
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: other.id, externalId: "elsewhere", fields: {}, createdTime: new Date() } });
    mockReceiver(200);
    expect((await runHooksTick(later())).created).toBe(0);
    await prisma.apiKey.update({ where: { id: s.key.id }, data: { revokedAt: new Date() } });
    await runHooksTick(later(20_000));
    expect(await prisma.hookSubscription.findFirstOrThrow()).toMatchObject({ active: false });
  });

  it("picks up status changes, won leads, sent conversions and alerts (one per alert, not per recipient)", async () => {
    const s = await setup();
    for (const event of ["lead.status_changed", "lead.won", "conversion.sent", "alert.fired"]) await s.call("post", "/hooks").send({ target_url: TARGET, event });
    const lead = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "x1", fields: {}, createdTime: new Date(), createdAt: new Date(Date.now() - 60_000), email: "w@example.com" } });
    expect((await s.call("patch", `/leads/${lead.id}/status`).send({ status: "WON", value: 50000 })).status).toBe(200);

    const { connection } = await createConnection(s.org.id, { workspaceId: s.workspace.id });
    const dest = await prisma.conversionDestination.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "META", connectionId: connection.id, datasetId: "1", mappings: {}, enabled: true } });
    await prisma.conversionEvent.create({ data: { destinationId: dest.id, workspaceId: s.workspace.id, leadId: lead.id, stage: "WON", eventId: "e1", eventName: "Purchase", eventTime: new Date(), status: "SENT", sentAt: new Date(), matchKeys: ["email"], payload: { custom_data: { value: 50000, currency: "INR" } } } });

    const second = await createUser();
    await prisma.membership.create({ data: { orgId: s.org.id, userId: second.id, role: "ADMIN" } });
    const at = new Date();
    await prisma.notification.createMany({ data: [s.owner.id, second.id].map((userId) => ({ orgId: s.org.id, userId, workspaceId: s.workspace.id, type: "anomaly", title: "Spend spiked", createdAt: at })) });

    const { calls } = mockReceiver(200);
    await runHooksTick(later());
    const byEvent = Object.groupBy(calls.map((c) => JSON.parse(c.body)), (p: { event: string }) => p.event);
    expect(byEvent["lead.status_changed"]).toHaveLength(1);
    expect(byEvent["lead.won"]![0].data).toMatchObject({ id: lead.id, status: "WON", value: 50000 });
    expect(byEvent["conversion.sent"]![0].data).toMatchObject({ lead_id: lead.id, platform: "META", event_name: "Purchase", value: 50000, currency: "INR" });
    expect(byEvent["alert.fired"]).toHaveLength(1);
    expect(byEvent["alert.fired"]![0].data).toMatchObject({ type: "anomaly", title: "Spend spiked" });
  });
});

describe("polling triggers and actions", () => {
  it("lists recent events newest first", async () => {
    const s = await setup();
    for (const [i, name] of ["First", "Second"].entries()) {
      await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: name, name, fields: {}, createdTime: new Date(), createdAt: new Date(Date.now() - (2 - i) * 1000) } });
    }
    const res = await s.call("get", "/events/lead.created").query({ limit: 10 });
    expect(res.status).toBe(200);
    expect(res.body.data.map((l: { name: string }) => l.name)).toEqual(["Second", "First"]);
    expect(res.body.data[0].id).toMatch(/^lead\.created:/);
    expect((await s.call("get", "/events/lead.deleted")).status).toBe(404);
    expect((await s.call("get", "/events/lead.created").query({ workspace_id: "nope" })).status).toBe(404);
  });

  it("creates a lead, updates it on a re-send, and validates", async () => {
    const s = await setup();
    const url = `/workspaces/${s.workspace.id}/leads`;
    const first = await s.call("post", url).send({ name: "Asha", email: "asha@example.com", phone: "+91 98765 43210", campaign: "Diwali" });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ outcome: "created", lead: { name: "Asha", email: "asha@example.com", campaign_name: "Diwali", status: "NEW" } });
    const again = await s.call("post", url).send({ email: "asha@example.com", status: "contacted" });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ outcome: "updated", lead: { id: first.body.lead.id, status: "CONTACTED" } });
    expect(await prisma.leadSource.count({ where: { workspaceId: s.workspace.id, kind: "API" } })).toBe(1);
    expect((await s.call("post", url).send({ note: "no contact" })).status).toBe(422);
    expect((await s.call("post", url).send([1])).status).toBe(422);
    const other = await setup();
    expect((await other.call("post", url).send({ email: "x@example.com" })).status).toBe(404);
  });

  it("updates a lead's status with an audit entry, and refuses other organizations' leads", async () => {
    const s = await setup();
    const lead = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "x1", fields: {}, createdTime: new Date() } });
    const res = await s.call("patch", `/leads/${lead.id}/status`).send({ status: "QUALIFIED", note: "Called back" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ changed: ["status", "note"], lead: { status: "QUALIFIED", note: "Called back" } });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "lead.status_changed", entityId: lead.id } });
    expect(audit.changes).toMatchObject({ status: { from: "NEW", to: "QUALIFIED" }, via: { to: "API key Zapier" } });
    expect((await s.call("patch", `/leads/${lead.id}/status`).send({ status: "MAYBE" })).status).toBe(422);
    const other = await setup();
    expect((await other.call("patch", `/leads/${lead.id}/status`).send({ status: "WON" })).status).toBe(404);
  });
});
