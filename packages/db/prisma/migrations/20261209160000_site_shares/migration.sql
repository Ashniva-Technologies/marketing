-- CreateTable
CREATE TABLE "site_shares" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "name" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "lastViewedAt" TIMESTAMP(3),

    CONSTRAINT "site_shares_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "site_shares_token_key" ON "site_shares"("token");
CREATE INDEX "site_shares_propertyId_idx" ON "site_shares"("propertyId");

-- AddForeignKey
ALTER TABLE "site_shares" ADD CONSTRAINT "site_shares_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "site_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
