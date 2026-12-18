-- Lead sources can send a lead's stage, value and note back to the CRM record it came from.
ALTER TABLE "lead_sources" ADD COLUMN "writeConfig" JSONB,
ADD COLUMN "writeLastAt" TIMESTAMP(3),
ADD COLUMN "writeLastError" TEXT;
