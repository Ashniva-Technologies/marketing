-- CreateTable
CREATE TABLE "offline_sales" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "importId" TEXT,
    "orderId" TEXT NOT NULL,
    "orderedAt" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "emailHash" TEXT,
    "googleEmailHash" TEXT,
    "phoneHash" TEXT,
    "metaPhoneHash" TEXT,
    "googlePhoneHash" TEXT,
    "gclid" TEXT,
    "fbclid" TEXT,
    "couponCode" TEXT,
    "location" TEXT,
    "source" TEXT NOT NULL,
    "matchedBy" TEXT,
    "matchConfidence" INTEGER NOT NULL DEFAULT 0,
    "leadId" TEXT,
    "campaignId" TEXT,
    "platform" "Platform",
    "channel" TEXT NOT NULL DEFAULT 'unattributed',
    "customerKey" TEXT,
    "isFirstSale" BOOLEAN NOT NULL DEFAULT false,
    "conversionsQueuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "offline_sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offline_sale_imports" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "fileName" TEXT,
    "mappingId" TEXT,
    "rows" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "invalid" INTEGER NOT NULL DEFAULT 0,
    "matched" INTEGER NOT NULL DEFAULT 0,
    "errors" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offline_sale_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offline_sale_mappings" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "dateFormat" TEXT NOT NULL DEFAULT 'auto',
    "sheetUrl" TEXT,
    "sheetEveryHours" INTEGER NOT NULL DEFAULT 0,
    "sheetNextAt" TIMESTAMP(3),
    "sheetLastAt" TIMESTAMP(3),
    "sheetLastError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "offline_sale_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offline_sale_settings" (
    "workspaceId" TEXT NOT NULL,
    "updateLeads" BOOLEAN NOT NULL DEFAULT true,
    "sendConversions" BOOLEAN NOT NULL DEFAULT false,
    "sendUnmatched" BOOLEAN NOT NULL DEFAULT false,
    "couponCampaigns" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "offline_sale_settings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "utm_settings" (
    "workspaceId" TEXT NOT NULL,
    "allowedValues" JSONB NOT NULL DEFAULT '{}',
    "lowercase" BOOLEAN NOT NULL DEFAULT true,
    "separator" TEXT NOT NULL DEFAULT '_',
    "templates" JSONB NOT NULL DEFAULT '[]',
    "allowedDomains" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "utm_settings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "short_links" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'LINK',
    "name" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "utm" JSONB NOT NULL DEFAULT '{}',
    "targetUrl" TEXT NOT NULL,
    "domain" TEXT,
    "location" TEXT,
    "qrOptions" JSONB,
    "logoKey" TEXT,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "lastClickAt" TIMESTAMP(3),
    "createdById" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "short_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "short_link_daily" (
    "linkId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "clicks" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "short_link_daily_pkey" PRIMARY KEY ("linkId","date")
);

-- CreateIndex
CREATE INDEX "offline_sales_workspaceId_orderedAt_idx" ON "offline_sales"("workspaceId", "orderedAt");

-- CreateIndex
CREATE INDEX "offline_sales_workspaceId_customerKey_orderedAt_idx" ON "offline_sales"("workspaceId", "customerKey", "orderedAt");

-- CreateIndex
CREATE INDEX "offline_sales_leadId_idx" ON "offline_sales"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "offline_sales_workspaceId_orderId_key" ON "offline_sales"("workspaceId", "orderId");

-- CreateIndex
CREATE INDEX "offline_sale_imports_workspaceId_createdAt_idx" ON "offline_sale_imports"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "offline_sale_mappings_sheetNextAt_idx" ON "offline_sale_mappings"("sheetNextAt");

-- CreateIndex
CREATE UNIQUE INDEX "offline_sale_mappings_workspaceId_name_key" ON "offline_sale_mappings"("workspaceId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "short_links_code_key" ON "short_links"("code");

-- CreateIndex
CREATE INDEX "short_links_workspaceId_createdAt_idx" ON "short_links"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "offline_sales" ADD CONSTRAINT "offline_sales_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_sales" ADD CONSTRAINT "offline_sales_importId_fkey" FOREIGN KEY ("importId") REFERENCES "offline_sale_imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_sale_imports" ADD CONSTRAINT "offline_sale_imports_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_sale_mappings" ADD CONSTRAINT "offline_sale_mappings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_sale_settings" ADD CONSTRAINT "offline_sale_settings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utm_settings" ADD CONSTRAINT "utm_settings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "short_links" ADD CONSTRAINT "short_links_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "short_link_daily" ADD CONSTRAINT "short_link_daily_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "short_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

