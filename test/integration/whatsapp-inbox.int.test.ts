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
/** Distinct wamids for sent messages */
let sent = 0;

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ messaging_product: "whatsapp", messages: [{ id: `wamid.out${++sent}` }] }), { status: 200 });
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
    const account = await prisma.whatsAppAccount.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(account.isDefault).toBe(true);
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

const TEMPLATES = {
  data: [
    {
      name: "site_visit_reminder",
      language: "en",
      status: "APPROVED",
      category: "UTILITY",
      id: "594425479261596",
      components: [
        { type: "HEADER", format: "TEXT", text: "Site visit" },
        { type: "BODY", text: "Hi {{1}}, your visit is on {{2}}.", example: { body_text: [["Asha", "Saturday"]] } },
        { type: "FOOTER", text: "Acme Homes" },
        { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Reschedule" }] },
      ],
    },
  ],
  paging: { cursors: { before: "MAZDZD", after: "MjQZD" } },
};

/** Graph API stub that knows templates, media look-ups, downloads and uploads. */
function graph(opts: { mediaUrl?: string; mime?: string; size?: number; bytes?: Buffer } = {}) {
  return async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/message_templates")) return new Response(JSON.stringify(TEMPLATES), { status: 200 });
    if (u.endsWith("/media") && init?.method === "POST") return new Response(JSON.stringify({ id: "4490709327384033" }), { status: 200 });
    if (init?.method === "POST") return new Response(JSON.stringify({ messaging_product: "whatsapp", messages: [{ id: `wamid.g${++sent}` }] }), { status: 200 });
    if (u.includes("/1003383421387256?") || u.includes("/2003383421387256?")) {
      return new Response(JSON.stringify({ messaging_product: "whatsapp", url: opts.mediaUrl ?? "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1003383421387256", mime_type: opts.mime ?? "image/jpeg", sha256: "abc", file_size: opts.size ?? 4, id: "1003383421387256" }), { status: 200 });
    }
    if (u.startsWith("https://lookaside.fbsbx.com/")) return new Response(new Uint8Array(opts.bytes ?? Buffer.from([0xff, 0xd8, 0xff, 0xe0])), { status: 200, headers: { "Content-Type": opts.mime ?? "image/jpeg" } });
    return new Response(JSON.stringify({ display_phone_number: "15550783881", verified_name: "Acme Homes" }), { status: 200 });
  };
}

const inboundOf = (message: Record<string, unknown>, phoneId = PHONE_ID) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: WABA,
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "15550783881", phone_number_id: phoneId },
            contacts: [{ profile: { name: "Sheena Nelson" }, wa_id: "919876501234" }],
            messages: [{ from: "919876501234", timestamp: String(Math.floor(Date.now() / 1000)), ...message }],
          },
        },
      ],
    },
  ],
});

