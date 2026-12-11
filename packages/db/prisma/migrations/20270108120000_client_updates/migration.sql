-- Client updates: AI-written summaries to clients (with the fact sheet they came from), milestone alerts, delivery per recipient, and monthly workspace goals.
-- CreateTable
CREATE TABLE "workspace_goals" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "leads" INTEGER,
    "cpl" DECIMAL(14,2),
    "roas" DOUBLE PRECISION,
    "revenue" DECIMAL(14,2),
    "spend" DECIMAL(14,2),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_update_settings" (
    "workspaceId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "frequency" TEXT NOT NULL DEFAULT 'weekly',
    "dayOfWeek" INTEGER NOT NULL DEFAULT 1,
    "dayOfMonth" INTEGER NOT NULL DEFAULT 1,
    "hour" INTEGER NOT NULL DEFAULT 9,
    "minute" INTEGER NOT NULL DEFAULT 0,
    "language" TEXT NOT NULL DEFAULT 'en',
    "reviewMode" TEXT NOT NULL DEFAULT 'review',
    "channels" TEXT[] DEFAULT ARRAY['email']::TEXT[],
    "contacts" JSONB NOT NULL DEFAULT '[]',
    "whatsappAccountId" TEXT,
    "whatsappTemplate" TEXT,
    "whatsappLanguage" TEXT,
    "attachReportId" TEXT,
    "milestones" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "nextRunAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_update_settings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "client_updates" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dedupeKey" TEXT,
    "periodStart" TEXT NOT NULL,
    "periodEnd" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "facts" JSONB NOT NULL,
    "source" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "shortText" TEXT NOT NULL,
    "link" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "createdById" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_update_deliveries" (
    "id" TEXT NOT NULL,
    "updateId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "contactName" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "whatsappMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_update_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workspace_goals_workspaceId_month_key" ON "workspace_goals"("workspaceId", "month");

-- CreateIndex
CREATE INDEX "client_update_settings_enabled_nextRunAt_idx" ON "client_update_settings"("enabled", "nextRunAt");

-- CreateIndex
CREATE INDEX "client_updates_workspaceId_createdAt_idx" ON "client_updates"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "client_updates_workspaceId_kind_createdAt_idx" ON "client_updates"("workspaceId", "kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "client_updates_workspaceId_dedupeKey_key" ON "client_updates"("workspaceId", "dedupeKey");

-- CreateIndex
CREATE INDEX "client_update_deliveries_updateId_idx" ON "client_update_deliveries"("updateId");

-- AddForeignKey
ALTER TABLE "workspace_goals" ADD CONSTRAINT "workspace_goals_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_update_settings" ADD CONSTRAINT "client_update_settings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_updates" ADD CONSTRAINT "client_updates_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_update_deliveries" ADD CONSTRAINT "client_update_deliveries_updateId_fkey" FOREIGN KEY ("updateId") REFERENCES "client_updates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

