/**
 * Client billing for one workspace (the agency billing this client): billing details, fees, invoices,
 * payments, credit notes, time and costs, and profit. Mounted under /api/workspaces/:workspaceId after
 * loadWorkspace. Everything needs "client_billing:manage" (owner, admin), except logging one's own time,
 * which anyone who works on campaigns may do (hours only; costs stay hidden).
 *
 * We never move money: payments are recorded by hand, and invoices show the agency's own UPI/bank details.
 */
import {
  BillingError,
  agencyProblems,
  audit,
  clientDTO,
  clientProfit,
  createCreditNote,
  createDraftInvoice,
  emailInvoice,
  feeDTO,
  invoiceDTO,
  invoiceListItem,
  invoicePdf,
  issueInvoice,
  loadInvoice,
  refreshInvoiceStatus,
  regenerateDraft,
  suggestedClientProfile,
  updateDraft,
  voidInvoice,
} from "@ashniva/core";
import { num, prisma, type Prisma } from "@ashniva/db";
import {
  can,
  clientBillingSchema,
  clientCostSchema,
  clientFeeSchema,
  creditNoteSchema,
  financialYear,
  invoiceCreateSchema,
  invoiceIssueSchema,
  invoiceUpdateSchema,
  invoiceVoidSchema,
  monthRange,
  paymentSchema,
  round2,
  timeEntrySchema,
  type BillingOverviewDTO,
  type ClientCostDTO,
  type ClientProfitDTO,
  type CostCategory,
  type TimeEntryDTO,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { HttpError, badRequest, forbidden, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const clientBillingRouter = Router({ mergeParams: true });

const manage = requirePermission("client_billing:manage");

/** Core billing errors as API errors. */
export async function billingCall<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof BillingError) throw new HttpError(err.status, err.code, err.message);
    throw err;
  }
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);

const log = (req: Request, action: string, entityType: string, entityId: string | null, entityName: string | null, changes?: Record<string, { from: unknown; to: unknown }>) =>
  audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action, entityType, entityId, entityName, changes, ip: req.ip });

async function findInvoice(req: Request) {
  const inv = await loadInvoice({ id: String(req.params.invoiceId), workspaceId: req.workspace!.id });
  if (!inv) throw notFound("Invoice");
  return inv;
}

// ───────── Overview, client details, fees ─────────

clientBillingRouter.get("/billing", manage, async (req, res) => {
  const ws = req.workspace!;
  const [profile, agency, invoices] = await Promise.all([
    prisma.clientBillingProfile.findUnique({ where: { workspaceId: ws.id }, include: { fees: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } } }),
    prisma.agencyBillingProfile.findUnique({ where: { orgId: ws.orgId } }),
    prisma.invoice.findMany({ where: { workspaceId: ws.id }, orderBy: [{ createdAt: "desc" }], take: 500 }),
  ]);
  const items = invoices.map(invoiceListItem);
  const fy = financialYear(new Date().toISOString().slice(0, 10));
  const paidThisFy = await prisma.invoicePayment.aggregate({ where: { invoice: { workspaceId: ws.id }, paidOn: { gte: asDate(`${fy.slice(0, 4)}-04-01`) } }, _sum: { amount: true, tdsAmount: true } });
  const body: BillingOverviewDTO = {
    agencyReady: agencyProblems(agency, profile?.taxMode).length === 0,
    agencyProblems: agencyProblems(agency, profile?.taxMode),
    profile: clientDTO(profile) ?? (await suggestedClientProfile(ws.id)),
    fees: profile?.fees.map(feeDTO) ?? [],
    invoices: items,
    totals: {
      outstanding: round2(items.reduce((s, i) => s + i.balance, 0)),
      overdue: round2(items.filter((i) => i.status === "OVERDUE").reduce((s, i) => s + i.balance, 0)),
      paidThisFy: round2(num(paidThisFy._sum.amount) + num(paidThisFy._sum.tdsAmount)),
      currency: profile?.currency ?? ws.currency,
    },
  };
  res.json(body);
});