describe("template text", () => {
  it("stores the approved template's full text with the values sent, from a cache", async () => {
    const s = await setup();
    fetchMock.mockImplementation(graph());
    await post(s, inbound({ id: "wamid.t1" })); // the account learns its WhatsApp Business Account id
    const conv = await prisma.whatsAppConversation.findFirstOrThrow();
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { lastInboundAt: new Date(Date.now() - 25 * 3600_000) } });

    const res = await s.client.post(`${s.base}/whatsapp/conversations/${conv.id}/messages`).send({ template: "site_visit_reminder", language: "en", params: ["Sheena", "Saturday"] });
    expect(res.status).toBe(201);
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    // Sent first, then the template looked up; the token goes only to the Graph API.
    expect(urls[0]).toBe(`https://graph.facebook.com/v27.0/${PHONE_ID}/messages`);
    expect(urls[1]).toMatch(new RegExp(`^https://graph\\.facebook\\.com/v27\\.0/${WABA}/message_templates\\?.*status=APPROVED`));
    const thread = await s.client.get(`${s.base}/whatsapp/conversations/${conv.id}/messages`);
    expect(thread.body.at(-1)).toMatchObject({ templateName: "site_visit_reminder", templateLanguage: "en", text: "*Site visit*\n\nHi Sheena, your visit is on Saturday.\n\n_Acme Homes_" });

    // The next send uses the cache.
    fetchMock.mockClear();
    await s.client.post(`${s.base}/whatsapp/conversations/${conv.id}/messages`).send({ template: "site_visit_reminder", params: ["Ravi"] });
    expect(fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes("message_templates"))).toEqual([]);
    const texts = (await prisma.whatsAppMessage.findMany({ where: { templateName: "site_visit_reminder" } })).map((m) => m.text);
    expect(texts).toContain("*Site visit*\n\nHi Ravi, your visit is on {{2}}.\n\n_Acme Homes_");

    // An unknown template is stored with its values (as before), and the list shows the approved ones.
    await s.client.post(`${s.base}/whatsapp/conversations/${conv.id}/messages`).send({ template: "not_cached", params: ["A", "B"] });
    expect((await prisma.whatsAppMessage.findFirstOrThrow({ where: { templateName: "not_cached" } })).text).toBe("A · B");
    const account = await prisma.whatsAppAccount.findFirstOrThrow();
    const list = await s.client.get(`${s.base}/whatsapp/accounts/${account.id}/templates`);
    expect(list.body.templates).toEqual([{ name: "site_visit_reminder", language: "en", category: "UTILITY", header: "Site visit", body: "Hi {{1}}, your visit is on {{2}}.", footer: "Acme Homes", params: 2 }]);
    expect(JSON.stringify(list.body)).not.toContain("EAAG");
  });
});

