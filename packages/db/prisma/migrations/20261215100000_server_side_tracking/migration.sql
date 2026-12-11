-- AlterTable
ALTER TABLE "site_properties" ADD COLUMN "serverSecretHash" TEXT,
ADD COLUMN "metaWebsiteEvents" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "firstPartyPath" TEXT,
ADD COLUMN "trustedProxies" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "excludedReferrers" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "excludedIps" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "site_filtered_days" (
    "propertyId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "bots" INTEGER NOT NULL DEFAULT 0,
    "spam" INTEGER NOT NULL DEFAULT 0,
    "excluded" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "site_filtered_days_pkey" PRIMARY KEY ("propertyId","day")
);

-- CreateIndex
CREATE UNIQUE INDEX "site_properties_serverSecretHash_key" ON "site_properties"("serverSecretHash");

-- AddForeignKey
ALTER TABLE "site_filtered_days" ADD CONSTRAINT "site_filtered_days_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
