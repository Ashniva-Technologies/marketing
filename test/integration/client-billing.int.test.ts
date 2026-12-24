/**
 * Client billing (the agency invoicing its clients): permissions, the agency's encrypted payment
 * details, monthly drafts from fees (retainer pro-rated, % of synced spend, per qualified lead, one-time),
 * GST split and gap-free numbers per financial year, payments, credit notes, void, PDFs, the worker's
 * drafts and reminders, the client portal, and profit per client.
 */
import { randomToken, runBillingTick } from "@ashniva/core";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPortalHost } from "../../apps/api/src/lib/portal-host";
import { app, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { PASSWORD, addMember, createConnection, createOrg, createUser, createWorkspace } from "../helpers/factories";

let mails: string[] = [];
beforeEach(async () => {
  // The invoices below use fixed dates in late 2026, and an invoice turns overdue once today passes its due date.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T06:00:00Z") });
  await resetDb();
  forgetPortalHost();
  mails = [];
  // No SMTP in tests: the mailer logs what it would send, which is what we check.
  vi.spyOn(console, "info").mockImplementation((msg: unknown) => void mails.push(String(msg)));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// Valid GSTINs (check character computed): Maharashtra (27) and Karnataka (29).
const AGENCY_GSTIN = "27AAPFU0939F1ZV";
const CLIENT_GSTIN_KA = "29AAGCB7383J1Z4";

const AGENCY = {
  legalName: "Peach Media LLP",
  gstin: AGENCY_GSTIN,
  addressLine1: "4th floor, Baner Road",
  city: "Pune",
  postalCode: "411045",
  stateCode: "27",
  email: "accounts@peach.test",
  upiId: "peachmedia@okhdfc",
  bank: { accountName: "Peach Media LLP", accountNumber: "50200012345678", ifsc: "HDFC0001234", bankName: "HDFC Bank", branch: "Baner" },
  terms: "Payment within 15 days.",
};

const CLIENT = {
  legalName: "Urban Threads Pvt Ltd",
  gstin: null,
  addressLine1: "12 MG Road",
  city: "Mumbai",
  stateCode: "27",
  taxMode: "GST",
  paymentTermsDays: 15,
  billingEmails: ["finance@urban.test"],
};

async function setup() {
  const owner = await createUser({ name: "Owner One" });
  const { org, workspace } = await createOrg(owner);
  const api = await as(owner);
  expect((await api.put(`/api/orgs/${org.id}/client-billing/agency`).send(AGENCY)).status).toBe(200);
  expect((await api.put(`/api/workspaces/${workspace.id}/billing/profile`).send(CLIENT)).status).toBe(200);
  return { owner, org, workspace, api };
}

async function spend(workspaceId: string, orgId: string, byDay: Record<string, number>) {
  const { adAccount } = await createConnection(orgId, { workspaceId });
  const c = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: `c-${randomToken(4)}`, name: "Diwali", status: "ACTIVE" } });
  for (const [d, amount] of Object.entries(byDay)) {
    await prisma.metricDaily.create({ data: { date: new Date(`${d}T00:00:00Z`), level: "CAMPAIGN", entityId: c.id, adAccountId: adAccount.id, campaignId: c.id, platform: "META", spend: amount } });
  }
}

async function lead(orgId: string, workspaceId: string, createdTime: string, status: "QUALIFIED" | "WON" | "NEW", quality: "VALID" | "SPAM" = "VALID") {
  await prisma.lead.create({ data: { orgId, workspaceId, externalId: `crm:${randomToken(6)}`, fields: {}, createdTime: new Date(createdTime), status, quality } });
}

const fees = (api: Awaited<ReturnType<typeof as>>, wsId: string) => (body: Record<string, unknown>) => api.post(`/api/workspaces/${wsId}/billing/fees`).send(body);

