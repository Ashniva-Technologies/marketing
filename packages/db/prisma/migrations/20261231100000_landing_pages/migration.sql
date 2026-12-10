-- Landing pages and forms, phone codes, partial form capture and Google Consent Mode settings

-- AlterTable
ALTER TABLE "leads" ADD COLUMN "isPartial" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "verifiedPhoneAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "site_properties" ADD COLUMN "partialCapture" TEXT NOT NULL DEFAULT 'off',
ADD COLUMN "consentMode" TEXT NOT NULL DEFAULT 'off';

-- CreateTable
CREATE TABLE "landing_sites" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "landing_sites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "landing_pages" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "propertyId" TEXT,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "content" JSONB NOT NULL,
    "published" JSONB,
    "publishedAt" TIMESTAMP(3),
    "submissions" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "landing_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "landing_domains" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "homePageId" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "landing_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_otps" (
    "id" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "codeHash" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "tokenHash" TEXT,
    "usedAt" TIMESTAMP(3),
    "ipHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "form_otps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "landing_sites_workspaceId_key" ON "landing_sites"("workspaceId");
CREATE UNIQUE INDEX "landing_sites_slug_key" ON "landing_sites"("slug");
CREATE INDEX "landing_pages_propertyId_idx" ON "landing_pages"("propertyId");
CREATE UNIQUE INDEX "landing_pages_workspaceId_slug_key" ON "landing_pages"("workspaceId", "slug");
CREATE UNIQUE INDEX "landing_domains_host_key" ON "landing_domains"("host");
CREATE INDEX "landing_domains_workspaceId_idx" ON "landing_domains"("workspaceId");
CREATE UNIQUE INDEX "form_otps_tokenHash_key" ON "form_otps"("tokenHash");
CREATE INDEX "form_otps_phone_createdAt_idx" ON "form_otps"("phone", "createdAt");
CREATE INDEX "form_otps_ipHash_createdAt_idx" ON "form_otps"("ipHash", "createdAt");

-- AddForeignKey
ALTER TABLE "landing_sites" ADD CONSTRAINT "landing_sites_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "landing_domains" ADD CONSTRAINT "landing_domains_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "form_otps" ADD CONSTRAINT "form_otps_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "landing_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
