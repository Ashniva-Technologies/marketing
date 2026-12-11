/**
 * Client approvals, requests and tasks: the agency sends items to a workspace's clients, clients
 * approve or ask for changes in the portal (threaded comments, image pins, versions), a draft that
 * needs approval can't be published until approved (owner/admin override, audit-logged), client
 * requests become tasks with attachments, the agency's board and "My tasks", notifications both
 * ways and the worker's overdue reminders. Isolation: portal users only reach their workspace.
 */
import { checkClientWorkReminders, getSyncQueue, randomToken } from "@ashniva/core";
import { BUILDER_SPECS, newDraft, starterContent, type BuilderDraft } from "@ashniva/shared";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPortalHost } from "../../apps/api/src/lib/portal-host";
import { app, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { PASSWORD, addMember, createConnection, createOrg, createUser, createWorkspace } from "../helpers/factories";

const HOST = "portal.agency-work.test";
const OTHER_HOST = "portal.other-agency.test";
// A 1×1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let mails: string[] = [];
beforeEach(async () => {
  await resetDb();
  forgetPortalHost();
  mails = [];
  vi.spyOn(console, "info").mockImplementation((...args: unknown[]) => {
    mails.push(args.map(String).join(" "));
  });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await getSyncQueue().close();
});

async function on(host: string, cookie?: string) {
  const server = await app();
  const wrap = (method: "get" | "post" | "put" | "delete") => (url: string) => {
    const r = request(server)[method](url).set("X-Forwarded-Host", host);
    return cookie ? r.set("Cookie", cookie) : r;
  };
  return { get: wrap("get"), post: wrap("post"), put: wrap("put"), delete: wrap("delete") };
}

const cookiesOf = (res: request.Response) => ((res.headers["set-cookie"] as unknown as string[] | undefined) ?? []).map((c) => c.split(";")[0]).join("; ");

async function portalLogin(host: string, email: string) {
  const res = await (await on(host)).post("/api/portal/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(204);
  return on(host, cookiesOf(res));
}

/** An agency on the Agency plan with a live portal: a client in workspace 1, workspace 2 outside the portal. */
async function agency(host = HOST, opts: { portal?: boolean } = {}) {
  const owner = await createUser({ name: "Olivia Owner" });
  const { org, workspace } = await createOrg(owner, { plan: "AGENCY", subscriptionStatus: "ACTIVE" });
  await prisma.organization.update({ where: { id: org.id }, data: { brandName: "Agency Co", brandColor: "#112233" } });
  const second = await createWorkspace(org.id, { name: "Second client" });
  const client = await createUser({ name: "Cara Client" });
  await addMember(org.id, client, "CLIENT", [workspace.id]);
  const manager = await createUser({ name: "Manny Manager" });
  await addMember(org.id, manager, "MANAGER", [workspace.id, second.id]);
  if (opts.portal !== false) {
    await prisma.clientPortal.create({ data: { orgId: org.id, enabled: true, appName: "Agency Co Portal", emailSenderName: "Agency Co" } });
    await prisma.portalWorkspace.create({ data: { workspaceId: workspace.id, orgId: org.id, enabled: true, widgets: ["spend"] } });
    await prisma.portalDomain.create({ data: { orgId: org.id, hostname: host, verificationToken: randomToken(12), verifiedAt: new Date() } });
  }
  return { owner, org, workspace, second, client, manager, base: `/api/workspaces/${workspace.id}`, pbase: `/api/portal/w/${workspace.id}` };
}

async function creative(orgId: string, workspaceId: string, name = "hero.png") {
  return prisma.creative.create({
    data: { orgId, workspaceId, name, type: "IMAGE", mimeType: "image/png", sizeBytes: 100, width: 1080, height: 1080, storageKey: `creatives/${randomToken(8)}/${name}`, url: `/api/files/creatives/${randomToken(8)}/${name}` },
  });
}

function amazonDraft(adAccountId: string, name = "Diwali SP"): BuilderDraft {
  const draft = newDraft(BUILDER_SPECS.AMAZON, adAccountId, { adProduct: "SPONSORED_PRODUCTS" }, name);
  draft.campaign.budget = 750;
  draft.adGroups[0]!.values.defaultBid = 4.5;
  draft.adGroups[0]!.ads[0]!.values.asin = "B0TESTASIN";
  return draft;
}

describe("approvals", () => {
  it("needs a live client portal for the workspace before anything is sent", async () => {
    const a = await agency(HOST, { portal: false });
    const c = await creative(a.org.id, a.workspace.id);
    const res = await (await as(a.owner)).post(`${a.base}/approvals`).send({ kind: "CREATIVE", title: "Hero image", creativeIds: [c.id] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PORTAL_REQUIRED");
  });

  it("creative: client pins a comment and asks for changes → task; agency sends v2 with what changed; client approves", async () => {
    const a = await agency();
    const c1 = await creative(a.org.id, a.workspace.id, "hero.png");
    const c2 = await creative(a.org.id, a.workspace.id, "hero-v2.png");
    const api = await as(a.manager);

    const sent = await api.post(`${a.base}/approvals`).send({ kind: "CREATIVE", title: "Diwali hero", creativeIds: [c1.id], note: "First cut", dueAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ status: "PENDING", version: 1, kind: "CREATIVE" });
    const id = sent.body.id as string;
    // The client was emailed in the agency's name with a link into their portal.
    expect(mails.some((m) => m.includes("Approval needed: Diwali hero") && m.includes(`${HOST}`) && m.includes(`/approvals/${id}`))).toBe(true);

    const portal = await portalLogin(HOST, (await prisma.user.findUniqueOrThrow({ where: { id: a.client.id } })).email);
    const list = await portal.get(`${a.pbase}/approvals`);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    // Internal ids never reach the portal; media links are absolute so the agency's domain can show them.
    expect(list.body[0]).toMatchObject({ id, draftId: null, overriddenAt: null });
    const detail = await portal.get(`${a.pbase}/approvals/${id}`);
    expect(detail.body.canDecide).toBe(true);
    expect(detail.body.versions[0].snapshot.media[0].url).toMatch(/^https?:\/\/.+\/api\/files\//);

    // A pin must be on one of the version's images.
    expect((await portal.post(`${a.pbase}/approvals/${id}/comments`).send({ body: "Logo too small", pin: { mediaId: c2.id, x: 0.2, y: 0.3 } })).status).toBe(400);
    const pinned = await portal.post(`${a.pbase}/approvals/${id}/comments`).send({ body: "Logo too small", pin: { mediaId: c1.id, x: 0.2, y: 0.3 } });
    expect(pinned.status).toBe(201);
    const reply = await api.post(`${a.base}/approvals/${id}/comments`).send({ body: "Will fix", parentId: pinned.body.id });
    expect(reply.status).toBe(201);

    // "Request changes" needs a comment.
    expect((await portal.post(`${a.pbase}/approvals/${id}/decision`).send({ decision: "CHANGES_REQUESTED", version: 1 })).status).toBe(422);
    const changes = await portal.post(`${a.pbase}/approvals/${id}/decision`).send({ decision: "CHANGES_REQUESTED", version: 1, comment: "Bigger logo please" });
    expect(changes.status).toBe(200);
    expect(changes.body.status).toBe("CHANGES_REQUESTED");
    const thread = changes.body.thread as { body: string; parentId: string | null; pin: unknown; decision: string | null; fromClient: boolean }[];
    expect(thread.find((t) => t.body === "Logo too small")).toMatchObject({ pin: { x: 0.2, y: 0.3 }, fromClient: true });
    expect(thread.find((t) => t.body === "Will fix")).toMatchObject({ parentId: pinned.body.id, fromClient: false });

    // The requested changes became a task for whoever sent it, and the agency was notified.
    const task = await prisma.workTask.findFirstOrThrow({ where: { approvalId: id } });
    expect(task).toMatchObject({ assigneeId: a.manager.id, status: "TODO", clientVisible: false });
    expect(await prisma.notification.count({ where: { userId: a.owner.id, type: "client_work.changes_requested" } })).toBe(1);

    const v2 = await api.post(`${a.base}/approvals/${id}/versions`).send({ creativeIds: [c2.id], note: "Bigger logo" });
    expect(v2.status).toBe(201);
    expect(v2.body).toMatchObject({ status: "PENDING", version: 2 });
    expect(v2.body.versions[1].changes).toEqual(expect.arrayContaining([{ field: "Media", from: null, to: "Added hero-v2.png" }, { field: "Media", from: "Removed hero.png", to: null }]));

    // A decision on the old version is refused.
    expect((await portal.post(`${a.pbase}/approvals/${id}/decision`).send({ decision: "APPROVED", version: 1 })).status).toBe(409);
    const ok = await portal.post(`${a.pbase}/approvals/${id}/decision`).send({ decision: "APPROVED", version: 2 });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: "APPROVED", decidedBy: "Cara Client" });
    expect(await prisma.notification.count({ where: { userId: a.owner.id, type: "client_work.approved" } })).toBe(1);

    const actions = (await prisma.auditLog.findMany({ where: { orgId: a.org.id, entityId: id }, select: { action: true } })).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(["approval.sent", "approval.commented", "approval.changes_requested", "approval.version_sent", "approval.approved"]));
  });

  it("ad copy and landing pages are shown as the client will see them", async () => {
    const a = await agency();
    const api = await as(a.owner);
    const copy = await api.post(`${a.base}/approvals`).send({ kind: "AD_COPY", title: "Variants", copy: [{ headline: "Diwali sale", primaryText: "50% off" }, { headline: "", primaryText: "" }] });
    expect(copy.status).toBe(201);
    expect(copy.body.versions[0].snapshot.copy).toHaveLength(1);
    const v2 = await api.post(`${a.base}/approvals/${copy.body.id}/versions`).send({ copy: [{ headline: "Diwali mega sale", primaryText: "50% off" }] });
    expect(v2.body.versions[1].changes).toEqual([{ field: "Copy 1 › headline", from: "Diwali sale", to: "Diwali mega sale" }]);

    const page = await prisma.landingPage.create({
      data: { orgId: a.org.id, workspaceId: a.workspace.id, slug: "offer", title: "Diwali offer", content: starterContent("lead", "Big Diwali offer") as object },
    });
    const lp = await api.post(`${a.base}/approvals`).send({ kind: "LANDING_PAGE", title: "Offer page", landingPageId: page.id });
    expect(lp.status).toBe(201);
    const portal = await portalLogin(HOST, (await prisma.user.findUniqueOrThrow({ where: { id: a.client.id } })).email);
    const html = await portal.get(`${a.pbase}/approvals/${lp.body.id}/versions/1/page`);
    expect(html.status).toBe(200);
    expect(html.headers["content-security-policy"]).toContain("sandbox");
    expect(html.text).toContain("Big Diwali offer");
    expect(html.text).not.toContain("<script");
    // Editing the page later doesn't change what the client is reviewing.
    await prisma.landingPage.update({ where: { id: page.id }, data: { content: starterContent("blank", "Something else") as object } });
    expect((await portal.get(`${a.pbase}/approvals/${lp.body.id}/versions/1/page`)).text).toContain("Big Diwali offer");
  });

  it("only clients decide; agency members previewing the portal can't approve", async () => {
    const a = await agency();
    const c = await creative(a.org.id, a.workspace.id);
    const sent = await (await as(a.owner)).post(`${a.base}/approvals`).send({ kind: "CREATIVE", title: "Hero", creativeIds: [c.id] });
    const ownerPortal = await portalLogin(HOST, (await prisma.user.findUniqueOrThrow({ where: { id: a.owner.id } })).email);
    expect((await ownerPortal.get(`${a.pbase}/approvals/${sent.body.id}`)).body.canDecide).toBe(false);
    expect((await ownerPortal.post(`${a.pbase}/approvals/${sent.body.id}/decision`).send({ decision: "APPROVED", version: 1 })).status).toBe(403);
  });
});

describe("draft publishing gate", () => {
  it("a draft waiting for the client can't be published; managers can't override, owners can with a reason", async () => {
    const a = await agency();
    const { adAccount } = await createConnection(a.org.id, { platform: "AMAZON", workspaceId: a.workspace.id });
    const owner = await as(a.owner);
    const manager = await as(a.manager);
    const draft = await owner.post(`${a.base}/drafts`).send({ name: "Diwali SP", payload: amazonDraft(adAccount.id) });
    expect(draft.status).toBe(201);
    const sent = await manager.post(`${a.base}/approvals`).send({ kind: "DRAFT", title: "Diwali campaign", draftId: draft.body.id });
    expect(sent.status).toBe(201);
    expect(sent.body.versions[0].snapshot.draft).toMatchObject({ platform: "AMAZON", name: "Diwali SP" });
    // Only one open approval per draft.
    expect((await manager.post(`${a.base}/approvals`).send({ kind: "DRAFT", title: "Again", draftId: draft.body.id })).status).toBe(409);

    const state = await manager.get(`${a.base}/drafts/${draft.body.id}/approval`);
    expect(state.body).toMatchObject({ blocked: true, stale: false, portalReady: true, approval: { status: "PENDING" } });

    const blocked = await manager.post(`${a.base}/drafts/${draft.body.id}/launch`).send({});
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("CLIENT_APPROVAL_REQUIRED");
    expect((await manager.post(`${a.base}/drafts/${draft.body.id}/launch`).send({ override: true, reason: "Client said yes on call" })).status).toBe(403);
    expect((await owner.post(`${a.base}/drafts/${draft.body.id}/launch`).send({ override: true, reason: "" })).body.error.code).toBe("CLIENT_APPROVAL_REQUIRED");

    const launched = await owner.post(`${a.base}/drafts/${draft.body.id}/launch`).send({ override: true, reason: "Client said yes on call" });
    expect(launched.body.error?.code).not.toBe("CLIENT_APPROVAL_REQUIRED");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { orgId: a.org.id, action: "approval.override" } });
    expect(log).toMatchObject({ userId: a.owner.id, entityId: sent.body.id });
    expect(JSON.stringify(log.changes)).toContain("Client said yes on call");
    expect((await prisma.clientApproval.findUniqueOrThrow({ where: { id: sent.body.id } })).overriddenById).toBe(a.owner.id);
  });

  it("approval unblocks publishing; editing the draft afterwards needs approval again", async () => {
    const a = await agency();
    const { adAccount } = await createConnection(a.org.id, { platform: "AMAZON", workspaceId: a.workspace.id });
    const owner = await as(a.owner);
    const draft = await owner.post(`${a.base}/drafts`).send({ name: "Diwali SP", payload: amazonDraft(adAccount.id) });
    const sent = await owner.post(`${a.base}/approvals`).send({ kind: "DRAFT", title: "Diwali campaign", draftId: draft.body.id });
    const portal = await portalLogin(HOST, (await prisma.user.findUniqueOrThrow({ where: { id: a.client.id } })).email);
    expect((await portal.post(`${a.pbase}/approvals/${sent.body.id}/decision`).send({ decision: "APPROVED", version: 1 })).status).toBe(200);
    expect((await owner.get(`${a.base}/drafts/${draft.body.id}/approval`)).body).toMatchObject({ blocked: false, stale: false });

    const edited = amazonDraft(adAccount.id);
    edited.campaign.budget = 900;
    expect((await owner.patch(`${a.base}/drafts/${draft.body.id}`).send({ name: "Diwali SP", payload: edited })).status).toBe(200);
    expect((await owner.get(`${a.base}/drafts/${draft.body.id}/approval`)).body).toMatchObject({ blocked: true, stale: true });
    const res = await owner.post(`${a.base}/drafts/${draft.body.id}/launch`).send({});
    expect(res.body.error.code).toBe("CLIENT_APPROVAL_REQUIRED");
    expect(res.body.error.message).toMatch(/changed after the client approved/);

    // v2 shows the change; once approved, publishing goes through the gate.
    const v2 = await owner.post(`${a.base}/approvals/${sent.body.id}/versions`).send({ note: "Budget up" });
    expect(v2.body.versions[1].changes).toEqual(expect.arrayContaining([expect.objectContaining({ from: "750", to: "900" })]));
    await portal.post(`${a.pbase}/approvals/${sent.body.id}/decision`).send({ decision: "APPROVED", version: 2 });
    const launched = await owner.post(`${a.base}/drafts/${draft.body.id}/launch`).send({});
    expect(launched.body.error?.code).not.toBe("CLIENT_APPROVAL_REQUIRED");
  });
});

