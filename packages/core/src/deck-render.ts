/**
 * Draws a meeting deck (DeckData) twice: as PowerPoint with native, editable charts (pptxgenjs) and as a 16:9 PDF with
 * vector charts (pdfkit, the report PDF engine's fonts — Inter, and Noto Sans Devanagari for Hindi). Pure apart from
 * fetching the agency logo and ad thumbnails (PNG / JPEG only, 5 s timeout, skipped when they fail).
 */
import path from "node:path";
import PDFDocument from "pdfkit";
import PptxGenJS from "pptxgenjs";
import type { ClientUpdateLanguage, DeckData, FactValue } from "@ashniva/shared";
import { SECTION_TITLES } from "./client-update-text";
import { loadLogo, reportFontDir } from "./report-pdf";

const INK = "1C2333";
const MUTED = "6B7280";
const LINE = "E5E7EB";
const SOFT = "F3F4F6";
const GOOD = "15803D";
const BAD = "B91C1C";

const hex = (c: string) => c.replace(/^#/, "").toUpperCase();

/** Picture bytes for the deck, or null (not PNG/JPEG, unreachable, or larger than 4 MB). */
async function loadImage(url: string | null): Promise<{ data: Buffer; type: "png" | "jpeg" } | null> {
  const buf = await loadLogo(url);
  if (!buf || buf.length > 4 * 1024 * 1024) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50) return { data: buf, type: "png" };
  if (buf[0] === 0xff && buf[1] === 0xd8) return { data: buf, type: "jpeg" };
  return null;
}

interface Kpi {
  label: string;
  value: FactValue;
  /** Lower is better (cost per lead) */
  invert?: boolean;
}

function kpis(d: DeckData): Kpi[] {
  const m = d.facts.metrics;
  const list: Kpi[] = [
    { label: "Ad spend", value: m.spend },
    { label: "Leads", value: m.leads },
    { label: "Cost per lead", value: m.costPerLead, invert: true },
    { label: "Qualified leads", value: m.qualifiedLeads },
  ];
  if ((m.revenue.value ?? 0) > 0) list.push({ label: "Sales", value: m.revenue }, { label: "ROAS", value: m.roas });
  else list.push({ label: "Conversions", value: m.conversions });
  return list;
}

const changeLine = (k: Kpi) => {
  const c = k.value.changePct;
  if (c == null) return { text: k.value.previousDisplay ? `Before: ${k.value.previousDisplay}` : "", color: MUTED };
  const good = k.invert ? c < 0 : c > 0;
  return { text: `${c > 0 ? "▲" : c < 0 ? "▼" : "•"} ${Math.abs(c)}% vs before (${k.value.previousDisplay ?? "—"})`, color: c === 0 ? MUTED : good ? GOOD : BAD };
};

const shortDay = (day: string) => `${Number(day.slice(8, 10))} ${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "short" }).format(new Date(`${day}T00:00:00Z`))}`;

/** Days of a long (quarterly) period are summed by week so charts stay readable. */
function chartSeries(d: DeckData) {
  if (d.daily.length <= 45) return d.daily.map((p) => ({ label: shortDay(p.day), spend: p.spend, leads: p.leads }));
  const out: { label: string; spend: number; leads: number }[] = [];
  for (let i = 0; i < d.daily.length; i += 7) {
    const week = d.daily.slice(i, i + 7);
    out.push({ label: shortDay(week[0]!.day), spend: Math.round(week.reduce((s, p) => s + p.spend, 0) * 100) / 100, leads: week.reduce((s, p) => s + p.leads, 0) });
  }
  return out;
}

