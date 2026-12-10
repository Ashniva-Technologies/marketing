/**
 * Shopify webhooks (orders/create, orders/updated, refunds/create and the mandatory privacy topics), mounted at
 * /api/webhooks/shopify before the JSON parser: the HMAC is over the raw body.
 * https://shopify.dev/docs/apps/build/webhooks/subscribe/https#step-5-verify-the-webhook
 */
import { connectors, handleShopifyWebhook } from "@ashniva/core";
import { verifyShopifyWebhook, type ShopifyConnector } from "@ashniva/connectors";
import express, { Router } from "express";
import { logger } from "../lib/logger";

export const shopifyWebhooksRouter = Router();
shopifyWebhooksRouter.use(express.raw({ type: () => true, limit: "2mb" }));

shopifyWebhooksRouter.post("/", async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const secret = (connectors().get("SHOPIFY") as unknown as ShopifyConnector).webhookSecret();
  if (!verifyShopifyWebhook(raw, req.get("x-shopify-hmac-sha256"), secret)) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Invalid webhook signature." } });
    return;
  }
  const topic = req.get("x-shopify-topic") ?? "";
  const shopDomain = req.get("x-shopify-shop-domain") ?? "";
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw.toString("utf8")) as Record<string, unknown>;
  } catch {
    res.status(400).json({ error: { code: "BAD_REQUEST", message: "The body is not JSON." } });
    return;
  }
  if (!topic || !shopDomain || !body || typeof body !== "object") {
    res.status(400).json({ error: { code: "BAD_REQUEST", message: "Missing Shopify topic or shop domain." } });
    return;
  }
  try {
    const outcome = await handleShopifyWebhook({ topic, shopDomain, webhookId: req.get("x-shopify-webhook-id") ?? null, body });
    res.status(200).json({ ok: true, outcome });
  } catch (err) {
    // A 5xx makes Shopify retry (it retries for 48 hours).
    logger.error({ err, topic, shopDomain }, "Shopify webhook failed");
    res.status(500).json({ error: { code: "INTERNAL", message: "Couldn't apply the webhook." } });
  }
});
