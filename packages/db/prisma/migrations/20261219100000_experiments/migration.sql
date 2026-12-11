-- CreateTable
CREATE TABLE "site_experiments" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "variants" JSONB NOT NULL,
    "winnerKey" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_experiments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_experiments_propertyId_status_idx" ON "site_experiments"("propertyId", "status");

-- AddForeignKey
ALTER TABLE "site_experiments" ADD CONSTRAINT "site_experiments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
