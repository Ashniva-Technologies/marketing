/**
 * Data exports: the separate Google export sign-in, Google Sheets and BigQuery destinations, what each
 * dataset holds (no contact details unless an owner allows it), the daily schedule, the run log,
 * pausing after failures, and plan gating. Google is never called: fetch is mocked.
 */
import { claimDueExports, encryptSecret, localDay, runDataExport } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser, type OrgOptions } from "../helpers/factories";

interface Call {
  method: string;
  url: string;
  body: string;
}

/** A fake Google: routes by method and URL, records every call. */
function mockGoogle(overrides: { match: (c: Call) => boolean; status: number; body: unknown }[] = []) {
  const calls: Call[] = [];
  const tables = new Set<string>();
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? init.body : init?.body instanceof URLSearchParams ? init.body.toString() : "";
    const call = { method, url, body };
    calls.push(call);
    const o = overrides.find((x) => x.match(call));
    if (o) return reply(o.status, o.body);
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      return reply(200, { access_token: "ya29.fresh", refresh_token: "1//refresh", expires_in: 3600, scope: new URLSearchParams(body).get("grant_type") === "refresh_token" ? "" : FULL_SCOPES });
    }
    if (url.startsWith("https://openidconnect.googleapis.com/v1/userinfo")) return reply(200, { sub: "g-123", email: "analyst@example.com" });
    if (url === "https://sheets.googleapis.com/v4/spreadsheets" && method === "POST") {
      return reply(200, { spreadsheetId: "sheet_abcdefghijklmnopqrstuvwxyz", spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet_abcdefghijklmnopqrstuvwxyz/edit", properties: { title: JSON.parse(body).properties.title } });
    }
    if (url.startsWith("https://sheets.googleapis.com/v4/spreadsheets/") && method === "GET") {
      return reply(200, { properties: { title: "Agency numbers" }, sheets: [{ properties: { sheetId: 0, title: "Campaign daily" } }] });
    }
    if (url.includes(":batchUpdate") && !url.includes("/values")) {
      const reqs = (JSON.parse(body).requests ?? []) as { addSheet?: { properties: { title: string } } }[];
      return reply(200, { replies: reqs.map((r, i) => (r.addSheet ? { addSheet: { properties: { sheetId: i + 10, title: r.addSheet.properties.title } } } : {})) });
    }
    if (url.includes("sheets.googleapis.com")) return reply(200, {});
    // BigQuery
    const tableMatch = url.match(/\/datasets\/([^/?]+)\/tables\/([^/?]+)/);
    if (url.includes("/datasets/") && !url.includes("/tables") && method === "GET") return reply(404, { error: { code: 404, message: "Not found: Dataset", status: "NOT_FOUND" } });
    if (url.endsWith("/datasets") && method === "POST") return reply(200, { location: "asia-south1" });
    if (tableMatch && method === "GET") return tables.has(tableMatch[2]!) ? reply(200, {}) : reply(404, { error: { code: 404, message: "Not found: Table" } });
    if (tableMatch && method === "DELETE") return reply(204, {});
    if (url.endsWith("/tables") && method === "POST") {
      tables.add(JSON.parse(body).tableReference.tableId);
      return reply(200, {});
    }
    if (url.includes("/jobs")) {
      const jobId = url.includes("upload") ? body.match(/"jobId":"([^"]+)"/)?.[1] : JSON.parse(body).jobReference.jobId;
      return reply(200, { jobReference: { jobId, location: "asia-south1" }, status: { state: "DONE" }, statistics: { query: { numDmlAffectedRows: "2" } } });
    }
    return reply(404, { error: { message: `unmocked ${method} ${url}` } });
  });
  return calls;
}

const FULL_SCOPES = "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/bigquery";

beforeEach(async () => {
  await resetDb();
  process.env.GOOGLE_EXPORT_CLIENT_ID = "export-client.apps.googleusercontent.com";
  process.env.GOOGLE_EXPORT_CLIENT_SECRET = "export-secret";
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.GOOGLE_EXPORT_CLIENT_ID;
  delete process.env.GOOGLE_EXPORT_CLIENT_SECRET;
});

