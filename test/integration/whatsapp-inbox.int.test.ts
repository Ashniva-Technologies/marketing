/**
 * WhatsApp inbox and click-to-WhatsApp ads: connecting a number, Meta's verify request and signed webhooks, chats and
 * leads made from them (with the ad from the referral), replies inside and outside the 24-hour window, delivery
 * statuses, the first contact, and click-to-WhatsApp conversions through the outbox as business messaging events.
 * Meta's Graph API is a fetch stub; nothing leaves the test.
 */
import { createHmac } from "node:crypto";
import { deliverConversion } from "@ashniva/core";
import { DEFAULT_CONVERSION_MAPPINGS, DEFAULT_LEAD_SETTINGS } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

const APP_SECRET = "0123456789abcdef0123456789abcdef";
const PHONE_ID = "109876543210987";
const WABA = "102290129340398";
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ messaging_product: "whatsapp", messages: [{ id: `wamid.out${fetchMock.mock.calls.length}` }] }), { status: 200 });
    return new Response(JSON.stringify({ display_phone_number: "15550783881", verified_name: "Acme Homes" }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  const manager = await createUser({ name: "Meena" });
  const analyst = await createUser();
  await addMember(org.id, manager, "MANAGER", [workspace.id]);
  await addMember(org.id, analyst, "ANALYST", [workspace.id]);
  const base = `/api/workspaces/${workspace.id}`;
  const client = await as(owner);
  const res = await client.put(`${base}/whatsapp/account`).send({ phoneNumberId: PHONE_ID, accessToken: "EAAG-test-token-0123456789", appSecret: APP_SECRET });
  expect(res.status).toBe(201);
  fetchMock.mockClear();
  return { owner, manager, analyst, org, workspace, base, client, path: res.body.webhookPath as string, verifyToken: res.body.verifyToken as string };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const sign = (body: string) => `sha256=${createHmac("sha256", APP_SECRET).update(body).digest("hex")}`;
const post = async (s: Setup, payload: unknown, signature?: string) => {
  const body = JSON.stringify(payload);
  return (await anon()).post(s.path).set("Content-Type", "application/json").set("X-Hub-Signature-256", signature ?? sign(body)).send(body);
};

const referral = (adId: string) => ({
  source_url: "https://fb.me/3cr4Wqqkv",
  source_id: adId,
  source_type: "ad",
  body: "Summer Succulents are here!",
  headline: "Chat with us",
  media_type: "image",
  ctwa_clid: "Aff-n8ZTODiE79d22KtAwQKj9e_mIEOOj27vDVwFjN80dp4",
});
const inbound = (opts: { id: string; from?: string; text?: string; at?: number; referral?: unknown; phoneId?: string }) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: WABA,
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "15550783881", phone_number_id: opts.phoneId ?? PHONE_ID },
            contacts: [{ profile: { name: "Sheena Nelson" }, wa_id: opts.from ?? "919876501234" }],
            messages: [
              { from: opts.from ?? "919876501234", id: opts.id, timestamp: String(Math.floor((opts.at ?? Date.now()) / 1000)), type: "text", text: { body: opts.text ?? "Is the 2BHK available?" }, ...(opts.referral ? { referral: opts.referral } : {}) },
            ],
          },
        },
      ],
    },
  ],
});
const status = (id: string, value: string, errors?: unknown[]) => ({
  object: "whatsapp_business_account",
  entry: [{ id: WABA, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: PHONE_ID }, statuses: [{ id, status: value, timestamp: "1750263773", recipient_id: "919876501234", ...(errors ? { errors } : {}) }] } }] }],
});

