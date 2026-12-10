-- Playbooks (agency templates with versions), monthly media plans with versions and pacing alerts, and members' weekly capacity (team workload).
-- CreateTable
CREATE TABLE "playbooks" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "latestVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "playbooks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "playbook_versions" (
    "id" TEXT NOT NULL,
    "playbookId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "variables" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "sourceWorkspaceId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "playbook_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_plans" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "sharedAt" TIMESTAMP(3),
    "approvalId" TEXT,
    "alertsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "alertThreshold" INTEGER NOT NULL DEFAULT 15,
    "checkedDay" TEXT,
    "alertedKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "alertedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_plan_versions" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "lines" JSONB NOT NULL,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_plan_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_capacities" (
    "membershipId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "weeklyHours" DECIMAL(5,1) NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_capacities_pkey" PRIMARY KEY ("membershipId")
);

-- CreateIndex
CREATE INDEX "playbooks_orgId_archivedAt_idx" ON "playbooks"("orgId", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "playbook_versions_playbookId_version_key" ON "playbook_versions"("playbookId", "version");

-- CreateIndex
CREATE INDEX "media_plans_month_alertsEnabled_idx" ON "media_plans"("month", "alertsEnabled");

-- CreateIndex
CREATE UNIQUE INDEX "media_plans_workspaceId_month_key" ON "media_plans"("workspaceId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "media_plan_versions_planId_version_key" ON "media_plan_versions"("planId", "version");

-- CreateIndex
CREATE INDEX "member_capacities_orgId_idx" ON "member_capacities"("orgId");

-- AddForeignKey
ALTER TABLE "playbooks" ADD CONSTRAINT "playbooks_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playbook_versions" ADD CONSTRAINT "playbook_versions_playbookId_fkey" FOREIGN KEY ("playbookId") REFERENCES "playbooks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_plans" ADD CONSTRAINT "media_plans_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_plan_versions" ADD CONSTRAINT "media_plan_versions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "media_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_capacities" ADD CONSTRAINT "member_capacities_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
