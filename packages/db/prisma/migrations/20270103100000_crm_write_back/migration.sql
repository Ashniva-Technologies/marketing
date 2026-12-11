-- CRM write-back (app changes go to the linked CRM record), "Send existing leads" backfill, one sync at a time
ALTER TABLE "crm_connections" ADD COLUMN "writeBackEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "syncLockedUntil" TIMESTAMP(3),
ADD COLUMN "backfillStatus" TEXT,
ADD COLUMN "backfillFrom" TIMESTAMP(3),
ADD COLUMN "backfillTo" TIMESTAMP(3),
ADD COLUMN "backfillCursorAt" TIMESTAMP(3),
ADD COLUMN "backfillCursorId" TEXT,
ADD COLUMN "backfillTotal" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "backfillDone" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "backfillStartedAt" TIMESTAMP(3),
ADD COLUMN "backfillFinishedAt" TIMESTAMP(3);

ALTER TABLE "crm_lead_links" ADD COLUMN "writeQueuedAt" TIMESTAMP(3),
ADD COLUMN "writePending" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "writeAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "writeError" TEXT,
ADD COLUMN "writtenAt" TIMESTAMP(3),
ADD COLUMN "writtenState" JSONB;

CREATE INDEX "crm_lead_links_connectionId_writeQueuedAt_idx" ON "crm_lead_links"("connectionId", "writeQueuedAt");
