-- GA4 + Search Console import (read-only Google sign-in per org, property/site per workspace, daily rows)
-- and the marketing mix model (offline channel spend entered by the team, cached model runs).

-- AlterEnum
ALTER TYPE "DataConnectionKind" ADD VALUE 'GOOGLE_ANALYTICS';

-- CreateTable
CREATE TABLE "search_analytics_links" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "connectionId" TEXT,
    "ga4Property" TEXT,
    "ga4PropertyName" TEXT,
    "ga4Currency" TEXT,
    "gscSiteUrl" TEXT,
    "brandTerms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "syncStatus" TEXT NOT NULL DEFAULT 'idle',
    "lastSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "ga4OldestDay" TEXT,
    "gscOldestDay" TEXT,
    "nextSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "search_analytics_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ga4_daily" (
    "id" BIGSERIAL NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "channelGroup" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "medium" TEXT NOT NULL DEFAULT '',
    "campaign" TEXT NOT NULL DEFAULT '',
    "landingPage" TEXT NOT NULL DEFAULT '',
    "adsQuery" TEXT NOT NULL DEFAULT '',
    "sessions" INTEGER NOT NULL DEFAULT 0,
    "totalUsers" INTEGER NOT NULL DEFAULT 0,
    "engagedSessions" INTEGER NOT NULL DEFAULT 0,
    "keyEvents" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "ga4_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gsc_daily" (
    "id" BIGSERIAL NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL DEFAULT '',
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "position" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "gsc_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mmm_offline_spend" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mmm_offline_spend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mmm_runs" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'leads',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "result" JSONB,
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "mmm_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "search_analytics_links_workspaceId_key" ON "search_analytics_links"("workspaceId");

-- CreateIndex
CREATE INDEX "search_analytics_links_syncStatus_idx" ON "search_analytics_links"("syncStatus");

-- CreateIndex
CREATE INDEX "ga4_daily_workspaceId_kind_date_idx" ON "ga4_daily"("workspaceId", "kind", "date");

-- CreateIndex
CREATE INDEX "gsc_daily_workspaceId_kind_date_idx" ON "gsc_daily"("workspaceId", "kind", "date");

-- CreateIndex
CREATE INDEX "mmm_offline_spend_workspaceId_startDate_idx" ON "mmm_offline_spend"("workspaceId", "startDate");

-- CreateIndex
CREATE INDEX "mmm_runs_workspaceId_createdAt_idx" ON "mmm_runs"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "mmm_runs_status_idx" ON "mmm_runs"("status");

-- AddForeignKey
ALTER TABLE "search_analytics_links" ADD CONSTRAINT "search_analytics_links_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_analytics_links" ADD CONSTRAINT "search_analytics_links_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "data_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ga4_daily" ADD CONSTRAINT "ga4_daily_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gsc_daily" ADD CONSTRAINT "gsc_daily_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mmm_offline_spend" ADD CONSTRAINT "mmm_offline_spend_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mmm_runs" ADD CONSTRAINT "mmm_runs_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
