/**
 * Offline sales: store / POS / phone-order sales brought in from a CSV or XLSX file, the Developer API (Zapier /
 * Make) or a Google Sheet pulled on a schedule.
 *
 * Each sale is matched, strongest first, to a lead (its order number as the lead's CRM id, the gclid the lead came
 * with, or the same phone / email), to the campaign of an ad click (gclid / fbclid, on the tracked site too), to a
 * tracked-site visitor who typed the same email / phone and came from an ad, or to a campaign through a coupon code.
 * The match and how sure it is (0-100) are stored with the sale. The typed email and phone are used only while
 * importing; the sale keeps one-way hashes.
 *
 * A matched lead becomes Won and the sale is added to its value through changeLead, the same path as a teammate's
 * change (audit log, the lead's own Won conversion, CRM write-back), so Lead ROI and the attribution reports count it.
 * Optionally (off by default) every sale also goes to the workspace's Meta and Google conversion destinations as a
 * Purchase through the same outbox: Meta as a physical_store event (matched on hashed email / phone / fbc, up to 62
 * days old), Google on the gclid or, without one, hashed user identifiers (eventSource IN_STORE) when the business
 * confirmed consent. A sale tied to a lead that was marked Won is not sent to Google again: the lead's Won stage is
 * the conversion there, under one conversion action, so it is never counted twice.
 */
import type { ConversionPayload } from "@ashniva/connectors";
import { num, prisma, Prisma, type OfflineSale, type Platform } from "@ashniva/db";
import {
  bestMatch,
  CampaignIndex,
  callingCodeOfZone,
  metaPhoneDigits,
  normalizeEmail,
  phoneKey,
  planHasFeature,
  platformOfClickId,
  platformOfSource,
  readOfflineSaleRow,
  zoneOffsetMinutes,
  type OfflineImportResultDTO,
  type OfflineMatch,
  type OfflinePreviewDTO,
  type OfflineReportDTO,
  type OfflineSaleDTO,
  type OfflineSaleInput,
  type OfflineSaleMapping,
  type PlanId,
  type SaleDateFormat,
} from "@ashniva/shared";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { audit } from "./audit";
import { googleAudienceHashes } from "./audiences";
import { OFFLINE_CONVERSION_MAX_AGE_MS, OFFLINE_EVENT_PREFIX } from "./conversions";
import { sha256 } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { convert, fxContext } from "./fx";
import { changeLead } from "./lead-workflow";
import { enqueueConversion } from "./queue";

/** Rows per file or sheet. */
export const OFFLINE_MAX_ROWS = 20_000;
/** Bytes of a file or sheet. */
export const OFFLINE_MAX_BYTES = 10 * 1024 * 1024;
/** How far back a visitor's ad visit is credited for a sale by the same person. */
const VISITOR_WINDOW_MS = 30 * 86_400_000;
const PREVIEW_ROWS = 50;
const ERRORS_KEPT = 50;

export class OfflineSalesError extends Error {}

// ───────── Reading files ─────────

export interface SalesTable {
  headers: string[];
  rows: Record<string, unknown>[];
}

const cellValue = (v: ExcelJS.CellValue): unknown => {
  if (v == null) return null;
  if (v instanceof Date || typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "object") {
    if ("result" in v) return cellValue((v as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ("richText" in v) return (v as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join("");
    if ("text" in v) return String((v as ExcelJS.CellHyperlinkValue).text);
    if ("error" in v) return null;
  }
  return String(v);
};

/** A CSV text as a table (header row first). */
export function parseSalesCsv(text: string): SalesTable {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() });
  const headers = (parsed.meta.fields ?? []).filter((h) => h !== "");
  if (!headers.length) throw new OfflineSalesError("The file has no header row.");
  if (parsed.data.length > OFFLINE_MAX_ROWS) throw new OfflineSalesError(`The file has more than ${OFFLINE_MAX_ROWS.toLocaleString("en-IN")} rows. Split it into smaller files.`);
  return { headers, rows: parsed.data };
}

/** A CSV or XLSX file (by its bytes; XLSX is a zip) as a table. The first sheet of a workbook is read. */
export async function parseSalesFile(data: Buffer): Promise<SalesTable> {
  if (data.length > OFFLINE_MAX_BYTES) throw new OfflineSalesError("The file is larger than 10 MB.");
  const isZip = data.length > 4 && data[0] === 0x50 && data[1] === 0x4b;
  if (!isZip) {
    if (data.subarray(0, 8).includes(0)) throw new OfflineSalesError("Upload a CSV or an Excel (.xlsx) file.");
    return parseSalesCsv(data.toString("utf8"));
  }
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new OfflineSalesError("This Excel file could not be read. Save it as .xlsx (or CSV) and try again.");
  }
  const sheet = wb.worksheets[0];
  if (!sheet) throw new OfflineSalesError("The workbook has no sheets.");
  if (sheet.rowCount > OFFLINE_MAX_ROWS + 1) throw new OfflineSalesError(`The sheet has more than ${OFFLINE_MAX_ROWS.toLocaleString("en-IN")} rows. Split it into smaller files.`);
  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  const columns: { col: number; name: string }[] = [];
  headerRow.eachCell({ includeEmpty: false }, (c, col) => {
    const name = String(cellValue(c.value) ?? "").trim();
    if (name && !headers.includes(name)) {
      headers.push(name);
      columns.push({ col, name });
    }
  });
  if (!headers.length) throw new OfflineSalesError("The first row of the sheet should hold the column names.");
  const rows: Record<string, unknown>[] = [];
  sheet.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const out: Record<string, unknown> = {};
    let any = false;
    for (const { col, name } of columns) {
      const v = cellValue(r.getCell(col).value);
      out[name] = v;
      if (v != null && v !== "") any = true;
    }
    if (any) rows.push(out);
  });
  return { headers, rows };
}

