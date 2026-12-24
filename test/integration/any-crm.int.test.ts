/**
 * Any CRM: a source that reads a CRM's own API (POST body, token login, cursor paging) with the CRM's field names, and
 * sends a lead's changes back to the CRM record. The CRM is faked at the network edge; everything else is real.
 */
import { changeLead, customCrmDeps, getAutomationQueue, pullTick, queueSourceWriteBack, writeBackLead } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createOrg, createUser } from "../helpers/factories";

type Call = { method: string; url: string; headers: Record<string, string>; body: string | null };
let calls: Call[] = [];
let writeStatus = 200;
const crm = [
  { id: "A1", full: "Asha", contact: { mobile: "+91 98000 00001" }, stage: "Hot lead", amount: 5000 },
  { id: "A2", full: "Bala", contact: { mobile: "+91 98000 00002" }, stage: "Cold", amount: 0 },
  { id: "A3", full: "Chitra", contact: { mobile: "+91 98000 00003" }, stage: "Hot lead", amount: 900 },
];

const original = { ...customCrmDeps };
beforeEach(async () => {
  await resetDb();
  calls = [];
  writeStatus = 200;
  customCrmDeps.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  customCrmDeps.request = async (url, _t, method, headers, body) => {
    calls.push({ method, url: url.toString(), headers, body });
    if (url.pathname === "/oauth/token") return { status: 200, body: JSON.stringify({ access_token: "T0K" }) };
    if (url.pathname === "/search") {
      const i = Number(JSON.parse(body!).after || 0);
      return { status: 200, body: JSON.stringify({ rows: crm.slice(i, i + 2), meta: { next: i + 2 < crm.length ? String(i + 2) : null } }) };
    }
    if (url.pathname.startsWith("/leads/")) return { status: writeStatus, body: "{}" };
    return { status: 404, body: "" };
  };
});
afterEach(() => Object.assign(customCrmDeps, original));

const pull = {
  url: "https://crm.example.com/search?tenant=acme",
  listPath: "rows",
  method: "POST",
  bodyTemplate: '{"after":"{{cursor}}","limit":{{pageSize}}}',
  authHeader: "Authorization",
  authValue: "sekret",
  tokenUrl: "https://crm.example.com/oauth/token",
  tokenBody: "grant_type=client_credentials&client_secret={{secret}}",
  nextCursorPath: "meta.next",
  pageSize: 10,
};
const fieldMap = { fields: { id: "id", name: "full", phone: "contact.mobile", status: "stage", value: "amount" }, statusMap: { "Hot lead": "QUALIFIED", Cold: "NEW" } };
const write = { url: "https://crm.example.com/leads/{{id}}", method: "PATCH", bodyTemplate: '{"stage":"{{status}}","amount":{{value}}}', statusOut: { QUALIFIED: "Hot lead", WON: "Closed won" } };

async function connect() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  const api = await as(owner);
  const base = `/api/workspaces/${workspace.id}/lead-sources`;
  const made = await api.post(`${base}/pull`).send({ name: "Acme CRM", pull, fieldMap });
  expect(made.status).toBe(201);
  // The first read runs in the background after creating; wait for it.
  for (let i = 0; i < 50 && (await prisma.lead.count({ where: { workspaceId: workspace.id } })) < 3; i++) await new Promise((r) => setTimeout(r, 100));
  return { owner, org, workspace, api, base, id: made.body.id as string };
}

