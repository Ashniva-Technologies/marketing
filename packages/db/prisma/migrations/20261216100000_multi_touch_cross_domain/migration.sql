-- AlterTable
ALTER TABLE "site_properties" ADD COLUMN "linkedDomains" TEXT[] DEFAULT ARRAY[]::TEXT[];
