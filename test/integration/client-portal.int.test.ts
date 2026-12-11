/**
 * White-label client portal: the agency's settings and domains, sign-in on the portal's own
 * host (password and one-time link), host-bound sessions, the curated dashboard, and strict
 * isolation: a portal domain never shows another organization's data or the main app.
 */
import { randomToken } from "@ashniva/core";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPortalHost } from "../../apps/api/src/lib/portal-host";
import { portalDns } from "../../apps/api/src/modules/portal-admin.routes";
import { app, as, sessionCookie } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { PASSWORD, addMember, createOrg, createUser, createWorkspace } from "../helpers/factories";

const HOST_A = "reports.agency-a.test";
const HOST_B = "portal.agency-b.test";

beforeEach(async () => {
  await resetDb();
  forgetPortalHost();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

/** Requests as a browser on `host` (the web app forwards the browser's host in X-Forwarded-Host). */
async function on(host: string, cookie?: string) {
  const server = await app();
  const wrap = (method: "get" | "post" | "put" | "delete") => (url: string) => {
    const r = request(server)[method](url).set("X-Forwarded-Host", host);
    return cookie ? r.set("Cookie", cookie) : r;
  };
  return { get: wrap("get"), post: wrap("post"), put: wrap("put"), delete: wrap("delete") };
}

/** Cookie header from a response's Set-Cookie (the browser would keep these for that host only). */
function cookiesOf(res: request.Response) {
  const raw = res.headers["set-cookie"] as unknown as string[] | undefined;
  return (raw ?? []).map((c) => c.split(";")[0]).join("; ");
}

/** An agency with a live portal on `host`: one client in workspace 1, workspace 2 not in the portal. */
async function agency(host: string, opts: { plan?: "AGENCY" | "GROWTH" | "TRIAL"; brandName?: string; widgets?: string[] } = {}) {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner, { plan: opts.plan ?? "AGENCY", trialEndsAt: opts.plan === "TRIAL" ? new Date(Date.now() + 7 * 86_400_000) : null, subscriptionStatus: opts.plan === "TRIAL" ? "TRIALING" : "ACTIVE" });
  await prisma.organization.update({ where: { id: org.id }, data: { brandName: opts.brandName ?? `Brand ${host}`, brandColor: "#112233" } });
  const other = await createWorkspace(org.id, { name: "Hidden client" });
  const client = await createUser({ name: "Client Person" });
  await addMember(org.id, client, "CLIENT", [workspace.id]);
  await prisma.clientPortal.create({ data: { orgId: org.id, enabled: true, appName: `${opts.brandName ?? host} Reports`, emailSenderName: "Agency Team", supportEmail: "help@agency.test" } });
  await prisma.portalWorkspace.create({ data: { workspaceId: workspace.id, orgId: org.id, enabled: true, widgets: opts.widgets ?? ["spend", "leads", "cpl", "leadRoi", "siteSummary", "siteReports", "leadFeedback"] } });
  await prisma.portalWorkspace.create({ data: { workspaceId: other.id, orgId: org.id, enabled: false, widgets: ["spend"] } });
  await prisma.portalDomain.create({ data: { orgId: org.id, hostname: host, verificationToken: randomToken(12), verifiedAt: new Date() } });
  return { owner, org, workspace, other, client };
}

async function login(host: string, email: string) {
  const res = await (await on(host)).post("/api/portal/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(204);
  return cookiesOf(res);
}

async function addLead(orgId: string, workspaceId: string, over: Record<string, unknown> = {}) {
  return prisma.lead.create({
    data: { orgId, workspaceId, externalId: `crm:${randomToken(6)}`, fields: {}, createdTime: new Date(), name: "Riya Sharma", email: "riya@example.test", campaignName: "Diwali", ...over },
  });
}

const today = new Date().toISOString().slice(0, 10);

describe("portal settings (agency side)", () => {
  it("an owner turns the portal on, adds a domain and verifies it with the DNS TXT record", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const api = await as(owner);

    const empty = await api.get(`/api/orgs/${org.id}/portal`);
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({ available: true, canHidePoweredBy: true, settings: { enabled: false } });

    const saved = await api.put(`/api/orgs/${org.id}/portal/settings`).send({ enabled: true, appName: "Acme Reports", accentColor: "#ff0000", emailSenderName: "Acme", supportEmail: "help@acme.test", supportUrl: "https://acme.test/help", hidePoweredBy: true, allowPassword: true, allowMagicLink: true });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ enabled: true, appName: "Acme Reports", hidePoweredBy: true });

    const added = await api.post(`/api/orgs/${org.id}/portal/domains`).send({ hostname: "https://Reports.Acme.test/" });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ hostname: "reports.acme.test", verified: false, txtName: "_ashniva-portal.reports.acme.test" });

    // Not verified yet: the host is not a portal.
    expect((await (await on("reports.acme.test")).get("/api/portal/info")).status).toBe(404);

    vi.spyOn(portalDns, "resolveTxt").mockResolvedValueOnce([["something-else"]]);
    const wrong = await api.post(`/api/orgs/${org.id}/portal/domains/${added.body.id}/verify`);
    expect(wrong.body).toMatchObject({ verified: false });
    expect(wrong.body.lastError).toMatch(/couldn't find/);

    const spy = vi.spyOn(portalDns, "resolveTxt").mockResolvedValueOnce([[added.body.txtValue.slice(0, 10), added.body.txtValue.slice(10)]]);
    const ok = await api.post(`/api/orgs/${org.id}/portal/domains/${added.body.id}/verify`);
    expect(spy).toHaveBeenCalledWith("_ashniva-portal.reports.acme.test");
    expect(ok.body).toMatchObject({ verified: true, lastError: null });

    const ws = await api.put(`/api/orgs/${org.id}/portal/workspaces/${workspace.id}`).send({ enabled: true, widgets: ["spend", "cpl"] });
    expect(ws.body).toMatchObject({ enabled: true, widgets: ["spend", "cpl"] });

    const info = await (await on("reports.acme.test")).get("/api/portal/info");
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ appName: "Acme Reports", supportEmail: "help@acme.test", poweredBy: false });
    expect(await prisma.auditLog.count({ where: { orgId: org.id, action: { startsWith: "portal." } } })).toBeGreaterThanOrEqual(4);
  });

  it("refuses the app's own host, bad names, and a domain another organization verified", async () => {
    const a = await agency(HOST_A);
    const intruder = await createUser();
    const { org } = await createOrg(intruder);
    const api = await as(intruder);
    expect((await api.post(`/api/orgs/${org.id}/portal/domains`).send({ hostname: "localhost" })).status).toBe(400);
    expect((await api.post(`/api/orgs/${org.id}/portal/domains`).send({ hostname: "not a domain" })).status).toBe(400);
    expect((await api.post(`/api/orgs/${org.id}/portal/domains`).send({ hostname: HOST_A })).status).toBe(409);
    // Even a later DNS proof can't take a verified domain from its owner.
    const pending = await prisma.portalDomain.create({ data: { orgId: org.id, hostname: HOST_A, verificationToken: "tok" } });
    vi.spyOn(portalDns, "resolveTxt").mockResolvedValueOnce([["ashniva-portal-verify=tok"]]);
    const verify = await api.post(`/api/orgs/${org.id}/portal/domains/${pending.id}/verify`);
    expect(verify.body).toMatchObject({ verified: false });
    expect(verify.body.lastError).toMatch(/another account/);
    expect((await (await on(HOST_A)).get("/api/portal/info")).body.appName).toBe(`${HOST_A} Reports`);
    expect(a.org.id).not.toBe(org.id);
  });

  it("gates by plan and role: Growth has no portal, only Agency hides “Powered by”, clients can't change settings", async () => {
    const growthOwner = await createUser();
    const { org: growth } = await createOrg(growthOwner, { plan: "GROWTH" });
    const g = await as(growthOwner);
    expect((await g.get(`/api/orgs/${growth.id}/portal`)).body).toMatchObject({ available: false, canHidePoweredBy: false });
    const body = { enabled: true, appName: null, accentColor: null, emailSenderName: null, supportEmail: null, supportUrl: null, hidePoweredBy: false, allowPassword: true, allowMagicLink: true };
    expect((await g.put(`/api/orgs/${growth.id}/portal/settings`).send(body)).status).toBe(402);

    const trialOwner = await createUser();
    const { org: trial } = await createOrg(trialOwner, { plan: "TRIAL", subscriptionStatus: "TRIALING", trialEndsAt: new Date(Date.now() + 86_400_000) });
    const t = await as(trialOwner);
    expect((await t.put(`/api/orgs/${trial.id}/portal/settings`).send(body)).status).toBe(200);
    const hide = await t.put(`/api/orgs/${trial.id}/portal/settings`).send({ ...body, hidePoweredBy: true });
    expect(hide.status).toBe(402);
    expect(hide.body.error.message).toMatch(/Agency plan/);

    const a = await agency(HOST_A);
    expect((await (await as(a.client)).get(`/api/orgs/${a.org.id}/portal`)).status).toBe(403);
    // Someone outside the org can't even see it.
    expect((await t.get(`/api/orgs/${a.org.id}/portal`)).status).toBe(404);
  });

  it("“Powered by” shows unless the plan allows hiding it", async () => {
    const a = await agency(HOST_A);
    await prisma.clientPortal.update({ where: { orgId: a.org.id }, data: { hidePoweredBy: true } });
    expect((await (await on(HOST_A)).get("/api/portal/info")).body.poweredBy).toBe(false);
    await prisma.organization.update({ where: { id: a.org.id }, data: { plan: "TRIAL", subscriptionStatus: "TRIALING", trialEndsAt: new Date(Date.now() + 86_400_000) } });
    expect((await (await on(HOST_A)).get("/api/portal/info")).body.poweredBy).toBe(true);
  });
});