/**
 * A Google Sheet's CSV export address. Takes a sheet link (".../spreadsheets/d/<id>/edit#gid=<tab>") or a
 * "Publish to the web" CSV link. Only docs.google.com is fetched; null for anything else.
 */
export function googleSheetCsvUrl(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname !== "docs.google.com" || u.username || u.password) return null;
  if (/^\/spreadsheets\/d\/e\/[\w-]+\/pub$/.test(u.pathname)) {
    const gid = u.searchParams.get("gid");
    return `https://docs.google.com${u.pathname}?output=csv${gid ? `&gid=${encodeURIComponent(gid)}` : ""}`;
  }
  const m = /^\/spreadsheets\/d\/([\w-]{10,})/.exec(u.pathname);
  if (!m) return null;
  const gid = /gid=(\d+)/.exec(`${u.hash}&${u.search}`)?.[1];
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ""}`;
}

/** Downloads a sheet as CSV. Follows Google's own redirect to googleusercontent.com only. */
export async function fetchGoogleSheet(sheetUrl: string): Promise<SalesTable> {
  let url = googleSheetCsvUrl(sheetUrl);
  if (!url) throw new OfflineSalesError("Use a Google Sheets link (docs.google.com/spreadsheets/…).");
  for (let hop = 0; hop < 3; hop++) {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { Accept: "text/csv" } });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      const host = next ? new URL(next, url).hostname : "";
      if (!next || !(host === "docs.google.com" || host.endsWith(".googleusercontent.com"))) throw new OfflineSalesError("Google sent the sheet somewhere unexpected.");
      url = new URL(next, url).toString();
      continue;
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) throw new OfflineSalesError("The sheet isn't shared. Share it as \"Anyone with the link can view\" or publish it to the web as CSV.");
    if (!res.ok) throw new OfflineSalesError(`Google answered ${res.status} for the sheet.`);
    const type = res.headers.get("content-type") ?? "";
    if (type.includes("text/html")) throw new OfflineSalesError("The sheet isn't shared. Share it as \"Anyone with the link can view\" or publish it to the web as CSV.");
    const text = await res.text();
    if (text.length > OFFLINE_MAX_BYTES) throw new OfflineSalesError("The sheet is larger than 10 MB.");
    return parseSalesCsv(text);
  }
  throw new OfflineSalesError("Too many redirects fetching the sheet.");
}

// ───────── Hashes ─────────

/** One-way hashes of a sale's contact: for matching (site / leads) and for Meta and Google uploads. */
export function saleHashes(email: string | null, phone: string | null, timeZone: string) {
  const em = email ? normalizeEmail(email) : "";
  const key = phone ? phoneKey(phone) : null;
  const full = phone ? metaPhoneDigits(phone, callingCodeOfZone(timeZone)) : null;
  return {
    emailHash: em && em.includes("@") ? sha256(em) : null,
    googleEmailHash: em && em.includes("@") ? googleAudienceHashes(em, null).email ?? null : null,
    phoneHash: key ? sha256(key) : null,
    metaPhoneHash: full ? sha256(full) : null,
    googlePhoneHash: full && full.length >= 8 && full.length <= 15 ? sha256(`+${full}`) : null,
  };
}

// ───────── Matching ─────────

export interface MatchContext {
  workspaceId: string;
  timeZone: string;
  propertyIds: string[];
  index: CampaignIndex;
  campaignPlatform: Map<string, Platform>;
  campaignName: Map<string, string>;
  coupons: Map<string, string>;
}

export async function matchContext(workspaceId: string): Promise<MatchContext> {
  const [ws, props, campaigns, settings, stores] = await Promise.all([
    prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } }),
    prisma.siteProperty.findMany({ where: { workspaceId }, select: { id: true } }),
    prisma.campaign.findMany({ where: { adAccount: { workspaceId } }, select: { id: true, externalId: true, name: true, platform: true } }),
    prisma.offlineSaleSettings.findUnique({ where: { workspaceId } }),
    prisma.shopifyStore.findMany({ where: { adAccount: { workspaceId } }, select: { discountCampaigns: true } }),
  ]);
  const coupons = new Map<string, string>();
  for (const s of stores) for (const [code, id] of Object.entries((s.discountCampaigns ?? {}) as Record<string, string>)) coupons.set(code.toUpperCase(), id);
  for (const [code, id] of Object.entries((settings?.couponCampaigns ?? {}) as Record<string, string>)) coupons.set(code.toUpperCase(), id);
  return {
    workspaceId,
    timeZone: ws.timezone || "UTC",
    propertyIds: props.map((p) => p.id),
    index: new CampaignIndex(campaigns.map((c) => ({ ...c, platform: c.platform as Platform }))),
    campaignPlatform: new Map(campaigns.map((c) => [c.id, c.platform as Platform])),
    campaignName: new Map(campaigns.map((c) => [c.id, c.name])),
    coupons,
  };
}

export interface SaleMatch {
  matchedBy: OfflineMatch | null;
  confidence: number;
  leadId: string | null;
  leadName: string | null;
  campaignId: string | null;
  platform: Platform | null;
  /** A click id found on the tracked site for the same person, when the sale had none */
  gclid: string | null;
  fbclid: string | null;
}

const leadSelect = { id: true, name: true, email: true, phone: true, campaignId: true, platform: true, createdTime: true } as const;
type LeadHit = Prisma.LeadGetPayload<{ select: typeof leadSelect }>;

/** The lead, campaign and click a sale belongs to, and how sure that is. Reads only; writes nothing. */
export async function matchSale(ctx: MatchContext, sale: OfflineSaleInput, hashes: ReturnType<typeof saleHashes>): Promise<SaleMatch> {
  const found: OfflineMatch[] = [];
  const base = { workspaceId: ctx.workspaceId, isPartial: false, quality: { not: "SPAM" as const } };
  let lead: LeadHit | null = await prisma.lead.findFirst({ where: { ...base, OR: [{ crmId: sale.orderId }, { externalId: sale.orderId }] }, select: leadSelect });
  if (lead) found.push("order_id");

  if (sale.gclid) {
    const byClick = await prisma.lead.findFirst({ where: { ...base, gclid: sale.gclid }, select: leadSelect, orderBy: { createdTime: "desc" } });
    lead ??= byClick;
  }

  if (!lead && (sale.email || sale.phone)) {
    const key = sale.phone ? phoneKey(sale.phone) : null;
    const byEmail = sale.email ? await prisma.lead.findMany({ where: { ...base, email: { equals: sale.email.trim(), mode: "insensitive" } }, select: leadSelect, take: 20 }) : [];
    const phoneIds = key
      ? (await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM leads WHERE "workspaceId" = ${ctx.workspaceId} AND "isPartial" = false AND quality <> 'SPAM'
          AND phone IS NOT NULL AND right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${key} LIMIT 20`).map((r) => r.id)
      : [];
    const byPhone = phoneIds.length ? await prisma.lead.findMany({ where: { id: { in: phoneIds } }, select: leadSelect }) : [];
    const both = byEmail.filter((l) => phoneIds.includes(l.id));
    // The most recent lead that came in before the sale; else the most recent one.
    const pick = (list: LeadHit[]) => {
      const sorted = [...list].sort((a, b) => b.createdTime.getTime() - a.createdTime.getTime());
      return sorted.find((l) => l.createdTime.getTime() <= sale.orderedAt.getTime()) ?? sorted[0] ?? null;
    };
    if (both.length) {
      lead = pick(both);
      found.push("phone_email");
    } else if (byEmail.length) {
      lead = pick(byEmail);
      found.push("email");
    } else if (byPhone.length) {
      lead = pick(byPhone);
      found.push("phone");
    }
  }

  let campaignId = lead?.campaignId ?? null;
  let platform: Platform | null = (lead?.platform as Platform | null) ?? (campaignId ? (ctx.campaignPlatform.get(campaignId) ?? null) : null);
  let gclid = sale.gclid;
  let fbclid = sale.fbclid;

  // An ad click id names the platform for sure, and the campaign when the tracked site saw that click with its tags.
  for (const [type, id] of [["gclid", sale.gclid], ["fbclid", sale.fbclid]] as const) {
    if (!id) continue;
    found.push(type);
    const p = platformOfClickId(type);
    if (!platform) platform = p;
    if (!campaignId && ctx.propertyIds.length) {
      const visit = await prisma.siteEvent.findFirst({ where: { propertyId: { in: ctx.propertyIds }, clickId: id, type: "pageview" }, select: { utmCampaign: true }, orderBy: { createdAt: "asc" } });
      const c = ctx.index.find(visit?.utmCampaign, p);
      if (c) campaignId = c.id;
    }
  }

  // The same person on the tracked site (they typed this email / phone into a form) who came from an ad.
  const idHashes = [hashes.emailHash, hashes.phoneHash].filter((h): h is string => !!h);
  if (!campaignId && idHashes.length && ctx.propertyIds.length) {
    const idents = await prisma.siteIdentity.findMany({
      where: { propertyId: { in: ctx.propertyIds }, OR: [{ emailHash: { in: idHashes } }, { phoneHash: { in: idHashes } }] },
      select: { propertyId: true, visitorId: true },
      take: 20,
    });
    if (idents.length) {
      const visit = await prisma.siteEvent.findFirst({
        where: {
          OR: idents.map((i) => ({ propertyId: i.propertyId, visitorId: i.visitorId })),
          type: "pageview",
          channel: "paid",
          createdAt: { gte: new Date(sale.orderedAt.getTime() - VISITOR_WINDOW_MS), lte: sale.orderedAt },
        },
        orderBy: { createdAt: "desc" },
        select: { utmCampaign: true, utmSource: true, clickIdType: true, clickId: true },
      });
      if (visit) {
        const p = platformOfClickId(visit.clickIdType) ?? platformOfSource(visit.utmSource);
        const c = ctx.index.find(visit.utmCampaign, p);
        found.push("visitor");
        platform ??= p ?? (c ? (ctx.campaignPlatform.get(c.id) ?? null) : null);
        if (c) campaignId = c.id;
        if (visit.clickIdType === "gclid" && visit.clickId) gclid ??= visit.clickId;
        if (visit.clickIdType === "fbclid" && visit.clickId) fbclid ??= visit.clickId;
      }
    }
  }

  if (!campaignId && sale.couponCode && ctx.coupons.has(sale.couponCode)) {
    const id = ctx.coupons.get(sale.couponCode)!;
    if (ctx.campaignPlatform.has(id)) {
      campaignId = id;
      platform ??= ctx.campaignPlatform.get(id) ?? null;
      found.push("coupon");
    }
  }
  if (campaignId && ctx.campaignPlatform.has(campaignId)) platform = ctx.campaignPlatform.get(campaignId)!;

  const { matchedBy, confidence } = bestMatch(found);
  return {
    matchedBy,
    confidence,
    leadId: lead?.id ?? null,
    leadName: lead ? lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || "Unnamed lead" : null,
    campaignId,
    platform,
    gclid,
    fbclid,
  };
}