describe("media", () => {
  it("stores what media, locations, contacts and replies carry, without the files", async () => {
    const s = await setup();
    fetchMock.mockImplementation(graph());
    await post(s, inboundOf({ id: "wamid.m1", type: "image", image: { caption: "My plot", mime_type: "image/jpeg", sha256: "abc", id: "1003383421387256" } }));
    await post(s, inboundOf({ id: "wamid.m2", type: "document", document: { filename: "plan.pdf", mime_type: "application/pdf", sha256: "def", id: "2003383421387256" } }));
    await post(s, inboundOf({ id: "wamid.m3", type: "audio", audio: { mime_type: "audio/ogg; codecs=opus", sha256: "x", id: "3003383421387256", voice: true } }));
    await post(s, inboundOf({ id: "wamid.m4", type: "location", location: { latitude: 18.52, longitude: 73.85, name: "Site", address: "Baner, Pune", url: "javascript:alert(1)" } }));
    await post(s, inboundOf({ id: "wamid.m5", type: "contacts", contacts: [{ name: { formatted_name: "Ravi Kumar", first_name: "Ravi" }, phones: [{ phone: "+91 98111 22334", wa_id: "919811122334", type: "MOBILE" }], org: { company: "Acme" } }] }));
    await post(s, inboundOf({ id: "wamid.m6", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "2bhk", title: "2 BHK", description: "From 60 lakh" } } }));
    const conv = await prisma.whatsAppConversation.findFirstOrThrow();
    const thread = (await s.client.get(`${s.base}/whatsapp/conversations/${conv.id}/messages`)).body as { id: string; text: string; attachment: unknown; mediaUrl: string | null }[];
    expect(thread.map((m) => m.text)).toEqual(["My plot", "plan.pdf", "Voice message", "Site, Baner, Pune", "Contact: Ravi Kumar", "2 BHK"]);
    expect(thread[0]).toMatchObject({ attachment: { kind: "media", mediaId: "1003383421387256", mimeType: "image/jpeg", caption: "My plot" }, mediaUrl: `/api/workspaces/${s.workspace.id}/whatsapp/messages/${thread[0]!.id}/media` });
    expect(thread[2]!.attachment).toMatchObject({ kind: "media", voice: true, mimeType: "audio/ogg; codecs=opus" });
    expect(thread[3]).toMatchObject({ attachment: { kind: "location", latitude: 18.52, longitude: 73.85, url: null }, mediaUrl: null });
    expect(thread[4]!.attachment).toEqual({ kind: "contacts", contacts: [{ name: "Ravi Kumar", phones: ["+91 98111 22334"], emails: [], org: "Acme" }] });
    expect(thread[5]!.attachment).toEqual({ kind: "interactive", type: "list_reply", id: "2bhk", title: "2 BHK", description: "From 60 lakh" });
    // Nothing was downloaded on arrival.
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("fbsbx"))).toBe(false);
  });

  it("streams a file from Meta to members only, with the token kept on the server and limits on size, type and host", async () => {
    const s = await setup();
    fetchMock.mockImplementation(graph());
    await post(s, inboundOf({ id: "wamid.p1", type: "image", image: { mime_type: "image/jpeg", sha256: "abc", id: "1003383421387256" } }));
    const msg = await prisma.whatsAppMessage.findFirstOrThrow();
    const path = `${s.base}/whatsapp/messages/${msg.id}/media`;
    fetchMock.mockClear();

    const ok = await (await as(s.analyst)).get(path).buffer(true);
    expect(ok.status).toBe(200);
    expect(ok.headers["content-type"]).toBe("image/jpeg");
    expect(ok.headers["content-disposition"]).toMatch(/^inline;/);
    expect(ok.headers["x-content-type-options"]).toBe("nosniff");
    expect(ok.headers["cache-control"]).toBe("private, max-age=300");
    expect(Buffer.from(ok.body as Buffer)).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    const [lookup, download] = fetchMock.mock.calls;
    expect(String(lookup![0])).toBe(`https://graph.facebook.com/v27.0/1003383421387256?phone_number_id=${PHONE_ID}`);
    expect(String(download![0])).toMatch(/^https:\/\/lookaside\.fbsbx\.com\//);
    expect((download![1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer EAAG-test-token-0123456789" });
    expect(JSON.stringify(ok.headers)).not.toContain("EAAG");

    // Signed-out people, and other workspaces, get nothing.
    expect((await (await anon()).get(path)).status).toBe(401);
    const stranger = await createUser();
    const { workspace: other } = await createOrg(stranger);
    expect((await (await as(stranger)).get(`/api/workspaces/${other.id}/whatsapp/messages/${msg.id}/media`)).status).toBe(404);

    // Too large, a type a browser could run, or a download address off Meta's hosts: refused, nothing fetched from it.
    fetchMock.mockImplementation(graph({ size: 40 * 1024 * 1024 }));
    expect((await s.client.get(path)).status).toBe(413);
    fetchMock.mockImplementation(graph({ mime: "text/html" }));
    expect((await s.client.get(path)).status).toBe(415);
    fetchMock.mockClear();
    fetchMock.mockImplementation(graph({ mediaUrl: "https://evil.example.com/steal" }));
    expect((await s.client.get(path)).status).toBe(502);
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("evil"))).toBe(false);
    // Expired at Meta.
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: { message: "Unsupported get request", code: 100 } }), { status: 400 }));
    const gone = await s.client.get(path);
    expect(gone.status).toBe(404);
    expect(gone.body.error.message).toContain("no longer has this file");
  });

  it("sends an image or a document within 24 hours, uploaded to Meta first", async () => {
    const s = await setup();
    fetchMock.mockImplementation(graph());
    await post(s, inbound({ id: "wamid.s1" }));
    const conv = await prisma.whatsAppConversation.findFirstOrThrow();
    fetchMock.mockClear();
    const manager = await as(s.manager);
    const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5e2a3c40000000049454e44ae426082", "hex");

    const res = await manager.post(`${s.base}/whatsapp/conversations/${conv.id}/media`).field("caption", "Floor plan").attach("file", PNG, { filename: "plan.png", contentType: "image/png" });
    expect(res.status).toBe(201);
    const [upload, send] = fetchMock.mock.calls;
    expect(String(upload![0])).toBe(`https://graph.facebook.com/v27.0/${PHONE_ID}/media`);
    const form = (upload![1] as RequestInit).body as FormData;
    expect(form.get("messaging_product")).toBe("whatsapp");
    expect(form.get("type")).toBe("image/png");
    expect(JSON.parse(String((send![1] as RequestInit).body))).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: "+919876501234", type: "image", image: { id: "4490709327384033", caption: "Floor plan" } });
    const stored = await prisma.whatsAppMessage.findFirstOrThrow({ where: { direction: "out" } });
    expect(stored).toMatchObject({ type: "image", text: "Floor plan", attachment: { kind: "media", mediaId: "4490709327384033", mimeType: "image/png", filename: null } });

    const pdf = await manager.post(`${s.base}/whatsapp/conversations/${conv.id}/media`).attach("file", Buffer.from("%PDF-1.4\n%test"), { filename: "price list.pdf", contentType: "application/pdf" });
    expect(pdf.status).toBe(201);
    expect(JSON.parse(String((fetchMock.mock.calls[3]![1] as RequestInit).body))).toMatchObject({ type: "document", document: { id: "4490709327384033", filename: "price list.pdf" } });

    // A fake PDF, a type WhatsApp doesn't send, analysts, and a closed window are refused.
    expect((await manager.post(`${s.base}/whatsapp/conversations/${conv.id}/media`).attach("file", Buffer.from("<html>"), { filename: "x.pdf", contentType: "application/pdf" })).status).toBe(400);
    expect((await manager.post(`${s.base}/whatsapp/conversations/${conv.id}/media`).attach("file", Buffer.from("MZ"), { filename: "x.exe", contentType: "application/x-msdownload" })).status).toBe(400);
    expect((await (await as(s.analyst)).post(`${s.base}/whatsapp/conversations/${conv.id}/media`).attach("file", PNG, { filename: "p.png", contentType: "image/png" })).status).toBe(403);
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { lastInboundAt: new Date(Date.now() - 25 * 3600_000) } });
    const late = await manager.post(`${s.base}/whatsapp/conversations/${conv.id}/media`).attach("file", PNG, { filename: "p.png", contentType: "image/png" });
    expect(late.status).toBe(400);
    expect(late.body.error.message).toContain("24 hours");
    expect(fetchMock.mock.calls).toHaveLength(4);
  });
});

