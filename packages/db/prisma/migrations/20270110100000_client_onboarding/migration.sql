-- CreateTable
CREATE TABLE "onboarding_templates" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "requiredSteps" TEXT[],
    "platforms" TEXT[] DEFAULT ARRAY['META', 'GOOGLE']::TEXT[],
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "onboarding_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_settings" (
    "orgId" TEXT NOT NULL,
    "metaBusinessId" TEXT,
    "metaConnectionId" TEXT,
    "googleManagerId" TEXT,
    "googleConnectionId" TEXT,
    "agencyEmail" TEXT,
    "termsText" TEXT,
    "termsUrl" TEXT,
    "reminderDays" INTEGER NOT NULL DEFAULT 3,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "onboarding_settings_pkey" PRIMARY KEY ("orgId")
);

-- CreateTable
CREATE TABLE "client_onboardings" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "templateId" TEXT,
    "requiredSteps" TEXT[],
    "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "steps" JSONB NOT NULL DEFAULT '{}',
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "tokenHash" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "goals" JSONB,
    "brandKit" JSONB,
    "competitors" JSONB NOT NULL DEFAULT '[]',
    "access" JSONB NOT NULL DEFAULT '{}',
    "termsAcceptedAt" TIMESTAMP(3),
    "termsAcceptedBy" TEXT,
    "termsAcceptedIp" TEXT,
    "remindersEnabled" BOOLEAN NOT NULL DEFAULT true,
    "remindersSent" INTEGER NOT NULL DEFAULT 0,
    "lastReminderAt" TIMESTAMP(3),
    "lastClientSeenAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_onboardings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_files" (
    "id" TEXT NOT NULL,
    "onboardingId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" TEXT,
    "creativeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "onboarding_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_business_profiles" (
    "workspaceId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "legalName" TEXT,
    "website" TEXT,
    "industry" TEXT,
    "city" TEXT,
    "country" TEXT,
    "timezone" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "gstin" TEXT,
    "billingAddress" TEXT,
    "billingEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_business_profiles_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateIndex
CREATE INDEX "onboarding_templates_orgId_idx" ON "onboarding_templates"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "client_onboardings_workspaceId_key" ON "client_onboardings"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "client_onboardings_tokenHash_key" ON "client_onboardings"("tokenHash");

-- CreateIndex
CREATE INDEX "client_onboardings_orgId_idx" ON "client_onboardings"("orgId");

-- CreateIndex
CREATE INDEX "client_onboardings_completedAt_idx" ON "client_onboardings"("completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "onboarding_files_storageKey_key" ON "onboarding_files"("storageKey");

-- CreateIndex
CREATE INDEX "onboarding_files_onboardingId_idx" ON "onboarding_files"("onboardingId");

-- CreateIndex
CREATE INDEX "client_business_profiles_orgId_idx" ON "client_business_profiles"("orgId");

-- AddForeignKey
ALTER TABLE "onboarding_templates" ADD CONSTRAINT "onboarding_templates_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_settings" ADD CONSTRAINT "onboarding_settings_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_onboardings" ADD CONSTRAINT "client_onboardings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_onboardings" ADD CONSTRAINT "client_onboardings_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "onboarding_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_files" ADD CONSTRAINT "onboarding_files_onboardingId_fkey" FOREIGN KEY ("onboardingId") REFERENCES "client_onboardings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_business_profiles" ADD CONSTRAINT "client_business_profiles_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

