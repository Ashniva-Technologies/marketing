/**
 * Web Push: devices subscribe and unsubscribe, users pick which alerts come as push,
 * and notify() (plus "new lead") sends an RFC 8291-encrypted message only to the right devices.
 */
import { createDecipheriv, createECDH, createHmac } from "node:crypto";
import { b64url, encryptSecret, evaluateRule, generateVapidKeys, notify, pushNewLeads, todayIn, webPushTransport } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser, createWorkspace } from "../helpers/factories";

const realFetch = webPushTransport.fetch;
let sent: { url: string; headers: Record<string, string>; body: Buffer }[] = [];
let answer = 201;

beforeEach(async () => {
  await resetDb();
  const keys = generateVapidKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.VAPID_SUBJECT = "mailto:ops@example.test";
  sent = [];
  answer = 201;
  webPushTransport.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: Buffer.from(init.body as Uint8Array) });
    return new Response(null, { status: answer });
  }) as typeof fetch;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  webPushTransport.fetch = realFetch;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
  vi.restoreAllMocks();
});

/** A browser: its key pair and auth secret, and what it would send to /api/push/subscriptions. */
function browser(id = Math.random().toString(36).slice(2)) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = Buffer.from(Array.from({ length: 16 }, (_, i) => (i * 7 + id.length) & 255));
  return {
    ecdh,
    auth,
    subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: b64url.encode(ecdh.getPublicKey()), auth: b64url.encode(auth) } },
  };
}

/** Decrypts a push body the way the browser does (RFC 8291). */
function decrypt(body: Buffer, b: ReturnType<typeof browser>) {
  const salt = body.subarray(0, 16);
  const asPublic = body.subarray(21, 21 + body[20]!);
  const ct = body.subarray(21 + body[20]!);
  const h = (k: Buffer, d: Buffer) => createHmac("sha256", k).update(d).digest();
  const ikm = h(h(b.auth, b.ecdh.computeSecret(asPublic)), Buffer.concat([Buffer.from("WebPush: info\0"), b.ecdh.getPublicKey(), asPublic, Buffer.from([1])]));
  const prk = h(salt, ikm);
  const d = createDecipheriv("aes-128-gcm", h(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16), h(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12));
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
}

describe("devices and preferences", () => {
  it("reports when push isn't set up on the server", async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    const user = await createUser();
    const api = await as(user);
    expect((await api.get("/api/push")).body).toMatchObject({ configured: false, publicKey: null });
    expect((await api.post("/api/push/subscriptions").send(browser().subscription)).status).toBe(503);
  });

  it("subscribing turns on every alert type; the user can then narrow them and remove devices", async () => {
    const user = await createUser();
    const api = await as(user);
    const status = await api.get("/api/push");
    expect(status.body).toMatchObject({ configured: true, publicKey: process.env.VAPID_PUBLIC_KEY, types: [], devices: [] });

    const b = browser();
    const sub = await api.post("/api/push/subscriptions").send(b.subscription);
    expect(sub.status).toBe(201);
    expect(sub.body.types).toEqual(["newLead", "leadAssigned", "slaBreach", "adPaused", "budgetAlert", "anomaly", "clientWork"]);
    expect(sub.body.devices).toHaveLength(1);
    expect(sub.body.devices[0].current).toBe(true);

    const narrowed = await api.put("/api/push/preferences").send({ types: ["newLead", "anomaly"] });
    expect(narrowed.body.types).toEqual(["newLead", "anomaly"]);
    expect((await api.put("/api/push/preferences").send({ types: ["nope"] })).status).toBe(422);
    // A second subscribe keeps the user's choice.
    await api.post("/api/push/subscriptions").send(browser().subscription);
    expect((await api.get("/api/push")).body.types).toEqual(["newLead", "anomaly"]);

    expect((await api.delete("/api/push/subscriptions").send({ endpoint: b.subscription.endpoint })).status).toBe(204);
    expect(await prisma.pushSubscription.count({ where: { userId: user.id } })).toBe(1);
  });

  it("refuses endpoints that aren't a known push service (no SSRF)", async () => {
    const api = await as(await createUser());
    const b = browser();
    for (const endpoint of ["https://127.0.0.1/x", "http://fcm.googleapis.com/x", "https://internal.example/x"]) {
      expect((await api.post("/api/push/subscriptions").send({ ...b.subscription, endpoint })).status).toBe(400);
    }
    expect((await api.post("/api/push/subscriptions").send({ ...b.subscription, keys: { p256dh: "short", auth: "x" } })).status).toBe(422);
  });

  it("a user can't remove someone else's device", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const b = browser();
    await (await as(alice)).post("/api/push/subscriptions").send(b.subscription);
    const own = await prisma.pushSubscription.findFirstOrThrow({ where: { userId: alice.id } });
    await (await as(bob)).delete("/api/push/subscriptions").send({ id: own.id });
    await (await as(bob)).delete("/api/push/subscriptions").send({ endpoint: b.subscription.endpoint });
    expect(await prisma.pushSubscription.count({ where: { userId: alice.id } })).toBe(1);
  });

  it("a test notification reaches the device", async () => {
    const user = await createUser();
    const api = await as(user);
    const b = browser();
    await api.post("/api/push/subscriptions").send(b.subscription);
    const res = await api.post("/api/push/test");
    expect(res.body).toEqual({ sent: 1, devices: 1 });
    expect(decrypt(sent[0]!.body, b)).toMatchObject({ title: "Test notification" });
  });
});

