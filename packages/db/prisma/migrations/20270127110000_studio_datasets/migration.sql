CREATE TABLE "studio_datasets" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sheetUrl" TEXT,
    "columns" JSONB NOT NULL,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "studio_datasets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "studio_datasets_workspaceId_name_key" ON "studio_datasets"("workspaceId", "name");
ALTER TABLE "studio_datasets" ADD CONSTRAINT "studio_datasets_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "studio_dataset_rows" (
    "id" BIGSERIAL NOT NULL,
    "datasetId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "subcategory" TEXT NOT NULL DEFAULT '',
    "n1" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "n2" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "n3" DOUBLE PRECISION NOT NULL DEFAULT 0,
    CONSTRAINT "studio_dataset_rows_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "studio_dataset_rows_datasetId_date_idx" ON "studio_dataset_rows"("datasetId", "date");
ALTER TABLE "studio_dataset_rows" ADD CONSTRAINT "studio_dataset_rows_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "studio_datasets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
