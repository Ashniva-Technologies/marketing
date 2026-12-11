/**
 * Speed to lead: arriving leads are routed to members (round robin, conditions, away, caps, working hours), get an
 * instant WhatsApp / email reply, start an SLA clock whose alerts go to the assignee then the managers, and record
 * the first contact. WhatsApp's Cloud API is a fetch stub; email has no provider configured, so it is only logged.
 */
import { checkLeadSla, connectors, syncLeads } from "@ashniva/core";
import { DEFAULT_LEAD_SETTINGS } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ messaging_product: "whatsapp", messages: [{ id: `wamid.${Math.random().toString(36).slice(2)}` }] }), { status: 200 });
    return new Response(JSON.stringify({ display_phone_number: "+91 80000 00000", verified_name: "Acme Homes" }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup() {
  const owner = await createUser({ name: "Olivia Owner" });
  const { org, workspace } = await createOrg(owner);
  const m1 = await createUser({ name: "Meena" });
  const m2 = await createUser({ name: "Manoj" });
  const analyst = await createUser();
  await addMember(org.id, m1, "MANAGER", [workspace.id]);
  await addMember(org.id, m2, "MANAGER", [workspace.id]);
  await addMember(org.id, analyst, "ANALYST", [workspace.id]);
  const base = `/api/workspaces/${workspace.id}`;
  const client = await as(owner);
  const created = await client.post(`${base}/lead-sources`).send({ name: "Website" });
  expect(created.status).toBe(201);
  return { owner, org, workspace, m1, m2, analyst, base, client, key: created.body.key as string };
}
type Setup = Awaited<ReturnType<typeof setup>>;

let n = 0;
/** A clean lead (valid contact details, unique per call) so the spam check leaves it alone. */
const person = (patch: Record<string, unknown> = {}) => {
  n++;
  return { id: `L-${n}-${Date.now()}`, name: `Asha Verma`, email: `asha.${n}.${Date.now()}@gmail.com`, phone: `+91 98${String(10_000_000 + n * 7919).slice(-8)}`, ...patch };
};
const sendLead = async (s: Setup, body: Record<string, unknown>) => {
  const res = await (await anon()).post("/api/inbound/leads").set("Authorization", `Bearer ${s.key}`).send(body);
  expect(res.status).toBeLessThan(300);
  return prisma.lead.findUniqueOrThrow({ where: { id: res.body.results[0].leadId } });
};
const settings = (s: Setup, patch: Partial<typeof DEFAULT_LEAD_SETTINGS> = {}) => s.client.put(`${s.base}/lead-settings`).send({ ...DEFAULT_LEAD_SETTINGS, ...patch });
const rule = (s: Setup, body: Record<string, unknown>) => s.client.post(`${s.base}/lead-routing/rules`).send(body);
const today = () => new Date().toISOString().slice(0, 10);

describe("routing", () => {
  it("shares matching leads in turn and sends the rest to the catch-all rule", async () => {
    const s = await setup();
    expect((await settings(s, { routingEnabled: true })).status).toBe(200);
    expect((await rule(s, { name: "Diwali", conditions: [{ field: "campaign", op: "contains", value: "diwali" }], userIds: [s.m1.id, s.m2.id] })).status).toBe(201);
    expect((await rule(s, { name: "Everything else", conditions: [], userIds: [s.owner.id] })).status).toBe(201);

    const a = await sendLead(s, person({ campaign: "Diwali Pune" }));
    const b = await sendLead(s, person({ campaign: "Diwali Mumbai" }));
    const c = await sendLead(s, person({ campaign: "diwali offer" }));
    const d = await sendLead(s, person({ campaign: "Summer" }));
    expect([a, b, c, d].map((l) => l.assignedToId)).toEqual([s.m1.id, s.m2.id, s.m1.id, s.owner.id]);
    expect(a.routingRuleId).not.toBeNull();

    // The assignee hears about it, nobody else.
    const notes = await prisma.notification.findMany({ where: { type: "lead_sla.assigned" } });
    expect(notes.filter((x) => x.userId === s.m1.id)).toHaveLength(2);
    expect(notes.filter((x) => x.userId === s.m2.id)).toHaveLength(1);
    expect(notes[0]!.link).toContain(`/w/${s.workspace.id}/leads?platform=CRM&lead=`);

    // The list shows the owner and filters by them.
    const list = await s.client.get(`${s.base}/leads?from=${today()}&to=${today()}&assignee=${s.m1.id}`);
    expect(list.body.total).toBe(2);
    expect(list.body.leads[0].assignedTo).toEqual({ id: s.m1.id, name: "Meena" });
    expect((await s.client.get(`${s.base}/leads?from=${today()}&to=${today()}&assignee=unassigned`)).body.total).toBe(0);
  });

  it("skips members who are away, at their cap or off shift", async () => {
    const s = await setup();
    await settings(s, { routingEnabled: true });
    await rule(s, { name: "Team", conditions: [], userIds: [s.m1.id, s.m2.id] });
    await rule(s, { name: "Overflow", conditions: [], userIds: [s.owner.id] });

    expect((await s.client.put(`${s.base}/lead-routing/members/${s.m1.id}`).send({ away: true, maxOpenLeads: null, workingHours: null })).status).toBe(200);
    expect((await sendLead(s, person())).assignedToId).toBe(s.m2.id);
    expect((await sendLead(s, person())).assignedToId).toBe(s.m2.id);

    // m2 now has 2 open leads; a cap of 2 sends the next one on to the overflow rule.
    const state = await s.client.put(`${s.base}/lead-routing/members/${s.m2.id}`).send({ away: false, maxOpenLeads: 2, workingHours: null });
    expect(state.body.members.find((m: { userId: string }) => m.userId === s.m2.id)).toMatchObject({ openLeads: 2, maxOpenLeads: 2 });
    expect((await sendLead(s, person())).assignedToId).toBe(s.owner.id);

    // Off shift: m1 is back but works hours that exclude now; m2's cap is lifted. Only m2 is on shift.
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
    const hh = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
    await s.client.put(`${s.base}/lead-routing/members/${s.m1.id}`).send({ away: false, maxOpenLeads: null, workingHours: { days: [1, 2, 3, 4, 5, 6, 7], start: hh(hour + 2), end: hh(hour + 3) } });
    await s.client.put(`${s.base}/lead-routing/members/${s.m2.id}`).send({ away: false, maxOpenLeads: null, workingHours: null });
    const shifts = [await sendLead(s, person()), await sendLead(s, person())];
    expect(shifts.map((l) => l.assignedToId)).toEqual([s.m2.id, s.m2.id]);
    // The working hours were saved, and clearing them works.
    expect((await prisma.leadRoutingMember.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId: s.workspace.id, userId: s.m1.id } } })).workingHours).toMatchObject({ start: hh(hour + 2) });
    await s.client.put(`${s.base}/lead-routing/members/${s.m1.id}`).send({ away: false, maxOpenLeads: null, workingHours: null });
    expect((await prisma.leadRoutingMember.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId: s.workspace.id, userId: s.m1.id } } })).workingHours).toBeNull();
  });

  it("routes leads from the platform sync and from phone calls too", async () => {
    const s = await setup();
    await settings(s, { routingEnabled: true });
    await rule(s, { name: "Meta", conditions: [{ field: "platform", op: "equals", value: "META" }], userIds: [s.m2.id] });
    await rule(s, { name: "Rest", conditions: [], userIds: [s.m1.id] });

    const { connection } = await createConnection(s.org.id, { workspaceId: s.workspace.id, mode: "DEMO" });
    const connector = connectors().get("META", "DEMO");
    vi.spyOn(connector as Required<typeof connector>, "fetchLeads").mockResolvedValue([
      {
        externalId: "120394857661234", source: "fb", isOrganic: false, formId: "f1", formName: "Offer form", pageId: "p1",
        externalAdId: null, externalAdGroupId: null, externalCampaignId: null, campaignName: "Diwali", adGroupName: null, adName: null,
        fields: { full_name: ["Kiran Rao"], email: ["kiran.rao@gmail.com"], phone_number: ["+919822233344"] }, createdTime: new Date(),
      },
      {
        externalId: "120394857669999", source: "fb", isOrganic: false, formId: "f1", formName: "Offer form", pageId: "p1",
        externalAdId: null, externalAdGroupId: null, externalCampaignId: null, campaignName: "Old", adGroupName: null, adName: null,
        fields: { full_name: ["Old Lead"] }, createdTime: new Date(Date.now() - 20 * 86_400_000),
      },
    ]);
    expect(await syncLeads(connection, { accessToken: "x" })).toBe(2);
    const fresh = await prisma.lead.findFirstOrThrow({ where: { externalId: "120394857661234" } });
    expect(fresh).toMatchObject({ assignedToId: s.m2.id, quality: "VALID" });
    expect(fresh.slaStartAt).not.toBeNull();
    // A first sync's old leads get no owner and no SLA clock, but are still checked for spam.
    const old = await prisma.lead.findFirstOrThrow({ where: { externalId: "120394857669999" } });
    expect(old).toMatchObject({ assignedToId: null, slaStartAt: null });
    expect(old.qualityCheckedAt).not.toBeNull();

    // A call from a new number makes a lead that is routed like any other.
    const site = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Site", domain: "acme.in", publicKey: `pk_${Date.now()}` } });
    const made = await s.client.post(`${s.base}/site/properties/${site.id}/calls/webhook`).send({});
    expect(made.status).toBe(201);
    const call = await (await anon()).post(made.body.path).send({ from: "+919833344455", to: "+918000000000", duration: 45, status: "completed" });
    expect(call.status).toBeLessThan(300);
    const caller = await prisma.lead.findFirstOrThrow({ where: { source: "Phone call" } });
    expect(caller.assignedToId).toBe(s.m1.id);
  });

  it("checks who rules may name, and who may change routing", async () => {
    const s = await setup();
    expect((await rule(s, { name: "Bad", conditions: [], userIds: [s.analyst.id] })).status).toBe(400);
    const analyst = await as(s.analyst);
    expect((await analyst.get(`${s.base}/lead-routing`)).status).toBe(200);
    expect((await analyst.put(`${s.base}/lead-settings`).send(DEFAULT_LEAD_SETTINGS)).status).toBe(403);
    const manager = await as(s.m1);
    expect((await manager.put(`${s.base}/lead-settings`).send({ ...DEFAULT_LEAD_SETTINGS, routingEnabled: true })).status).toBe(200);

    // Order, edit and delete.
    const r1 = (await rule(s, { name: "One", conditions: [], userIds: [s.m1.id] })).body;
    const r2 = (await rule(s, { name: "Two", conditions: [], userIds: [s.m2.id] })).body;
    const ordered = await s.client.post(`${s.base}/lead-routing/rules/order`).send({ ids: [r2.id, r1.id] });
    expect(ordered.body.rules.map((r: { name: string }) => r.name)).toEqual(["Two", "One"]);
    expect((await s.client.patch(`${s.base}/lead-routing/rules/${r2.id}`).send({ enabled: false })).body.enabled).toBe(false);
    expect((await sendLead(s, person())).assignedToId).toBe(s.m1.id);
    expect((await s.client.delete(`${s.base}/lead-routing/rules/${r1.id}`)).status).toBe(204);
    expect((await s.client.post(`${s.base}/lead-routing/rules/order`).send({ ids: [] })).status).toBe(400);
  });

  it("lets a manager assign by hand or run the rules again", async () => {
    const s = await setup();
    const lead = await sendLead(s, person());
    expect(lead.assignedToId).toBeNull();
    const manager = await as(s.m1);
    expect((await manager.patch(`${s.base}/leads/${lead.id}/assign`).send({ userId: s.m2.id })).body).toEqual({ assignedToId: s.m2.id });
    expect(await prisma.notification.count({ where: { userId: s.m2.id, type: "lead_sla.assigned" } })).toBe(1);
    expect((await manager.patch(`${s.base}/leads/${lead.id}/assign`).send({ userId: s.analyst.id })).status).toBe(400);
    expect((await manager.patch(`${s.base}/leads/${lead.id}/assign`).send({ auto: true })).status).toBe(400);
    await rule(s, { name: "All", conditions: [], userIds: [s.m1.id] });
    expect((await manager.patch(`${s.base}/leads/${lead.id}/assign`).send({ auto: true })).body).toEqual({ assignedToId: s.m1.id });
    expect((await (await as(s.analyst)).patch(`${s.base}/leads/${lead.id}/assign`).send({ userId: null })).status).toBe(403);
    expect(await prisma.auditLog.count({ where: { action: "lead.assigned" } })).toBe(2);
  });
});

