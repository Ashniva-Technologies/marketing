-- Client health scores (daily, with reasons), the account owner and feedback (NPS) schedule per client, feedback
-- requests and answers, the client-facing change log, and monthly / quarterly meeting decks.
-- CreateTable
CREATE TABLE "client_success_settings" (
    "workspaceId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "ownerId" TEXT,
    "feedbackEnabled" BOOLEAN NOT NULL DEFAULT false,
    "feedbackEveryMonths" INTEGER NOT NULL DEFAULT 1,
    "feedbackDay" INTEGER NOT NULL DEFAULT 5,
    "nextFeedbackAt" TIMESTAMP(3),
    "lastFeedbackAt" TIMESTAMP(3),
    "lastAlertAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_success_settings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "client_health_scores" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "level" TEXT NOT NULL,
    "components" JSONB NOT NULL,
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "signals" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_health_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_feedback" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "round" TEXT NOT NULL,
    "recipientKey" TEXT NOT NULL,
    "email" TEXT,
    "name" TEXT,
    "userId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "score" INTEGER,
    "comment" TEXT,
    "respondedAt" TIMESTAMP(3),
    "channel" TEXT,
    "taskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_change_log" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "happenedAt" TIMESTAMP(3) NOT NULL,
    "day" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "title" TEXT,
    "reason" TEXT,
    "reasonSource" TEXT,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_change_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_decks" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodStart" TEXT NOT NULL,
    "periodEnd" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "error" TEXT,
    "data" JSONB,
    "pptxKey" TEXT,
    "pdfKey" TEXT,
    "sharedInPortal" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),

    CONSTRAINT "meeting_decks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "client_success_settings_orgId_idx" ON "client_success_settings"("orgId");

-- CreateIndex
CREATE INDEX "client_success_settings_feedbackEnabled_nextFeedbackAt_idx" ON "client_success_settings"("feedbackEnabled", "nextFeedbackAt");

-- CreateIndex
CREATE INDEX "client_health_scores_orgId_day_idx" ON "client_health_scores"("orgId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "client_health_scores_workspaceId_day_key" ON "client_health_scores"("workspaceId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "client_feedback_tokenHash_key" ON "client_feedback"("tokenHash");

-- CreateIndex
CREATE INDEX "client_feedback_orgId_respondedAt_idx" ON "client_feedback"("orgId", "respondedAt");

-- CreateIndex
CREATE INDEX "client_feedback_userId_expiresAt_idx" ON "client_feedback"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "client_feedback_workspaceId_round_recipientKey_key" ON "client_feedback"("workspaceId", "round", "recipientKey");

-- CreateIndex
CREATE INDEX "client_change_log_workspaceId_happenedAt_idx" ON "client_change_log"("workspaceId", "happenedAt");

-- CreateIndex
CREATE UNIQUE INDEX "client_change_log_workspaceId_source_sourceId_key" ON "client_change_log"("workspaceId", "source", "sourceId");

-- CreateIndex
CREATE INDEX "meeting_decks_workspaceId_createdAt_idx" ON "meeting_decks"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "meeting_decks_status_createdAt_idx" ON "meeting_decks"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "client_success_settings" ADD CONSTRAINT "client_success_settings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_health_scores" ADD CONSTRAINT "client_health_scores_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_feedback" ADD CONSTRAINT "client_feedback_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_change_log" ADD CONSTRAINT "client_change_log_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_decks" ADD CONSTRAINT "meeting_decks_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