describe("permissions", () => {
  it("only owners and admins see billing; managers log their own hours without costs; clients get nothing", async () => {
    const { org, workspace, api } = await setup();
    const manager = await createUser({ name: "Manny" });
    const client = await createUser();
    await addMember(org.id, manager, "MANAGER", [workspace.id]);
    await addMember(org.id, client, "CLIENT", [workspace.id]);
    const m = await as(manager);
    const c = await as(client);
    expect((await m.get(`/api/workspaces/${workspace.id}/billing`)).status).toBe(403);
    expect((await m.get(`/api/orgs/${org.id}/client-billing/agency`)).status).toBe(403);
    expect((await c.get(`/api/workspaces/${workspace.id}/billing`)).status).toBe(403);
    expect((await c.post(`/api/workspaces/${workspace.id}/billing/time-entries`).send({ date: "2026-11-03", hours: 2 })).status).toBe(403);

    await api.put(`/api/orgs/${org.id}/client-billing/cost-rates`).send({ rates: [{ userId: manager.id, hourlyCost: 800 }] });
    const t = await m.post(`/api/workspaces/${workspace.id}/billing/time-entries`).send({ date: "2026-11-03", hours: 2.5, userId: "someone-else" });
    expect(t.status).toBe(201);
    expect(t.body).toMatchObject({ userName: "Manny", hours: 2.5, cost: null });
    expect((await m.get(`/api/workspaces/${workspace.id}/billing/time-entries?from=2026-11&to=2026-11`)).body[0].cost).toBeNull();
    // The owner sees what it cost (rate fixed when logged).
    await api.put(`/api/orgs/${org.id}/client-billing/cost-rates`).send({ rates: [{ userId: manager.id, hourlyCost: 2000 }] });
    expect((await api.get(`/api/workspaces/${workspace.id}/billing/time-entries?from=2026-11&to=2026-11`)).body[0].cost).toBe(2000);
  });
});

describe("agency details", () => {
  it("checks the GSTIN, keeps bank details encrypted and masked, and never writes them to the audit log", async () => {
    const owner = await createUser();
    const { org } = await createOrg(owner);
    const api = await as(owner);
    const bad = await api.put(`/api/orgs/${org.id}/client-billing/agency`).send({ ...AGENCY, gstin: "27AAPFU0939F1ZW" });
    expect(bad.status).toBe(422);
    expect(bad.body.error.details.gstin[0]).toMatch(/last character/);
    const ok = await api.put(`/api/orgs/${org.id}/client-billing/agency`).send(AGENCY);
    expect(ok.status).toBe(200);
    expect(ok.body.bank).toMatchObject({ accountNumberMasked: "•••• 5678", ifsc: "HDFC0001234" });
    expect(JSON.stringify(ok.body)).not.toContain("50200012345678");
    const row = await prisma.agencyBillingProfile.findUniqueOrThrow({ where: { orgId: org.id } });
    expect(row.payToEnc).toMatch(/^v1\./);
    expect(row.payToEnc).not.toContain("5020001");
    // Saving again without bank details keeps them.
    const again = await api.put(`/api/orgs/${org.id}/client-billing/agency`).send({ ...AGENCY, bank: undefined, upiId: undefined, city: "Mumbai" });
    expect(again.body.bank.accountNumberMasked).toBe("•••• 5678");
    expect(again.body.upiId).toBe("peachmedia@okhdfc");
    const logs = await prisma.auditLog.findMany({ where: { orgId: org.id, entityType: "agency_billing" } });
    expect(logs).toHaveLength(2);
    expect(JSON.stringify(logs)).not.toContain("50200012345678");
  });
});

