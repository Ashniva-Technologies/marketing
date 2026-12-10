/**
 * Offline sales: import store / POS sales from CSV or XLSX (column mapping, preview, saved mappings, Google Sheet
 * pulls), settings (lead updates, sending to Meta / Google, coupon codes) and the report.
 * Mounted under /api/workspaces/:workspaceId. Seeing: data:view. Importing: leads:manage (it marks leads Won).
 * Sending to ad platforms and coupon links: integrations:manage.
 */
import {
  audit,
  fetchGoogleSheet,
  googleSheetCsvUrl,
  importOfflineSales,
  offlineSalesReport,
  offlineSettings,
  OfflineSalesError,
  parseSalesFile,
  previewOfflineSales,
  pullOfflineSheet,
  readSalesRows,
} from "@ashniva/core";
import { prisma, Prisma, type OfflineSaleMapping as MappingRow } from "@ashniva/db";
import {
  dateRangeQuery,
  offlineImportOptionsSchema,
  offlineSavedMappingSchema,
  offlineSettingsSchema,
  suggestOfflineMapping,
  type OfflineImportDTO,
  type OfflineParseDTO,
  type OfflineSaleMapping,
  type OfflineSavedMappingDTO,
  type SaleDateFormat,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import multer from "multer";
import { badRequest, conflict, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const offlineSalesRouter = Router({ mergeParams: true });

const fileUpload = multer({ storage: multer.memoryStorage(), defParamCharset: "utf8", limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 } });

async function tableOf(req: Request) {
  if (!req.file) throw badRequest("Choose a CSV or Excel (.xlsx) file.");
  try {
    return await parseSalesFile(req.file.buffer);
  } catch (err) {
    if (err instanceof OfflineSalesError) throw badRequest(err.message);
    throw err;
  }
}

const kindOf = (name: string | undefined) => (/\.xlsx$/i.test(name ?? "") ? "XLSX" : "CSV");

/** The options travel as one JSON form field next to the file. */
function optionsOf(req: Request) {
  let raw: unknown = {};
  try {
    raw = JSON.parse(String(req.body?.options ?? "{}"));
  } catch {
    throw badRequest("The import options aren't valid JSON.");
  }
  return parse(offlineImportOptionsSchema, raw);
}

const toMapping = (m: MappingRow): OfflineSavedMappingDTO => ({
  id: m.id,
  name: m.name,
  mapping: m.mapping as OfflineSaleMapping,
  dateFormat: m.dateFormat as SaleDateFormat,
  sheetUrl: m.sheetUrl,
  sheetEveryHours: m.sheetEveryHours,
  sheetLastAt: m.sheetLastAt?.toISOString() ?? null,
  sheetNextAt: m.sheetNextAt?.toISOString() ?? null,
  sheetLastError: m.sheetLastError,
});

offlineSalesRouter.get("/offline-sales/report", requirePermission("data:view"), async (req, res) => {
  const q = parse(dateRangeQuery, req.query);
  if (Date.parse(q.to) - Date.parse(q.from) > 3 * 366 * 86_400_000) throw badRequest("Pick a range of at most three years.");
  res.json(await offlineSalesReport(req.workspace!.id, q));
});

offlineSalesRouter.get("/offline-sales/imports", requirePermission("data:view"), async (req, res) => {
  const rows = await prisma.offlineSaleImport.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: { createdAt: "desc" }, take: 20 });
  res.json(rows.map((r): OfflineImportDTO => ({ id: r.id, source: r.source, fileName: r.fileName, rows: r.rows, created: r.created, duplicates: r.duplicates, invalid: r.invalid, matched: r.matched, createdAt: r.createdAt.toISOString() })));
});

/** Step 1: the file's columns, first rows and a suggested mapping. */
offlineSalesRouter.post("/offline-sales/parse", requirePermission("leads:manage"), fileUpload.single("file"), async (req, res) => {
  const table = await tableOf(req);
  if (!table.rows.length) throw badRequest("The file has no rows under the header.");
  const sample = table.rows.slice(0, 5).map((r) => Object.fromEntries(table.headers.map((h) => [h, r[h] instanceof Date ? (r[h] as Date).toISOString().slice(0, 19).replace("T", " ") : String(r[h] ?? "")])));
  res.json({ fileName: req.file!.originalname, headers: table.headers, sample, rows: table.rows.length, suggested: suggestOfflineMapping(table.headers) } satisfies OfflineParseDTO);
});

