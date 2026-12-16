/**
 * Dashboards in the client portal (/api/portal/w/:workspaceId/dashboards): a portal client sees only published,
 * portal-visible dashboards of their own workspace, as published (no range or filters of their own), and can export them.
 */
import { randomToken } from "@ashniva/core";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPortalHost } from "../../apps/api/src/lib/portal-host";
import { app } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { PASSWORD, addMember, createOrg, createUser, createWorkspace } from "../helpers/factories";

const HOST = "reports.agency-a.test";

beforeEach(async () => {
  await resetDb();
  forgetPortalHost();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

async function on(host: string, cookie?: string) {
  const server = await app();
  const wrap = (method: "get" | "post") => (url: string) => {
    const r = request(server)[method](url).set("X-Forwarded-Host", host);
    return cookie ? r.set("Cookie", cookie) : r;
  };
  return { get: wrap("get"), post: wrap("post") };
}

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



const doc = (title: string) => ({
  schemaVersion: 1,
  controls: { date: { preset: "30d", compare: null }, items: [{ id: "platform", kind: "platform", label: "Platform" }] },
  pages: [{ id: "overview", title: "Overview", widgets: [
    { id: "w1", type: "scorecard", title, layout: { x: 0, y: 0, w: 3, h: 3 }, query: { source: "leads", dims: [], metrics: ["leads"], filters: [], compare: false }, display: {} },
    { id: "w2", type: "table", title: "By campaign", layout: { x: 3, y: 0, w: 9, h: 6 }, query: { source: "leads", dims: [{ field: "campaign" }], metrics: ["leads"], filters: [], compare: false }, display: { pageSize: 25 } },
  ] }],
});

async function dashboard(s: { org: { id: string }; workspace: { id: string } }, name: string, o: { published?: boolean; portal?: boolean; workspaceId?: string } = {}) {
  const d = await prisma.dashboard.create({
    data: { orgId: s.org.id, workspaceId: o.workspaceId ?? s.workspace.id, name, draft: doc(name), publishedVersion: o.published === false ? null : 1, publishedRevision: 1, portalVisible: o.portal ?? true },
  });
  if (o.published !== false) await prisma.dashboardVersion.create({ data: { dashboardId: d.id, version: 1, doc: doc(name) } });
  return d;
}

describe("portal dashboards", () => {
  it("lists and serves only published, portal-visible dashboards of the client's own workspace", async () => {
    const s = await agency(HOST);
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "l1", fields: {}, createdTime: new Date(), campaignName: "=HYPERLINK(\"x\")" } });
    const shown = await dashboard(s, "Shown");
    const hidden = await dashboard(s, "Hidden from portal", { portal: false });
    const draft = await dashboard(s, "Not published", { published: false });
    const elsewhere = await dashboard(s, "Other workspace", { workspaceId: s.other.id });
    const web = await on(HOST, await login(HOST, s.client.email));
    const base = `/api/portal/w/${s.workspace.id}/dashboards`;

    const list = await web.get(base);
    expect(list.status).toBe(200);
    expect(list.body.map((d: { name: string }) => d.name)).toEqual(["Shown"]);

    expect((await web.get(`${base}/${shown.id}`)).body).toMatchObject({ name: "Shown", workspaceName: s.workspace.name });
    for (const d of [hidden, draft, elsewhere]) expect((await web.get(`${base}/${d.id}`)).status).toBe(404);
    for (const d of [hidden, draft, elsewhere]) expect((await web.get(`${base}/${d.id}/widgets/w1/data`)).status).toBe(404);

    // The client's workspace isn't another workspace's portal: asking for the hidden workspace's list is refused.
    expect((await web.get(`/api/portal/w/${s.other.id}/dashboards`)).status).toBe(404);

    const data = await web.get(`${base}/${shown.id}/widgets/w1/data`);
    expect(data.status).toBe(200);
    expect(data.body.rows[0][0]).toBe(1);
    expect((await web.get(`${base}/${shown.id}/widgets/nope/data`)).status).toBe(404);

    const csv = await web.get(`${base}/${shown.id}/widgets/w2/csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("'=HYPERLINK");

    const pdf = await web.get(`${base}/${shown.id}/pdf`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("ignores a range or filters the client asks for, and needs a signed-in client", async () => {
    const s = await agency(HOST);
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "l1", fields: {}, createdTime: new Date(), campaignName: "Diwali" } });
    const d = await dashboard(s, "Shown");
    const base = `/api/portal/w/${s.workspace.id}/dashboards/${d.id}`;
    const web = await on(HOST, await login(HOST, s.client.email));
    const c = Buffer.from(JSON.stringify({ platform: ["GOOGLE"], campaign: ["Nothing"] })).toString("base64url");
    const plain = await web.get(`${base}/widgets/w1/data`);
    const tampered = await web.get(`${base}/widgets/w1/data?from=2020-01-01&to=2020-01-02&c=${c}`);
    expect(tampered.body.range).toEqual(plain.body.range);
    expect(tampered.body.rows).toEqual(plain.body.rows);
    expect((await (await on(HOST)).get(base)).status).toBe(401);
  });

  it("stops serving when the plan no longer has dashboards", async () => {
    const s = await agency(HOST);
    const d = await dashboard(s, "Shown");
    const web = await on(HOST, await login(HOST, s.client.email));
    await prisma.organization.update({ where: { id: s.org.id }, data: { plan: "STARTER" } });
    expect((await web.get(`/api/portal/w/${s.workspace.id}/dashboards/${d.id}`)).status).toBe(404);
    const list = await web.get(`/api/portal/w/${s.workspace.id}/dashboards`);
    expect(list.status === 200 ? list.body : []).toEqual([]);
  });
});

describe("member CSV route", () => {
  async function setup() {
    const owner = await createUser();
    const made = await createOrg(owner, { plan: "GROWTH" });
    const viewer = await createUser();
    await addMember(made.org.id, viewer, "ANALYST", [made.workspace.id]);
    const client = await createUser();
    await addMember(made.org.id, client, "CLIENT", [made.workspace.id]);
    await prisma.lead.create({ data: { orgId: made.org.id, workspaceId: made.workspace.id, externalId: "l1", fields: {}, createdTime: new Date(), campaignName: "=cmd|' /C calc'!A0" } });
    return { owner, viewer, client, ...made, base: `/api/workspaces/${made.workspace.id}` };
  }

  it("lets team members download a widget, defusing formulas, and keeps clients to portal-visible dashboards", async () => {
    const { as } = await import("../helpers/api");
    const s = await setup();
    const hidden = await dashboard(s, "Team only", { portal: false });
    const shared = await dashboard(s, "Shared", { portal: true });
    const url = (id: string) => `${s.base}/dashboards/${id}/widgets/w2/csv`;

    const ok = await (await as(s.viewer)).get(url(hidden.id));
    expect(ok.status).toBe(200);
    expect(ok.headers["content-type"]).toContain("text/csv");
    expect(ok.text.split("\n")[0]).toBe("Campaign,Leads");
    expect(ok.text).toContain("'=cmd");

    const clientApi = await as(s.client);
    expect((await clientApi.get(url(hidden.id))).status).toBe(404);
    expect((await clientApi.get(url(shared.id))).status).toBe(200);
    expect((await (await as(s.viewer)).get(`${s.base}/dashboards/${shared.id}/widgets/missing/csv`)).status).toBe(404);
  });
});