describe("reading any CRM", () => {
  it("logs in once, POSTs with the cursor, follows the pages and maps the CRM's own fields", async () => {
    const s = await connect();
    expect(calls.filter((c) => c.url.endsWith("/oauth/token"))).toHaveLength(1);
    const searches = calls.filter((c) => c.url.endsWith("/search?tenant=acme"));
    expect(searches.map((c) => JSON.parse(c.body!).after)).toEqual(["", "2"]);
    expect(searches[0]).toMatchObject({ method: "POST" });
    expect(searches[0]!.headers.Authorization).toBe("Bearer T0K");
    const leads = await prisma.lead.findMany({ where: { workspaceId: s.workspace.id }, orderBy: { crmId: "asc" } });
    expect(leads.map((l) => [l.name, l.status, Number(l.value ?? 0)])).toEqual([["Asha", "QUALIFIED", 5000], ["Bala", "NEW", 0], ["Chitra", "QUALIFIED", 900]]);
    // The secret is stored encrypted, the address shown without its query.
    const list = await s.api.get(s.base);
    expect(list.body[0].pull).toMatchObject({ url: "crm.example.com/search", hasSecret: true, method: "POST" });
    expect(JSON.stringify(list.body)).not.toContain("sekret");
    // Reading again changes nothing.
    const again = await s.api.post(`${s.base}/${s.id}/pull/run`);
    expect(again.body).toMatchObject({ ok: true, created: 0 });
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(3);
  });

  it("keeps the saved query string when the form sends back the address it was shown", async () => {
    const s = await connect();
    const { authValue: _a, ...rest } = pull;
    void _a;
    const res = await s.api.put(`${s.base}/${s.id}/pull`).send({ ...rest, url: "https://crm.example.com/search" });
    expect(res.status).toBe(200);
    expect((await prisma.leadSource.findUniqueOrThrow({ where: { id: s.id } })).pullConfig).toMatchObject({ url: "https://crm.example.com/search?tenant=acme" });
    // A private login address is refused.
    expect((await s.api.put(`${s.base}/${s.id}/pull`).send({ ...rest, url: "https://crm.example.com/search", tokenUrl: "https://10.0.0.5/token" })).status).toBe(400);
  });
});

describe("a CRM with more leads than one read takes", () => {
  it("carries on from where it stopped, and only then moves the changed-since point", async () => {
    const s = await connect();
    const many = 1250;
    customCrmDeps.request = async (url, _t, method, headers, body) => {
      calls.push({ method, url: url.toString(), headers, body });
      const i = Number(url.searchParams.get("cursor") || 0);
      const rows = Array.from({ length: Math.min(100, many - i) }, (_, k) => ({ id: `B${i + k}`, full: `Lead ${i + k}` }));
      return { status: 200, body: JSON.stringify({ rows, meta: { next: i + 100 < many ? String(i + 100) : null } }) };
    };
    const res = await s.api.put(`${s.base}/${s.id}/pull`).send({ url: "https://crm.example.com/feed", listPath: "rows", cursorParam: "cursor", nextCursorPath: "meta.next", sinceParam: "updatedSince", pageSize: 100 });
    expect(res.status).toBe(200);
    const before = await prisma.leadSource.findUniqueOrThrow({ where: { id: s.id } });
    calls = [];
    expect((await s.api.post(`${s.base}/${s.id}/pull/run`)).body).toMatchObject({ ok: true, created: 1000 });
    const half = await prisma.leadSource.findUniqueOrThrow({ where: { id: s.id } });
    expect(half.pullCursor).toEqual(before.pullCursor);
    expect(half.pullResume).toMatchObject({ where: { cursor: "1000" } });
    const firstSince = new URL(calls[0]!.url).searchParams.get("updatedSince");

    calls = [];
    expect((await s.api.post(`${s.base}/${s.id}/pull/run`)).body).toMatchObject({ ok: true, created: 250 });
    expect(new URL(calls[0]!.url).searchParams.get("cursor")).toBe("1000");
    expect(new URL(calls[0]!.url).searchParams.get("updatedSince")).toBe(firstSince);
    const after = await prisma.leadSource.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.pullResume).toBeNull();
    expect(after.pullCursor!.getTime()).toBeGreaterThan(before.pullCursor!.getTime());
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(3 + many);
  }, 60_000);
});

describe("an unfinished first read", () => {
  it("carries on at the next tick without waiting for the interval, a few reads at a time", async () => {
    const s = await connect();
    const many = 650;
    customCrmDeps.request = async (url) => {
      const i = Number(url.searchParams.get("cursor") || 0);
      const rows = Array.from({ length: Math.min(10, many - i) }, (_, k) => ({ id: `C${i + k}`, full: `Lead ${i + k}` }));
      return { status: 200, body: JSON.stringify({ rows, meta: { next: i + 10 < many ? String(i + 10) : null } }) };
    };
    // Ten pages of ten: each read takes 100.
    await s.api.put(`${s.base}/${s.id}/pull`).send({ url: "https://crm.example.com/feed", listPath: "rows", cursorParam: "cursor", nextCursorPath: "meta.next", pageSize: 10, everyMinutes: 1440 });
    await s.api.post(`${s.base}/${s.id}/pull/run`);
    const count = () => prisma.lead.count({ where: { workspaceId: s.workspace.id, crmId: { startsWith: "C" } } });
    expect(await count()).toBe(100);
    expect(await pullTick(new Date())).toEqual({ ran: 0 });
    expect(await pullTick(new Date(Date.now() + 120_000))).toEqual({ ran: 3 });
    expect(await count()).toBe(400);
    await prisma.leadSource.update({ where: { id: s.id }, data: { pullLastRunAt: new Date(Date.now() - 120_000) } });
    expect(await pullTick(new Date())).toEqual({ ran: 3 });
    expect(await count()).toBe(650);
    expect((await prisma.leadSource.findUniqueOrThrow({ where: { id: s.id } })).pullResume).toBeNull();
    expect(await pullTick(new Date(Date.now() + 120_000))).toEqual({ ran: 0 });
  }, 60_000);
});

