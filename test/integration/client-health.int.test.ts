/**
 * Client health, feedback (NPS), the client-facing change log and meeting decks, through the real API, portal and
 * worker functions. AI is a stub, email is the mailer's log, nothing leaves the machine.
 */
import { addDays } from "@ashniva/shared";
import {
  dayIn,
  generateMeetingDeck,
  randomToken,
  scoreDueClients,
  sendDueFeedback,
  setChangeReasonAi,
  setClientUpdateAi,
  type ChangeReasonAi,
} from "@ashniva/core";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPortalHost } from "../../apps/api/src/lib/portal-host";
import { app, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { PASSWORD, addMember, createConnection, createOrg, createUser, createWorkspace } from "../helpers/factories";

let mails: string[];

beforeEach(async () => {
  await resetDb();
  forgetPortalHost();
  process.env.AI_API_KEY = "";
  process.env.ANTHROPIC_API_KEY = "";
  mails = [];
  vi.spyOn(console, "info").mockImplementation((msg: unknown) => {
    if (typeof msg === "string" && msg.includes("[email not sent")) mails.push(msg);
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("no network in tests", { status: 599 })));
});
afterEach(() => {
  setChangeReasonAi(null);
  setClientUpdateAi(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const HOST = "reports.bright.test";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

/** An agency client with a converting campaign, a manager who owns the account and a client in the portal. */
async function setup() {
  const owner = await createUser({ name: "Asha Owner" });
  const { org, workspace } = await createOrg(owner);
  await prisma.organization.update({ where: { id: org.id }, data: { brandName: "Bright Agency", brandColor: "#112233" } });
  const manager = await createUser({ name: "Manu Manager" });
  const managerMember = await addMember(org.id, manager, "MANAGER", [workspace.id]);
  const { adAccount, connection } = await createConnection(org.id, { workspaceId: workspace.id });
  await prisma.adAccount.update({ where: { id: adAccount.id }, data: { lastSyncedAt: new Date() } });
  const camp = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c1", name: "Diwali Sale", status: "ACTIVE" } });
  const old = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c2", name: "Old Promo", status: "PAUSED" } });
  const today = dayIn(new Date(), workspace.timezone);
  for (let i = 1; i <= 20; i++) {
    const d = addDays(today, -i);
    await prisma.metricDaily.create({ data: { date: day(d), level: "CAMPAIGN", entityId: camp.id, adAccountId: adAccount.id, campaignId: camp.id, platform: "META", spend: 1000, conversions: 2, impressions: 1000, clicks: 20 } });
    await prisma.metricDaily.create({ data: { date: day(d), level: "CAMPAIGN", entityId: old.id, adAccountId: adAccount.id, campaignId: old.id, platform: "META", spend: 500 } });
    await prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: `x:${randomToken(6)}`, fields: {}, createdTime: new Date(`${d}T08:00:00Z`), campaignId: camp.id } });
  }
  return { owner, org, workspace, manager, managerMember, adAccount, connection, camp, old, today };
}

async function portalClient(s: Awaited<ReturnType<typeof setup>>) {
  const client = await createUser({ name: "Rahul Client" });
  await addMember(s.org.id, client, "CLIENT", [s.workspace.id]);
  await prisma.clientPortal.create({ data: { orgId: s.org.id, enabled: true } });
  await prisma.portalWorkspace.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, enabled: true, widgets: ["spend", "leads"] } });
  await prisma.portalDomain.create({ data: { orgId: s.org.id, hostname: HOST, verificationToken: randomToken(12), verifiedAt: new Date() } });
  const server = await app();
  const login = await request(server).post("/api/portal/auth/login").set("X-Forwarded-Host", HOST).send({ email: client.email, password: PASSWORD });
  expect(login.status).toBe(204);
  const cookie = (login.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
  const portal = (method: "get" | "post", path: string) => request(server)[method](`/api/portal/w/${s.workspace.id}${path}`).set("X-Forwarded-Host", HOST).set("Cookie", cookie);
  return { client, portal, server };
}

