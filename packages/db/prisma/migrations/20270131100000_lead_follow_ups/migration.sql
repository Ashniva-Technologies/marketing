-- Follow-ups scheduled on a lead
CREATE TABLE "lead_follow_ups" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "assignedToId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "outcome" TEXT,
    "reminderSentAt" TIMESTAMP(3),

    CONSTRAINT "lead_follow_ups_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "lead_follow_ups_leadId_doneAt_idx" ON "lead_follow_ups"("leadId", "doneAt");
CREATE INDEX "lead_follow_ups_workspaceId_doneAt_dueAt_idx" ON "lead_follow_ups"("workspaceId", "doneAt", "dueAt");

ALTER TABLE "lead_follow_ups" ADD CONSTRAINT "lead_follow_ups_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
