-- Google Data Manager request status, per request: every request a sync sent is checked (even when the sync failed
-- later), with the members in the order sent so Google's recordIndices name the rejected ones.
ALTER TABLE "ad_audience_members" ADD COLUMN "rejectedAt" TIMESTAMP(3),
ADD COLUMN "rejectReason" TEXT;

ALTER TABLE "ad_audience_syncs" ADD COLUMN "googleError" TEXT;

CREATE TABLE "ad_audience_requests" (
    "id" TEXT NOT NULL,
    "syncId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "op" TEXT NOT NULL,
    "memberKeys" TEXT[],
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "recordCount" INTEGER,
    "rejected" INTEGER,
    "error" TEXT,
    "checkedAt" TIMESTAMP(3),
    "nextAt" TIMESTAMP(3),

    CONSTRAINT "ad_audience_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ad_audience_requests_state_nextAt_idx" ON "ad_audience_requests"("state", "nextAt");
CREATE INDEX "ad_audience_requests_syncId_idx" ON "ad_audience_requests"("syncId");

ALTER TABLE "ad_audience_requests" ADD CONSTRAINT "ad_audience_requests_syncId_fkey" FOREIGN KEY ("syncId") REFERENCES "ad_audience_syncs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Syncs still waiting on Google: one request row per id, checked as before (which members they carried wasn't kept).
INSERT INTO "ad_audience_requests" ("id", "syncId", "requestId", "op", "memberKeys", "simulated", "sentAt", "state", "nextAt")
SELECT gen_random_uuid()::text, s."id", r."requestId", 'UNKNOWN', '{}', s."simulated", COALESCE(s."finishedAt", s."startedAt"), s."googleRequestState", s."googleStatusNextAt"
FROM "ad_audience_syncs" s, unnest(s."googleRequestIds") AS r("requestId")
WHERE s."googleRequestState" IN ('PENDING', 'PROCESSING');

UPDATE "ad_audience_syncs" SET "googleStatusNextAt" = NULL WHERE "googleRequestState" IN ('PENDING', 'PROCESSING');