describe("SLA and first contact", () => {
  it("alerts the assignee, then escalates to managers, until someone makes contact", async () => {
    const s = await setup();
    await settings(s, { routingEnabled: true, slaEnabled: true, slaMinutes: [5, 15] });
    await rule(s, { name: "All", conditions: [], userIds: [s.m1.id] });
    const lead = await sendLead(s, person({ campaign: "Diwali" }));
    expect(lead.slaStartAt).not.toBeNull();
    const back = (min: number) => prisma.lead.update({ where: { id: lead.id }, data: { slaStartAt: new Date(Date.now() - min * 60_000) } });

    expect((await checkLeadSla()).alerts).toBe(0);
    await back(6);
    expect((await checkLeadSla()).alerts).toBe(1);
    expect((await checkLeadSla()).alerts).toBe(0);
    const first = await prisma.notification.findMany({ where: { type: { startsWith: "lead_sla.m" } } });
    expect(first.map((x) => x.userId)).toEqual([s.m1.id]);
    expect(first[0]!.title).toContain("not contacted in 5 min");

    await back(16);
    expect((await checkLeadSla()).alerts).toBe(1);
    const escalated = await prisma.notification.findMany({ where: { type: "lead_sla.escalated" } });
    expect(new Set(escalated.map((x) => x.userId))).toEqual(new Set([s.m1.id, s.m2.id, s.owner.id]));
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).slaLevel).toBe(2);

    // The assignee moves it on: that's the first contact, and the metrics count it.
    expect((await (await as(s.m1)).patch(`${s.base}/leads/${lead.id}`).send({ status: "CONTACTED" })).status).toBe(200);
    const contacted = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(contacted.firstContactVia).toBe("status");
    const speed = await s.client.get(`${s.base}/lead-speed?from=${today()}&to=${today()}`);
    expect(speed.status).toBe(200);
    expect(speed.body.slaMinutes).toBe(5);
    expect(speed.body.overall).toMatchObject({ leads: 1, contacted: 1, withinSla: 0 });
    expect(speed.body.overall.medianMinutes).toBeGreaterThanOrEqual(15);
    expect(speed.body.byMember).toMatchObject([{ id: s.m1.id, name: "Meena", leads: 1 }]);
    expect(speed.body.byCampaign).toMatchObject([{ name: "Diwali", leads: 1 }]);
  });

  it("records a first contact from the CRM, a logged call or by hand, only once", async () => {
    const s = await setup();
    const a = person();
    const lead = await sendLead(s, a);
    await sendLead(s, { id: a.id, status: "qualified" });
    expect(await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ firstContactVia: "crm" });

    const other = await sendLead(s, person());
    expect((await s.client.post(`${s.base}/leads/${other.id}/contacted`).send({ via: "call" })).status).toBe(201);
    const again = await s.client.post(`${s.base}/leads/${other.id}/contacted`).send({});
    expect(again.status).toBe(200);
    expect(again.body.firstContactVia).toBe("call");
    const speed = await s.client.get(`${s.base}/lead-speed?from=${today()}&to=${today()}`);
    expect(speed.body.overall).toMatchObject({ leads: 2, contacted: 2, withinSla: 1 });
    expect(speed.body.waiting).toEqual([]);
  });
});

