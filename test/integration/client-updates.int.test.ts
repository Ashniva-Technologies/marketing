/**
 * Client updates through the real app and worker functions: settings and goals, the fact sheet, the AI text and its
 * number check (with the templated fallback), the review queue (edit, approve, send), auto mode, delivery by email
 * and WhatsApp template (fetch stub; status ticks from the chat message), milestone alerts (once, throttled), the
 * website weekly email stepping aside, and goals in the client portal. The AI is a stub; nothing leaves the machine.
 */
import { addDays } from "@ashniva/shared";
import {
  clientUpdatesDTO,
  dayIn,
  encryptSecret,
  randomToken,
  sendClientMilestones,
  sendDueClientUpdates,
  sendWeeklySiteEmails,
  setClientUpdateAi,
  sha256,
  type ClientUpdateAi,
} from "@ashniva/core";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPortalHost } from "../../apps/api/src/lib/portal-host";
import { app, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { PASSWORD, addMember, createConnection, createOrg, createUser } from "../helpers/factories";

let fetchMock: ReturnType<typeof vi.fn>;
let mails: string[];

beforeEach(async () => {
  await resetDb();
  forgetPortalHost();
  process.env.AI_API_KEY = "";
  process.env.ANTHROPIC_API_KEY = "";
  mails = [];
  // Without SMTP the mailer logs each email: that log is what these tests read.
  vi.spyOn(console, "info").mockImplementation((msg: unknown) => {
    if (typeof msg === "string" && msg.includes("[email not sent")) mails.push(msg);
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: `wamid.${randomToken(6)}` }] }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  setClientUpdateAi(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const day = (d: string) => new Date(`${d}T00:00:00Z`);

/** An agency workspace with two Meta campaigns: "Diwali Sale" converts, "Brand Search" spends with nothing to show. */
async function setup(opts: { today?: string } = {}) {
  const owner = await createUser({ name: "Asha Owner" });
  const { org, workspace } = await createOrg(owner);
  await prisma.organization.update({ where: { id: org.id }, data: { brandName: "Bright Agency", brandColor: "#112233" } });
  const { adAccount } = await createConnection(org.id, { workspaceId: workspace.id });
  const good = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c1", name: "Diwali Sale", status: "ACTIVE" } });
  const bad = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c2", name: "Brand Search", status: "ACTIVE" } });
  const today = opts.today ?? dayIn(new Date(), workspace.timezone);
  const metric = (c: { id: string }, d: string, spend: number, conversions = 0, conversionValue = 0) =>
    prisma.metricDaily.create({ data: { date: day(d), level: "CAMPAIGN", entityId: c.id, adAccountId: adAccount.id, campaignId: c.id, platform: "META", spend, conversions, conversionValue } });
  // Last 7 days: 7 × (1000 + 400) spent; the 7 before: 7 × 800.
  for (let i = 1; i <= 14; i++) {
    const d = addDays(today, -i);
    if (i <= 7) {
      await metric(good, d, 1000, 3, 6000);
      await metric(bad, d, 400);
    } else await metric(good, d, 800, 2, 3000);
  }
  const lead = (d: string, campaignId: string | null, extra: Record<string, unknown> = {}) =>
    prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: `x:${randomToken(6)}`, fields: {}, createdTime: new Date(`${d}T08:00:00Z`), campaignId, ...extra } });
  for (let i = 1; i <= 7; i++) {
    await lead(addDays(today, -i), good.id);
    await lead(addDays(today, -i), good.id);
  }
  for (let i = 8; i <= 14; i++) await lead(addDays(today, -i), good.id);
  await lead(addDays(today, -2), null, { quality: "SPAM" });
  await prisma.auditLog.create({ data: { orgId: org.id, workspaceId: workspace.id, userId: owner.id, action: "campaign.paused", entityType: "campaign", entityId: bad.id, entityName: "Old Promo (Meta)", createdAt: new Date(`${addDays(today, -3)}T06:00:00Z`) } });
  return { owner, org, workspace, adAccount, good, bad, today, metric, lead };
}