// ───────── Import ─────────

export interface ReadRows {
  ok: { row: number; sale: OfflineSaleInput }[];
  errors: { row: number; message: string }[];
}

/** Reads table rows with a mapping (row numbers as the person sees them: header = 1). */
/** `firstRow`: the number of the first data row (2 under a header row; 1 for API batches). */
export async function readSalesRows(workspaceId: string, table: SalesTable, mapping: OfflineSaleMapping, dateFormat: SaleDateFormat = "auto", firstRow = 2): Promise<ReadRows> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true, timezone: true } });
  const offset = zoneOffsetMinutes(ws.timezone || "UTC");
  for (const f of ["orderId", "orderedAt", "amount"] as const) {
    if (!mapping[f] || !table.headers.includes(mapping[f]!)) throw new OfflineSalesError("Pick the columns for order number, date and amount.");
  }
  const out: ReadRows = { ok: [], errors: [] };
  table.rows.forEach((r, i) => {
    const read = readOfflineSaleRow(r, mapping, { currency: ws.currency, dateFormat, offsetMinutes: offset });
    if ("sale" in read) out.ok.push({ row: i + firstRow, sale: read.sale });
    else out.errors.push({ row: i + firstRow, message: read.error });
  });
  return out;
}

/** Order numbers already imported, and repeats inside this batch. */
async function duplicatesOf(workspaceId: string, rows: ReadRows["ok"]) {
  const existing = new Set<string>();
  const ids = [...new Set(rows.map((r) => r.sale.orderId))];
  for (let i = 0; i < ids.length; i += 1000) {
    for (const s of await prisma.offlineSale.findMany({ where: { workspaceId, orderId: { in: ids.slice(i, i + 1000) } }, select: { orderId: true } })) existing.add(s.orderId);
  }
  const seen = new Set<string>();
  const dup = new Set<number>();
  for (const r of rows) {
    if (existing.has(r.sale.orderId) || seen.has(r.sale.orderId)) dup.add(r.row);
    seen.add(r.sale.orderId);
  }
  return dup;
}

