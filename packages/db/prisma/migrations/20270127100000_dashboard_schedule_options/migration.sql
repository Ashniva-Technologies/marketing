-- AlterTable
ALTER TABLE "dashboard_schedules" ADD COLUMN     "attachCsv" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "datePreset" TEXT;