clientBillingRouter.put("/billing/profile", manage, async (req, res) => {
  const input = parse(clientBillingSchema, req.body);
  const ws = req.workspace!;
  const before = await prisma.clientBillingProfile.findUnique({ where: { workspaceId: ws.id } });
  const data = { ...input, placeOfSupply: input.placeOfSupply ?? null };
  const after = await prisma.clientBillingProfile.upsert({ where: { workspaceId: ws.id }, create: { ...data, workspaceId: ws.id, orgId: ws.orgId }, update: data });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(data) as (keyof typeof data)[]) {
    const a = before?.[k] ?? null;
    const b = after[k] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) changes[k] = { from: a, to: b };
  }
  if (Object.keys(changes).length) await log(req, before ? "client_billing.profile_updated" : "client_billing.profile_created", "client_billing", ws.id, after.legalName, changes);
  res.json(clientDTO(after));
});

const feeData = (v: z.output<typeof clientFeeSchema>) => ({
  kind: v.kind,
  label: v.label,
  amount: v.amount,
  percent: v.percent,
  minAmount: v.minAmount,
  maxAmount: v.maxAmount,
  unit: v.unit,
  startDate: v.startDate ? asDate(v.startDate) : null,
  endDate: v.endDate ? asDate(v.endDate) : null,
  prorate: v.prorate,
  taxable: v.taxable,
  sacCode: v.sacCode ?? null,
  active: v.active,
});

clientBillingRouter.post("/billing/fees", manage, async (req, res) => {
  const input = parse(clientFeeSchema, req.body);
  const ws = req.workspace!;
  const profile = await prisma.clientBillingProfile.findUnique({ where: { workspaceId: ws.id }, include: { _count: { select: { fees: true } } } });
  if (!profile) throw badRequest("Save the client's billing details first.");
  if (profile._count.fees >= 30) throw badRequest("A client can have up to 30 fees.");
  const fee = await prisma.clientFee.create({ data: { ...feeData(input), workspaceId: ws.id, position: profile._count.fees } });
  await log(req, "client_billing.fee_added", "client_fee", fee.id, fee.label, { fee: { from: null, to: feeDTO(fee) } });
  res.status(201).json(feeDTO(fee));
});

clientBillingRouter.put("/billing/fees/:feeId", manage, async (req, res) => {
  const input = parse(clientFeeSchema, req.body);
  const fee = await prisma.clientFee.findFirst({ where: { id: String(req.params.feeId), workspaceId: req.workspace!.id } });
  if (!fee) throw notFound("Fee");
  const after = await prisma.clientFee.update({ where: { id: fee.id }, data: feeData(input) });
  await log(req, "client_billing.fee_updated", "client_fee", fee.id, after.label, { fee: { from: feeDTO(fee), to: feeDTO(after) } });
  res.json(feeDTO(after));
});

clientBillingRouter.delete("/billing/fees/:feeId", manage, async (req, res) => {
  const fee = await prisma.clientFee.findFirst({ where: { id: String(req.params.feeId), workspaceId: req.workspace!.id } });
  if (!fee) throw notFound("Fee");
  await prisma.clientFee.delete({ where: { id: fee.id } });
  await log(req, "client_billing.fee_removed", "client_fee", fee.id, fee.label, { fee: { from: feeDTO(fee), to: null } });
  res.status(204).end();
});

// ───────── Invoices ─────────

clientBillingRouter.post("/billing/invoices", manage, async (req, res) => {
  const input = parse(invoiceCreateSchema, req.body ?? {});
  const inv = await billingCall(createDraftInvoice({ workspaceId: req.workspace!.id, month: input.month ?? null, userId: req.userId ?? null }));
  await log(req, "invoice.draft_created", "invoice", inv.id, input.month ? `Draft for ${input.month}` : "Blank draft");
  res.status(201).json(await invoiceDTO((await loadInvoice({ id: inv.id }))!));
});

clientBillingRouter.get("/billing/invoices/:invoiceId", manage, async (req, res) => {
  res.json(await invoiceDTO(await findInvoice(req)));
});