/** What an import would do, without saving: counts, and the first rows with their matches. */
export async function previewOfflineSales(workspaceId: string, read: ReadRows): Promise<OfflinePreviewDTO> {
  const dup = await duplicatesOf(workspaceId, read.ok);
  const ctx = await matchContext(workspaceId);
  const all = [...read.ok.map((r) => ({ row: r.row, sale: r.sale, error: null as string | null })), ...read.errors.map((e) => ({ row: e.row, sale: null, error: e.message }))].sort((a, b) => a.row - b.row);
  let matched = 0;
  const preview: OfflinePreviewDTO["preview"] = [];
  for (const r of all.slice(0, PREVIEW_ROWS)) {
    if (!r.sale) {
      preview.push({ row: r.row, orderId: null, orderedAt: null, amount: null, currency: null, error: r.error, duplicate: false, matchedBy: null, confidence: 0, leadName: null, campaignName: null });
      continue;
    }
    const m = await matchSale(ctx, r.sale, saleHashes(r.sale.email, r.sale.phone, ctx.timeZone));
    if (m.matchedBy && !dup.has(r.row)) matched++;
    preview.push({
      row: r.row,
      orderId: r.sale.orderId,
      orderedAt: r.sale.orderedAt.toISOString(),
      amount: r.sale.amount,
      currency: r.sale.currency,
      error: null,
      duplicate: dup.has(r.row),
      matchedBy: m.matchedBy,
      confidence: m.confidence,
      leadName: m.leadName,
      campaignName: m.campaignId ? (ctx.campaignName.get(m.campaignId) ?? null) : null,
    });
  }
  return { rows: all.length, valid: read.ok.length - dup.size, invalid: read.errors.length, duplicates: dup.size, matched, preview };
}

export interface ImportActor {
  orgId: string;
  workspaceId: string;
  userId?: string | null;
  ip?: string | null;
  /** CSV, XLSX, API or SHEET */
  source: string;
  fileName?: string | null;
  mappingId?: string | null;
  /** Shown in the audit log for changes not made by a person (e.g. "API key Zapier") */
  via?: string;
}

