-- Bring in leads created straight in the CRM
ALTER TABLE "crm_connections" ADD COLUMN "importEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "importSince" TIMESTAMP(3);

ALTER TABLE "crm_lead_links" ADD COLUMN "imported" BOOLEAN NOT NULL DEFAULT false;
