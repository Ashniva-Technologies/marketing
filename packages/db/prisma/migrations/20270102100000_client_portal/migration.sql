-- White-label client portal: portal settings per organization, custom domains (verified by DNS TXT),
-- the dashboard each workspace's clients see, one-time sign-in links, and host-bound portal sessions.
ALTER TABLE "sessions" ADD COLUMN "host" TEXT,
ADD COLUMN "portalOrgId" TEXT;

CREATE TABLE "client_portals" (
    "orgId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "appName" TEXT,
    "faviconUrl" TEXT,
    "faviconKey" TEXT,
    "accentColor" TEXT,
    "emailSenderName" TEXT,
    "supportEmail" TEXT,
    "supportUrl" TEXT,
    "hidePoweredBy" BOOLEAN NOT NULL DEFAULT false,
    "allowPassword" BOOLEAN NOT NULL DEFAULT true,
    "allowMagicLink" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_portals_pkey" PRIMARY KEY ("orgId")
);

CREATE TABLE "portal_domains" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "verificationToken" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_domains_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "portal_workspaces" (
    "workspaceId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "widgets" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portal_workspaces_pkey" PRIMARY KEY ("workspaceId")
);

CREATE TABLE "portal_login_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_login_tokens_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "portal_domains_hostname_idx" ON "portal_domains"("hostname");
CREATE UNIQUE INDEX "portal_domains_orgId_hostname_key" ON "portal_domains"("orgId", "hostname");
CREATE INDEX "portal_workspaces_orgId_idx" ON "portal_workspaces"("orgId");
CREATE UNIQUE INDEX "portal_login_tokens_tokenHash_key" ON "portal_login_tokens"("tokenHash");
CREATE INDEX "portal_login_tokens_userId_idx" ON "portal_login_tokens"("userId");

ALTER TABLE "client_portals" ADD CONSTRAINT "client_portals_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "portal_domains" ADD CONSTRAINT "portal_domains_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "portal_workspaces" ADD CONSTRAINT "portal_workspaces_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "portal_login_tokens" ADD CONSTRAINT "portal_login_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