clientBillingRouter.patch("/billing/invoices/:invoiceId", manage, async (req, res) => {
  const input = parse(invoiceUpdateSchema, req.body);
  const before = await findInvoice(req);
  await billingCall(updateDraft(before.id, { ...input, lines: input.lines?.map((l) => ({ ...l, note: l.note ?? null })) }));
  const after = (await loadInvoice({ id: before.id }))!;
  await log(req, before.status === "DRAFT" ? "invoice.draft_updated" : "invoice.reminders_changed", "invoice", before.id, before.number, {
    total: { from: num(before.total), to: num(after.total) },
    ...(input.remindersPaused !== undefined ? { remindersPaused: { from: before.remindersPaused, to: after.remindersPaused } } : {}),
  });
  res.json(await invoiceDTO(after));
});

clientBillingRouter.post("/billing/invoices/:invoiceId/regenerate", manage, async (req, res) => {
  const inv = await findInvoice(req);
  await billingCall(regenerateDraft(inv.id));
  const after = (await loadInvoice({ id: inv.id }))!;
  await log(req, "invoice.draft_rebuilt", "invoice", inv.id, null, { total: { from: num(inv.total), to: num(after.total) } });
  res.json(await invoiceDTO(after));
});

clientBillingRouter.delete("/billing/invoices/:invoiceId", manage, async (req, res) => {
  const inv = await findInvoice(req);
  if (inv.status !== "DRAFT") throw new HttpError(409, "INVOICE_LOCKED", "Issued invoices can't be deleted. Void it or issue a credit note.");
  await prisma.invoice.delete({ where: { id: inv.id } });
  await log(req, "invoice.draft_deleted", "invoice", inv.id, null, { total: { from: num(inv.total), to: null } });
  res.status(204).end();
});

clientBillingRouter.post("/billing/invoices/:invoiceId/issue", manage, async (req, res) => {
  const input = parse(invoiceIssueSchema, req.body ?? {});
  const inv = await findInvoice(req);
  const issued = await billingCall(issueInvoice(inv.id, { userId: req.userId ?? null, issueDate: input.issueDate }));
  await log(req, "invoice.issued", "invoice", issued.id, issued.number, { status: { from: "DRAFT", to: "ISSUED" }, total: { from: null, to: num(issued.total) } });
  let emailError: string | null = null;
  if (input.sendEmail) {
    try {
      const { sentTo } = await billingCall(emailInvoice(issued.id, "invoice"));
      await log(req, "invoice.emailed", "invoice", issued.id, issued.number, { to: { from: null, to: sentTo } });
    } catch (err) {
      emailError = err instanceof Error ? err.message : "The email couldn't be sent.";
    }
  }
  res.json({ ...(await invoiceDTO((await loadInvoice({ id: issued.id }))!)), emailError });
});

clientBillingRouter.post("/billing/invoices/:invoiceId/send", manage, async (req, res) => {
  const inv = await findInvoice(req);
  const { sentTo } = await billingCall(emailInvoice(inv.id, "invoice"));
  await log(req, "invoice.emailed", "invoice", inv.id, inv.number, { to: { from: null, to: sentTo } });
  res.json({ sentTo });
});

clientBillingRouter.post("/billing/invoices/:invoiceId/void", manage, async (req, res) => {
  const { reason } = parse(invoiceVoidSchema, req.body);
  const inv = await findInvoice(req);
  await billingCall(voidInvoice(inv.id, reason));
  await log(req, "invoice.voided", "invoice", inv.id, inv.number, { status: { from: inv.status, to: "VOID" }, reason: { from: null, to: reason } });
  res.json(await invoiceDTO((await loadInvoice({ id: inv.id }))!));
});