/** Section headings in the deck's language (narrative headings are the client update's). */
export function deckHeadings(lang: ClientUpdateLanguage) {
  const [happened, why, next] = SECTION_TITLES[lang];
  const pick = (en: string, hinglish: string, hi: string) => (lang === "hi" ? hi : lang === "hinglish" ? hinglish : en);
  return {
    happened,
    why,
    next,
    kpis: pick("Results at a glance", "Results ek nazar mein", "नतीजे एक नज़र में"),
    trend: pick("Spend and leads by day", "Roz ka spend aur leads", "रोज़ का खर्च और लीड्स"),
    channels: pick("Channels", "Channels", "चैनल"),
    campaigns: pick("Campaigns", "Campaigns", "कैंपेन"),
    creatives: pick("Top ads", "Sabse achhe ads", "सबसे अच्छे विज्ञापन"),
    changes: pick("What we changed", "Humne kya badla", "हमने क्या बदला"),
    goals: pick("Goals", "Goals", "लक्ष्य"),
    previous: pick("Before", "Pehle", "पहले"),
    noChanges: pick("No changes were logged in this period.", "Is period mein koi badlav log nahi hua.", "इस अवधि में कोई बदलाव दर्ज नहीं हुआ."),
    preparedFor: pick("Prepared for", "Taiyaar kiya", "के लिए तैयार"),
    thanks: pick("Thank you", "Dhanyavaad", "धन्यवाद"),
  };
}

// ───────── PowerPoint ─────────

