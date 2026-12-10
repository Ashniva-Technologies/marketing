-- Incrementality: geo holdout tests and imported conversion lift studies.

-- CreateTable
CREATE TABLE "geo_tests" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "regionLevel" TEXT NOT NULL,
    "testRegions" TEXT[],
    "controlRegions" TEXT[],
    "campaignIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "metric" TEXT NOT NULL DEFAULT 'leads',
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "preDays" INTEGER NOT NULL DEFAULT 28,
    "applyMode" TEXT NOT NULL DEFAULT 'auto',
    "actions" JSONB NOT NULL DEFAULT '[]',
    "result" JSONB,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "geo_tests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lift_studies" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" "Platform" NOT NULL DEFAULT 'META',
    "studyId" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "campaigns" TEXT,
    "testConversions" DOUBLE PRECISION,
    "controlConversions" DOUBLE PRECISION,
    "testSize" DOUBLE PRECISION,
    "controlSize" DOUBLE PRECISION,
    "incrementalConversions" DOUBLE PRECISION,
    "liftPct" DOUBLE PRECISION,
    "lowPct" DOUBLE PRECISION,
    "highPct" DOUBLE PRECISION,
    "confidencePct" DOUBLE PRECISION,
    "attributedConversions" DOUBLE PRECISION,
    "spend" DOUBLE PRECISION,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lift_studies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "geo_tests_workspaceId_createdAt_idx" ON "geo_tests"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "geo_tests_status_endDate_idx" ON "geo_tests"("status", "endDate");

-- CreateIndex
CREATE INDEX "lift_studies_workspaceId_startDate_idx" ON "lift_studies"("workspaceId", "startDate");

-- AddForeignKey
ALTER TABLE "geo_tests" ADD CONSTRAINT "geo_tests_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lift_studies" ADD CONSTRAINT "lift_studies_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
