/**
 * Offline sales: file / API / Google Sheet import, dedupe by order number, matching (order id, click id, phone /
 * email, site visitor, coupon), matched leads marked Won with the sale's value, store-sale conversions to Meta and
 * Google with the consent and double-count rules, the report and LTV.
 */
import { pullDueOfflineSheets, sha256 } from "@ashniva/core";
import { DEFAULT_CONVERSION_MAPPINGS } from "@ashniva/shared";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

// exceljs is a dependency of @ashniva/core, not of the test root.
const ExcelJS = createRequire(new URL("../../packages/core/package.json", import.meta.url))("exceljs") as typeof import("exceljs");
const day = 86_400_000;
const isoDay = (ago: number) => new Date(Date.now() - ago * day).toISOString().slice(0, 10);

async function setup() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { timezone: "Asia/Kolkata", currency: "INR" } });
  const meta = await createConnection(org.id, { workspaceId: workspace.id, platform: "META" });
  const google = await createConnection(org.id, { workspaceId: workspace.id, platform: "GOOGLE" });
  const metaCampaign = await prisma.campaign.create({ data: { adAccountId: meta.adAccount.id, platform: "META", externalId: "m1", name: "Diwali Leads", status: "ACTIVE" } });
  const googleCampaign = await prisma.campaign.create({ data: { adAccountId: google.adAccount.id, platform: "GOOGLE", externalId: "g1", name: "Brand Search", status: "ACTIVE" } });
  const lead = await prisma.lead.create({
    data: {
      orgId: org.id,
      workspaceId: workspace.id,
      connectionId: meta.connection.id,
      platform: "META",
      externalId: "L-1",
      campaignId: metaCampaign.id,
      name: "Riya Sharma",
      email: "riya@example.com",
      phone: "+91 98765 43210",
      fields: {},
      createdTime: new Date(Date.now() - 20 * day),
    },
  });
  const base = `/api/workspaces/${workspace.id}/offline-sales`;
  return { owner, org, workspace, meta, google, metaCampaign, googleCampaign, lead, base };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const MAPPING = { orderId: "Bill No", orderedAt: "Date", amount: "Amount", email: "Email", phone: "Mobile", gclid: "GCLID", couponCode: "Coupon", location: "Store" };
const csv = (rows: string[][]) => [["Bill No", "Date", "Amount", "Email", "Mobile", "GCLID", "Coupon", "Store"], ...rows].map((r) => r.join(",")).join("\n");

async function upload(s: Setup, path: "parse" | "preview" | "import", body: string | Buffer, opts: Record<string, unknown> = { mapping: MAPPING }, name = "sales.csv") {
  const req = (await as(s.owner)).post(`${s.base}/${path}`).attach("file", Buffer.isBuffer(body) ? body : Buffer.from(body), name);
  return path === "parse" ? req : req.field("options", JSON.stringify(opts));
}

async function destinations(s: Setup, opts: { googleConsent?: boolean } = {}) {
  await prisma.conversionDestination.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "META", connectionId: s.meta.connection.id, datasetId: "123", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAckAt: new Date() } });
  await prisma.conversionDestination.create({
    data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "GOOGLE", connectionId: s.google.connection.id, datasetId: "111:222", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAckAt: new Date(), adConsentAt: opts.googleConsent ? new Date() : null },
  });
  await prisma.offlineSaleSettings.create({ data: { workspaceId: s.workspace.id, sendConversions: true } });
}