/** Saves new sales (duplicates skipped), matches them, marks matched leads Won and queues conversions. */
export async function importOfflineSales(actor: ImportActor, read: ReadRows): Promise<OfflineImportResultDTO> {
  const { workspaceId } = actor;
  const dup = await duplicatesOf(workspaceId, read.ok);
  const ctx = await matchContext(workspaceId);
  const settings = await prisma.offlineSaleSettings.findUnique({ where: { workspaceId } });
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true } });
  const imp = await prisma.offlineSaleImport.create({
    data: { orgId: actor.orgId, workspaceId, source: actor.source, fileName: actor.fileName ?? null, mappingId: actor.mappingId ?? null, rows: read.ok.length + read.errors.length, createdById: actor.userId ?? null },
  });
  const errors = [...read.errors];
  const created: OfflineSale[] = [];
  let matched = 0;
  for (const r of read.ok) {
    if (dup.has(r.row)) continue;
    const s = r.sale;
    const hashes = saleHashes(s.email, s.phone, ctx.timeZone);
    const m = await matchSale(ctx, s, hashes);
    try {
      const row = await prisma.offlineSale.create({
        data: {
          orgId: actor.orgId,
          workspaceId,
          importId: imp.id,
          orderId: s.orderId,
          orderedAt: s.orderedAt,
          amount: s.amount,
          currency: s.currency,
          ...hashes,
          gclid: m.gclid,
          fbclid: m.fbclid,
          couponCode: s.couponCode,
          location: s.location,
          source: actor.source,
          matchedBy: m.matchedBy,
          matchConfidence: m.confidence,
          leadId: m.leadId,
          campaignId: m.campaignId,
          platform: m.platform,
          channel: m.platform ?? "offline",
          customerKey: hashes.emailHash ? `e:${hashes.emailHash}` : hashes.phoneHash ? `p:${hashes.phoneHash}` : null,
        },
      });
      created.push(row);
      if (m.matchedBy) matched++;
    } catch (err) {
      // Imported at the same moment by another run: a duplicate after all.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        dup.add(r.row);
        continue;
      }
      throw err;
    }
  }
  await markFirstSales(workspaceId, [...new Set(created.map((c) => c.customerKey).filter((k): k is string => !!k))]);
  if (created.some((c) => !c.customerKey)) await prisma.offlineSale.updateMany({ where: { id: { in: created.filter((c) => !c.customerKey).map((c) => c.id) } }, data: { isFirstSale: true } });

  // Matched leads: Won, with the sale added to what they are worth (in the workspace currency).
  let leadsWon = 0;
  if (settings?.updateLeads ?? true) {
    const byLead = new Map<string, OfflineSale[]>();
    for (const c of created) if (c.leadId) byLead.set(c.leadId, [...(byLead.get(c.leadId) ?? []), c]);
    for (const [leadId, sales] of byLead) {
      const lead = await prisma.lead.findUnique({ where: { id: leadId } });
      if (!lead) continue;
      let add = 0;
      for (const s of sales) add += (await convert(num(s.amount), s.currency, ws.currency, s.orderedAt)) ?? 0;
      const value = Math.round(((lead.value == null ? 0 : num(lead.value)) + add) * 100) / 100;
      const { changes } = await changeLead(lead, { status: "WON", ...(add > 0 ? { value } : {}) }, { orgId: actor.orgId, userId: actor.userId ?? null, ip: actor.ip ?? null, via: actor.via ?? "Offline sales import" }).catch((err) => {
        console.error("[offline-sales] lead not updated", leadId, err);
        return { changes: {} as Record<string, unknown> };
      });
      if (changes.status) leadsWon++;
    }
  }

  const conversionsQueued = await queueOfflineSaleConversions(created.map((c) => c.id)).catch((err) => (console.error("[offline-sales] conversions not queued", err), 0));
  const kept = errors.slice(0, ERRORS_KEPT);
  await prisma.offlineSaleImport.update({ where: { id: imp.id }, data: { created: created.length, duplicates: dup.size, invalid: errors.length, matched, errors: kept as unknown as Prisma.InputJsonValue } });
  await audit({
    orgId: actor.orgId,
    workspaceId,
    userId: actor.userId ?? null,
    action: "offline_sales.imported",
    entityType: "offline_sales",
    entityId: imp.id,
    entityName: actor.fileName ?? actor.source,
    changes: { sales: { from: null, to: created.length }, matched: { from: null, to: matched }, ...(actor.via ? { source: { from: null, to: actor.via } } : {}) },
    ip: actor.ip ?? null,
  });
  return { importId: imp.id, rows: imp.rows, created: created.length, duplicates: dup.size, invalid: errors.length, matched, leadsWon, conversionsQueued, errors: kept };
}

/** Marks each customer's earliest sale (for repeat purchases and LTV). */
export async function markFirstSales(workspaceId: string, customerKeys: string[]) {
  for (let i = 0; i < customerKeys.length; i += 500) {
    const keys = customerKeys.slice(i, i + 500);
    await prisma.$executeRaw`UPDATE offline_sales s SET "isFirstSale" = (s.id = f.id)
      FROM (SELECT DISTINCT ON ("customerKey") id, "customerKey" FROM offline_sales WHERE "workspaceId" = ${workspaceId} AND "customerKey" = ANY(${keys}) ORDER BY "customerKey", "orderedAt", id) f
      WHERE s."workspaceId" = ${workspaceId} AND s."customerKey" = f."customerKey"`;
  }
}

// ───────── Conversions ─────────

const orgSelect = { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } as const;
export const offlineEventId = (s: Pick<OfflineSale, "orderId">) => `${OFFLINE_EVENT_PREFIX}${s.orderId}`;

/**
 * Queues each sale as a Purchase to the workspace's Meta and Google destinations, when the workspace turned that on.
 * Unmatched sales go only when "send unmatched" is on, by hashed identifiers. Each sale is decided once.
 */