export async function renderDeckPptx(d: DeckData): Promise<Buffer> {
  const h = deckHeadings(d.language);
  const brand = hex(d.agency.color);
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13.33 × 7.5 in
  pptx.author = d.agency.name;
  pptx.company = d.agency.name;
  pptx.title = d.title;
  const font = d.language === "hi" ? "Nirmala UI" : "Calibri";
  const W = 13.33;
  const logo = await loadImage(d.agency.logoUrl);

  const frame = (title: string) => {
    const s = pptx.addSlide();
    s.background = { color: "FFFFFF" };
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.12, fill: { color: brand }, line: { color: brand } });
    s.addText(title, { x: 0.6, y: 0.35, w: W - 1.2, h: 0.7, fontFace: font, fontSize: 26, bold: true, color: INK });
    s.addText(`${d.agency.name} · ${d.facts.period.label}`, { x: 0.6, y: 7.0, w: W - 1.2, h: 0.3, fontFace: font, fontSize: 10, color: MUTED });
    return s;
  };

  // Cover
  const cover = pptx.addSlide();
  cover.background = { color: "FFFFFF" };
  cover.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.35, h: 7.5, fill: { color: brand }, line: { color: brand } });
  if (logo) cover.addImage({ data: `image/${logo.type};base64,${logo.data.toString("base64")}`, x: 1, y: 0.8, w: 2.4, h: 0.8, sizing: { type: "contain", w: 2.4, h: 0.8 } });
  else cover.addText(d.agency.name, { x: 1, y: 0.8, w: 8, h: 0.8, fontFace: font, fontSize: 22, bold: true, color: brand });
  cover.addText(d.title, { x: 1, y: 2.6, w: W - 2, h: 1.6, fontFace: font, fontSize: 40, bold: true, color: INK, valign: "top" });
  cover.addText(`${h.preparedFor} ${d.facts.workspace} · ${d.facts.period.label}`, { x: 1, y: 4.4, w: W - 2, h: 0.5, fontFace: font, fontSize: 18, color: MUTED });
  cover.addText(`${d.facts.period.from} – ${d.facts.period.to}`, { x: 1, y: 6.4, w: 6, h: 0.4, fontFace: font, fontSize: 12, color: MUTED });

  // KPIs against the period before, and goals
  const k = frame(h.kpis);
  kpis(d).forEach((item, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 0.6 + col * 4.1;
    const y = 1.3 + row * 1.75;
    k.addShape(pptx.ShapeType.roundRect, { x, y, w: 3.9, h: 1.55, fill: { color: "FFFFFF" }, line: { color: LINE, width: 1 }, rectRadius: 0.08 });
    k.addText(item.label.toUpperCase(), { x: x + 0.2, y: y + 0.12, w: 3.5, h: 0.3, fontFace: font, fontSize: 10, bold: true, color: MUTED });
    k.addText(item.value.display, { x: x + 0.2, y: y + 0.45, w: 3.5, h: 0.6, fontFace: font, fontSize: 26, bold: true, color: INK });
    const c = changeLine(item);
    if (c.text) k.addText(c.text, { x: x + 0.2, y: y + 1.1, w: 3.5, h: 0.3, fontFace: font, fontSize: 10, color: c.color });
  });
  const goals = d.facts.goals?.items ?? [];
  if (goals.length) {
    k.addText(h.goals, { x: 0.6, y: 4.95, w: 6, h: 0.35, fontFace: font, fontSize: 14, bold: true, color: INK });
    k.addTable(
      [
        [{ text: "" }, { text: "Target" }, { text: "Actual" }, { text: "Progress" }].map((c) => ({ ...c, options: { bold: true, color: MUTED, fill: { color: SOFT } } })),
        ...goals.map((g) => [{ text: g.label }, { text: g.targetDisplay }, { text: g.actualDisplay }, { text: g.pct != null ? `${g.pct}%${g.onTrack === false ? " · behind" : g.onTrack ? " · on track" : ""}` : "—", options: { color: g.onTrack === false ? BAD : g.onTrack ? GOOD : INK } }]),
      ],
      { x: 0.6, y: 5.35, w: W - 1.2, fontFace: font, fontSize: 11, color: INK, border: { type: "solid", color: LINE, pt: 0.5 }, rowH: 0.3 },
    );
  }

  // Trend: native charts the client can click into
  const series = chartSeries(d);
  if (series.length > 1) {
    const t = frame(h.trend);
    t.addChart(pptx.ChartType.bar, [{ name: "Spend", labels: series.map((p) => p.label), values: series.map((p) => p.spend) }], {
      x: 0.6, y: 1.2, w: 6.0, h: 5.5, chartColors: [brand], showTitle: true, title: `Spend (${d.facts.currency})`, titleFontSize: 12, catAxisLabelFontSize: 8, valAxisLabelFontSize: 9, showLegend: false,
    });
    t.addChart(pptx.ChartType.line, [{ name: "Leads", labels: series.map((p) => p.label), values: series.map((p) => p.leads) }], {
      x: 6.8, y: 1.2, w: 6.0, h: 5.5, chartColors: [INK], showTitle: true, title: "Leads", titleFontSize: 12, catAxisLabelFontSize: 8, valAxisLabelFontSize: 9, lineSize: 2, lineDataSymbol: "none", showLegend: false,
    });
  }

  // Channels and campaigns
  if (d.channels.length || d.campaigns.length) {
    const c = frame(`${h.channels} & ${h.campaigns}`);
    if (d.channels.length) {
      c.addChart(pptx.ChartType.doughnut, [{ name: "Spend", labels: d.channels.map((x) => x.name), values: d.channels.map((x) => x.spend) }], {
        x: 0.4, y: 1.2, w: 4.6, h: 4.6, showLegend: true, legendPos: "b", legendFontSize: 10, dataLabelFontSize: 9, showPercent: true, holeSize: 55, chartColors: [brand, INK, "9CA3AF", "F59E0B", "10B981", "6366F1"],
      });
    }
    if (d.campaigns.length) {
      c.addTable(
        [
          ["Campaign", "Spend", "Results", "Cost / result", "ROAS"].map((t) => ({ text: t, options: { bold: true, color: MUTED, fill: { color: SOFT } } })),
          ...d.campaigns.map((x) => [{ text: x.name }, { text: x.spendDisplay }, { text: String(x.results) }, { text: x.costPerResult ?? "—" }, { text: x.roas ?? "—" }]),
        ],
        { x: 5.3, y: 1.3, w: 7.4, colW: [3.2, 1.2, 0.9, 1.2, 0.9], fontFace: font, fontSize: 10, color: INK, border: { type: "solid", color: LINE, pt: 0.5 }, rowH: 0.32 },
      );
    }
  }

  // Top ads
  if (d.creatives.length) {
    const s = frame(h.creatives);
    const images = await Promise.all(d.creatives.map((c) => loadImage(c.thumbnailUrl)));
    d.creatives.forEach((c, i) => {
      const x = 0.6 + i * 3.1;
      s.addShape(pptx.ShapeType.roundRect, { x, y: 1.3, w: 2.9, h: 5.4, fill: { color: "FFFFFF" }, line: { color: LINE, width: 1 }, rectRadius: 0.06 });
      const img = images[i];
      if (img) s.addImage({ data: `image/${img.type};base64,${img.data.toString("base64")}`, x: x + 0.15, y: 1.45, w: 2.6, h: 2.6, sizing: { type: "contain", w: 2.6, h: 2.6 } });
      else s.addShape(pptx.ShapeType.rect, { x: x + 0.15, y: 1.45, w: 2.6, h: 2.6, fill: { color: SOFT }, line: { color: SOFT } });
      s.addText(c.headline || c.name, { x: x + 0.15, y: 4.15, w: 2.6, h: 0.7, fontFace: font, fontSize: 11, bold: true, color: INK, valign: "top" });
      s.addText(c.campaign, { x: x + 0.15, y: 4.85, w: 2.6, h: 0.35, fontFace: font, fontSize: 9, color: MUTED });
      s.addText([`Spend ${c.spendDisplay}`, `Results ${c.results}`, c.costPerResult ? `${c.costPerResult} each` : "", c.ctrPct != null ? `CTR ${c.ctrPct}%` : ""].filter(Boolean).join("\n"), { x: x + 0.15, y: 5.25, w: 2.6, h: 1.3, fontFace: font, fontSize: 10, color: INK, valign: "top" });
    });
  }

  // What we changed
  const ch = frame(h.changes);
  if (d.changes.length) {
    ch.addText(
      d.changes.slice(0, 10).map((c) => ({ text: `${shortDay(c.day)}  ${c.title}${c.reason ? ` — ${c.reason}` : ""}`, options: { bullet: true, breakLine: true } })),
      { x: 0.6, y: 1.3, w: W - 1.2, h: 5.4, fontFace: font, fontSize: 14, color: INK, valign: "top", paraSpaceAfter: 6 },
    );
  } else ch.addText(h.noChanges, { x: 0.6, y: 1.3, w: W - 1.2, h: 0.5, fontFace: font, fontSize: 14, color: MUTED });

  // Narrative: what happened, why, what's next
  const n = frame(`${h.happened} · ${h.next}`);
  const blocks = [
    [h.happened, d.narrative.happened],
    [h.why, d.narrative.why],
    [h.next, d.narrative.next],
  ].filter(([, text]) => text);
  n.addText(
    blocks.flatMap(([title, text]) => [
      { text: title!, options: { bold: true, color: brand, fontSize: 16, breakLine: true } },
      { text: text!, options: { color: INK, fontSize: 14, breakLine: true, paraSpaceAfter: 14 } },
    ]),
    { x: 0.6, y: 1.3, w: W - 1.2, h: 5.5, fontFace: font, valign: "top" },
  );

  const end = pptx.addSlide();
  end.background = { color: brand };
  end.addText(h.thanks, { x: 0, y: 3, w: W, h: 1, align: "center", fontFace: font, fontSize: 40, bold: true, color: "FFFFFF" });
  end.addText(d.agency.name, { x: 0, y: 4, w: W, h: 0.6, align: "center", fontFace: font, fontSize: 16, color: "FFFFFF" });

  const out = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

