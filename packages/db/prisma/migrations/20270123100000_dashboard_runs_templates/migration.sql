-- Dashboards (Studio): send history for schedules, and agency-saved templates.
CREATE TABLE "dashboard_runs" (
    "id" TEXT NOT NULL,
    "dashboardId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'schedule',
    "recipients" TEXT[],
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dashboard_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dashboard_runs_dashboardId_createdAt_idx" ON "dashboard_runs"("dashboardId", "createdAt");
ALTER TABLE "dashboard_runs" ADD CONSTRAINT "dashboard_runs_dashboardId_fkey" FOREIGN KEY ("dashboardId") REFERENCES "dashboards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dashboard_templates" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "doc" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dashboard_templates_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dashboard_templates_orgId_idx" ON "dashboard_templates"("orgId");
ALTER TABLE "dashboard_templates" ADD CONSTRAINT "dashboard_templates_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
