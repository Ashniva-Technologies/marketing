-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "assignedAt" TIMESTAMP(3),
ADD COLUMN     "assignedToId" TEXT,
ADD COLUMN     "autoReplyError" TEXT,
ADD COLUMN     "emailAutoReplyAt" TIMESTAMP(3),
ADD COLUMN     "firstContactVia" TEXT,
ADD COLUMN     "firstContactedAt" TIMESTAMP(3),
ADD COLUMN     "routingRuleId" TEXT,
ADD COLUMN     "slaLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "slaStartAt" TIMESTAMP(3),
ADD COLUMN     "whatsappAutoReplyAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "lead_settings" (
    "workspaceId" TEXT NOT NULL,
    "routingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "slaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "slaMinutes" INTEGER[] DEFAULT ARRAY[5, 15, 60]::INTEGER[],
    "escalateToUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "whatsappAutoReply" BOOLEAN NOT NULL DEFAULT false,
    "whatsappTemplate" TEXT,
    "whatsappLanguage" TEXT NOT NULL DEFAULT 'en',
    "whatsappTemplateName" BOOLEAN NOT NULL DEFAULT false,
    "whatsappRequireConsent" BOOLEAN NOT NULL DEFAULT false,
    "emailAutoReply" BOOLEAN NOT NULL DEFAULT false,
    "emailSubject" TEXT,
    "emailBody" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_settings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "lead_routing_rules" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "userIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_routing_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_routing_members" (
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "away" BOOLEAN NOT NULL DEFAULT false,
    "maxOpenLeads" INTEGER,
    "workingHours" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_routing_members_pkey" PRIMARY KEY ("workspaceId","userId")
);

-- CreateIndex
CREATE INDEX "lead_routing_rules_workspaceId_position_idx" ON "lead_routing_rules"("workspaceId", "position");

-- CreateIndex
CREATE INDEX "leads_workspaceId_assignedToId_idx" ON "leads"("workspaceId", "assignedToId");

-- CreateIndex
CREATE INDEX "leads_slaStartAt_idx" ON "leads"("slaStartAt");

-- AddForeignKey
ALTER TABLE "lead_settings" ADD CONSTRAINT "lead_settings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_routing_rules" ADD CONSTRAINT "lead_routing_rules_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_routing_members" ADD CONSTRAINT "lead_routing_members_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