/** Step 2: what the import would do (validation, duplicates, first matches). Saves nothing. */
offlineSalesRouter.post("/offline-sales/preview", requirePermission("leads:manage"), fileUpload.single("file"), async (req, res) => {
  const table = await tableOf(req);
  const opts = optionsOf(req);
  try {
    const read = await readSalesRows(req.workspace!.id, table, opts.mapping, opts.dateFormat);
    res.json(await previewOfflineSales(req.workspace!.id, read));
  } catch (err) {
    if (err instanceof OfflineSalesError) throw badRequest(err.message);
    throw err;
  }
});

/** Step 3: import (duplicates by order number are skipped). Optionally saves the mapping. */
offlineSalesRouter.post("/offline-sales/import", requirePermission("leads:manage"), fileUpload.single("file"), async (req, res) => {
  const table = await tableOf(req);
  const opts = optionsOf(req);
  const workspaceId = req.workspace!.id;
  let mappingId: string | null = null;
  if (opts.saveAs) {
    const saved = await prisma.offlineSaleMapping.upsert({
      where: { workspaceId_name: { workspaceId, name: opts.saveAs } },
      create: { workspaceId, name: opts.saveAs, mapping: opts.mapping, dateFormat: opts.dateFormat, createdById: req.userId ?? null },
      update: { mapping: opts.mapping, dateFormat: opts.dateFormat },
    });
    mappingId = saved.id;
  }
  try {
    const read = await readSalesRows(workspaceId, table, opts.mapping, opts.dateFormat);
    const result = await importOfflineSales({ orgId: req.org!.id, workspaceId, userId: req.userId ?? null, ip: req.ip ?? null, source: kindOf(req.file!.originalname), fileName: req.file!.originalname.slice(0, 200), mappingId }, read);
    res.json(result);
  } catch (err) {
    if (err instanceof OfflineSalesError) throw badRequest(err.message);
    throw err;
  }
});

// ───────── Saved mappings and Google Sheets ─────────

offlineSalesRouter.get("/offline-sales/mappings", requirePermission("data:view"), async (req, res) => {
  const rows = await prisma.offlineSaleMapping.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: { name: "asc" } });
  res.json(rows.map(toMapping));
});

function sheetFields(input: { sheetUrl?: string | null; sheetEveryHours: number }) {
  const url = input.sheetUrl?.trim() || null;
  if (url && !googleSheetCsvUrl(url)) throw badRequest("Use a Google Sheets link (docs.google.com/spreadsheets/…).");
  if (!url && input.sheetEveryHours > 0) throw badRequest("Add the sheet's link to pull it on a schedule.");
  return { sheetUrl: url, sheetEveryHours: url ? input.sheetEveryHours : 0, sheetNextAt: url && input.sheetEveryHours > 0 ? new Date() : null };
}

offlineSalesRouter.post("/offline-sales/mappings", requirePermission("leads:manage"), async (req, res) => {
  const input = parse(offlineSavedMappingSchema, req.body);
  if (!input.mapping.orderId || !input.mapping.orderedAt || !input.mapping.amount) throw badRequest("Pick the columns for order number, date and amount.");
  try {
    const row = await prisma.offlineSaleMapping.create({
      data: { workspaceId: req.workspace!.id, name: input.name, mapping: input.mapping, dateFormat: input.dateFormat, ...sheetFields(input), createdById: req.userId ?? null },
    });
    await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "offline_sales.mapping_saved", entityType: "offline_sales", entityId: row.id, entityName: row.name, ip: req.ip });
    res.status(201).json(toMapping(row));
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw conflict("A mapping with that name exists already.");
    throw err;
  }
});

