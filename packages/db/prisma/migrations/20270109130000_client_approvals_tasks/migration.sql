-- Client approvals (versions, threaded comments with image pins), client requests and the agency's task board.
ALTER TABLE "notification_preferences" ADD COLUMN "clientWork" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "client_approvals" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "draftId" TEXT,
    "landingPageId" TEXT,
    "suggestionId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "dueAt" TIMESTAMP(3),
    "sentById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "overriddenById" TEXT,
    "overriddenAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_approvals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "client_approval_versions" (
    "id" TEXT NOT NULL,
    "approvalId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "contentHash" TEXT NOT NULL,
    "note" TEXT,
    "changes" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_approval_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "client_approval_comments" (
    "id" TEXT NOT NULL,
    "approvalId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "parentId" TEXT,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "fromClient" BOOLEAN NOT NULL DEFAULT false,
    "body" TEXT NOT NULL,
    "decision" TEXT,
    "pinMediaId" TEXT,
    "pinX" DOUBLE PRECISION,
    "pinY" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_approval_comments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "work_tasks" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'TODO',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "dueAt" TIMESTAMP(3),
    "assigneeId" TEXT,
    "createdById" TEXT,
    "requestedById" TEXT,
    "clientVisible" BOOLEAN NOT NULL DEFAULT false,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "campaignId" TEXT,
    "creativeId" TEXT,
    "draftId" TEXT,
    "approvalId" TEXT,
    "completedAt" TIMESTAMP(3),
    "overdueNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_tasks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "work_task_comments" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "fromClient" BOOLEAN NOT NULL DEFAULT false,
    "internal" BOOLEAN NOT NULL DEFAULT true,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_task_comments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "client_approvals_workspaceId_status_updatedAt_idx" ON "client_approvals"("workspaceId", "status", "updatedAt");
CREATE INDEX "client_approvals_draftId_idx" ON "client_approvals"("draftId");
CREATE INDEX "client_approvals_status_dueAt_idx" ON "client_approvals"("status", "dueAt");
CREATE UNIQUE INDEX "client_approval_versions_approvalId_version_key" ON "client_approval_versions"("approvalId", "version");
CREATE INDEX "client_approval_comments_approvalId_createdAt_idx" ON "client_approval_comments"("approvalId", "createdAt");
CREATE INDEX "work_tasks_workspaceId_status_idx" ON "work_tasks"("workspaceId", "status");
CREATE INDEX "work_tasks_orgId_assigneeId_status_idx" ON "work_tasks"("orgId", "assigneeId", "status");
CREATE INDEX "work_tasks_status_dueAt_idx" ON "work_tasks"("status", "dueAt");
CREATE INDEX "work_task_comments_taskId_createdAt_idx" ON "work_task_comments"("taskId", "createdAt");

ALTER TABLE "client_approvals" ADD CONSTRAINT "client_approvals_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_approval_versions" ADD CONSTRAINT "client_approval_versions_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "client_approvals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_approval_comments" ADD CONSTRAINT "client_approval_comments_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "client_approvals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_tasks" ADD CONSTRAINT "work_tasks_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_task_comments" ADD CONSTRAINT "work_task_comments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "work_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