describe("several numbers", () => {
  const PHONE_ID2 = "209876543210987";

  it("connects more numbers, keeps chats on the number they came in on, and filters the inbox by number", async () => {
    const s = await setup();
    const second = await s.client.post(`${s.base}/whatsapp/accounts`).send({ phoneNumberId: PHONE_ID2, accessToken: "EAAG-second-token-0123456789", appSecret: APP_SECRET, label: "Support" });
    expect(second.status).toBe(201);
    expect(second.body).toMatchObject({ isDefault: false, label: "Support", webhookPath: expect.stringMatching(/^\/api\/inbound\/whatsapp\/wa_live_/) });
    expect((await s.client.post(`${s.base}/whatsapp/accounts`).send({ phoneNumberId: PHONE_ID2, accessToken: "EAAG-second-token-0123456789", appSecret: APP_SECRET })).status).toBe(409);
    expect((await (await as(s.manager)).post(`${s.base}/whatsapp/accounts`).send({ phoneNumberId: "309876543210987", accessToken: "EAAG-x-token-0123456789", appSecret: APP_SECRET })).status).toBe(403);

    // One Meta app calls one address: the second number's chat arrives at the first's address and is stored on the second.
    await post(s, inbound({ id: "wamid.n1" }));
    await post(s, inbound({ id: "wamid.n2", phoneId: PHONE_ID2 }));
    const all = (await s.client.get(`${s.base}/whatsapp/conversations`)).body as { id: string; accountId: string; accountLabel: string; waId: string }[];
    expect(all).toHaveLength(2);
    expect(new Set(all.map((c) => c.waId))).toEqual(new Set(["919876501234"]));
    expect(all.find((c) => c.accountId === second.body.id)?.accountLabel).toBe("Support");
    const filtered = await s.client.get(`${s.base}/whatsapp/conversations?accountId=${second.body.id}`);
    expect(filtered.body.map((c: { accountId: string }) => c.accountId)).toEqual([second.body.id]);
    expect((await prisma.whatsAppAccount.findUniqueOrThrow({ where: { id: second.body.id } })).lastWebhookAt).not.toBeNull();

    // A reply goes from the chat's own number.
    fetchMock.mockClear();
    await s.client.post(`${s.base}/whatsapp/conversations/${filtered.body[0].id}/messages`).send({ text: "Hi from support" });
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`https://graph.facebook.com/v27.0/${PHONE_ID2}/messages`);
    expect((fetchMock.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer EAAG-second-token-0123456789" });

    // Writing to a lead first can pick the number.
    const lead = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "crm:x:9", name: "Ravi", phone: "98111 22334", fields: {}, createdTime: new Date() } });
    fetchMock.mockClear();
    const first = await s.client.post(`${s.base}/leads/${lead.id}/whatsapp`).send({ template: "lead_follow_up", accountId: second.body.id });
    expect(first.status).toBe(201);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`https://graph.facebook.com/v27.0/${PHONE_ID2}/messages`);
    const strangerUser = await createUser();
    const { org: otherOrg, workspace: otherWs } = await createOrg(strangerUser);
    const mine = await prisma.whatsAppAccount.findFirstOrThrow({ where: { id: second.body.id } });
    const foreign = await prisma.whatsAppAccount.create({
      data: { orgId: otherOrg.id, workspaceId: otherWs.id, phoneNumberId: "409876543210987", tokenEnc: mine.tokenEnc, appSecretEnc: mine.appSecretEnc, webhookTokenHash: "h-foreign", verifyTokenHash: "v", isDefault: true },
    });
    expect((await s.client.post(`${s.base}/leads/${lead.id}/whatsapp`).send({ template: "lead_follow_up", accountId: foreign.id })).status).toBe(400);
  });

  it("has one default number, moved on when it is disconnected", async () => {
    const s = await setup();
    const first = await prisma.whatsAppAccount.findFirstOrThrow();
    const second = await s.client.post(`${s.base}/whatsapp/accounts`).send({ phoneNumberId: PHONE_ID2, accessToken: "EAAG-second-token-0123456789", appSecret: APP_SECRET });
    expect((await s.client.patch(`${s.base}/whatsapp/accounts/${second.body.id}`).send({ isDefault: true, label: "Main" })).body).toMatchObject({ isDefault: true, label: "Main" });
    expect((await s.client.get(`${s.base}/whatsapp/accounts`)).body.map((a: { id: string; isDefault: boolean }) => [a.id, a.isDefault])).toEqual([
      [second.body.id, true],
      [first.id, false],
    ]);
    expect((await s.client.get(`${s.base}/whatsapp/account`)).body.id).toBe(second.body.id);

    expect((await s.client.delete(`${s.base}/whatsapp/accounts/${second.body.id}`)).status).toBe(204);
    expect(await prisma.whatsAppAccount.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ isDefault: true });
    await s.client.put(`${s.base}/lead-settings`).send({ ...DEFAULT_LEAD_SETTINGS, whatsappAutoReply: true, whatsappTemplate: "hello" });
    expect((await s.client.delete(`${s.base}/whatsapp/account`)).status).toBe(204);
    expect((await prisma.leadSettings.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } })).whatsappAutoReply).toBe(false);
    expect((await s.client.get(`${s.base}/whatsapp/account`)).body).toMatchObject({ connected: false, id: null });
  });
});
