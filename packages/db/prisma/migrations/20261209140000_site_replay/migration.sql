-- AlterTable
ALTER TABLE "site_properties" ADD COLUMN "replayEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "replaySamplePct" INTEGER NOT NULL DEFAULT 100;

-- CreateTable
CREATE TABLE "site_replay_chunks" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "firstAt" BIGINT NOT NULL,
    "lastAt" BIGINT NOT NULL,
    "events" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_replay_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_replay_chunks_propertyId_sessionId_firstAt_idx" ON "site_replay_chunks"("propertyId", "sessionId", "firstAt");
CREATE INDEX "site_replay_chunks_propertyId_createdAt_idx" ON "site_replay_chunks"("propertyId", "createdAt");

-- AddForeignKey
ALTER TABLE "site_replay_chunks" ADD CONSTRAINT "site_replay_chunks_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
