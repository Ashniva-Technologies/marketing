/**
 * Lead revenue and ROI: a lead's value (edit, audit, CRM intake), the value riding on conversions,
 * and the per-campaign report (cost per good lead, revenue, ROAS, profit).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONVERSION_MAPPINGS } from "@ashniva/shared";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const DAY = "2026-10-01";
const at = new Date(`${DAY}T10:00:00Z`);

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  await prisma.workspace.update({ where: { id: made.workspace.id }, data: { timezone: "UTC", currency: "INR" } });
  const { connection, adAccount } = await createConnection(made.org.id, { platform: "META", workspaceId: made.workspace.id });
  const base = `/api/workspaces/${made.workspace.id}`;
  let n = 0;
  const lead = (data: Record<string, unknown> = {}) =>
    prisma.lead.create({
      data: { orgId: made.org.id, workspaceId: made.workspace.id, connectionId: connection.id, platform: "META", externalId: `${100000 + n++}`, fields: {}, createdTime: at, ...data },
    });
  const campaign = async (name: string, spend: number) => {
    const c = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: `c-${name}`, name, status: "ACTIVE" } });
    await prisma.metricDaily.create({ data: { date: new Date(`${DAY}T00:00:00Z`), level: "CAMPAIGN", entityId: c.id, adAccountId: adAccount.id, campaignId: c.id, platform: "META", spend } });
    return c;
  };
  return { owner, ...made, connection, base, lead, campaign };
}

describe("lead value", () => {
  it("is set on a lead, audited, cleared, and validated", async () => {
    const s = await setup();
    const l = await s.lead({ name: "Asha" });
    const api = await as(s.owner);
    const url = `${s.base}/leads/${l.id}`;

    const res = await api.patch(url).send({ value: 25000.5 });
    expect(res.status).toBe(200);
    expect(res.body.value).toBe(25000.5);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "lead.value_changed" } });
    expect(audit.changes).toMatchObject({ value: { from: null, to: 25000.5 } });

    // Same value again changes nothing.
    await api.patch(url).send({ value: 25000.5 });
    expect(await prisma.auditLog.count({ where: { action: "lead.value_changed" } })).toBe(1);

    expect((await api.patch(url).send({ value: -1 })).status).toBe(422);
    expect((await api.patch(url).send({ value: "lots" })).status).toBe(422);
    expect((await api.patch(url).send({ value: 1e15 })).status).toBe(422);
    expect((await api.patch(url).send({})).status).toBe(422);

    expect((await api.patch(url).send({ value: null })).body.value).toBeNull();
    const list = await api.get(`${s.base}/leads?from=${DAY}&to=${DAY}`);
    expect(list.body.leads[0].value).toBeNull();
  });

  it("can be set only by people who work leads", async () => {
    const s = await setup();
    const l = await s.lead();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).patch(`${s.base}/leads/${l.id}`).send({ value: 5 })).status).toBe(403);
  });

  it("arrives with a CRM lead and updates on a re-send", async () => {
    const s = await setup();
    const key = (await (await as(s.owner)).post(`${s.base}/lead-sources`).send({ name: "CRM" })).body.key as string;
    const send = async (body: object) => (await anon()).post("/api/inbound/leads").set("Authorization", `Bearer ${key}`).send(body);

    expect((await send({ id: "C1", email: "a@example.com", status: "won", value: "₹ 12,500" })).status).toBe(201);
    expect(Number((await prisma.lead.findFirstOrThrow({ where: { crmId: "C1" } })).value)).toBe(12500);
    await send({ id: "C1", value: 18000 });
    expect(Number((await prisma.lead.findFirstOrThrow({ where: { crmId: "C1" } })).value)).toBe(18000);
    // Not sending a value never wipes it.
    await send({ id: "C1", note: "hello" });
    expect(Number((await prisma.lead.findFirstOrThrow({ where: { crmId: "C1" } })).value)).toBe(18000);
    const bad = await send({ id: "C2", email: "b@example.com", value: "-5" });
    expect(bad.status).toBe(422);
  });
});

describe("conversion value", () => {
  it("uses the lead's value when the mapping has none, and the mapping's when it has one", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const put = (mappings: object) =>
      api.put(`${s.base}/conversions/destination`).send({ connectionId: s.connection.id, datasetId: "123456789012", mappings, privacyAccepted: true });
    expect((await put(DEFAULT_CONVERSION_MAPPINGS)).status).toBe(200);
    expect((await api.post(`${s.base}/conversions/toggle`).send({ enabled: true })).status).toBe(200);

    const l = await s.lead({ name: "Asha", email: "asha@example.com", createdTime: new Date() });
    expect((await api.patch(`${s.base}/leads/${l.id}`).send({ value: 40000 })).status).toBe(200);
    await api.patch(`${s.base}/leads/${l.id}`).send({ status: "WON" });
    const won = await prisma.conversionEvent.findFirstOrThrow({ where: { stage: "WON" } });
    expect((won.payload as { custom_data: Record<string, unknown> }).custom_data).toMatchObject({ value: 40000, currency: "INR" });

    // A fixed value in the mapping still wins.
    expect((await put({ ...DEFAULT_CONVERSION_MAPPINGS, QUALIFIED: { send: true, event: "Qualified", value: 500 } })).status).toBe(200);
    await api.patch(`${s.base}/leads/${l.id}`).send({ status: "QUALIFIED" });
    const q = await prisma.conversionEvent.findFirstOrThrow({ where: { stage: "QUALIFIED" } });
    expect((q.payload as { custom_data: Record<string, unknown> }).custom_data).toMatchObject({ value: 500 });
  });
});

describe("GET /lead-roi", () => {
  it("reports spend, leads, qualified, won, revenue, cost per good lead, ROAS and profit, worst first", async () => {
    const s = await setup();
    const good = await s.campaign("Good", 1000);
    const bad = await s.campaign("Bad", 4000);
    await s.campaign("Quiet", 500);
    for (const [c, status, value] of [
      [good, "WON", 5000],
      [good, "QUALIFIED", null],
      [good, "NEW", null],
      [bad, "WON", null],
      [bad, "NEW", null],
    ] as const) await s.lead({ campaignId: c.id, campaignName: c.name, status, value });
    await s.lead({ platform: null, connectionId: null, status: "NEW" });
    await s.lead({ campaignId: good.id, campaignName: good.name, status: "WON", value: 3000, createdTime: new Date("2026-09-01T10:00:00Z") });

    const api = await as(s.owner);
    const res = await api.get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}`);
    expect(res.status).toBe(200);
    expect(res.body.marginPct).toBeNull();
    const rows = Object.fromEntries(res.body.byCampaign.map((r: { name: string }) => [r.name, r]));
    expect(rows.Good).toMatchObject({ spend: 1000, leads: 3, qualified: 2, won: 1, revenue: 5000, costPerLead: 333.33, costPerQualified: 500, costPerWon: 1000, roas: 5, profit: null, wonWithoutValue: 0 });
    expect(rows.Bad).toMatchObject({ spend: 4000, leads: 2, qualified: 1, won: 1, revenue: 0, costPerQualified: 4000, roas: 0, wonWithoutValue: 1 });
    expect(rows.Quiet).toMatchObject({ spend: 500, leads: 0, costPerLead: null, roas: 0 });
    // Worst ROAS first; campaigns with no spend (here: the lead with no campaign) go last.
    expect(res.body.byCampaign.map((r: { name: string }) => r.name)).toEqual(["Bad", "Quiet", "Good", "No campaign"]);
    expect(res.body.totals).toMatchObject({ spend: 5500, leads: 6, won: 2, revenue: 5000 });
    expect(res.body.wonWithoutValue).toBe(1);
    expect(res.body.byPlatform.map((r: { name: string }) => r.name)).toEqual(["META", "CRM & website"]);

    await prisma.workspace.update({ where: { id: s.workspace.id }, data: { profitMarginPct: 40 } });
    const withMargin = await api.get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}`);
    expect(withMargin.body.breakEvenRoas).toBe(2.5);
    expect(withMargin.body.byCampaign.find((r: { name: string }) => r.name === "Good").profit).toBe(1000); // 5000 x 40% - 1000
    expect(withMargin.body.byCampaign.find((r: { name: string }) => r.name === "Bad").profit).toBe(-4000);
  });

  it("limits spend, campaigns and leads to one platform when asked", async () => {
    const s = await setup();
    const metaC = await s.campaign("Meta camp", 1000);
    await s.lead({ campaignId: metaC.id, campaignName: metaC.name, status: "WON", value: 3000 });
    // A Google account and campaign in the same workspace.
    const { adAccount: gAcc, connection: gConn } = await createConnection(s.org.id, { platform: "GOOGLE", workspaceId: s.workspace.id });
    const gC = await prisma.campaign.create({ data: { adAccountId: gAcc.id, platform: "GOOGLE", externalId: "g-1", name: "Google camp", status: "ACTIVE" } });
    await prisma.metricDaily.create({ data: { date: new Date(`${DAY}T00:00:00Z`), level: "CAMPAIGN", entityId: gC.id, adAccountId: gAcc.id, campaignId: gC.id, platform: "GOOGLE", spend: 2000 } });
    await s.lead({ connectionId: gConn.id, platform: "GOOGLE", campaignId: gC.id, campaignName: gC.name, status: "WON", value: null });
    await s.lead({ platform: null, connectionId: null, status: "WON", value: 700 });

    const api = await as(s.owner);
    const get = async (p?: string) => (await api.get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}${p ? `&platform=${p}` : ""}`)).body;
    const names = (b: { byCampaign: { name: string }[] }) => b.byCampaign.map((r) => r.name).sort();

    const all = await get();
    expect(names(all)).toEqual(["Google camp", "Meta camp", "No campaign"]);
    expect(all.totals).toMatchObject({ spend: 3000, leads: 3, won: 3, revenue: 3700 });
    expect(all.wonWithoutValue).toBe(1);

    const meta = await get("META");
    expect(names(meta)).toEqual(["Meta camp"]);
    expect(meta.totals).toMatchObject({ spend: 1000, leads: 1, won: 1, revenue: 3000, roas: 3 });
    expect(meta.wonWithoutValue).toBe(0);
    expect(meta.byPlatform.map((r: { name: string }) => r.name)).toEqual(["META"]);

    const google = await get("GOOGLE");
    expect(names(google)).toEqual(["Google camp"]);
    expect(google.totals).toMatchObject({ spend: 2000, leads: 1, won: 1, revenue: 0, wonWithoutValue: 1 });

    // CRM and website leads: no ad spend, only leads with no platform.
    const crm = await get("CRM");
    expect(names(crm)).toEqual(["No campaign"]);
    expect(crm.totals).toMatchObject({ spend: 0, leads: 1, won: 1, revenue: 700, roas: null });

    expect((await api.get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}&platform=MYSPACE`)).status).toBe(422);
  });

  it("is limited to data viewers of that workspace and a sane date range", async () => {
    const s = await setup();
    const api = await as(s.owner);
    expect((await api.get(`${s.base}/lead-roi?from=${DAY}&to=2024-01-01`)).status).toBe(422);
    expect((await api.get(`${s.base}/lead-roi?from=2020-01-01&to=2026-01-01`)).status).toBe(422);
    expect((await (await anon()).get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}`)).status).toBe(401);
    const other = await setup();
    expect((await api.get(`${other.base}/lead-roi?from=${DAY}&to=${DAY}`)).status).toBeGreaterThanOrEqual(403);
  });
});

describe("net collections (the CRM's billing)", () => {
  it("a refund lowers revenue on the original campaign; the lead stays won and its booked value stays", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const key = (await api.post(`${s.base}/lead-sources`).send({ name: "CRM" })).body.key as string;
    const send = async (body: object) => (await anon()).post("/api/inbound/leads").set("Authorization", `Bearer ${key}`).send(body);
    const nurse = await s.campaign("Nurse Pune", 2000);
    const roi = async () => (await api.get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}`)).body;

    await send({ id: "C1", email: "a@example.com", status: "won", value: 15400 });
    await prisma.lead.updateMany({ where: { crmId: "C1" }, data: { campaignId: nurse.id, platform: "META", createdTime: at } });
    expect(await roi()).toMatchObject({ revenueBasis: "value", totals: { revenue: 15400, roas: 7.7 } });

    // Billing starts to arrive: 15,400 billed, 7,700 paid, a refund asked for but not paid out.
    expect((await send({ id: "C1", value: 15400, paidAmount: 7700, refundedAmount: 0, refundPending: 2200, netCollections: 7700, grossInvoiced: 15400, creditNotes: 0, netInvoiced: 15400, outstandingAmount: 7700 })).status).toBe(200);
    expect(await roi()).toMatchObject({ revenueBasis: "net", totals: { revenue: 7700, grossCollections: 7700, refunded: 0, refundRatePct: 0, roas: 3.85 } });

    // The refund is paid.
    await send({ id: "C1", paidAmount: 7700, refundedAmount: 2200, refundPending: 0, netCollections: 5500 });
    const r = await roi();
    expect(r.totals).toMatchObject({ won: 1, revenue: 5500, grossCollections: 7700, refunded: 2200, refundRatePct: 28.57, roas: 2.75 });
    expect(r.byCampaign[0]).toMatchObject({ campaignId: nurse.id, revenue: 5500, roas: 2.75 });
    const lead = await prisma.lead.findFirstOrThrow({ where: { crmId: "C1" } });
    expect([lead.status, Number(lead.value), Number(lead.netCollections)]).toEqual(["WON", 15400, 5500]);
    // Totals the app does not use are not kept as form answers.
    expect(Object.keys(lead.fields as object).join(" ")).not.toMatch(/invoiced|creditNotes|outstanding/i);

    // Nothing sent, nothing changed; and zero is a real answer, not "no value".
    await send({ id: "C1", note: "hello" });
    expect((await roi()).totals.revenue).toBe(5500);
    await send({ id: "C1", refundedAmount: 7700, netCollections: 0 });
    expect(await roi()).toMatchObject({ wonWithoutValue: 0, totals: { revenue: 0, roas: 0 } });
    expect((await send({ id: "C1", netCollections: "-5" })).status).toBe(422);
  });

  it("money of a lead that is not won counts too, next to booked values of leads without billing", async () => {
    const s = await setup();
    const c = await s.campaign("Mixed", 1000);
    await s.lead({ campaignId: c.id, status: "LOST", value: 9000, netCollections: 400, paidAmount: 1000, refundedAmount: 600 });
    await s.lead({ campaignId: c.id, status: "WON", value: 3000 });
    await s.lead({ campaignId: c.id, status: "WON" });
    await s.lead({ campaignId: c.id, status: "QUALIFIED", value: 5000 });
    const r = (await (await as(s.owner)).get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}`)).body;
    expect(r.totals).toMatchObject({ leads: 4, won: 2, revenue: 3400, bookedRevenue: 3000, wonWithoutValue: 1, grossCollections: 1000, refunded: 600, refundRatePct: 60, roas: 3.4 });
  });
});