async function whatsappNumber(orgId: string, workspaceId: string) {
  return prisma.whatsAppAccount.create({
    data: { orgId, workspaceId, phoneNumberId: `1098${randomToken(4)}`, label: "Sales", isDefault: true, tokenEnc: encryptSecret("wa-token"), appSecretEnc: encryptSecret("secret"), webhookTokenHash: sha256(randomToken(8)), verifyTokenHash: sha256("v") },
  });
}

const CONTACTS = [
  { name: "Rahul Client", email: "rahul@client.test", whatsapp: "98765 43210" },
  { name: "Meera Client", email: "meera@client.test", whatsapp: null },
];

const settingsBody = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  frequency: "weekly",
  dayOfWeek: 1,
  dayOfMonth: 1,
  hour: 9,
  minute: 0,
  language: "en",
  reviewMode: "review",
  channels: ["email", "whatsapp"],
  contacts: CONTACTS,
  whatsappAccountId: null,
  whatsappTemplate: null,
  whatsappLanguage: null,
  attachReportId: null,
  milestones: [],
  ...over,
});

/** An AI stub that answers with these three parts and uses some tokens. */
const ai = (parts: { happened: string; why: string; next: string }): ClientUpdateAi => vi.fn(async () => ({ data: parts, model: "stub", inputTokens: 900, outputTokens: 300 }));