describe("offline sales import", () => {
  it("parses headers and suggests a mapping", async () => {
    const s = await setup();
    const r = await upload(s, "parse", csv([["B-1", isoDay(2), "1500", "", "", "", "", "Andheri"]]));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ rows: 1, headers: expect.arrayContaining(["Bill No", "Amount"]), suggested: { orderId: "Bill No", orderedAt: "Date", amount: "Amount", email: "Email", phone: "Mobile", location: "Store" } });
  });

  it("previews without saving, then imports, matches by phone and email, and marks the lead Won with the value", async () => {
    const s = await setup();
    const file = csv([
      ["B-1", isoDay(3), "2500", "Riya@Example.com", "98765 43210", "", "", "Andheri"],
      ["B-2", isoDay(3), "abc", "", "", "", "", "Andheri"],
      ["B-3", isoDay(2), "700", "nobody@x.com", "", "", "", "Bandra"],
    ]);
    const p = await upload(s, "preview", file);
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ rows: 3, valid: 2, invalid: 1, duplicates: 0, matched: 1 });
    expect(p.body.preview[0]).toMatchObject({ orderId: "B-1", matchedBy: "phone_email", confidence: 98, leadName: "Riya Sharma", campaignName: "Diwali Leads" });
    expect(await prisma.offlineSale.count()).toBe(0);

    const r = await upload(s, "import", file, { mapping: MAPPING, saveAs: "POS export" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ created: 2, invalid: 1, matched: 1, leadsWon: 1, conversionsQueued: 0 });
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: s.lead.id } });
    expect(lead.status).toBe("WON");
    expect(Number(lead.value)).toBe(2500);
    const sale = await prisma.offlineSale.findFirstOrThrow({ where: { orderId: "B-1" } });
    expect(sale).toMatchObject({ leadId: s.lead.id, campaignId: s.metaCampaign.id, platform: "META", matchedBy: "phone_email", emailHash: sha256("riya@example.com"), isFirstSale: true });
    // Only hashes are kept.
    expect(JSON.stringify(sale)).not.toContain("98765");
    expect(await prisma.offlineSaleMapping.count({ where: { name: "POS export" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "offline_sales.imported" } })).toBe(1);

    // The same file again: nothing new, and the lead's value is not added twice.
    const again = await upload(s, "import", file);
    expect(again.body).toMatchObject({ created: 0, duplicates: 2 });
    expect(Number((await prisma.lead.findUniqueOrThrow({ where: { id: s.lead.id } })).value)).toBe(2500);
  });

  it("reads Excel files", async () => {
    const s = await setup();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sales");
    ws.addRow(["Bill No", "Date", "Amount"]);
    ws.addRow(["X-1", new Date(Date.now() - 2 * day), 999]);
    const r = await upload(s, "import", Buffer.from(await wb.xlsx.writeBuffer()), { mapping: { orderId: "Bill No", orderedAt: "Date", amount: "Amount" } }, "sales.xlsx");
    expect(r.body).toMatchObject({ created: 1 });
    expect((await prisma.offlineSaleImport.findFirstOrThrow()).source).toBe("XLSX");
  });

  it("matches by click id, site visitor and coupon code", async () => {
    const s = await setup();
    const prop = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Site", domain: "acme.com", publicKey: "pk_offline" } });
    await prisma.siteEvent.create({ data: { propertyId: prop.id, visitorId: "v1", sessionId: "s1", type: "pageview", channel: "paid", utmSource: "google", utmCampaign: "Brand Search", clickIdType: "gclid", clickId: "Cj0visit", createdAt: new Date(Date.now() - 5 * day) } });
    await prisma.siteIdentity.create({ data: { propertyId: prop.id, visitorId: "v1", emailHash: sha256("walkin@example.com") } });
    await prisma.siteEvent.create({ data: { propertyId: prop.id, visitorId: "v2", sessionId: "s2", type: "pageview", channel: "paid", utmCampaign: "Brand Search", clickIdType: "gclid", clickId: "CjDirect", createdAt: new Date(Date.now() - 4 * day) } });
    await (await as(s.owner)).patch(`${s.base}/settings`).send({ couponCampaigns: { diwali10: s.metaCampaign.id } }).expect(200);

    const r = await upload(s, "import", csv([
      ["C-1", isoDay(1), "100", "", "", "CjDirect", "", ""],
      ["C-2", isoDay(1), "200", "walkin@example.com", "", "", "", ""],
      ["C-3", isoDay(1), "300", "", "", "", "DIWALI10", ""],
    ]));
    expect(r.body).toMatchObject({ created: 3, matched: 3 });
    const by = Object.fromEntries((await prisma.offlineSale.findMany()).map((x) => [x.orderId, x]));
    expect(by["C-1"]).toMatchObject({ matchedBy: "gclid", campaignId: s.googleCampaign.id, platform: "GOOGLE" });
    expect(by["C-2"]).toMatchObject({ matchedBy: "visitor", campaignId: s.googleCampaign.id, gclid: "Cj0visit" });
    expect(by["C-3"]).toMatchObject({ matchedBy: "coupon", campaignId: s.metaCampaign.id, matchConfidence: 60 });
  });

  it("queues store sales to Meta (physical_store) and Google, skipping Google when the lead's Won stage already counts", async () => {
    const s = await setup();
    await destinations(s);
    const r = await upload(s, "import", csv([
      ["D-1", isoDay(2), "2500", "riya@example.com", "", "", "", ""],
      ["D-2", isoDay(2), "800", "", "", "CjGoogle", "", ""],
      ["D-3", isoDay(2), "900", "stranger@example.com", "", "", "", ""],
      ["D-4", isoDay(80), "900", "riya@example.com", "", "", "", ""],
    ]));
    expect(r.status).toBe(200);
    const events = await prisma.conversionEvent.findMany({ where: { eventId: { startsWith: "offline:" } }, include: { destination: true } });
    const keys = events.map((e) => `${e.destination.platform}:${e.eventId}`).sort();
    // D-1: lead Won → Meta store Purchase only (Google gets the lead's own Won stage). D-2: Google on the gclid; Meta has no identifiers.
    // D-3: unmatched, not sent. D-4: older than 62 days.
    expect(keys).toEqual(["GOOGLE:offline:D-2", "META:offline:D-1"]);
    const metaEvent = events.find((e) => e.destination.platform === "META")!;
    expect(metaEvent.payload).toMatchObject({ event_name: "Purchase", action_source: "physical_store", user_data: { em: [sha256("riya@example.com")] }, custom_data: { value: 2500, currency: "INR", order_id: "D-1" } });
    expect(events.find((e) => e.destination.platform === "GOOGLE")!.payload).toMatchObject({ gclid: "CjGoogle", action_source: "physical_store", custom_data: { value: 800 } });
    expect(r.body.conversionsQueued).toBe(2);
  });

  it("sends unmatched sales by hashed identifiers only when allowed, and to Google only with consent", async () => {
    const s = await setup();
    await destinations(s);
    await prisma.offlineSaleSettings.update({ where: { workspaceId: s.workspace.id }, data: { sendUnmatched: true } });
    await upload(s, "import", csv([["E-1", isoDay(2), "500", "Stranger.Person+x@gmail.com", "", "", "", ""]]));
    let events = await prisma.conversionEvent.findMany({ include: { destination: true } });
    expect(events.map((e) => e.destination.platform)).toEqual(["META"]);

    await prisma.conversionDestination.updateMany({ where: { platform: "GOOGLE" }, data: { adConsentAt: new Date() } });
    await upload(s, "import", csv([["E-2", isoDay(2), "500", "Stranger.Person+x@gmail.com", "", "", "", ""]]));
    events = await prisma.conversionEvent.findMany({ where: { eventId: "offline:E-2" }, include: { destination: true } });
    const g = events.find((e) => e.destination.platform === "GOOGLE")!;
    expect(g.payload).toMatchObject({ user_data: { em: [sha256("strangerperson@gmail.com")] } });
    expect(g.matchKeys).toEqual(["email"]);
  });

  it("can leave leads alone", async () => {
    const s = await setup();
    await (await as(s.owner)).patch(`${s.base}/settings`).send({ updateLeads: false }).expect(200);
    const r = await upload(s, "import", csv([["F-1", isoDay(2), "2500", "riya@example.com", "", "", "", ""]]));
    expect(r.body).toMatchObject({ matched: 1, leadsWon: 0 });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: s.lead.id } })).status).not.toBe("WON");
  });

  it("only lets the right people import and change settings", async () => {
    const s = await setup();
    const viewer = await createUser();
    await addMember(s.org.id, viewer, "ANALYST", [s.workspace.id]);
    const v = await as(viewer);
    expect((await v.get(`${s.base}/report`).query({ from: isoDay(30), to: isoDay(0) })).status).toBe(200);
    expect((await v.post(`${s.base}/import`).attach("file", Buffer.from(csv([])), "a.csv").field("options", JSON.stringify({ mapping: MAPPING }))).status).toBe(403);
    expect((await v.patch(`${s.base}/settings`).send({ sendConversions: true })).status).toBe(403);
  });
});

