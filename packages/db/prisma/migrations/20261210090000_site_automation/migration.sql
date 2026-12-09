-- AlterTable
ALTER TABLE "site_properties" ADD COLUMN "autoPause" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "weeklyEmailTo" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "weeklyEmailAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "site_shares" ADD COLUMN "allowLeadFeedback" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN "clientComment" TEXT,
ADD COLUMN "clientCommentAt" TIMESTAMP(3);