describe("settings and goals", () => {
  it("saves contacts (WhatsApp numbers in international form), schedules the next run and keeps analysts out", async () => {
    const { owner, org, workspace } = await setup();
    const api = await as(owner);
    const empty = await api.get(`/api/workspaces/${workspace.id}/client-updates/settings`);
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({ enabled: false, frequency: "weekly", reviewMode: "review", contacts: [], planAllowed: true, link: null });

    const bad = await api.put(`/api/workspaces/${workspace.id}/client-updates/settings`).send(settingsBody({ contacts: [{ name: "X", email: null, whatsapp: "12" }] }));
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/isn't a WhatsApp number/);
    expect((await api.put(`/api/workspaces/${workspace.id}/client-updates/settings`).send(settingsBody({ contacts: [] }))).status).toBe(400);

    const saved = await api.put(`/api/workspaces/${workspace.id}/client-updates/settings`).send(settingsBody());
    expect(saved.status).toBe(200);
    expect(saved.body.contacts[0]).toEqual({ name: "Rahul Client", email: "rahul@client.test", whatsapp: "919876543210" });
    expect(new Date(saved.body.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    expect(await prisma.auditLog.count({ where: { action: "client_updates.settings_updated" } })).toBe(1);

    const analyst = await createUser();
    await addMember(org.id, analyst, "ANALYST", [workspace.id]);
    const a = await as(analyst);
    expect((await a.get(`/api/workspaces/${workspace.id}/client-updates/settings`)).status).toBe(403);
    expect((await a.put(`/api/workspaces/${workspace.id}/goals`).send({ leads: 1, cpl: null, roas: null, revenue: null, spend: null })).status).toBe(403);
    expect((await a.get(`/api/workspaces/${workspace.id}/goals`)).status).toBe(200);
  });

  it("refuses scheduled updates on a plan without scheduled reports", async () => {
    const owner = await createUser();
    const { workspace } = await createOrg(owner, { plan: "STARTER" });
    const api = await as(owner);
    expect((await api.put(`/api/workspaces/${workspace.id}/client-updates/settings`).send(settingsBody())).status).toBe(402);
    expect((await api.get(`/api/workspaces/${workspace.id}/client-updates/settings`)).body.planAllowed).toBe(false);
  });

  it("stores monthly goals that carry forward and shows this month's progress", async () => {
    const { owner, workspace, org } = await setup();
    const api = await as(owner);
    const res = await api.put(`/api/workspaces/${workspace.id}/goals`).send({ leads: 100, cpl: 500, roas: 2, revenue: null, spend: 100000 });
    expect(res.status).toBe(200);
    const month = dayIn(new Date(), workspace.timezone).slice(0, 7);
    expect(res.body).toMatchObject({ month, setFor: month, goals: { leads: 100, cpl: 500, roas: 2, revenue: null, spend: 100000 } });
    expect(res.body.progress.items.map((i: { key: string }) => i.key)).toEqual(["leads", "cpl", "roas", "spend"]);
    // A goal set for an earlier month still applies.
    await prisma.workspaceGoal.deleteMany();
    await prisma.workspaceGoal.create({ data: { orgId: org.id, workspaceId: workspace.id, month: "2020-01", leads: 7 } });
    expect((await api.get(`/api/workspaces/${workspace.id}/goals`)).body).toMatchObject({ setFor: "2020-01", goals: { leads: 7 } });
  });
});

describe("the fact sheet and the AI text", () => {
  it("previews an AI text grounded in the facts, and charges tokens", async () => {
    const { owner, workspace, org } = await setup();
    setClientUpdateAi(ai({ happened: "We spent ₹9,800 on ads and got 14 leads.", why: "Diwali Sale did best; we paused Old Promo.", next: "We will move budget from Brand Search to Diwali Sale." }));
    const res = await (await as(owner)).post(`/api/workspaces/${workspace.id}/client-updates/preview`).send({});
    expect(res.status).toBe(200);
    expect(res.body.source).toBe("AI");
    expect(res.body.text).toBe("We spent ₹9,800 on ads and got 14 leads.\n\nDiwali Sale did best; we paused Old Promo.\n\nWe will move budget from Brand Search to Diwali Sale.");
    const f = res.body.facts;
    expect(f.metrics.spend).toMatchObject({ value: 9800, previous: 5600, changePct: 75, display: "₹9,800" });
    // Spam is not a lead; 14 this week, 7 the week before.
    expect(f.metrics.leads).toMatchObject({ value: 14, previous: 7, changePct: 100 });
    expect(f.metrics.costPerLead.display).toBe("₹700.00");
    expect(f.metrics.roas).toMatchObject({ value: 4.29, display: "4.29×" });
    expect(f.topCampaigns[0]).toMatchObject({ name: "Diwali Sale", leads: 14 });
    expect(f.bottomCampaigns[0]).toMatchObject({ name: "Brand Search", leads: 0, spend: "₹2,800" });
    expect(f.changes).toEqual([expect.objectContaining({ change: "Paused Old Promo" })]); // From the client-facing change log
    expect(res.body.shortText).toMatch(/₹9,800 spent, 14 leads, ₹700.00 per lead, ROAS 4.29×\.$/);
    const ledger = await prisma.aiTokenLedger.findFirstOrThrow({ where: { orgId: org.id, feature: "client.update" } });
    expect(ledger.tokens).toBe(-1200);
  });

  it("falls back to the template when the AI invents a number, in English for an old Hinglish request", async () => {
    const { owner, workspace } = await setup();
    setClientUpdateAi(ai({ happened: "We spent ₹9,800 on ads and got 37 leads.", why: "Diwali Sale did well.", next: "We will give Diwali Sale the budget." }));
    const res = await (await as(owner)).post(`/api/workspaces/${workspace.id}/client-updates/preview`).send({ language: "hinglish" });
    expect(res.body.source).toBe("TEMPLATE");
    expect(res.body.fallbackReason).toMatch(/numbers that aren't in the facts \(37\)/);
    expect(res.body.text).toMatch(/we spent ₹9,800 on ads \(75% more than the period before\) and got 14 leads/);
    expect(res.body.text).toMatch(/We will review Brand Search/);
  });

  it("uses the template without calling AI when the organization is out of tokens", async () => {
    const { owner, workspace, org } = await setup();
    await prisma.organization.update({ where: { id: org.id }, data: { aiTokenBalance: 0 } });
    const stub = ai({ happened: "x", why: "y", next: "z" });
    setClientUpdateAi(stub);
    const res = await (await as(owner)).post(`/api/workspaces/${workspace.id}/client-updates/preview`).send({ language: "hi" });
    expect(stub).not.toHaveBeenCalled();
    expect(res.body).toMatchObject({ source: "TEMPLATE", fallbackReason: "Your organization is out of AI tokens." });
    expect(res.body.text).toMatch(/विज्ञापनों पर ₹9,800 खर्च हुए/);
  });
});

describe("review queue and delivery", () => {
  // Monday 14 Dec 2026, 10:00 in India.
  const NOW = new Date("2026-12-14T04:30:00Z");

  it("puts a due summary in the review queue, then sends the edited text by email and WhatsApp template", async () => {
    const s = await setup({ today: "2026-12-14" });
    const wa = await whatsappNumber(s.org.id, s.workspace.id);
    await prisma.report.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Weekly", config: { metrics: ["spend"], dimension: "campaign", datePreset: "last_7d" }, shareToken: "rep-token-1" } });
    await prisma.clientUpdateSettings.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, ...settingsBody({ contacts: [{ ...CONTACTS[0], whatsapp: "919876543210" }, CONTACTS[1]] }), nextRunAt: new Date(NOW.getTime() - 60_000) } });

    const run = await sendDueClientUpdates(NOW);
    expect(run).toMatchObject({ due: 1, queued: 1, sent: 0 });
    expect(await sendDueClientUpdates(NOW)).toMatchObject({ due: 0 }); // moved on to next Monday
    const settings = await prisma.clientUpdateSettings.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(settings.nextRunAt?.toISOString()).toBe("2026-12-21T03:30:00.000Z");
    const queued = await prisma.clientUpdate.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(queued).toMatchObject({ kind: "summary", status: "pending_review", periodStart: "2026-12-07", periodEnd: "2026-12-13", source: "TEMPLATE", link: "http://localhost:3100/r/rep-token-1" });
    expect(await prisma.notification.findFirst({ where: { type: "client_update.review", userId: s.owner.id } })).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mails).toHaveLength(0);

    const api = await as(s.owner);
    const edited = `${queued.text}\n\nThanks for a great week.`;
    const res = await api.post(`/api/workspaces/${s.workspace.id}/client-updates/${queued.id}/approve`).send({ text: edited });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "sent", source: "EDITED", reviewedBy: "Asha Owner" });
    expect(res.body.deliveries.map((d: { channel: string; recipient: string; status: string }) => [d.channel, d.recipient, d.status])).toEqual([
      ["email", "rahul@client.test", "sent"],
      ["email", "meera@client.test", "sent"],
      ["whatsapp", "919876543210", "sent"],
    ]);
    expect(mails.map((m) => m.match(/to=(\S+)/)?.[1])).toEqual(["rahul@client.test", "meera@client.test"]);
    expect(mails[0]).toContain("link=http://localhost:3100/r/rep-token-1");

    // The WhatsApp template: Meta's shape, four body values, from the workspace's number.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`https://graph.facebook.com/v27.0/${wa.phoneNumberId}/messages`);
    const sent = JSON.parse(String((init as RequestInit).body));
    expect(sent).toMatchObject({ to: "+919876543210", type: "template", template: { name: "client_update", language: { code: "en" } } });
    expect(sent.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Rahul Client", "Bright Agency", queued.shortText, "http://localhost:3100/r/rep-token-1"]);

    // A second approval is refused; delivery ticks come from the chat message.
    expect((await api.post(`/api/workspaces/${s.workspace.id}/client-updates/${queued.id}/approve`).send({ text: edited })).status).toBe(409);
    await prisma.whatsAppMessage.updateMany({ data: { status: "read" } });
    const history = await clientUpdatesDTO(s.workspace.id);
    expect(history[0]!.deliveries.find((d) => d.channel === "whatsapp")?.status).toBe("read");
  });

  it("sends straight away in auto mode, records failures per recipient, and retires an older queued summary", async () => {
    const s = await setup({ today: "2026-12-14" });
    await prisma.clientUpdateSettings.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, ...settingsBody({ reviewMode: "auto", contacts: [{ ...CONTACTS[0], whatsapp: "919876543210" }] }), nextRunAt: new Date(NOW.getTime() - 60_000) } });
    // No WhatsApp number is connected and nothing is shared: the email goes, the WhatsApp message can't.
    const run = await sendDueClientUpdates(NOW);
    expect(run).toMatchObject({ due: 1, sent: 1 });
    const [u] = await clientUpdatesDTO(s.workspace.id);
    expect(u!.status).toBe("partial");
    expect(u!.deliveries.map((d) => [d.channel, d.status])).toEqual([
      ["email", "sent"],
      ["whatsapp", "failed"],
    ]);
    expect(u!.deliveries[1]!.error).toMatch(/No WhatsApp number is connected/);

    // "Write one now" goes to the queue; a newer one replaces it; discard empties the queue.
    const api = await as(s.owner);
    const first = await api.post(`/api/workspaces/${s.workspace.id}/client-updates/generate`).send({});
    expect(first.status).toBe(201);
    const second = await api.post(`/api/workspaces/${s.workspace.id}/client-updates/generate`).send({});
    expect((await prisma.clientUpdate.findUniqueOrThrow({ where: { id: first.body.id } })).status).toBe("discarded");
    expect((await api.post(`/api/workspaces/${s.workspace.id}/client-updates/${second.body.id}/discard`).send({})).status).toBe(204);
    expect((await api.post(`/api/workspaces/${s.workspace.id}/client-updates/${second.body.id}/discard`).send({})).status).toBe(409);
  });

  it("sends a test to the signed-in member only", async () => {
    const s = await setup();
    await prisma.clientUpdateSettings.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, ...settingsBody({ channels: ["email"] }) } });
    const res = await (await as(s.owner)).post(`/api/workspaces/${s.workspace.id}/client-updates/test`).send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: "test", status: "sent" });
    expect(res.body.deliveries).toEqual([expect.objectContaining({ channel: "email", recipient: s.owner.email })]);
    expect(mails).toHaveLength(1);
    expect(mails[0]).not.toContain("client.test");
  });

  it("stops the website's Monday client email for workspaces that send client updates by email", async () => {
    const s = await setup({ today: "2026-12-14" });
    await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Site", domain: "acme.test", publicKey: `pk_live_${randomToken(6)}`, weeklyEmailTo: ["old@client.test"] } });
    await prisma.clientUpdateSettings.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, ...settingsBody({ channels: ["email"] }) } });
    const nine = new Date("2026-12-14T03:45:00Z"); // Monday 9:15 in India, when the website email goes
    await sendWeeklySiteEmails(nine);
    expect(mails.filter((m) => m.includes("old@client.test"))).toHaveLength(0);
    await prisma.clientUpdateSettings.update({ where: { workspaceId: s.workspace.id }, data: { enabled: false } });
    await prisma.siteProperty.updateMany({ data: { weeklyEmailAt: null } });
    await sendWeeklySiteEmails(nine);
    expect(mails.filter((m) => m.includes("old@client.test"))).toHaveLength(1);
  });
});

