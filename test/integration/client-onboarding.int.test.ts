/**
 * Client onboarding wizard: the agency adds a client (workspace + checklist + link), the client fills
 * the steps on the token link (no account), access requests go to Google (manager link invitation)
 * and Meta (partner request) with fetch mocked, accepted access attaches the account, the worker
 * reminds and announces completion, and links stay bound to their agency (portal domains, revoke, expiry).
 */
import { encryptSecret, onboardingTick, randomToken } from "@ashniva/core";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPortalHost } from "../../apps/api/src/lib/portal-host";
import { anon, app, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

beforeEach(async () => {
  await resetDb();
  forgetPortalHost();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function agency() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.organization.update({ where: { id: org.id }, data: { brandName: "Acme Digital", brandColor: "#112233" } });
  return { owner, org, workspace, api: await as(owner) };
}

async function addClient(api: Awaited<ReturnType<typeof as>>, orgId: string, body: Record<string, unknown> = {}) {
  const res = await api.post(`/api/orgs/${orgId}/onboarding/clients`).send({ name: "Sharma Sweets", contactName: "Riya Sharma", contactEmail: "riya@sharma.test", contactPhone: "+91 98765 43210", website: "sharmasweets.test", ...body });
  expect(res.status).toBe(201);
  const token = (res.body.url as string).split("/onboard/")[1]!;
  return { res, token, id: res.body.client.id as string, workspaceId: res.body.client.workspaceId as string };
}

const pub = async (token: string) => {
  const server = await app();
  return {
    get: (p = "") => request(server).get(`/api/portal/onboarding/${token}${p}`),
    put: (p: string) => request(server).put(`/api/portal/onboarding/${token}${p}`),
    post: (p: string) => request(server).post(`/api/portal/onboarding/${token}${p}`),
    delete: (p: string) => request(server).delete(`/api/portal/onboarding/${token}${p}`),
  };
};

describe("agency adds a client", () => {
  it("creates the workspace, checklist, tracked site and a link with share text; emails the contact", async () => {
    const { org, api } = await agency();
    const { res, workspaceId } = await addClient(api, org.id, { sendEmail: true, platforms: ["META", "GOOGLE", "LINKEDIN"] });
    expect(res.body.url).toMatch(/\/onboard\/[\w-]{20,}$/);
    expect(res.body.emailed).toBe(true);
    expect(res.body.shareText).toContain("Hi Riya,");
    expect(res.body.whatsappUrl).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(res.body.client.platforms).toEqual(["META", "GOOGLE", "LINKEDIN"]);
    expect(res.body.client.progress).toMatchObject({ done: 0, total: 5, complete: false });

    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
    expect(ws).toMatchObject({ orgId: org.id, name: "Sharma Sweets" });
    expect(await prisma.siteProperty.findFirst({ where: { workspaceId } })).toMatchObject({ domain: "sharmasweets.test" });
    expect(vi.mocked(console.info).mock.calls.some((c) => String(c[0]).includes("riya@sharma.test") && String(c[0]).includes("/onboard/"))).toBe(true);

    const list = await api.get(`/api/orgs/${org.id}/onboarding`);
    expect(list.status).toBe(200);
    expect(list.body.clients).toHaveLength(1);
    expect(list.body.clients[0].link.url).toBe(res.body.url);
  });

  it("uses the template's steps, and the agency's verified portal domain for the link", async () => {
    const { org, api } = await agency();
    const t = await api.post(`/api/orgs/${org.id}/onboarding/templates`).send({ name: "Lead gen", requiredSteps: ["business", "ad_access"], platforms: ["GOOGLE"], isDefault: true });
    expect(t.status).toBe(201);
    await prisma.clientPortal.create({ data: { orgId: org.id, enabled: true } });
    await prisma.portalDomain.create({ data: { orgId: org.id, hostname: "clients.acme.test", verificationToken: randomToken(8), verifiedAt: new Date() } });
    const { res } = await addClient(api, org.id);
    expect(res.body.url).toMatch(/^https?:\/\/clients\.acme\.test(:\d+)?\/onboard\//);
    expect(res.body.client.platforms).toEqual(["GOOGLE"]);
    expect(res.body.client.steps.filter((s: { required: boolean }) => s.required).map((s: { key: string }) => s.key)).toEqual(["business", "ad_access"]);
  });

  it("respects the plan's workspace limit and roles", async () => {
    const owner = await createUser();
    const { org } = await createOrg(owner, { plan: "STARTER" });
    const api = await as(owner);
    const res = await api.post(`/api/orgs/${org.id}/onboarding/clients`).send({ name: "Second client" });
    expect(res.status).toBe(402);

    const { org: org2, workspace } = await agency();
    const client = await createUser();
    await addMember(org2.id, client, "CLIENT", [workspace.id]);
    expect((await (await as(client)).get(`/api/orgs/${org2.id}/onboarding`)).status).toBe(403);
  });
});

describe("client fills in the link", () => {
  it("saves business details (GST checked), goals as workspace goals, brand kit, competitors and terms", async () => {
    const { org, api } = await agency();
    await api.put(`/api/orgs/${org.id}/onboarding/settings`).send({ termsText: "We bill monthly in advance.", reminderDays: 3 });
    const { token, workspaceId, id } = await addClient(api, org.id, { requiredSteps: ["business", "goals", "brand", "competitors"] });
    const c = await pub(token);

    const info = await c.get();
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ clientName: "Sharma Sweets", agency: { name: "Acme Digital", color: "#112233" }, terms: { text: "We bill monthly in advance." } });
    expect(info.headers["cache-control"]).toBe("no-store");

    const bad = await c.put("/business").send({ businessName: "Sharma Sweets", timezone: "Asia/Kolkata", currency: "INR", gstin: "12345" });
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.body)).toContain("GSTIN");
    const ok = await c.put("/business").send({ businessName: "Sharma Sweets Pvt Ltd", website: "sharmasweets.test", industry: "Food", city: "Pune", country: "in", timezone: "Asia/Dubai", currency: "AED", gstin: "27abcde1234f1z5", billingEmail: "accounts@sharma.test" });
    expect(ok.status).toBe(200);
    expect(ok.body.steps.find((s: { key: string }) => s.key === "business").status).toBe("done");
    expect(await prisma.clientBusinessProfile.findUniqueOrThrow({ where: { workspaceId } })).toMatchObject({ gstin: "27ABCDE1234F1Z5", country: "IN", billingEmail: "accounts@sharma.test" });
    expect(await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } })).toMatchObject({ timezone: "Asia/Dubai", currency: "AED" });

    const goals = await c.put("/goals").send({ monthlyBudget: 50000, targetLeads: 200, targetCpl: 250, targetRoas: null });
    expect(goals.status).toBe(200);
    const goal = await prisma.workspaceGoal.findFirstOrThrow({ where: { workspaceId } });
    expect(goal.leads).toBe(200);
    expect(Number(goal.spend)).toBe(50000);
    expect(Number(goal.cpl)).toBe(250);

    const logo = await c.post("/files").field("kind", "logo").attach("files", PNG, { filename: "logo.png", contentType: "image/png" });
    expect(logo.status).toBe(201);
    expect(logo.body[0]).toMatchObject({ kind: "logo", mimeType: "image/png" });
    const creative = await prisma.creative.findUniqueOrThrow({ where: { id: logo.body[0].creativeId } });
    expect(creative).toMatchObject({ workspaceId, tags: ["brand-kit", "logo"] });
    const guide = await c.post("/files").field("kind", "guidelines").attach("files", PDF, { filename: "brand.pdf", contentType: "application/pdf" });
    expect(guide.status).toBe(201);
    expect(guide.body[0].creativeId).toBeNull();
    // Bytes decide, not the name or the browser's type.
    const fake = await c.post("/files").field("kind", "logo").attach("files", Buffer.from("<script>alert(1)</script>"), { filename: "x.png", contentType: "image/png" });
    expect(fake.status).toBe(400);
    const pdfFile = await c.get(`/files/${guide.body[0].id}`);
    expect(pdfFile.status).toBe(200);
    expect(pdfFile.headers["content-disposition"]).toMatch(/^attachment/);

    expect((await c.put("/brand").send({ colors: ["#FF6600", "#000000"], fonts: ["Poppins"], guidelines: "Always orange." })).status).toBe(200);
    expect((await c.put("/competitors").send({ competitors: [{ name: "Haldiram's", website: "haldirams.test" }] })).status).toBe(200);

    const before = await c.get();
    expect(before.body.progress).toMatchObject({ done: 4, total: 5, complete: false });
    expect((await c.post("/terms").send({ accept: true, name: "Riya Sharma" })).status).toBe(200);

    const done = await prisma.clientOnboarding.findUniqueOrThrow({ where: { id } });
    expect(done.completedAt).not.toBeNull();
    expect(done.termsAcceptedBy).toBe("Riya Sharma");
    const owner = await prisma.membership.findFirstOrThrow({ where: { orgId: org.id, role: "OWNER" } });
    expect(await prisma.notification.findFirst({ where: { userId: owner.userId, type: "onboarding_completed" } })).not.toBeNull();
    // Complete: no more changes from the link.
    expect((await c.put("/competitors").send({ competitors: [] })).status).toBe(409);
  });

  it("refuses revoked, expired and other agencies' links on a portal domain", async () => {
    const { org, api } = await agency();
    const { token, id } = await addClient(api, org.id);
    const other = await agency();
    await prisma.clientPortal.create({ data: { orgId: other.org.id, enabled: true } });
    await prisma.portalDomain.create({ data: { orgId: other.org.id, hostname: "portal.other.test", verificationToken: "x", verifiedAt: new Date() } });
    const server = await app();
    expect((await request(server).get(`/api/portal/onboarding/${token}`).set("X-Forwarded-Host", "portal.other.test")).status).toBe(404);
    expect((await (await anon()).get(`/api/portal/onboarding/${token}`)).status).toBe(200);
    expect((await (await anon()).get(`/api/portal/onboarding/not-a-real-token`)).status).toBe(404);

    const revoked = await api.delete(`/api/orgs/${org.id}/onboarding/clients/${id}/link`);
    expect(revoked.body.link).toMatchObject({ revoked: true, url: null });
    expect((await (await anon()).get(`/api/portal/onboarding/${token}`)).status).toBe(404);

    const renewed = await api.post(`/api/orgs/${org.id}/onboarding/clients/${id}/link`);
    const fresh = (renewed.body.link.url as string).split("/onboard/")[1]!;
    expect(fresh).not.toBe(token);
    expect((await (await anon()).get(`/api/portal/onboarding/${fresh}`)).status).toBe(200);
    await prisma.clientOnboarding.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await (await anon()).get(`/api/portal/onboarding/${fresh}`)).status).toBe(404);
  });
});