describe("requests and tasks", () => {
  it("a client request with files becomes a visible task; internal comments stay internal; done emails the requester", async () => {
    const a = await agency();
    const email = (await prisma.user.findUniqueOrThrow({ where: { id: a.client.id } })).email;
    const portal = await portalLogin(HOST, email);

    const bad = await portal.post(`${a.pbase}/requests`).field("title", "Diwali campaign").attach("files", Buffer.from("MZ\0\0binary"), { filename: "virus.exe", contentType: "application/octet-stream" });
    expect(bad.status).toBe(400);
    const fake = await portal.post(`${a.pbase}/requests`).field("title", "Diwali campaign").attach("files", Buffer.from("not a png"), { filename: "x.png", contentType: "image/png" });
    expect(fake.status).toBe(400);
    const big = await portal.post(`${a.pbase}/requests`).field("title", "Diwali campaign").attach("files", Buffer.alloc(10 * 1024 * 1024 + 10, 65), { filename: "big.txt", contentType: "text/plain" });
    expect(big.status).toBe(413);

    const created = await portal
      .post(`${a.pbase}/requests`)
      .field("title", "Diwali campaign")
      .field("description", "Launch by 20th, 30% off")
      .field("priority", "HIGH")
      .field("dueAt", "2027-01-20")
      .attach("files", PNG, { filename: "brief.png", contentType: "image/png" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ title: "Diwali campaign", status: "TODO", priority: "HIGH", isRequest: true, requestedBy: "Cara Client", attachments: [{ name: "brief.png", contentType: "image/png" }] });
    const id = created.body.id as string;
    expect(await prisma.notification.count({ where: { userId: a.owner.id, type: "client_work.request" } })).toBe(1);

    const agencyApi = await as(a.manager);
    const board = await agencyApi.get(`${a.base}/tasks`);
    expect(board.body.find((t: { id: string }) => t.id === id)).toMatchObject({ requestedBy: "Cara Client", clientVisible: true });
    const file = await agencyApi.get(`${a.base}/tasks/${id}/attachments/0`);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(file.headers["content-security-policy"]).toContain("sandbox");

    await agencyApi.patch(`${a.base}/tasks/${id}`).send({ status: "IN_PROGRESS", assigneeId: a.manager.id });
    await agencyApi.post(`${a.base}/tasks/${id}/comments`).send({ body: "Margin is thin here", internal: true });
    await agencyApi.post(`${a.base}/tasks/${id}/comments`).send({ body: "Working on it!", internal: false });
    const seen = await portal.get(`${a.pbase}/tasks/${id}`);
    expect(seen.body.comments.map((c: { body: string }) => c.body)).toEqual(["Working on it!"]);
    expect(JSON.stringify(seen.body)).not.toContain("Margin is thin");

    mails = [];
    const done = await agencyApi.patch(`${a.base}/tasks/${id}`).send({ status: "DONE" });
    expect(done.body).toMatchObject({ status: "DONE", overdue: false });
    expect(done.body.completedAt).toBeTruthy();
    expect(mails.some((m) => m.includes("Done: Diwali campaign") && m.includes(email))).toBe(true);

    // Managers can't delete a client's request; owners can.
    expect((await agencyApi.delete(`${a.base}/tasks/${id}`)).status).toBe(403);
    expect((await (await as(a.owner)).delete(`${a.base}/tasks/${id}`)).status).toBe(204);
    const actions = (await prisma.auditLog.findMany({ where: { orgId: a.org.id, entityId: id }, select: { action: true } })).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(["request.created", "task.updated", "task.commented", "task.deleted"]));
  });

  it("tasks link only to this workspace's items and assign only to the agency team; My tasks spans workspaces", async () => {
    const a = await agency();
    const api = await as(a.owner);
    const foreign = await creative(a.org.id, a.second.id);
    expect((await api.post(`${a.base}/tasks`).send({ title: "x", creativeId: foreign.id })).status).toBe(400);
    expect((await api.post(`${a.base}/tasks`).send({ title: "x", assigneeId: a.client.id })).status).toBe(400);
    const mine = await creative(a.org.id, a.workspace.id);
    const t1 = await api.post(`${a.base}/tasks`).send({ title: "Make banner", creativeId: mine.id, assigneeId: a.manager.id, dueAt: new Date(Date.now() - 3600_000).toISOString() });
    expect(t1.status).toBe(201);
    expect(t1.body).toMatchObject({ overdue: true, assignee: { id: a.manager.id }, links: [{ kind: "creative", id: mine.id }] });
    expect(await prisma.notification.count({ where: { userId: a.manager.id, type: "client_work.task_assigned" } })).toBe(1);
    await api.post(`/api/workspaces/${a.second.id}/tasks`).send({ title: "Second client task", assigneeId: a.manager.id });
    await api.post(`${a.base}/tasks`).send({ title: "Not mine" });

    const my = await (await as(a.manager)).get(`/api/orgs/${a.org.id}/tasks`);
    expect(my.status).toBe(200);
    expect(my.body.map((t: { title: string }) => t.title).sort()).toEqual(["Make banner", "Second client task"]);
    expect(my.body.find((t: { title: string }) => t.title === "Second client task").workspaceName).toBe("Second client");

    // Overdue reminder: once per due date, to the assignee.
    await checkClientWorkReminders(new Date());
    await checkClientWorkReminders(new Date());
    expect(await prisma.notification.count({ where: { userId: a.manager.id, type: "client_work.task_overdue" } })).toBe(1);
  });

  it("reminds the client about approvals past their due date at most once a day, and respects their email choice", async () => {
    const a = await agency();
    const c = await creative(a.org.id, a.workspace.id);
    const sent = await (await as(a.owner)).post(`${a.base}/approvals`).send({ kind: "CREATIVE", title: "Hero", creativeIds: [c.id], dueAt: new Date(Date.now() - 60_000).toISOString() });
    mails = [];
    expect((await checkClientWorkReminders(new Date())).approvals).toBe(1);
    expect((await checkClientWorkReminders(new Date())).approvals).toBe(0);
    expect(mails.filter((m) => m.includes("Reminder: “Hero”"))).toHaveLength(1);

    const portal = await portalLogin(HOST, (await prisma.user.findUniqueOrThrow({ where: { id: a.client.id } })).email);
    expect((await portal.put(`${a.pbase}/notifications`).send({ clientWork: false })).body).toEqual({ clientWork: false });
    await prisma.clientApproval.update({ where: { id: sent.body.id }, data: { remindedAt: new Date(Date.now() - 2 * 86_400_000) } });
    mails = [];
    expect((await checkClientWorkReminders(new Date())).approvals).toBe(0);
    expect(mails.filter((m) => m.includes("Reminder"))).toHaveLength(0);
  });
});

