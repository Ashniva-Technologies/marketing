-- AlterTable
ALTER TABLE "notification_preferences" ADD COLUMN "digests" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "deliveryAlerts" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN "digestDaily" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "digestWeekly" BOOLEAN NOT NULL DEFAULT true;