describe("Developer API", () => {
  it("records sales with a key, skips duplicates, and reports problems by index", async () => {
    const s = await setup();
    const secret = `ak_live_${"k".repeat(40)}${Math.random().toString(36).slice(2, 8)}`;
    await prisma.apiKey.create({ data: { orgId: s.org.id, name: "POS", prefix: secret.slice(0, 12), keyHash: sha256(secret) } });
    const http = await anon();
    const post = (body: unknown) => http.post(`/api/v1/workspaces/${s.workspace.id}/offline-sales`).set("Authorization", `Bearer ${secret}`).send(body);
    expect((await http.post(`/api/v1/workspaces/${s.workspace.id}/offline-sales`).send({})).status).toBe(401);
    const r = await post({ sales: [{ order_id: "API-1", ordered_at: new Date(Date.now() - day).toISOString(), amount: 1200, phone: "9876543210" }, { order_id: "API-2", ordered_at: "not a date", amount: 5 }] });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ created: 1, invalid: 1, matched: 1, leads_won: 1, errors: [{ index: 1 }] });
    const again = await post({ order_id: "API-1", ordered_at: new Date(Date.now() - day).toISOString(), amount: 1200 });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ created: 0, duplicates: 1 });
  });
});

describe("Google Sheets", () => {
  it("pulls a shared sheet on schedule, and records a sharing problem", async () => {
    const s = await setup();
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(`Bill No,Date,Amount\nS-1,${isoDay(1)},450\n`, { status: 200, headers: { "content-type": "text/csv" } }));
    const created = await (await as(s.owner)).post(`${s.base}/mappings`).send({ name: "Store sheet", mapping: { orderId: "Bill No", orderedAt: "Date", amount: "Amount" }, sheetUrl: "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/edit#gid=0", sheetEveryHours: 6 });
    expect(created.status).toBe(201);
    await pullDueOfflineSheets(new Date(Date.now() + 1000));
    expect(String(fetch.mock.calls[0]![0])).toBe("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/export?format=csv&gid=0");
    expect(await prisma.offlineSale.count({ where: { orderId: "S-1" } })).toBe(1);
    const m = await prisma.offlineSaleMapping.findFirstOrThrow();
    expect(m.sheetLastError).toBeNull();
    expect(m.sheetNextAt!.getTime()).toBeGreaterThan(Date.now() + 5 * 3_600_000);

    fetch.mockResolvedValue(new Response("<html>Sign in</html>", { status: 200, headers: { "content-type": "text/html" } }));
    const pulled = await (await as(s.owner)).post(`${s.base}/mappings/${m.id}/pull`);
    expect(pulled.status).toBe(400);
    expect((await prisma.offlineSaleMapping.findFirstOrThrow()).sheetLastError).toMatch(/isn't shared/);
  });

  it("refuses non-Google sheet addresses", async () => {
    const s = await setup();
    const r = await (await as(s.owner)).post(`${s.base}/mappings`).send({ name: "Bad", mapping: { orderId: "a", orderedAt: "b", amount: "c" }, sheetUrl: "https://evil.com/sheet.csv", sheetEveryHours: 6 });
    expect(r.status).toBe(400);
  });
});

