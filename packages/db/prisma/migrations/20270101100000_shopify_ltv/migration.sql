-- CreateTable
CREATE TABLE "shopify_stores" (
    "id" TEXT NOT NULL,
    "adAccountId" TEXT NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "ordersCursorAt" TIMESTAMP(3),
    "ordersSynced" INTEGER NOT NULL DEFAULT 0,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "webhooksAt" TIMESTAMP(3),
    "webhookError" TEXT,
    "discountCampaigns" JSONB NOT NULL DEFAULT '{}',
    "sendPurchases" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shopify_stores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shopify_orders" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "name" TEXT,
    "customerKey" TEXT,
    "emailHash" TEXT,
    "orderedAt" TIMESTAMP(3) NOT NULL,
    "shopUpdatedAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "test" BOOLEAN NOT NULL DEFAULT false,
    "currency" TEXT NOT NULL,
    "totalPrice" DECIMAL(14,2) NOT NULL,
    "refundedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "refunds" JSONB NOT NULL DEFAULT '{}',
    "financialStatus" TEXT,
    "sourceName" TEXT,
    "landingUrl" TEXT,
    "referrerUrl" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "utmTerm" TEXT,
    "clickIdType" TEXT,
    "clickId" TEXT,
    "discountCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "platform" "Platform",
    "campaignId" TEXT,
    "attributedBy" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'unattributed',
    "isFirstOrder" BOOLEAN NOT NULL DEFAULT false,
    "purchaseQueuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shopify_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shopify_webhook_receipts" (
    "webhookId" TEXT NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shopify_webhook_receipts_pkey" PRIMARY KEY ("webhookId")
);

-- CreateIndex
CREATE UNIQUE INDEX "shopify_stores_adAccountId_key" ON "shopify_stores"("adAccountId");

-- CreateIndex
CREATE INDEX "shopify_stores_shopDomain_idx" ON "shopify_stores"("shopDomain");

-- CreateIndex
CREATE UNIQUE INDEX "shopify_orders_storeId_externalId_key" ON "shopify_orders"("storeId", "externalId");

-- CreateIndex
CREATE INDEX "shopify_orders_storeId_orderedAt_idx" ON "shopify_orders"("storeId", "orderedAt");

-- CreateIndex
CREATE INDEX "shopify_orders_storeId_customerKey_orderedAt_idx" ON "shopify_orders"("storeId", "customerKey", "orderedAt");

-- CreateIndex
CREATE INDEX "shopify_orders_storeId_isFirstOrder_orderedAt_idx" ON "shopify_orders"("storeId", "isFirstOrder", "orderedAt");

-- CreateIndex
CREATE INDEX "shopify_webhook_receipts_receivedAt_idx" ON "shopify_webhook_receipts"("receivedAt");

-- AddForeignKey
ALTER TABLE "shopify_stores" ADD CONSTRAINT "shopify_stores_adAccountId_fkey" FOREIGN KEY ("adAccountId") REFERENCES "ad_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shopify_orders" ADD CONSTRAINT "shopify_orders_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "shopify_stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