clientBillingRouter.get("/billing/invoices/:invoiceId/pdf", manage, async (req, res) => {
  const { filename, pdf } = await invoicePdf(await findInvoice(req));
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `${req.query.download === "1" ? "attachment" : "inline"}; filename="${filename}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(pdf);
});

clientBillingRouter.post("/billing/invoices/:invoiceId/credit-notes", manage, async (req, res) => {
  const input = parse(creditNoteSchema, req.body);
  const inv = await findInvoice(req);
  const note = await billingCall(createCreditNote(inv.id, { reason: input.reason, issueDate: input.issueDate, lines: input.lines.map((l) => ({ ...l, note: l.note ?? null })) }, req.userId ?? null));
  await log(req, "invoice.credit_note_issued", "invoice", note.id, note.number, { against: { from: null, to: inv.number }, total: { from: null, to: num(note.total) }, reason: { from: null, to: input.reason } });
  res.status(201).json(await invoiceDTO((await loadInvoice({ id: note.id }))!));
});

// ───────── Payments (recorded by hand) ─────────

clientBillingRouter.post("/billing/invoices/:invoiceId/payments", manage, async (req, res) => {
  const input = parse(paymentSchema, req.body);
  const inv = await findInvoice(req);
  if (inv.kind !== "INVOICE" || inv.status === "DRAFT" || inv.status === "VOID") throw badRequest("Payments go against an issued invoice.");
  const balance = round2(num(inv.total) - num(inv.credited) - num(inv.settled));
  if (round2(input.amount + input.tdsAmount) > round2(balance + 0.005)) throw badRequest(`That's more than the balance due (${balance.toFixed(2)}).`);
  const p = await prisma.invoicePayment.create({
    data: { invoiceId: inv.id, orgId: inv.orgId, amount: input.amount, tdsAmount: input.tdsAmount, paidOn: asDate(input.paidOn), mode: input.mode, reference: input.reference, note: input.note, createdById: req.userId ?? null },
  });
  const after = await refreshInvoiceStatus(inv.id);
  await log(req, "invoice.payment_recorded", "invoice", inv.id, inv.number, {
    payment: { from: null, to: { amount: input.amount, tdsAmount: input.tdsAmount, paidOn: input.paidOn, mode: input.mode, reference: input.reference } },
    status: { from: inv.status, to: after.status },
  });
  res.status(201).json({ ...(await invoiceDTO((await loadInvoice({ id: inv.id }))!)), paymentId: p.id });
});

clientBillingRouter.delete("/billing/invoices/:invoiceId/payments/:paymentId", manage, async (req, res) => {
  const inv = await findInvoice(req);
  const p = inv.payments.find((x) => x.id === String(req.params.paymentId));
  if (!p) throw notFound("Payment");
  await prisma.invoicePayment.delete({ where: { id: p.id } });
  const after = await refreshInvoiceStatus(inv.id);
  await log(req, "invoice.payment_removed", "invoice", inv.id, inv.number, {
    payment: { from: { amount: num(p.amount), tdsAmount: num(p.tdsAmount), paidOn: day(p.paidOn), mode: p.mode, reference: p.reference }, to: null },
    status: { from: inv.status, to: after.status },
  });
  res.json(await invoiceDTO((await loadInvoice({ id: inv.id }))!));
});

// ───────── Time and costs ─────────

const seesCosts = (req: Request) => can(req.membership!.role, "client_billing:manage");
const logsTime = (req: Request) => seesCosts(req) || can(req.membership!.role, "campaigns:edit");

const rangeQuery = z.object({ from: z.string().regex(/^\d{4}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}$/) }).refine((v) => v.from <= v.to && monthRange(v.from, v.to).length <= 24, "Pick up to 24 months.");

clientBillingRouter.get("/billing/time-entries", async (req, res) => {
  if (!logsTime(req)) throw forbidden();
  const q = parse(rangeQuery, req.query);
  const own = !seesCosts(req);
  const rows = await prisma.timeEntry.findMany({
    where: { workspaceId: req.workspace!.id, date: { gte: asDate(`${q.from}-01`), lt: new Date(Date.UTC(Number(q.to.slice(0, 4)), Number(q.to.slice(5, 7)), 1)) }, ...(own ? { userId: req.userId } : {}) },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 2000,
  });
  const list: TimeEntryDTO[] = rows.map((t) => ({ id: t.id, userId: t.userId, userName: t.userName, date: day(t.date)!, hours: num(t.hours), note: t.note, cost: own ? null : round2(num(t.hours) * num(t.hourlyCost)) }));
  res.json(list);
});

