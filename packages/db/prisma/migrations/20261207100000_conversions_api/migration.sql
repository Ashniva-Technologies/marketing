-- CreateEnum
CREATE TYPE "ConversionStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "conversion_destinations" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "platform" "Platform" NOT NULL,
    "connectionId" TEXT,
    "datasetId" TEXT NOT NULL,
    "datasetName" TEXT,
    "tokenEnc" TEXT,
    "testEventCode" TEXT,
    "mappings" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "privacyAckAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "pauseReason" TEXT,
    "failuresInRow" INTEGER NOT NULL DEFAULT 0,
    "lastTestAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversion_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversion_events" (
    "id" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "leadId" TEXT,
    "stage" "LeadStatus" NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "eventTime" TIMESTAMP(3) NOT NULL,
    "status" "ConversionStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "payload" JSONB,
    "response" JSONB,
    "matchKeys" TEXT[],
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "durationMs" INTEGER,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversion_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conversion_destinations_workspaceId_platform_key" ON "conversion_destinations"("workspaceId", "platform");

-- CreateIndex
CREATE INDEX "conversion_events_workspaceId_createdAt_idx" ON "conversion_events"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "conversion_events_status_createdAt_idx" ON "conversion_events"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "conversion_events_destinationId_eventId_key" ON "conversion_events"("destinationId", "eventId");

-- AddForeignKey
ALTER TABLE "conversion_destinations" ADD CONSTRAINT "conversion_destinations_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversion_destinations" ADD CONSTRAINT "conversion_destinations_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "platform_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversion_events" ADD CONSTRAINT "conversion_events_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "conversion_destinations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
