-- AlterTable
ALTER TABLE "lead_sources" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'CRM',
ADD COLUMN "googleKeyHash" TEXT;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN "gclid" TEXT;