describe("connecting a number", () => {
  it("checks the ID and token with Meta, keeps secrets encrypted and shows the webhook details once", async () => {
    const s = await setup();
    const account = await prisma.whatsAppAccount.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(s.path).toMatch(/^\/api\/inbound\/whatsapp\/wa_live_/);
    expect(JSON.stringify(account)).not.toContain(APP_SECRET);
    expect(JSON.stringify(account)).not.toContain(s.verifyToken);
    expect(account.displayPhone).toBe("15550783881");
    const shown = await s.client.get(`${s.base}/whatsapp/account`);
    expect(shown.body).toMatchObject({ connected: true, phoneNumberId: PHONE_ID });
    expect(shown.body.verifyToken).toBeUndefined();

    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ error: { message: "Invalid OAuth access token.", code: 190 } }), { status: 401 }));
    const bad = await s.client.put(`${s.base}/whatsapp/account`).send({ accessToken: "EAAG-wrong-token-0123456789" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toContain("Invalid OAuth access token");

    // Only owners and admins connect numbers.
    expect((await (await as(s.manager)).put(`${s.base}/whatsapp/account`).send({ rotateWebhook: true })).status).toBe(403);
    const rotated = await s.client.put(`${s.base}/whatsapp/account`).send({ rotateWebhook: true });
    expect(rotated.body.webhookPath).not.toBe(s.path);
    expect((await (await anon()).get(s.path).query({ "hub.mode": "subscribe", "hub.verify_token": s.verifyToken, "hub.challenge": "x" })).status).toBe(403);
  });

  it("can take the number and token from a WhatsApp alert channel", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const { encryptSecret } = await import("@ashniva/core");
    const hook = await prisma.alertWebhook.create({
      data: { orgId: org.id, name: "Alerts", kind: "WHATSAPP", urlEnc: encryptSecret(JSON.stringify({ phoneNumberId: "222333444555", to: ["919800000000"], template: "ashniva_alert", language: "en" })), urlHint: "WhatsApp", secretEnc: encryptSecret("alert-token") },
    });
    const res = await (await as(owner)).put(`/api/workspaces/${workspace.id}/whatsapp/account`).send({ fromChannelId: hook.id, appSecret: APP_SECRET });
    expect(res.status).toBe(201);
    expect(res.body.phoneNumberId).toBe("222333444555");
    expect(String(fetchMock.mock.calls[0]![0])).toContain("/222333444555?fields=");
    expect((fetchMock.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer alert-token" });
  });
});