describe("notify() as a push channel", () => {
  it("sends opted-in alerts, encrypted, to the members' devices only", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const optedOut = await createUser();
    await addMember(org.id, optedOut, "ADMIN");
    const ownerBrowser = browser("owner");
    const otherBrowser = browser("other");
    await (await as(owner)).post("/api/push/subscriptions").send(ownerBrowser.subscription);
    await (await as(optedOut)).post("/api/push/subscriptions").send(otherBrowser.subscription);
    await (await as(optedOut)).put("/api/push/preferences").send({ types: ["newLead"] });

    await notify({ orgId: org.id, workspaceId: workspace.id, type: "anomaly.spend_spike", title: "Spend jumped on Diwali Sale", body: "3x the usual", link: `/w/${workspace.id}/campaigns`, roles: ["OWNER", "ADMIN"] });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(ownerBrowser.subscription.endpoint);
    expect(sent[0]!.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(sent[0]!.headers.Authorization).toMatch(/^vapid t=.+, k=/);
    expect(decrypt(sent[0]!.body, ownerBrowser)).toEqual({ title: "Spend jumped on Diwali Sale", body: "3x the usual", url: `/w/${workspace.id}/campaigns`, tag: "anomaly.spend_spike" });
    expect((await prisma.pushSubscription.findFirstOrThrow({ where: { userId: owner.id } })).lastSuccessAt).not.toBeNull();
  });

  it("types outside the push list (digests, sync…) never go to push", async () => {
    const owner = await createUser();
    const { org } = await createOrg(owner);
    await (await as(owner)).post("/api/push/subscriptions").send(browser().subscription);
    await notify({ orgId: org.id, type: "digest.daily", title: "Yesterday", roles: ["OWNER"] });
    await notify({ orgId: org.id, type: "integration.sync_failed", title: "Sync failed", roles: ["OWNER"] });
    expect(sent).toHaveLength(0);
    await notify({ orgId: org.id, type: "spend.budget_alert", title: "80% of budget", roles: ["OWNER"] });
    expect(sent).toHaveLength(1);
  });

  it("a device the push service says is gone is deleted", async () => {
    const owner = await createUser();
    const { org } = await createOrg(owner);
    await (await as(owner)).post("/api/push/subscriptions").send(browser().subscription);
    answer = 410;
    await notify({ orgId: org.id, type: "site.ads_paused", title: "Ads paused", roles: ["OWNER"] });
    expect(sent).toHaveLength(1);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it("new leads push to the people who can open that workspace", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const elsewhere = await createWorkspace(org.id);
    const insideManager = await createUser();
    const outsideManager = await createUser();
    const client = await createUser();
    await addMember(org.id, insideManager, "MANAGER", [workspace.id]);
    await addMember(org.id, outsideManager, "MANAGER", [elsewhere.id]);
    await addMember(org.id, client, "CLIENT", [workspace.id]);
    for (const u of [owner, insideManager, outsideManager, client]) await (await as(u)).post("/api/push/subscriptions").send(browser(u.id).subscription);

    await pushNewLeads({ orgId: org.id, workspaceId: workspace.id }, 1, { name: "Riya", campaignName: "Diwali" });
    const urls = sent.map((s) => s.url).sort();
    expect(urls).toEqual([`https://fcm.googleapis.com/fcm/send/${insideManager.id}`, `https://fcm.googleapis.com/fcm/send/${owner.id}`].sort());
    expect(sent[0]!.headers.Urgency).toBe("high");
  });

  it("a lead sent in by a CRM triggers the new-lead push", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    await (await as(owner)).post("/api/push/subscriptions").send(browser().subscription);
    const { ingestLeads } = await import("@ashniva/core");
    const source = await prisma.leadSource.create({ data: { orgId: org.id, workspaceId: workspace.id, name: "Website", keyHash: "h".repeat(64), keyPrefix: "lk_live_x" } });
    await ingestLeads(source, [{ name: "Riya", email: "riya@example.test", id: "crm-1" }]);
    expect(sent.length).toBe(1);
  });
});