describe("isolation and permissions", () => {
  it("portal users only see their own workspace; clients and other agencies never reach the agency's board", async () => {
    const a = await agency();
    const c = await creative(a.org.id, a.workspace.id);
    const owner = await as(a.owner);
    const sent = await owner.post(`${a.base}/approvals`).send({ kind: "CREATIVE", title: "Hero", creativeIds: [c.id] });
    const internal = await owner.post(`${a.base}/tasks`).send({ title: "Internal only" });

    // A client of another workspace of the same agency.
    const otherClient = await createUser();
    await addMember(a.org.id, otherClient, "CLIENT", [a.second.id]);
    await prisma.portalWorkspace.create({ data: { workspaceId: a.second.id, orgId: a.org.id, enabled: true, widgets: ["spend"] } });
    const other = await portalLogin(HOST, (await prisma.user.findUniqueOrThrow({ where: { id: otherClient.id } })).email);
    expect((await other.get(`${a.pbase}/approvals`)).status).toBe(404);
    expect((await other.get(`/api/portal/w/${a.second.id}/approvals/${sent.body.id}`)).status).toBe(404);

    // The workspace's own client doesn't see internal tasks.
    const portal = await portalLogin(HOST, (await prisma.user.findUniqueOrThrow({ where: { id: a.client.id } })).email);
    expect((await portal.get(`${a.pbase}/tasks`)).body).toEqual([]);
    expect((await portal.get(`${a.pbase}/tasks/${internal.body.id}`)).status).toBe(404);

    // Another agency's portal host can't reach this workspace.
    const b = await agency(OTHER_HOST);
    const bClient = await portalLogin(OTHER_HOST, (await prisma.user.findUniqueOrThrow({ where: { id: b.client.id } })).email);
    expect((await bClient.get(`${a.pbase}/approvals`)).status).toBe(404);

    // A Client-role member signed in to the main app can't open the board or send approvals.
    const clientApi = await as(a.client);
    expect((await clientApi.get(`${a.base}/tasks`)).status).toBe(403);
    expect((await clientApi.get(`${a.base}/approvals`)).status).toBe(403);
    expect((await clientApi.get(`/api/orgs/${a.org.id}/tasks`)).status).toBe(403);
    // Analysts work tasks but can't send for approval.
    const analyst = await createUser();
    await addMember(a.org.id, analyst, "ANALYST", [a.workspace.id]);
    const analystApi = await as(analyst);
    expect((await analystApi.get(`${a.base}/tasks`)).status).toBe(200);
    expect((await analystApi.post(`${a.base}/approvals`).send({ kind: "CREATIVE", title: "x", creativeIds: [c.id] })).status).toBe(403);
  });
});
