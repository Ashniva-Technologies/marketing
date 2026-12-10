-- AlterTable
ALTER TABLE "site_properties" ADD COLUMN "summaryLanguage" TEXT NOT NULL DEFAULT 'en';

-- CreateTable
CREATE TABLE "site_ai_summaries" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "source" TEXT NOT NULL,
    "lines" TEXT[],
    "model" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "regenCount" INTEGER NOT NULL DEFAULT 0,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedById" TEXT,

    CONSTRAINT "site_ai_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "site_ai_summaries_propertyId_weekStart_key" ON "site_ai_summaries"("propertyId", "weekStart");

-- AddForeignKey
ALTER TABLE "site_ai_summaries" ADD CONSTRAINT "site_ai_summaries_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
