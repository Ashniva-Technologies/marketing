-- Count-only rejections: halves of an addition are sent again (op VERIFY) until Google names the rejected members.
ALTER TABLE "ad_audience_requests" ADD COLUMN "parentId" TEXT,
ADD COLUMN "rootId" TEXT,
ADD COLUMN "depth" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "search" TEXT,
ADD COLUMN "found" INTEGER,
ADD COLUMN "searchNote" TEXT;

CREATE INDEX "ad_audience_requests_rootId_idx" ON "ad_audience_requests"("rootId");
CREATE INDEX "ad_audience_requests_search_idx" ON "ad_audience_requests"("search");
