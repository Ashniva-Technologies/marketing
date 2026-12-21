/** Dashboard exports: a widget as CSV, a whole dashboard as a PDF. */
import path from "node:path";
import PDFDocument from "pdfkit";
import { PLATFORM_INFO, STUDIO_LIMITS, fxNote, type DashboardDoc, type Platform, type StudioCell, type StudioColumn, type StudioResult, type StudioWidget } from "@ashniva/shared";
import { loadLogo, reportFontDir } from "../report-pdf";

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Text typed by users or synced from platforms must not start a spreadsheet formula (CSV injection). */
const textCell = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

const plain = (v: StudioCell, c: StudioColumn): string => {
  if (v == null) return "";
  if (typeof v === "string") return c.format === "platform" ? (PLATFORM_INFO[v as Platform]?.name ?? v) : textCell(v);
  return c.format === "percent" ? `${(v * 100).toFixed(2)}%` : String(Math.round(v * 10000) / 10000);
};

export function studioToCsv(r: StudioResult): string {
  const lines = [r.columns.map((c) => csvCell(textCell(c.label))).join(",")];
  for (const row of r.rows.slice(0, STUDIO_LIMITS.csvRows)) lines.push(row.map((v, i) => csvCell(plain(v, r.columns[i]!))).join(","));
  return lines.join("\n");
}

/** Every data widget's rows in one file, each under its title. Pages hidden from PDF have no results, so they are left out. */
export function resultsToCsv(doc: DashboardDoc, results: Map<string, StudioResult | null>): string {
  const blocks: string[] = [];
  for (const w of doc.pages.flatMap((p) => p.widgets)) {
    const r = results.get(w.id);
    if (r) blocks.push(`${csvCell(textCell(w.title || "Widget"))}\n${studioToCsv(r)}`);
  }
  return blocks.join("\n\n");
}

// ───────── PDF ─────────

const INK = "#1c2333";
const MUTED = "#6b7280";
const LINE = "#e5e7eb";
const GOOD = "#15803d";
const BAD = "#b91c1c";
const PALETTE = ["#b5482e", "#7b68d6", "#2f8fbf", "#2f9e8f", "#c28b2c", "#8a8f98"];
const DEVANAGARI = /[ऀ-ॿ꣠-ꣿ]/;

export interface DashboardPdfInput {
  name: string;
  workspaceName: string;
  range: { from: string; to: string };
  branding: { name: string; color: string; logoUrl: string | null; footer: string | null };
  doc: DashboardDoc;
  results: Map<string, StudioResult | null>;
}

function fmt(v: StudioCell | undefined, c: StudioColumn | undefined, currency: string): string {
  if (v == null) return "—";
  if (typeof v === "string") return c?.format === "platform" ? (PLATFORM_INFO[v as Platform]?.name ?? v) : v;
  const f = c?.format ?? "number";
  const nf = (o: Intl.NumberFormatOptions) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", o).format(v);
  if (f === "money") return nf({ style: "currency", currency, maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 });
  if (f === "percent") return `${(v * 100).toFixed(1)}%`;
  if (f === "ratio") return `${v.toFixed(2)}×`;
  if (f === "minutes") return v >= 90 ? `${(v / 60).toFixed(1)} h` : `${Math.round(v)} min`;
  return nf({ maximumFractionDigits: Math.abs(v) < 10 && v % 1 !== 0 ? 1 : 0 });
}

const metricIdx = (r: StudioResult) => r.columns.filter((c) => c.kind === "dim").length;

