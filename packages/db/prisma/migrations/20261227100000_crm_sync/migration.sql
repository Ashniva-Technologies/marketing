-- CreateEnum
CREATE TYPE "CrmProvider" AS ENUM ('HUBSPOT', 'ZOHO', 'SALESFORCE', 'LEADSQUARED');

-- CreateTable
CREATE TABLE "crm_connections" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" "CrmProvider" NOT NULL,
    "externalAccountId" TEXT NOT NULL,
    "externalAccountName" TEXT,
    "accessTokenEnc" TEXT,
    "refreshTokenEnc" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "credentialsEnc" TEXT,
    "apiBase" TEXT,
    "authBase" TEXT,
    "status" "ConnectionStatus" NOT NULL DEFAULT 'ACTIVE',
    "pushEnabled" BOOLEAN NOT NULL DEFAULT true,
    "pullEnabled" BOOLEAN NOT NULL DEFAULT true,
    "stageMap" JSONB NOT NULL DEFAULT '{}',
    "valueField" TEXT,
    "webhookKey" TEXT NOT NULL,
    "webhookSecretEnc" TEXT,
    "webhookChannelId" TEXT,
    "webhookExpiresAt" TIMESTAMP(3),
    "pullCursor" TIMESTAMP(3),
    "pushSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pullRequestedAt" TIMESTAMP(3),
    "lastPulledAt" TIMESTAMP(3),
    "lastPushedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "failuresInRow" INTEGER NOT NULL DEFAULT 0,
    "pausedAt" TIMESTAMP(3),
    "pauseReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_lead_links" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "contactId" TEXT,
    "dealId" TEXT,
    "crmModifiedAt" TIMESTAMP(3),
    "lastStage" TEXT,
    "pushedAt" TIMESTAMP(3),
    "pulledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_lead_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_sync_logs" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "direction" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "leadId" TEXT,
    "externalId" TEXT,
    "message" TEXT,

    CONSTRAINT "crm_sync_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crm_connections_webhookKey_key" ON "crm_connections"("webhookKey");

-- CreateIndex
CREATE INDEX "crm_connections_provider_externalAccountId_idx" ON "crm_connections"("provider", "externalAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "crm_connections_workspaceId_provider_key" ON "crm_connections"("workspaceId", "provider");

-- CreateIndex
CREATE INDEX "crm_lead_links_connectionId_dealId_idx" ON "crm_lead_links"("connectionId", "dealId");

-- CreateIndex
CREATE INDEX "crm_lead_links_connectionId_contactId_idx" ON "crm_lead_links"("connectionId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "crm_lead_links_connectionId_leadId_key" ON "crm_lead_links"("connectionId", "leadId");

-- CreateIndex
CREATE UNIQUE INDEX "crm_lead_links_connectionId_externalId_key" ON "crm_lead_links"("connectionId", "externalId");

-- CreateIndex
CREATE INDEX "crm_sync_logs_connectionId_createdAt_idx" ON "crm_sync_logs"("connectionId", "createdAt");

-- AddForeignKey
ALTER TABLE "crm_connections" ADD CONSTRAINT "crm_connections_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_lead_links" ADD CONSTRAINT "crm_lead_links_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "crm_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_lead_links" ADD CONSTRAINT "crm_lead_links_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_sync_logs" ADD CONSTRAINT "crm_sync_logs_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "crm_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