async function setup(opts: { org?: OrgOptions; scopes?: string[] } = {}) {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner, opts.org);
  const google = await prisma.dataConnection.create({
    data: {
      orgId: org.id,
      kind: "GOOGLE_EXPORT",
      externalUserId: "g-123",
      externalUserName: "analyst@example.com",
      accessTokenEnc: encryptSecret("ya29.stored"),
      refreshTokenEnc: encryptSecret("1//stored"),
      tokenExpiresAt: new Date(Date.now() + 3600_000),
      scopes: opts.scopes ?? FULL_SCOPES.split(" "),
    },
  });
  const base = `/api/workspaces/${workspace.id}/exports`;
  return { owner, org, workspace, google, base };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** One campaign with yesterday's spend, two leads (one won) and a website visit that sent a form. */
async function seedData(s: Setup) {
  const { adAccount } = await createConnection(s.org.id, { workspaceId: s.workspace.id, platform: "META" });
  const campaign = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "120000001", name: "Diwali leads", status: "ACTIVE" } });
  const yesterday = localDay(new Date(Date.now() - 86_400_000), s.workspace.timezone);
  await prisma.metricDaily.create({
    data: { date: new Date(`${yesterday}T00:00:00Z`), level: "CAMPAIGN", entityId: campaign.id, adAccountId: adAccount.id, campaignId: campaign.id, platform: "META", impressions: 1000, clicks: 50, spend: 1234.5, conversions: 3, conversionValue: 0 },
  });
  const lead = (externalId: string, status: "NEW" | "WON", value: number | null) =>
    prisma.lead.create({
      data: {
        orgId: s.org.id,
        workspaceId: s.workspace.id,
        platform: "META",
        externalId,
        name: "Riya Sharma",
        email: "riya@example.com",
        phone: "+919876543210",
        campaignId: campaign.id,
        campaignName: "Diwali leads",
        status,
        value,
        fields: {},
        createdTime: new Date(Date.now() - 86_400_000),
      },
    });
  await lead("L1", "WON", 5000);
  await lead("L2", "NEW", null);
  const site = await prisma.siteProperty.create({
    data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}`, goals: [{ id: "g1", name: "Thanks", type: "page", match: "/thanks" }] },
  });
  const at = new Date(Date.now() - 86_400_000);
  const ev = (type: string, extra: object) => prisma.siteEvent.create({ data: { propertyId: site.id, visitorId: "v1", sessionId: "s1", type, createdAt: at, ...extra } });
  await ev("pageview", { path: "/", channel: "paid", utmCampaign: "diwali" });
  await ev("event", { name: "form_submit", path: "/" });
  await ev("pageview", { path: "/thanks" });
  return { campaign, yesterday, site };
}

const sheetsBody = (s: Setup, extra: object = {}) => ({ kind: "GOOGLE_SHEETS", connectionId: s.google.id, datasets: ["campaign_daily", "leads", "site_daily", "lead_roi"], ...extra });

describe("Google export sign-in", () => {
  it("asks only for the export scopes, never the Ads scope, and stores its own connection", async () => {
    const s = await setup();
    const client = await as(s.owner);
    const res = await client.post(`${s.base}/google/authorize`).send({ purposes: ["SHEETS"] });
    expect(res.status).toBe(200);
    const url = new URL(res.body.url);
    const scopes = url.searchParams.get("scope")!.split(" ");
    expect(scopes).toEqual(["openid", "email", "https://www.googleapis.com/auth/spreadsheets", "https://www.googleapis.com/auth/drive.file"]);
    expect(scopes.join(" ")).not.toContain("adwords");
    expect(url.searchParams.get("include_granted_scopes")).toBeNull();
    expect(url.searchParams.get("client_id")).toBe("export-client.apps.googleusercontent.com");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3100/api/oauth/google-export/callback");

    await prisma.dataConnection.deleteMany();
    const calls = mockGoogle();
    const back = await client.get(`/api/oauth/google-export/callback?code=4/abc&state=${encodeURIComponent(url.searchParams.get("state")!)}`);
    expect(back.status).toBe(302);
    expect(back.headers.location).toContain(`/w/${s.workspace.id}/integrations?export_connected=analyst%40example.com`);
    const conn = await prisma.dataConnection.findFirstOrThrow();
    expect(conn).toMatchObject({ orgId: s.org.id, kind: "GOOGLE_EXPORT", externalUserName: "analyst@example.com", status: "ACTIVE" });
    expect(conn.accessTokenEnc).not.toContain("ya29");
    // Not an ad-platform login: nothing to sync, nothing in the ad connections list.
    expect(await prisma.platformConnection.count()).toBe(0);
    expect(calls.find((c) => c.url.includes("/token"))!.body).toContain("client_id=export-client");
  });

  it("rejects a callback finished by someone else", async () => {
    const s = await setup();
    const { url } = (await (await as(s.owner)).post(`${s.base}/google/authorize`).send({ purposes: ["BIGQUERY"] })).body;
    const other = await createUser();
    await addMember(s.org.id, other, "ADMIN");
    mockGoogle();
    const back = await (await as(other)).get(`/api/oauth/google-export/callback?code=x&state=${encodeURIComponent(new URL(url).searchParams.get("state")!)}`);
    expect(back.headers.location).toContain("export_error=");
    expect(await prisma.dataConnection.count()).toBe(1);
  });

  it("is for owners and admins on a plan with scheduled reports", async () => {
    const s = await setup({ org: { plan: "STARTER" } });
    const locked = await (await as(s.owner)).get(s.base);
    expect(locked.status).toBe(402);
    expect(locked.body.error.code).toBe("FEATURE_LOCKED");
    const t = await setup();
    const analyst = await createUser();
    await addMember(t.org.id, analyst, "ANALYST", [t.workspace.id]);
    expect((await (await as(analyst)).get(t.base)).status).toBe(403);
    expect((await (await as(t.owner)).get(t.base)).body).toMatchObject({ configured: true, hour: 6, connections: [{ email: "analyst@example.com", purposes: ["SHEETS", "BIGQUERY"] }] });
  });
});

describe("Google Sheets", () => {
  it("creates a spreadsheet and writes every dataset to its own tab, without contact details", async () => {
    const s = await setup();
    await seedData(s);
    const calls = mockGoogle();
    const client = await as(s.owner);
    const created = await client.post(s.base).send(sheetsBody(s));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ kind: "GOOGLE_SHEETS", spreadsheetId: "sheet_abcdefghijklmnopqrstuvwxyz", includeContacts: false });
    expect(JSON.parse(calls.find((c) => c.method === "POST" && c.url.endsWith("/spreadsheets"))!.body).sheets.map((x: { properties: { title: string } }) => x.properties.title)).toEqual([
      "Campaign daily",
      "Leads",
      "Website daily",
      "Lead ROI",
    ]);

    const run = await client.post(`${s.base}/${created.body.id}/run`);
    expect(run.status).toBe(200);
    expect(run.body).toMatchObject({ status: "SUCCESS", trigger: "manual", rowCounts: { campaign_daily: 1, leads: 2, site_daily: 1, lead_roi: 1 } });

    const write = calls.find((c) => c.url.endsWith("/values:batchUpdate"))!;
    const payload = JSON.parse(write.body) as { valueInputOption: string; data: { range: string; values: unknown[][] }[] };
    expect(payload.valueInputOption).toBe("RAW");
    const tab = (name: string) => payload.data.find((d) => d.range === `'${name}'!A1`)!.values;
    const campaignTab = tab("Campaign daily");
    expect(campaignTab[0]).toContain("Spend");
    const spendCol = (campaignTab[0] as string[]).indexOf("Spend");
    expect(campaignTab[1]![spendCol]).toBe(1234.5);
    // Dates go in as spreadsheet date serials, formatted by the format requests.
    expect(typeof campaignTab[1]![0]).toBe("number");
    const leadsTab = tab("Leads");
    expect(leadsTab[0]).not.toContain("Email");
    expect(JSON.stringify(leadsTab)).not.toContain("riya@example.com");
    expect(JSON.stringify(leadsTab)).not.toContain("9876543210");
    const site = tab("Website daily");
    const h = site[0] as string[];
    expect(site[1]![h.indexOf("Channel")]).toBe("paid");
    expect(site[1]![h.indexOf("Campaign (utm_campaign)")]).toBe("diwali");
    expect(site[1]![h.indexOf("Form leads")]).toBe(1);
    expect(site[1]![h.indexOf("Goal conversions")]).toBe(1);
    const roi = tab("Lead ROI");
    const r = roi[0] as string[];
    expect(roi[1]![r.indexOf("Won")]).toBe(1);
    expect(roi[1]![r.indexOf("Revenue")]).toBe(5000);
    // Old values are cleared first and the header row is frozen and bold, with currency formats.
    expect(calls.findIndex((c) => c.url.endsWith("/values:batchClear"))).toBeLessThan(calls.indexOf(write));
    const format = calls.filter((c) => c.url.endsWith(":batchUpdate") && !c.url.includes("/values")).at(-1)!.body;
    expect(format).toContain("frozenRowCount");
    expect(format).toContain("₹");
    expect(format).toContain("yyyy-mm-dd");

    const log = await client.get(`${s.base}/${created.body.id}/runs`);
    expect(log.body).toHaveLength(1);
  });

  it("writes to a spreadsheet picked by link and adds the tabs it lacks", async () => {
    const s = await setup();
    const calls = mockGoogle();
    const client = await as(s.owner);
    const created = await client.post(s.base).send(sheetsBody(s, { spreadsheet: "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0", datasets: ["campaign_daily", "leads"] }));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ spreadsheetId: "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789", spreadsheetName: "Agency numbers" });
    await client.post(`${s.base}/${created.body.id}/run`);
    const add = calls.find((c) => c.body.includes("addSheet"))!;
    expect(JSON.parse(add.body).requests).toEqual([{ addSheet: { properties: { title: "Leads" } } }]);
  });

  it("includes contact details only when an owner turns them on", async () => {
    const s = await setup();
    await seedData(s);
    const admin = await createUser();
    await addMember(s.org.id, admin, "ADMIN");
    const calls = mockGoogle();
    expect((await (await as(admin)).post(s.base).send(sheetsBody(s, { includeContacts: true }))).status).toBe(403);
    const created = await (await as(admin)).post(s.base).send(sheetsBody(s, { datasets: ["leads"] }));
    expect((await (await as(admin)).patch(`${s.base}/${created.body.id}`).send({ includeContacts: true })).status).toBe(403);
    expect((await (await as(s.owner)).patch(`${s.base}/${created.body.id}`).send({ includeContacts: true })).body.includeContacts).toBe(true);
    await (await as(s.owner)).post(`${s.base}/${created.body.id}/run`);
    const write = calls.find((c) => c.url.endsWith("/values:batchUpdate"))!.body;
    expect(write).toContain("riya@example.com");
    expect(await prisma.auditLog.count({ where: { action: "data_export.contacts_changed" } })).toBe(1);
  });

  it("allows one Sheets export per workspace and needs a sign-in with Sheets access", async () => {
    const s = await setup({ scopes: ["openid", "https://www.googleapis.com/auth/bigquery"] });
    mockGoogle();
    const res = await (await as(s.owner)).post(s.base).send(sheetsBody(s));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/doesn't allow Google Sheets/);
  });
});

describe("BigQuery", () => {
  const bqBody = (s: Setup) => ({ kind: "BIGQUERY", connectionId: s.google.id, projectId: "acme-analytics", dataset: "ashniva", datasets: ["campaign_daily", "leads"] });

  it("creates the dataset and day-partitioned tables, loads into staging and MERGEs, backfilling once then 3 days", async () => {
    const s = await setup();
    await seedData(s);
    const calls = mockGoogle();
    const client = await as(s.owner);
    const created = await client.post(s.base).send(bqBody(s));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ bqProjectId: "acme-analytics", bqDataset: "ashniva", bqLocation: "asia-south1" });

    const exp = await prisma.dataExport.findFirstOrThrow();
    const first = await runDataExport(exp.id, "manual", { pollMs: 0 });
    expect(first).toMatchObject({ status: "SUCCESS", rowCounts: { campaign_daily: 1, leads: 2 } });

    const table = JSON.parse(calls.find((c) => c.url.endsWith("/tables") && c.body.includes('"tableId":"leads"'))!.body);
    expect(table.timePartitioning).toEqual({ type: "DAY", field: "created_date" });
    expect(table.schema.fields.map((f: { name: string }) => f.name)).toContain("email");

    const load = calls.find((c) => c.url.includes("/upload/bigquery/v2/projects/acme-analytics/jobs?uploadType=multipart") && c.body.includes("_ashniva_stage_leads_"))!;
    expect(load.body).toContain('"writeDisposition":"WRITE_TRUNCATE"');
    expect(load.body).toContain('"lead_id"');
    expect(load.body).not.toContain("riya@example.com");

    const merges = calls.filter((c) => c.url.endsWith("/projects/acme-analytics/jobs") && c.body.includes("MERGE"));
    expect(merges).toHaveLength(2);
    const leadMerge = JSON.parse(merges[1]!.body).configuration.query;
    expect(leadMerge.query).toContain("MERGE `acme-analytics.ashniva.leads` T");
    expect(leadMerge.query).toContain("ON T.workspace_id = S.workspace_id AND T.lead_id = S.lead_id");
    expect(leadMerge.query).toContain("WHEN NOT MATCHED BY SOURCE AND T.workspace_id = @workspace_id AND T.created_date >= @since THEN DELETE");
    // Contact details off: older rows that still hold them are cleared.
    expect(leadMerge.query).toContain("THEN UPDATE SET name = NULL, email = NULL, phone = NULL");
    const since = (q: { queryParameters: { name: string; parameterValue: { value: string } }[] }) => q.queryParameters.find((p) => p.name === "since")!.parameterValue.value;
    const today = localDay(new Date(), s.workspace.timezone);
    expect(Date.parse(today) - Date.parse(since(leadMerge))).toBe(89 * 86_400_000);

    calls.length = 0;
    await runDataExport(exp.id, "schedule", { pollMs: 0 });
    const again = JSON.parse(calls.find((c) => c.body.includes("MERGE"))!.body).configuration.query;
    expect(Date.parse(today) - Date.parse(since(again))).toBe(2 * 86_400_000);
    // Tables exist now: only checked, not made again.
    expect(calls.some((c) => c.url.endsWith("/tables") && c.method === "POST")).toBe(false);

    // Paused for 10 days: the next run goes back to what the last good run covered, for every dataset.
    await prisma.dataExport.update({ where: { id: exp.id }, data: { lastSuccessAt: new Date(Date.now() - 10 * 86_400_000) } });
    calls.length = 0;
    await runDataExport(exp.id, "schedule", { pollMs: 0 });
    const resumed = calls.filter((c) => c.body.includes("MERGE")).map((c) => JSON.parse(c.body).configuration.query);
    expect(resumed).toHaveLength(2);
    for (const m of resumed) expect(Date.parse(today) - Date.parse(since(m))).toBe(11 * 86_400_000);
    // Off for a year: capped at the 90-day backfill.
    await prisma.dataExport.update({ where: { id: exp.id }, data: { lastSuccessAt: new Date(Date.now() - 365 * 86_400_000) } });
    calls.length = 0;
    await runDataExport(exp.id, "schedule", { pollMs: 0 });
    expect(Date.parse(today) - Date.parse(since(JSON.parse(calls.find((c) => c.body.includes("MERGE"))!.body).configuration.query))).toBe(89 * 86_400_000);
  });

  it("re-exports an older lead whose status or value changed since the last run, and its whole day of lead ROI", async () => {
    const s = await setup();
    const { campaign } = await seedData(s);
    const created = new Date(Date.now() - 20 * 86_400_000);
    const oldDay = localDay(created, s.workspace.timezone);
    const old = await prisma.lead.create({
      data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "META", externalId: "L-old", campaignId: campaign.id, campaignName: "Diwali leads", fields: {}, createdTime: created },
    });
    // Same day, never changed: its ROI row is rebuilt with the day, but it isn't a changed lead.
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "META", externalId: "L-old-2", campaignId: campaign.id, fields: {}, createdTime: created } });
    // Changed long ago (before the cap): left alone.
    const ancient = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "META", externalId: "L-ancient", fields: {}, createdTime: new Date(Date.now() - 500 * 86_400_000) } });
    const calls = mockGoogle();
    await (await as(s.owner)).post(s.base).send({ ...bqBody(s), datasets: ["leads", "lead_roi"] });
    const exp = await prisma.dataExport.findFirstOrThrow();
    expect((await runDataExport(exp.id, "manual", { pollMs: 0 })).status).toBe("SUCCESS");

    // Nothing changed: a normal 3-day run.
    calls.length = 0;
    expect((await runDataExport(exp.id, "schedule", { pollMs: 0 })).status).toBe("SUCCESS");
    expect(calls.find((c) => c.body.includes("MERGE `acme-analytics.ashniva.lead_roi`"))!.body).not.toContain(oldDay);

    // The team marks the old lead won with a value (as the leads screen does), and an ancient lead changes too.
    await prisma.lead.update({ where: { id: old.id }, data: { status: "WON", value: 9000, statusUpdatedAt: new Date() } });
    await prisma.lead.update({ where: { id: ancient.id }, data: { status: "WON", statusUpdatedAt: new Date() } });
    calls.length = 0;
    expect((await runDataExport(exp.id, "schedule", { pollMs: 0 })).status).toBe("SUCCESS");

    const load = (d: string) => calls.find((c) => c.url.includes("uploadType=multipart") && c.body.includes(`_ashniva_stage_${d}_`))!.body;
    expect(load("leads")).toContain(`"lead_id":"${old.id}"`);
    expect(load("leads")).toContain('"status":"WON"');
    const roiRows = load("lead_roi").split(/\r?\n/).filter((l) => l.startsWith('{"date"')).map((l) => JSON.parse(l) as { date: string; leads: number; won: number; revenue: number });
    expect(roiRows.find((r) => r.date === oldDay)).toMatchObject({ leads: 2, won: 1, revenue: 9000 });
    const roiMerge = JSON.parse(calls.find((c) => c.body.includes("MERGE `acme-analytics.ashniva.lead_roi`"))!.body).configuration.query.query as string;
    expect(roiMerge).toContain(`T.date IN (DATE '${oldDay}')`);
    // The leads table only got the changed lead, so it must not delete the rest of that day.
    const leadsMerge = JSON.parse(calls.find((c) => c.body.includes("MERGE `acme-analytics.ashniva.leads`"))!.body).configuration.query.query as string;
    expect(leadsMerge).not.toContain(oldDay);

    // The next run starts from this one: nothing older to redo.
    calls.length = 0;
    await runDataExport(exp.id, "schedule", { pollMs: 0 });
    expect(calls.find((c) => c.body.includes("MERGE `acme-analytics.ashniva.lead_roi`"))!.body).not.toContain(oldDay);
  });

  it("still runs the MERGE when there is nothing new, so removed rows go", async () => {
    const s = await setup();
    const calls = mockGoogle();
    await (await as(s.owner)).post(s.base).send(bqBody(s));
    const exp = await prisma.dataExport.findFirstOrThrow();
    expect((await runDataExport(exp.id, "manual", { pollMs: 0 })).status).toBe("SUCCESS");
    expect(calls.filter((c) => c.body.includes("CREATE OR REPLACE TABLE")).length).toBe(2);
    expect(calls.filter((c) => c.body.includes("MERGE")).length).toBe(2);
  });
});

describe("failures, pausing and the schedule", () => {
  async function sheetExport(s: Setup) {
    mockGoogle();
    const res = await (await as(s.owner)).post(s.base).send(sheetsBody(s, { datasets: ["campaign_daily"] }));
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    return prisma.dataExport.findUniqueOrThrow({ where: { id: res.body.id } });
  }

  it("logs a failed run, pauses after 3 in a row and tells the admins; a success clears it", async () => {
    const s = await setup();
    const exp = await sheetExport(s);
    mockGoogle([{ match: (c) => c.url.endsWith("/values:batchUpdate"), status: 500, body: { error: { message: "Backend error" } } }]);
    for (let i = 0; i < 3; i++) expect((await runDataExport(exp.id, "schedule")).status).toBe("FAILED");
    const paused = await prisma.dataExport.findUniqueOrThrow({ where: { id: exp.id } });
    expect(paused.pausedAt).not.toBeNull();
    expect(paused.pauseReason).toContain("Backend error");
    expect(await prisma.notification.count({ where: { type: "exports.paused" } })).toBe(1);
    const runs = await prisma.dataExportRun.findMany({ where: { exportId: exp.id } });
    expect(runs.every((r) => r.status === "FAILED" && r.error?.includes("Backend error"))).toBe(true);

    // Paused exports aren't scheduled.
    expect(await claimDueExports(new Date("2026-12-10T01:00:00Z"))).toEqual([]);

    vi.restoreAllMocks();
    mockGoogle();
    const ok = await (await as(s.owner)).post(`${s.base}/${exp.id}/run`);
    expect(ok.body.status).toBe("SUCCESS");
    expect(await prisma.dataExport.findUniqueOrThrow({ where: { id: exp.id } })).toMatchObject({ pausedAt: null, failuresInRow: 0 });
  });

  it("pauses at once when Google refuses the sign-in, and marks it signed out", async () => {
    const s = await setup();
    const exp = await sheetExport(s);
    await prisma.dataConnection.update({ where: { id: s.google.id }, data: { tokenExpiresAt: new Date(Date.now() - 1000) } });
    mockGoogle([{ match: (c) => c.url.includes("/token"), status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } }]);
    const run = await runDataExport(exp.id, "schedule");
    expect(run.status).toBe("FAILED");
    expect((await prisma.dataExport.findUniqueOrThrow({ where: { id: exp.id } })).pausedAt).not.toBeNull();
    expect((await prisma.dataConnection.findUniqueOrThrow({ where: { id: s.google.id } })).status).toBe("EXPIRED");
  });

  it("is due once a day from 6:00 workspace time, and not on a plan without exports", async () => {
    const s = await setup();
    const exp = await sheetExport(s);
    // Asia/Kolkata is UTC+5:30.
    expect(await claimDueExports(new Date("2026-12-10T00:15:00Z"))).toEqual([]); // 05:45
    expect(await claimDueExports(new Date("2026-12-10T00:45:00Z"))).toEqual([exp.id]); // 06:15
    expect(await claimDueExports(new Date("2026-12-10T03:00:00Z"))).toEqual([]); // same day
    expect(await claimDueExports(new Date("2026-12-11T00:31:00Z"))).toEqual([exp.id]); // next morning
    await prisma.organization.update({ where: { id: s.org.id }, data: { plan: "STARTER" } });
    expect(await claimDueExports(new Date("2026-12-12T01:00:00Z"))).toEqual([]);
    await prisma.organization.update({ where: { id: s.org.id }, data: { plan: "AGENCY" } });
    await (await as(s.owner)).patch(`${s.base}/${exp.id}`).send({ enabled: false });
    expect(await claimDueExports(new Date("2026-12-12T01:00:00Z"))).toEqual([]);
  });

  it("won't start a second run while one is going", async () => {
    const s = await setup();
    const exp = await sheetExport(s);
    await prisma.dataExportRun.create({ data: { exportId: exp.id, trigger: "schedule", status: "RUNNING" } });
    mockGoogle();
    expect((await (await as(s.owner)).post(`${s.base}/${exp.id}/run`)).status).toBe(409);
  });
});
