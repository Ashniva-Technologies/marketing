-- CreateEnum
CREATE TYPE "LeadQuality" AS ENUM ('VALID', 'SUSPICIOUS', 'SPAM');

-- AlterTable
ALTER TABLE "lead_settings" ADD COLUMN     "duplicateWindowHours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "spamSignal" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "ipHash" TEXT,
ADD COLUMN     "quality" "LeadQuality" NOT NULL DEFAULT 'VALID',
ADD COLUMN     "qualityCheckedAt" TIMESTAMP(3),
ADD COLUMN     "qualityOverride" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "qualityReasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "qualityScore" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "leads_workspaceId_quality_idx" ON "leads"("workspaceId", "quality");
