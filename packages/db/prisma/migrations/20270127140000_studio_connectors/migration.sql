ALTER TABLE "studio_datasets"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'csv',
  ADD COLUMN "config" TEXT,
  ADD COLUMN "lastError" TEXT,
  ADD COLUMN "checkedAt" TIMESTAMP(3);
UPDATE "studio_datasets" SET "kind" = 'sheet' WHERE "sheetUrl" IS NOT NULL;
