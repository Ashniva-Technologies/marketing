CREATE TABLE "creative_insights_settings" (
    "workspaceId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "autoTag" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "creative_insights_settings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "creative_taggings" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "adId" TEXT,
    "competitorAdId" TEXT,
    "sourceKey" TEXT NOT NULL,
    "contentHash" TEXT,
    "taxonomyVersion" INTEGER NOT NULL,
    "tags" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "source" TEXT,
    "editedById" TEXT,
    "editedAt" TIMESTAMP(3),
    "model" TEXT,
    "tokensUsed" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "taggedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "creative_taggings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitors" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "website" TEXT,
    "pageIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "searchTerms" TEXT,
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "competitors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitor_ads" (
    "id" TEXT NOT NULL,
    "competitorId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "libraryId" TEXT NOT NULL,
    "pageId" TEXT,
    "pageName" TEXT,
    "bodies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "titles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "descriptions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "captions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startedAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),
    "adCreatedAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "euReach" INTEGER,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "digestedAt" TIMESTAMP(3),

    CONSTRAINT "competitor_ads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "creative_taggings_adId_key" ON "creative_taggings"("adId");

-- CreateIndex
CREATE UNIQUE INDEX "creative_taggings_competitorAdId_key" ON "creative_taggings"("competitorAdId");

-- CreateIndex
CREATE INDEX "creative_taggings_orgId_contentHash_idx" ON "creative_taggings"("orgId", "contentHash");

-- CreateIndex
CREATE INDEX "creative_taggings_workspaceId_status_idx" ON "creative_taggings"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "competitors_workspaceId_name_key" ON "competitors"("workspaceId", "name");

-- CreateIndex
CREATE INDEX "competitor_ads_workspaceId_firstSeenAt_idx" ON "competitor_ads"("workspaceId", "firstSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "competitor_ads_competitorId_libraryId_key" ON "competitor_ads"("competitorId", "libraryId");

-- AddForeignKey
ALTER TABLE "creative_insights_settings" ADD CONSTRAINT "creative_insights_settings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_taggings" ADD CONSTRAINT "creative_taggings_adId_fkey" FOREIGN KEY ("adId") REFERENCES "ads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_taggings" ADD CONSTRAINT "creative_taggings_competitorAdId_fkey" FOREIGN KEY ("competitorAdId") REFERENCES "competitor_ads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitors" ADD CONSTRAINT "competitors_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_ads" ADD CONSTRAINT "competitor_ads_competitorId_fkey" FOREIGN KEY ("competitorId") REFERENCES "competitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