async function mappingOf(req: Request) {
  const m = await prisma.offlineSaleMapping.findFirst({ where: { id: String(req.params.mappingId), workspaceId: req.workspace!.id } });
  if (!m) throw notFound("Mapping");
  return m;
}

offlineSalesRouter.patch("/offline-sales/mappings/:mappingId", requirePermission("leads:manage"), async (req, res) => {
  const m = await mappingOf(req);
  const input = parse(offlineSavedMappingSchema, { name: m.name, mapping: m.mapping, dateFormat: m.dateFormat, sheetUrl: m.sheetUrl, sheetEveryHours: m.sheetEveryHours, ...req.body });
  const row = await prisma.offlineSaleMapping.update({ where: { id: m.id }, data: { name: input.name, mapping: input.mapping, dateFormat: input.dateFormat, ...sheetFields(input) } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "offline_sales.mapping_saved", entityType: "offline_sales", entityId: row.id, entityName: row.name, ip: req.ip });
  res.json(toMapping(row));
});

offlineSalesRouter.delete("/offline-sales/mappings/:mappingId", requirePermission("leads:manage"), async (req, res) => {
  const m = await mappingOf(req);
  await prisma.offlineSaleMapping.delete({ where: { id: m.id } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "offline_sales.mapping_deleted", entityType: "offline_sales", entityId: m.id, entityName: m.name, ip: req.ip });
  res.status(204).end();
});

/** Pull the mapping's Google Sheet now. */
offlineSalesRouter.post("/offline-sales/mappings/:mappingId/pull", requirePermission("leads:manage"), async (req, res) => {
  const m = await mappingOf(req);
  if (!m.sheetUrl) throw badRequest("This mapping has no sheet link.");
  const result = await pullOfflineSheet(m.id);
  if ("error" in result) throw badRequest(result.error);
  res.json(result);
});

/** Reads a sheet's columns, to map them before saving. */
offlineSalesRouter.post("/offline-sales/sheet-columns", requirePermission("leads:manage"), async (req, res) => {
  const url = String(req.body?.url ?? "");
  try {
    const table = await fetchGoogleSheet(url);
    res.json({ fileName: "Google Sheet", headers: table.headers, sample: table.rows.slice(0, 5).map((r) => Object.fromEntries(table.headers.map((h) => [h, String(r[h] ?? "")]))), rows: table.rows.length, suggested: suggestOfflineMapping(table.headers) } satisfies OfflineParseDTO);
  } catch (err) {
    if (err instanceof OfflineSalesError) throw badRequest(err.message);
    throw err;
  }
});

// ───────── Settings ─────────

offlineSalesRouter.get("/offline-sales/settings", requirePermission("data:view"), async (req, res) => {
  res.json(await offlineSettings(req.workspace!.id));
});

offlineSalesRouter.patch("/offline-sales/settings", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(offlineSettingsSchema, req.body);
  const workspaceId = req.workspace!.id;
  if (input.couponCampaigns) {
    const ids = [...new Set(Object.values(input.couponCampaigns))];
    const found = await prisma.campaign.count({ where: { id: { in: ids }, adAccount: { workspaceId } } });
    if (found !== ids.length) throw badRequest("A coupon is linked to a campaign that isn't in this workspace.");
  }
  const before = await offlineSettings(workspaceId);
  const coupons = input.couponCampaigns ? Object.fromEntries(Object.entries(input.couponCampaigns).map(([k, v]) => [k.toUpperCase(), v])) : undefined;
  const data = { ...input, ...(coupons ? { couponCampaigns: coupons } : {}) };
  await prisma.offlineSaleSettings.upsert({ where: { workspaceId }, create: { workspaceId, ...data }, update: data });
  const after = await offlineSettings(workspaceId);
  const changes = Object.fromEntries((["updateLeads", "sendConversions", "sendUnmatched", "couponCampaigns"] as const).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])).map((k) => [k, { from: before[k], to: after[k] }]));
  if (Object.keys(changes).length) await audit({ orgId: req.org!.id, workspaceId, userId: req.userId, action: "offline_sales.settings_changed", entityType: "offline_sales", entityId: workspaceId, entityName: "Offline sales", changes, ip: req.ip });
  res.json(after);
});
