-- Dashboards (Studio): email the published dashboard as a PDF on a schedule.
CREATE TABLE "dashboard_schedules" (
    "id" TEXT NOT NULL,
    "dashboardId" TEXT NOT NULL,
    "frequency" "ReportFrequency" NOT NULL,
    "hour" INTEGER NOT NULL DEFAULT 9,
    "dayOfWeek" INTEGER NOT NULL DEFAULT 1,
    "dayOfMonth" INTEGER NOT NULL DEFAULT 1,
    "recipients" TEXT[],
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dashboard_schedules_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "dashboard_schedules_dashboardId_key" ON "dashboard_schedules"("dashboardId");
CREATE INDEX "dashboard_schedules_nextRunAt_idx" ON "dashboard_schedules"("nextRunAt");

ALTER TABLE "dashboard_schedules" ADD CONSTRAINT "dashboard_schedules_dashboardId_fkey" FOREIGN KEY ("dashboardId") REFERENCES "dashboards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