export async function queueOfflineSaleConversions(saleIds: string[]): Promise<number> {
  if (!saleIds.length) return 0;
  const sales = await prisma.offlineSale.findMany({ where: { id: { in: saleIds }, conversionsQueuedAt: null } });
  if (!sales.length) return 0;
  const workspaceId = sales[0]!.workspaceId;
  const settings = await prisma.offlineSaleSettings.findUnique({ where: { workspaceId } });
  await prisma.offlineSale.updateMany({ where: { id: { in: sales.map((s) => s.id) } }, data: { conversionsQueuedAt: new Date() } });
  if (!settings?.sendConversions) return 0;
  const destinations = (
    await prisma.conversionDestination.findMany({
      where: { workspaceId, platform: { in: ["META", "GOOGLE"] }, enabled: true },
      include: { workspace: { select: { org: { select: orgSelect } } }, connection: { select: { mode: true } } },
    })
  ).filter((d) => !isOrgLocked(d.workspace.org) && planHasFeature(d.workspace.org.plan as PlanId, "conversions_api"));
  if (!destinations.length) return 0;

  let queued = 0;
  for (const s of sales) {
    if (Date.now() - s.orderedAt.getTime() > OFFLINE_CONVERSION_MAX_AGE_MS) continue;
    if (!s.matchedBy && !settings.sendUnmatched) continue;
    for (const d of destinations) {
      const google = d.platform === "GOOGLE";
      const matchKeys: string[] = [];
      const user_data: ConversionPayload["user_data"] = {};
      let gclid: string | undefined;
      if (google) {
        // The lead's own Won stage is this sale's conversion on Google (one conversion action): never twice.
        if (s.leadId && (settings.updateLeads ?? true)) continue;
        if (s.gclid) {
          gclid = s.gclid;
          matchKeys.push("gclid");
        } else if (d.adConsentAt) {
          // Customer data without a click goes only when the business confirmed its customers' consent (Conversions page).
          if (s.googleEmailHash) (user_data.em = [s.googleEmailHash]), matchKeys.push("email");
          if (s.googlePhoneHash) (user_data.ph = [s.googlePhoneHash]), matchKeys.push("phone");
        }
      } else {
        if (s.emailHash) (user_data.em = [s.emailHash]), matchKeys.push("email");
        if (s.metaPhoneHash) (user_data.ph = [s.metaPhoneHash]), matchKeys.push("phone");
        if (s.fbclid) (user_data.fbc = `fb.1.${s.orderedAt.getTime()}.${s.fbclid}`), matchKeys.push("fbc");
      }
      if (!matchKeys.length) continue;
      const eventId = offlineEventId(s);
      const payload: ConversionPayload = {
        event_name: "Purchase",
        event_time: Math.floor(s.orderedAt.getTime() / 1000),
        event_id: eventId,
        action_source: "physical_store",
        ...(gclid ? { gclid } : {}),
        user_data,
        custom_data: { value: num(s.amount), currency: s.currency, ...(google ? {} : { order_id: s.orderId }) },
      };
      try {
        const row = await prisma.conversionEvent.create({
          data: {
            destinationId: d.id,
            workspaceId,
            leadId: s.leadId,
            stage: "WON",
            eventId,
            eventName: "Purchase",
            eventTime: s.orderedAt,
            payload: payload as unknown as Prisma.InputJsonValue,
            matchKeys,
            simulated: d.connection?.mode === "DEMO" && !d.tokenEnc,
            status: "QUEUED",
          },
        });
        void enqueueConversion(row.id).catch((err) => console.error("[offline-sales] could not queue", row.id, err));
        queued++;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
    }
  }
  return queued;
}

// ───────── Google Sheet pulls ─────────

/** Pulls one saved mapping's sheet and imports its new rows. */
export async function pullOfflineSheet(mappingId: string, now = new Date()): Promise<OfflineImportResultDTO | { error: string }> {
  const m = await prisma.offlineSaleMapping.findUnique({ where: { id: mappingId }, include: { workspace: { select: { orgId: true, archivedAt: true } } } });
  if (!m?.sheetUrl) return { error: "No sheet address." };
  const next = m.sheetEveryHours > 0 ? new Date(now.getTime() + m.sheetEveryHours * 3_600_000) : null;
  try {
    const table = await fetchGoogleSheet(m.sheetUrl);
    const read = await readSalesRows(m.workspaceId, table, m.mapping as OfflineSaleMapping, m.dateFormat as SaleDateFormat);
    const result = await importOfflineSales({ orgId: m.workspace.orgId, workspaceId: m.workspaceId, source: "SHEET", fileName: m.name, mappingId: m.id, via: `Google Sheet ${m.name}` }, read);
    await prisma.offlineSaleMapping.update({ where: { id: m.id }, data: { sheetLastAt: now, sheetNextAt: next, sheetLastError: null } });
    return result;
  } catch (err) {
    const message = err instanceof OfflineSalesError ? err.message : "The sheet could not be read.";
    if (!(err instanceof OfflineSalesError)) console.error("[offline-sales] sheet pull failed", m.id, err);
    await prisma.offlineSaleMapping.update({ where: { id: m.id }, data: { sheetLastAt: now, sheetNextAt: next, sheetLastError: message } });
    return { error: message };
  }
}

/** Worker: every sheet whose next pull is due. */
export async function pullDueOfflineSheets(now = new Date()) {
  const due = await prisma.offlineSaleMapping.findMany({
    where: { sheetUrl: { not: null }, sheetEveryHours: { gt: 0 }, sheetNextAt: { lte: now }, workspace: { archivedAt: null } },
    include: { workspace: { select: { org: { select: orgSelect } } } },
    take: 50,
  });
  let pulled = 0;
  let failed = 0;
  for (const m of due) {
    if (isOrgLocked(m.workspace.org)) {
      await prisma.offlineSaleMapping.update({ where: { id: m.id }, data: { sheetNextAt: new Date(now.getTime() + m.sheetEveryHours * 3_600_000) } });
      continue;
    }
    const r = await pullOfflineSheet(m.id, now);
    if ("error" in r) failed++;
    else pulled++;
  }
  return { due: due.length, pulled, failed };
}

// ───────── Reports ─────────

const DAY = 86_400_000;

export async function toSaleDTOs(rows: OfflineSale[]): Promise<OfflineSaleDTO[]> {
  const leads = await prisma.lead.findMany({ where: { id: { in: rows.flatMap((r) => (r.leadId ? [r.leadId] : [])) } }, select: { id: true, name: true, email: true, phone: true } });
  const campaigns = await prisma.campaign.findMany({ where: { id: { in: rows.flatMap((r) => (r.campaignId ? [r.campaignId] : [])) } }, select: { id: true, name: true } });
  const leadName = new Map(leads.map((l) => [l.id, l.name?.trim() || l.email?.trim() || l.phone?.trim() || "Unnamed lead"]));
  const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));
  return rows.map((r) => ({
    id: r.id,
    orderId: r.orderId,
    orderedAt: r.orderedAt.toISOString(),
    amount: num(r.amount),
    currency: r.currency,
    location: r.location,
    source: r.source,
    matchedBy: r.matchedBy as OfflineMatch | null,
    confidence: r.matchConfidence,
    leadId: r.leadId,
    leadName: r.leadId ? (leadName.get(r.leadId) ?? null) : null,
    campaignName: r.campaignId ? (campaignName.get(r.campaignId) ?? null) : null,
    platform: r.platform as Platform | null,
    channel: r.channel,
  }));
}