describe("client health score", () => {
  it("scores a client from its signals with reasons, keeps history once a day, and limits who sees it", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const ws = `/api/workspaces/${s.workspace.id}`;

    const empty = await api.get(`${ws}/client-health`);
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({ current: null, history: [], settings: { ownerId: null, feedbackEnabled: false } });
    expect(empty.body.weights.reduce((t: number, w: { weight: number }) => t + w.weight, 0)).toBe(100);

    // Things go wrong: an invoice 40 days overdue, two overdue tasks, the login expired.
    await prisma.invoice.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, status: "OVERDUE", currency: "INR", taxMode: "GST", gstRate: 18, total: 50000, dueDate: day(addDays(s.today, -40)) } });
    for (const t of ["Fix pixel", "New banners"]) await prisma.workTask.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, title: t, dueAt: new Date(Date.now() - 3 * 86_400_000) } });
    await prisma.platformConnection.update({ where: { id: s.connection.id }, data: { status: "EXPIRED" } });

    const res = await api.post(`${ws}/client-health/refresh`);
    expect(res.status).toBe(200);
    const cur = res.body.current;
    expect(cur.score).toBeLessThan(80);
    expect(cur.day).toBe(s.today);
    const byKey = Object.fromEntries(cur.components.map((c: { key: string }) => [c.key, c]));
    expect(byKey.invoices).toMatchObject({ applicable: true, detail: "1 invoice overdue, the oldest by 40 days" });
    expect(byKey.tasks).toMatchObject({ score: 45, detail: "2 tasks past the due date" });
    expect(byKey.connections).toMatchObject({ score: 30 });
    expect(byKey.feedback).toMatchObject({ applicable: false });
    expect(cur.reasons[0]).toMatch(/^Invoices: 1 invoice overdue/);

    // The worker scores each client once per local day.
    expect(await scoreDueClients(new Date())).toMatchObject({ scored: 0 });
    await prisma.clientHealthScore.deleteMany({});
    expect(await scoreDueClients(new Date())).toMatchObject({ scored: 1, failed: 0 });
    expect(await prisma.clientHealthScore.count()).toBe(1);

    // Analysts and clients can't see it; managers only for their own clients.
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).get(`${ws}/client-health`)).status).toBe(403);
    expect((await (await as(analyst)).get(`/api/orgs/${s.org.id}/client-health`)).status).toBe(403);

    const other = await createWorkspace(s.org.id, { name: "Zeta Foods" });
    const ownerView = await api.get(`/api/orgs/${s.org.id}/client-health`);
    expect(ownerView.status).toBe(200);
    expect(ownerView.body.clients.map((c: { workspaceName: string }) => c.workspaceName)).toEqual([s.workspace.name, "Zeta Foods"]);
    expect(ownerView.body.clients[0]).toMatchObject({ score: cur.score, level: cur.level, topReason: cur.reasons[0] });
    expect(ownerView.body.clients[1]).toMatchObject({ score: null, level: null });
    const managerView = await (await as(s.manager)).get(`/api/orgs/${s.org.id}/client-health`);
    expect(managerView.body.clients.map((c: { workspaceId: string }) => c.workspaceId)).toEqual([s.workspace.id]);
    expect((await (await as(s.manager)).get(`/api/workspaces/${other.id}/client-health`)).status).toBe(404);
  });

  it("alerts the account owner when the level gets worse, not on a steady score", async () => {
    const s = await setup();
    const api = await as(s.owner);
    expect((await api.put(`/api/workspaces/${s.workspace.id}/client-health/settings`).send({ ownerId: s.manager.id, feedbackEnabled: false, feedbackEveryMonths: 1, feedbackDay: 5 })).status).toBe(200);
    const outsider = await createUser();
    await addMember(s.org.id, outsider, "MANAGER", []);
    const bad = await api.put(`/api/workspaces/${s.workspace.id}/client-health/settings`).send({ ownerId: outsider.id, feedbackEnabled: false, feedbackEveryMonths: 1, feedbackDay: 5 });
    expect(bad.status).toBe(400);

    // A week of "Healthy" history, then today the client is in trouble.
    for (let i = 1; i <= 7; i++) await prisma.clientHealthScore.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, day: addDays(s.today, -i), score: 90, level: "healthy", components: [], signals: {} } });
    await prisma.invoice.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, status: "OVERDUE", currency: "INR", taxMode: "GST", gstRate: 18, dueDate: day(addDays(s.today, -90)) } });
    await prisma.platformConnection.update({ where: { id: s.connection.id }, data: { status: "ERROR" } });
    for (let i = 0; i < 5; i++) await prisma.workTask.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, title: `Late ${i}`, dueAt: new Date(Date.now() - 86_400_000) } });
    expect(await scoreDueClients(new Date())).toMatchObject({ scored: 1, alerts: 1 });
    const notes = await prisma.notification.findMany({ where: { type: "client_work.health_drop" } });
    expect(notes.map((n) => n.userId)).toEqual([s.manager.id]);
    expect(notes[0]!.title).toMatch(/health went from Healthy to (Watch|At risk)$/);
    expect(notes[0]!.link).toBe(`/w/${s.workspace.id}/health`);

    // Scoring again the same day (a manual refresh) doesn't alert twice.
    await (await as(s.owner)).post(`/api/workspaces/${s.workspace.id}/client-health/refresh`);
    expect(await prisma.notification.count({ where: { type: "client_work.health_drop" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "client_success.settings_updated" } })).toBe(1);
  });
});

