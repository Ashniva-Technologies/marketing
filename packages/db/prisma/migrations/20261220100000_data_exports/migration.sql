-- CreateEnum
CREATE TYPE "DataConnectionKind" AS ENUM ('GOOGLE_EXPORT');

-- CreateEnum
CREATE TYPE "DataExportKind" AS ENUM ('GOOGLE_SHEETS', 'BIGQUERY');

-- CreateTable
CREATE TABLE "data_connections" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "kind" "DataConnectionKind" NOT NULL,
    "externalUserId" TEXT NOT NULL,
    "externalUserName" TEXT,
    "accessTokenEnc" TEXT,
    "refreshTokenEnc" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "scopes" TEXT[],
    "status" "ConnectionStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "data_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_exports" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" "DataExportKind" NOT NULL,
    "connectionId" TEXT,
    "spreadsheetId" TEXT,
    "spreadsheetName" TEXT,
    "bqProjectId" TEXT,
    "bqDataset" TEXT,
    "bqLocation" TEXT,
    "datasets" TEXT[],
    "includeContacts" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "pausedAt" TIMESTAMP(3),
    "pauseReason" TEXT,
    "failuresInRow" INTEGER NOT NULL DEFAULT 0,
    "lastScheduledDay" TEXT,
    "lastRunAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "data_exports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_export_runs" (
    "id" TEXT NOT NULL,
    "exportId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" "RunStatus" NOT NULL,
    "rowCounts" JSONB,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "data_export_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "data_connections_orgId_kind_externalUserId_key" ON "data_connections"("orgId", "kind", "externalUserId");

-- CreateIndex
CREATE UNIQUE INDEX "data_exports_workspaceId_kind_key" ON "data_exports"("workspaceId", "kind");

-- CreateIndex
CREATE INDEX "data_export_runs_exportId_startedAt_idx" ON "data_export_runs"("exportId", "startedAt");

-- AddForeignKey
ALTER TABLE "data_connections" ADD CONSTRAINT "data_connections_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_exports" ADD CONSTRAINT "data_exports_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_exports" ADD CONSTRAINT "data_exports_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "data_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_export_runs" ADD CONSTRAINT "data_export_runs_exportId_fkey" FOREIGN KEY ("exportId") REFERENCES "data_exports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