/** Offline revenue by campaign, how sales were matched, by store, and online vs offline. Money in the workspace currency. */
export async function offlineSalesReport(workspaceId: string, range: { from: string; to: string }): Promise<OfflineReportDTO> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true } });
  const fromAt = new Date(`${range.from}T00:00:00Z`);
  const toAt = new Date(Date.parse(`${range.to}T00:00:00Z`) + DAY);
  const sales = await prisma.offlineSale.findMany({ where: { workspaceId, orderedAt: { gte: fromAt, lt: toAt } }, orderBy: { orderedAt: "desc" } });
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId, connection: { status: { not: "REVOKED" } } }, select: { id: true, currency: true, platform: true } });
  const fx = await fxContext(ws.currency, accounts, range);
  const inWs = (amount: number, currency: string, at: Date) => amount * fx.factor(currency, at);

  const campaignIds = [...new Set(sales.flatMap((s) => (s.campaignId ? [s.campaignId] : [])))];
  const [campaigns, spendRows] = await Promise.all([
    prisma.campaign.findMany({ where: { id: { in: campaignIds } }, select: { id: true, name: true, platform: true } }),
    campaignIds.length
      ? prisma.metricDaily.findMany({ where: { level: "CAMPAIGN", campaignId: { in: campaignIds }, date: { gte: fromAt, lte: new Date(`${range.to}T00:00:00Z`) } }, select: { campaignId: true, adAccountId: true, date: true, spend: true } })
      : Promise.resolve([]),
  ]);
  const spend = new Map<string, number>();
  for (const m of spendRows) spend.set(m.campaignId!, (spend.get(m.campaignId!) ?? 0) + num(m.spend) * fx.accountFactor(m.adAccountId, m.date));

  let revenue = 0;
  let attributed = 0;
  let matched = 0;
  const byCampaign = new Map<string, { campaignId: string | null; name: string; platform: Platform | null; sales: number; revenue: number }>();
  const byMatch = new Map<string, { sales: number; revenue: number }>();
  const byLocation = new Map<string, { sales: number; revenue: number; matched: number }>();
  const cname = new Map(campaigns.map((c) => [c.id, c]));
  for (const s of sales) {
    const v = inWs(num(s.amount), s.currency, s.orderedAt);
    revenue += v;
    if (s.matchedBy) matched++;
    if (s.campaignId || s.platform) attributed += v;
    const key = s.campaignId ?? (s.platform ? `platform:${s.platform}` : "none");
    const c = s.campaignId ? cname.get(s.campaignId) : undefined;
    const row = byCampaign.get(key) ?? { campaignId: s.campaignId, name: c?.name ?? (s.platform ? `${s.platform.charAt(0)}${s.platform.slice(1).toLowerCase()} (campaign unknown)` : "Not tied to an ad"), platform: (c?.platform as Platform | undefined) ?? (s.platform as Platform | null), sales: 0, revenue: 0 };
    row.sales++;
    row.revenue += v;
    byCampaign.set(key, row);
    const mk = s.matchedBy ?? "none";
    const mrow = byMatch.get(mk) ?? { sales: 0, revenue: 0 };
    mrow.sales++;
    mrow.revenue += v;
    byMatch.set(mk, mrow);
    const lk = s.location ?? "No store given";
    const lrow = byLocation.get(lk) ?? { sales: 0, revenue: 0, matched: 0 };
    lrow.sales++;
    lrow.revenue += v;
    if (s.matchedBy) lrow.matched++;
    byLocation.set(lk, lrow);
  }

  // Online: won leads' value (offline sales added to a lead's value are taken out) and Shopify orders, in range.
  const offlineIntoLeads = sales.filter((s) => s.leadId).reduce((t, s) => t + inWs(num(s.amount), s.currency, s.orderedAt), 0);
  const won = await prisma.lead.aggregate({ where: { workspaceId, status: "WON", isPartial: false, statusUpdatedAt: { gte: fromAt, lt: toAt } }, _sum: { value: true } });
  const stores = await prisma.shopifyStore.findMany({ where: { adAccount: { workspaceId } }, select: { id: true, adAccountId: true } });
  const orders = stores.length
    ? await prisma.shopifyOrder.findMany({ where: { storeId: { in: stores.map((s) => s.id) }, test: false, cancelledAt: null, orderedAt: { gte: fromAt, lt: toAt } }, select: { totalPrice: true, refundedAmount: true, currency: true, orderedAt: true } })
    : [];
  const shop = orders.reduce((t, o) => t + Math.max(0, num(o.totalPrice) - num(o.refundedAmount)) * fx.factor(o.currency, o.orderedAt), 0);
  const leadsOnline = Math.max(0, num(won._sum.value ?? 0) - offlineIntoLeads);
  const online = leadsOnline + shop;
  const r2 = (n: number) => Math.round(n * 100) / 100;

  return {
    from: range.from,
    to: range.to,
    currency: ws.currency,
    totals: { sales: sales.length, revenue: r2(revenue), matched, matchRate: sales.length ? matched / sales.length : 0, attributedRevenue: r2(attributed), onlineRevenue: r2(online), offlineRevenue: r2(revenue) },
    byCampaign: [...byCampaign.values()]
      .map((r) => {
        const sp = r.campaignId ? r2(spend.get(r.campaignId) ?? 0) : 0;
        return { ...r, revenue: r2(r.revenue), spend: sp, roas: sp > 0 ? r.revenue / sp : null };
      })
      .sort((a, b) => b.revenue - a.revenue),
    byMatch: [...byMatch.entries()].map(([k, v]) => ({ matchedBy: k as OfflineMatch | "none", sales: v.sales, revenue: r2(v.revenue) })).sort((a, b) => b.revenue - a.revenue),
    byLocation: [...byLocation.entries()].map(([location, v]) => ({ location, ...v, revenue: r2(v.revenue) })).sort((a, b) => b.revenue - a.revenue),
    split: [
      { label: "Online: won leads", revenue: r2(leadsOnline) },
      { label: "Online: Shopify orders", revenue: r2(shop) },
      { label: "Offline: store sales", revenue: r2(revenue) },
    ],
    recent: await toSaleDTOs(sales.slice(0, 50)),
  };
}