describe("invoices", () => {
  it("drafts a month from fees, issues it with CGST+SGST and a numbered series, takes payments and becomes paid", async () => {
    const { org, workspace, api } = await setup();
    const add = fees(api, workspace.id);
    expect((await add({ kind: "RETAINER", label: "Monthly retainer", amount: 30000, startDate: "2026-11-16" })).status).toBe(201);
    expect((await add({ kind: "SPEND_PERCENT", label: "Management fee", percent: 10, minAmount: 5000 })).status).toBe(201);
    expect((await add({ kind: "PERFORMANCE", label: "Qualified leads", amount: 500, unit: "QUALIFIED_LEAD" })).status).toBe(201);
    expect((await add({ kind: "ONE_TIME", label: "Account setup", amount: 15000, startDate: "2026-11-02" })).status).toBe(201);
    expect((await add({ kind: "PASS_THROUGH", label: "Ad spend (paid on your behalf)" })).status).toBe(201);
    await spend(workspace.id, org.id, { "2026-11-05": 40000, "2026-11-25": 60000, "2026-12-01": 99999 });
    await lead(org.id, workspace.id, "2026-11-10T10:00:00+05:30", "QUALIFIED");
    await lead(org.id, workspace.id, "2026-11-12T10:00:00+05:30", "WON");
    await lead(org.id, workspace.id, "2026-11-12T11:00:00+05:30", "QUALIFIED", "SPAM");
    await lead(org.id, workspace.id, "2026-11-13T11:00:00+05:30", "NEW");

    const draft = await api.post(`/api/workspaces/${workspace.id}/billing/invoices`).send({ month: "2026-11" });
    expect(draft.status).toBe(201);
    const d = draft.body;
    expect(d.status).toBe("DRAFT");
    expect(d.number).toBeNull();
    const byKind = Object.fromEntries(d.lines.map((l: { kind: string }) => [l.kind, l]));
    expect(byKind.RETAINER).toMatchObject({ unitPrice: 15000, note: "Pro-rated: 15 of 30 days" });
    expect(byKind.SPEND_PERCENT.unitPrice).toBe(10000);
    expect(byKind.PERFORMANCE).toMatchObject({ quantity: 2, unitPrice: 500, amount: 1000 });
    expect(byKind.ONE_TIME.amount).toBe(15000);
    expect(byKind.PASS_THROUGH).toMatchObject({ amount: 100000, taxable: false });
    // 41,000 of fees at 18% intra-state = 3,690 + 3,690; spend passed through without GST.
    expect(d).toMatchObject({ supplyType: "INTRA", placeOfSupply: "27", taxableValue: 41000, cgst: 3690, sgst: 3690, igst: 0, total: 148380, feeRevenue: 41000 });
    expect(d.amountInWords).toBe("Rupees One Lakh Forty Eight Thousand Three Hundred Eighty Only");

    // The agency edits a line before issuing.
    const lines = d.lines.map((l: Record<string, unknown>) => (l.kind === "PERFORMANCE" ? { ...l, quantity: 3 } : l));
    const edited = await api.patch(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}`).send({ lines });
    expect(edited.body.taxableValue).toBe(41500);

    const pdfDraft = await api.get(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}/pdf`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdfDraft.headers["content-type"]).toBe("application/pdf");
    expect((pdfDraft.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");

    const issued = await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}/issue`).send({ issueDate: "2026-12-02", sendEmail: true });
    expect(issued.status).toBe(200);
    expect(issued.body).toMatchObject({ number: "INV/26-27/0001", status: "ISSUED", issueDate: "2026-12-02", dueDate: "2026-12-17", emailError: null });
    expect(issued.body.upiLink).toContain("pa=peachmedia%40okhdfc");
    expect(issued.body.shareText).toContain("INV/26-27/0001");
    expect(mails.some((m) => m.includes("finance@urban.test") && m.includes("invoice-INV-26-27-0001.pdf"))).toBe(true);
    // Issued invoices are locked.
    expect((await api.patch(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}`).send({ lines })).status).toBe(409);
    expect((await api.delete(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}`)).status).toBe(409);

    // The one-time item is not billed again; the next invoice takes the next number.
    const dec = await api.post(`/api/workspaces/${workspace.id}/billing/invoices`).send({ month: "2026-12" });
    expect(dec.body.lines.some((l: { kind: string }) => l.kind === "ONE_TIME")).toBe(false);
    const dec2 = await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${dec.body.id}/issue`).send({ issueDate: "2027-01-02" });
    expect(dec2.body.number).toBe("INV/26-27/0002");

    const total = issued.body.total;
    const pay = (body: Record<string, unknown>) => api.post(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}/payments`).send(body);
    const part = await pay({ amount: 50000, paidOn: "2026-12-10", mode: "UPI", reference: "UTR123" });
    expect(part.status).toBe(201);
    expect(part.body).toMatchObject({ status: "PARTLY_PAID", settled: 50000 });
    expect((await pay({ amount: total, paidOn: "2026-12-11", mode: "UPI" })).status).toBe(400);
    // The rest, with 2% TDS deducted by the client on the fees.
    const paid = await pay({ amount: total - 50000 - 830, tdsAmount: 830, paidOn: "2026-12-12", mode: "BANK_TRANSFER" });
    expect(paid.body).toMatchObject({ status: "PAID", balance: 0 });
    expect((await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}/void`).send({ reason: "Wrong client" })).status).toBe(409);

    const audit = await prisma.auditLog.findMany({ where: { orgId: org.id, entityType: "invoice" }, select: { action: true } });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["invoice.draft_created", "invoice.draft_updated", "invoice.issued", "invoice.emailed", "invoice.payment_recorded"]));
  });

  it("charges IGST across states, gives credit notes their own series, and voids an unpaid invoice", async () => {
    const { workspace, api } = await setup();
    await api.put(`/api/workspaces/${workspace.id}/billing/profile`).send({ ...CLIENT, gstin: CLIENT_GSTIN_KA, stateCode: "29", city: "Bengaluru" });
    await fees(api, workspace.id)({ kind: "RETAINER", label: "Retainer", amount: 50000 });
    const d = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices`).send({ month: "2026-11" })).body;
    expect(d).toMatchObject({ supplyType: "INTER", placeOfSupply: "29", igst: 9000, cgst: 0, total: 59000 });
    const inv = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}/issue`).send({ issueDate: "2026-12-01" })).body;

    const cn = await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${inv.id}/credit-notes`).send({ reason: "Paused for a week", lines: [{ description: "Retainer credit", quantity: 1, unitPrice: 10000, sacCode: "998361" }] });
    expect(cn.status).toBe(201);
    expect(cn.body).toMatchObject({ kind: "CREDIT_NOTE", number: "CN/26-27/0001", igst: 1800, total: 11800, originalInvoiceId: inv.id });
    const after = (await api.get(`/api/workspaces/${workspace.id}/billing/invoices/${inv.id}`)).body;
    expect(after).toMatchObject({ credited: 11800, balance: 47200 });
    const tooBig = await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${inv.id}/credit-notes`).send({ reason: "Too much", lines: [{ description: "x", quantity: 1, unitPrice: 50000 }] });
    expect(tooBig.status).toBe(400);
    // An invoice with a credit note can't be voided; one without can.
    expect((await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${inv.id}/void`).send({ reason: "Mistake" })).status).toBe(409);
    const d2 = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices`).send({ month: "2026-12" })).body;
    const i2 = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${d2.id}/issue`).send({ issueDate: "2027-04-02" })).body;
    expect(i2.number).toBe("INV/27-28/0001"); // A new financial year starts again at 1.
    const v = await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${i2.id}/void`).send({ reason: "Duplicate" });
    expect(v.body).toMatchObject({ status: "VOID", balance: 0, voidReason: "Duplicate" });
  });

  it("issues exports under LUT without GST and refuses to issue before the agency is set up", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const api = await as(owner);
    await api.put(`/api/workspaces/${workspace.id}/billing/profile`).send({ ...CLIENT, taxMode: "EXPORT_LUT", country: "United Arab Emirates", currency: "USD" });
    await fees(api, workspace.id)({ kind: "RETAINER", label: "Retainer", amount: 2000 });
    const d = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices`).send({ month: "2026-11" })).body;
    const blocked = await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}/issue`).send({});
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe("AGENCY_BILLING_INCOMPLETE");
    await api.put(`/api/orgs/${org.id}/client-billing/agency`).send({ ...AGENCY, lutNumber: "AD270326012345X" });
    const ok = await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}/issue`).send({ issueDate: "2026-12-01" });
    expect(ok.body).toMatchObject({ supplyType: "EXPORT", placeOfSupply: "96", igst: 0, cgst: 0, total: 2000, currency: "USD" });
    expect(ok.body.amountInWords).toBe("US Dollars Two Thousand Only");
    expect(ok.body.upiLink).toBeNull();
  });
});

describe("worker", () => {
  it("drafts last month once on the draft day, marks overdue, and sends each reminder once until paid", async () => {
    const { org, workspace, api } = await setup();
    await fees(api, workspace.id)({ kind: "RETAINER", label: "Retainer", amount: 20000 });
    expect((await runBillingTick(new Date("2026-12-01T06:00:00Z"))).drafted).toBe(0); // before the 2nd
    const run = await runBillingTick(new Date("2026-12-02T06:00:00Z"));
    expect(run.drafted).toBe(1);
    expect((await runBillingTick(new Date("2026-12-02T07:00:00Z"))).drafted).toBe(0);
    const draft = await prisma.invoice.findFirstOrThrow({ where: { workspaceId: workspace.id } });
    expect(draft).toMatchObject({ periodKey: "2026-11", autoGenerated: true, status: "DRAFT" });
    expect(await prisma.notification.count({ where: { orgId: org.id, type: "billing.draft_ready" } })).toBeGreaterThan(0);

    await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${draft.id}/issue`).send({ issueDate: "2026-12-02" });
    // Due 2026-12-17. Three days before: the first reminder.
    mails = [];
    expect((await runBillingTick(new Date("2026-12-14T06:00:00Z"))).reminders).toBe(1);
    expect(mails.some((m) => m.includes("Reminder: invoice INV/26-27/0001"))).toBe(true);
    expect((await runBillingTick(new Date("2026-12-14T08:00:00Z"))).reminders).toBe(0);
    // Late: overdue, and the 3-days-late reminder.
    const late = await runBillingTick(new Date("2026-12-20T06:00:00Z"));
    expect(late).toMatchObject({ statusChanged: 1, reminders: 1 });
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("OVERDUE");
    await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${draft.id}/payments`).send({ amount: 23600, paidOn: "2026-12-21", mode: "UPI" });
    expect((await runBillingTick(new Date("2026-12-24T06:00:00Z"))).reminders).toBe(0);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("PAID");
  });
});

describe("client portal", () => {
  it("shows issued invoices (never drafts) and their PDFs to the client, with the agency's payment details", async () => {
    const { org, workspace, api } = await setup();
    const host = "reports.peach.test";
    const client = await createUser({ name: "Client Person" });
    await addMember(org.id, client, "CLIENT", [workspace.id]);
    await prisma.clientPortal.create({ data: { orgId: org.id, enabled: true } });
    await prisma.portalWorkspace.create({ data: { workspaceId: workspace.id, orgId: org.id, enabled: true, widgets: ["spend"] } });
    await prisma.portalDomain.create({ data: { orgId: org.id, hostname: host, verificationToken: randomToken(12), verifiedAt: new Date() } });
    await fees(api, workspace.id)({ kind: "RETAINER", label: "Retainer", amount: 10000 });
    const issued = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices`).send({ month: "2026-10" })).body;
    await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${issued.id}/issue`).send({ issueDate: "2026-11-02" });
    const draft = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices`).send({ month: "2026-11" })).body;

    const server = await app();
    const login = await request(server).post("/api/portal/auth/login").set("X-Forwarded-Host", host).send({ email: client.email, password: PASSWORD });
    expect(login.status).toBe(204);
    const cookie = (login.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
    const get = (url: string) => request(server).get(url).set("X-Forwarded-Host", host).set("Cookie", cookie);
    const list = await get(`/api/portal/w/${workspace.id}/invoices`);
    expect(list.status).toBe(200);
    expect(list.body.enabled).toBe(true);
    expect(list.body.invoices.map((i: { id: string }) => i.id)).toEqual([issued.id]);
    expect(list.body.payTo).toMatchObject({ upiId: "peachmedia@okhdfc", bank: { accountNumber: "50200012345678" } });
    expect((await get(`/api/portal/w/${workspace.id}/invoices/${issued.id}/pdf`)).headers["content-type"]).toBe("application/pdf");
    expect((await get(`/api/portal/w/${workspace.id}/invoices/${draft.id}/pdf`)).status).toBe(404);

    // The agency turns invoices off for the portal.
    await api.put(`/api/workspaces/${workspace.id}/billing/profile`).send({ ...CLIENT, showInPortal: false });
    expect((await get(`/api/portal/w/${workspace.id}/invoices`)).body).toMatchObject({ enabled: false, invoices: [] });
    // And another workspace's invoices are never reachable.
    const other = await createWorkspace(org.id);
    expect((await get(`/api/portal/w/${other.id}/invoices`)).status).toBe(404);
  });
});