describe("feedback (NPS)", () => {
  it("emails one-click links, records a score by signed token, and turns a low score into a task for the account owner", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const ws = `/api/workspaces/${s.workspace.id}`;
    expect((await api.post(`${ws}/client-health/feedback/send`)).status).toBe(400); // nobody to ask yet

    await prisma.clientUpdateSettings.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, contacts: [{ name: "Meera Client", email: "meera@client.test", whatsapp: null }] } });
    await api.put(`${ws}/client-health/settings`).send({ ownerId: s.manager.id, feedbackEnabled: true, feedbackEveryMonths: 1, feedbackDay: 5 });
    const sent = await api.post(`${ws}/client-health/feedback/send`);
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ sent: 1, alreadyAnswered: 0 });
    const mail = mails.find((m) => m.includes("to=meera@client.test"))!;
    expect(mail).toMatch(/subject="How are we doing\? A quick question from Bright Agency"/);
    const token = mail.match(/link=http:\/\/localhost:3100\/feedback\/([\w-]+\.[\w-]+)/)![1]!;

    const pub = await anonymous();
    const opened = await pub.get(`/api/portal/feedback/${token}`);
    expect(opened.status).toBe(200);
    expect(opened.body).toMatchObject({ agency: "Bright Agency", workspace: s.workspace.name, name: "Meera Client", score: null });
    // A forged signature or a made-up token opens nothing.
    expect((await pub.get(`/api/portal/feedback/${token.split(".")[0]}.AAAA`)).status).toBe(404);
    expect((await pub.get(`/api/portal/feedback/${randomToken(24)}.x`)).status).toBe(404);
    expect((await pub.post(`/api/portal/feedback/${token}`).send({ score: 11 })).status).toBe(422);

    const answered = await pub.post(`/api/portal/feedback/${token}`).send({ score: 4, comment: "Leads are poor quality" });
    expect(answered.status).toBe(200);
    expect(answered.body).toMatchObject({ score: 4, comment: "Leads are poor quality" });
    const fb = await prisma.clientFeedback.findFirstOrThrow();
    expect(fb).toMatchObject({ score: 4, channel: "email", round: s.today.slice(0, 7) });
    const task = await prisma.workTask.findUniqueOrThrow({ where: { id: fb.taskId! } });
    expect(task).toMatchObject({ title: "Low feedback score 4/10 from Meera Client", priority: "HIGH", assigneeId: s.manager.id, clientVisible: false });
    expect((await prisma.notification.findMany({ where: { type: "client_work.feedback_low" } })).map((n) => n.userId)).toEqual([s.manager.id]);

    // Changing the answer keeps one task.
    await pub.post(`/api/portal/feedback/${token}`).send({ score: 2 });
    expect(await prisma.workTask.count()).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "feedback.received" } })).toBe(2);

    // Asking again this month skips who already answered.
    expect((await api.post(`${ws}/client-health/feedback/send`)).body).toMatchObject({ sent: 0, alreadyAnswered: 1 });

    // Results: the client's NPS and the agency's trend; the health score reads the rating too.
    const detail = await api.post(`${ws}/client-health/refresh`);
    expect(detail.body.feedback).toMatchObject({ nps: -100, average: 2, responses: 1 });
    expect(detail.body.current.components.find((c: { key: string }) => c.key === "feedback")).toMatchObject({ applicable: true, detail: "Average rating 2/10 from 1 answer" });
    const overview = await api.get(`/api/orgs/${s.org.id}/client-health`);
    expect(overview.body.nps).toBe(-100);
    expect(overview.body.npsTrend).toHaveLength(12);
    expect(overview.body.clients[0]).toMatchObject({ lastRating: 2, nps: -100 });

    // An expired link is closed.
    await prisma.clientFeedback.update({ where: { id: fb.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const late = await pub.post(`/api/portal/feedback/${token}`).send({ score: 9 });
    expect(late.status).toBe(410);
  });

  it("sends due surveys on schedule once, and lets a portal client answer in the portal", async () => {
    const s = await setup();
    const { client, portal } = await portalClient(s);
    await prisma.clientSuccessSettings.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, feedbackEnabled: true, feedbackEveryMonths: 3, feedbackDay: 5, nextFeedbackAt: new Date(Date.now() - 60_000) } });

    const now = new Date();
    expect(await sendDueFeedback(now)).toEqual({ due: 1, sent: 1 });
    expect(await sendDueFeedback(now)).toEqual({ due: 0, sent: 0 });
    const settings = await prisma.clientSuccessSettings.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(settings.nextFeedbackAt!.getTime()).toBeGreaterThan(now.getTime() + 60 * 86_400_000);
    // Links point at the agency's portal domain.
    expect(mails.find((m) => m.includes(`to=${client.email}`))).toContain(`link=https://${HOST}/feedback/`);

    const open = await portal("get", "/feedback");
    expect(open.status).toBe(200);
    expect(open.body.open).toMatchObject({ agency: "Bright Agency", score: null });
    const done = await portal("post", "/feedback").send({ score: 10, comment: "Great team" });
    expect(done.status).toBe(200);
    expect(done.body.open).toMatchObject({ score: 10, comment: "Great team" });
    expect(await prisma.clientFeedback.findFirstOrThrow()).toMatchObject({ channel: "portal", score: 10, taskId: null });
    expect(await prisma.workTask.count()).toBe(0);

    // The owner previewing the portal can't answer for the client.
    const ownerLogin = await request(await app()).post("/api/portal/auth/login").set("X-Forwarded-Host", HOST).send({ email: s.owner.email, password: PASSWORD });
    if (ownerLogin.status === 204) {
      const cookie = (ownerLogin.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
      const r = await request(await app()).post(`/api/portal/w/${s.workspace.id}/feedback`).set("X-Forwarded-Host", HOST).set("Cookie", cookie).send({ score: 1 });
      expect(r.status).toBe(403);
    }
  });
});

