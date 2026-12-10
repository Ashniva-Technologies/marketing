-- AlterTable
ALTER TABLE "site_properties" ADD COLUMN "callMainNumber" TEXT,
ADD COLUMN "callSelector" TEXT,
ADD COLUMN "callTokenHash" TEXT;

-- CreateTable
CREATE TABLE "site_call_numbers" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "label" TEXT,
    "matchSource" TEXT,
    "matchCampaign" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "site_call_numbers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_call_assignments" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "numberId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_call_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_calls" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "calledAt" TIMESTAMP(3) NOT NULL,
    "fromMasked" TEXT,
    "toNumber" TEXT,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "answered" BOOLEAN NOT NULL DEFAULT false,
    "visitorId" TEXT,
    "sessionId" TEXT,
    "leadId" TEXT,

    CONSTRAINT "site_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "site_properties_callTokenHash_key" ON "site_properties"("callTokenHash");

-- CreateIndex
CREATE INDEX "site_call_numbers_propertyId_idx" ON "site_call_numbers"("propertyId");

-- CreateIndex
CREATE INDEX "site_call_assignments_numberId_createdAt_idx" ON "site_call_assignments"("numberId", "createdAt");

-- CreateIndex
CREATE INDEX "site_call_assignments_createdAt_idx" ON "site_call_assignments"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "site_call_assignments_propertyId_sessionId_key" ON "site_call_assignments"("propertyId", "sessionId");

-- CreateIndex
CREATE INDEX "site_calls_propertyId_calledAt_idx" ON "site_calls"("propertyId", "calledAt");

-- CreateIndex
CREATE UNIQUE INDEX "site_calls_propertyId_externalId_key" ON "site_calls"("propertyId", "externalId");

-- AddForeignKey
ALTER TABLE "site_call_numbers" ADD CONSTRAINT "site_call_numbers_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_call_assignments" ADD CONSTRAINT "site_call_assignments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_call_assignments" ADD CONSTRAINT "site_call_assignments_numberId_fkey" FOREIGN KEY ("numberId") REFERENCES "site_call_numbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_calls" ADD CONSTRAINT "site_calls_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