describe("the webhook", () => {
  it("answers Meta's verify request only with the right token", async () => {
    const s = await setup();
    const ok = await (await anon()).get(s.path).query({ "hub.mode": "subscribe", "hub.verify_token": s.verifyToken, "hub.challenge": "1158201444" });
    expect(ok.status).toBe(200);
    expect(ok.text).toBe("1158201444");
    expect((await (await anon()).get(s.path).query({ "hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "1" })).status).toBe(403);
    expect((await (await anon()).get("/api/inbound/whatsapp/wa_live_unknown").query({ "hub.mode": "subscribe", "hub.verify_token": s.verifyToken, "hub.challenge": "1" })).status).toBe(403);
  });

  it("refuses calls without the app secret's signature", async () => {
    const s = await setup();
    expect((await post(s, inbound({ id: "wamid.1" }), "sha256=00")).status).toBe(401);
    const body = JSON.stringify(inbound({ id: "wamid.1" }));
    expect((await (await anon()).post(s.path).set("Content-Type", "application/json").send(body)).status).toBe(401);
    expect((await (await anon()).post("/api/inbound/whatsapp/wa_live_nope").set("X-Hub-Signature-256", sign(body)).send(body)).status).toBe(404);
    expect(await prisma.whatsAppMessage.count()).toBe(0);
  });

  it("makes a lead from a click-to-WhatsApp chat, credited to the ad, and stores each message once", async () => {
    const s = await setup();
    const { adAccount } = await createConnection(s.org.id, { workspaceId: s.workspace.id });
    const c = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c-1", name: "Succulents CTWA", status: "ACTIVE" } });
    const g = await prisma.adGroup.create({ data: { adAccountId: adAccount.id, campaignId: c.id, externalId: "g-1", name: "Pune 25-45", status: "ACTIVE" } });
    const ad = await prisma.ad.create({ data: { adAccountId: adAccount.id, campaignId: c.id, adGroupId: g.id, externalId: "120226305854810726", name: "Summer ad", status: "ACTIVE" } });
    await s.client.put(`${s.base}/lead-settings`).send({ ...DEFAULT_LEAD_SETTINGS, routingEnabled: true });
    await s.client.post(`${s.base}/lead-routing/rules`).send({ name: "All", conditions: [{ field: "source", op: "equals", value: "whatsapp" }], userIds: [s.manager.id] });

    const res = await post(s, inbound({ id: "wamid.in1", referral: referral("120226305854810726") }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ messages: 1, leads: 1 });
    expect((await post(s, inbound({ id: "wamid.in1", referral: referral("120226305854810726") }))).body).toMatchObject({ messages: 0, leads: 0 });

    const lead = await prisma.lead.findFirstOrThrow();
    expect(lead).toMatchObject({
      platform: "META",
      source: "whatsapp",
      formName: "Click-to-WhatsApp ad",
      name: "Sheena Nelson",
      phone: "+919876501234",
      campaignId: c.id,
      adGroupId: g.id,
      adId: ad.id,
      campaignName: "Succulents CTWA",
      ctwaClid: "Aff-n8ZTODiE79d22KtAwQKj9e_mIEOOj27vDVwFjN80dp4",
      assignedToId: s.manager.id,
      quality: "VALID",
      fields: { "First message": ["Is the 2BHK available?"], "Ad headline": ["Chat with us"], "Ad link": ["https://fb.me/3cr4Wqqkv"] },
    });
    // No instant reply goes back to someone who wrote in; the account learned its WhatsApp Business Account id.
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await prisma.whatsAppAccount.findFirstOrThrow()).wabaId).toBe(WABA);

    // A second message from the same person joins the chat; no second lead.
    await post(s, inbound({ id: "wamid.in2", text: "Price?" }));
    expect(await prisma.lead.count()).toBe(1);
    const list = await s.client.get(`${s.base}/whatsapp/conversations`);
    expect(list.body).toMatchObject([{ waId: "919876501234", profileName: "Sheena Nelson", leadId: lead.id, unread: 2, lastMessageText: "Price?", ad: { id: "120226305854810726", headline: "Chat with us", campaignName: "Succulents CTWA" } }]);
    expect(list.body[0].windowOpenUntil).not.toBeNull();
    const thread = await s.client.get(`${s.base}/whatsapp/conversations/${list.body[0].id}/messages`);
    expect(thread.body.map((m: { text: string }) => m.text)).toEqual(["Is the 2BHK available?", "Price?"]);
    expect((await s.client.get(`${s.base}/whatsapp/conversations`)).body[0].unread).toBe(0);
    // Numbers of other phone numbers on the same app are not this account's.
    await post(s, inbound({ id: "wamid.other", phoneId: "999999999", from: "919811100000" }));
    expect(await prisma.whatsAppConversation.count()).toBe(1);
  });

  it("links a chat to the lead who already filled a form instead of adding another", async () => {
    const s = await setup();
    const existing = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "crm:x:1", name: "Sheena", phone: "098765 01234", fields: {}, createdTime: new Date() } });
    const res = await post(s, inbound({ id: "wamid.f1", referral: referral("1") }));
    expect(res.body.leads).toBe(0);
    expect(await prisma.lead.count()).toBe(1);
    expect(await prisma.whatsAppConversation.findFirst()).toMatchObject({ leadId: existing.id });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: existing.id } })).ctwaClid).toBe(referral("1").ctwa_clid);
  });
});