describe("change log", () => {
  it("pulls changes from the activity log and approvals, lets the agency edit, hide and add, and shows the visible ones to the client", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const ws = `/api/workspaces/${s.workspace.id}`;
    const at = (d: string) => new Date(`${d}T06:00:00Z`);
    await prisma.auditLog.createMany({
      data: [
        { orgId: s.org.id, workspaceId: s.workspace.id, userId: s.owner.id, action: "campaign.paused", entityType: "campaign", entityId: s.old.id, entityName: "Old Promo (Meta Ads)", createdAt: at(addDays(s.today, -5)) },
        { orgId: s.org.id, workspaceId: s.workspace.id, userId: null, action: "campaign.budget_changed", entityType: "campaign", entityId: s.camp.id, entityName: "Diwali Sale (Meta Ads)", changes: { dailyBudget: { from: 1000, to: 1500 }, via: { from: null, to: "Rule: Scale winners" } }, createdAt: at(addDays(s.today, -4)) },
        { orgId: s.org.id, workspaceId: s.workspace.id, userId: s.owner.id, action: "workspace.updated", entityType: "workspace", entityId: s.workspace.id, createdAt: at(addDays(s.today, -4)) },
      ],
    });
    await prisma.clientApproval.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, kind: "CREATIVE", title: "Winter banners", status: "APPROVED", decidedAt: at(addDays(s.today, -3)) } });

    const list = await api.get(`${ws}/change-log`);
    expect(list.status).toBe(200);
    expect(list.body.map((e: { title: string }) => e.title)).toEqual(['Went ahead with "Winter banners" after your approval', "Raised the daily budget of Diwali Sale from ₹1,000 to ₹1,500", "Paused Old Promo"]);
    expect(list.body[1]).toMatchObject({ kind: "budget", via: "Rule: Scale winners", by: null, source: "audit" });
    expect(list.body[2]).toMatchObject({ kind: "pause", by: "Asha Owner" });
    // Syncing again adds nothing.
    expect((await api.get(`${ws}/change-log`)).body).toHaveLength(3);

    const [approvalEntry, budgetEntry, pauseEntry] = list.body as { id: string }[];
    // AI reason grounded in the numbers before the change: a made-up number falls back to the template.
    const good: ChangeReasonAi = vi.fn(async () => ({ data: { reason: "It cost ₹1,000.00 a day and kept bringing leads, so we raised its budget." }, model: "stub", inputTokens: 200, outputTokens: 30 }));
    setChangeReasonAi(good);
    const sug = await api.post(`${ws}/change-log/${budgetEntry!.id}/suggest-reason`);
    expect(sug.status).toBe(200);
    expect(sug.body).toMatchObject({ source: "AI", reason: "It cost ₹1,000.00 a day and kept bringing leads, so we raised its budget." });
    expect(sug.body.facts.before).toMatchObject({ days: 7, spend: "₹7,000", results: 7, costPerResult: "₹1,000" });
    setChangeReasonAi(vi.fn(async () => ({ data: { reason: "Leads went up 45% so we raised it." }, model: "stub", inputTokens: 200, outputTokens: 30 })));
    const fallback = await api.post(`${ws}/change-log/${budgetEntry!.id}/suggest-reason`);
    expect(fallback.body).toMatchObject({ source: "TEMPLATE", reason: "In the week before, it brought 7 results at ₹1,000 each, so we moved budget to match." });
    expect(fallback.body.fallbackReason).toMatch(/numbers that aren't in the facts \(45\)/);

    const saved = await api.patch(`${ws}/change-log/${budgetEntry!.id}`).send({ reason: sug.body.reason, reasonFromAi: true });
    expect(saved.body).toMatchObject({ reason: sug.body.reason, reasonSource: "AI" });
    const edited = await api.patch(`${ws}/change-log/${pauseEntry!.id}`).send({ title: "Paused Old Promo for the festive season", reason: "It wasn't bringing leads." });
    expect(edited.body).toMatchObject({ title: "Paused Old Promo for the festive season", edited: true, reasonSource: "EDITED" });
    expect((await api.patch(`${ws}/change-log/${approvalEntry!.id}`).send({ hidden: true })).body).toMatchObject({ hidden: true });
    const manual = await api.post(`${ws}/change-log`).send({ title: "Moved ₹5,000 to Google Search", kind: "budget", reason: "Search brings cheaper leads." });
    expect(manual.status).toBe(201);
    expect((await api.delete(`${ws}/change-log/${pauseEntry!.id}`)).status).toBe(409);
    expect((await api.post(`${ws}/change-log`).send({ title: "Future", kind: "other", day: addDays(s.today, 2) })).status).toBe(400);
    expect(await prisma.auditLog.count({ where: { action: { in: ["change_log.updated", "change_log.created"] } } })).toBe(4);
    expect((await api.get(`${ws}/change-log?hidden=0`)).body).toHaveLength(3);

    // Analysts read, only managers and up edit.
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).get(`${ws}/change-log`)).status).toBe(200);
    expect((await (await as(analyst)).patch(`${ws}/change-log/${pauseEntry!.id}`).send({ hidden: true })).status).toBe(403);

    // The portal shows the visible entries, without people or automation names.
    const { portal } = await portalClient(s);
    const changes = await portal("get", "/changes");
    expect(changes.status).toBe(200);
    expect(changes.body.map((c: { title: string }) => c.title)).toEqual(["Moved ₹5,000 to Google Search", "Raised the daily budget of Diwali Sale from ₹1,000 to ₹1,500", "Paused Old Promo for the festive season"]);
    expect(changes.body[1]).toEqual({ id: budgetEntry!.id, day: addDays(s.today, -4), kind: "budget", title: "Raised the daily budget of Diwali Sale from ₹1,000 to ₹1,500", reason: sug.body.reason, automated: true });

    // Client updates say "What we changed" from the same log, reasons included (and the number check allows them).
    await prisma.clientUpdateSettings.create({ data: { workspaceId: s.workspace.id, orgId: s.org.id, frequency: "weekly", language: "hinglish" } });
    const preview = await api.post(`${ws}/client-updates/preview`).send({});
    expect(preview.status).toBe(200);
    expect(preview.body.facts.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ change: "Raised the daily budget of Diwali Sale from ₹1,000 to ₹1,500", reason: sug.body.reason }),
        expect.objectContaining({ change: "Paused Old Promo for the festive season", reason: "It wasn't bringing leads." }),
      ]),
    );
    expect(preview.body.facts.changes.some((c: { change: string }) => c.change.includes("Winter banners"))).toBe(false);
    expect(preview.body.text).toContain("Changes we made:");
  });
});