describe("report and LTV", () => {
  it("shows offline revenue by campaign, match rate and the online / offline split, and counts sales in LTV", async () => {
    const s = await setup();
    await upload(s, "import", csv([
      ["R-1", isoDay(3), "2500", "riya@example.com", "", "", "", "Andheri"],
      ["R-2", isoDay(2), "500", "", "", "", "", "Andheri"],
    ]));
    const r = await (await as(s.owner)).get(`${s.base}/report`).query({ from: isoDay(30), to: isoDay(0) });
    expect(r.status).toBe(200);
    expect(r.body.totals).toMatchObject({ sales: 2, matched: 1, revenue: 3000, matchRate: 0.5, attributedRevenue: 2500 });
    expect(r.body.byCampaign[0]).toMatchObject({ campaignId: s.metaCampaign.id, sales: 1, revenue: 2500 });
    expect(r.body.byLocation).toEqual([expect.objectContaining({ location: "Andheri", sales: 2, matched: 1 })]);
    expect(r.body.split.length).toBeGreaterThan(0);

    const ltv = await (await as(s.owner)).get(`/api/workspaces/${s.workspace.id}/shopify/ltv`).query({ from: isoDay(30), to: isoDay(0) });
    expect(ltv.status).toBe(200);
    expect(ltv.body.orders).toBe(2);
    expect(ltv.body.totals.firstOrderRevenue).toBe(3000);
  });
});
