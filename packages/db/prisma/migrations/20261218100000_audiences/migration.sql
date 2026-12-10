-- AlterEnum
ALTER TYPE "ConversionStatus" ADD VALUE 'SENDING';

-- AlterTable
ALTER TABLE "conversion_events" ADD COLUMN "claimedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ad_audiences" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "preset" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "definition" JSONB NOT NULL DEFAULT '{}',
    "platform" "Platform" NOT NULL,
    "adAccountId" TEXT NOT NULL,
    "externalId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "privacyAckAt" TIMESTAMP(3),
    "size" INTEGER NOT NULL DEFAULT 0,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncStatus" TEXT,
    "lastSyncError" TEXT,
    "pausedAt" TIMESTAMP(3),
    "pauseReason" TEXT,
    "failuresInRow" INTEGER NOT NULL DEFAULT 0,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_audiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_audience_members" (
    "audienceId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "emailHash" TEXT,
    "phoneHash" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_audience_members_pkey" PRIMARY KEY ("audienceId","key")
);

-- CreateTable
CREATE TABLE "ad_audience_syncs" (
    "id" TEXT NOT NULL,
    "audienceId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "added" INTEGER NOT NULL DEFAULT 0,
    "removed" INTEGER NOT NULL DEFAULT 0,
    "size" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ad_audience_syncs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ad_audiences_workspaceId_preset_platform_adAccountId_key" ON "ad_audiences"("workspaceId", "preset", "platform", "adAccountId");

-- CreateIndex
CREATE INDEX "ad_audience_syncs_audienceId_startedAt_idx" ON "ad_audience_syncs"("audienceId", "startedAt");

-- AddForeignKey
ALTER TABLE "ad_audiences" ADD CONSTRAINT "ad_audiences_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_audience_members" ADD CONSTRAINT "ad_audience_members_audienceId_fkey" FOREIGN KEY ("audienceId") REFERENCES "ad_audiences"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_audience_syncs" ADD CONSTRAINT "ad_audience_syncs_audienceId_fkey" FOREIGN KEY ("audienceId") REFERENCES "ad_audiences"("id") ON DELETE CASCADE ON UPDATE CASCADE;
