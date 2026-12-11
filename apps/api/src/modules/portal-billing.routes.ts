/**
 * The client's invoices in the white-label portal: issued invoices and credit notes (never drafts),
 * their payment status, PDFs, and the agency's UPI / bank details to pay. Mounted on the portal's
 * signed-in workspace router (/api/portal/w/:workspaceId), so the host, session and workspace are
 * already checked. Shown only while the agency keeps "Show invoices in the client portal" on.
 */
import { invoiceListItem, invoicePdf, loadInvoice, readPayTo } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import type { PortalInvoicesDTO } from "@ashniva/shared";
import { Router } from "express";
import { notFound } from "../lib/errors";

export const portalBillingRouter = Router({ mergeParams: true });

async function visible(workspaceId: string) {
  const p = await prisma.clientBillingProfile.findUnique({ where: { workspaceId }, select: { showInPortal: true } });
  return Boolean(p?.showInPortal);
}

portalBillingRouter.get("/invoices", async (req, res) => {
  const ws = req.workspace!;
  if (!(await visible(ws.id))) {
    const off: PortalInvoicesDTO = { enabled: false, invoices: [], payTo: null, payee: null };
    return void res.json(off);
  }
  const [rows, agency] = await Promise.all([
    prisma.invoice.findMany({ where: { workspaceId: ws.id, status: { not: "DRAFT" } }, orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }], take: 200 }),
    prisma.agencyBillingProfile.findUnique({ where: { orgId: ws.orgId }, select: { payToEnc: true, legalName: true } }),
  ]);
  const owing = rows.some((r) => r.kind === "INVOICE" && ["ISSUED", "PARTLY_PAID", "OVERDUE"].includes(r.status));
  const body: PortalInvoicesDTO = {
    enabled: true,
    invoices: rows.map(invoiceListItem),
    // Payment details only while something is due.
    payTo: owing && agency ? readPayTo(agency.payToEnc) : null,
    payee: agency?.legalName ?? null,
  };
  res.json(body);
});

portalBillingRouter.get("/invoices/:invoiceId/pdf", async (req, res) => {
  const ws = req.workspace!;
  if (!(await visible(ws.id))) throw notFound("Invoice");
  const inv = await loadInvoice({ id: String(req.params.invoiceId), workspaceId: ws.id, status: { not: "DRAFT" } });
  if (!inv) throw notFound("Invoice");
  const { filename, pdf } = await invoicePdf(inv);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(pdf);
});