describe("host isolation", () => {
  it("each portal host shows only its own organization's branding", async () => {
    await agency(HOST_A, { brandName: "Alpha" });
    await agency(HOST_B, { brandName: "Beta" });
    const a = await (await on(HOST_A)).get("/api/portal/info");
    const b = await (await on(HOST_B)).get("/api/portal/info");
    expect(a.body).toMatchObject({ appName: "Alpha Reports", color: "#112233" });
    expect(b.body.appName).toBe("Beta Reports");
    // The main app host has no portal.
    expect((await (await on("localhost")).get("/api/portal/info")).status).toBe(404);
  });

  it("a portal host serves nothing but the portal API: not the app, not another org's share link", async () => {
    const a = await agency(HOST_A);
    const b = await agency(HOST_B);
    const site = await prisma.siteProperty.create({ data: { orgId: b.org.id, workspaceId: b.workspace.id, name: "B site", domain: "b.test", publicKey: randomToken(12) } });
    const share = await prisma.siteShare.create({ data: { propertyId: site.id, token: randomToken(24), allowLeadFeedback: true } });
    // The share link works on the main app...
    expect((await (await on("localhost")).get(`/api/share/site/${share.token}/info`)).status).toBe(200);
    // ...but never through agency A's domain.
    const onA = await on(HOST_A, await sessionCookie(a.owner));
    expect((await onA.get(`/api/share/site/${share.token}/info`)).status).toBe(404);
    expect((await onA.get("/api/auth/me")).status).toBe(404);
    expect((await onA.get(`/api/workspaces/${a.workspace.id}/overview`)).status).toBe(404);
    expect((await onA.post("/api/auth/login").send({ email: a.owner.email, password: PASSWORD })).status).toBe(404);
    expect((await onA.get("/api/health")).status).toBe(200);
  });

  it("a removed or unverified domain stops being a portal", async () => {
    const a = await agency(HOST_A);
    const cookie = await login(HOST_A, a.client.email);
    const domain = await prisma.portalDomain.findFirstOrThrow({ where: { orgId: a.org.id } });
    const del = await (await as(a.owner)).delete(`/api/orgs/${a.org.id}/portal/domains/${domain.id}`);
    expect(del.status).toBe(204);
    expect((await (await on(HOST_A)).get("/api/portal/info")).status).toBe(404);
    // Sessions bound to the domain are revoked.
    expect(await prisma.session.count({ where: { host: HOST_A, revokedAt: null } })).toBe(0);
    expect(cookie).toContain("ash_at=");
  });

  it("the TLS ask endpoint only approves verified portal domains", async () => {
    await agency(HOST_A);
    const b = await createUser();
    const { org } = await createOrg(b);
    await prisma.portalDomain.create({ data: { orgId: org.id, hostname: "pending.agency.test", verificationToken: "t" } });
    const api = await on("localhost");
    expect((await api.get(`/api/portal/tls-ask?domain=${HOST_A}`)).status).toBe(200);
    expect((await api.get(`/api/portal/tls-ask?domain=${HOST_A.toUpperCase()}`)).status).toBe(200);
    expect((await api.get("/api/portal/tls-ask?domain=pending.agency.test")).status).toBe(404);
    expect((await api.get("/api/portal/tls-ask?domain=evil.example")).status).toBe(404);
    expect((await api.get("/api/portal/tls-ask")).status).toBe(404);
  });
});

