-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "crmId" TEXT,
ADD COLUMN     "leadSourceId" TEXT,
ALTER COLUMN "connectionId" DROP NOT NULL,
ALTER COLUMN "platform" DROP NOT NULL;

-- CreateTable
CREATE TABLE "lead_sources" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyPrefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReceivedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "lead_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_source_requests" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT NOT NULL,
    "reference" TEXT,
    "message" TEXT,

    CONSTRAINT "lead_source_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lead_sources_keyHash_key" ON "lead_sources"("keyHash");

-- CreateIndex
CREATE INDEX "lead_sources_workspaceId_idx" ON "lead_sources"("workspaceId");

-- CreateIndex
CREATE INDEX "lead_source_requests_sourceId_createdAt_idx" ON "lead_source_requests"("sourceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "leads_leadSourceId_crmId_key" ON "leads"("leadSourceId", "crmId");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_leadSourceId_fkey" FOREIGN KEY ("leadSourceId") REFERENCES "lead_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_sources" ADD CONSTRAINT "lead_sources_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_source_requests" ADD CONSTRAINT "lead_source_requests_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "lead_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
