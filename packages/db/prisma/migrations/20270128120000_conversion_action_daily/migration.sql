CREATE TABLE "conversion_action_daily" (
    "adAccountId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "actionId" TEXT NOT NULL,
    "actionName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "conversions" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "conversionValue" DECIMAL(14,2) NOT NULL DEFAULT 0,

    CONSTRAINT "conversion_action_daily_pkey" PRIMARY KEY ("adAccountId","date","actionId")
);

CREATE INDEX "conversion_action_daily_adAccountId_date_idx" ON "conversion_action_daily"("adAccountId", "date");

ALTER TABLE "conversion_action_daily" ADD CONSTRAINT "conversion_action_daily_adAccountId_fkey" FOREIGN KEY ("adAccountId") REFERENCES "ad_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
