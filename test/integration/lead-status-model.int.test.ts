import { backfillLeadStatusModel, changeLead, LeadChangeError } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "../helpers/db";
import { as } from "../helpers/api";
import { createConnection, createOrg, createUser } from "../helpers/factories";
import { DEFAULT_CONVERSION_MAPPINGS } from "@ashniva/shared";

/** Leads on the sales / operation status model: the finer statuses, lost reasons, milestones, the backfill. */
describe("lead status model", () => {
  beforeEach(async () => {
    await resetDb();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  async function setup() {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const { connection } = await createConnection(org.id, { workspaceId: workspace.id, mode: "DEMO" });
    const base = `/api/workspaces/${workspace.id}`;
    const make = (over: Record<string, unknown> = {}) =>
      prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, connectionId: connection.id, platform: "META", externalId: `x-${Math.random()}`, fields: {}, createdTime: new Date("2026-12-01T10:00:00Z"), name: "Asha", ...over } });
    return { owner, org, workspace, connection, base, make, api: await as(owner) };
  }

  it("forwarding keeps one lead; Booking Confirmed is Won and sends exactly one -WON event; Discontinued leaves it Won", async () => {
    const s = await setup();
    const lead = await s.make({ status: "CONTACTED", salesStatus: "CONTACTED" });
    const conv = `${s.base}/conversions`;
    expect((await s.api.put(`${conv}/destination`).send({ connectionId: s.connection.id, datasetId: "123456789012", mappings: DEFAULT_CONVERSION_MAPPINGS, privacyAccepted: true })).status).toBe(200);
    expect((await s.api.post(`${conv}/toggle`).send({ enabled: true })).status).toBe(200);

    let r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ salesStatus: "QUALIFIED_LEAD" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "QUALIFIED", salesStatus: "QUALIFIED_LEAD", marketingClass: "Qualified" });
    expect(r.body.qualifiedAt).toBeTruthy();

    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ salesStatus: "FORWARDED_TO_OPS" });
    expect(r.body).toMatchObject({ id: lead.id, status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "NEW_OPERATION_LEAD" });
    expect(r.body.forwardedAt).toBeTruthy();
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(1);

    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ opsStatus: "PROFILE_SHARED" });
    expect(r.body.status).toBe("QUALIFIED");
    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ opsStatus: "BOOKING_CONFIRMED" });
    expect(r.body).toMatchObject({ status: "WON", opsOutcome: "Won", marketingClass: "Won" });
    expect(r.body.bookingConfirmedAt).toBeTruthy();

    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ serviceStatus: "DISCONTINUED" });
    expect(r.body).toMatchObject({ status: "WON", serviceStatus: "DISCONTINUED" });
    // Qualified once and Won once, however many finer steps there were
    const sent = (await prisma.conversionEvent.findMany({ where: { leadId: lead.id, predicted: false } })).map((e) => e.eventId).sort();
    expect(sent).toEqual([`${lead.id}-QUALIFIED`, `${lead.id}-WON`]);
    const fields = (await prisma.leadStatusEvent.findMany({ where: { leadId: lead.id }, orderBy: { at: "asc" } })).map((e) => `${e.field}:${e.toValue}`);
    expect(fields).toEqual(expect.arrayContaining(["sales:QUALIFIED_LEAD", "stage:QUALIFIED", "sales:FORWARDED_TO_OPS", "ops:NEW_OPERATION_LEAD", "ops:PROFILE_SHARED", "ops:BOOKING_CONFIRMED", "stage:WON", "service:DISCONTINUED"]));

    const h = await s.api.get(`${s.base}/leads/${lead.id}/history`);
    expect(h.status).toBe(200);
    expect(h.body.events[0].field).toBe("service");
    expect(h.body.events.find((e: { field: string; to: string }) => e.field === "ops" && e.to === "BOOKING_CONFIRMED").by).toBeTruthy();
  });

  it("closing as lost needs a reason in the app (422), and the reason's area is stored", async () => {
    const s = await setup();
    const lead = await s.make({ status: "CONTACTED", salesStatus: "CONTACTED" });
    let r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ salesStatus: "CLOSED_LOST" });
    expect(r.status).toBe(422);
    expect(r.body.error?.code ?? r.body.code).toBe("lost_reason_required");
    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ salesStatus: "CLOSED_LOST", lostReason: "OTHER", lostRemarks: "no" });
    expect(r.status).toBe(422);
    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ salesStatus: "CLOSED_LOST", lostReason: "PRICE_TOO_HIGH" });
    expect(r.body).toMatchObject({ status: "LOST", lostReason: "PRICE_TOO_HIGH", lostArea: "PRICING", lostReasonMissing: false });
    // a SALES_OPS workspace also needs it for a plain legacy LOST
    await prisma.leadSettings.create({ data: { workspaceId: s.workspace.id, statusModel: "SALES_OPS" } });
    const other = await s.make({ status: "CONTACTED", salesStatus: "CONTACTED" });
    expect((await s.api.patch(`${s.base}/leads/${other.id}`).send({ status: "LOST" })).status).toBe(422);
  });

  it("a CRM close without a reason is accepted, flagged, and listed under Needs lost reason", async () => {
    const s = await setup();
    await prisma.leadSettings.create({ data: { workspaceId: s.workspace.id, statusModel: "SALES_OPS" } });
    const lead = await s.make({ status: "CONTACTED", salesStatus: "CONTACTED" });
    const { lead: saved } = await changeLead(lead, { status: "LOST" }, { orgId: s.org.id, via: "Carelix", kind: "CRM" });
    expect(saved).toMatchObject({ status: "LOST", salesStatus: "CLOSED_LOST", lostReasonMissing: true, lostArea: "UNKNOWN" });
    const list = await s.api.get(`${s.base}/leads?from=2026-11-01&to=2026-12-31&needsLostReason=true`);
    expect(list.body.leads.map((l: { id: string }) => l.id)).toEqual([lead.id]);
    expect(list.body).toMatchObject({ statusModel: "SALES_OPS", needsLostReason: 1 });
    // filling the reason in clears it
    const r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ lostReason: "CHOSE_COMPETITOR" });
    expect(r.body).toMatchObject({ lostReason: "CHOSE_COMPETITOR", lostArea: "SALES", lostReasonMissing: false });
    await expect(changeLead(saved, { salesStatus: "NOPE" as never }, { orgId: s.org.id })).rejects.toBeInstanceOf(LeadChangeError);
  });

  it("filters by sales status, operation status and the Profile Unavailable alert; an untouched new lead counts as New Lead", async () => {
    const s = await setup();
    await prisma.leadSettings.create({ data: { workspaceId: s.workspace.id, statusModel: "SALES_OPS" } });
    const fresh = await s.make();
    const nr = await s.make({ status: "CONTACTED", salesStatus: "NOT_REACHABLE", marketingClass: "Pending" });
    const alert = await s.make({ status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_UNAVAILABLE" });
    const q = `${s.base}/leads?from=2026-11-01&to=2026-12-31`;
    const ids = async (extra: string) => ((await s.api.get(`${q}&${extra}`)).body.leads as { id: string }[]).map((l) => l.id).sort();
    expect(await ids("salesStatus=NEW_LEAD")).toEqual([fresh.id]);
    expect(await ids("salesStatus=NOT_REACHABLE")).toEqual([nr.id]);
    expect(await ids("opsStatus=PROFILE_UNAVAILABLE")).toEqual([alert.id]);
    expect(await ids("opsAlert=true")).toEqual([alert.id]);
    const all = await s.api.get(q);
    expect(all.body.opsAlerts).toBe(1);
    expect(all.body.bySales).toEqual(expect.arrayContaining([{ salesStatus: "NOT_REACHABLE", count: 1 }]));
  });

  it("a Duplicate Lead sends no Lost event", async () => {
    const s = await setup();
    const lead = await s.make({ status: "CONTACTED", salesStatus: "CONTACTED" });
    const { lead: saved } = await changeLead(lead, { salesStatus: "DUPLICATE" }, { orgId: s.org.id, userId: s.owner.id });
    expect(saved).toMatchObject({ status: "LOST", marketingClass: "Duplicate" });
    expect(await prisma.conversionEvent.count({ where: { leadId: lead.id } })).toBe(0);
  });

  it("Spam sets quality SPAM by hand and clearing it restores VALID", async () => {
    const s = await setup();
    const lead = await s.make({ status: "NEW" });
    const { lead: spam } = await changeLead(lead, { salesStatus: "SPAM" }, { orgId: s.org.id, userId: s.owner.id });
    expect(spam).toMatchObject({ quality: "SPAM", qualityOverride: true, status: "LOST" });
    const { lead: back } = await changeLead(spam, { salesStatus: "CONTACTED" }, { orgId: s.org.id, userId: s.owner.id });
    expect(back).toMatchObject({ quality: "VALID", status: "CONTACTED" });
  });

  it("the backfill moves old leads onto the model, silently, and a second run changes nothing", async () => {
    const s = await setup();
    const t = new Date("2026-12-05T08:00:00Z");
    const [n, c, q, w, l, spam] = await Promise.all([
      s.make({ status: "NEW" }),
      s.make({ status: "CONTACTED" }),
      s.make({ status: "QUALIFIED", statusUpdatedAt: t }),
      s.make({ status: "WON", statusUpdatedAt: t }),
      s.make({ status: "LOST", statusUpdatedAt: t }),
      s.make({ status: "NEW", quality: "SPAM" }),
    ]);
    const jobsBefore = await prisma.conversionEvent.count();
    const dry = await backfillLeadStatusModel({ dryRun: true });
    expect(dry).toMatchObject({ total: 5, byStage: { NEW: 1, CONTACTED: 1, QUALIFIED: 1, WON: 1, LOST: 1 } });
    expect(await prisma.lead.count({ where: { salesStatus: { not: null } } })).toBe(0);

    const done = await backfillLeadStatusModel();
    expect(done.total).toBe(5);
    const get = (id: string) => prisma.lead.findUniqueOrThrow({ where: { id } });
    expect(await get(n.id)).toMatchObject({ salesStatus: "NEW_LEAD", marketingClass: "New", status: "NEW" });
    expect(await get(c.id)).toMatchObject({ salesStatus: "CONTACTED", status: "CONTACTED" });
    expect(await get(q.id)).toMatchObject({ salesStatus: "QUALIFIED_LEAD", status: "QUALIFIED", qualifiedAt: t });
    expect(await get(w.id)).toMatchObject({ salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED", status: "WON", bookingConfirmedAt: t, opsOutcome: "Won" });
    expect(await get(l.id)).toMatchObject({ salesStatus: "CLOSED_LOST", status: "LOST", lostArea: "UNKNOWN", lostReasonMissing: false, lostAt: t });
    expect((await get(spam.id)).salesStatus).toBeNull();
    // no ad conversion, no audit entry, history says BACKFILL
    expect(await prisma.conversionEvent.count()).toBe(jobsBefore);
    expect(await prisma.auditLog.count({ where: { entityId: { in: [n.id, c.id, q.id, w.id, l.id] } } })).toBe(0);
    expect((await prisma.leadStatusEvent.findMany({ where: { leadId: w.id } })).map((e) => `${e.actorKind}:${e.field}:${e.toValue}`).sort()).toEqual(["BACKFILL:ops:BOOKING_CONFIRMED", "BACKFILL:sales:FORWARDED_TO_OPS"]);

    const again = await backfillLeadStatusModel();
    expect(again.total).toBe(0);
    expect(await prisma.leadStatusEvent.count({ where: { leadId: w.id } })).toBe(2);
  });

  it("conversion levels: Deployed and Paid are reported but never sent; the booking value becomes the Won value; a cancellation after booking is kept, nothing is taken back", async () => {
    const s = await setup();
    const lead = await s.make({ status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED", qualifiedAt: new Date(), forwardedAt: new Date() });
    const conv = `${s.base}/conversions`;
    expect((await s.api.put(`${conv}/destination`).send({ connectionId: s.connection.id, datasetId: "123456789012", mappings: DEFAULT_CONVERSION_MAPPINGS, privacyAccepted: true })).status).toBe(200);
    expect((await s.api.post(`${conv}/toggle`).send({ enabled: true })).status).toBe(200);

    let r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ opsStatus: "BOOKING_CONFIRMED", bookingValue: 18000 });
    expect(r.body).toMatchObject({ status: "WON" });
    expect(Number(r.body.value)).toBe(18000);
    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ serviceStatus: "ONGOING" });
    expect(r.body.deployedAt).toBeTruthy();
    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ paymentStatus: "PAID", paidAmount: 18000 });
    expect(r.body.paidAt).toBeTruthy();
    r = await s.api.patch(`${s.base}/leads/${lead.id}`).send({ serviceStatus: "CANCELLED" });
    expect(r.body.status).toBe("WON");

    const rows = await prisma.conversionEvent.findMany({ where: { leadId: lead.id } });
    expect(rows.map((e) => e.eventId).sort()).toEqual([`${lead.id}-WON`]);
    expect(Number((rows.find((e) => e.eventId.endsWith("-WON"))!.payload as { custom_data: { value?: number } }).custom_data.value ?? 0)).toBe(18000);
    const { conversionLevelsReached } = await import("@ashniva/shared");
    const now = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(conversionLevelsReached(now).map((l) => l.key)).toEqual(["QUALIFIED", "WON", "DEPLOYED", "PAID"]);
  });

  it("a lead from the Carelix feed has no phone, email or click id: no ad conversion is made for it, and nothing is queued as a failure", async () => {
    const s = await setup();
    const lead = await s.make({ platform: null, connectionId: null, externalId: "crm:src:7", crmId: "7", status: "QUALIFIED", salesStatus: "QUALIFIED_LEAD", qualifiedAt: new Date() });
    const conv = `${s.base}/conversions`;
    await s.api.put(`${conv}/destination`).send({ connectionId: s.connection.id, datasetId: "123456789012", mappings: DEFAULT_CONVERSION_MAPPINGS, privacyAccepted: true });
    await s.api.post(`${conv}/toggle`).send({ enabled: true });
    await s.api.patch(`${s.base}/leads/${lead.id}`).send({ opsStatus: "BOOKING_CONFIRMED" });
    expect(await prisma.conversionEvent.count({ where: { leadId: lead.id } })).toBe(0);
  });
});
