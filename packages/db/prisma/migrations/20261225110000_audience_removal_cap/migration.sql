-- A removal Google keeps rejecting is retried only up to 3 times; then the member is given up on and kept apart.
ALTER TABLE "ad_audience_members" ADD COLUMN "removalRejections" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ad_audience_requests" ADD COLUMN "priorRejections" INTEGER[];
