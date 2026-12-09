-- CreateTable
CREATE TABLE "site_properties" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "publicKey" TEXT NOT NULL,
    "goals" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastEventAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "site_properties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_events" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "visitorId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT,
    "path" TEXT,
    "title" TEXT,
    "referrerHost" TEXT,
    "channel" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmTerm" TEXT,
    "utmContent" TEXT,
    "clickIdType" TEXT,
    "clickId" TEXT,
    "device" TEXT,
    "browser" TEXT,
    "os" TEXT,
    "engagedMs" INTEGER,
    "scrollPct" INTEGER,
    "props" JSONB,

    CONSTRAINT "site_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_identities" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "emailHash" TEXT,
    "phoneHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_identities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "site_properties_publicKey_key" ON "site_properties"("publicKey");
CREATE INDEX "site_properties_workspaceId_idx" ON "site_properties"("workspaceId");
CREATE INDEX "site_events_propertyId_createdAt_idx" ON "site_events"("propertyId", "createdAt");
CREATE INDEX "site_events_propertyId_visitorId_createdAt_idx" ON "site_events"("propertyId", "visitorId", "createdAt");
CREATE INDEX "site_events_propertyId_sessionId_idx" ON "site_events"("propertyId", "sessionId");
CREATE INDEX "site_identities_propertyId_visitorId_idx" ON "site_identities"("propertyId", "visitorId");
CREATE INDEX "site_identities_propertyId_emailHash_idx" ON "site_identities"("propertyId", "emailHash");
CREATE INDEX "site_identities_propertyId_phoneHash_idx" ON "site_identities"("propertyId", "phoneHash");

-- AddForeignKey
ALTER TABLE "site_properties" ADD CONSTRAINT "site_properties_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "site_events" ADD CONSTRAINT "site_events_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "site_identities" ADD CONSTRAINT "site_identities_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