export async function renderDashboardPdf(input: DashboardPdfInput): Promise<Buffer> {
  const dir = reportFontDir();
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, autoFirstPage: false, info: { Title: input.name } });
  doc.registerFont("R", path.join(dir, "Inter-Regular.ttf"));
  doc.registerFont("S", path.join(dir, "Inter-SemiBold.ttf"));
  doc.registerFont("B", path.join(dir, "Inter-Bold.ttf"));
  doc.registerFont("HR", path.join(dir, "NotoSansDevanagari-Regular.ttf"));
  doc.registerFont("HB", path.join(dir, "NotoSansDevanagari-Bold.ttf"));
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  // Text in Hindi needs the Devanagari face; everything else is set in Inter.
  const text = (s: string, x: number, y: number, o: { font?: "R" | "S" | "B"; size?: number; color?: string; width?: number; align?: "left" | "right" | "center"; height?: number } = {}) => {
    const f = o.font ?? "R";
    doc.font(DEVANAGARI.test(s) ? (f === "R" ? "HR" : "HB") : f).fontSize(o.size ?? 9).fillColor(o.color ?? INK).text(s, x, y, { width: o.width, align: o.align, height: o.height, ellipsis: true, lineBreak: o.height !== undefined && o.height > 14 });
  };

  const brand = input.branding.color;
  const logo = await loadLogo(input.branding.logoUrl);
  const W = 841.89;
  const H = 595.28;
  const M = 28;
  const inner = W - 2 * M;
  const top = 64;
  const bottom = H - 30;
  const colW = (inner - 11 * 8) / 12;

  // Pages marked "hide from PDF" are left out (unless that would leave nothing).
  const shown = input.doc.pages.filter((p) => !p.hidePdf);
  const pages = shown.length ? shown : input.doc.pages;
  const fxLine = [...input.results.values()].map((r) => fxNote(r?.fx)).find(Boolean) ?? null;
  for (const [pi, page] of pages.entries()) {
    doc.addPage();
    doc.rect(0, 0, W, 4).fill(brand);
    if (logo) {
      try {
        doc.image(logo, M, 14, { fit: [110, 24] });
      } catch {
        text(input.branding.name, M, 18, { font: "B", size: 13, color: brand });
      }
    } else text(input.branding.name, M, 18, { font: "B", size: 13, color: brand });
    text(`${input.workspaceName} · ${input.range.from} → ${input.range.to}`, M, 18, { size: 8, color: MUTED, width: inner, align: "right" });
    text(pages.length > 1 ? `${input.name} — ${page.title}` : input.name, M, 40, { font: "B", size: 14, width: inner });

    // Grid units to points, then scaled so the whole page fits on one sheet.
    const rows = Math.max(1, ...page.widgets.map((w) => w.layout.y + w.layout.h));
    const unit = Math.min(40, (bottom - top - (rows - 1) * 8) / rows);
    for (const w of page.widgets) {
      const x = M + w.layout.x * (colW + 8);
      const y = top + w.layout.y * (unit + 8);
      const wd = w.layout.w * colW + (w.layout.w - 1) * 8;
      const ht = w.layout.h * unit + (w.layout.h - 1) * 8;
      drawWidget(w, x, y, wd, ht, input.results.get(w.id) ?? null);
    }
    const foot = [fxLine, input.branding.footer, `Page ${pi + 1} of ${pages.length}`].filter(Boolean).join("   ·   ");
    text(foot, M, H - 20, { size: 7, color: MUTED, width: inner, align: "center" });
  }

  function drawWidget(w: StudioWidget, x: number, y: number, wd: number, ht: number, r: StudioResult | null) {
    if (w.type === "divider") {
      doc.moveTo(x, y + ht / 2).lineTo(x + wd, y + ht / 2).strokeColor(LINE).lineWidth(1).stroke();
      return;
    }
    doc.roundedRect(x, y, wd, ht, 5).lineWidth(0.7).strokeColor(LINE).stroke();
    const pad = 8;
    const hasTitle = Boolean(w.title);
    if (hasTitle) text(w.title!, x + pad, y + pad, { font: "S", size: 7.5, color: MUTED, width: wd - 2 * pad, height: 10 });
    const bx = x + pad;
    const by = y + pad + (hasTitle ? 14 : 0);
    const bw = wd - 2 * pad;
    const bh = ht - 2 * pad - (hasTitle ? 14 : 0);
    if (w.type === "text") {
      let ty = by;
      for (const line of w.display.markdown.split("\n")) {
        if (ty > by + bh - 10) break;
        const head = line.startsWith("# ");
        const s = head ? line.slice(2) : line.startsWith("- ") ? `•  ${line.slice(2)}` : line;
        const clean = s.replace(/\*\*/g, "");
        text(clean, bx, ty, { font: head ? "B" : "R", size: head ? 11 : 8.5, width: bw });
        ty += head ? 16 : doc.heightOfString(clean, { width: bw }) + 3;
      }
      return;
    }
    if (w.type === "image" || w.type === "embed") return; // links to pictures and pages are not fetched into a PDF
    if (w.type === "shape") return;
    if (w.type === "button") return void text(w.display.label, bx, by + bh / 2 - 4, { font: "S", size: 9, color: brand, width: bw, align: "center" });
    if (!r || r.rows.length === 0) return void text("No data for this range", bx, by + bh / 2 - 4, { size: 8, color: MUTED, width: bw, align: "center" });

    const cur = r.currency;
    const mi = metricIdx(r);
    if (w.type === "scorecard" || w.type === "gauge" || w.type === "bullet") {
      const c = r.columns[mi];
      const value = r.totals?.[0] ?? r.rows[0]?.[mi] ?? null;
      const prev = r.compare?.totals?.[0] ?? null;
      text(fmt(value, c, cur), bx, by + Math.max(0, bh / 2 - 16), { font: "B", size: Math.min(22, Math.max(12, bh * 0.4)), width: bw });
      if (typeof value === "number" && typeof prev === "number" && prev !== 0) {
        const ch = (value - prev) / Math.abs(prev);
        const good = c?.lowerIsBetter ? ch < 0 : ch > 0;
        text(`${ch >= 0 ? "▲" : "▼"} ${Math.abs(ch * 100).toFixed(1)}%`, bx, by + Math.max(0, bh / 2 + 10), { font: "S", size: 8, color: good ? GOOD : BAD });
      }
      return;
    }
    if (w.type === "timeseries") {
      const ys = r.rows.map((row) => Number(row[mi]) || 0);
      const max = Math.max(1, ...ys);
      const cx = bx + 34;
      const cw = bw - 34;
      const ch = bh - 12;
      for (let i = 0; i <= 3; i++) {
        const gy = by + ch - (ch * i) / 3;
        doc.moveTo(cx, gy).lineTo(cx + cw, gy).lineWidth(0.4).strokeColor(LINE).stroke();
        text(fmt((max * i) / 3, r.columns[mi], cur).replace(/\.\d+/, ""), bx, gy - 4, { size: 6, color: MUTED, width: 30, align: "right" });
      }
      const pts = ys.map((v, i) => [cx + (ys.length === 1 ? cw / 2 : (cw * i) / (ys.length - 1)), by + ch - (ch * v) / max] as const);
      doc.lineWidth(1.4).strokeColor(brand);
      pts.forEach(([px, py], i) => (i === 0 ? doc.moveTo(px, py) : doc.lineTo(px, py)));
      doc.stroke();
      text(String(r.rows[0]![0]), cx, by + ch + 3, { size: 6, color: MUTED, width: 60 });
      text(String(r.rows.at(-1)![0]), cx + cw - 60, by + ch + 3, { size: 6, color: MUTED, width: 60, align: "right" });
      return;
    }
    // Charts that don't reduce to ranked bars print as their rows.
    if (w.type === "table" || w.type === "pivot" || w.type === "boxplot" || w.type === "timeline" || w.type === "scatter" || w.type === "candlestick" || w.type === "custom" || w.type === "geo") {
      const colsN = r.columns.length;
      const first = Math.min(bw * 0.34, 160);
      const other = (bw - first) / Math.max(1, colsN - 1);
      let ty = by;
      r.columns.forEach((c, i) => text(c.label, i === 0 ? bx : bx + first + (i - 1) * other, ty, { font: "S", size: 7, color: MUTED, width: i === 0 ? first - 6 : other - 6, align: i === 0 ? "left" : "right", height: 9 }));
      ty += 12;
      for (const row of r.rows) {
        if (ty > by + bh - 9) break;
        row.forEach((v, i) => text(fmt(v, r.columns[i], cur), i === 0 ? bx : bx + first + (i - 1) * other, ty, { size: 7.5, width: i === 0 ? first - 6 : other - 6, align: i === 0 ? "left" : "right", height: 9 }));
        ty += 11;
      }
      return;
    }
    // Bars, stacked bars, pies and funnels: the biggest values as a ranked bar list, which stays readable on paper.
    const labelW = Math.min(110, bw * 0.38);
    const isFunnel = w.type === "funnel";
    const items = isFunnel
      ? r.columns.slice(mi).map((c, i) => ({ label: c.label, v: Number(r.totals?.[i] ?? r.rows[0]?.[mi + i]) || 0, c }))
      : r.rows.map((row) => ({ label: row.slice(0, mi).map((v, i) => fmt(v, r.columns[i], cur)).join(" → "), v: Number(row[mi]) || 0, c: r.columns[mi] }));
    const max = Math.max(1, ...items.map((i) => i.v));
    const step = Math.max(11, Math.min(18, bh / Math.max(1, items.length)));
    items.slice(0, Math.floor(bh / step)).forEach((it, i) => {
      const iy = by + i * step;
      text(it.label, bx, iy + 2, { size: 7, color: MUTED, width: labelW - 6, height: 9 });
      const full = bw - labelW - 52;
      doc.rect(bx + labelW, iy + 1, Math.max(1.5, (full * it.v) / max), Math.max(4, step - 5)).fill(PALETTE[i % PALETTE.length]!);
      text(fmt(it.v, it.c, cur), bx + labelW + full + 4, iy + 2, { size: 7, width: 48, height: 9 });
    });
  }

  doc.end();
  return done;
}