describe("replying", () => {
  it("sends free text within 24 hours, a template after, and records the first contact and statuses", async () => {
    const s = await setup();
    await post(s, inbound({ id: "wamid.r1" }));
    const conv = await prisma.whatsAppConversation.findFirstOrThrow();
    const lead = await prisma.lead.findFirstOrThrow();
    const manager = await as(s.manager);

    const sent = await manager.post(`${s.base}/whatsapp/conversations/${conv.id}/messages`).send({ text: "Yes! Want a site visit on Saturday?" });
    expect(sent.status).toBe(201);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`https://graph.facebook.com/v27.0/${PHONE_ID}/messages`);
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: "+919876501234", type: "text", text: { preview_url: false, body: "Yes! Want a site visit on Saturday?" } });
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer EAAG-test-token-0123456789" });
    expect(await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ firstContactVia: "whatsapp" });

    // Delivered, read, then a late "delivered" that must not move it back.
    const out = await prisma.whatsAppMessage.findFirstOrThrow({ where: { direction: "out" } });
    await post(s, status(out.waMessageId!, "delivered"));
    await post(s, status(out.waMessageId!, "read"));
    await post(s, status(out.waMessageId!, "delivered"));
    expect((await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: out.id } })).status).toBe("read");

    // 25 hours later the window is shut: only a template may go.
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { lastInboundAt: new Date(Date.now() - 25 * 3600_000) } });
    const late = await manager.post(`${s.base}/whatsapp/conversations/${conv.id}/messages`).send({ text: "Hello?" });
    expect(late.status).toBe(400);
    expect(late.body.error.message).toContain("template");
    const tpl = await manager.post(`${s.base}/whatsapp/conversations/${conv.id}/messages`).send({ template: "site_visit_reminder", language: "en", params: ["Saturday"] });
    expect(tpl.status).toBe(201);
    const failed = await prisma.whatsAppMessage.findFirstOrThrow({ where: { templateName: "site_visit_reminder" } });
    await post(s, status(failed.waMessageId!, "failed", [{ code: 131026, title: "Message undeliverable", message: "Message undeliverable" }]));
    expect(await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: failed.id } })).toMatchObject({ status: "failed", error: "Message undeliverable" });

    // Analysts read the inbox but don't write.
    const analyst = await as(s.analyst);
    expect((await analyst.get(`${s.base}/whatsapp/conversations/${conv.id}/messages`)).status).toBe(200);
    expect((await analyst.post(`${s.base}/whatsapp/conversations/${conv.id}/messages`).send({ text: "hi" })).status).toBe(403);
  });

  it("writes to a lead from a form with a template, and refuses free text before they wrote", async () => {
    const s = await setup();
    const lead = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "crm:x:2", name: "Ravi", phone: "98111 22334", fields: {}, createdTime: new Date() } });
    expect((await s.client.post(`${s.base}/leads/${lead.id}/whatsapp`).send({ text: "Hi" })).status).toBe(400);
    const res = await s.client.post(`${s.base}/leads/${lead.id}/whatsapp`).send({ template: "lead_follow_up" });
    expect(res.status).toBe(201);
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toMatchObject({ to: "+919811122334", type: "template", template: { name: "lead_follow_up", language: { code: "en" } } });
    expect((await s.client.get(`${s.base}/whatsapp/conversations?leadId=${lead.id}`)).body).toMatchObject([{ id: res.body.conversationId, waId: "919811122334" }]);
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ error: { message: "(#131030) Recipient phone number not in allowed list", code: 131030 } }), { status: 400 }));
    const fail = await s.client.post(`${s.base}/leads/${lead.id}/whatsapp`).send({ template: "lead_follow_up" });
    expect(fail.status).toBe(502);
    expect(fail.body.error.message).toContain("131030");
  });
});

describe("click-to-WhatsApp conversions", () => {
  it("goes to Meta through the outbox as a business messaging event with the click id", async () => {
    const s = await setup();
    const { connection } = await createConnection(s.org.id, { workspaceId: s.workspace.id, mode: "DEMO" });
    expect((await s.client.put(`${s.base}/conversions/destination`).send({ connectionId: connection.id, datasetId: "123456789012", mappings: DEFAULT_CONVERSION_MAPPINGS, privacyAccepted: true })).status).toBe(200);
    expect((await s.client.post(`${s.base}/conversions/toggle`).send({ enabled: true })).status).toBe(200);

    await post(s, inbound({ id: "wamid.c1", referral: referral("1") }));
    const lead = await prisma.lead.findFirstOrThrow();
    const row = await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: lead.id } });
    expect(row).toMatchObject({ stage: "NEW", eventName: "LeadSubmitted", matchKeys: ["ctwa_clid"], status: "QUEUED" });
    expect(row.payload).toMatchObject({
      event_name: "LeadSubmitted",
      action_source: "business_messaging",
      messaging_channel: "whatsapp",
      user_data: { ctwa_clid: referral("1").ctwa_clid, whatsapp_business_account_id: WABA },
    });
    expect(JSON.stringify(row.payload)).not.toContain("9876501234");

    // Contacted has no business messaging event; Qualified goes as QualifiedLead.
    await s.client.patch(`${s.base}/leads/${lead.id}`).send({ status: "CONTACTED" });
    await s.client.patch(`${s.base}/leads/${lead.id}`).send({ status: "QUALIFIED" });
    const rows = await prisma.conversionEvent.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => r.eventName)).toEqual(["LeadSubmitted", "QualifiedLead"]);
    expect(await deliverConversion(row.id)).toBe("SENT");
  });
});
