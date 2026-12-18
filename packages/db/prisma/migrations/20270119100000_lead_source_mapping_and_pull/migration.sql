-- Field mapping for any lead source, and sources that pull from a CRM's own API
ALTER TABLE "lead_sources" ADD COLUMN "fieldMap" JSONB,
ADD COLUMN "pullConfig" JSONB,
ADD COLUMN "pullSecretEnc" TEXT,
ADD COLUMN "pullCursor" TIMESTAMP(3),
ADD COLUMN "pullLastRunAt" TIMESTAMP(3),
ADD COLUMN "pullLastError" TEXT,
ADD COLUMN "pullFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "pullPausedAt" TIMESTAMP(3);