// ───────── PDF ─────────

const DEVANAGARI = /[ऀ-ॿ꣠-ꣿ]/;

/** A 16:9 PDF of the same slides (vector charts). */
export async function renderDeckPdf(d: DeckData): Promise<Buffer> {
  const h = deckHeadings(d.language);
  const brand = `#${hex(d.agency.color)}`;
  const W = 960;
  const H = 540;
  const M = 48;
  const doc = new PDFDocument({ size: [W, H], margin: 0, autoFirstPage: false, info: { Title: d.title, Author: d.agency.name } });
  const dir = reportFontDir();
  doc.registerFont("R", path.join(dir, "Inter-Regular.ttf"));
  doc.registerFont("S", path.join(dir, "Inter-SemiBold.ttf"));
  doc.registerFont("B", path.join(dir, "Inter-Bold.ttf"));
  doc.registerFont("HR", path.join(dir, "NotoSansDevanagari-Regular.ttf"));
  doc.registerFont("HB", path.join(dir, "NotoSansDevanagari-Bold.ttf"));
  // Text with Devanagari is set in Noto Sans Devanagari for that call only (Inter has no Hindi glyphs).
  let current = "R";
  const setFont = doc.font.bind(doc) as (name: string, ...rest: unknown[]) => PDFKit.PDFDocument;
  (doc as unknown as { font: typeof setFont }).font = (name, ...rest) => {
    if (typeof name === "string") current = name;
    return setFont(name, ...rest);
  };
  const setText = doc.text.bind(doc) as (text: string, ...rest: unknown[]) => PDFKit.PDFDocument;
  (doc as unknown as { text: typeof setText }).text = (text, ...rest) => {
    if (typeof text !== "string" || !DEVANAGARI.test(text)) return setText(text, ...rest);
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
  const logo = await loadImage(d.agency.logoUrl);

  const page = (title: string) => {
    doc.addPage({ size: [W, H], margin: 0 });
    doc.rect(0, 0, W, 6).fill(brand);
    doc.font("B").fontSize(22).fillColor(`#${INK}`).text(title, M, 28, { width: W - M * 2, lineBreak: false });
    doc.font("R").fontSize(8).fillColor(`#${MUTED}`).text(`${d.agency.name} · ${d.facts.period.label}`, M, H - 26, { width: W - M * 2, lineBreak: false });
  };

  // Cover
  doc.addPage({ size: [W, H], margin: 0 });
  doc.rect(0, 0, 18, H).fill(brand);
  if (logo) {
    try {
      doc.image(logo.data, 72, 48, { fit: [180, 56] });
    } catch {
      doc.font("B").fontSize(18).fillColor(brand).text(d.agency.name, 72, 60);
    }
  } else doc.font("B").fontSize(18).fillColor(brand).text(d.agency.name, 72, 60);
  doc.font("B").fontSize(34).fillColor(`#${INK}`).text(d.title, 72, 180, { width: W - 144 });
  doc.font("R").fontSize(14).fillColor(`#${MUTED}`).text(`${h.preparedFor} ${d.facts.workspace} · ${d.facts.period.label}`, 72, doc.y + 12, { width: W - 144 });
  doc.font("R").fontSize(10).text(`${d.facts.period.from} – ${d.facts.period.to}`, 72, H - 60);

  // KPIs
  page(h.kpis);
  const items = kpis(d);
  const tileW = (W - M * 2 - 2 * 16) / 3;
  items.forEach((item, i) => {
    const x = M + (i % 3) * (tileW + 16);
    const y = 80 + Math.floor(i / 3) * 104;
    doc.roundedRect(x, y, tileW, 92, 6).lineWidth(1).strokeColor(`#${LINE}`).stroke();
    doc.font("S").fontSize(9).fillColor(`#${MUTED}`).text(item.label.toUpperCase(), x + 14, y + 12, { width: tileW - 28, lineBreak: false });
    doc.font("B").fontSize(22).fillColor(`#${INK}`).text(item.value.display, x + 14, y + 32, { width: tileW - 28, lineBreak: false });
    const c = changeLine(item);
    if (c.text) doc.font("S").fontSize(9).fillColor(`#${c.color}`).text(c.text, x + 14, y + 68, { width: tileW - 28, lineBreak: false });
  });
  const goals = d.facts.goals?.items ?? [];
  if (goals.length) {
    let y = 80 + Math.ceil(items.length / 3) * 104 + 8;
    doc.font("B").fontSize(12).fillColor(`#${INK}`).text(h.goals, M, y);
    y += 20;
    for (const g of goals.slice(0, 5)) {
      const w = Math.max(0, Math.min(100, g.pct ?? 0));
      doc.font("R").fontSize(10).fillColor(`#${INK}`).text(`${g.label}: ${g.actualDisplay} / ${g.targetDisplay}${g.pct != null ? ` (${g.pct}%)` : ""}`, M, y, { width: 360, lineBreak: false });
      if (g.key !== "cpl" && g.key !== "roas") {
        doc.roundedRect(M + 370, y + 3, 300, 7, 3).fill(`#${SOFT}`);
        doc.roundedRect(M + 370, y + 3, (300 * w) / 100, 7, 3).fill(g.onTrack === false ? `#${BAD}` : brand);
      }
      y += 20;
    }
  }

  // Trend: bars for spend, a line for leads
  const series = chartSeries(d);
  if (series.length > 1) {
    page(h.trend);
    const chart = (x: number, title: string, values: number[], kind: "bar" | "line", color: string) => {
      const top = 90;
      const ch = 350;
      const cw = 400;
      const max = Math.max(...values, 0) || 1;
      doc.font("S").fontSize(11).fillColor(`#${INK}`).text(title, x, 66);
      for (let i = 0; i <= 4; i++) {
        const gy = top + ch - (ch * i) / 4;
        doc.moveTo(x + 40, gy).lineTo(x + 40 + cw, gy).lineWidth(0.5).strokeColor(`#${LINE}`).stroke();
        doc.font("R").fontSize(7).fillColor(`#${MUTED}`).text(String(Math.round((max * i) / 4)), x, gy - 4, { width: 36, align: "right" });
      }
      const step = cw / values.length;
      if (kind === "bar") values.forEach((v, i) => doc.rect(x + 40 + i * step + step * 0.15, top + ch - (ch * v) / max, step * 0.7, (ch * v) / max).fill(color));
      else {
        values.forEach((v, i) => {
          const px = x + 40 + i * step + step / 2;
          const py = top + ch - (ch * v) / max;
          if (i === 0) doc.moveTo(px, py);
          else doc.lineTo(px, py);
        });
        doc.lineWidth(1.8).strokeColor(color).stroke();
      }
      [0, Math.floor((values.length - 1) / 2), values.length - 1].forEach((i) => {
        doc.font("R").fontSize(7).fillColor(`#${MUTED}`).text(series[i]!.label, x + 40 + i * step + step / 2 - 24, top + ch + 6, { width: 48, align: "center" });
      });
    };
    chart(M, `Spend (${d.facts.currency})`, series.map((p) => p.spend), "bar", brand);
    chart(W / 2 + 8, "Leads", series.map((p) => p.leads), "line", `#${INK}`);
  }

  // Channels and campaigns
  if (d.channels.length || d.campaigns.length) {
    page(`${h.channels} & ${h.campaigns}`);
    let y = 74;
    for (const c of d.channels.slice(0, 6)) {
      doc.font("R").fontSize(10).fillColor(`#${INK}`).text(c.name, M, y, { width: 150, lineBreak: false });
      doc.rect(M + 150, y + 2, 150, 9).fill(`#${SOFT}`);
      doc.rect(M + 150, y + 2, (150 * c.sharePct) / 100, 9).fill(brand);
      doc.font("R").fontSize(9).fillColor(`#${MUTED}`).text(`${c.spendDisplay} · ${c.sharePct}%`, M + 308, y, { width: 120, lineBreak: false });
      y += 22;
    }
    if (d.campaigns.length) {
      const x0 = M + 450;
      const cols = [190, 80, 50, 70, 50];
      const heads = ["Campaign", "Spend", "Results", "Cost / result", "ROAS"];
      let ty = 74;
      doc.rect(x0, ty - 4, cols.reduce((a, b) => a + b, 0), 20).fill(`#${SOFT}`);
      let cx = x0;
      heads.forEach((t, i) => {
        doc.font("S").fontSize(8).fillColor(`#${MUTED}`).text(t, cx + 4, ty + 2, { width: cols[i]! - 8, lineBreak: false, align: i ? "right" : "left" });
        cx += cols[i]!;
      });
      ty += 20;
      for (const c of d.campaigns) {
        cx = x0;
        [c.name, c.spendDisplay, String(c.results), c.costPerResult ?? "—", c.roas ?? "—"].forEach((t, i) => {
          doc.font("R").fontSize(9).fillColor(`#${INK}`).text(t, cx + 4, ty + 3, { width: cols[i]! - 8, height: 12, ellipsis: true, lineBreak: false, align: i ? "right" : "left" });
          cx += cols[i]!;
        });
        doc.moveTo(x0, ty + 18).lineTo(cx, ty + 18).lineWidth(0.5).strokeColor(`#${LINE}`).stroke();
        ty += 20;
      }
    }
  }

  // Top ads
  if (d.creatives.length) {
    page(h.creatives);
    const images = await Promise.all(d.creatives.map((c) => loadImage(c.thumbnailUrl)));
    const cw = (W - M * 2 - 3 * 16) / 4;
    d.creatives.forEach((c, i) => {
      const x = M + i * (cw + 16);
      doc.roundedRect(x, 70, cw, 420, 6).lineWidth(1).strokeColor(`#${LINE}`).stroke();
      const img = images[i];
      if (img) {
        try {
          doc.image(img.data, x + 10, 80, { fit: [cw - 20, 200], align: "center", valign: "center" });
        } catch {
          doc.rect(x + 10, 80, cw - 20, 200).fill(`#${SOFT}`);
        }
      } else doc.rect(x + 10, 80, cw - 20, 200).fill(`#${SOFT}`);
      doc.font("B").fontSize(10).fillColor(`#${INK}`).text(c.headline || c.name, x + 10, 292, { width: cw - 20, height: 42, ellipsis: true });
      doc.font("R").fontSize(8).fillColor(`#${MUTED}`).text(c.campaign, x + 10, 338, { width: cw - 20, height: 12, ellipsis: true, lineBreak: false });
      doc.font("R").fontSize(9).fillColor(`#${INK}`).text([`Spend ${c.spendDisplay}`, `Results ${c.results}`, c.costPerResult ? `${c.costPerResult} each` : "", c.ctrPct != null ? `CTR ${c.ctrPct}%` : ""].filter(Boolean).join("\n"), x + 10, 358, { width: cw - 20 });
    });
  }

  // What we changed
  page(h.changes);
  if (d.changes.length) {
    let y = 74;
    for (const c of d.changes.slice(0, 10)) {
      if (y > H - 70) break;
      doc.font("S").fontSize(9).fillColor(`#${MUTED}`).text(shortDay(c.day), M, y, { width: 60, lineBreak: false });
      doc.font("S").fontSize(11).fillColor(`#${INK}`).text(c.title, M + 64, y, { width: W - M * 2 - 64 });
      if (c.reason) doc.font("R").fontSize(10).fillColor(`#${MUTED}`).text(c.reason, M + 64, doc.y + 2, { width: W - M * 2 - 64 });
      y = doc.y + 10;
    }
  } else doc.font("R").fontSize(12).fillColor(`#${MUTED}`).text(h.noChanges, M, 74);

  // Narrative
  page(`${h.happened} · ${h.next}`);
  let ny = 74;
  for (const [title, text] of [
    [h.happened, d.narrative.happened],
    [h.why, d.narrative.why],
    [h.next, d.narrative.next],
  ] as const) {
    if (!text) continue;
    doc.font("B").fontSize(13).fillColor(brand).text(title, M, ny, { width: W - M * 2 });
    doc.font("R").fontSize(11).fillColor(`#${INK}`).text(text, M, doc.y + 4, { width: W - M * 2 });
    ny = doc.y + 16;
  }

  doc.end();
  return done;
}
