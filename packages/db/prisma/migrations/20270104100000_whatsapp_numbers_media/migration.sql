-- Several WhatsApp numbers per workspace: one is the default; routing rules and campaigns can pick another.
DROP INDEX "whatsapp_accounts_workspaceId_key";

-- AlterTable
ALTER TABLE "whatsapp_accounts" ADD COLUMN     "isDefault" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "label" TEXT,
ADD COLUMN     "templates" JSONB,
ADD COLUMN     "templatesFetchedAt" TIMESTAMP(3);

-- Each workspace had one number: it becomes the default.
UPDATE "whatsapp_accounts" SET "isDefault" = true;

-- CreateIndex
CREATE INDEX "whatsapp_accounts_workspaceId_idx" ON "whatsapp_accounts"("workspaceId");

-- AlterTable
ALTER TABLE "whatsapp_messages" ADD COLUMN     "attachment" JSONB,
ADD COLUMN     "templateLanguage" TEXT;

-- AlterTable
ALTER TABLE "lead_routing_rules" ADD COLUMN     "whatsappAccountId" TEXT;

-- AlterTable
ALTER TABLE "lead_settings" ADD COLUMN     "whatsappCampaignNumbers" JSONB NOT NULL DEFAULT '[]';

-- AddForeignKey
ALTER TABLE "lead_routing_rules" ADD CONSTRAINT "lead_routing_rules_whatsappAccountId_fkey" FOREIGN KEY ("whatsappAccountId") REFERENCES "whatsapp_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
