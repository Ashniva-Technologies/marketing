-- Google Data Manager API requests are processed after the 200: the worker checks each request's status later
-- (requestStatus:retrieve) and records whether Google accepted or rejected the records.
ALTER TABLE "conversion_events" ADD COLUMN "googleRequestId" TEXT,
ADD COLUMN "googleRequestState" TEXT,
ADD COLUMN "googleStatusCheckedAt" TIMESTAMP(3),
ADD COLUMN "googleStatusNextAt" TIMESTAMP(3);

ALTER TABLE "ad_audience_syncs" ADD COLUMN "googleRequestIds" TEXT[],
ADD COLUMN "googleRequestState" TEXT,
ADD COLUMN "googleConfirmed" INTEGER,
ADD COLUMN "googleRejected" INTEGER,
ADD COLUMN "googleStatusCheckedAt" TIMESTAMP(3),
ADD COLUMN "googleStatusNextAt" TIMESTAMP(3);

CREATE INDEX "conversion_events_googleRequestState_googleStatusNextAt_idx" ON "conversion_events"("googleRequestState", "googleStatusNextAt");
CREATE INDEX "ad_audience_syncs_googleRequestState_googleStatusNextAt_idx" ON "ad_audience_syncs"("googleRequestState", "googleStatusNextAt");

-- Events sent in the last 24 hours (how long Google says to keep checking) are checked too: their request id was
-- kept in the stored response. Older ones, and earlier audience syncs (which kept no id), are left unchecked.
UPDATE "conversion_events"
SET "googleRequestId" = "response"->'requestIds'->>0, "googleRequestState" = 'PENDING', "googleStatusNextAt" = "sentAt" + INTERVAL '30 minutes'
WHERE "status" = 'SENT'
  AND "sentAt" > NOW() - INTERVAL '24 hours'
  AND "response"->>'api' = 'DATA_MANAGER'
  AND "response"->'requestIds'->>0 IS NOT NULL;