describe("the Carelix lead feed (v2)", () => {
  const item = (over: Record<string, unknown> = {}) => ({
    id: 7,
    name: "Asha Verma",
    source: "web",
    campaignName: null,
    status: "contacted",
    value: 1500.5,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    leadId: "CH00000007",
    kind: "Lead",
    stage: "CONTACTED",
    salesStatus: "NOT_REACHABLE",
    salesStatusLabel: "Not Reachable",
    opsStatus: null,
    opsStatusLabel: null,
    marketingClass: "Genuine",
    customerId: "CU0009",
    customerType: "FIRST_TIME",
    lostReason: null,
    lostReasonMissing: false,
    fields: { "Lead no.": "CH00000007", Query: "Nurse at home", "Sales status": "Not Reachable", "Operation status": "", City: "Delhi", Owner: "Neha S" },
    ...over,
  });
  let rows = [item()];
  const feed = { url: "https://crm.example.com/api/v1/marketing-feed/v2/leads", authValue: "k", authHeader: "X-Api-Key", listPath: "data", sinceParam: "updatedSince", cursorParam: "cursor", nextCursorPath: "meta.nextCursor", pageSizeParam: "perPage", pageSize: 100 };

  async function connectFeed() {
    const s = await connect();
    customCrmDeps.request = async () => ({ status: 200, body: JSON.stringify({ data: rows, meta: { perPage: 100, nextCursor: null } }) });
    const made = await s.api.post(`${s.base}/pull`).send({ name: "Carelix Leads", pull: feed });
    expect(made.status).toBe(201);
    const where = { leadSourceId: made.body.id as string };
    for (let i = 0; i < 50 && !(await prisma.lead.count({ where })); i++) await new Promise((r) => setTimeout(r, 100));
    return { ...s, where, sourceId: made.body.id as string };
  }

  it("reads the stage, the sales and operation status and the CRM's own form fields, switches the model on, and follows later changes", async () => {
    rows = [item()];
    const s = await connectFeed();
    const lead = await prisma.lead.findFirstOrThrow({ where: s.where });
    // Not reachable is a sales status that stays in the Contacted stage.
    expect(lead).toMatchObject({ name: "Asha Verma", source: "web", status: "CONTACTED", salesStatus: "NOT_REACHABLE", phone: null, email: null, externalStatus: "Not Reachable" });
    expect(lead).toMatchObject({ leadNo: "CH00000007", customerId: "CU0009", customerType: "FIRST_TIME" });
    expect(JSON.stringify(lead.fields)).not.toContain("CU0009");
    expect(lead.fields).toMatchObject({ "Lead no.": ["CH00000007"], Query: ["Nurse at home"], Owner: ["Neha S"] });
    expect((await prisma.leadSettings.findUniqueOrThrow({ where: { workspaceId: s.workspace.id } })).statusModel).toBe("SALES_OPS");

    // Forwarded to operations, then the booking is confirmed (the CRM's own dates are kept).
    rows = [item({ stage: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED", forwardedAt: "2026-12-02T09:00:00.000Z", updatedAt: "2026-12-02T09:00:00.000Z" })];
    await s.api.post(`${s.base}/${s.sourceId}/pull/run`);
    let now = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(now).toMatchObject({ status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED" });
    expect(now.forwardedAt?.toISOString()).toBe("2026-12-02T09:00:00.000Z");

    rows = [item({ stage: "WON", salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED", bookingConfirmedAt: "2026-12-03T09:00:00.000Z", updatedAt: "2026-12-03T09:00:00.000Z" })];
    await s.api.post(`${s.base}/${s.sourceId}/pull/run`);
    now = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(now).toMatchObject({ status: "WON", opsStatus: "BOOKING_CONFIRMED" });
    expect(now.bookingConfirmedAt?.toISOString()).toBe("2026-12-03T09:00:00.000Z");
    expect(await prisma.lead.count({ where: s.where })).toBe(1);
  });

  it("accepts a lost lead with no reason, flags it, and takes the reason when the CRM sends it later", async () => {
    rows = [item({ id: 8, leadId: "CH00000008", stage: "LOST", salesStatus: "CLOSED_LOST", lostReasonMissing: true })];
    const s = await connectFeed();
    const lead = await prisma.lead.findFirstOrThrow({ where: s.where });
    expect(lead).toMatchObject({ status: "LOST", salesStatus: "CLOSED_LOST", lostReasonMissing: true });

    rows = [item({ id: 8, leadId: "CH00000008", stage: "LOST", salesStatus: "CLOSED_LOST", lostReason: "PRICE_TOO_HIGH", updatedAt: "2026-12-05T09:00:00.000Z" })];
    await s.api.post(`${s.base}/${s.sourceId}/pull/run`);
    const now = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(now.lostReasonMissing).toBe(false);
    expect(now.lostReason).toBe("PRICE_TOO_HIGH");
  });

  it("is not switched on for another CRM address", async () => {
    const s = await connect();
    expect((await prisma.leadSettings.findUnique({ where: { workspaceId: s.workspace.id } }))?.statusModel ?? "SIMPLE").toBe("SIMPLE");
  });
});

describe("sending changes back", () => {
  it("refuses a body that isn't JSON or an address that is private, and previews what would be sent", async () => {
    const s = await connect();
    expect((await s.api.put(`${s.base}/${s.id}/write`).send({ ...write, bodyTemplate: '{"stage": {{status}}}' })).status).toBe(400);
    expect((await s.api.put(`${s.base}/${s.id}/write`).send({ ...write, url: "https://192.168.1.10/leads/{{id}}" })).status).toBe(400);
    const prev = await s.api.post(`${s.base}/write/preview`).send({ write });
    expect(prev.body).toMatchObject({ ok: true, method: "PATCH", url: "https://crm.example.com/leads/CRM-1001", body: '{"stage":"Hot lead","amount":25000}' });
  });

  it("a stage change made in the app reaches the CRM record in the CRM's words, with errors told apart", async () => {
    const s = await connect();
    const saved = await s.api.put(`${s.base}/${s.id}/write`).send(write);
    expect(saved.status).toBe(200);
    expect(saved.body.write).toMatchObject({ method: "PATCH", url: "crm.example.com/leads/{{id}}", sameAuth: true, lastError: null });

    const bala = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id, crmId: "A2" } });
    await changeLead(bala, { status: "WON", value: 12000 }, { orgId: s.org.id, userId: s.owner.id });
    const jobs = await getAutomationQueue().getJobs(["delayed", "waiting"]);
    expect(jobs.filter((j) => j.name === "source-writeback" && j.data.leadId === bala.id).map((j) => j.data)).toEqual([{ sourceId: s.id, leadId: bala.id }]);
    // A change to something the CRM isn't sent is not queued.
    expect(await queueSourceWriteBack(bala.id, ["email"])).toBe(false);

    calls = [];
    expect(await writeBackLead(s.id, bala.id)).toMatchObject({ ok: true });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST https://crm.example.com/oauth/token", "PATCH https://crm.example.com/leads/A2"]);
    expect(calls[1]!.body).toBe('{"stage":"Closed won","amount":12000}');
    expect(calls[1]!.headers.Authorization).toBe("Bearer T0K");

    writeStatus = 503;
    expect(await writeBackLead(s.id, bala.id)).toMatchObject({ ok: false, retry: true });
    writeStatus = 404;
    expect(await writeBackLead(s.id, bala.id)).toMatchObject({ ok: false, retry: false, message: expect.stringMatching(/no record/) });
    writeStatus = 403;
    expect(await writeBackLead(s.id, bala.id)).toMatchObject({ ok: false, retry: false });
    const shown = (await s.api.get(s.base)).body[0];
    expect(shown.write.lastError).toMatch(/refused/);

    // Turning it off stops everything.
    await s.api.delete(`${s.base}/${s.id}/write`);
    expect(await queueSourceWriteBack(bala.id, ["status"])).toBe(false);
  });
});
