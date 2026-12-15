/**
 * Any CRM: a source that reads a CRM's own API (POST body, token login, cursor paging) with the CRM's field names, and
 * sends a lead's changes back to the CRM record. The CRM is faked at the network edge; everything else is real.
 */
import { changeLead, customCrmDeps, getAutomationQueue, queueSourceWriteBack, writeBackLead } from "@ashniva/core";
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