describe("profit per client", () => {
  it("adds up fees invoiced and collected against team time and other costs, per client and across clients", async () => {
    const { org, workspace, owner, api } = await setup();
    const second = await createWorkspace(org.id, { name: "Second client" });
    await api.put(`/api/orgs/${org.id}/client-billing/cost-rates`).send({ rates: [{ userId: owner.id, hourlyCost: 1000 }] });
    await fees(api, workspace.id)({ kind: "RETAINER", label: "Retainer", amount: 40000 });
    await fees(api, workspace.id)({ kind: "PASS_THROUGH", label: "Ad spend" });
    await spend(workspace.id, org.id, { "2026-11-10": 70000 });
    const d = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices`).send({ month: "2026-11" })).body;
    const inv = (await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${d.id}/issue`).send({ issueDate: "2026-12-01" })).body;
    // Paid half: 40,000 of 1,17,200 is fees, so the fee share of the payment counts as collected.
    await api.post(`/api/workspaces/${workspace.id}/billing/invoices/${inv.id}/payments`).send({ amount: inv.total / 2, paidOn: "2026-12-05", mode: "UPI" });
    await api.post(`/api/workspaces/${workspace.id}/billing/time-entries`).send({ date: "2026-11-05", hours: 10 });
    await api.post(`/api/workspaces/${workspace.id}/billing/costs`).send({ category: "TOOL", description: "Reporting tool", amount: 2000, month: "2026-10", recurring: true });
    await api.post(`/api/workspaces/${second.id}/billing/time-entries`).send({ date: "2026-11-05", hours: 3 });

    const p = await api.get(`/api/workspaces/${workspace.id}/billing/profit?from=2026-11&to=2026-12`);
    expect(p.status).toBe(200);
    const [nov, dec] = p.body.months;
    expect(nov).toMatchObject({ month: "2026-11", invoiced: 40000, teamCost: 10000, hours: 10, otherCost: 2000, margin: 28000, marginPct: 0.7 });
    expect(dec).toMatchObject({ month: "2026-12", invoiced: 0, collected: 20000, otherCost: 2000, margin: -2000 });

    const all = await api.get(`/api/orgs/${org.id}/client-billing/profitability?from=2026-11&to=2026-12`);
    expect(all.status).toBe(200);
    expect(all.body.rows.map((r: { name: string }) => r.name)).toEqual([workspace.name, "Second client"]);
    expect(all.body.rows[0]).toMatchObject({ outstanding: inv.total / 2 });
    expect(all.body.rows[1].totals).toMatchObject({ teamCost: 3000, margin: -3000 });
    expect(all.body.totals.margin).toBe(26000 - 3000);
  });
});