describe("a rule that pauses ads", () => {
  /** An owner who wants only "Ads paused", and one campaign that the rule will catch. */
  async function setup(actions: { type: string }[]) {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const api = await as(owner);
    const b = browser();
    await api.post("/api/push/subscriptions").send(b.subscription);
    await api.put("/api/push/preferences").send({ types: ["adPaused"] });
    const connection = await prisma.platformConnection.create({ data: { orgId: org.id, platform: "META", mode: "DEMO", externalUserId: "sample-meta", accessTokenEnc: encryptSecret("x") } });
    const account = await prisma.adAccount.create({ data: { orgId: org.id, connectionId: connection.id, platform: "META", externalId: "demo-meta-1", name: "Meta", currency: "INR", status: "ACTIVE", workspaceId: workspace.id } });
    const campaign = await prisma.campaign.create({ data: { adAccountId: account.id, platform: "META", externalId: "c1", name: "Costly", status: "ACTIVE", dailyBudget: 1000, raw: {} } });
    await prisma.metricDaily.create({ data: { date: new Date(`${todayIn("Asia/Kolkata")}T00:00:00Z`), level: "CAMPAIGN", entityId: campaign.id, adAccountId: account.id, campaignId: campaign.id, platform: "META", impressions: 1000, clicks: 100, spend: 1000, conversions: 2, conversionValue: 0 } });
    const rule = await prisma.rule.create({ data: { orgId: org.id, workspaceId: workspace.id, name: "Stop costly", scope: {}, conditionLogic: "ALL", conditions: [{ metric: "cpa", operator: "gt", value: 200 }], actions, lookbackDays: 3, cooldownHours: 24, createdById: owner.id } });
    return { rule, campaign, browser: b };
  }

  for (const [name, actions] of [["with a Notify step", [{ type: "PAUSE" }, { type: "NOTIFY" }]], ["without one", [{ type: "PAUSE" }]]] as const) {
    it(`pushes "Ads paused" ${name}`, async () => {
      const { rule, campaign, browser: b } = await setup([...actions]);
      await evaluateRule(rule.id);
      expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).status).toBe("PAUSED");
      expect(sent).toHaveLength(1);
      expect(decrypt(sent[0]!.body, b).title).toContain("Stop costly");
    });
  }

  it("says nothing for a preview", async () => {
    const { rule } = await setup([{ type: "PAUSE" }]);
    await evaluateRule(rule.id, { dryRun: true });
    expect(sent).toHaveLength(0);
  });
});
