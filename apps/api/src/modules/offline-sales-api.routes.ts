/**
 * Developer API (Zapier / Make / a POS): record offline sales.
 *   POST /api/v1/workspaces/:workspaceId/offline-sales   one sale, or { sales: [...] } up to 500
 * Same key check as the rest of the Developer API (Agency plan, Authorization: Bearer ak_live_…). Same import as a
 * file upload: duplicates by order_id are skipped, sales are matched, matched leads become Won (audit "via API key"),
 * and conversions go out when the workspace turned that on.
 */
import { importOfflineSales, OfflineSalesError, readSalesRows } from "@ashniva/core";
import { apiOfflineSaleSchema, apiOfflineSalesSchema, type OfflineSaleMapping } from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { HttpError, parse } from "../lib/errors";
import { authed, caller, workspaceOf } from "./integrations-api.routes";

export const offlineSalesApiRouter = Router();

const API_MAPPING: OfflineSaleMapping = {
  orderId: "order_id",
  orderedAt: "ordered_at",
  amount: "amount",
  currency: "currency",
  email: "email",
  phone: "phone",
  gclid: "gclid",
  fbclid: "fbclid",
  couponCode: "coupon_code",
  location: "location",
};

offlineSalesApiRouter.post("/workspaces/:workspaceId/offline-sales", ...authed, async (req, res) => {
  const body = parse(apiOfflineSalesSchema, req.body);
  const sales: z.infer<typeof apiOfflineSaleSchema>[] = "sales" in body ? body.sales : [body];
  const ws = await workspaceOf(req);
  const { org, key } = caller(req);
  try {
    const read = await readSalesRows(ws.id, { headers: Object.values(API_MAPPING) as string[], rows: sales as Record<string, unknown>[] }, API_MAPPING, "auto", 1);
    const result = await importOfflineSales({ orgId: org.id, workspaceId: ws.id, source: "API", fileName: `API key ${key.name}`, via: `API key ${key.name}`, ip: req.ip ?? null }, read);
    res.status(result.created ? 201 : 200).json({
      import_id: result.importId,
      created: result.created,
      duplicates: result.duplicates,
      invalid: result.invalid,
      matched: result.matched,
      leads_won: result.leadsWon,
      conversions_queued: result.conversionsQueued,
      errors: result.errors.map((e) => ({ index: e.row - 1, message: e.message })),
    });
  } catch (err) {
    if (err instanceof OfflineSalesError) throw new HttpError(422, "VALIDATION_ERROR", err.message);
    throw err;
  }
});
