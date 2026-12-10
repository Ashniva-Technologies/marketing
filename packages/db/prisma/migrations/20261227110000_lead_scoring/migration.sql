-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "predictedValue" DECIMAL(14,2),
ADD COLUMN     "score" INTEGER,
ADD COLUMN     "scoreReasons" JSONB,
ADD COLUMN     "scoreSource" TEXT,
ADD COLUMN     "scoredAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "conversion_events" ADD COLUMN     "predicted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "lead_score_models" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'rules',
    "weights" JSONB,
    "labeled" INTEGER NOT NULL DEFAULT 0,
    "positives" INTEGER NOT NULL DEFAULT 0,
    "avgWonValue" DECIMAL(14,2),
    "accuracy" DOUBLE PRECISION,
    "auc" DOUBLE PRECISION,
    "trainedAt" TIMESTAMP(3),
    "sendPredicted" BOOLEAN NOT NULL DEFAULT false,
    "predictedEventName" TEXT NOT NULL DEFAULT 'QualifiedPredicted',
    "googleStage" "LeadStatus" NOT NULL DEFAULT 'WON',
    "minScore" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_score_models_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lead_score_models_workspaceId_key" ON "lead_score_models"("workspaceId");

-- AddForeignKey
ALTER TABLE "lead_score_models" ADD CONSTRAINT "lead_score_models_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

