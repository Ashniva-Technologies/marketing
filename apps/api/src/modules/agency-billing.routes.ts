/**
 * The agency's side of client billing, for the whole organization: its own invoicing details (GSTIN,
 * address, bank/UPI shown on invoices — typed in by the agency, stored encrypted), team hourly cost
 * rates, and the cross-client profitability table. Mounted at /api/orgs/:orgId/client-billing after
 * requireAuth and loadOrg; needs "client_billing:manage" (owner, admin).
 */
import { agencyDTO, audit, clientProfit, readPayTo, sumProfit, writePayTo } from "@ashniva/core";
import { num, prisma } from "@ashniva/db";
import { agencyBillingSchema, costRateSchema, hasAllWorkspaceAccess, monthRange, round2, type CostRateDTO, type PayToDTO, type ProfitabilityDTO } from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { forbidden, parse } from "../lib/errors";
import { requireActivePlanForWrites, requirePermission } from "../middleware/auth";

export const agencyBillingRouter = Router({ mergeParams: true });
agencyBillingRouter.use(requirePermission("client_billing:manage"), requireActivePlanForWrites);

agencyBillingRouter.get("/agency", async (req, res) => {
  const org = req.org!;
  const row = await prisma.agencyBillingProfile.findUnique({ where: { orgId: org.id } });
  res.json(agencyDTO(row, org.brandLogoUrl));
});

agencyBillingRouter.put("/agency", async (req, res) => {
  const input = parse(agencyBillingSchema, req.body);
  const org = req.org!;
  const before = await prisma.agencyBillingProfile.findUnique({ where: { orgId: org.id } });
  const oldPay = readPayTo(before?.payToEnc);
  // undefined keeps what's saved; null removes it. The account number never comes back to the browser whole.
  const payTo: PayToDTO = {
    upiId: input.upiId === undefined ? oldPay.upiId : input.upiId,
    bank: input.bank === undefined ? oldPay.bank : input.bank ? { ...input.bank, branch: input.bank.branch ?? null, swift: input.bank.swift ?? null } : null,
  };
  const { upiId: _u, bank: _b, ...fields } = input;
  const data = { ...fields, payToEnc: writePayTo(payTo) };
  const after = await prisma.agencyBillingProfile.upsert({ where: { orgId: org.id }, create: { ...data, orgId: org.id }, update: data });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(fields) as (keyof typeof fields)[]) {
    const a = before ? (k === "gstRate" ? num(before.gstRate) : before[k]) : null;
    const b = k === "gstRate" ? num(after.gstRate) : after[k];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) changes[k] = { from: a ?? null, to: b ?? null };
  }
  // Payment details are logged as "changed", never their values.
  if (JSON.stringify(oldPay.upiId) !== JSON.stringify(payTo.upiId)) changes.upiId = { from: oldPay.upiId ? "set" : null, to: payTo.upiId ? "changed" : null };
  if (JSON.stringify(oldPay.bank) !== JSON.stringify(payTo.bank)) changes.bankAccount = { from: oldPay.bank ? `•••• ${oldPay.bank.accountNumber.slice(-4)}` : null, to: payTo.bank ? `•••• ${payTo.bank.accountNumber.slice(-4)}` : null };
  if (Object.keys(changes).length) {
    await audit({ orgId: org.id, userId: req.userId, action: before ? "agency_billing.updated" : "agency_billing.created", entityType: "agency_billing", entityId: org.id, entityName: after.legalName, changes, ip: req.ip });
  }
  res.json(agencyDTO(after, org.brandLogoUrl));
});

agencyBillingRouter.get("/cost-rates", async (req, res) => {
  const members = await prisma.membership.findMany({
    where: { orgId: req.org!.id, role: { not: "CLIENT" } },
    include: { user: { select: { id: true, name: true, email: true } }, costRate: true },
    orderBy: { createdAt: "asc" },
  });
  const list: CostRateDTO[] = members.map((m) => ({ userId: m.userId, name: m.user.name, email: m.user.email, role: m.role, hourlyCost: m.costRate ? num(m.costRate.hourlyCost) : null }));
  res.json(list);
});

agencyBillingRouter.put("/cost-rates", async (req, res) => {
  const { rates } = parse(costRateSchema, req.body);
  const org = req.org!;
  const members = await prisma.membership.findMany({ where: { orgId: org.id, userId: { in: rates.map((r) => r.userId) } }, include: { costRate: true, user: { select: { name: true } } } });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const r of rates) {
    const m = members.find((x) => x.userId === r.userId);
    if (!m) continue;
    const before = m.costRate ? num(m.costRate.hourlyCost) : null;
    if (before === r.hourlyCost) continue;
    if (r.hourlyCost == null) await prisma.memberCostRate.deleteMany({ where: { membershipId: m.id } });
    else
      await prisma.memberCostRate.upsert({
        where: { membershipId: m.id },
        create: { membershipId: m.id, orgId: org.id, hourlyCost: r.hourlyCost, updatedById: req.userId ?? null },
        update: { hourlyCost: r.hourlyCost, updatedById: req.userId ?? null },
      });
    changes[m.user.name] = { from: before, to: r.hourlyCost };
  }
  if (Object.keys(changes).length) await audit({ orgId: org.id, userId: req.userId, action: "cost_rates.updated", entityType: "cost_rates", entityId: org.id, entityName: "Team hourly costs", changes, ip: req.ip });
  res.status(204).end();
});

const rangeQuery = z.object({ from: z.string().regex(/^\d{4}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}$/) }).refine((v) => v.from <= v.to && monthRange(v.from, v.to).length <= 24, "Pick up to 24 months.");

/** Every client's fees, costs and margin side by side (owner and admin only: they see all workspaces). */
agencyBillingRouter.get("/profitability", async (req, res) => {
  if (!hasAllWorkspaceAccess(req.membership!.role)) throw forbidden();
  const q = parse(rangeQuery, req.query);
  const org = req.org!;
  const workspaces = await prisma.workspace.findMany({ where: { orgId: org.id, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const ids = workspaces.map((w) => w.id);
  const [{ currency, byWorkspace }, open] = await Promise.all([
    clientProfit(org.id, ids, q.from, q.to),
    prisma.invoice.findMany({ where: { orgId: org.id, kind: "INVOICE", status: { in: ["ISSUED", "PARTLY_PAID", "OVERDUE"] } }, select: { workspaceId: true, total: true, credited: true, settled: true } }),
  ]);
  const outstanding = new Map<string, number>();
  for (const i of open) outstanding.set(i.workspaceId, (outstanding.get(i.workspaceId) ?? 0) + num(i.total) - num(i.credited) - num(i.settled));
  const rows = workspaces
    .map((w) => ({ workspaceId: w.id, name: w.name, totals: byWorkspace.get(w.id)!.totals, outstanding: round2(outstanding.get(w.id) ?? 0) }))
    .filter((r) => r.totals.invoiced || r.totals.teamCost || r.totals.otherCost || r.outstanding)
    .sort((a, b) => b.totals.margin - a.totals.margin);
  const body: ProfitabilityDTO = { currency, from: q.from, to: q.to, rows, totals: sumProfit(rows.map((r) => r.totals), `${q.from}..${q.to}`) };
  res.json(body);
});
