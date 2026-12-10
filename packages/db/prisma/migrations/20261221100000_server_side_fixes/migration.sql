-- Website events: the site and visit they belong to (per-site counts, one event per visit)
ALTER TABLE "conversion_events" ADD COLUMN "propertyId" TEXT, ADD COLUMN "sessionId" TEXT;
CREATE INDEX "conversion_events_propertyId_sessionId_idx" ON "conversion_events"("propertyId", "sessionId");
CREATE INDEX "conversion_events_propertyId_createdAt_idx" ON "conversion_events"("propertyId", "createdAt");

-- A site's proxy proves itself with a secret header instead of Cloudflare's shared address ranges
ALTER TABLE "site_properties" ADD COLUMN "proxySecretHash" TEXT;
UPDATE "site_properties" SET "trustedProxies" = array_remove("trustedProxies", 'cloudflare') WHERE 'cloudflare' = ANY("trustedProxies");

-- Phone hash in Meta's format (with the country code)
ALTER TABLE "site_identities" ADD COLUMN "metaPhoneHash" TEXT;
