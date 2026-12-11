-- Budget optimizer: daily budget moves between campaigns, approved through rule suggestions.

-- AlterTable
ALTER TABLE "rule_suggestions" ADD COLUMN     "proposalId" TEXT,
ALTER COLUMN "ruleId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "budget_optimizers" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "autoApply" BOOLEAN NOT NULL DEFAULT false,
    "settings" JSONB NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "nextRunAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budget_optimizers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_proposals" (
    "id" TEXT NOT NULL,
    "optimizerId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "mode" TEXT NOT NULL DEFAULT 'ask',
    "goal" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "totalBefore" DECIMAL(14,2) NOT NULL,
    "totalAfter" DECIMAL(14,2) NOT NULL,
    "expectedBefore" DOUBLE PRECISION NOT NULL,
    "expectedAfter" DOUBLE PRECISION NOT NULL,
    "moves" JSONB NOT NULL,
    "campaigns" JSONB NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "reportDueAt" TIMESTAMP(3),
    "report" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "budget_optimizers_workspaceId_idx" ON "budget_optimizers"("workspaceId");

-- CreateIndex
CREATE INDEX "budget_optimizers_isActive_nextRunAt_idx" ON "budget_optimizers"("isActive", "nextRunAt");

-- CreateIndex
CREATE INDEX "budget_proposals_optimizerId_createdAt_idx" ON "budget_proposals"("optimizerId", "createdAt");

-- CreateIndex
CREATE INDEX "budget_proposals_reportDueAt_idx" ON "budget_proposals"("reportDueAt");

-- CreateIndex
CREATE INDEX "rule_suggestions_proposalId_idx" ON "rule_suggestions"("proposalId");

-- AddForeignKey
ALTER TABLE "rule_suggestions" ADD CONSTRAINT "rule_suggestions_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "budget_proposals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_optimizers" ADD CONSTRAINT "budget_optimizers_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_proposals" ADD CONSTRAINT "budget_proposals_optimizerId_fkey" FOREIGN KEY ("optimizerId") REFERENCES "budget_optimizers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