describe("milestone alerts", () => {
  const NOW = new Date("2026-12-14T06:30:00Z"); // 12:00 in India

  it("sends each milestone once, one at a time, and only in the daytime", async () => {
    const s = await setup({ today: "2026-12-14" });
    await prisma.clientUpdateSettings.create({
      data: { workspaceId: s.workspace.id, orgId: s.org.id, ...settingsBody({ channels: ["email"], milestones: ["budget_80", "goal_reached", "campaign_live", "spike"] }), createdAt: new Date("2026-12-01T00:00:00Z") },
    });
    // December so far: 7 days × 1,400 + 6 × 800 = 14,600 spent against a 16,000 budget (91%); 20 leads against a goal of 20.
    await prisma.workspaceGoal.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, month: "2026-12", spend: 16000, leads: 20 } });

    expect(await sendClientMilestones(new Date("2026-12-14T17:00:00Z"))).toMatchObject({ sent: 0 }); // 22:30 in India
    expect(await sendClientMilestones(NOW)).toMatchObject({ sent: 1 });
    const first = await prisma.clientUpdate.findFirstOrThrow({ where: { kind: "milestone" } });
    expect(first).toMatchObject({ dedupeKey: "budget_80:2026-12", status: "sent", subject: `${s.workspace.name}: 91% of the monthly budget spent` });
    expect(first.text).toBe("91% of this month's ad budget is spent: ₹14,600 of ₹16,000.");

    // Within two hours nothing else goes; later the next event, never the same one twice.
    expect(await sendClientMilestones(new Date(NOW.getTime() + 3600_000))).toMatchObject({ sent: 0 });
    expect(await sendClientMilestones(new Date(NOW.getTime() + 3 * 3600_000))).toMatchObject({ sent: 1 });
    expect((await prisma.clientUpdate.findMany({ where: { kind: "milestone" }, orderBy: { createdAt: "asc" } })).map((u) => u.dedupeKey)).toEqual(["budget_80:2026-12", "goal_reached:leads:2026-12"]);
    expect(await sendClientMilestones(new Date(NOW.getTime() + 5 * 3600_000))).toMatchObject({ sent: 0 }); // nothing new
    expect(mails).toHaveLength(4); // two alerts, each to both contacts
  });

  it("announces a campaign that started spending after the client opted in, and a lead spike", async () => {
    const s = await setup({ today: "2026-12-14" });
    await prisma.clientUpdateSettings.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, ...settingsBody({ channels: ["email"], milestones: ["campaign_live", "spike"] }), createdAt: new Date("2026-12-10T00:00:00Z") } });
    const fresh = await prisma.campaign.create({ data: { adAccountId: s.adAccount.id, platform: "META", externalId: "c3", name: "New Year Launch", status: "ACTIVE" } });
    await s.metric(fresh, "2026-12-13", 750);
    expect(await sendClientMilestones(NOW)).toMatchObject({ sent: 1 });
    const live = await prisma.clientUpdate.findFirstOrThrow({ where: { kind: "milestone" } });
    expect(live).toMatchObject({ dedupeKey: `campaign_live:${fresh.id}` });
    expect(live.text).toBe('Your campaign "New Year Launch" is now live and has spent ₹750.00 so far.');

    for (let i = 0; i < 8; i++) await s.lead("2026-12-13", s.good.id);
    expect(await sendClientMilestones(new Date(NOW.getTime() + 3 * 3600_000))).toMatchObject({ sent: 1 });
    const spike = await prisma.clientUpdate.findFirstOrThrow({ where: { dedupeKey: "spike:leads:2026-12-13" } });
    expect(spike.text).toMatch(/^Big day: 10 leads yesterday, against a usual 1.4 a day\.$/);
  });
});