describe("ad account access", () => {
  async function liveConnection(orgId: string, platform: "META" | "GOOGLE") {
    return prisma.platformConnection.create({ data: { orgId, platform, mode: "LIVE", externalUserId: `agency-${platform}`, externalUserName: "Agency login", accessTokenEnc: encryptSecret("agency-token"), status: "ACTIVE" } });
  }

  it("Google: sends the manager link invitation, then attaches the account once the client accepts", async () => {
    const { org, api } = await agency();
    const conn = await liveConnection(org.id, "GOOGLE");
    expect((await api.put(`/api/orgs/${org.id}/onboarding/settings`).send({ googleManagerId: "111-222-3333", googleConnectionId: conn.id })).status).toBe(200);
    const { token, id, workspaceId } = await addClient(api, org.id, { platforms: ["GOOGLE"], requiredSteps: ["ad_access"] });

    let accepted = false;
    const calls: { url: string; body: unknown; headers: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, body, headers: (init?.headers ?? {}) as Record<string, string> });
      const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
      if (url.includes("customerClientLinks:mutate")) return json({ result: { resourceName: "customers/1112223333/customerClientLinks/4445556666~99" } });
      if (url.includes("customers:listAccessibleCustomers")) return json({ resourceNames: ["customers/1112223333"] });
      if (url.includes("googleAds:search") && String(body?.query).includes("customer_client_link")) {
        return json({ results: [{ customerClientLink: { clientCustomer: "customers/4445556666", managerLinkId: "99", status: accepted ? "ACTIVE" : "PENDING" } }] });
      }
      if (url.includes("googleAds:search")) {
        return json({ results: [{ customerClient: { id: "4445556666", descriptiveName: "Sharma Sweets Ads", currencyCode: "INR", timeZone: "Asia/Kolkata", manager: false, status: "ENABLED", level: 1 } }] });
      }
      return new Response("not mocked", { status: 500 });
    }));

    const c = await pub(token);
    const sent = await c.put("/access").send({ google: { customerId: "444-555-6666" } });
    expect(sent.status).toBe(200);
    expect(sent.body.access.GOOGLE).toMatchObject({ accountId: "4445556666", status: "pending" });
    expect(sent.body.steps.find((s: { key: string }) => s.key === "ad_access").status).toBe("waiting");
    const invite = calls.find((x) => x.url.includes("customerClientLinks:mutate"))!;
    expect(invite.url).toMatch(/\/v\d+\/customers\/1112223333\/customerClientLinks:mutate$/);
    expect(invite.body).toEqual({ operation: { create: { clientCustomer: "customers/4445556666", status: "PENDING" } } });
    expect(invite.headers["login-customer-id"]).toBe("1112223333");

    // Not accepted yet: the worker leaves it pending.
    await prisma.clientOnboarding.update({ where: { id }, data: { lastCheckedAt: null } });
    await onboardingTick();
    expect((await prisma.clientOnboarding.findUniqueOrThrow({ where: { id } })).access).toMatchObject({ GOOGLE: { status: "pending" } });

    accepted = true;
    await prisma.clientOnboarding.update({ where: { id }, data: { lastCheckedAt: null } });
    await onboardingTick();
    const after = await prisma.clientOnboarding.findUniqueOrThrow({ where: { id } });
    expect(after.access).toMatchObject({ GOOGLE: { status: "attached" } });
    expect(after.completedAt).not.toBeNull();
    const account = await prisma.adAccount.findFirstOrThrow({ where: { orgId: org.id, platform: "GOOGLE", externalId: "4445556666" } });
    expect(account.workspaceId).toBe(workspaceId);
    expect(account.meta).toMatchObject({ loginCustomerId: "1112223333" });
  });

  it("Meta: sends the partner request for the ad account and Page; an API refusal falls back to manual steps", async () => {
    const { org, api } = await agency();
    const conn = await liveConnection(org.id, "META");
    await api.put(`/api/orgs/${org.id}/onboarding/settings`).send({ metaBusinessId: "900100200", metaConnectionId: conn.id, agencyEmail: "ads@acme.test" });
    const { token } = await addClient(api, org.id, { platforms: ["META"] });

    const posts: { url: string; form: URLSearchParams }[] = [];
    let refuse = false;
    vi.stubGlobal("fetch", vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        posts.push({ url, form: new URLSearchParams(String(init.body)) });
        if (refuse) return new Response(JSON.stringify({ error: { message: "(#3) Application does not have the capability to make this API call.", code: 3 } }), { status: 400 });
        return new Response(JSON.stringify({ access_status: "PENDING" }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }));

    const c = await pub(token);
    const res = await c.put("/access").send({ meta: { adAccountId: "act_123456789", pageId: "555666777" } });
    expect(res.status).toBe(200);
    expect(res.body.access.META).toMatchObject({ accountId: "123456789", status: "pending", pageStatus: "requested" });
    expect(res.body.agencyIds).toMatchObject({ metaBusinessId: "900100200", metaApi: true, agencyEmail: "ads@acme.test" });
    const adReq = posts.find((p) => p.url.includes("/900100200/client_ad_accounts"))!;
    expect(adReq.form.get("adaccount_id")).toBe("act_123456789");
    expect(JSON.parse(adReq.form.get("permitted_tasks")!)).toEqual(["ADVERTISE", "ANALYZE"]);
    expect(posts.some((p) => p.url.includes("/900100200/client_pages") && p.form.get("page_id") === "555666777")).toBe(true);

    refuse = true;
    const again = await c.put("/access").send({ meta: { adAccountId: "987654321" } });
    expect(again.body.access.META).toMatchObject({ accountId: "987654321", status: "failed", manual: true });
    expect(again.body.access.META.error).toContain("capability");
  });

  it("sample (demo) logins accept on the first check, so the flow can be tried locally", async () => {
    const { org, api } = await agency();
    const conn = await prisma.platformConnection.create({ data: { orgId: org.id, platform: "META", mode: "DEMO", externalUserId: "demo", accessTokenEnc: encryptSecret("x"), status: "ACTIVE" } });
    await prisma.adAccount.create({ data: { orgId: org.id, connectionId: conn.id, platform: "META", externalId: "777000111", name: "Sample", currency: "INR", status: "ACTIVE" } });
    await api.put(`/api/orgs/${org.id}/onboarding/settings`).send({ metaBusinessId: "900100200", metaConnectionId: conn.id });
    const { token, id, workspaceId } = await addClient(api, org.id, { platforms: ["META"] });
    const c = await pub(token);
    await c.put("/access").send({ meta: { adAccountId: "777000111" } });
    const checked = await api.post(`/api/orgs/${org.id}/onboarding/clients/${id}/access/check`);
    expect(checked.body.access.META.status).toBe("attached");
    expect((await prisma.adAccount.findFirstOrThrow({ where: { externalId: "777000111" } })).workspaceId).toBe(workspaceId);
  });
});