clientBillingRouter.post("/billing/time-entries", async (req, res) => {
  if (!logsTime(req)) throw forbidden();
  const input = parse(timeEntrySchema, req.body);
  const ws = req.workspace!;
  const userId = input.userId && seesCosts(req) ? input.userId : req.userId!;
  const member = await prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId: ws.orgId } }, include: { user: { select: { name: true } }, costRate: true } });
  if (!member) throw badRequest("That person isn't in this organization.");
  const t = await prisma.timeEntry.create({
    data: { orgId: ws.orgId, workspaceId: ws.id, userId, userName: member.user.name, date: asDate(input.date), hours: input.hours, hourlyCost: member.costRate ? member.costRate.hourlyCost : 0, note: input.note, createdById: req.userId ?? null },
  });
  await log(req, "time_entry.added", "time_entry", t.id, member.user.name, { hours: { from: null, to: input.hours }, date: { from: null, to: input.date } });
  const body: TimeEntryDTO = { id: t.id, userId: t.userId, userName: t.userName, date: input.date, hours: input.hours, note: t.note, cost: seesCosts(req) ? round2(input.hours * num(t.hourlyCost)) : null };
  res.status(201).json(body);
});

clientBillingRouter.delete("/billing/time-entries/:entryId", async (req, res) => {
  if (!logsTime(req)) throw forbidden();
  const t = await prisma.timeEntry.findFirst({ where: { id: String(req.params.entryId), workspaceId: req.workspace!.id } });
  if (!t || (!seesCosts(req) && t.userId !== req.userId)) throw notFound("Time entry");
  await prisma.timeEntry.delete({ where: { id: t.id } });
  await log(req, "time_entry.removed", "time_entry", t.id, t.userName, { hours: { from: num(t.hours), to: null }, date: { from: day(t.date), to: null } });
  res.status(204).end();
});

const costDTO = (c: { id: string; category: string; description: string; amount: Prisma.Decimal; month: string; recurring: boolean; endMonth: string | null }): ClientCostDTO => ({
  id: c.id,
  category: c.category as CostCategory,
  description: c.description,
  amount: num(c.amount),
  month: c.month,
  recurring: c.recurring,
  endMonth: c.endMonth,
});

clientBillingRouter.get("/billing/costs", manage, async (req, res) => {
  const rows = await prisma.clientCost.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: [{ month: "desc" }, { createdAt: "desc" }], take: 1000 });
  res.json(rows.map(costDTO));
});

clientBillingRouter.post("/billing/costs", manage, async (req, res) => {
  const input = parse(clientCostSchema, req.body);
  const ws = req.workspace!;
  const c = await prisma.clientCost.create({ data: { ...input, orgId: ws.orgId, workspaceId: ws.id, createdById: req.userId ?? null } });
  await log(req, "client_cost.added", "client_cost", c.id, c.description, { cost: { from: null, to: costDTO(c) } });
  res.status(201).json(costDTO(c));
});

clientBillingRouter.delete("/billing/costs/:costId", manage, async (req, res) => {
  const c = await prisma.clientCost.findFirst({ where: { id: String(req.params.costId), workspaceId: req.workspace!.id } });
  if (!c) throw notFound("Cost");
  await prisma.clientCost.delete({ where: { id: c.id } });
  await log(req, "client_cost.removed", "client_cost", c.id, c.description, { cost: { from: costDTO(c), to: null } });
  res.status(204).end();
});

// ───────── Profit ─────────

clientBillingRouter.get("/billing/profit", manage, async (req, res) => {
  const q = parse(rangeQuery, req.query);
  const ws = req.workspace!;
  const { currency, converted, byWorkspace } = await clientProfit(ws.orgId, [ws.id], q.from, q.to);
  const r = byWorkspace.get(ws.id)!;
  const body: ClientProfitDTO = { currency, converted, months: r.months, totals: r.totals };
  res.json(body);
});
