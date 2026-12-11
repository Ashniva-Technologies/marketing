/**
 * Shopify LTV and true ROAS for a workspace: the report, store settings (discount-code links, opt-in Purchase
 * conversions) and a manual sync. Mounted under the workspace router.
 */
import { createSampleShopifyStore, shopifyLtvReport, syncShopifyStore, updateShopifyStoreSettings, workspaceShopifyStores } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { ltvReportQuery, shopifyStoreSettingsSchema } from "@ashniva/shared";
import { Router } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const shopifyLtvRouter = Router({ mergeParams: true });

shopifyLtvRouter.get("/shopify/ltv", requirePermission("data:view"), async (req, res) => {
  const q = parse(ltvReportQuery, req.query);
  res.json(await shopifyLtvReport(req.workspace!.id, q));
});

shopifyLtvRouter.get("/shopify/stores", requirePermission("data:view"), async (req, res) => {
  res.json({ data: await workspaceShopifyStores(req.workspace!.id) });
});

shopifyLtvRouter.patch("/shopify/stores/:storeId", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(shopifyStoreSettingsSchema, req.body);
  try {
    const store = await updateShopifyStoreSettings(req.workspace!.id, String(req.params.storeId), input);
    if (!store) throw notFound("Store");
    res.json(store);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Unknown campaign")) throw badRequest("Link discount codes to campaigns in this workspace.");
    throw err;
  }
});

/** Brings the store's orders up to date now (the worker also does it every 30 minutes). */
shopifyLtvRouter.post("/shopify/stores/:storeId/sync", requirePermission("integrations:manage"), async (req, res) => {
  const store = await prisma.shopifyStore.findFirst({ where: { id: String(req.params.storeId), adAccount: { workspaceId: req.workspace!.id } }, select: { adAccountId: true } });
  if (!store) throw notFound("Store");
  res.json(await syncShopifyStore(store.adAccountId));
});

/** A sample store with generated orders, so the report can be tried without a real store (removed with the sample data). */
shopifyLtvRouter.post("/shopify/sample-store", requirePermission("integrations:manage"), async (req, res) => {
  const run = await createSampleShopifyStore(req.org!.id, req.workspace!.id, req.userId ?? null);
  res.status(201).json(run);
});