/**
 * Offline sales as LTV orders (see shopify-ltv.ts): customers are keyed by their hashed email / phone, or the sale
 * itself when neither was given (a one-sale customer). Amounts are converted with `factor`.
 */
export async function offlineLtvOrders(workspaceId: string, fromAt: Date, toAt: Date, horizonDays: number, factor: (currency: string, at: Date) => number) {
  const select = { id: true, customerKey: true, orderedAt: true, amount: true, currency: true, isFirstSale: true, campaignId: true, platform: true, channel: true } as const;
  const firsts = await prisma.offlineSale.findMany({ where: { workspaceId, isFirstSale: true, orderedAt: { gte: fromAt, lt: toAt } }, select });
  const keys = [...new Set(firsts.map((s) => s.customerKey).filter((k): k is string => !!k))];
  const rest = keys.length
    ? await prisma.offlineSale.findMany({ where: { workspaceId, isFirstSale: false, customerKey: { in: keys }, orderedAt: { gte: fromAt, lt: new Date(toAt.getTime() + horizonDays * DAY) } }, select })
    : [];
  const toLtv = (s: (typeof firsts)[number]) => ({
    customerKey: `offline|${s.customerKey ?? s.id}`,
    orderedAt: s.orderedAt,
    net: num(s.amount) * factor(s.currency, s.orderedAt),
    refunded: 0,
    isFirst: s.isFirstSale,
    campaignId: s.campaignId,
    platform: s.platform as Platform | null,
    channel: s.channel,
  });
  return { firsts: firsts.map(toLtv), all: [...firsts, ...rest].map(toLtv) };
}

// ───────── Settings ─────────

export async function offlineSettings(workspaceId: string) {
  const [s, destinations] = await Promise.all([
    prisma.offlineSaleSettings.findUnique({ where: { workspaceId } }),
    prisma.conversionDestination.findMany({ where: { workspaceId, enabled: true, platform: { in: ["META", "GOOGLE"] } }, select: { platform: true } }),
  ]);
  return {
    updateLeads: s?.updateLeads ?? true,
    sendConversions: s?.sendConversions ?? false,
    sendUnmatched: s?.sendUnmatched ?? false,
    couponCampaigns: (s?.couponCampaigns ?? {}) as Record<string, string>,
    destinations: destinations.map((d) => d.platform as "META" | "GOOGLE"),
  };
}
