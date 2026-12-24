/** Reports on the sales / operation statuses: Lead ROI's status report and genuine-lead cost, and the studio leads source. */
import { runStudioQuery } from "@ashniva/core";
import type { QuerySpec } from "@ashniva/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createConnection, createOrg, createUser } from "../helpers/factories";

const DAY = "2026-10-01";
const at = new Date(`${DAY}T10:00:00Z`);

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

async function setup(statusModel: "SIMPLE" | "SALES_OPS") {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { timezone: "UTC", currency: "INR" } });
  await prisma.leadSettings.upsert({ where: { workspaceId: workspace.id }, create: { workspaceId: workspace.id, statusModel }, update: { statusModel } });
  const { connection, adAccount } = await createConnection(org.id, { platform: "META", workspaceId: workspace.id });
  const c = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c1", name: "Care", status: "ACTIVE" } });
  await prisma.metricDaily.create({ data: { date: new Date(`${DAY}T00:00:00Z`), level: "CAMPAIGN", entityId: c.id, adAccountId: adAccount.id, campaignId: c.id, platform: "META", spend: 1000 } });
  let n = 0;
  const lead = (data: Record<string, unknown>) => prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, connectionId: connection.id, platform: "META", campaignId: c.id, campaignName: c.name, externalId: `${200000 + n++}`, fields: {}, createdTime: at, ...data } });
  // 10 leads: 2 invalid, 1 duplicate, 7 genuine of which 2 qualified, 1 booked then cancelled, 1 booked and paid, 2 lost (operations / pricing), 1 lost without reason
  for (let i = 0; i < 2; i++) await lead({ status: "LOST", salesStatus: "INVALID", marketingClass: "Invalid" });
  await lead({ status: "LOST", salesStatus: "DUPLICATE", marketingClass: "Duplicate" });
  await lead({ status: "NEW", salesStatus: "NEW_LEAD", marketingClass: "New" });
  await lead({ status: "QUALIFIED", salesStatus: "QUALIFIED_LEAD", marketingClass: "Qualified", qualifiedAt: new Date("2026-10-01T12:00:00Z") });
  await lead({ status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_UNAVAILABLE", marketingClass: "In Progress – Alert", qualifiedAt: at, forwardedAt: new Date("2026-10-01T14:00:00Z") });
  await lead({ status: "WON", salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED", marketingClass: "Won", qualifiedAt: at, forwardedAt: at, bookingConfirmedAt: new Date("2026-10-03T10:00:00Z"), cancelledAfterBookingAt: new Date("2026-10-04T10:00:00Z"), serviceStatus: "CANCELLED", bookingValue: 10000, value: 10000 });
  await lead({ status: "WON", salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED", marketingClass: "Won", qualifiedAt: at, forwardedAt: at, bookingConfirmedAt: new Date("2026-10-03T10:00:00Z"), deployedAt: new Date("2026-10-05T10:00:00Z"), paidAt: new Date("2026-10-06T10:00:00Z"), bookingValue: 20000, paidAmount: 20000, value: 20000 });
  await lead({ status: "LOST", salesStatus: "CLOSED_LOST", marketingClass: "Lost", lostReason: "NO_SUITABLE_PROFILE", lostArea: "OPERATIONS" });
  await lead({ status: "LOST", salesStatus: "CLOSED_LOST", marketingClass: "Lost", lostReasonMissing: true, lostArea: "UNKNOWN" });
  return { owner, workspace, base: `/api/workspaces/${workspace.id}` };
}

describe("status report in Lead ROI", () => {
  it("shows the funnel, net bookings, lost by area, and costs per genuine lead on the sales / operation statuses", async () => {
    const s = await setup("SALES_OPS");
    const res = await (await as(s.owner)).get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}`);
    expect(res.status).toBe(200);
    expect(res.body.leadsBasis).toBe("genuine");
    // 10 leads, 7 genuine: 1000 / 7
    expect(res.body.totals).toMatchObject({ leads: 10, genuine: 7, costPerLead: 142.86 });
    const r = res.body.statusReport;
    expect(r.funnel).toEqual({ leads: 10, genuine: 7, qualified: 4, forwarded: 3, booked: 2, netBooked: 1, cancelledAfterBooking: 1, deployed: 1, paid: 1 });
    expect(r.lost).toEqual({ total: 5, noReason: 1 });
    // Invalid and Duplicate are not counted as lost leads of ours
    expect(r.lostByArea).toEqual(expect.arrayContaining([{ area: "OPERATIONS", label: expect.any(String), count: 1 }, { area: "UNKNOWN", label: expect.any(String), count: 1 }]));
    expect(r.lostByArea.reduce((a: number, x: { count: number }) => a + x.count, 0)).toBe(2);
    expect(r.opsAlerts).toBe(1);
    expect(r.bookingValue).toBe(20000);
    expect(r.paidAmount).toBe(20000);
    expect(r.timeInStage.daysToBooking).toBeGreaterThan(0);
  });

  it("counts a part payment as paid, and a CRM feed's value as the booking amount", async () => {
    const s = await setup("SALES_OPS");
    const one = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id, salesStatus: "QUALIFIED_LEAD" } });
    await prisma.lead.update({ where: { id: one.id }, data: { status: "WON", bookingConfirmedAt: at, value: 15400, paymentStatus: "PARTIAL", paidAmount: 7700, refundedAmount: 2200, netCollections: 5500 } });
    const r = (await (await as(s.owner)).get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}`)).body.statusReport;
    expect(r.funnel).toMatchObject({ booked: 3, netBooked: 2, paid: 2 });
    expect(r.bookingValue).toBe(35400);
    expect(r.paidAmount).toBe(27700);
  });

  it("keeps cost per lead on every lead, and has no status report, outside the sales / operation statuses", async () => {
    const s = await setup("SIMPLE");
    const res = await (await as(s.owner)).get(`${s.base}/lead-roi?from=${DAY}&to=${DAY}`);
    expect(res.body.leadsBasis).toBe("all");
    expect(res.body.statusReport).toBeUndefined();
    expect(res.body.totals.costPerLead).toBe(100);
  });
});

describe("studio leads source", () => {
  const RANGE = { from: DAY, to: DAY };
  const run = (workspaceId: string, query: QuerySpec) => runStudioQuery(workspaceId, { query, range: RANGE }, { today: "2026-12-01" });
  const q = (over: Partial<QuerySpec>): QuerySpec => ({ source: "leads", dims: [], metrics: ["leads"], filters: [], compare: false, ...over });

  it("counts genuine leads, bookings, net bookings, deployments and payments, and groups by lost area and sales status", async () => {
    const s = await setup("SALES_OPS");
    const metrics = ["leads", "genuineLeads", "booked", "netBookings", "cancelledAfterBooking", "deployed", "paid", "lostWithoutReason", "opsAlerts", "bookingValue", "bookingRate"];
    const total = await run(s.workspace.id, q({ metrics }));
    const v = Object.fromEntries(metrics.map((m, i) => [m, total.rows[0]![i] as number]));
    expect(v).toMatchObject({ leads: 10, genuineLeads: 7, booked: 2, netBookings: 1, cancelledAfterBooking: 1, deployed: 1, paid: 1, lostWithoutReason: 1, opsAlerts: 1, bookingValue: 20000 });
    expect(v.bookingRate).toBeCloseTo(2 / 7, 5);

    const byArea = await run(s.workspace.id, q({ dims: [{ field: "lostArea" }], metrics: ["leads"] }));
    const areas = Object.fromEntries(byArea.rows.map((r) => [String(r[0]), Number(r[1])]));
    expect(areas["Operations"]).toBe(1);
    const bySales = await run(s.workspace.id, q({ dims: [{ field: "salesStatus" }], metrics: ["leads"] }));
    expect(bySales.rows.map((r) => String(r[0]))).toEqual(expect.arrayContaining(["Invalid Lead", "Closed Lost", "Qualified Lead"]));
  });

  it("lead_roi has genuine leads and cost per genuine lead", async () => {
    const s = await setup("SALES_OPS");
    const res = await run(s.workspace.id, q({ source: "lead_roi", metrics: ["spend", "genuineLeads", "costPerGenuineLead"] }));
    expect(res.rows[0]!.slice(0, 2)).toEqual([1000, 7]);
    expect(res.rows[0]![2] as number).toBeCloseTo(1000 / 7, 4);
  });
});