describe("meeting decks", () => {
  it("makes a monthly deck as PPTX and PDF in the worker, downloads it, and shares it in the portal", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const ws = `/api/workspaces/${s.workspace.id}`;
    const created = await api.post(`${ws}/meeting-decks`).send({ kind: "monthly", periodOf: addDays(s.today, -10), language: "en" });
    expect(created.status).toBe(202);
    expect(created.body).toMatchObject({ kind: "monthly", status: "queued", hasPptx: false, sharedInPortal: false });
    // The same period again while it is being made returns the same deck.
    expect((await api.post(`${ws}/meeting-decks`).send({ kind: "monthly", periodOf: addDays(s.today, -10), language: "en" })).body.id).toBe(created.body.id);
    expect((await api.patch(`${ws}/meeting-decks/${created.body.id}`).send({ sharedInPortal: true })).status).toBe(409);

    const deck = await generateMeetingDeck(created.body.id);
    expect(deck).toMatchObject({ status: "ready", error: null });
    expect(await generateMeetingDeck(created.body.id)).toBeNull(); // claimed once
    const data = deck!.data as { facts: { metrics: { spend: { value: number } } }; channels: { name: string }[]; narrative: { source: string } };
    expect(data.channels.map((c) => c.name)).toEqual(["Meta Ads"]);
    expect(data.narrative.source).toBe("TEMPLATE"); // no AI configured in tests
    expect(data.facts.metrics.spend.value).toBeGreaterThan(0);

    const pptx = await api.get(`${ws}/meeting-decks/${created.body.id}/download?format=pptx`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pptx.status).toBe(200);
    expect(pptx.headers["content-type"]).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(pptx.headers["content-disposition"]).toMatch(/^attachment; filename\*=UTF-8''.*\.pptx$/);
    expect((pptx.body as Buffer).subarray(0, 2).toString()).toBe("PK");
    const pdf = await api.get(`${ws}/meeting-decks/${created.body.id}/download?format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");

    // Not in the portal until shared.
    const { portal } = await portalClient(s);
    expect((await portal("get", "/decks")).body).toEqual([]);
    expect((await portal("get", `/decks/${created.body.id}/download`)).status).toBe(404);
    const shared = await api.patch(`${ws}/meeting-decks/${created.body.id}`).send({ sharedInPortal: true });
    expect(shared.body).toMatchObject({ status: "ready", sharedInPortal: true, hasPptx: true, hasPdf: true });
    expect((await portal("get", "/decks")).body).toEqual([expect.objectContaining({ id: created.body.id, kind: "monthly" })]);
    const dl = await portal("get", `/decks/${created.body.id}/download?format=pdf`);
    expect(dl.status).toBe(200);
    expect(dl.headers["content-type"]).toBe("application/pdf");
    expect(await prisma.auditLog.count({ where: { action: { in: ["meeting_deck.created", "meeting_deck.shared"] } } })).toBe(2);

    // Analysts can't make decks; deleting removes it.
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).post(`${ws}/meeting-decks`).send({ kind: "monthly" })).status).toBe(403);
    expect((await api.delete(`${ws}/meeting-decks/${created.body.id}`)).status).toBe(204);
    expect(await prisma.meetingDeck.count()).toBe(0);
  });
});

async function anonymous() {
  return request(await app());
}
