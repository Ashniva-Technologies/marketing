-- Google offline conversions and Customer Match go through the Data Manager API by default.
-- The legacy Google Ads API uploads stay available for Google Cloud projects Google has allowlisted.
CREATE TYPE "GoogleUploadApi" AS ENUM ('DATA_MANAGER', 'GOOGLE_ADS');
ALTER TABLE "workspaces" ADD COLUMN "googleUploadApi" "GoogleUploadApi" NOT NULL DEFAULT 'DATA_MANAGER';

-- Workspaces already uploading to Google keep the API they used, so nothing stops working before they switch
-- (and their Google sign-in may not have the Data Manager scope yet).
UPDATE "workspaces" SET "googleUploadApi" = 'GOOGLE_ADS'
WHERE "id" IN (
  SELECT "workspaceId" FROM "conversion_destinations" WHERE "platform" = 'GOOGLE'
  UNION
  SELECT "workspaceId" FROM "ad_audiences" WHERE "platform" = 'GOOGLE'
);

-- Consent is claimed only once the business confirms it; nothing is carried over from the privacy confirmation.
ALTER TABLE "conversion_destinations" ADD COLUMN "adConsentAt" TIMESTAMP(3);
ALTER TABLE "ad_audiences" ADD COLUMN "adConsentAt" TIMESTAMP(3);