describe("instant replies", () => {
  async function withWhatsApp(s: Setup) {
    const res = await s.client.put(`${s.base}/whatsapp/account`).send({ phoneNumberId: "109876543210987", accessToken: "EAAG-test-token-0123456789", appSecret: "0123456789abcdef0123456789abcdef" });
    expect(res.status).toBe(201);
    fetchMock.mockClear();
  }
  const sentTemplates = () =>
    fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST").map(([url, init]) => ({ url: String(url), body: JSON.parse(String((init as RequestInit).body)) }));

  it("sends the approved WhatsApp template and the email once, to fresh, valid leads that didn't say no", async () => {
    const s = await setup();
    expect((await settings(s, { whatsappAutoReply: true, whatsappTemplate: "lead_welcome" })).status).toBe(400);
    await withWhatsApp(s);
    const saved = await settings(s, {
      whatsappAutoReply: true,
      whatsappTemplate: "lead_welcome",
      whatsappLanguage: "en_US",
      whatsappTemplateName: true,
      emailAutoReply: true,
      emailSubject: "Thanks {{name}}",
      emailBody: "We'll call you shortly.",
    });
    expect(saved.status).toBe(200);
    expect(saved.body.whatsappConnected).toBe(true);

    const lead = await sendLead(s, { id: "R-1", name: "Ravi Kumar", email: "ravi.kumar@gmail.com", phone: "98111 22334" });
    expect(sentTemplates()).toEqual([
      {
        url: "https://graph.facebook.com/v27.0/109876543210987/messages",
        body: {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: "+919811122334",
          type: "template",
          template: { name: "lead_welcome", language: { code: "en_US" }, components: [{ type: "body", parameters: [{ type: "text", text: "Ravi" }] }] },
        },
      },
    ]);
    const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(after.whatsappAutoReplyAt).not.toBeNull();
    expect(after.emailAutoReplyAt).not.toBeNull();
    expect(after.autoReplyError).toBeNull();
    // The reply sits in the inbox, marked automatic; an instant reply isn't a first contact.
    expect(await prisma.whatsAppMessage.findFirst({ where: { auto: true } })).toMatchObject({ direction: "out", templateName: "lead_welcome", status: "sent" });
    expect(after.firstContactedAt).toBeNull();

    // A re-send of the same lead sends nothing again.
    await sendLead(s, { id: "R-1", note: "called back" });
    expect(sentTemplates()).toHaveLength(1);

    // "No" to WhatsApp on the form, or spam: nothing goes, and the reason is kept.
    const no = await sendLead(s, { id: "R-2", name: "Neha", email: "neha.s@gmail.com", phone: "98111 55667", whatsapp_opt_in: "No" });
    expect(sentTemplates()).toHaveLength(1);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: no.id } })).autoReplyError).toContain("said no to WhatsApp");
    const spam = await sendLead(s, { id: "R-3", name: "test", email: "x@mailinator.com", phone: "9999999999" });
    expect(sentTemplates()).toHaveLength(1);
    expect(await prisma.lead.findUniqueOrThrow({ where: { id: spam.id } })).toMatchObject({ quality: "SPAM", whatsappAutoReplyAt: null, emailAutoReplyAt: null, slaStartAt: null });
  });

  it("sends from the routing rule's number, else the campaign's, else the default number", async () => {
    const s = await setup();
    await withWhatsApp(s);
    const second = await s.client.post(`${s.base}/whatsapp/accounts`).send({ phoneNumberId: "209876543210987", accessToken: "EAAG-other-token-0123456789", appSecret: "fedcba9876543210fedcba9876543210", label: "Diwali desk" });
    expect(second.status).toBe(201);
    expect(second.body).toMatchObject({ isDefault: false, label: "Diwali desk" });
    fetchMock.mockClear();

    // A number from another workspace can't be picked.
    const other = await setup();
    expect((await rule(other, { name: "x", conditions: [], userIds: [other.owner.id], whatsappAccountId: second.body.id })).status).toBe(400);

    await settings(s, { routingEnabled: true, whatsappAutoReply: true, whatsappTemplate: "lead_welcome" });
    const diwali = await rule(s, { name: "Diwali", conditions: [{ field: "campaign", op: "contains", value: "diwali" }], userIds: [s.m1.id], whatsappAccountId: second.body.id });
    expect(diwali.body.whatsappAccountId).toBe(second.body.id);
    await rule(s, { name: "Rest", conditions: [], userIds: [s.m2.id] });
    const routing = await s.client.get(`${s.base}/lead-routing`);
    expect(routing.body.whatsappNumbers).toEqual([
      { id: expect.any(String), label: "+91 80000 00000", isDefault: true },
      { id: second.body.id, label: "Diwali desk", isDefault: false },
    ]);

    await sendLead(s, person({ campaign: "Diwali Pune" }));
    await sendLead(s, person({ campaign: "Summer" }));
    expect(sentTemplates().map((x) => x.url)).toEqual([
      "https://graph.facebook.com/v27.0/209876543210987/messages",
      "https://graph.facebook.com/v27.0/109876543210987/messages",
    ]);
    // Each chat is bound to the number it went from.
    const chats = await prisma.whatsAppConversation.findMany({ include: { account: { select: { phoneNumberId: true } } }, orderBy: { createdAt: "asc" } });
    expect(chats.map((c) => c.account.phoneNumberId)).toEqual(["209876543210987", "109876543210987"]);

    // A campaign can have its own number (used when the rule names none).
    const { adAccount } = await createConnection(s.org.id, { workspaceId: s.workspace.id });
    const campaign = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c-wa", name: "Leads", status: "ACTIVE" } });
    const saved = await settings(s, { routingEnabled: true, whatsappAutoReply: true, whatsappTemplate: "lead_welcome", whatsappCampaignNumbers: [{ campaignId: campaign.id, accountId: second.body.id }] });
    expect(saved.status).toBe(200);
    expect(saved.body.settings.whatsappCampaignNumbers).toEqual([{ campaignId: campaign.id, accountId: second.body.id }]);
    const { whatsappAccountForLead } = await import("@ashniva/core");
    const ls = await prisma.leadSettings.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } });
    expect((await whatsappAccountForLead({ workspaceId: s.workspace.id, campaignId: campaign.id, routingRuleId: null }, ls))?.id).toBe(second.body.id);
    expect((await whatsappAccountForLead({ workspaceId: s.workspace.id, campaignId: null, routingRuleId: null }, ls))?.phoneNumberId).toBe("109876543210987");
    expect((await settings(s, { whatsappCampaignNumbers: [{ campaignId: "nope", accountId: second.body.id }] })).status).toBe(400);

    // Disconnecting the number drops it from the campaign list; the rule falls back to the default.
    expect((await s.client.delete(`${s.base}/whatsapp/accounts/${second.body.id}`)).status).toBe(204);
    expect((await prisma.leadSettings.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } })).whatsappCampaignNumbers).toEqual([]);
    expect((await prisma.leadRoutingRule.findUniqueOrThrow({ where: { id: diwali.body.id } })).whatsappAccountId).toBeNull();
  });

  it("routes by the phone's country for a region rule", async () => {
    const s = await setup();
    await settings(s, { routingEnabled: true });
    await rule(s, { name: "UAE", conditions: [{ field: "region", op: "equals", value: "united arab emirates" }], userIds: [s.m1.id] });
    await rule(s, { name: "Rest", conditions: [], userIds: [s.m2.id] });
    const uae = await sendLead(s, person({ phone: "+971 50 123 4567" }));
    const india = await sendLead(s, person());
    expect([uae.assignedToId, india.assignedToId]).toEqual([s.m1.id, s.m2.id]);
  });

  it("needs a consent answer when the workspace asks for one, and keeps WhatsApp's error", async () => {
    const s = await setup();
    await withWhatsApp(s);
    await settings(s, { whatsappAutoReply: true, whatsappTemplate: "lead_welcome", whatsappRequireConsent: true });
    await sendLead(s, person());
    expect(sentTemplates()).toHaveLength(0);
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ error: { message: "(#132001) Template name does not exist in the translation", code: 132001 } }), { status: 400 }));
    const lead = await sendLead(s, person({ consent: "Yes" }));
    expect(sentTemplates()).toHaveLength(1);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).autoReplyError).toContain("132001");
    expect(await prisma.whatsAppMessage.findFirst()).toMatchObject({ status: "failed" });
  });
});
