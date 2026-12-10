-- CreateTable
CREATE TABLE "call_providers" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountSid" TEXT NOT NULL,
    "apiKey" TEXT,
    "secretEnc" TEXT NOT NULL,
    "apiHost" TEXT,
    "webhookTokenHash" TEXT NOT NULL,
    "allowedIps" TEXT,
    "forwardTo" TEXT,
    "recordCalls" BOOLEAN NOT NULL DEFAULT true,
    "aiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "qualifyLeads" BOOLEAN NOT NULL DEFAULT true,
    "missedCallAlert" BOOLEAN NOT NULL DEFAULT true,
    "lastWebhookAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "call_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_tracking_numbers" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "numberKey" TEXT NOT NULL,
    "label" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'source',
    "platform" "Platform",
    "campaignId" TEXT,
    "utmSource" TEXT,
    "utmCampaign" TEXT,
    "propertyId" TEXT,
    "siteNumberId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "call_tracking_numbers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calls" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "trackingNumberId" TEXT,
    "fromNumber" TEXT,
    "toNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ringing',
    "answered" BOOLEAN NOT NULL DEFAULT false,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "recordingUrl" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "leadId" TEXT,
    "newLead" BOOLEAN NOT NULL DEFAULT false,
    "platform" "Platform",
    "campaignId" TEXT,
    "campaignName" TEXT,
    "sourceLabel" TEXT,
    "propertyId" TEXT,
    "sessionId" TEXT,
    "visitorId" TEXT,
    "clickId" TEXT,
    "clickIdType" TEXT,
    "missedAlertAt" TIMESTAMP(3),
    "aiStatus" TEXT NOT NULL DEFAULT 'none',
    "aiAttempts" INTEGER NOT NULL DEFAULT 0,
    "aiError" TEXT,
    "transcript" TEXT,
    "intent" TEXT,
    "qualified" BOOLEAN,
    "summary" TEXT,
    "sentiment" TEXT,
    "outcome" TEXT,
    "nextStep" TEXT,
    "scoredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "call_providers_workspaceId_key" ON "call_providers"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "call_providers_webhookTokenHash_key" ON "call_providers"("webhookTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "call_tracking_numbers_siteNumberId_key" ON "call_tracking_numbers"("siteNumberId");

-- CreateIndex
CREATE INDEX "call_tracking_numbers_workspaceId_numberKey_idx" ON "call_tracking_numbers"("workspaceId", "numberKey");

-- CreateIndex
CREATE INDEX "calls_workspaceId_startedAt_idx" ON "calls"("workspaceId", "startedAt");

-- CreateIndex
CREATE INDEX "calls_leadId_idx" ON "calls"("leadId");

-- CreateIndex
CREATE INDEX "calls_aiStatus_updatedAt_idx" ON "calls"("aiStatus", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "calls_workspaceId_provider_externalId_key" ON "calls"("workspaceId", "provider", "externalId");

-- AddForeignKey
ALTER TABLE "call_providers" ADD CONSTRAINT "call_providers_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_tracking_numbers" ADD CONSTRAINT "call_tracking_numbers_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

