ALTER TABLE "dashboards" ADD COLUMN "folder" TEXT, ADD COLUMN "restrictedTo" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "dashboard_schedules" ADD COLUMN "slack" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "dashboard_comments" (
    "id" TEXT NOT NULL,
    "dashboardId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "widgetId" TEXT,
    "body" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dashboard_comments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dashboard_comments_dashboardId_createdAt_idx" ON "dashboard_comments"("dashboardId", "createdAt");
ALTER TABLE "dashboard_comments" ADD CONSTRAINT "dashboard_comments_dashboardId_fkey" FOREIGN KEY ("dashboardId") REFERENCES "dashboards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dashboard_alerts" (
    "id" TEXT NOT NULL,
    "dashboardId" TEXT NOT NULL,
    "widgetId" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "threshold" DOUBLE PRECISION NOT NULL,
    "createdById" TEXT NOT NULL,
    "triggered" BOOLEAN NOT NULL DEFAULT false,
    "lastValue" DOUBLE PRECISION,
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dashboard_alerts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dashboard_alerts_lastCheckedAt_idx" ON "dashboard_alerts"("lastCheckedAt");
ALTER TABLE "dashboard_alerts" ADD CONSTRAINT "dashboard_alerts_dashboardId_fkey" FOREIGN KEY ("dashboardId") REFERENCES "dashboards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