describe("goals in the client portal", () => {
  it("shows the month's progress next to the summary cards, and uses the portal as the update link", async () => {
    const HOST = "reports.bright.test";
    const s = await setup();
    const client = await createUser({ name: "Client Person" });
    await addMember(s.org.id, client, "CLIENT", [s.workspace.id]);
    await prisma.clientPortal.create({ data: { orgId: s.org.id, enabled: true } });
    await prisma.portalWorkspace.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, enabled: true, widgets: ["spend", "leads"] } });
    await prisma.portalDomain.create({ data: { orgId: s.org.id, hostname: HOST, verificationToken: randomToken(12), verifiedAt: new Date() } });
    await prisma.workspaceGoal.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, month: "2020-01", leads: 500 } });

    const server = await app();
    const login = await request(server).post("/api/portal/auth/login").set("X-Forwarded-Host", HOST).send({ email: client.email, password: PASSWORD });
    expect(login.status).toBe(204);
    const cookie = (login.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
    const res = await request(server).get(`/api/portal/w/${s.workspace.id}/goals`).set("X-Forwarded-Host", HOST).set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.progress.items).toEqual([expect.objectContaining({ key: "leads", target: 500, targetDisplay: "500" })]);

    await prisma.portalWorkspace.update({ where: { workspaceId: s.workspace.id }, data: { widgets: ["leadFeedback"] } });
    expect((await request(server).get(`/api/portal/w/${s.workspace.id}/goals`).set("X-Forwarded-Host", HOST).set("Cookie", cookie)).status).toBe(404);

    const settings = await (await as(s.owner)).get(`/api/workspaces/${s.workspace.id}/client-updates/settings`);
    expect(settings.body).toMatchObject({ link: `https://${HOST}/`, linkSource: "portal" });
  });
});