describe("agency follow-up", () => {
  it("marks steps by hand, and the worker reminds the client at most every reminderDays", async () => {
    const { org, api } = await agency();
    const { id } = await addClient(api, org.id, { requiredSteps: ["business", "tracking"] });
    await prisma.clientOnboarding.update({ where: { id }, data: { createdAt: new Date(Date.now() - 4 * 86_400_000) } });

    const first = await onboardingTick();
    expect(first.reminded).toBe(1);
    expect((await onboardingTick()).reminded).toBe(0);
    expect(vi.mocked(console.info).mock.calls.filter((c) => String(c[0]).includes("Reminder:")).length).toBe(1);

    const marked = await api.put(`/api/orgs/${org.id}/onboarding/clients/${id}/steps/tracking`).send({ status: "done", note: "Installed via GTM on call" });
    expect(marked.status).toBe(200);
    expect(marked.body.steps.find((s: { key: string }) => s.key === "tracking")).toMatchObject({ status: "done", by: "agency", note: "Installed via GTM on call" });
    expect(marked.body.progress).toMatchObject({ done: 1, total: 2 });
    expect(marked.body.progress.blocking).toEqual([{ step: "business", waitingOn: "client" }]);
  });

  it("the tracking step turns done when the website sends events", async () => {
    const { org, api } = await agency();
    const { token, workspaceId } = await addClient(api, org.id, { requiredSteps: ["tracking"] });
    const c = await pub(token);
    const before = await c.get();
    expect(before.body.tracking.snippet).toContain("/api/a.js?k=pk_live_");
    expect(before.body.steps.find((s: { key: string }) => s.key === "tracking").status).toBe("todo");
    await prisma.siteProperty.updateMany({ where: { workspaceId }, data: { lastEventAt: new Date() } });
    const after = await c.post("/tracking/check");
    expect(after.body.steps.find((s: { key: string }) => s.key === "tracking").status).toBe("done");
    expect(after.body.completedAt).not.toBeNull();
  });
});
