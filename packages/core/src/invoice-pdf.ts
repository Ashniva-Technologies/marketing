/**
 * A client invoice or credit note as an A4 PDF (pdfkit, same fonts as report PDFs): agency header with
 * logo, both parties with GSTIN and place of supply, lines with SAC, the GST split, amount in words
 * and payment details. Drafts carry a "DRAFT" mark.
 */
import path from "node:path";
import PDFDocument from "pdfkit";
import { placeName, type PayToDTO, type SupplyType } from "@ashniva/shared";
import { loadLogo, reportFontDir } from "./report-pdf";

export interface InvoiceParty {
  legalName: string;
  gstin: string | null;
  pan?: string | null;
  address: string[];
  stateCode: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface InvoicePdfInput {
  kind: "INVOICE" | "CREDIT_NOTE";
  draft: boolean;
  void: boolean;
  number: string | null;
  issueDate: string | null;
  dueDate: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  originalNumber: string | null;
  reason: string | null;
  currency: string;
  supplyType: SupplyType;
  placeOfSupply: string | null;
  gstRate: number;
  lutNumber: string | null;
  supplier: InvoiceParty;
  buyer: InvoiceParty;
  lines: { description: string; note: string | null; sacCode: string; quantity: number; unitPrice: number; amount: number; taxable: boolean }[];
  subtotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
  settled: number;
  credited: number;
  amountInWords: string;
  notes: string | null;
  terms: string | null;
  payTo: PayToDTO | null;
  brand: { name: string; color: string; logoUrl: string | null; footer: string | null };
}

const INK = "#1c2333";
const MUTED = "#6b7280";
const LINE = "#e5e7eb";

const fmtMoney = (n: number, currency: string) =>
  new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const fmtDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

export async function renderInvoicePdf(inv: InvoicePdfInput): Promise<Buffer> {
  const title = inv.kind === "CREDIT_NOTE" ? "Credit note" : inv.supplyType === "NONE" ? "Invoice" : inv.supplyType === "EXPORT" ? "Tax invoice (export)" : "Tax invoice";
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, info: { Title: `${title} ${inv.number ?? "draft"}`, Author: inv.supplier.legalName } });
  const dir = reportFontDir();
  doc.registerFont("R", path.join(dir, "Inter-Regular.ttf"));
  doc.registerFont("S", path.join(dir, "Inter-SemiBold.ttf"));
  doc.registerFont("B", path.join(dir, "Inter-Bold.ttf"));
  doc.registerFont("HR", path.join(dir, "NotoSansDevanagari-Regular.ttf"));
  doc.registerFont("HB", path.join(dir, "NotoSansDevanagari-Bold.ttf"));
  // Names and addresses in Hindi: text with Devanagari is set in Noto Sans Devanagari for that call (as report PDFs do).
  let current = "R";
  const setFont = doc.font.bind(doc) as (name: string, ...rest: unknown[]) => PDFKit.PDFDocument;
  (doc as unknown as { font: typeof setFont }).font = (name, ...rest) => {
    if (typeof name === "string") current = name;
    return setFont(name, ...rest);
  };
  const setText = doc.text.bind(doc) as (text: string, ...rest: unknown[]) => PDFKit.PDFDocument;
  (doc as unknown as { text: typeof setText }).text = (text, ...rest) => {
    if (typeof text !== "string" || !/[\u0900-\u097F]/.test(text)) return setText(text, ...rest);
    setFont(current === "R" ? "HR" : "HB");
    try {
      return setText(text, ...rest);
    } finally {
      setFont(current);
    }
  };
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const W = doc.page.width;
  const M = 40;
  const inner = W - M * 2;
  const brand = /^#[0-9a-f]{6}$/i.test(inv.brand.color) ? inv.brand.color : "#3b5bdb";
  const money = (n: number) => fmtMoney(n, inv.currency);

  // ── Header: logo / name left, title and number right ──
  const logo = await loadLogo(inv.brand.logoUrl);
  let drewLogo = false;
  if (logo) {
    try {
      doc.image(logo, M, M, { fit: [150, 40] });
      drewLogo = true;
    } catch {
      drewLogo = false;
    }
  }
  if (!drewLogo) doc.font("B").fontSize(15).fillColor(brand).text(inv.brand.name, M, M + 8, { width: inner / 2 });
  doc.font("B").fontSize(18).fillColor(INK).text(title.toUpperCase(), M, M, { width: inner, align: "right" });
  doc.font("S").fontSize(10).fillColor(MUTED).text(inv.number ?? "Draft — number given when issued", M, M + 24, { width: inner, align: "right" });
  doc.moveTo(M, M + 50).lineTo(W - M, M + 50).lineWidth(2).strokeColor(brand).stroke();

  // ── Parties ──
  const colW = inner / 2 - 10;
  const party = (label: string, p: InvoiceParty, x: number, y: number) => {
    doc.font("S").fontSize(8).fillColor(MUTED).text(label.toUpperCase(), x, y, { width: colW });
    doc.font("B").fontSize(11).fillColor(INK).text(p.legalName, x, doc.y + 2, { width: colW });
    doc.font("R").fontSize(9).fillColor(INK);
    for (const l of p.address.filter(Boolean)) doc.text(l, x, doc.y, { width: colW });
    if (p.stateCode) doc.text(`State: ${placeName(p.stateCode)} (${p.stateCode})`, x, doc.y, { width: colW });
    if (p.gstin) doc.font("S").text(`GSTIN: ${p.gstin}`, x, doc.y, { width: colW });
    if (p.pan) doc.font("R").text(`PAN: ${p.pan}`, x, doc.y, { width: colW });
    doc.font("R");
    if (p.email) doc.text(p.email, x, doc.y, { width: colW });
    if (p.phone) doc.text(p.phone, x, doc.y, { width: colW });
    return doc.y;
  };
  const top = M + 64;
  const leftEnd = party("From", inv.supplier, M, top);
  const rightEnd = party(inv.kind === "CREDIT_NOTE" ? "Credit to" : "Bill to", inv.buyer, M + inner / 2 + 10, top);
  let y = Math.max(leftEnd, rightEnd) + 14;

  // ── Meta row ──
  const meta: [string, string][] = [
    [inv.kind === "CREDIT_NOTE" ? "Credit note date" : "Invoice date", fmtDate(inv.issueDate)],
    ...(inv.kind === "INVOICE" ? ([["Due date", fmtDate(inv.dueDate)]] as [string, string][]) : []),
    ...(inv.periodStart && inv.periodEnd ? ([["Service period", `${fmtDate(inv.periodStart)} – ${fmtDate(inv.periodEnd)}`]] as [string, string][]) : []),
    ...(inv.supplyType !== "NONE" ? ([["Place of supply", inv.placeOfSupply ? `${placeName(inv.placeOfSupply)}${inv.placeOfSupply !== "96" ? ` (${inv.placeOfSupply})` : ""}` : "—"]] as [string, string][]) : []),
    ...(inv.originalNumber ? ([["Against invoice", inv.originalNumber]] as [string, string][]) : []),
  ];
  doc.rect(M, y, inner, 46).fill("#f6f7f9");
  const cell = inner / meta.length;
  meta.forEach(([k, v], i) => {
    doc.font("S").fontSize(7.5).fillColor(MUTED).text(k.toUpperCase(), M + 10 + i * cell, y + 7, { width: cell - 14 });
    doc.font("S").fontSize(9).fillColor(INK).text(v, M + 10 + i * cell, y + 19, { width: cell - 14, height: 24, ellipsis: true });
  });
  y += 58;
  if (inv.reason) {
    doc.font("R").fontSize(9).fillColor(INK).text(`Reason: ${inv.reason}`, M, y, { width: inner });
    y = doc.y + 8;
  }

  // ── Lines ──
  const cols = { no: 22, desc: inner - 22 - 62 - 50 - 85 - 90, sac: 62, qty: 50, rate: 85, amount: 90 };
  const x = { no: M, desc: M + cols.no, sac: M + cols.no + cols.desc, qty: 0, rate: 0, amount: 0 };
  x.qty = x.sac + cols.sac;
  x.rate = x.qty + cols.qty;
  x.amount = x.rate + cols.rate;
  const bottom = doc.page.height - 70;
  const header = (ty: number) => {
    doc.rect(M, ty, inner, 20).fill(INK);
    doc.font("S").fontSize(8).fillColor("#ffffff");
    doc.text("#", x.no + 6, ty + 6, { width: cols.no - 6 });
    doc.text("Description", x.desc + 4, ty + 6, { width: cols.desc - 8 });
    doc.text("SAC", x.sac, ty + 6, { width: cols.sac - 6 });
    doc.text("Qty", x.qty, ty + 6, { width: cols.qty - 6, align: "right" });
    doc.text("Rate", x.rate, ty + 6, { width: cols.rate - 6, align: "right" });
    doc.text("Amount", x.amount, ty + 6, { width: cols.amount - 8, align: "right" });
    return ty + 20;
  };
  y = header(y);
  inv.lines.forEach((l, i) => {
    const desc = l.taxable || inv.supplyType === "NONE" || inv.supplyType === "EXPORT" ? l.description : `${l.description} (no GST)`;
    doc.font("R").fontSize(9);
    const h1 = doc.heightOfString(desc, { width: cols.desc - 8 });
    const h2 = l.note ? doc.fontSize(7.5).heightOfString(l.note, { width: cols.desc - 8 }) : 0;
    const rowH = Math.max(20, h1 + h2 + 12);
    if (y + rowH > bottom) {
      doc.addPage();
      y = header(M);
    }
    doc.font("R").fontSize(9).fillColor(INK);
    doc.text(String(i + 1), x.no + 6, y + 6, { width: cols.no - 6 });
    doc.text(desc, x.desc + 4, y + 6, { width: cols.desc - 8 });
    if (l.note) doc.fontSize(7.5).fillColor(MUTED).text(l.note, x.desc + 4, doc.y + 1, { width: cols.desc - 8 });
    doc.fontSize(9).fillColor(INK);
    doc.text(l.sacCode, x.sac, y + 6, { width: cols.sac - 6 });
    doc.text(fmtQty(l.quantity), x.qty, y + 6, { width: cols.qty - 6, align: "right" });
    doc.text(money(l.unitPrice), x.rate, y + 6, { width: cols.rate - 6, align: "right" });
    doc.text(money(l.amount), x.amount, y + 6, { width: cols.amount - 8, align: "right" });
    y += rowH;
    doc.moveTo(M, y).lineTo(W - M, y).lineWidth(0.5).strokeColor(LINE).stroke();
  });

  // ── Totals ──
  const rows: [string, string, boolean?][] = [["Subtotal", money(inv.subtotal)]];
  const half = inv.gstRate / 2;
  if (inv.supplyType === "INTRA") rows.push([`CGST @ ${half}%`, money(inv.cgst)], [`SGST/UTGST @ ${half}%`, money(inv.sgst)]);
  if (inv.supplyType === "INTER") rows.push([`IGST @ ${inv.gstRate}%`, money(inv.igst)]);
  if (inv.roundOff !== 0) rows.push(["Round off", money(inv.roundOff)]);
  rows.push([inv.kind === "CREDIT_NOTE" ? "Total credit" : "Total", money(inv.total), true]);
  if (inv.kind === "INVOICE" && !inv.draft && (inv.credited > 0 || inv.settled > 0)) {
    if (inv.credited > 0) rows.push(["Less credit notes", money(-inv.credited)]);
    if (inv.settled > 0) rows.push(["Less received", money(-inv.settled)]);
    rows.push(["Balance due", money(Math.max(0, inv.total - inv.credited - inv.settled)), true]);
  }
  const needed = rows.length * 18 + 60;
  if (y + needed > bottom) {
    doc.addPage();
    y = M;
  }
  y += 8;
  const tx = M + inner - 240;
  for (const [k, v, strong] of rows) {
    if (strong) doc.rect(tx, y - 3, 240, 20).fill("#f6f7f9");
    doc.font(strong ? "B" : "R").fontSize(strong ? 10.5 : 9).fillColor(INK).text(k, tx + 8, y + 2, { width: 120 });
    doc.text(v, tx + 120, y + 2, { width: 112, align: "right" });
    y += strong ? 22 : 17;
  }
  doc.font("S").fontSize(8.5).fillColor(INK).text(`Amount in words: ${inv.amountInWords}`, M, y + 4, { width: inner });
  y = doc.y + 6;
  if (inv.supplyType === "EXPORT") {
    doc.font("R").fontSize(8).fillColor(MUTED).text(`Supply meant for export under Letter of Undertaking without payment of IGST${inv.lutNumber ? ` (LUT ${inv.lutNumber})` : ""}.`, M, y, { width: inner });
    y = doc.y + 4;
  }
  if (inv.supplyType !== "NONE" && inv.supplyType !== "EXPORT") {
    doc.font("R").fontSize(8).fillColor(MUTED).text("Tax payable on reverse charge: No", M, y, { width: inner });
    y = doc.y + 4;
  }
  if (inv.lines.some((l) => !l.taxable) && (inv.supplyType === "INTRA" || inv.supplyType === "INTER")) {
    doc.text("Lines marked “no GST” are amounts paid on the client's behalf as a pure agent and are not part of the taxable value.", M, y, { width: inner });
    y = doc.y + 4;
  }

  // ── Payment details, notes, terms ──
  const blocks: [string, string][] = [];
  if (inv.kind === "INVOICE" && inv.payTo && (inv.payTo.bank || inv.payTo.upiId)) {
    const b = inv.payTo.bank;
    const lines = [
      ...(b ? [`Account name: ${b.accountName}`, `Account no.: ${b.accountNumber}`, `IFSC: ${b.ifsc}`, `Bank: ${b.bankName}${b.branch ? `, ${b.branch}` : ""}`, ...(b.swift ? [`SWIFT: ${b.swift}`] : [])] : []),
      ...(inv.payTo.upiId ? [`UPI: ${inv.payTo.upiId}`] : []),
    ];
    blocks.push(["Payment details", lines.join("\n")]);
  }
  if (inv.notes) blocks.push(["Notes", inv.notes]);
  if (inv.terms && inv.kind === "INVOICE") blocks.push(["Terms", inv.terms]);
  for (const [k, v] of blocks) {
    doc.font("R").fontSize(8.5);
    const h = doc.heightOfString(v, { width: inner }) + 22;
    if (y + h > bottom) {
      doc.addPage();
      y = M;
    }
    y += 8;
    doc.font("S").fontSize(8).fillColor(MUTED).text(k.toUpperCase(), M, y, { width: inner });
    doc.font("R").fontSize(8.5).fillColor(INK).text(v, M, doc.y + 2, { width: inner });
    y = doc.y;
  }
  // The signature block fits above the footer (y + 46 < page height − 50), else it goes on a new page.
  if (y + 46 > doc.page.height - 50) {
    doc.addPage();
    y = M;
  }
  doc.page.margins.bottom = 0;
  doc.font("S").fontSize(9).fillColor(INK).text(`For ${inv.supplier.legalName}`, M, y + 14, { width: inner, align: "right", lineBreak: false });
  doc.font("R").fontSize(8).fillColor(MUTED).text("Authorised signatory", M, y + 36, { width: inner, align: "right", lineBreak: false });

  // ── Marks and footer on every page ──
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    if (inv.draft || inv.void) {
      doc.save();
      doc.rotate(-30, { origin: [W / 2, doc.page.height / 2] });
      doc.font("B").fontSize(90).fillColor(inv.void ? "#b91c1c" : "#9ca3af").fillOpacity(0.12).text(inv.void ? "VOID" : "DRAFT", 0, doc.page.height / 2 - 50, { width: W, align: "center", lineBreak: false });
      doc.restore();
      doc.fillOpacity(1);
    }
    const fy = doc.page.height - 34;
    doc.font("R").fontSize(7).fillColor(MUTED);
    doc.text(inv.brand.footer ?? "This is a computer-generated document.", M, fy, { width: inner * 0.7, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, M, fy, { width: inner, align: "right", lineBreak: false });
  }
  doc.end();
  return done;
}