describe("portal sign-in and host-bound sessions", () => {
  it("a client signs in with a password and sees only their portal workspaces", async () => {
    const a = await agency(HOST_A);
    const cookie = await login(HOST_A, a.client.email);
    const session = await prisma.session.findFirstOrThrow({ where: { userId: a.client.id } });
    expect(session).toMatchObject({ host: HOST_A, portalOrgId: a.org.id });
    const me = await (await on(HOST_A, cookie)).get("/api/portal/me");
    expect(me.status).toBe(200);
    expect(me.body.workspaces.map((w: { id: string }) => w.id)).toEqual([a.workspace.id]);

    // The owner (who can open every workspace) still only sees workspaces turned on for the portal.
    const ownerMe = await (await on(HOST_A, await login(HOST_A, a.owner.email))).get("/api/portal/me");
    expect(ownerMe.body.workspaces.map((w: { id: string }) => w.id)).toEqual([a.workspace.id]);
  });

  it("someone from another organization can't sign in, with the same answer as a wrong password", async () => {
    await agency(HOST_A);
    const b = await agency(HOST_B);
    const res = await (await on(HOST_A)).post("/api/portal/auth/login").send({ email: b.client.email, password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
    const wrong = await (await on(HOST_A)).post("/api/portal/auth/login").send({ email: "nobody@example.test", password: "x" });
    expect(wrong.body.error).toEqual(res.body.error);
  });

  it("a client whose workspaces are all out of the portal can't sign in", async () => {
    const a = await agency(HOST_A);
    await prisma.portalWorkspace.update({ where: { workspaceId: a.workspace.id }, data: { enabled: false } });
    expect((await (await on(HOST_A)).post("/api/portal/auth/login").send({ email: a.client.email, password: PASSWORD })).status).toBe(401);
  });

  it("a portal session works on its own host only, and never in the main app", async () => {
    const a = await agency(HOST_A);
    await agency(HOST_B);
    const cookie = await login(HOST_A, a.client.email);
    expect((await (await on(HOST_A, cookie)).get("/api/portal/me")).status).toBe(200);
    // Same cookie presented on agency B's portal.
    expect((await (await on(HOST_B, cookie)).get("/api/portal/me")).status).toBe(401);
    // ...or on the main app.
    expect((await (await on("localhost", cookie)).get("/api/auth/me")).status).toBe(401);
    expect((await (await on("localhost", cookie)).get(`/api/workspaces/${a.workspace.id}/overview`)).status).toBe(401);
    // Refresh only on its own host.
    expect((await (await on(HOST_B, cookie)).post("/api/portal/auth/refresh")).status).toBe(401);
    expect((await (await on("localhost", cookie)).post("/api/auth/refresh")).status).toBe(401);
    const refreshed = await (await on(HOST_A, cookie)).post("/api/portal/auth/refresh");
    expect(refreshed.status).toBe(204);
    const rotated = await prisma.session.findFirstOrThrow({ where: { userId: a.client.id, revokedAt: null } });
    expect(rotated).toMatchObject({ host: HOST_A, portalOrgId: a.org.id });
    expect((await (await on(HOST_A, cookiesOf(refreshed))).get("/api/portal/me")).status).toBe(200);
  });

  it("a main-app session is not a portal session", async () => {
    const a = await agency(HOST_A);
    const main = await sessionCookie(a.client);
    expect((await (await on(HOST_A, main)).get("/api/portal/me")).status).toBe(401);
    expect((await (await on(HOST_A, main)).post("/api/portal/auth/refresh")).status).toBe(401);
  });

  it("a one-time link signs a client in on the portal it was asked on, once", async () => {
    const a = await agency(HOST_A);
    await agency(HOST_B);
    const info = vi.mocked(console.info);
    expect((await (await on(HOST_A)).post("/api/portal/auth/magic-link").send({ email: a.client.email })).status).toBe(204);
    const line = info.mock.calls.map(([l]) => String(l)).find((l) => l.includes("/magic?token="));
    expect(line).toBeDefined();
    expect(line).toContain(`subject="Your sign-in link for ${HOST_A} Reports"`);
    expect(line).toContain(`link=http://${HOST_A}/magic?token=`);
    const token = line!.match(/token=([\w-]+)/)![1]!;

    // Not on another portal...
    expect((await (await on(HOST_B)).post("/api/portal/auth/magic").send({ token })).status).toBe(400);
    const ok = await (await on(HOST_A)).post("/api/portal/auth/magic").send({ token });
    expect(ok.status).toBe(204);
    expect((await (await on(HOST_A, cookiesOf(ok))).get("/api/portal/me")).status).toBe(200);
    // ...and only once.
    expect((await (await on(HOST_A)).post("/api/portal/auth/magic").send({ token })).status).toBe(400);
  });

  it("asking for a link with an unknown address answers the same and sends nothing", async () => {
    await agency(HOST_A);
    const info = vi.mocked(console.info);
    expect((await (await on(HOST_A)).post("/api/portal/auth/magic-link").send({ email: "stranger@example.test" })).status).toBe(204);
    expect(info.mock.calls.some(([l]) => String(l).includes("/magic?token="))).toBe(false);
    expect(await prisma.portalLoginToken.count()).toBe(0);
  });

  it("the agency can email a client a sign-in link", async () => {
    const a = await agency(HOST_A);
    const res = await (await as(a.owner)).post(`/api/orgs/${a.org.id}/portal/send-link`).send({ userId: a.client.id });
    expect(res.status).toBe(204);
    expect(await prisma.portalLoginToken.findFirstOrThrow({ where: { userId: a.client.id } })).toMatchObject({ host: HOST_A, orgId: a.org.id });
  });

  it("password sign-in can be turned off", async () => {
    const a = await agency(HOST_A);
    await prisma.clientPortal.update({ where: { orgId: a.org.id }, data: { allowPassword: false } });
    expect((await (await on(HOST_A)).post("/api/portal/auth/login").send({ email: a.client.email, password: PASSWORD })).status).toBe(403);
  });
});

describe("the curated dashboard", () => {
  it("shows only the cards the agency picked", async () => {
    const a = await agency(HOST_A, { widgets: ["spend", "cpl"] });
    await addLead(a.org.id, a.workspace.id);
    const api = await on(HOST_A, await login(HOST_A, a.client.email));
    const summary = await api.get(`/api/portal/w/${a.workspace.id}/summary?from=${today}&to=${today}`);
    expect(summary.status).toBe(200);
    expect(summary.body).toMatchObject({ spend: 0, leads: null, leadRoi: null, currency: a.workspace.currency });
    expect((await api.get(`/api/portal/w/${a.workspace.id}/leads`)).status).toBe(404);
    expect((await api.get(`/api/portal/w/${a.workspace.id}/sites`)).status).toBe(404);
  });

  it("lead counts and Lead ROI, and lead feedback with names hidden", async () => {
    const a = await agency(HOST_A);
    const lead = await addLead(a.org.id, a.workspace.id, { status: "WON", value: 5000 });
    const open = await addLead(a.org.id, a.workspace.id, { name: "Aman Verma" });
    const api = await on(HOST_A, await login(HOST_A, a.client.email));
    const summary = await api.get(`/api/portal/w/${a.workspace.id}/summary?from=${today}&to=${today}`);
    expect(summary.body.leads).toEqual({ total: 2, qualified: 1, won: 1 });
    expect(summary.body.leadRoi.revenue).toBe(5000);

    const leads = await api.get(`/api/portal/w/${a.workspace.id}/leads`);
    expect(leads.status).toBe(200);
    expect(JSON.stringify(leads.body)).not.toContain("Aman");
    expect(JSON.stringify(leads.body)).not.toContain("riya@example.test");
    const fb = await api.post(`/api/portal/w/${a.workspace.id}/leads/${open.id}/feedback`).send({ rating: "good", comment: "Serious buyer" });
    expect(fb.status).toBe(204);
    expect(await prisma.lead.findUniqueOrThrow({ where: { id: open.id } })).toMatchObject({ status: "QUALIFIED", clientComment: "Serious buyer", statusUpdatedById: null });
    expect(await prisma.auditLog.findFirstOrThrow({ where: { entityId: open.id } })).toMatchObject({ userId: a.client.id, action: "lead.client_feedback" });
    // The team's decision (won) stands.
    await prisma.lead.update({ where: { id: lead.id }, data: { statusUpdatedById: a.owner.id } });
    await api.post(`/api/portal/w/${a.workspace.id}/leads/${lead.id}/feedback`).send({ rating: "bad" });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("WON");
  });

  it("website reports run as a read-only client for this workspace's sites only", async () => {
    const a = await agency(HOST_A);
    const b = await agency(HOST_B);
    const siteA = await prisma.siteProperty.create({ data: { orgId: a.org.id, workspaceId: a.workspace.id, name: "A site", domain: "a.test", publicKey: randomToken(12) } });
    const siteB = await prisma.siteProperty.create({ data: { orgId: b.org.id, workspaceId: b.workspace.id, name: "B site", domain: "b.test", publicKey: randomToken(12) } });
    const api = await on(HOST_A, await login(HOST_A, a.client.email));
    const sites = await api.get(`/api/portal/w/${a.workspace.id}/sites`);
    expect(sites.body.sites).toEqual([{ id: siteA.id, name: "A site", domain: "a.test" }]);
    expect(sites.body.reports).toContain("overview");
    expect((await api.get(`/api/portal/w/${a.workspace.id}/sites/${siteA.id}/overview?from=${today}&to=${today}`)).status).toBe(200);
    // Another org's site through this workspace, and reports a share link never offers.
    expect((await api.get(`/api/portal/w/${a.workspace.id}/sites/${siteB.id}/overview?from=${today}&to=${today}`)).status).toBe(404);
    expect((await api.get(`/api/portal/w/${a.workspace.id}/sites/${siteA.id}/recordings`)).status).toBe(404);
    expect((await api.get(`/api/portal/w/${a.workspace.id}/sites/${siteA.id}/live`)).status).toBe(404);
  });

  it("never opens a workspace outside the portal, outside the client's access, or of another org", async () => {
    const a = await agency(HOST_A);
    const b = await agency(HOST_B);
    const unassigned = await createWorkspace(a.org.id);
    await prisma.portalWorkspace.create({ data: { workspaceId: unassigned.id, orgId: a.org.id, enabled: true, widgets: ["spend"] } });
    const api = await on(HOST_A, await login(HOST_A, a.client.email));
    const q = `?from=${today}&to=${today}`;
    expect((await api.get(`/api/portal/w/${a.workspace.id}/summary${q}`)).status).toBe(200);
    // Not turned on for the portal.
    expect((await api.get(`/api/portal/w/${a.other.id}/summary${q}`)).status).toBe(404);
    // In the portal but not assigned to this client.
    expect((await api.get(`/api/portal/w/${unassigned.id}/summary${q}`)).status).toBe(404);
    // Another organization's workspace.
    expect((await api.get(`/api/portal/w/${b.workspace.id}/summary${q}`)).status).toBe(404);
    expect((await api.get(`/api/portal/w/${b.workspace.id}/leads`)).status).toBe(404);
  });

  it("a turned-off portal or a locked organization shows nothing", async () => {
    const a = await agency(HOST_A);
    const cookie = await login(HOST_A, a.client.email);
    await prisma.clientPortal.update({ where: { orgId: a.org.id }, data: { enabled: false } });
    expect((await (await on(HOST_A, cookie)).get("/api/portal/me")).status).toBe(404);
    await prisma.clientPortal.update({ where: { orgId: a.org.id }, data: { enabled: true } });
    await prisma.organization.update({ where: { id: a.org.id }, data: { subscriptionStatus: "EXPIRED" } });
    expect((await (await on(HOST_A, cookie)).get("/api/portal/info")).status).toBe(404);
  });

  it("a removed member loses portal access at once", async () => {
    const a = await agency(HOST_A);
    const cookie = await login(HOST_A, a.client.email);
    await prisma.membership.deleteMany({ where: { userId: a.client.id, orgId: a.org.id } });
    expect((await (await on(HOST_A, cookie)).get("/api/portal/me")).status).toBe(401);
  });
});
